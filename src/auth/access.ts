import { db } from "../db";
import { ApiError } from "../chat/service";
export const enabled = () => process.env.AUTH_MODE === "support";
export function requireSupport() {
  if (!enabled()) throw new ApiError(404, "Unavailable");
}
export async function staff(email: string) {
  const r = await (
    await db()
  ).query<{ admin: boolean; name: string; id: string; revision: number }>(
    `SELECT id,revision,name,admin FROM support_agents WHERE email=$1 AND active AND (admin OR split_part(email,'@',2) IN (SELECT domain FROM support_domains))`,
    [email],
  );
  return r.rows[0];
}
