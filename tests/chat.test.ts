import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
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
  assert.equal((await history(agent, id, 0)).messages.length, 3);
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
  let c = (await history(agent, id, 0)).item;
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
