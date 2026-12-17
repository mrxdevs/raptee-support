import { webRiderAfterOtp } from "@/src/auth/mobile";
import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { handle, sameOrigin } from "@/src/auth/http";
import { signIn } from "@/src/auth/session";
import { staff, requireSupport } from "@/src/auth/access";
import { sendAgentCode, sendRiderCode } from "@/src/auth/delivery";
import { db } from "@/src/db";
import { ApiError } from "@/src/chat/service";
function hash(input: string) {
  const key = process.env.SESSION_SECRET;
  if (!key || key.length < 32) throw Error("Missing session secret");
  return createHmac("sha256", key)
    .update("support-otp:" + input)
    .digest("hex");
}
export const POST = (req: Request) =>
  handle(async () => {
    requireSupport();
    sameOrigin(req);
    const input = await req.json();
    const store = await db();
    if (input.action === "start") {
      const target = z
        .union([z.email().max(254), z.string().regex(/^\+91\d{10}$/)])
        .parse(input.target)
        .toLowerCase();
      const email = target.includes("@");
      const id = randomUUID(),
        code = email
          ? randomInt(100000, 1000000).toString()
          : randomInt(10000).toString().padStart(4, "0");
      const allowed = await store.tx(async (q) => {
        await q.query("SELECT pg_advisory_xact_lock(741207)");
        await q.query(
          "DELETE FROM support_codes WHERE created_at<now()-interval '1 hour'",
        );
        const count = await q.query(
          "SELECT count(*) AS total,count(*) FILTER(WHERE target=$1) AS attempts, count(*) FILTER(WHERE target=$1 AND created_at>now()-interval '60 seconds') AS recent FROM support_codes",
          [target],
        );
        const { total, attempts, recent } = count.rows[0];
        if (+recent)
          throw new ApiError(
            429,
            "Please wait one minute between code requests.",
          );
        if (+total >= 100 || +attempts >= 5)
          throw new ApiError(
            429,
            "Too many code requests. Please try again in an hour.",
          );
        await q.query(
          "UPDATE support_codes SET used=true WHERE target=$1 AND NOT used",
          [target],
        );
        await q.query(
          "INSERT INTO support_codes(id,target,digest) VALUES($1,$2,$3)",
          [id, target, hash(id + ":" + code)],
        );
        return true;
      });
      if (allowed && !email) {
        const receipt = await sendRiderCode(target, code).catch(
          () => "unknown",
        );
        if (receipt === "rejected") {
          await store.query("UPDATE support_codes SET used=true WHERE id=$1", [
            id,
          ]);
          throw new ApiError(
            503,
            "SMS could not be sent. Please try again in a minute.",
          );
        }
        if (receipt === "unknown") console.warn("SMS delivery unconfirmed");
      } else if (allowed) {
        try {
          if (await staff(target)) await sendAgentCode(target, code);
        } catch {
          await store.query("UPDATE support_codes SET used=true WHERE id=$1", [
            id,
          ]);
          console.error("Email delivery unavailable");
        }
      }
      return { challengeId: id, expiresIn: 120 };
    }
    const { challengeId, code } = z
      .object({
        action: z.literal("verify"),
        challengeId: z.uuid(),
        code: z.string().regex(/^(?:\d{4}|\d{6})$/),
      })
      .parse(input);
    const target = await store.tx(async (q) => {
      const r = await q.query(
        "UPDATE support_codes SET attempts=attempts+1 WHERE id=$1 AND NOT used AND attempts < (CASE WHEN target LIKE '%@%' THEN 5 ELSE 3 END) AND created_at>now()-interval '2 minutes' RETURNING digest,target",
        [challengeId],
      );
      const row = r.rows[0];
      if (
        !row ||
        !timingSafeEqual(
          Buffer.from(row.digest),
          Buffer.from(hash(challengeId + ":" + code)),
        )
      )
        return null;
      await q.query("UPDATE support_codes SET used=true WHERE id=$1", [
        challengeId,
      ]);
      return row.target as string;
    });
    if (!target) throw new ApiError(401, "Invalid or expired code");
    if (target.includes("@")) {
      const agent = await staff(target);
      if (!agent) throw new ApiError(403, "Staff access unavailable");
      await signIn({
        role: "agent",
        name: agent.name,
        tenant: "raptee",
        sub: "staff:" + agent.id,
        email: target,
        revision: agent.revision,
        channel: "Web",
      });
    } else await signIn(await webRiderAfterOtp(target));
    return { ok: true };
  });
