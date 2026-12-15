import * as oidc from "openid-client";
import { cookies } from "next/headers";
import { origin, provider } from "@/src/auth/oidc";
import { readToken, signIn } from "@/src/auth/session";
export async function GET(req: Request) {
  if (process.env.AUTH_MODE !== "oidc")
    return new Response(null, { status: 404 });
  const flow = await readToken("raptee-flow");
  (await cookies()).delete("raptee-flow");
  if (!flow) return new Response("Sign-in expired", { status: 401 });
  try {
    const url = new URL(
      "/api/auth/callback" + new URL(req.url).search,
      origin(),
    );
    const token = await oidc.authorizationCodeGrant(await provider(), url, {
      pkceCodeVerifier: String(flow.verifier),
      expectedState: String(flow.state),
      expectedNonce: String(flow.nonce),
      idTokenExpected: true,
    });
    const claims = token.claims()!;
    const groups = claims[process.env.OIDC_GROUPS_CLAIM || "cognito:groups"];
    const staff =
      Array.isArray(groups) &&
      groups.includes(process.env.OIDC_AGENT_GROUP || "support-agents");
    if (flow.dest === "/" && !staff)
      return new Response("Agent access required", { status: 403 });
    await signIn({
      tenant: "raptee",
      role: staff ? "agent" : "rider",
      sub: claims.sub,
      name: typeof claims.name === "string" ? claims.name : "Raptee user",
    });
    return Response.redirect(new URL(staff ? "/" : "/rider", origin()));
  } catch {
    return new Response("Sign-in could not be verified", { status: 401 });
  }
}
