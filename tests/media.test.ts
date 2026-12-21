import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createCase, history, send, list } from "../src/chat/service";
import { db } from "../src/db";
import { contentSchema, type Content } from "../src/chat/content";
import { retentionDays } from "../src/chat/attachments";
import { normalize } from "../src/chat/process-media";

import sharp from "sharp";

process.env.AUTH_MODE = "preview";
process.env.PREVIEW_DATA_DIR = "memory://";
process.env.DATABASE_URL = "";
process.env.SESSION_SECRET = "s".repeat(40);
delete process.env.MEDIA_RETENTION_DAYS;
delete process.env.LOCATION_RETENTION_DAYS;
const a = {
  role: "rider" as const,
  sub: "r1",
  name: "Example",
  tenant: "sample",
};
const b = { ...a, sub: "r2" };
const pin = {
  title: "North gate",
  lat: 13.06,
  lng: 80.21,
  captured: new Date().toISOString(),
  accuracy: 15,
};
const content: Content = { type: "location", pin };

test("locations are private, idempotent, encrypted and retained without expiry by default", async () => {
  assert.equal(retentionDays(content), null);
  assert.equal(
    contentSchema.safeParse({ ...content, pin: { ...pin, lat: 91 } }).success,
    false,
  );
  const key = randomUUID(),
    id = await createCase(a, "Help", "", key, null, content);
  assert.equal(await createCase(a, "Help", "", key, null, content), id);
  await assert.rejects(
    createCase(a, "Help", "", key, null, {
      ...content,
      pin: { ...pin, title: "Other" },
    }),
    { status: 409 },
  );
  const message = (await history(a, id, 0)).messages[0];
  assert.deepEqual(message.content, content);
  assert.equal((await list(a))[0].latest, "Location shared");
  await assert.rejects(history(b, id, 0), { status: 404 });
  const store = await db();
  const record = (
    await store.query("SELECT content,expires_at FROM messages WHERE id=$1", [
      message.id,
    ])
  ).rows[0];
  assert.equal(record.expires_at, null);
  assert.ok(!JSON.stringify(record).includes(pin.title));
  process.env.LOCATION_RETENTION_DAYS = "1";
  await send(a, id, "", false, randomUUID(), message.id, content);
  delete process.env.LOCATION_RETENTION_DAYS;
  await store.query(
    "UPDATE messages SET expires_at=now()-interval '1 minute' WHERE case_id=$1 AND expires_at IS NOT NULL",
    [id],
  );
  const result = await history(a, id, 0);
  assert.equal(result.messages[1].content, null);
  assert.equal(result.messages[1].quote?.body, "Location shared");
  assert.deepEqual(result.messages[0].content, content);
});

test("photo, thumbnail and range access require the authorized conversation", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "chat-test-"));
  process.env.PREVIEW_MEDIA_DIR = dir;
  t.after(() => rm(dir, { recursive: true, force: true }));
  const next = createRequire(import.meta.url)("next/headers");
  let cookie = "";
  t.mock.method(next, "headers", async () => new Headers());
  t.mock.method(next, "cookies", async () => ({
    has: () => true,
    get: () => ({ value: cookie }),
    set: (_: string, v: string) => {
      cookie = v;
    },
  }));
  const { reserve, finish } = await import("../src/chat/uploads");
  const file = await readFile("public/t30.webp");
  const data = {
    kind: "photo",
    bytes: file.length,
    checksum: createHash("sha256").update(file).digest("base64"),
  };
  await assert.rejects(reserve(a, { ...data, bytes: 10000001 }), {
    status: 413,
  });
  const { id } = await reserve(a, data);
  const upload = () =>
    new Request("http://localhost", {
      method: "POST",
      headers: { "content-length": String(file.length) },
      body: file,
    });
  await assert.rejects(finish(b, id, upload()), { status: 404 });
  assert.deepEqual(await finish(a, id, upload()), { ready: true });
  const media: Content = {
    type: "photo",
    ids: [id],
    caption: "Private caption",
  };
  const key = randomUUID();
  await assert.rejects(createCase(b, "Help", "", key, null, media), {
    status: 409,
  });
  const caseId = await createCase(a, "Help", "", key, null, media);
  assert.equal((await list(a))[0].latest, "Photo");
  assert.deepEqual(
    (await history(a, caseId, 0)).messages.at(-1)?.content,
    media,
  );
  assert.equal(await createCase(a, "Help", "", key, null, media), caseId);
  await assert.rejects(
    send(a, caseId, "", false, randomUUID(), undefined, media),
    { status: 409 },
  );
  await assert.rejects(normalize("photo", Buffer.from("<script>")), {
    status: 422,
  });
  const { signIn } = await import("../src/auth/session");
  const { GET } = await import("../app/api/uploads/[id]/route");
  const get = (query = "", headers = {}) =>
    GET(
      new Request("http://localhost/api/uploads/" + id + "?surface=rider" + query, { headers }),
      { params: Promise.resolve({ id }) },
    );
  await signIn(b);
  assert.equal((await get()).status, 404);
  await signIn(a);
  const image = await get("&preview=1");
  assert.equal(image.status, 200);
  assert.equal(
    (await sharp(Buffer.from(await image.arrayBuffer())).metadata()).format,
    "webp",
  );
  const range = await get("", { range: "bytes=0-4" });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 5);
  const orphan = await reserve(a, data);
  await finish(a, orphan.id, upload());
  await (
    await db()
  ).query("UPDATE chat_uploads SET created_at=now()-interval '2 days'");
  const { cleanupMedia } = await import("../src/chat/cleanup");
  assert.equal((await cleanupMedia()).eligibleFiles, 1);
  await cleanupMedia(true);
  assert.equal((await cleanupMedia()).eligibleFiles, 0);
  assert.equal((await get()).status, 200);
  await assert.rejects(readFile(join(dir, orphan.id)), { code: "ENOENT" });
});
test(
  "process real video and audio with poster and waveform",
  { skip: !process.env.FFMPEG_PATH },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "chat-clips-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    for (const kind of ["video", "audio"] as const) {
      const path = join(dir, kind === "video" ? "test.mp4" : "test.webm");
      execFileSync(
        process.env.FFMPEG_PATH!,
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          kind === "video"
            ? "color=blue:size=320x240:duration=1"
            : "sine=duration=1",
          "-c",
          kind === "video" ? "libx264" : "libopus",
          path,
        ],
        { windowsHide: true },
      );
      const out = await normalize(kind, await readFile(path));
      assert.equal(out.main.toString("ascii", 4, 8), "ftyp");
      assert.equal((await sharp(out.preview).metadata()).format, "webp");
    }
  },
);

test("only scanned S3 object versions can be read for processing", async (t) => {
  const { S3Client, GetObjectTaggingCommand } =
    await import("@aws-sdk/client-s3");
  const { readIncoming } = await import("../src/chat/media-store");
  const saved = process.env;
  process.env = {
    ...saved,
    AUTH_MODE: "support",
    UPLOAD_BUCKET: "incoming-test",
    MEDIA_BUCKET: "clean-test",
  };
  t.after(() => {
    process.env = saved;
  });
  let scan = "",
    version = "v1",
    reads = 0;
  t.mock.method(
    S3Client.prototype,
    "send",
    async (command: { input: { VersionId?: string } }) => {
      if (command instanceof GetObjectTaggingCommand)
        return {
          VersionId: version,
          TagSet: scan
            ? [{ Key: "GuardDutyMalwareScanStatus", Value: scan }]
            : [],
        };
      reads++;
      assert.equal(command.input.VersionId, "v1");
      return {
        ContentLength: 3,
        Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
      };
    },
  );
  const check = () =>
    readIncoming("test", 3, new Request("https://example.invalid"));
  assert.equal(await check(), null);
  scan = "THREATS_FOUND";
  await assert.rejects(check(), { status: 422 });
  scan = "NO_THREATS_FOUND";
  version = "null";
  await assert.rejects(check(), { status: 503 });
  assert.equal(reads, 0);
  version = "v1";
  assert.deepEqual(await check(), Buffer.from([1, 2, 3]));
  assert.equal(reads, 1);
});
