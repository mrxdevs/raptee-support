import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { ApiError } from "../chat/service";
import type { Actor } from "../chat/types";
const actorSchema = z.object({
  tenant: z.string(),
  sub: z.string(),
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
export async function actor(): Promise<Actor> {
  const who = actorSchema.safeParse(await readToken("raptee-session"));
  if (!who.success) throw new ApiError(401, "Sign in to continue");
  return who.data;
}
export const signIn = (a: Actor) => writeToken("raptee-session", a, 8 * 3600);
