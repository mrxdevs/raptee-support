import { z } from "zod";
import { handle } from "@/src/auth/http";
import { actor } from "@/src/auth/session";
import { finish, mime, uploader } from "@/src/chat/uploads";
import { readMedia } from "@/src/chat/media-store";
import { ticket, ApiError } from "@/src/chat/service";
import { db } from "@/src/db";
import type { FileKind } from "@/src/chat/content";
type Context = { params: Promise<{ id: string }> };
export const POST = (req: Request, ctx: Context) =>
  handle(async () =>
    finish(await uploader(req), z.uuid().parse((await ctx.params).id), req),
  );
export const GET = (req: Request, ctx: Context) =>
  handle(async () => {
    const id = z.uuid().parse((await ctx.params).id),
      params = new URL(req.url).searchParams;
    const a = await actor(params.get("surface") ?? undefined),
      q = await db();
    const row = (
      await q.query(
        "SELECT u.kind,m.case_id FROM chat_uploads u JOIN messages m ON u.message_id=m.id WHERE u.id=$1 AND u.ready AND m.kind IN ('agent','rider') AND (m.expires_at IS NULL OR m.expires_at>now())",
        [id],
      )
    ).rows[0];
    if (!row) throw new ApiError(404, "Media unavailable");
    await ticket(q, a, row.case_id);
    const preview = params.get("preview") === "1";
    const range = req.headers.get("range") ?? undefined;
    if (range && !/^bytes=\d+-\d*$/.test(range))
      throw new ApiError(416, "Invalid range");
    const file = await readMedia(id + (preview ? ".preview" : ""), range);
    return new Response(file.body, {
      status: file.range ? 206 : 200,
      headers: {
        "Content-Type": preview ? "image/webp" : mime[row.kind as FileKind],
        "Content-Length": String(file.length),
        "Accept-Ranges": "bytes",
        ...(file.range ? { "Content-Range": file.range } : {}),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  });
