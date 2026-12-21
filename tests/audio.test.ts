import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { contentSchema, summary } from "../src/chat/content";

test("audio origin distinguishes microphone recordings and files while retaining old clips", () => {
  const audio = { type: "audio", ids: [randomUUID()], caption: "" };
  assert.deepEqual(contentSchema.parse(audio), audio);
  assert.equal(summary(contentSchema.parse(audio)), "Audio message");
  assert.equal(
    summary(contentSchema.parse({ ...audio, source: "recording" })),
    "Voice note",
  );
  assert.equal(
    summary(contentSchema.parse({ ...audio, source: "file" })),
    "Audio file",
  );
  assert.equal(
    contentSchema.safeParse({ ...audio, source: "other" }).success,
    false,
  );
  assert.equal(
    contentSchema.safeParse({ ...audio, type: "photo", source: "file" })
      .success,
    false,
  );
});
