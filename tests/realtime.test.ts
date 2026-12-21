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
import { subscribe } from "../src/db/events";
process.env.DATABASE_URL = "";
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
test("receipts refresh both chat views once per changed batch", async (t) => {
  const r = { ...rider, tenant: randomUUID() };
  const a = { ...agent, tenant: r.tenant };
  const id = await createCase(r, "Support", "Hello", randomUUID());
  await send(r, id, "More", false, randomUUID());
  await send(a, id, "Checking", false, randomUUID());
  const [first, second, reply] = (await history(r, id, 0)).messages;
  const notices = [0, 0, 0, 0];
  const actors = [r, a, { ...r, sub: "other" }, { ...a, tenant: "other" }];
  for (const [index, actor] of actors.entries()) {
    t.after(await subscribe(actor, () => notices[index]++));
  }
  await acknowledge(a, id, [first.id, second.id], false);
  assert.deepEqual(notices, [1, 1, 0, 0]);
  await acknowledge(a, id, [second.id], true);
  assert.deepEqual(notices, [2, 2, 0, 0]);
  await acknowledge(a, id, [second.id], true);
  await acknowledge(a, id, [reply.id], true);
  assert.deepEqual(notices, [2, 2, 0, 0]);
  await acknowledge(r, id, [reply.id], true);
  assert.deepEqual(notices, [3, 3, 0, 0]);
});

import { scheduleSync } from "../src/ui/useInbox";
test("events during a request produce one immediate follow-up and stop on unmount", async () => {
  const listeners = new Set<() => void>();
  let calls = 0;
  let finish!: () => void;
  const stop = scheduleSync(
    listeners,
    () => {
      calls++;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    },
    10000,
  );
  const notify = () => listeners.forEach((sync) => sync());
  notify();
  notify();
  assert.equal(calls, 1);
  finish();
  await Promise.resolve();
  assert.equal(calls, 2);
  notify();
  stop();
  finish();
  await Promise.resolve();
  assert.equal(calls, 2);
  assert.equal(listeners.size, 0);
});
