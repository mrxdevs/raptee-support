import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { handle, sameOrigin } from "@/src/auth/http";
import {
  actor,
  preview,
  readToken,
  writeToken,
  signIn,
} from "@/src/auth/session";
import { ApiError, seedPreview } from "@/src/chat/service";
export const GET = () =>
  handle(async () => {
    try {
      return { actor: await actor(), preview: preview() };
    } catch (e) {
      if (e instanceof ApiError && e.status === 401)
        return { actor: null, preview: preview() };
      throw e;
    }
  });
export const POST = (req: Request) =>
  handle(async () => {
    sameOrigin(req);
    if (!preview()) throw new ApiError(403, "Use account sign-in");
    const { role } = z
      .object({ role: z.enum(["agent", "rider"]) })
      .parse(await req.json());
    const scope = await readToken("raptee-preview");
    const tenant = typeof scope?.sub === "string" ? scope.sub : randomUUID();
    await seedPreview(tenant);
    await writeToken("raptee-preview", { sub: tenant }, 86400);
    await signIn({
      tenant,
      role,
      sub: role === "agent" ? "agent:meera" : "rider:Arjun Kumar",
      name: role === "agent" ? "Meera S." : "Arjun Kumar",
    });
    return { ok: true };
  });
export const DELETE = (req: Request) =>
  handle(async () => {
    sameOrigin(req);
    (await cookies()).delete("raptee-session");
    return { ok: true };
  });
