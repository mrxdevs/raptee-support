import { isDeepStrictEqual } from "node:util";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import type { Query } from "../db";
import type { Actor } from "./types";
import { type Content, contentSchema } from "./content";
import { ApiError } from "./service";

export function contentKey() {
  const raw = process.env.MEDIA_CONTENT_KEY;
  if (raw && /^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  if (process.env.AUTH_MODE === "preview")
    return createHash("sha256")
      .update("preview:" + process.env.SESSION_SECRET)
      .digest();
  throw new ApiError(503, "Private message storage is not configured");
}
export function encodeContent(content: Content, id: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", contentKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const payload = Buffer.concat([
    iv,
    cipher.update(JSON.stringify(content)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return JSON.stringify({ v: 1, sealed: payload.toString("base64") });
}
export function decodeContent(stored: unknown, id: string): Content | null {
  if (!stored) return null;
  const b = Buffer.from((stored as { sealed: string }).sealed, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    contentKey(),
    b.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(b.subarray(-16));
  return contentSchema.parse(
    JSON.parse(
      Buffer.concat([
        decipher.update(b.subarray(12, -16)),
        decipher.final(),
      ]).toString(),
    ),
  );
}
export function sameContent(stored: unknown, id: string, next?: Content) {
  return isDeepStrictEqual(decodeContent(stored, id), next ?? null);
}
export function retentionDays(content: Content) {
  const raw =
    process.env[
      content.type === "location"
        ? "LOCATION_RETENTION_DAYS"
        : "MEDIA_RETENTION_DAYS"
    ];
  if (!raw || raw === "0") return null;
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 36500)
    throw new ApiError(503, "Invalid retention setting");
  return Number(raw);
}
export async function linkUploads(
  q: Query,
  a: Actor,
  caseId: string,
  messageId: string,
  c: Content,
) {
  if (c.type === "location") return;
  if (
    new Set(c.ids).size !== c.ids.length ||
    (c.type !== "photo" && c.ids.length !== 1)
  )
    throw new ApiError(400, "Invalid attachment count");
  const result = await q.query(
    `UPDATE chat_uploads u SET message_id=$1 FROM cases t
 WHERE t.id=$2 AND u.id=ANY($3::uuid[]) AND u.sender=$4 AND u.workspace=$5 AND u.kind=$6
 AND u.ready AND u.message_id IS NULL AND u.created_at>now()-interval '24 hours'
 AND (u.case_id=t.id OR (u.case_id IS NULL AND (t.vin_no IS NOT NULL OR t.rider=u.sender) AND u.vin_no IS NOT DISTINCT FROM t.vin_no))
 RETURNING u.bytes`,
    [messageId, caseId, c.ids, a.sub, a.tenant, c.type],
  );
  if (
    result.rows.length !== c.ids.length ||
    result.rows.reduce((s, r) => s + r.bytes, 0) > 50_000_000
  )
    throw new ApiError(409, "Attachment unavailable for this conversation");
}
