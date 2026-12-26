import { messageFields, validMessage } from "@/src/chat/content";
import { z } from "zod";
import { actor } from "@/src/auth/session";
import { handle, sameOrigin } from "@/src/auth/http";
import { list, createCase } from "@/src/chat/service";
export const GET = (req: Request) =>
  handle(async () => {
    const a = await actor();
    const params = new URL(req.url).searchParams;
    const rows = await list(
      a,
      z.coerce
        .number()
        .int()
        .min(0)
        .parse(new URL(req.url).searchParams.get("offset") || 0),
      z
        .enum(["All", "Mine", "Unassigned"])
        .parse(params.get("filter") ?? "All"),
      params.get("code") ?? "",
    );
    return a.role === "rider" && params.get("include") === "devices"
      ? { items: rows, devices: a.devices ?? [] }
      : rows;
  });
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
        vin_no: z.string().trim().min(1).max(128).nullish(),
        subject: z.string().trim().min(1).max(100).default("Support"),
        ...messageFields,
      })
      .refine(validMessage)
      .parse(await req.json());
    return {
      id: await createCase(
        a,
        v.subject,
        v.body ?? "",
        v.key,
        v.vin_no,
        v.content,
      ),
    };
  });
