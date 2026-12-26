import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../chat/types";
import { canAdd, permissions, roles, defaults } from "../chat/roles";
import { ApiError } from "../chat/service";
import type { Query } from "../db";

export function requireTeam(a: Actor) {
  if (a.role !== "agent" || a.tenant !== "raptee" || !canAdd(a))
    throw new ApiError(403, "Agent management access required");
}
const account = z.object({
  email: z.email().toLowerCase(),
  name: z.string().trim().min(1).max(80),
  active: z.boolean(),
  staff_role: z.enum(roles).default("Support Agent"),
  permissions: z.array(z.enum(permissions)).max(4).optional(),
});
export async function updateTeam(q: Query, a: Actor, input: unknown) {
  requireTeam(a);
  // Serialize staff changes against assignment validation and name updates.
  await q.query("SELECT pg_advisory_xact_lock(741207)");
  if (input && typeof input === "object" && "domain" in input) {
    if (!a.admin) throw new ApiError(403, "Administrator required");
    const { domain, active } = z
      .object({
        domain: z
          .string()
          .toLowerCase()
          .max(200)
          .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
        active: z.boolean(),
      })
      .parse(input);
    await q.query(
      active
        ? "INSERT INTO support_domains VALUES($1) ON CONFLICT DO NOTHING"
        : "DELETE FROM support_domains WHERE domain=$1",
      [domain],
    );
    if (active) return;
  } else {
    const {
      email,
      name,
      active,
      staff_role,
      permissions: custom,
    } = account.parse(input);
    const admin = staff_role === "Admin";
    const access = admin ? permissions : (custom ?? defaults[staff_role]);
    if (email === a.email)
      throw new ApiError(403, "You cannot edit your own access");
    if (
      !a.admin &&
      (!active ||
        admin ||
        staff_role === "Mini Admin" ||
        access.some((p) => p === "Add agents" || !a.permissions?.includes(p)))
    )
      throw new ApiError(
        403,
        "You can only add agents with your own context access",
      );
    if (
      active &&
      !(
        await q.query(
          "SELECT 1 FROM support_domains WHERE domain=$1 FOR SHARE",
          [email.split("@")[1]],
        )
      ).rows.length
    )
      throw new ApiError(400, "Allow this domain first");
    const result = await q.query(
      `INSERT INTO support_agents(id,email,name,active,admin,staff_role,permissions)
 VALUES($1,$2,$3,$4,$5,$6,$7)
 ON CONFLICT(email) DO UPDATE SET name=excluded.name,active=excluded.active,admin=excluded.admin,
 staff_role=excluded.staff_role,permissions=excluded.permissions,revision=support_agents.revision+1
 WHERE $8 AND support_agents.id::text<>$9 RETURNING id`,
      [
        randomUUID(),
        email,
        name,
        active,
        admin,
        staff_role,
        access,
        !!a.admin,
        a.sub.replace(/^staff:/, ""),
      ],
    );
    if (!result.rows.length)
      throw new ApiError(409, "This account already exists.");
    if (!a.admin) return;
  }
  // Preserve other assignees when a member loses access or changes their name.
  await q.query(
    `WITH refreshed AS (
 SELECT c.id, array_agg(member.id ORDER BY member.pos) FILTER(WHERE a.id IS NOT NULL) AS ids,
 string_agg(a.name,', ' ORDER BY member.pos) AS names
 FROM cases c CROSS JOIN LATERAL unnest(c.assignee_ids) WITH ORDINALITY AS member(id,pos)
 LEFT JOIN support_agents a ON 'staff:'||a.id::text=member.id AND a.active
 AND (a.admin OR split_part(a.email,'@',2) IN (SELECT domain FROM support_domains))
 WHERE c.tenant=$1 GROUP BY c.id
 ) UPDATE cases c SET owner=r.names,assignee_ids=coalesce(r.ids,'{}'::text[]),version=version+1
 FROM refreshed r WHERE c.id=r.id AND (c.owner IS DISTINCT FROM r.names OR c.assignee_ids IS DISTINCT FROM r.ids)`,
    [a.tenant],
  );
}
