import { GeoMapsClient, GetStaticMapCommand } from "@aws-sdk/client-geo-maps";
import { z } from "zod";
import { handle } from "@/src/auth/http";
import { uploader } from "@/src/chat/uploads";
import { pin } from "@/src/chat/content";
import { ApiError, ticket } from "@/src/chat/service";
import { decodeContent } from "@/src/chat/attachments";
import { db } from "@/src/db";
const maps = new GeoMapsClient({
  region: process.env.AWS_REGION || "ap-south-1",
});
export const POST = (req: Request) =>
  handle(async () => {
    if (process.env.CHAT_MAPS !== "true")
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    const a = await uploader(req),
      data = z
        .union([z.object({ message: z.uuid() }), z.object({ draft: pin })])
        .parse(await req.json());
    let point;
    if ("message" in data) {
      const q = await db(),
        row = (
          await q.query(
            "SELECT content,case_id FROM messages WHERE id=$1 AND kind IN ('agent','rider') AND (expires_at IS NULL OR expires_at>now())",
            [data.message],
          )
        ).rows[0];
      if (!row) throw new ApiError(404, "Location unavailable");
      await ticket(q, a, row.case_id);
      const c = decodeContent(row.content, data.message);
      if (c?.type !== "location")
        throw new ApiError(404, "Location unavailable");
      point = c.pin;
    } else point = data.draft;
    const result = await maps.send(
      new GetStaticMapCommand({
        Center: [point.lng, point.lat].join(","),
        Zoom: 16,
        FileName: "map",
        Width: 640,
        Height: 300,
      }),
    );
    if (!result.Blob) throw new ApiError(503, "Map unavailable");
    return new Response(new Uint8Array(result.Blob), {
      headers: {
        "Content-Type": result.ContentType || "image/png",
        "Cache-Control": "private, no-store",
      },
    });
  });
