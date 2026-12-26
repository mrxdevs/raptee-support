import { messageFields, validMessage } from "@/src/chat/content";
import { z } from "zod";
import { actor } from "@/src/auth/session";
import { handle, sameOrigin } from "@/src/auth/http";
import {
  acknowledge,
  editMessage,
  assignAgents,
  endSession,
  requestFeedback,
  submitFeedback,
  history,
  send,
  transition,
  typing,
} from "@/src/chat/service";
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
      req.headers.get("x-support-surface") === "agent",
    ),
  );
export const POST = (req: Request, ctx: Ctx) =>
  handle(async () => {
    if (
      process.env.AUTH_MODE !== "support" ||
      !req.headers.get("authorization")
    )
      sameOrigin(req);
    const a = await actor(),
      id = z.uuid().parse((await ctx.params).id);
    const cmd = z
      .discriminatedUnion("type", [
        z.object({
          type: z.literal("edit"),
          messageId: z.uuid(),
          body: z.string().trim().min(1).max(4000),
        }),
        z.object({ type: z.literal("request-feedback"), sessionId: z.uuid() }),
        z.object({
          type: z.literal("submit-feedback"),
          sessionId: z.uuid(),
          rating: z.number().int().min(1).max(5),
          comment: z.string().max(100).default(""),
        }),
        z
          .object({
            type: z.literal("message"),
            ...messageFields,
            note: z.boolean(),
            replyTo: z.uuid().optional(),
          })
          .refine(validMessage),
        z.object({
          type: z.literal("receipt"),
          ids: z.array(z.uuid()).min(1).max(100),
          read: z.boolean(),
        }),
        z.object({
          type: z.literal("assign"),
          ids: z.array(z.string().min(1).max(256)).max(100),
          version: z.number().int().positive(),
        }),
        z.object({ type: z.literal("typing"), typing: z.boolean() }),
        z.object({ type: z.literal("end-session"), sessionId: z.uuid() }),
        z.object({
          type: z.literal("transition"),
          action: z.enum(["claim", "resolve", "close", "reopen"]),
          version: z.number().int().positive(),
        }),
      ])
      .parse(await req.json());
    if (cmd.type === "message")
      await send(
        a,
        id,
        cmd.body ?? "",
        cmd.note,
        cmd.key,
        cmd.replyTo,
        cmd.content,
      );
    else if (cmd.type === "edit")
      await editMessage(a, id, cmd.messageId, cmd.body);
    else if (cmd.type === "request-feedback")
      await requestFeedback(a, id, cmd.sessionId);
    else if (cmd.type === "submit-feedback")
      await submitFeedback(a, id, cmd.sessionId, cmd.rating, cmd.comment);
    else if (cmd.type === "receipt")
      await acknowledge(a, id, cmd.ids, cmd.read);
    else if (cmd.type === "typing") await typing(a, id, cmd.typing);
    else if (cmd.type === "end-session") await endSession(a, id, cmd.sessionId);
    else if (cmd.type === "assign")
      await assignAgents(a, id, cmd.ids, cmd.version);
    else await transition(a, id, cmd.action, cmd.version);
    return { ok: true };
  });
