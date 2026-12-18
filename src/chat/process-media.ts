import sharp from "sharp";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiError } from "./service";
import type { FileKind } from "./content";
const run = promisify(execFile);
const invalid = () =>
  new ApiError(
    422,
    "Unsupported or damaged media. Check file type and duration.",
  );
async function photo(input: Buffer) {
  const image = sharp(input, {
    limitInputPixels: 40_000_000,
    failOn: "warning",
  });
  const info = await image.metadata();
  if (!["jpeg", "png", "webp"].includes(info.format) || (info.pages ?? 1) > 1)
    throw invalid();
  return {
    main: await image
      .rotate()
      .resize(4096, 4096, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer(),
    preview: await image
      .clone()
      .resize(640, 640, { fit: "inside", withoutEnlargement: true })
      .webp()
      .toBuffer(),
  };
}
export async function normalize(kind: FileKind, input: Buffer) {
  try {
    if (kind === "photo") return await photo(input);
    const dir = await mkdtemp(join(tmpdir(), "support-media-"));
    try {
      const source = join(dir, "input"),
        video = kind === "video",
        max = video ? 60 : 180;
      const output = join(dir, video ? "clip.mp4" : "voice.m4a");
      await writeFile(source, input);
      const opts = {
        timeout: 45000,
        windowsHide: true,
        maxBuffer: 100000,
        env: {
          NODE_ENV: process.env.NODE_ENV,
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
        },
      };
      const flags = [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        video ? "mov" : "mov,ogg,matroska,webm,mp3",
      ];
      const probe = async (path: string) =>
        JSON.parse(
          (
            await run(
              process.env.FFPROBE_PATH || "ffprobe",
              [
                ...flags,
                "-show_entries",
                "format=duration:stream=codec_type,width,height",
                "-of",
                "json",
                path,
              ],
              opts,
            )
          ).stdout,
        );
      const meta = await probe(source);
      const picture = meta.streams.find(
        (s: { codec_type: string }) => s.codec_type === "video",
      );
      if (
        Boolean(picture) !== video ||
        (picture && picture.width * picture.height > 9000000)
      )
        throw invalid();
      if (Number(meta.format.duration) > max)
        throw new ApiError(422, "Maximum duration is " + max + " seconds");
      const ff = process.env.FFMPEG_PATH || "ffmpeg";
      await run(
        ff,
        [
          "-nostdin",
          ...flags,
          "-threads",
          "2",
          "-i",
          source,
          "-map_metadata",
          "-1",
          "-map_chapters",
          "-1",
          "-t",
          String(max + 1),
          ...(video
            ? [
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
                "-vf",
                "scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=24",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-threads",
                "2",
                "-preset",
                "veryfast",
                "-crf",
                "24",
                "-maxrate",
                "4M",
                "-bufsize",
                "8M",
              ]
            : ["-map", "0:a:0", "-vn"]),
          "-c:a",
          "aac",
          "-ac",
          "2",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          output,
        ],
        opts,
      );
      const seconds = Number((await probe(output)).format.duration);
      if (!(seconds > 0 && seconds <= max + 0.05)) throw invalid();
      const preview = join(dir, "preview.png");
      await run(
        ff,
        [
          "-nostdin",
          "-v",
          "error",
          "-i",
          output,
          ...(video
            ? ["-vf", "scale=480:-2"]
            : ["-filter_complex", "showwavespic=s=480x80:colors=0x399b94"]),
          "-frames:v",
          "1",
          preview,
        ],
        opts,
      );
      return {
        main: await readFile(output),
        preview: await sharp(preview).webp().toBuffer(),
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new ApiError(503, "Media processor unavailable");
    throw invalid();
  }
}
