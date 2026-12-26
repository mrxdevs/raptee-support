import { headers } from "next/headers";
import { enabled, staff } from "./access";
import { mobile, webRiderSession } from "./mobile";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { ApiError } from "../chat/service";
import type { Actor } from "../chat/types";
const actorSchema = z.object({
  channel: z.enum(["App", "Web"]).optional(),
  email: z.string().optional(),
  revision: z.number().optional(),
  tenant: z.string(),
  sub: z.string(),
  cs_id: z.uuid().optional(),
  name: z.string(),
  role: z.enum(["agent", "rider"]),
});
export const preview = () => process.env.AUTH_MODE === "preview";
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32)
    throw Error("Set a 32+ character SESSION_SECRET");
  return new TextEncoder().encode(value);
}
export async function writeToken(
  name: string,
  payload: Record<string, unknown>,
  seconds: number,
) {
  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(name)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .sign(secret());
  (await cookies()).set(name, token, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE !== "false",
    sameSite: "lax",
    path: "/",
    maxAge: seconds,
  });
}
export async function readToken(name: string) {
  const token = (await cookies()).get(name)?.value;
  if (!token) return null;
  try {
    return (
      await jwtVerify(token, secret(), {
        audience: name,
        algorithms: ["HS256"],
      })
    ).payload;
  } catch {
    return null;
  }
}
export function sessionName(surface: string | null) {
  if (preview())
    return "raptee-preview-" + (surface === "rider" ? "rider" : "agent");
  return enabled()
    ? "raptee-session-" + (surface === "rider" ? "rider" : "agent")
    : "raptee-session";
}
export async function actor(surface?: string): Promise<Actor> {
  const auth = (await headers()).get("authorization");
  if (auth && enabled()) return (await mobile(auth)).actor;
  const h = await headers();
  const ref = h.get("referer");
  const riderPage =
    ref &&
    /^\/(rider|widget)(\/|$)/.test(
      new URL(ref, "https://invalid.local").pathname,
    );
  const selected = riderPage
    ? "rider"
    : (surface ?? h.get("x-support-surface"));
  // During rollout, legacy tabs send no surface and keep their original signed role.
  const legacy = "raptee-session";
  const name = sessionName(selected);
  const payload =
    enabled() && !selected
      ? ((await readToken(legacy)) ?? (await readToken(name)))
      : (await cookies()).has(name)
        ? await readToken(name)
        : await readToken(legacy);
  const who = actorSchema.safeParse(payload);
  if (!who.success) throw new ApiError(401, "Sign in to continue");
  if (preview() && selected && who.data.role !== selected)
    throw new ApiError(401, "Sign in to continue");
  if (enabled()) {
    const a = who.data;
    const denied = new ApiError(401, "Sign in again");
    if (selected && a.role !== selected) throw denied;
    if (a.channel !== "Web" || a.tenant !== "raptee") throw denied;
    if (a.role === "agent") {
      const current = a.email && (await staff(a.email));
      if (
        !current ||
        a.sub !== "staff:" + current.id ||
        a.revision !== current.revision
      )
        throw denied;
      return {
        ...a,
        admin: current.admin,
        name: current.name,
        staffRole: current.staff_role,
        permissions: current.permissions,
      };
    }
    if (a.cs_id && a.sub === a.cs_id) return webRiderSession(a.cs_id);
    if (!/^dms:\d+$/.test(a.sub)) throw denied;
  } else if (who.data.channel) throw new ApiError(401, "Sign in again");
  return who.data;
}
export const signIn = (a: Actor) =>
  writeToken(sessionName(a.role), { ...a, devices: undefined }, 8 * 3600);
