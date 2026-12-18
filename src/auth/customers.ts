import { createHmac } from "node:crypto";
import { db } from "../db";
import type { Device } from "../chat/types";
import { ApiError } from "../chat/service";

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
