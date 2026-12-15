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
  "id, 'RAP-SUP-'||lpad(ref::text,greatest(4,length(ref::text)), '0') AS ref, subject, customer, category, channel, status, owner, version, updated_at";
async function ticket(q: Query, a: Actor, id: string, lock = false) {
  const r = await q.query<Ticket>(
    "SELECT " +
      fields +
      " FROM cases WHERE tenant=$1 AND id=$2 AND ($3 OR rider=$4)" +
      (lock ? " FOR UPDATE" : ""),
    [a.tenant, id, a.role === "agent", a.sub],
  );
  if (!r.rows[0]) throw new ApiError(404, "Case unavailable");
  return r.rows[0];
}
export async function list(a: Actor, offset = 0) {
  return (
    await (
      await db()
    ).query<Ticket>(
      "SELECT " +
        fields +
        " FROM cases WHERE tenant=$1 AND ($2 OR rider=$3) ORDER BY updated_at DESC,id LIMIT 50 OFFSET $4",
      [a.tenant, a.role === "agent", a.sub, offset],
    )
  ).rows;
}
export async function history(a: Actor, id: string, after: number) {
  const q = await db();
  const item = await ticket(q, a, id);
  const rows = await q.query<Message>(
    "SELECT id,seq,kind,author,body,created_at FROM messages WHERE case_id=$1 AND seq>$2 AND ($3 OR kind<>'note') ORDER BY seq LIMIT 100",
    [id, after, a.role === "agent"],
  );
  return { item, messages: rows.rows };
}
async function insert(
  q: Query,
  a: Actor,
  id: string,
  body: string,
  kind: string,
  key: string,
) {
  await q.query(
    "INSERT INTO messages(id,case_id,seq,kind,author,sender,body,request_key) SELECT $1,$2,coalesce(max(seq),0)+1,$3,$4,$5,$6,$7 FROM messages WHERE case_id=$2",
    [randomUUID(), id, kind, a.name, a.sub, body, key],
  );
}
export async function createCase(
  a: Actor,
  subject: string,
  body: string,
  key: string,
) {
  if (a.role !== "rider") throw new ApiError(403, "Rider access required");
  return (await db()).tx(async (q) => {
    const id = randomUUID();
    const created = await q.query<{ id: string }>(
      "INSERT INTO cases(id,tenant,request_key,rider,customer,subject) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant,rider,request_key) DO NOTHING RETURNING id",
      [id, a.tenant, key, a.sub, a.name, subject],
    );
    if (created.rows.length) {
      await insert(q, a, id, body, "rider", key);
      return id;
    }
    const existing = await q.query<{
      id: string;
      subject: string;
      body: string;
    }>(
      "SELECT c.id,c.subject,m.body FROM cases c JOIN messages m ON m.case_id=c.id AND m.seq=1 WHERE tenant=$1 AND rider=$2 AND c.request_key=$3",
      [a.tenant, a.sub, key],
    );
    if (existing.rows[0].subject !== subject || existing.rows[0].body !== body)
      throw new ApiError(409, "Request key already used");
    return existing.rows[0].id;
  });
}
export async function send(
  a: Actor,
  id: string,
  body: string,
  note: boolean,
  key: string,
) {
  if (note && a.role !== "agent")
    throw new ApiError(403, "Staff access required");
  await (
    await db()
  ).tx(async (q) => {
    const c = await ticket(q, a, id, true),
      kind = note ? "note" : a.role;
    const prev = await q.query<{ body: string; kind: string }>(
      "SELECT body,kind FROM messages WHERE case_id=$1 AND sender=$2 AND request_key=$3",
      [id, a.sub, key],
    );
    if (prev.rows[0]) {
      if (prev.rows[0].body !== body || prev.rows[0].kind !== kind)
        throw new ApiError(409, "Request key already used");
      return;
    }
    if (c.status === "Closed" && !note)
      throw new ApiError(409, "Reopen the case first");
    await insert(q, a, id, body, kind, key);
    await q.query(
      "UPDATE cases SET updated_at=now(),version=version+1,owner=coalesce(owner,$2),status=CASE WHEN status='New' AND $2::text IS NOT NULL THEN 'In progress' ELSE status END WHERE id=$1",
      [id, a.role === "agent" && !note ? a.name : null],
    );
  });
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
