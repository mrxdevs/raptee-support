import { handle } from "@/src/auth/http";
import { mobile } from "@/src/auth/mobile";
import { requireSupport } from "@/src/auth/access";
import { actor } from "@/src/auth/session";
export const GET = (req: Request) =>
  handle(async () => {
    requireSupport();
    const header = req.headers.get("authorization");
    if (header) return mobile(header, true);
    const who = await actor();
    return { actor: who, devices: who.devices };
  });
