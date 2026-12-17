import { handle } from "@/src/auth/http";
import { mobile } from "@/src/auth/mobile";
import { requireSupport } from "@/src/auth/access";
import { actor } from "@/src/auth/session";
export const GET = (req: Request) =>
  handle(async () => {
    requireSupport();
    const header = req.headers.get("authorization");
    return header ? mobile(header, true) : { actor: await actor() };
  });
