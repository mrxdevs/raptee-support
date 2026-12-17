import { z } from "zod";
import { actor } from "@/src/auth/session";
import { handle, sameOrigin } from "@/src/auth/http";
import { list, createCase } from "@/src/chat/service";
export const GET = (req: Request) =>
  handle(async () =>
    list(
      await actor(),
      z.coerce
        .number()
        .int()
        .min(0)
        .parse(new URL(req.url).searchParams.get("offset") || 0),
    ),
  );
export const POST = (req: Request) =>
  handle(async () => {
    if (
      process.env.AUTH_MODE !== "support" ||
      !req.headers.get("authorization")
    )
      sameOrigin(req);
    const a = await actor();
    const v = z
      .object({
        subject: z.string().trim().min(1).max(100).default("Support"),
        body: z.string().trim().min(1).max(4000),
        key: z.uuid(),
      })
      .parse(await req.json());
    return { id: await createCase(a, v.subject, v.body, v.key) };
  });
