import type { Query } from "../db";
import type { Actor } from "./types";
export type Assignee = { id: string; name: string };
export async function directory(q: Query, a: Actor): Promise<Assignee[]> {
  if (a.role !== "agent") return [];
  if (process.env.AUTH_MODE === "preview")
    return [
      { id: "agent:meera", name: "Meera S." },
      { id: "agent:leo", name: "Leo Das" },
      { id: "agent:priya", name: "Priya Shah" },
    ];
  if (process.env.AUTH_MODE !== "support") return [{ id: a.sub, name: a.name }];
  if (a.tenant !== "raptee") return [];
  return (
    await q.query<Assignee>(`SELECT 'staff:' || id::text AS id,name FROM support_agents
 WHERE active AND (admin OR split_part(email,'@',2) IN (SELECT domain FROM support_domains))
 ORDER BY support_agents.id`)
  ).rows;
}
