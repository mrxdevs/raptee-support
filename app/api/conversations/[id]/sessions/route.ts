import { z } from "zod";
import { actor } from "@/src/auth/session";
import { handle } from "@/src/auth/http";
import { completedSessions } from "@/src/chat/service";

export const GET = (_req: Request, ctx: { params: Promise<{ id: string }> }) =>
  handle(async () =>
    completedSessions(await actor(), z.uuid().parse((await ctx.params).id)),
  );
