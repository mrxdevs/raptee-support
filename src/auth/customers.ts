import { createHmac } from "node:crypto";
import { z } from "zod";
import { SignJWT } from "jose";
import { db, type Query } from "../db";
import type { Device } from "../chat/types";
import { ApiError } from "../chat/service";

// A DMS customer name belongs to one vehicle, never to the phone's entire account.
export function customerName(devices: { cust_name?: string | null }[]) {
  const names = new Set(
    devices
      .map((d) => d.cust_name?.trim().replace(/\s+/g, " "))
      .filter(
        (n): n is string =>
          !!n && !/^(null|undefined|rider|guest|n\/a|-)$/i.test(n),
      ),
  );
  return names.size === 1 ? [...names][0].slice(0, 120) : null;
}

async function rememberOwners(
  q: Query,
  devices: Awaited<ReturnType<typeof checkDeviceAccess>>,
) {
  for (const vin of [...new Set(devices.map((d) => d.vin_no))].sort()) {
    const name = customerName(devices.filter((d) => d.vin_no === vin));
    if (!name) continue;
    await q.query(
      `INSERT INTO vehicle_owners(tenant,vin_no,customer) SELECT 'raptee',$1,$2 WHERE NOT EXISTS (SELECT 1 FROM vehicle_owners WHERE tenant='raptee' AND vin_no=$1 AND customer=$2)
       ON CONFLICT(tenant,vin_no) DO UPDATE SET customer=excluded.customer
       WHERE vehicle_owners.customer IS DISTINCT FROM excluded.customer`,
      [vin, name],
    );
  }
}

export async function checkDeviceAccess(token: string, phone: string) {
  const unauthorized = new ApiError(401, "DMS could not verify the rider");
  const unavailable = new ApiError(503, "Vehicle access unavailable");
  const response = await fetch(
    "https://dinobackend.catalystappsail.in/api/v1/app/checkDeviceAccess",
    {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    },
  ).catch(() => {
    throw unavailable;
  });
  if (response.status === 401 || response.status === 403) throw unauthorized;
  if (!response.ok) throw unavailable;
  const access = z
    .object({
      status: z.literal("success"),
      devices: z.array(
        z.object({
          phone: z.string(),
          vin_no: z.string().trim().min(1),
          user_type: z.string().trim().min(1),
          cust_name: z.string().nullish().catch(null),
          model: z.string().nullish(),
          reg_no: z.string().nullish(),
        }),
      ),
    })
    .safeParse(await response.json().catch(() => null));
  if (!access.success) throw unavailable;
  const devices = access.data.devices.filter((d) => d.phone === phone);
  if (access.data.devices.length && !devices.length) throw unauthorized;

  return devices.filter((d) => /^(primary|secondary|p|s)$/i.test(d.user_type));
}

function syncToken(identifier: string, key: string) {
  return new SignJWT({
    phoneNumber: identifier,
    source: "support",
    purpose: "rider-name",
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(new TextEncoder().encode(key));
}

export async function syncRiderNames() {
  const key = process.env.JWT_SECRET;
  if (!key || key.length < 32) throw Error("DMS signing unavailable");
  const { rows } = await (
    await db()
  ).query<{ cs_id: string; identifier: string }>(
    `SELECT c.cs_id, i.identifier FROM customers c
     JOIN customer_identities i ON i.cs_id=c.cs_id AND i.provider='phone' AND i.verified_at IS NOT NULL
     WHERE (c.device_refresh_at IS NULL OR c.device_refresh_at<=now())
       AND EXISTS (SELECT 1 FROM cases t WHERE t.tenant='raptee' AND t.vin_no IS NOT NULL AND (t.cs_id=c.cs_id OR EXISTS (SELECT 1 FROM customer_assets ca WHERE ca.cs_id=c.cs_id AND ca.vin_no=t.vin_no)))
     ORDER BY c.device_refresh_at NULLS FIRST, c.cs_id LIMIT 10`,
  );
  let synced = 0;
  for (const { cs_id, identifier } of rows) {
    if (!/^\+[1-9]\d{7,14}$/.test(identifier)) continue;
    const store = await db();
    const claim = await store.query(
      `UPDATE customers SET device_refresh_at=now()+interval '2 minutes'
      WHERE cs_id=$1 AND (device_refresh_at IS NULL OR device_refresh_at<=now())
      RETURNING device_refresh_at::text AS lease`,
      [cs_id],
    );
    if (!claim.rows.length) continue;
    try {
      const token = await syncToken(identifier, key);
      const devices = await checkDeviceAccess(token, identifier);
      await store.tx(async (q) => {
        const result = await q.query(
          `UPDATE customers SET device_refresh_at=now()+interval '30 minutes'
           WHERE cs_id=$1 AND device_refresh_at=$2::timestamptz RETURNING cs_id`,
          [cs_id, claim.rows[0].lease],
        );
        if (result.rows.length) {
          await rememberOwners(q, devices);
          synced++;
        }
      });
    } catch (error) {
      console.warn(
        "Device name sync failed",
        error instanceof ApiError ? error.status : "request-error",
      );
    }
  }
  if (rows.length)
    console.info("Device name sync", { selected: rows.length, synced });

  return synced;
}

export async function registeredPhone(csId: string) {
  const result = await (
    await db()
  ).query<{ identifier: string }>(
    "SELECT identifier FROM customer_identities WHERE provider='phone' AND cs_id=$1",
    [csId],
  );
  if (!result.rows.length) throw new ApiError(401, "Sign in again");
  return result.rows[0].identifier;
}

// Call only after OTP or signed app token verification. Serialize first logins
// across processes. Device snapshots are for agent context, never authorization.
export async function resolveCustomer(
  phone: string,
  devices: Device[],
  expectedId?: string,
  rows: Awaited<ReturnType<typeof checkDeviceAccess>> = [],
) {
  return (await db()).tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(741208,hashtext($1))", [phone]);
    const found = await q.query<{ cs_id: string }>(
      "SELECT cs_id FROM customer_identities WHERE provider='phone' AND identifier=$1 FOR UPDATE",
      [phone],
    );
    let id = found.rows[0]?.cs_id;
    if (expectedId && expectedId !== id)
      throw new ApiError(401, "Sign in again");
    if (!id) {
      id = (
        await q.query<{ cs_id: string }>(
          "INSERT INTO customers DEFAULT VALUES RETURNING cs_id",
        )
      ).rows[0].cs_id;
      await q.query(
        "INSERT INTO customer_identities(provider,identifier,cs_id) VALUES('phone',$1,$2)",
        [phone, id],
      );
      const secret = process.env.SESSION_SECRET;
      if (!secret || secret.length < 32) throw Error("Missing session secret");
      const old =
        "rider-phone:" +
        createHmac("sha256", secret)
          .update("support-rider:" + phone)
          .digest("hex");
      // The legacy phone subject proves only the previous general timeline.
      await q.query(
        "UPDATE messages SET sender=$1 WHERE sender=$2 AND case_id IN (SELECT id FROM cases WHERE tenant='raptee' AND rider=$2 AND cs_id IS NULL AND vin_no IS NULL)",
        [id, old],
      );
      await q.query(
        "UPDATE cases SET rider=$1, cs_id=$1::text::uuid WHERE tenant='raptee' AND rider=$2 AND cs_id IS NULL AND vin_no IS NULL",
        [id, old],
      );
    }
    const previous = await q.query<{ vin_no: string; user_type: string }>(
      "SELECT vin_no,user_type FROM customer_assets WHERE cs_id=$1",
      [id],
    );
    const grants = new Map(
      previous.rows.map((row) => [row.vin_no, row.user_type]),
    );
    if (
      grants.size !== devices.length ||
      devices.some((d) => grants.get(d.vin_no) !== d.user_type)
    ) {
      await q.query("DELETE FROM customer_assets WHERE cs_id=$1", [id]);
      for (const d of devices)
        await q.query(
          "INSERT INTO customer_assets(cs_id,vin_no,user_type) VALUES($1,$2,$3)",
          [id, d.vin_no, d.user_type],
        );
    }
    await rememberOwners(q, rows);
    return id;
  });
}
