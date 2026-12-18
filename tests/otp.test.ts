import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { POST } from "../app/api/v1/auth/otp/route";
test("ambiguous SMS receipt keeps the issued code valid and a blocked resend preserves it", async (t) => {
  const db = new PGlite("memory://");
  const orig = globalThis.fetch;
  const shared = globalThis as typeof globalThis & { rapteeDb?: unknown };
  const prev = shared.rapteeDb;
  const saved = { ...process.env };
  t.after(async () => {
    globalThis.fetch = orig;
    shared.rapteeDb = prev;
    process.env = saved;
    await db.close();
  });
  await db.exec(
    "CREATE TABLE support_codes(id uuid PRIMARY KEY,target text,digest text,attempts int DEFAULT 0,used boolean DEFAULT false,created_at timestamptz DEFAULT now())",
  );
  shared.rapteeDb = Promise.resolve({
    query: db.query.bind(db),
    tx: db.transaction.bind(db),
  });
  const origin = "https://support.example";
  process.env = {
    ...saved,
    AUTH_MODE: "support",
    PUBLIC_ORIGIN: origin,
    SESSION_SECRET: "x".repeat(40),
    JWT_SECRET: "y".repeat(40),
    QUIKBERRY_BASE_URL: "https://rest.qikberry.ai",
    QUIKBERRY_AUTH: "test",
  };
  let code = "",
    checks = 0,
    checkedUrl = "";
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("qikberry.ai")) {
      code = JSON.parse(String(init?.body)).message.match(/\d{4}/)[0];
      return new Response(null, { status: 202 });
    }
    checks++;
    checkedUrl = String(url);
    return new Response(null, { status: 403 });
  };
  const call = (body: object) =>
    POST(
      new Request(origin, {
        method: "POST",
        headers: { origin },
        body: JSON.stringify(body),
      }),
    );
  const start = { action: "start", target: "+910000000000" };
  const { challengeId } = await (await call(start)).json();
  assert.ok(challengeId);
  assert.equal((await call(start)).status, 429);
  const verify = { action: "verify", challengeId, code };
  assert.equal(
    (await (await call(verify)).json()).error,
    "DMS could not verify the rider",
  );
  assert.equal(
    (await (await call(verify)).json()).error,
    "Invalid or expired code",
  );
  assert.equal(checks, 1);
  assert.equal(
    checkedUrl,
    "https://dinobackend.catalystappsail.in/api/v1/app/checkDeviceAccess",
  );
});
