import { cleanupMedia } from "../src/chat/cleanup";
if (!["preview", "support", "oidc"].includes(process.env.AUTH_MODE || ""))
  throw Error("Specify AUTH_MODE explicitly");
console.log(await cleanupMedia(process.argv.includes("--apply")));
process.exit(0);
