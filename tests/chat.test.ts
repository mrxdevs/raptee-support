import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  acknowledge,
  createCase,
  history,
  list,
  send,
  transition,
} from "../src/chat/service";
import type { Actor } from "../src/chat/types";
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
  assert.deepEqual(messages.map((m) => [m.author, m.mine]), [
    [r.name, true],
    [a.name, false],
    [teammate.name, false],
  ]);
  assert.equal(messages[1].quote?.mine, true);
  await send(r, id, "Thanks", false, randomUUID(), messages[2].id);
  const reply = (await history(r, id, 3)).messages[0];
  assert.equal(reply.mine, true);
  assert.equal(reply.quote?.author, teammate.name);
  assert.equal(reply.quote?.mine, false);
});
