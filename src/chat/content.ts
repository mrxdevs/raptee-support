import { z } from "zod";

export const limits = {
  photo: 10_000_000,
  video: 50_000_000,
  audio: 10_000_000,
};
export type FileKind = keyof typeof limits;
export const formats = {
  photo: ["image/jpeg", "image/webp", "image/png"],
  video: ["video/mp4", "video/quicktime"],
  audio: ["audio/mp4", "audio/x-m4a", "audio/mpeg", "audio/ogg", "audio/webm"],
};
export const pin = z
  .object({
    title: z
      .string()
      .trim()
      .max(80)
      .transform((s) => s || "Shared location"),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracy: z.number().nonnegative().nullable(),
    captured: z.iso.datetime(),
  })
  .strict();
export type Pin = z.output<typeof pin>;
const attachment = z
  .object({
    ids: z.array(z.uuid()).min(1).max(5),
    caption: z.string().trim().max(500).default(""),
  })
  .strict();
export const contentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("location"), pin }).strict(),
  attachment.extend({ type: z.enum(["photo", "video"]) }),
  attachment.extend({
    type: z.literal("audio"),
    source: z.enum(["recording", "file"]).optional(),
  }),
]);
export type Content = z.output<typeof contentSchema>;
export function summary(c: Content) {
  switch (c.type) {
    case "photo":
      return c.ids.length === 1 ? "Photo" : c.ids.length + " photos";
    case "video":
      return "Video";
    case "audio":
      return c.source === "recording"
        ? "Voice note"
        : c.source === "file"
          ? "Audio file"
          : "Audio message";
    case "location":
      return "Location shared";
  }
}
export const messageFields = {
  body: z.string().trim().max(4000).optional(),
  content: contentSchema.optional(),
  key: z.uuid(),
};
export function validMessage(v: {
  body?: string;
  content?: Content;
  note?: boolean;
}) {
  return v.content ? !v.body && !v.note : !!v.body;
}
