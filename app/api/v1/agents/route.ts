import { actor } from "@/src/auth/session";
import { requireSupport } from "@/src/auth/access";
import { handle, sameOrigin } from "@/src/auth/http";
import { db } from "@/src/db";
import { requireTeam, updateTeam } from "@/src/auth/team";
export const GET = () =>
  handle(async () => {
    requireSupport();
    const a = await actor();
    requireTeam(a);
    if (!a.admin) return { agents: [], domains: [] };
    const s = await db();
    return {
      agents: (
        await s.query(
          "SELECT email,name,active,admin,staff_role,permissions FROM support_agents ORDER BY name,email",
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
    requireSupport();
    const a = await actor();
    requireTeam(a);
    const input = await req.json();
    await (await db()).tx((q) => updateTeam(q, a, input));
    return { ok: true };
  });
