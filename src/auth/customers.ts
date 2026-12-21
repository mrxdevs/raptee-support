import { createHmac } from "node:crypto";
import { SignJWT } from "jose";
import { db } from "../db";
import type { Device } from "../chat/types";
import { ApiError } from "../chat/service";

// The authenticated profile belongs to the rider, including secondary riders
// sharing a VIN. Never infer their name from a vehicle or its owner.
export async function riderName(id: string, token: string, phone: string) {
  const store = await db();
  return (
    (await refreshName(id, phone, async () => token)) ||
    (
      await store.query("SELECT display_name FROM customers WHERE cs_id=$1", [
        id,
      ])
    ).rows[0]?.display_name ||
    "Rider · " + phone.slice(-4)
  );
}

async function refreshName(
  id: string,
  phone: string,
  credential: () => Promise<string>,
  timeout = 2500,
) {
  const store = await db();
  // Claim once across app requests and ECS replicas. A crash expires the claim.
  const claim = await store.query(
    `UPDATE customers SET name_refresh_at=now()+interval '2 minutes'
     WHERE cs_id=$1 AND (name_refresh_at IS NULL OR name_refresh_at<=now())
     RETURNING cs_id`,
    [id],
  );
  if (!claim.rows.length) return;
  let name: string | null = null;
  let reason = "invalid-response";
  try {
    const token = await credential();
    const result = await fetch("https://cx.rapteelabs.com/v2/loginUser", {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (result.ok) {
      const { status, data } = await result.json();
      // Same account record as Dino's AppUserData. Only retain the verified name.
      const user = data?.user;
      if (status === true && user) {
        const mobile = String(user.mobile_number ?? "")
          .trim()
          .replace(/[\s()-]/g, "");
        const matches =
          mobile === phone ||
          (/^\d+$/.test(mobile) &&
            ("+" + mobile === phone ||
              (/^\d{10}$/.test(mobile) && "+91" + mobile === phone)));
        reason = matches ? "empty-name" : "phone-mismatch";
        if (matches && typeof user.name === "string") {
          const value = user.name.trim().replace(/\s+/g, " ");
          if (
            value &&
            !/^(null|undefined|guest|rider(?: · \d{4})?)$/i.test(value)
          )
            name = value.slice(0, 120);
        }
      }
    } else reason = "http-" + result.status;
  } catch (error) {
    reason =
      error instanceof Error && error.name === "TimeoutError"
        ? "timeout"
        : "request-error";
  }
  if (!name) {
    console.warn("Rider name sync failed", reason);
    return null;
  }
  const {
    rows: [updated],
  } = await store.query(
    `UPDATE customers SET display_name=$2,
       name_refresh_at=now()+interval '30 minutes'
     WHERE cs_id=$1 RETURNING display_name`,
    [id, name],
  );
  return updated.display_name as string;
}

export async function syncRiderNames() {
  const key = process.env.JWT_SECRET;
  if (!key || key.length < 32) throw Error("DMS signing unavailable");
  const { rows } = await (
    await db()
  ).query<{ cs_id: string; identifier: string }>(
    `SELECT c.cs_id, i.identifier FROM customers c
     JOIN customer_identities i ON i.cs_id=c.cs_id AND i.provider='phone' AND i.verified_at IS NOT NULL
     WHERE (c.name_refresh_at IS NULL OR c.name_refresh_at<=now())
       AND EXISTS (SELECT 1 FROM cases t WHERE t.cs_id=c.cs_id AND t.tenant='raptee' AND t.rider=c.cs_id::text)
     ORDER BY c.name_refresh_at NULLS FIRST, c.cs_id LIMIT 10`,
  );
  let synced = 0;
  for (const { cs_id, identifier } of rows) {
    if (!/^\+[1-9]\d{7,14}$/.test(identifier)) continue;
    // Server-only DMS lookup. No rider session, access grants or app token.
    const result = await refreshName(
      cs_id,
      identifier,
      () =>
        new SignJWT({
          phoneNumber: identifier,
          source: "support",
          purpose: "rider-name",
        })
          .setProtectedHeader({ alg: "HS256", typ: "JWT" })
          .setIssuedAt()
          .setExpirationTime("60s")
          .sign(new TextEncoder().encode(key)),
      6000,
    );
    if (result) synced++;
  }
  if (rows.length)
    console.info("Rider name sync", { selected: rows.length, synced });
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
