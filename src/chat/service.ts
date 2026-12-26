import { type Content, summary } from "./content";
import {
  encodeContent,
  decodeContent,
  sameContent,
  linkUploads,
  retentionDays,
} from "./attachments";
import { directory } from "./directory";
import { randomUUID } from "node:crypto";
import { db, type Query } from "../db";
import type { Actor, Ticket, Message, CompletedSession } from "./types";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
// VIN timelines are shared within a tenant. General support stays per rider.
const sameTimeline = (left: string, right: string) =>
  `${left}.tenant=${right}.tenant AND ${left}.vin_no IS NOT DISTINCT FROM ${right}.vin_no
    AND (${left}.vin_no IS NOT NULL OR ${left}.rider=${right}.rider)`;
const timeline = (id: string) =>
  `SELECT c.id FROM cases c JOIN cases root ON root.id=${id} AND ${sameTimeline("c", "root")}`;
const scope = timeline("$1");
const contact = (staff: boolean, viewer: string) =>
  staff
    ? `LEFT JOIN LATERAL (
       SELECT i.cs_id AS contact_id FROM cases x JOIN messages m ON x.id=m.case_id
       JOIN customer_identities i ON i.cs_id::text=m.sender AND i.provider='phone' AND i.verified_at IS NOT NULL
       WHERE t.vin_no IS NOT NULL AND ${sameTimeline("x", "t")} AND m.kind='rider'
       ORDER BY m.created_at DESC,m.seq DESC,m.id DESC LIMIT 1
     ) caller ON true`
    : `LEFT JOIN LATERAL (SELECT cs_id AS contact_id FROM customers WHERE cs_id::text=${viewer}) caller ON true`;
const fields = `id, coalesce(contact_id,t.cs_id) AS cs_id, vin_no,
  (SELECT ca.user_type FROM customer_assets ca WHERE ca.cs_id=coalesce(contact_id,t.cs_id) AND ca.vin_no=t.vin_no) AS user_type,
  'RAP-SUP-'||lpad(ref::text,greatest(4,length(ref::text)), '0') AS ref, subject,
  CASE WHEN t.vin_no IS NOT NULL THEN coalesce(
    (SELECT v.customer FROM vehicle_owners v WHERE v.tenant=t.tenant AND v.vin_no=t.vin_no),
    'Vehicle · '||t.vin_no)
  ELSE coalesce((SELECT 'Rider · '||right(i.identifier,4) FROM customer_identities i
      WHERE i.cs_id=t.cs_id AND i.provider='phone' AND i.verified_at IS NOT NULL),t.customer) END AS customer,
  category, channel, status, owner, version, updated_at`;
const supportCode =
  "(SELECT 'C-'||lpad(support_no::text,greatest(6,length(support_no::text)), '0') FROM customers WHERE cs_id=coalesce(contact_id,t.cs_id))";
const recipientFields = (
  role: string,
  sub: string,
) => `(SELECT json_agg(json_build_object('name',r.display_name,'self',r.recipient=${sub} AND m.kind<>${role},'delivered_at',r.delivered_at,'read_at',r.read_at) ORDER BY r.delivered_at)
 FROM message_receipts r WHERE r.message_id=m.id) AS recipients`;
export async function ticket(
  q: Query,
  a: Actor,
  id: string,
  lock = false,
  staffView = false,
) {
  const staffFields =
    staffView && a.role === "agent"
      ? `, ${supportCode} AS support_code, assignee_ids, (SELECT identifier FROM customer_identities
          WHERE cs_id=coalesce(contact_id,t.cs_id) AND provider='phone' AND verified_at IS NOT NULL
            AND identifier ~ '^[+][1-9][0-9]{7,14}$') AS customer_phone,
        (SELECT json_build_object('id', s.id, 'session_no', s.session_no, 'elapsed_ms',
          extract(epoch FROM clock_timestamp() - s.started_at) * 1000)
         FROM chat_sessions s WHERE s.case_id IN (${timeline("$2")}) AND s.ended_at IS NULL ORDER BY s.started_at LIMIT 1) AS active_session`
      : "";
  const r = await q.query<Ticket>(
    "SELECT " +
      fields +
      staffFields +
      ` FROM cases t ${contact(a.role === "agent", "$4")} WHERE tenant=$1 AND id=$2 AND ($3 OR (vin_no IS NULL AND rider=$4) OR vin_no=ANY($5::text[]))` +
      (lock ? " FOR UPDATE OF t" : ""),
    [
      a.tenant,
      id,
      a.role === "agent",
      a.sub,
      a.devices?.map((d) => d.vin_no) ?? [],
    ],
  );
  if (!r.rows[0]) throw new ApiError(404, "Case unavailable");
  return r.rows[0];
}
export async function assignAgents(
  a: Actor,
  id: string,
  ids: string[],
  version: number,
) {
  if (a.role !== "agent") throw new ApiError(403, "Staff access required");
  await (
    await db()
  ).tx(async (q) => {
    if (process.env.AUTH_MODE === "support")
      await q.query("SELECT pg_advisory_xact_lock_shared(741207)");
    const c = await ticket(q, a, id, true);
    if (c.version !== version)
      throw new ApiError(
        409,
        "Conversation changed. Reopen Assign to try again.",
      );
    const agents = (await directory(q, a)).filter((x) => ids.includes(x.id));
    if (agents.length !== ids.length)
      throw new ApiError(400, "Choose active agents only.");
    await q.query(
      `UPDATE cases SET owner=$2,assignee_ids=$3,version=version+1,updated_at=now(),
 status=CASE WHEN status='New' AND $2::text IS NOT NULL THEN 'In progress' ELSE status END WHERE id=$1`,
      [
        id,
        agents.map((x) => x.name).join(", ") || null,
        agents.map((x) => x.id),
      ],
    );
  });
}
export async function list(a: Actor, offset = 0, filter = "All", code = "") {
  const result = await (
    await db()
  ).query<Ticket>(
    `
 WITH roots AS (SELECT DISTINCT ON (vin_no,CASE WHEN vin_no IS NULL THEN rider END) * FROM cases WHERE tenant=$1 AND ($2 OR (vin_no IS NULL AND rider=$3) OR vin_no=ANY($6::text[])) ORDER BY vin_no,CASE WHEN vin_no IS NULL THEN rider END,ref),
 summaries AS (SELECT r.id AS root_id, count(*) FILTER (WHERE m.kind=$5 AND m.read_at IS NULL)::int AS unread,
 (array_agg(m.author ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_author,
 (array_agg(left(m.body,120) ORDER BY m.created_at DESC,m.seq DESC))[1] AS latest,
 (array_agg(m.id ORDER BY m.created_at DESC,m.seq DESC) FILTER(WHERE m.kind=$5 AND m.delivered_at IS NULL))[1:100] AS pending, (array_agg(m.kind ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_kind,
 (array_agg(m.delivered_at ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_delivered,
 (array_agg(m.read_at ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_read,
 max(m.created_at) AS last_time FROM roots r JOIN cases c ON ${sameTimeline("c", "r")} JOIN messages m ON m.case_id=c.id WHERE m.kind IN ('agent','rider') GROUP BY r.id)
 SELECT ${fields}${a.role === "agent" ? `,assignee_ids,${supportCode} AS support_code, last_author` : ""},unread,latest,pending,last_kind,last_delivered,last_read,last_time,sum(unread) OVER()::int AS total_unread FROM roots t ${contact(a.role === "agent", "$3")} JOIN summaries ON root_id=t.id
 WHERE ($8='' OR ${supportCode}=$8) AND (NOT $2 OR $7='All' OR ($7='Mine' AND $3=ANY(t.assignee_ids)) OR ($7='Unassigned' AND t.owner IS NULL))
 ORDER BY last_time DESC,id LIMIT CASE WHEN $2 THEN 50 ELSE NULL END OFFSET $4`,
    [
      a.tenant,
      a.role === "agent",
      a.sub,
      offset,
      a.role === "agent" ? "rider" : "agent",
      a.devices?.map((d) => d.vin_no) ?? [],
      filter,
      a.role === "agent" ? code : "",
    ],
  );
  return result.rows;
}
export async function history(
  a: Actor,
  id: string,
  after: number,
  staffView = false,
) {
  const q = await db(),
    item = await ticket(q, a, id, false, staffView);
  const rows = await q.query<Message>(
    `WITH timeline AS (
       SELECT id,row_number() OVER(ORDER BY created_at,seq,id)::int AS seq,
         kind,CASE WHEN kind='rider' THEN $6::text ELSE author END AS author,(kind=$4 AND sender=$5) AS mine,body,channel,created_at,reply_to,delivered_at,read_at,edited_at, ${recipientFields("$4", "$5")},CASE WHEN expires_at IS NULL OR expires_at>now() THEN content END AS content,coalesce(expires_at<=now(),false) AS expired
       FROM messages m WHERE case_id IN (${scope})
         AND (kind IN ('agent','rider') OR ($2 AND kind='note'))
     )
     SELECT m.*, CASE WHEN parent.id IS NOT NULL THEN json_build_object(
       'id',parent.id,'kind',parent.kind,'author',parent.author,'mine',parent.mine,'body',left(parent.body,140)
     ) END AS quote
     FROM timeline m LEFT JOIN timeline parent ON parent.id=m.reply_to AND parent.kind IN ('agent','rider')
     WHERE m.seq>$3 ORDER BY m.seq LIMIT 100`,
    [id, a.role === "agent" && staffView, after, a.role, a.sub, item.customer],
  );
  const receipts = after
    ? (
        await q.query(
          `SELECT id,delivered_at,read_at,edited_at,body,${recipientFields("$2", "$3")} FROM messages m
           WHERE case_id IN (${scope}) AND kind IN ('agent','rider')
             AND (greatest(delivered_at,read_at,edited_at)>now()-interval '30 seconds'
               OR EXISTS (SELECT 1 FROM message_receipts r WHERE r.message_id=m.id AND greatest(r.delivered_at,r.read_at)>now()-interval '30 seconds'))`,
          [id, a.role, a.sub],
        )
      ).rows
    : [];
  // Include changes to previously loaded rating cards during incremental sync.
  item.feedback = (
    await q.query<import("./types").Feedback>(
      `SELECT f.session_id,f.message_id,f.rating,f.comment${a.role === "agent" ? ",s.session_no" : ""} FROM session_feedback f
     JOIN chat_sessions s ON s.id=f.session_id WHERE s.case_id IN (${scope})`,
      [id],
    )
  ).rows;
  return {
    item,
    messages: rows.rows.map((m) => ({
      ...m,
      content: decodeContent(m.content, m.id),
    })),
    receipts,
  };
}
export async function acknowledge(
  a: Actor,
  id: string,
  ids: string[],
  read: boolean,
) {
  const q = await db();
  await ticket(q, a, id);
  await q.query(
    `WITH targets AS (
       SELECT id FROM messages WHERE case_id IN (${scope}) AND kind=$3
       AND (id=ANY($2::uuid[]) OR ($4 AND (created_at,seq,id) <= (
         SELECT created_at,seq,id FROM messages WHERE case_id IN (${scope}) AND kind=$3
         AND id=ANY($2::uuid[]) ORDER BY created_at DESC,seq DESC,id DESC LIMIT 1
       )))
     ), named AS (
       INSERT INTO message_receipts(message_id,recipient,display_name,read_at)
       SELECT id,$5,$6,CASE WHEN $4 THEN now() END FROM targets ORDER BY id
       ON CONFLICT(message_id,recipient) DO UPDATE SET read_at=now()
       WHERE $4 AND message_receipts.read_at IS NULL RETURNING 1
     ), changed AS (
       UPDATE messages SET delivered_at=coalesce(delivered_at,now()),
         read_at=CASE WHEN $4 THEN coalesce(read_at,now()) ELSE read_at END
       WHERE id IN (SELECT id FROM targets) AND (delivered_at IS NULL OR ($4 AND read_at IS NULL))
       RETURNING 1
     )
     SELECT pg_notify('raptee_cases', json_build_object('tenant',tenant,'rider',rider,'vin',vin_no)::text)
     FROM cases WHERE id=$1 AND (EXISTS (SELECT 1 FROM named) OR EXISTS (SELECT 1 FROM changed))`,
    [id, ids, a.role === "agent" ? "rider" : "agent", read, a.sub, a.name],
  );
}
export async function editMessage(
  a: Actor,
  id: string,
  messageId: string,
  body: string,
) {
  body = body.trim();
  if (!body || body.length > 4000)
    throw new ApiError(400, "Enter a message of up to 4,000 characters.");
  await (
    await db()
  ).tx(async (q) => {
    await ticket(q, a, id, true);
    const result = await q.query(
      `UPDATE messages m SET body=$3,edited_at=clock_timestamp()
      WHERE m.case_id IN (${scope}) AND m.id=$2 AND m.kind=$4 AND m.sender=$5
      AND m.created_at>clock_timestamp()-interval '15 minutes' AND m.content IS NULL
      AND NOT EXISTS(SELECT 1 FROM session_feedback WHERE message_id=m.id) RETURNING id`,
      [id, messageId, body, a.role, a.sub],
    );
    if (!result.rows.length)
      throw new ApiError(
        409,
        "Only your own text messages can be edited within 15 minutes.",
      );
    await q.query("UPDATE cases SET updated_at=now() WHERE id=$1", [id]);
  });
}
export async function typing(a: Actor, id: string, isTyping: boolean) {
  const q = await db();
  await ticket(q, a, id);
  const result = await q.query<{ rider: string; vin_no: string | null }>(
    "SELECT rider,vin_no FROM cases WHERE tenant=$1 AND id=$2",
    [a.tenant, id],
  );
  const rider = result.rows[0]?.rider;
  if (!rider) throw new ApiError(404, "Case unavailable");
  await q.query("SELECT pg_notify('raptee_cases',$1)", [
    JSON.stringify({
      type: "typing",
      tenant: a.tenant,
      rider,
      vin: result.rows[0].vin_no,
      case_id: id,
      sub: a.sub,
      role: a.role,
      name: a.name,
      typing: isTyping,
    }),
  ]);
}
async function insert(
  q: Query,
  a: Actor,
  id: string,
  body: string,
  kind: string,
  key: string,
  replyTo?: string,
  content?: Content,
) {
  const messageId = randomUUID();
  await q.query(
    "INSERT INTO messages(id,case_id,seq,kind,author,sender,body,request_key,channel,reply_to,content,expires_at) SELECT $1,$2,coalesce(max(seq),0)+1,$3,$4,$5,$6,$7,$8,$9,$10,now()+($11::int * interval '1 day') FROM messages WHERE case_id=$2",
    [
      messageId,
      id,
      kind,
      a.name,
      a.sub,
      body,
      key,
      a.channel ?? null,
      replyTo ?? null,
      content ? encodeContent(content, messageId) : null,
      content ? retentionDays(content) : null,
    ],
  );
  if (content) await linkUploads(q, a, id, messageId, content);
  if (kind === "rider") {
    // All case IDs in a merged conversation share the first case's clock.
    await q.query(
      `INSERT INTO chat_sessions(case_id)
       SELECT id FROM cases WHERE id IN (${scope}) AND NOT EXISTS (SELECT 1 FROM chat_sessions WHERE case_id IN (${scope}) AND ended_at IS NULL) ORDER BY ref LIMIT 1
       ON CONFLICT (case_id) WHERE ended_at IS NULL DO NOTHING`,
      [id],
    );
  }
  return messageId;
}

export async function requestFeedback(a: Actor, id: string, sessionId: string) {
  if (a.role !== "agent") throw new ApiError(403, "Staff access required");
  await (
    await db()
  ).tx(async (q) => {
    await ticket(q, a, id, true);
    const session = await q.query(
      `SELECT id FROM chat_sessions WHERE case_id IN (${scope}) AND id=$2`,
      [id, sessionId],
    );
    if (!session.rows.length) throw new ApiError(404, "Session unavailable");
    if (
      (
        await q.query("SELECT 1 FROM session_feedback WHERE session_id=$1", [
          sessionId,
        ])
      ).rows.length
    )
      return;
    const message = await insert(
      q,
      a,
      id,
      "Rate your support experience with us",
      "agent",
      randomUUID(),
    );
    await q.query(
      "INSERT INTO session_feedback(session_id,message_id) VALUES($1,$2)",
      [sessionId, message],
    );
    await q.query("UPDATE cases SET updated_at=now() WHERE id=$1", [id]);
  });
}

export async function submitFeedback(
  a: Actor,
  id: string,
  sessionId: string,
  rating: number,
  comment: string,
) {
  if (a.role !== "rider") throw new ApiError(403, "Rider access required");
  if (
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    comment.length > 100
  )
    throw new ApiError(400, "Choose 1 to 5 stars and up to 100 characters.");
  await (
    await db()
  ).tx(async (q) => {
    await ticket(q, a, id, true);
    const saved = await q.query(
      `UPDATE session_feedback f SET rating=$3,comment=$4,submitted_at=clock_timestamp()
   FROM chat_sessions s WHERE s.case_id IN (${scope}) AND s.id=$2 AND f.session_id=s.id AND f.rating IS NULL RETURNING f.session_id`,
      [id, sessionId, rating, comment.trim()],
    );
    if (!saved.rows.length)
      throw new ApiError(409, "Feedback already submitted or unavailable.");
  });
}

export async function endSession(a: Actor, id: string, sessionId: string) {
  if (a.role !== "agent") throw new ApiError(403, "Staff access required");
  await (
    await db()
  ).tx(async (q) => {
    await ticket(q, a, id, true);
    // A stale click or retry must never end the next session.
    const result = await q.query(
      `UPDATE chat_sessions SET ended_at=clock_timestamp(), ended_by=$3, agent_name=$4
       WHERE case_id IN (${scope}) AND id=$2 AND ended_at IS NULL RETURNING id`,
      [id, sessionId, a.sub, a.name],
    );
    if (!result.rows.length) throw new ApiError(409, "Session already ended");
    await q.query(
      `SELECT pg_notify('raptee_cases',json_build_object('tenant',tenant,'rider',rider,'vin',vin_no)::text)
       FROM cases WHERE id=$1`,
      [id],
    );
  });
}

export async function completedSessions(a: Actor, id: string) {
  if (a.role !== "agent") throw new ApiError(403, "Staff access required");
  const q = await db();
  await ticket(q, a, id);
  // The opening message is inserted just before the clock starts, including
  // for sessions recorded before the transcript viewer was introduced.
  const result = await q.query<CompletedSession>(
    `WITH public_chat AS (
       SELECT id, kind, created_at, seq FROM messages
       WHERE case_id IN (${scope}) AND kind IN ('rider','agent')
     ), sessions AS (
       SELECT *, lag(ended_at) OVER (ORDER BY started_at) AS previous_end
       FROM chat_sessions WHERE case_id IN (${scope}) AND ended_at IS NOT NULL
     )
     SELECT s.id, s.session_no, s.started_at, s.ended_at, s.agent_name,
       (extract(epoch FROM s.ended_at - s.started_at) * 1000)::float8 AS duration_ms,
       ARRAY(SELECT m.id FROM public_chat m
             WHERE m.created_at <= s.ended_at AND (
               m.created_at >= s.started_at OR
               (m.created_at = opening.created_at AND m.seq >= opening.seq)
             )
             ORDER BY m.created_at, m.seq, m.id) AS message_ids
     FROM sessions s
     LEFT JOIN LATERAL (
       SELECT created_at, seq FROM public_chat WHERE kind='rider' AND created_at <= s.started_at
         AND (s.previous_end IS NULL OR created_at > s.previous_end)
       ORDER BY created_at DESC, seq ASC, id ASC LIMIT 1
     ) opening ON true
     ORDER BY s.started_at DESC`,
    [id],
  );
  return result.rows;
}
export async function createCase(
  a: Actor,
  subject: string,
  body: string,
  key: string,
  vin: string | null = null,
  content?: Content,
) {
  if (content) body = summary(content);
  if (vin !== null && (!a.cs_id || !a.devices?.some((d) => d.vin_no === vin)))
    throw new ApiError(403, "Vehicle access required");
  if (a.role !== "rider") throw new ApiError(403, "Rider access required");
  return (await db()).tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
      a.tenant,
      a.sub,
    ]);
    if (vin !== null)
      await q.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
        a.tenant,
        "vin:" + vin,
      ]);
    const used = await q.query(
      "SELECT 1 FROM cases WHERE tenant=$1 AND rider=$2 AND request_key=$3 AND vin_no IS DISTINCT FROM $4::text",
      [a.tenant, a.sub, key, vin],
    );
    if (used.rows.length) throw new ApiError(409, "Request key already used");
    const root = await q.query<{ id: string }>(
      "SELECT id FROM cases WHERE tenant=$1 AND (vin_no IS NOT NULL OR rider=$2) AND vin_no IS NOT DISTINCT FROM $3::text ORDER BY ref LIMIT 1 FOR UPDATE",
      [a.tenant, a.sub, vin],
    );
    if (root.rows.length) {
      const id = root.rows[0].id;
      await append(q, a, id, body, false, key, undefined, content);
      return id;
    }
    const id = randomUUID();
    await q.query(
      "INSERT INTO cases(id,tenant,request_key,rider,customer,subject,channel,cs_id,vin_no) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [
        id,
        a.tenant,
        key,
        a.sub,
        a.name,
        subject,
        a.channel === "App" ? "Mobile app" : "Web chat",
        a.cs_id ?? null,
        vin,
      ],
    );
    await insert(q, a, id, body, "rider", key, undefined, content);
    return id;
  });
}
export async function send(
  a: Actor,
  id: string,
  body: string,
  note: boolean,
  key: string,
  replyTo?: string,
  content?: Content,
) {
  if (content && note) throw new ApiError(400, "Notes are text only");
  if (content) body = summary(content);
  return (await db()).tx((q) =>
    append(q, a, id, body, note, key, replyTo, content),
  );
}
async function append(
  q: Query,
  a: Actor,
  id: string,
  body: string,
  note: boolean,
  key: string,
  replyTo?: string,
  content?: Content,
) {
  if (note && a.role !== "agent")
    throw new ApiError(403, "Staff access required");
  const c = await ticket(q, a, id, true);
  if (
    replyTo &&
    (note ||
      !(
        await q.query(
          `SELECT id FROM messages WHERE case_id IN (${scope}) AND id=$2 AND kind<>'note'`,
          [id, replyTo],
        )
      ).rows.length)
  )
    throw new ApiError(400, "Reply unavailable");
  const kind = note ? "note" : a.role;
  const prev = await q.query<{
    id: string;
    content: unknown;
    body: string;
    kind: string;
    reply_to: string | null;
  }>(
    "SELECT id,content,body,kind,reply_to FROM messages WHERE case_id=$1 AND sender=$2 AND request_key=$3",
    [id, a.sub, key],
  );
  if (prev.rows[0]) {
    if (
      !sameContent(prev.rows[0].content, prev.rows[0].id, content) ||
      prev.rows[0].body !== body ||
      prev.rows[0].kind !== kind ||
      prev.rows[0].reply_to !== (replyTo ?? null)
    )
      throw new ApiError(409, "Request key already used");
    return;
  }
  if (c.status === "Closed" && !note && !a.channel)
    throw new ApiError(409, "Reopen the case first");
  await insert(q, a, id, body, kind, key, replyTo, content);
  await q.query(
    "UPDATE cases SET updated_at=now(),version=version+1,assignee_ids=CASE WHEN owner IS NULL AND $2::text IS NOT NULL THEN ARRAY[$4::text] ELSE assignee_ids END,owner=coalesce(owner,$2),status=CASE WHEN $3 AND status IN ('Closed','Awaiting confirmation') THEN CASE WHEN owner IS NULL THEN 'New' ELSE 'In progress' END WHEN status='New' AND $2::text IS NOT NULL THEN 'In progress' ELSE status END WHERE id=$1",
    [id, a.role === "agent" && !note ? a.name : null, !note, a.sub],
  );
}
export type Action = "claim" | "resolve" | "close" | "reopen";
export async function transition(
  a: Actor,
  id: string,
  action: Action,
  version: number,
) {
  await (
    await db()
  ).tx(async (q) => {
    const c = await ticket(q, a, id, true);
    if (c.version !== version)
      throw new ApiError(409, "Case changed. Refresh and try again.");
    const allowed =
      a.role === "agent"
        ? (action === "claim" && c.status === "New") ||
          (action === "resolve" && c.status === "In progress")
        : (action === "close" && c.status === "Awaiting confirmation") ||
          (action === "reopen" &&
            ["Closed", "Awaiting confirmation"].includes(c.status));
    if (!allowed) throw new ApiError(403, "Action unavailable");
    const status = {
      claim: "In progress",
      resolve: "Awaiting confirmation",
      close: "Closed",
      reopen: "In progress",
    }[action];
    await q.query(
      "UPDATE cases SET status=$2,assignee_ids=CASE WHEN owner IS NULL AND $3::text IS NOT NULL THEN ARRAY[$4::text] ELSE assignee_ids END,owner=coalesce(owner,$3),updated_at=now(),version=version+1 WHERE id=$1",
      [id, status, a.role === "agent" ? a.name : null, a.sub],
    );
  });
}
export async function seedPreview(tenant: string) {
  await (
    await db()
  ).tx(async (q) => {
    const mark = await q.query(
      "INSERT INTO previews(tenant) VALUES($1) ON CONFLICT DO NOTHING RETURNING tenant",
      [tenant],
    );
    if (!mark.rows.length) return;
    const customers = [
      ["Priya Nair", "Service appointment", "Service"],
      ["Rahul Menon", "App pairing failed", "Connectivity"],
      ["Sneha Iyer", "When is my service due?", "Service"],
      ["Deepak S.", "Firmware update", "Software"],
      ["Arjun Kumar", "Charging not starting", "Charging"],
    ];
    for (const [name, subject, category] of customers) {
      const id = randomUUID(),
        active = name === "Arjun Kumar",
        key = randomUUID();
      const rider = {
        tenant,
        sub: "rider:" + name,
        name,
        role: "rider" as const,
      };
      await q.query(
        "INSERT INTO cases(id,tenant,request_key,rider,customer,subject,category,owner,status,updated_at,assignee_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),$10)",
        [
          id,
          tenant,
          key,
          rider.sub,
          name,
          subject,
          category,
          active ? "Meera S." : null,
          active ? "In progress" : "New",
          active ? ["agent:meera"] : [],
        ],
      );
      await insert(
        q,
        rider,
        id,
        active
          ? "My T30 is connected to the charger, but charging is not starting. Can you help?"
          : subject,
        "rider",
        key,
      );
      if (active) {
        const agent = {
          tenant,
          sub: "agent:meera",
          role: "agent" as const,
          name: "Meera S.",
        };
        await insert(
          q,
          agent,
          id,
          "Hi Arjun, what do you see on the charger display?",
          "agent",
          randomUUID(),
        );
        await insert(
          q,
          rider,
          id,
          "The display turns on, but the charging indicator stays off.",
          "rider",
          randomUUID(),
        );
        await insert(
          q,
          agent,
          id,
          "Confirm the display message before routing to the service team.",
          "note",
          randomUUID(),
        );
      }
    }
  });
}
