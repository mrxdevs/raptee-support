import { createHmac } from "node:crypto";
import { z } from "zod";
import { SignJWT } from "jose";
import { db } from "../db";
import type { Device } from "../chat/types";
import { ApiError } from "../chat/service";

// Accept only the authenticated phone's device rows. Never pick a random
// vehicle owner when different devices report conflicting customer names.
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

export async function riderName(
  id: string,
  phone: string,
  name: string | null,
) {
  const store = await db();
  if (name) {
    await store.query(
      `UPDATE customers SET device_name=$2, device_refresh_at=now()+interval '30 minutes'
      WHERE cs_id=$1 AND (device_name IS DISTINCT FROM $2 OR device_refresh_at IS NULL OR device_refresh_at<=now())`,
      [id, name],
    );
    return name;
  }
  return (
    (
      await store.query("SELECT device_name FROM customers WHERE cs_id=$1", [
        id,
      ])
    ).rows[0]?.device_name || "Rider · " + phone.slice(-4)
  );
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

  return devices;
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

// Older web sessions used dms:<rowid>. Only link their display label, never
// membership, access grants, rider subjects, VINs or message timelines.
async function syncLegacyLabels(key: string) {
  const store = await db();
  const { rows } = await store.query<{ cs_id: string; identifier: string }>(`
    SELECT c.cs_id,i.identifier FROM customers c
    JOIN customer_identities i ON i.cs_id=c.cs_id AND i.provider='phone' AND i.verified_at IS NOT NULL
    WHERE c.device_name IS NOT NULL AND (c.legacy_check_at IS NULL OR c.legacy_check_at<=now())
    AND EXISTS (SELECT 1 FROM cases t WHERE t.tenant='raptee' AND t.cs_id IS NULL
      AND t.name_customer_id IS NULL AND t.rider ~ '^dms:[0-9]+$' AND t.customer='Rider · '||right(i.identifier,4))
    ORDER BY c.legacy_check_at NULLS FIRST LIMIT 10`);
  for (const { cs_id, identifier } of rows) {
    if (!/^\+[1-9]\d{7,14}$/.test(identifier)) continue;
    const claim = await store.query(
      `UPDATE customers SET legacy_check_at=now()+interval '15 minutes'
      WHERE cs_id=$1 AND (legacy_check_at IS NULL OR legacy_check_at<=now()) RETURNING cs_id`,
      [cs_id],
    );
    if (!claim.rows.length) continue;
    try {
      const response = await fetch(
        "https://dinobackend.catalystappsail.in/api/v1/user/profile",
        {
          headers: {
            Authorization: "Bearer " + (await syncToken(identifier, key)),
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(7000),
        },
      );
      if (!response.ok) throw Error();
      const profile = z
        .object({
          status: z.literal("success"),
          data: z.object({
            phone: z.literal(identifier),
            rowid: z.string().regex(/^\d+$/),
          }),
        })
        .parse(await response.json());
      const updated = await store.query(
        `UPDATE cases SET name_customer_id=$1 WHERE tenant='raptee'
        AND cs_id IS NULL AND name_customer_id IS NULL AND rider=$2 AND customer=$3 RETURNING id`,
        [cs_id, "dms:" + profile.data.rowid, "Rider · " + identifier.slice(-4)],
      );
      console.info("Legacy name sync", { matched: updated.rows.length });
    } catch {
      console.warn("Legacy name sync could not verify profile");
    }
  }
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
       AND EXISTS (SELECT 1 FROM cases t WHERE t.cs_id=c.cs_id AND t.tenant='raptee' AND t.rider=c.cs_id::text)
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
      const name = customerName(devices);
      if (!name)
        console.warn(
          "Device name sync",
          devices.length ? "missing or conflicting cust_name" : "no devices",
        );
      // Do not overwrite a more recent interactive refresh.
      const result = await store.query(
        `UPDATE customers SET device_name=coalesce($2,device_name),
        device_refresh_at=now()+interval '30 minutes' WHERE cs_id=$1 AND device_refresh_at=$3::timestamptz
        RETURNING cs_id`,
        [cs_id, name, claim.rows[0].lease],
      );
      if (name && result.rows.length) synced++;
    } catch (error) {
      console.warn(
        "Device name sync failed",
        error instanceof ApiError ? error.status : "request-error",
      );
    }
  }
  if (rows.length)
    console.info("Device name sync", { selected: rows.length, synced });
  await syncLegacyLabels(key);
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
    return id;
  });
}
