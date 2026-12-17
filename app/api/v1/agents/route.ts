import { randomUUID } from "node:crypto";
import { z } from "zod";
import { actor } from "@/src/auth/session";
import { requireSupport } from "@/src/auth/access";
import { handle, sameOrigin } from "@/src/auth/http";
import { ApiError } from "@/src/chat/service";
import { db } from "@/src/db";
async function admin() {
  requireSupport();
  if (!(await actor()).admin) throw new ApiError(403, "Administrator required");
  return db();
}
export const GET = () =>
  handle(async () => {
    const s = await admin();
    return {
      agents: (
        await s.query(
          "SELECT email,name,active,admin FROM support_agents ORDER BY email",
        )
      ).rows,
      domains: (
        await s.query("SELECT domain FROM support_domains ORDER BY domain")
      ).rows,
    };
  });
export const POST = (req: Request) =>
  handle(async () => {
    sameOrigin(req);
    const s = await admin();
    const input = await req.json();
    if (input.domain) {
      const domain = z
        .string()
        .toLowerCase()
        .max(200)
        .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
        .parse(input.domain);
      await s.query(
        z.boolean().parse(input.active)
          ? "INSERT INTO support_domains VALUES($1) ON CONFLICT DO NOTHING"
          : "DELETE FROM support_domains WHERE domain=$1",
        [domain],
      );
    } else {
      const { email, name, active } = z
        .object({
          email: z.email().toLowerCase(),
          name: z.string().trim().min(1).max(80),
          active: z.boolean(),
        })
        .parse(input);
      if (
        active &&
        !(
          await s.query("SELECT domain FROM support_domains WHERE domain=$1", [
            email.split("@")[1],
          ])
        ).rows.length
      )
        throw new ApiError(400, "Allow this domain first");
      await s.query(
        "INSERT INTO support_agents(id,email,name,active) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO UPDATE SET name=excluded.name,active=excluded.active,revision=support_agents.revision+1 WHERE NOT support_agents.admin",
        [randomUUID(), email, name, active],
      );
    }
    return { ok: true };
  });
