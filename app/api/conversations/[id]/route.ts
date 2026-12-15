import { z } from "zod";
import { actor } from "@/src/auth/session";
import { handle, sameOrigin } from "@/src/auth/http";
import { history, send, transition } from "@/src/chat/service";
type Ctx = { params: Promise<{ id: string }> };
export const GET = (req: Request, ctx: Ctx) =>
  handle(async () =>
    history(
      await actor(),
      z.uuid().parse((await ctx.params).id),
      z.coerce
        .number()
        .int()
        .min(0)
        .parse(new URL(req.url).searchParams.get("after") || 0),
    ),
  );
export const POST = (req: Request, ctx: Ctx) =>
  handle(async () => {
    sameOrigin(req);
    const a = await actor(),
      id = z.uuid().parse((await ctx.params).id);
    const cmd = z
      .discriminatedUnion("type", [
        z.object({
          type: z.literal("message"),
          body: z.string().trim().min(1).max(4000),
          note: z.boolean(),
          key: z.uuid(),
        }),
        z.object({
          type: z.literal("transition"),
          action: z.enum(["claim", "resolve", "close", "reopen"]),
          version: z.number().int().positive(),
        }),
      ])
      .parse(await req.json());
    if (cmd.type === "message") await send(a, id, cmd.body, cmd.note, cmd.key);
    else await transition(a, id, cmd.action, cmd.version);
    return { ok: true };
  });
