import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { db } from "../db";
import { actor } from "../auth/session";
import { sameOrigin } from "../auth/http";
import { ticket, ApiError } from "./service";
import type { Actor } from "./types";
import { limits, type FileKind } from "./content";
import { readIncoming, saveMedia, uploadPolicy } from "./media-store";
import { contentKey } from "./attachments";
import { normalize } from "./process-media";

export async function uploader(req: Request) {
  if (process.env.AUTH_MODE !== "support" || !req.headers.get("authorization"))
    sameOrigin(req);
  return actor();
}
const intent = z.object({
  caseId: z.uuid().nullish(),
  vin: z.string().trim().min(1).max(128).nullish(),
  kind: z.enum(["photo", "video", "audio"]),
  bytes: z.number().int().positive(),
  checksum: z.string().regex(/^[a-zA-Z0-9+/]{43}=$/),
});
async function authorize(a: Actor, id?: string | null, vin?: string | null) {
  if (id) {
    await ticket(await db(), a, id);
    return;
  }
  if (a.role !== "rider" || (vin && !a.devices?.some((d) => d.vin_no === vin)))
    throw new ApiError(403, "Conversation unavailable");
}
export async function reserve(a: Actor, data: unknown) {
  const { caseId, vin, kind, bytes, checksum } = intent.parse(data);
  if (bytes > limits[kind]) throw new ApiError(413, "File exceeds size limit");
  await authorize(a, caseId, vin);
  contentKey();
  const id = randomUUID();
  const policy = await uploadPolicy(id, bytes, checksum);
  await (
    await db()
  ).tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(741209,hashtext($1))", [a.sub]);
    const usage = (
      await q.query(
        "SELECT coalesce(sum(bytes),0) AS used,count(*) FILTER(WHERE created_at>now()-interval '1 minute') AS recent FROM chat_uploads WHERE workspace=$1 AND sender=$2 AND created_at>now()-interval '24 hours'",
        [a.tenant, a.sub],
      )
    ).rows[0];
    if (+usage.used + bytes > 250_000_000 || +usage.recent >= 30)
      throw new ApiError(429, "Upload limit reached. Try again later.");
    await q.query(
      "INSERT INTO chat_uploads(id,workspace,sender,case_id,vin_no,kind,bytes,checksum) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        id,
        a.tenant,
        a.sub,
        caseId ?? null,
        caseId ? null : (vin ?? null),
        kind,
        bytes,
        checksum,
      ],
    );
  });
  return { id, policy };
}
let processors = 0;
export async function finish(a: Actor, id: string, req: Request) {
  const store = await db();
  const row = (
    await store.query(
      "SELECT * FROM chat_uploads WHERE id=$1 AND workspace=$2 AND sender=$3 AND created_at>now()-interval '24 hours'",
      [id, a.tenant, a.sub],
    )
  ).rows[0];
  if (!row) throw new ApiError(404, "Upload unavailable");
  await authorize(a, row.case_id, row.vin_no);
  if (row.ready) return { ready: true };
  const lock = await store.query(
    "UPDATE chat_uploads SET processing_at=now() WHERE id=$1 AND NOT ready AND (processing_at IS NULL OR processing_at<now()-interval '5 minutes') RETURNING id",
    [id],
  );
  if (!lock.rows.length) return { ready: false };
  try {
    if (processors >= 2) {
      if (process.env.AUTH_MODE === "preview")
        throw new ApiError(429, "Media processor busy. Try again.");
      return { ready: false };
    }
    processors++;
    try {
      const input = await readIncoming(id, row.bytes, req);
      if (!input) return { ready: false };
      if (createHash("sha256").update(input).digest("base64") !== row.checksum)
        throw new ApiError(400, "Checksum mismatch");
      const { main, preview } = await normalize(row.kind, input);
      await saveMedia(id + ".preview", preview, "image/webp");
      await saveMedia(id, main, mime[row.kind as FileKind]);
      await store.query("UPDATE chat_uploads SET ready=true WHERE id=$1", [id]);
      return { ready: true };
    } finally {
      processors--;
    }
  } finally {
    await store.query(
      "UPDATE chat_uploads SET processing_at=NULL WHERE id=$1",
      [id],
    );
  }
}
export const mime = {
  photo: "image/webp",
  video: "video/mp4",
  audio: "audio/mp4",
};
