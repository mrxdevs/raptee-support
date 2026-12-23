import { type Content, summary } from "./content";
import {
  encodeContent,
  decodeContent,
  sameContent,
  linkUploads,
  retentionDays,
} from "./attachments";
import { randomUUID } from "node:crypto";
import { db, type Query } from "../db";
import type { Actor, Ticket, Message } from "./types";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const fields =
  "id, cs_id, vin_no, (SELECT ca.user_type FROM customer_assets ca WHERE ca.cs_id=t.cs_id AND ca.vin_no=t.vin_no) AS user_type, 'RAP-SUP-'||lpad(ref::text,greatest(4,length(ref::text)), '0') AS ref, subject, coalesce((SELECT device_name FROM customers WHERE cs_id=coalesce(t.cs_id,t.name_customer_id)), t.customer) AS customer, category, channel, status, owner, version, updated_at";
export async function ticket(
  q: Query,
  a: Actor,
  id: string,
  lock = false,
  staffView = false,
) {
  // A shared VIN or legacy display label does not establish phone ownership.
  const contact = staffView && a.role === "agent"
    ? `, (SELECT identifier FROM customer_identities
          WHERE cs_id=t.cs_id AND provider='phone' AND verified_at IS NOT NULL
            AND identifier ~ '^[+][1-9][0-9]{7,14}$') AS customer_phone`
    : "";
  const r = await q.query<Ticket>(
    "SELECT " +
      fields +
      contact +
      " FROM cases t WHERE tenant=$1 AND id=$2 AND ($3 OR (rider=$4 AND (vin_no IS NULL OR vin_no=ANY($5::text[]))))" +
      (lock ? " FOR UPDATE" : ""),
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
// Keep old case IDs and messages intact. The earliest case anchors each rider and VIN timeline.
const scope =
  "SELECT c.id FROM cases c JOIN cases root ON root.id=$1 AND c.tenant=root.tenant AND c.rider=root.rider AND c.vin_no IS NOT DISTINCT FROM root.vin_no";
export async function list(a: Actor, offset = 0) {
  const result = await (
    await db()
  ).query<Ticket>(
    `
 WITH roots AS (SELECT DISTINCT ON (rider,vin_no) * FROM cases WHERE tenant=$1 AND ($2 OR (rider=$3 AND (vin_no IS NULL OR vin_no=ANY($6::text[])))) ORDER BY rider,vin_no,ref),
 summaries AS (SELECT r.id AS root_id, count(*) FILTER (WHERE m.kind=$5 AND m.read_at IS NULL)::int AS unread,
 (array_agg(left(m.body,120) ORDER BY m.created_at DESC,m.seq DESC))[1] AS latest,
 (array_agg(m.id ORDER BY m.created_at DESC,m.seq DESC) FILTER(WHERE m.kind=$5 AND m.delivered_at IS NULL))[1:100] AS pending, (array_agg(m.kind ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_kind,
 (array_agg(m.delivered_at ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_delivered,
 (array_agg(m.read_at ORDER BY m.created_at DESC,m.seq DESC))[1] AS last_read,
 max(m.created_at) AS last_time FROM roots r JOIN cases c ON c.tenant=r.tenant AND c.rider=r.rider AND c.vin_no IS NOT DISTINCT FROM r.vin_no JOIN messages m ON m.case_id=c.id WHERE m.kind IN ('agent','rider') GROUP BY r.id)
 SELECT ${fields},unread,latest,pending,last_kind,last_delivered,last_read,last_time,sum(unread) OVER()::int AS total_unread FROM roots t JOIN summaries ON root_id=t.id
 ORDER BY last_time DESC,id LIMIT CASE WHEN $2 THEN 50 ELSE NULL END OFFSET $4`,
    [
      a.tenant,
      a.role === "agent",
      a.sub,
      offset,
      a.role === "agent" ? "rider" : "agent",
      a.devices?.map((d) => d.vin_no) ?? [],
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
         kind,CASE WHEN kind='rider' THEN $6::text ELSE author END AS author,(kind=$4 AND sender=$5) AS mine,body,channel,created_at,reply_to,delivered_at,read_at,CASE WHEN expires_at IS NULL OR expires_at>now() THEN content END AS content,coalesce(expires_at<=now(),false) AS expired
       FROM messages WHERE case_id IN (${scope})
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
          `SELECT id,delivered_at,read_at FROM messages WHERE case_id IN (${scope}) AND kind=$2 AND delivered_at IS NOT NULL AND greatest(delivered_at,read_at)>now()-interval '30 seconds'`,
          [id, a.role],
        )
      ).rows
    : [];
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
    `WITH changed AS (
     UPDATE messages SET delivered_at=coalesce(delivered_at,now()),read_at=CASE WHEN $4 THEN coalesce(read_at,now()) ELSE read_at END WHERE case_id IN (${scope}) AND kind=$3
     AND (id=ANY($2::uuid[]) OR ($4 AND (created_at,seq,id) <= (
       SELECT created_at,seq,id FROM messages WHERE case_id IN (${scope}) AND kind=$3
       AND id=ANY($2::uuid[]) ORDER BY created_at DESC,seq DESC,id DESC LIMIT 1
     ))) AND (delivered_at IS NULL OR ($4 AND read_at IS NULL))
     RETURNING 1
     )
     SELECT pg_notify('raptee_cases', json_build_object('tenant',tenant,'rider',rider)::text)
     FROM cases WHERE id=$1 AND EXISTS (SELECT 1 FROM changed)`,
    [id, ids, a.role === "agent" ? "rider" : "agent", read],
  );
}
export async function typing(a: Actor, id: string, isTyping: boolean) {
  const q = await db();
  await ticket(q, a, id);
  const result = await q.query<{ rider: string }>(
    "SELECT rider FROM cases WHERE tenant=$1 AND id=$2",
    [a.tenant, id],
  );
  const rider = result.rows[0]?.rider;
  if (!rider) throw new ApiError(404, "Case unavailable");
  await q.query(
    "SELECT pg_notify('raptee_cases',$1)",
    [
      JSON.stringify({
        type: "typing",
        tenant: a.tenant,
        rider,
        case_id: id,
        sub: a.sub,
        role: a.role,
        name: a.name,
        typing: isTyping,
      }),
    ],
  );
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
    const used = await q.query(
      "SELECT 1 FROM cases WHERE tenant=$1 AND rider=$2 AND request_key=$3 AND vin_no IS DISTINCT FROM $4::text",
      [a.tenant, a.sub, key, vin],
    );
    if (used.rows.length) throw new ApiError(409, "Request key already used");
    const root = await q.query<{ id: string }>(
      "SELECT id FROM cases WHERE tenant=$1 AND rider=$2 AND vin_no IS NOT DISTINCT FROM $3::text ORDER BY ref LIMIT 1 FOR UPDATE",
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
    "UPDATE cases SET updated_at=now(),version=version+1,owner=coalesce(owner,$2),status=CASE WHEN $3 AND status IN ('Closed','Awaiting confirmation') THEN CASE WHEN owner IS NULL THEN 'New' ELSE 'In progress' END WHEN status='New' AND $2::text IS NOT NULL THEN 'In progress' ELSE status END WHERE id=$1",
    [id, a.role === "agent" && !note ? a.name : null, !note],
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
      "UPDATE cases SET status=$2,owner=coalesce(owner,$3),updated_at=now(),version=version+1 WHERE id=$1",
      [id, status, a.role === "agent" ? a.name : null],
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
        "INSERT INTO cases(id,tenant,request_key,rider,customer,subject,category,owner,status,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp())",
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
