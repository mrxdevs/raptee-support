import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  acknowledge,
  editMessage,
  completedSessions,
  endSession,
  requestFeedback,
  submitFeedback,
  createCase,
  history,
  list,
  seedPreview,
  send,
  transition,
} from "../src/chat/service";
import type { Actor } from "../src/chat/types";
import { sessionDuration } from "../src/ui/conversation";
process.env.AUTH_MODE = "preview";
process.env.PREVIEW_DATA_DIR = "memory://";
const rider: Actor = {
  sub: "r1",
  tenant: "test",
  role: "rider",
  name: "Test Rider",
};
const agent: Actor = {
  sub: "a1",
  tenant: "test",
  role: "agent",
  name: "Test Agent",
};
test("agents can end a shared session and only a fresh rider message starts another", async () => {
  const customer = { ...rider, sub: randomUUID(), tenant: randomUUID() };
  const staff = { ...agent, tenant: customer.tenant };
  const id = await createCase(customer, "Help", "First", randomUUID());
  const current = async () =>
    (await history(staff, id, 0, true)).item.active_session;
  const first = await current();
  assert.ok(first && first.elapsed_ms >= 0);
  assert.equal(
    (await history(customer, id, 0, true)).item.active_session,
    undefined,
  );
  await assert.rejects(completedSessions(customer, id), { status: 403 });
  await assert.rejects(endSession(customer, id, first.id), { status: 403 });
  await assert.rejects(endSession(agent, id, first.id), { status: 404 });
  const key = randomUUID();
  await send(customer, id, "Again", false, key);
  await send(staff, id, "Private", true, randomUUID());
  await send(staff, id, "Public", false, randomUUID());
  assert.equal((await current())?.id, first.id);
  const results = await Promise.allSettled([
    endSession(staff, id, first.id),
    endSession(staff, id, first.id),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await history(staff, id, 0, true)).item.status, "In progress");
  await send(customer, id, "Again", false, key);
  await send(staff, id, "Note", true, randomUUID());
  await send(staff, id, "Reply", false, randomUUID());
  assert.equal(await current(), null);
  await send(customer, id, "Next", false, randomUUID());
  const second = await current();
  assert.ok(second && second.id !== first.id);
  await assert.rejects(endSession(staff, id, first.id), { status: 409 });
  assert.equal((await current())?.id, second.id);
  await endSession(staff, id, second.id);
  const logs = await completedSessions(staff, id);
  assert.deepEqual(
    logs.map((row) => row.id),
    [second.id, first.id],
  );
  assert.equal(logs[1].agent_name, staff.name);
  assert.ok(logs[1].duration_ms > 0);
  const chat = (await history(staff, id, 0, true)).messages;
  const transcripts = logs.map((log) =>
    log.message_ids.map((mid) => chat.find((m) => m.id === mid)?.body),
  );
  assert.deepEqual(transcripts, [["Next"], ["First", "Again", "Public"]]);
  assert.equal(sessionDuration(90061000), "25:01:01");
});

test("session review includes the entire opening exchange with equal timestamps", async () => {
  const staff = { ...agent, tenant: randomUUID() };
  await seedPreview(staff.tenant);
  const chat = (await list(staff)).find(
    (row) => row.customer === "Arjun Kumar",
  )!;
  const { item, messages } = await history(staff, chat.id, 0, true);
  await endSession(staff, chat.id, item.active_session!.id);
  const [session] = await completedSessions(staff, chat.id);
  assert.equal(messages.length, 4);
  assert.deepEqual(
    session.message_ids,
    messages.slice(0, 3).map((m) => m.id),
  );
});

test("durable chat contract and role boundaries", async () => {
  const key = randomUUID();
  const [id, replayed] = await Promise.all([
    createCase(rider, "Charging", "Please help", key),
    createCase(rider, "Charging", "Please help", key),
  ]);
  assert.equal(id, replayed);
  await assert.rejects(
    createCase(rider, "Other", "Changed", key),
    /already used/,
  );
  const replyKey = randomUUID();
  await Promise.all([
    send(agent, id, "Checking", false, replyKey),
    send(agent, id, "Checking", false, replyKey),
  ]);
  await send(agent, id, "Internal only", true, randomUUID());
  assert.equal((await history(agent, id, 0, true)).messages.length, 3);
  assert.deepEqual(
    (await history(rider, id, 0)).messages.map((m) => m.body),
    ["Please help", "Checking"],
  );
  assert.equal((await list({ ...rider, sub: "another" })).length, 0);
  await assert.rejects(
    history({ ...rider, sub: "another" }, id, 0),
    /unavailable/,
  );
  await assert.rejects(
    history({ ...agent, tenant: "another" }, id, 0),
    /unavailable/,
  );
  await assert.rejects(
    send(rider, id, "hidden", true, randomUUID()),
    /Staff access/,
  );
  let c = (await history(agent, id, 0, true)).item;
  await assert.rejects(
    transition(agent, id, "resolve", c.version - 1),
    /changed/,
  );
  await transition(agent, id, "resolve", c.version);
  c = (await history(rider, id, 0)).item;
  await transition(rider, id, "close", c.version);
  await assert.rejects(send(rider, id, "More", false, randomUUID()), /Reopen/);
  c = (await history(rider, id, 0)).item;
  await transition(rider, id, "reopen", c.version);
  assert.equal((await history(rider, id, 0)).item.status, "In progress");
});

test("one timeline, private notes, quotes and role receipts", async () => {
  const r = { ...rider, channel: "Web" as const, tenant: "shared" },
    a = { ...agent, tenant: r.tenant };
  const id = await createCase(r, "Support", "Hello", randomUUID());
  assert.equal(
    await createCase({ ...r, channel: "App" }, "Other", "Again", randomUUID()),
    id,
  );
  const [inbox] = await list(a);
  assert.equal(inbox.unread, 2);
  assert.equal(inbox.latest, "Again");
  const first = (await history(a, id, 0, true)).messages[0];
  await acknowledge(r, id, [first.id], true);
  assert.equal((await list(a))[0].unread, 2);
  await acknowledge(a, id, [first.id], false);
  assert.ok((await history(r, id, 0)).messages[0].delivered_at);
  await acknowledge(a, id, [first.id], true);
  assert.equal((await list(a))[0].unread, 1);
  await send(a, id, "team", true, randomUUID());
  assert.equal((await history(a, id, 0)).messages.length, 2);
  assert.equal((await history(r, id, 0, true)).messages.length, 2);
  const note = (await history(a, id, 0, true)).messages[2];
  await assert.rejects(
    send(r, id, "quote", false, randomUUID(), note.id),
    /Reply unavailable/,
  );
  await send(a, id, "Answer", false, randomUUID(), first.id);
  const visible = (await history(r, id, 0)).messages;
  assert.equal(visible.length, 3);
  assert.equal(visible[2].reply_to, first.id);
  assert.equal((await history(r, id, 2)).messages[0].quote?.body, "Hello");
  await send(r, id, "thanks", false, randomUUID(), visible[2].id);
  assert.equal(
    (await history(a, id, 0, true)).messages.at(-1)?.reply_to,
    visible[2].id,
  );
  assert.equal((await list(a))[0].latest, "thanks");
  const last = (await history(a, id, 0, true)).messages.at(-1)!;
  assert.equal(last.quote?.body, "Answer");
  assert.equal((await list(a))[0].unread, 2);
  await acknowledge(a, id, [last.id], true);
  assert.equal((await list(a))[0].unread, 0);
  const sync = await history(r, id, 4);
  assert.ok(
    sync.receipts.some(
      (row) => row.id === last.id && row.read_at && row.delivered_at,
    ),
  );
  await send(r, id, "Later", false, randomUUID());
  await acknowledge(a, id, [last.id], true);
  assert.equal((await list(a))[0].unread, 1);
});

test("agent ownership and quotes follow the sender, even for identical names", async () => {
  const r = { ...rider, tenant: randomUUID() };
  const a = { ...agent, tenant: r.tenant };
  const teammate = { ...a, sub: "a2" };
  const id = await createCase(r, "Support", "Question", randomUUID());
  await send(a, id, "First", false, randomUUID());
  const first = (await history(teammate, id, 0)).messages[1];
  assert.equal(first.mine, false);
  assert.equal(first.author, a.name);
  assert.ok(!("sender" in first));
  await send(teammate, id, "Second", false, randomUUID(), first.id);
  const own = (await history(teammate, id, 2)).messages[0];
  assert.equal(own.mine, true);
  assert.equal(own.quote?.mine, false);
  const other = (await history(a, id, 2)).messages[0];
  assert.equal(other.mine, false);
  assert.equal(other.quote?.mine, true);
});

test("rider sees individual agent names and owns only rider replies", async () => {
  const r = { ...rider, tenant: randomUUID() };
  const a = { ...agent, tenant: r.tenant };
  const teammate = { ...a, sub: "a2", name: "Second agent" };
  const id = await createCase(r, "Support", "Question", randomUUID());
  const question = (await history(r, id, 0)).messages[0];
  await send(a, id, "Checking", false, randomUUID(), question.id);
  await send(teammate, id, "Handoff", true, randomUUID());
  await send(teammate, id, "Update", false, randomUUID());
  const messages = (await history(r, id, 0)).messages;
  assert.deepEqual(
    messages.map((m) => [m.author, m.mine]),
    [
      [r.name, true],
      [a.name, false],
      [teammate.name, false],
    ],
  );
  assert.equal(messages[1].quote?.mine, true);
  await send(r, id, "Thanks", false, randomUUID(), messages[2].id);
  const reply = (await history(r, id, 3)).messages[0];
  assert.equal(reply.mine, true);
  assert.equal(reply.quote?.author, teammate.name);
  assert.equal(reply.quote?.mine, false);
});

test("a session can receive one rider rating without restarting the clock", async () => {
  const customer = { ...rider, tenant: randomUUID() },
    staff = { ...agent, tenant: customer.tenant };
  const id = await createCase(customer, "Help", "Hello", randomUUID());
  const { id: session, session_no } = (await history(staff, id, 0, true)).item
    .active_session!;
  assert.ok(session_no > 0);
  await assert.rejects(requestFeedback(customer, id, session), { status: 403 });
  await assert.rejects(submitFeedback(customer, id, session, 4, ""), {
    status: 409,
  });
  await endSession(staff, id, session);
  await Promise.all([
    requestFeedback(staff, id, session),
    requestFeedback(staff, id, session),
  ]);
  const chat = await history(customer, id, 0);
  assert.equal(chat.messages.length, 2);
  assert.equal(chat.item.feedback?.[0].session_no, undefined);
  assert.equal(chat.item.feedback?.[0].message_id, chat.messages[1].id);
  await assert.rejects(
    editMessage(staff, id, chat.messages[1].id, "change template"),
    { status: 409 },
  );
  const other = { ...customer, sub: randomUUID() };
  const otherId = await createCase(other, "Help", "Hi", randomUUID());
  await assert.rejects(requestFeedback(staff, otherId, session), {
    status: 404,
  });
  await assert.rejects(submitFeedback(other, id, session, 4, ""), {
    status: 404,
  });
  await assert.rejects(submitFeedback(staff, id, session, 4, ""), {
    status: 403,
  });
  await assert.rejects(submitFeedback(customer, id, session, 6, ""), {
    status: 400,
  });
  await assert.rejects(
    submitFeedback(customer, id, session, 4, "a".repeat(101)),
    { status: 400 },
  );
  await submitFeedback(customer, id, session, 5, "Very helpful");
  await assert.rejects(submitFeedback(customer, id, session, 1, ""), {
    status: 409,
  });
  const latest = await history(staff, id, 2, true);
  assert.equal(latest.item.active_session, null);
  assert.equal(latest.messages.length, 0);
  assert.deepEqual(latest.item.feedback, [
    {
      session_no,
      session_id: session,
      message_id: chat.messages[1].id,
      rating: 5,
      comment: "Very helpful",
    },
  ]);
  await send(customer, id, "New question", false, randomUUID());
  const next = (await history(staff, id, 0, true)).item.active_session!.id;
  assert.notEqual(session, next);
  await requestFeedback(staff, id, next);
  await submitFeedback(customer, id, next, 3, "");
  await endSession(staff, id, next);
  assert.equal((await history(staff, id, 0, true)).item.feedback?.length, 2);
});

test("personal receipts, text edit permissions, sync and expiry", async () => {
  const tenant = randomUUID(),
    r = { ...rider, tenant },
    a = { ...agent, tenant },
    b = { ...a, sub: "other", name: "Second agent" };
  const id = await createCase(r, "Test", "Hi", randomUUID());
  const first = (await history(a, id, 0)).messages[0];
  await acknowledge(a, id, [first.id], false);
  await acknowledge(b, id, [first.id], true);
  const saved = (await history(r, id, 0)).messages[0];
  assert.equal(saved.recipients?.length, 2);
  assert.equal(saved.recipients?.find((x) => x.name === a.name)?.read_at, null);
  assert.ok(saved.recipients?.find((x) => x.name === b.name)?.read_at);
  await editMessage(r, id, first.id, "Hello");
  assert.equal((await history(a, id, 1)).receipts[0].body, "Hello");
  await send(a, id, "OK", false, randomUUID(), first.id);
  const sent = (await history(a, id, 1)).messages[0];
  assert.equal(sent.quote?.body, "Hello");
  await assert.rejects(editMessage(b, id, sent.id, "No"), { status: 409 });
  await assert.rejects(editMessage(r, id, sent.id, "No"), { status: 409 });
  await editMessage(a, id, sent.id, "Yes");
  assert.ok((await history(r, id, 1)).messages[0].edited_at);
  assert.equal((await list(a))[0].last_author, a.name);
  const { db } = await import("../src/db");
  await (
    await db()
  ).query(
    "UPDATE messages SET created_at=now()-interval '15 minutes' WHERE id=$1",
    [sent.id],
  );
  await assert.rejects(editMessage(a, id, sent.id, "Late"), { status: 409 });
});

test("support codes follow customers across conversations and scope searches to the workspace", async () => {
  const { db } = await import("../src/db");
  const cs_id = randomUUID(),
    tenant = randomUUID();
  await (await db()).query("INSERT INTO customers(cs_id) VALUES($1)", [cs_id]);
  const r = {
    ...rider,
    tenant,
    cs_id,
    devices: [
      { vin_no: "TEST", user_type: "owner", model: null, reg_no: null },
    ],
  };
  const a = { ...agent, tenant };
  const id = await createCase(r, "General", "Hello", randomUUID());
  await createCase(r, "Vehicle", "Help", randomUUID(), "TEST");
  const code = (await history(a, id, 0, true)).item.support_code!;
  assert.match(code, /^C-\d{6,}$/);
  assert.equal((await list(a, 0, "All", code)).length, 2);
  assert.equal((await list(agent, 0, "All", code)).length, 0);
  assert.equal((await list(a, 0, "All", "C-000000")).length, 0);
  assert.equal((await list(r))[0].support_code, undefined);
});
