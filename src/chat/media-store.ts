import {
  S3Client,
  GetObjectCommand,
  GetObjectTaggingCommand,
  DeleteObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "./service";
const region = process.env.AWS_REGION || "ap-south-1";
const s3 = new S3Client({ region });
const local = () => process.env.AUTH_MODE === "preview";
const folder = () => process.env.PREVIEW_MEDIA_DIR || ".data/chat-files";
function bucket(raw = false) {
  const name = raw ? process.env.UPLOAD_BUCKET : process.env.MEDIA_BUCKET;
  if (!name || process.env.UPLOAD_BUCKET === process.env.MEDIA_BUCKET)
    throw new ApiError(503, "Media buckets unavailable");
  return name;
}
export async function uploadPolicy(
  id: string,
  bytes: number,
  checksum: string,
) {
  if (local()) return null;
  bucket();
  return createPresignedPost(s3, {
    Bucket: bucket(true),
    Key: "incoming/" + id,
    Expires: 300,
    Conditions: [["content-length-range", bytes, bytes]],
    Fields: {
      "x-amz-checksum-algorithm": "SHA256",
      "x-amz-checksum-sha256": checksum,
    },
  });
}
export async function readIncoming(id: string, bytes: number, req: Request) {
  if (local()) {
    if (Number(req.headers.get("content-length")) !== bytes || !req.body)
      throw new ApiError(400, "File size mismatch");
    const reader = req.body.getReader(),
      data = Buffer.alloc(bytes);
    let offset = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes) {
        await reader.cancel();
        throw new ApiError(413, "Too large");
      }
      data.set(value, offset);
      offset += value.length;
    }
    if (offset !== bytes) throw new ApiError(400, "Incomplete upload");
    return data;
  }
  const ref = { Bucket: bucket(true), Key: "incoming/" + id };
  const tags = await s3.send(new GetObjectTaggingCommand(ref));
  const scan = tags.TagSet?.find(
    (t) => t.Key === "GuardDutyMalwareScanStatus",
  )?.Value;
  if (!scan) return null;
  if (scan !== "NO_THREATS_FOUND")
    throw new ApiError(422, "File did not pass the safety check");
  if (!tags.VersionId || tags.VersionId === "null")
    throw new ApiError(503, "Versioned upload storage required");
  const item = await s3.send(
    new GetObjectCommand({ ...ref, VersionId: tags.VersionId }),
  );
  if (!item.Body || item.ContentLength !== bytes) {
    await item.Body?.transformToWebStream().cancel();
    throw new ApiError(400, "File size mismatch");
  }
  return Buffer.from(await item.Body.transformToByteArray());
}
export async function saveMedia(name: string, body: Buffer, mime: string) {
  if (local()) {
    await mkdir(folder(), { recursive: true });
    await writeFile(join(folder(), name), body);
    return;
  }
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: "clean/" + name,
      Body: body,
      ContentType: mime,
      CacheControl: "private, no-store",
    }),
  );
}
export async function removeMedia(name: string) {
  if (local()) return rm(join(folder(), name), { force: true });
  await s3.send(
    new DeleteObjectCommand({ Bucket: bucket(), Key: "clean/" + name }),
  );
}
export async function readMedia(name: string, range?: string) {
  if (local()) {
    const file = await readFile(join(folder(), name));
    if (!range) return { body: new Uint8Array(file), length: file.length };
    const [start, end] = range.slice(6).split("-");
    const lo = Number(start),
      hi = Math.min(file.length - 1, end ? Number(end) : file.length - 1);
    if (lo > hi) throw new ApiError(416, "Invalid range");
    return {
      body: new Uint8Array(file.subarray(lo, hi + 1)),
      length: hi - lo + 1,
      range: "bytes " + lo + "-" + hi + "/" + file.length,
    };
  }
  const obj = await s3.send(
    new GetObjectCommand({
      Bucket: bucket(),
      Key: "clean/" + name,
      Range: range,
    }),
  );
  return {
    body: obj.Body!.transformToWebStream(),
    length: obj.ContentLength!,
    range: obj.ContentRange,
  };
}
