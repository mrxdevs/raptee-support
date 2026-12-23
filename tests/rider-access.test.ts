import assert from "node:assert/strict";
import { test } from "node:test";
import { jwtVerify, SignJWT } from "jose";
import { mobile, webRiderAfterOtp } from "../src/auth/mobile";
import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import {
  acknowledge,
  createCase,
  history,
  list,
  send,
  transition,
} from "../src/chat/service";
import { db } from "../src/db";

test("OTP to general chat, then add a VIN without losing the general chat", async (t) => {
  const store = await memoryDatabase();
  await store.query(
    "CREATE TABLE IF NOT EXISTS support_codes(id uuid PRIMARY KEY,target text,digest text,attempts int DEFAULT 0,used boolean DEFAULT false,created_at timestamptz DEFAULT now())",
  );
  const saved = process.env,
    origin = "https://support.example",
    phone = "+910000000007";
  process.env = {
    ...saved,
    AUTH_MODE: "support",
    PUBLIC_ORIGIN: origin,
    JWT_SECRET: "j".repeat(40),
    SESSION_SECRET: "s".repeat(40),
    QUIKBERRY_BASE_URL: "https://rest.qikberry.ai",
    QUIKBERRY_AUTH: "test",
  };
  t.after(() => {
    process.env = saved;
  });
  const next = createRequire(import.meta.url)("next/headers");
  const jar = new Map<string, string>();
  const headers = { origin, "x-support-surface": "rider" };
  t.mock.method(next, "headers", async () => new Headers(headers));
  t.mock.method(next, "cookies", async () => ({
    has: (k: string) => jar.has(k),
    get: (k: string) => ({ value: jar.get(k) }),
    set: (k: string, v: string) => jar.set(k, v),
  }));
  let code = "",
    devices: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (String(url).includes("qikberry.ai")) {
      code = JSON.parse(String(init.body)).message.match(/\d{4}/)[0];
      return Response.json({ status: "success" });
    }
    assert.ok(String(url).endsWith("/app/checkDeviceAccess"));
    return Response.json({ status: "success", devices });
  });
  const otp = await import("../app/api/v1/auth/otp/route");
  const conversations = await import("../app/api/conversations/route");
  const post = (body: object) =>
    new Request(origin, {
      headers,
      method: "POST",
      body: JSON.stringify(body),
    });
  const { challengeId } = await (
    await otp.POST(post({ action: "start", target: phone }))
  ).json();
  assert.equal(
    (await otp.POST(post({ action: "verify", challengeId, code }))).status,
    200,
  );
  const message = (vin_no?: string) =>
    conversations.POST(post({ body: "Help", key: randomUUID(), vin_no }));
  const { id } = await (await message()).json();
  assert.ok(id);
  assert.equal((await message("VIN7")).status, 403);
  devices = [
    { phone, vin_no: "VIN7", user_type: "primary", cust_name: " Test Rider " },
  ];
  assert.equal((await message("VIN7")).status, 200);
  const result = await conversations.GET(
    new Request(origin + "/api/conversations?include=devices", { headers }),
  );
  const data = await result.json();
  assert.equal(data.devices[0].vin_no, "VIN7");
  assert.equal(data.items.length, 2);
  assert.equal(data.items[0].customer, "Test Rider");
  assert.equal(data.items[1].customer, "Test Rider");
  assert.equal(
    data.items.find((i: { id: string }) => i.id === id).vin_no,
    null,
  );
  assert.equal(data.items[0].cs_id, data.items[1].cs_id);
});

async function memoryDatabase() {
  const saved = process.env;
  try {
    process.env = {
      ...saved,
      AUTH_MODE: "preview",
      DATABASE_URL: "",
      PREVIEW_DATA_DIR: "memory://",
    };
    return await db();
  } finally {
    process.env = saved;
  }
}

test("verified riders use phone-scoped device access even without a DMS lead", async (t) => {
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "preview",
    PREVIEW_DATA_DIR: "memory://",
    DATABASE_URL: "",
    JWT_SECRET: "j".repeat(40),
    SESSION_SECRET: "s".repeat(40),
  };
  t.after(() => {
    process.env = saved;
  });
  const phone = "+910000000001";
  const key = new TextEncoder().encode(process.env.JWT_SECRET);
  const token = await new SignJWT({ phoneNumber: phone, source: "app" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const device = {
    vin_no: "VIN1",
    user_type: "secondary",
    model: null,
    reg_no: null,
  };
  let devices: unknown[] = [{ ...device, phone, user_id: null }];
  const requests: [string, string][] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push([url, new Headers(init.headers).get("Authorization") ?? ""]);
    return Response.json({ status: "success", devices });
  });
  const web = await webRiderAfterOtp(phone);
  const app = await mobile("Bearer " + token, true);
  assert.equal(web.sub, app.actor.sub);
  assert.equal(web.cs_id, web.sub);
  assert.match(web.sub, /^[0-9a-f-]{36}$/);
  assert.ok(!web.sub.includes(phone));
  assert.deepEqual(app.devices, [device]);
  const endpoint =
    "https://dinobackend.catalystappsail.in/api/v1/app/checkDeviceAccess";
  assert.equal(requests.length, 2);
  assert.equal(requests[0][0], endpoint);
  const { payload } = await jwtVerify(requests[0][1].slice(7), key);
  assert.equal(payload.phoneNumber, phone);
  assert.equal(payload.source, "web");
  assert.deepEqual(requests[1], [endpoint, "Bearer " + token]);
  assert.equal(web.name, "Rider · 0001");

  devices = [{ ...device, phone: "+910000000002", user_id: null }];
  await assert.rejects(webRiderAfterOtp(phone), { status: 401 });
  devices = [{}];
  await assert.rejects(webRiderAfterOtp(phone), { status: 503 });
  devices = [];
  assert.deepEqual((await mobile("Bearer " + token, true)).devices, []);
  assert.equal((await webRiderAfterOtp(phone)).sub, web.sub);
  assert.notEqual((await webRiderAfterOtp("+910000000002")).sub, web.sub);
});

test("general, shared and multiple VIN histories stay private across login and revocation", async (t) => {
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "support",
    SESSION_SECRET: "s".repeat(40),
    JWT_SECRET: "j".repeat(40),
  };
  t.after(() => {
    process.env = saved;
  });
  await memoryDatabase();
  const phone = "+910000000003",
    other = "+910000000004";
  const old =
    "rider-phone:" +
    createHmac("sha256", process.env.SESSION_SECRET!)
      .update("support-rider:" + phone)
      .digest("hex");
  const general = await createCase(
    { sub: old, name: "Rider", role: "rider", tenant: "raptee" },
    "Help",
    "Original",
    randomUUID(),
  );
  const bike = { phone, vin_no: "VIN1", user_type: "primary" };
  let grants = [
    bike,
    { ...bike, vin_no: "VIN2" },
    { ...bike, phone: other, user_type: "secondary" },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ status: "success", devices: grants }),
  );
  const [a, b, again] = await Promise.all([
    webRiderAfterOtp(phone),
    webRiderAfterOtp(other),
    webRiderAfterOtp(phone),
  ]);
  assert.equal(a.cs_id, again.cs_id);
  assert.notEqual(a.cs_id, b.cs_id);
  const agent = {
    role: "agent" as const,
    tenant: "raptee",
    sub: "staff:test",
    name: "Agent",
  };
  assert.equal((await history(a, general, 0)).messages[0].body, "Original");
  assert.equal(await createCase(a, "Help", "General", randomUUID()), general);
  const v1 = await createCase(a, "Bike", "One", randomUUID(), "VIN1");
  const v2 = await createCase(a, "Bike", "Two", randomUUID(), "VIN2");
  const shared = await createCase(b, "Bike", "Private", randomUUID(), "VIN1");
  assert.notEqual(v1, shared);
  assert.equal((await list(a)).length, 3);
  assert.equal((await list(b))[0].user_type, "secondary");
  assert.equal((await history(agent, v1, 0)).item.cs_id, a.cs_id);
  assert.equal((await history(agent, v1, 0, true)).item.customer_phone, phone);
  assert.equal((await history(agent, shared, 0, true)).item.customer_phone, other);
  assert.equal((await history(a, v1, 0, true)).item.customer_phone, undefined);
  assert.equal((await history(agent, v1, 0)).item.customer_phone, undefined);
  assert.ok((await list(agent)).every((row) => !("customer_phone" in row)));
  assert.deepEqual(
    (await history(a, v2, 0)).messages.map((m) => m.body),
    ["Two"],
  );
  assert.equal((await history(a, general, 0)).messages.length, 2);
  await assert.rejects(history(b, v1, 0), { status: 404 });
  await assert.rejects(createCase(b, "Bike", "bad", randomUUID(), "VIN2"), {
    status: 403,
  });
  const first = (await history(a, v1, 0)).messages[0].id;
  await assert.rejects(send(a, v2, "bad", false, randomUUID(), first), {
    status: 400,
  });
  await acknowledge(agent, v2, [first], true);
  assert.equal((await list(agent)).find((i) => i.id === v1)?.unread, 1);

  const next = createRequire(import.meta.url)("next/headers");
  const jar = new Map<string, string>();
  t.mock.method(
    next,
    "headers",
    async () => new Headers({ "x-support-surface": "rider" }),
  );
  t.mock.method(next, "cookies", async () => ({
    has: (k: string) => jar.has(k),
    get: (k: string) => ({ value: jar.get(k) }),
    set: (k: string, v: string) => jar.set(k, v),
  }));
  const { signIn, actor } = await import("../src/auth/session");
  await signIn(a);
  grants = [];
  const revoked = await actor();
  assert.equal(revoked.cs_id, a.cs_id);
  assert.deepEqual(
    (await list(revoked)).map((i) => i.id),
    [general],
  );
  await assert.rejects(history(revoked, v1, 0), { status: 404 });
  await assert.rejects(send(revoked, v1, "blocked", false, randomUUID()), {
    status: 404,
  });
  await assert.rejects(acknowledge(revoked, v1, [first], true), {
    status: 404,
  });
  await assert.rejects(transition(revoked, v1, "close", 1), { status: 404 });
  assert.equal((await history(agent, v1, 0)).item.user_type, null);
  assert.equal(
    (
      await (
        await db()
      ).query("SELECT * FROM customer_assets WHERE cs_id=$1", [a.cs_id])
    ).rows.length,
    0,
  );
});

test("profile refresh names prior messages and quotes without changing another rider on the VIN", async (t) => {
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "preview",
    PREVIEW_DATA_DIR: "memory://",
    DATABASE_URL: "",
    SESSION_SECRET: "s".repeat(40),
    JWT_SECRET: "j".repeat(40),
  };
  t.after(() => {
    process.env = saved;
  });
  const phone = "+910000000081",
    other = "+910000000082";
  let name = "";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get("Authorization")!.slice(7);
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(process.env.JWT_SECRET),
    );
    assert.ok(url.endsWith("/app/checkDeviceAccess"));
    return Response.json({
      status: "success",
      devices: [
        {
          vin_no: "SHARED",
          phone: payload.phoneNumber,
          cust_name: payload.phoneNumber === phone ? name : "Other Rider",
          user_type: "secondary",
        },
      ],
    });
  });
  const r = await webRiderAfterOtp(phone);
  const id = await createCase(r, "Support", "Question", randomUUID(), "SHARED");
  const agent = {
    role: "agent" as const,
    tenant: "raptee",
    name: "Agent",
    sub: "agent:test",
  };
  const first = (await history(agent, id, 0)).messages[0];
  assert.equal(first.author, "Rider · 0081");
  await send(agent, id, "Answer", false, randomUUID(), first.id);
  name = "  Asha   Rao ";
  const b = await webRiderAfterOtp(other);
  assert.equal(b.name, "Other Rider");
  const store = await db();
  await store.query(
    "UPDATE customers SET device_refresh_at=NULL WHERE cs_id=$1",
    [r.cs_id],
  );
  assert.equal((await webRiderAfterOtp(phone)).name, "Asha Rao");
  assert.equal(
    (await list(agent)).find((t) => t.id === id)?.customer,
    "Asha Rao",
  );
  const chat = await history(agent, id, 0);
  assert.equal(chat.item.customer, "Asha Rao");
  assert.equal(chat.messages[0].author, "Asha Rao");
  assert.equal(chat.messages[1].quote?.author, "Asha Rao");
  assert.equal(chat.messages[1].author, "Agent");
  await assert.rejects(history(b, id, 0), { status: 404 });
});

test("background sync updates historical riders once without another login and preserves names on failure", async (t) => {
  const { syncRiderNames } = await import("../src/auth/customers");
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "preview",
    PREVIEW_DATA_DIR: "memory://",
    DATABASE_URL: "",
    JWT_SECRET: "j".repeat(40),
    SESSION_SECRET: "s".repeat(40),
  };
  t.after(() => {
    process.env = saved;
  });
  const store = await db();
  const phone = "+910000000089";
  let called = 0,
    available = true;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { payload } = await jwtVerify(
      new Headers(init.headers).get("Authorization")!.slice(7),
      new TextEncoder().encode(process.env.JWT_SECRET),
    );
    if (payload.source === "web")
      return Response.json({ status: "success", devices: [] });
    if (
      payload.phoneNumber !== phone ||
      payload.source !== "support" ||
      payload.purpose !== "rider-name" ||
      !url.endsWith("/app/checkDeviceAccess")
    )
      return new Response(null, { status: 403 });
    called++;
    if (!available) return new Response(null, { status: 503 });
    return Response.json({
      status: "success",
      devices: [
        {
          phone: called === 1 ? phone : "+910000000099",
          vin_no: "SHARED",
          user_type: "secondary",
          cust_name: called === 1 ? " Ravi K " : "Wrong Rider",
        },
      ],
    });
  });
  const rider = await webRiderAfterOtp(phone);
  const id = await createCase(rider, "Support", "Hi", randomUUID());
  const due = () =>
    store.query("UPDATE customers SET device_refresh_at=NULL WHERE cs_id=$1", [
      rider.cs_id,
    ]);
  await due();
  await Promise.all([syncRiderNames(), syncRiderNames()]);
  assert.equal(called, 1);
  assert.equal((await history(rider, id, 0)).messages[0].author, "Ravi K");
  await due();
  await syncRiderNames();
  assert.equal((await list(rider))[0].customer, "Ravi K");
  available = false;
  await due();
  await syncRiderNames();
  await syncRiderNames();
  assert.equal(called, 3);
  assert.equal((await list(rider))[0].customer, "Ravi K");
});

test("legacy labels require an exact DMS row ID and verified phone and never grant history access", async (t) => {
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "preview",
    PREVIEW_DATA_DIR: "memory://",
    DATABASE_URL: "",
    JWT_SECRET: "j".repeat(40),
    SESSION_SECRET: "s".repeat(40),
  };
  t.after(() => {
    process.env = saved;
  });
  const phone = "+910000000098";
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.endsWith("/user/profile")
      ? Response.json({
          status: "success",
          data: { phone, rowid: "98765", name: "Ignored" },
        })
      : Response.json({
          status: "success",
          devices: [
            {
              phone,
              vin_no: "SHARED",
              user_type: "secondary",
              cust_name: "Verified Name",
            },
          ],
        }),
  );
  const rider = await webRiderAfterOtp(phone);
  const agent = {
    role: "agent" as const,
    tenant: "raptee",
    sub: "agent:test",
    name: "Agent",
  };
  const old = (sub: string) =>
    createCase(
      { role: "rider", tenant: "raptee", sub, name: "Rider · 0098" },
      "Support",
      "Hi",
      randomUUID(),
    );
  const id = await old("dms:98765"),
    other = await old("dms:98766");
  const { syncRiderNames } = await import("../src/auth/customers");
  await syncRiderNames();
  assert.equal(
    (await history(agent, id, 0)).messages[0].author,
    "Verified Name",
  );
  assert.equal((await history(agent, other, 0)).item.customer, "Rider · 0098");
  assert.equal((await history(agent, id, 0, true)).item.customer_phone, null);
  await assert.rejects(history(rider, id, 0), { status: 404 });
});
