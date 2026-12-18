import { handle } from "@/src/auth/http";
import { reserve, uploader } from "@/src/chat/uploads";
export const POST = (req: Request) =>
  handle(async () => reserve(await uploader(req), await req.json()));
