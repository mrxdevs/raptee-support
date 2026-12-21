import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { Actor } from "../src/chat/types";
test("shared browser preserves admin and rider access independently", async (t) => {
  const req = createRequire(import.meta.url);
  const next = req("next/headers");
  const cookies = new Map<string, string>();
  const headers = new Headers({ origin: "https://example.invalid" });
  const saved = { ...process.env };
  const shared = globalThis as typeof globalThis & { rapteeDb?: unknown };
  const old = shared.rapteeDb;
  t.after(() => {
    process.env = saved;
    shared.rapteeDb = old;
  });
  process.env = {
    ...saved,
    AUTH_MODE: "support",
    SESSION_SECRET: "x".repeat(64),
    PUBLIC_ORIGIN: "https://example.invalid",
  };
  t.mock.method(next, "headers", async () => headers);
  t.mock.method(next, "cookies", async () => ({
    has: (k: string) => cookies.has(k),
    get: (k: string) => ({ value: cookies.get(k) }),
    set: (k: string, v: string) => cookies.set(k, v),
    delete: (k: string) => cookies.delete(k),
  }));
  shared.rapteeDb = Promise.resolve({
    query: async () => ({
      rows: [{ id: "1", name: "Staff", admin: true, revision: 1 }],
    }),
  });
  const { actor, signIn, writeToken } = await import("../src/auth/session");
  const { DELETE } = await import("../app/api/session/route");
  const agent: Actor = {
    tenant: "raptee",
    name: "Staff",
    role: "agent",
    email: "staff@example.invalid",
    channel: "Web",
    sub: "staff:1",
    revision: 1,
  };
  const rider: Actor = {
    tenant: "raptee",
    name: "Rider",
    role: "rider",
    channel: "Web",
    sub: "dms:123",
  };
  await writeToken("raptee-session", agent, 300);
  assert.equal((await actor()).admin, true);
  headers.set("referer", "https://example.invalid/rider");
  await assert.rejects(actor("agent"));
  headers.delete("referer");
  await assert.rejects(actor("rider"));
  await signIn(rider);
  await signIn(agent);
  assert.equal((await actor("agent")).admin, true);
  assert.equal((await actor("rider")).sub, rider.sub);
  const newRider = { ...rider, sub: "rider-phone:" + "a".repeat(64) };
  await signIn(newRider);
  await assert.rejects(actor("rider"),/Sign in again/);
  await signIn(rider);
  headers.set("referer", "https://example.invalid/widget");
  assert.equal((await actor("agent")).role, "rider");
  headers.delete("referer");
  headers.set("x-support-surface", "agent");
  assert.equal(
    (
      await DELETE(
        new Request("https://example.invalid/api/session", {
          method: "DELETE",
          headers,
        }),
      )
    ).status,
    200,
  );
  await assert.rejects(actor("agent"));
  assert.equal((await actor("rider")).sub, rider.sub);
  await signIn(agent);
  headers.set("x-support-surface", "rider");
  await DELETE(
    new Request("https://example.invalid/api/session", {
      method: "DELETE",
      headers,
    }),
  );
  await assert.rejects(actor("rider"));
  assert.equal((await actor("agent")).admin, true);
});

test("preview tabs keep separate roles in the same workspace", async (t) => {
  const next = createRequire(import.meta.url)("next/headers");
  const jar = new Map<string, string>();
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = { ...saved, AUTH_MODE: "preview", SESSION_SECRET: "x".repeat(64) };
  t.mock.method(next, "headers", async () => new Headers());
  t.mock.method(next, "cookies", async () => ({
    has: (k: string) => jar.has(k),
    get: (k: string) => ({ value: jar.get(k) }),
    set: (k: string, v: string) => jar.set(k, v),
  }));
  const { actor, signIn, writeToken } = await import("../src/auth/session");
  const agent = { tenant: "demo", name: "Meera", sub: "a", role: "agent" as const };
  await writeToken("raptee-session", agent, 300);
  await assert.rejects(actor("rider"));
  await signIn(agent);
  await signIn({ tenant: "demo", name: "Arjun", sub: "r", role: "rider" });
  assert.equal((await actor("agent")).sub, "a");
  assert.equal((await actor("rider")).sub, "r");
  assert.equal((await actor("agent")).tenant, (await actor("rider")).tenant);
});
