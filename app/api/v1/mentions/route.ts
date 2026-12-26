import { directory } from "@/src/chat/directory";
import { actor } from "@/src/auth/session";

import { handle } from "@/src/auth/http";
import { mentionDirectory } from "@/src/chat/mentions";
import { ApiError } from "@/src/chat/service";
import { db } from "@/src/db";

export const GET = (req: Request) =>
  handle(async () => {
    const user = await actor();
    if (user.role !== "agent") throw new ApiError(403, "Staff access required");
    const rows = await directory(await db(), user);
    if (new URL(req.url).searchParams.get("include") === "self") return rows;
    return mentionDirectory(rows, user.sub);
  });
