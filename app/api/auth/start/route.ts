import * as oidc from "openid-client";
import { origin, provider } from "@/src/auth/oidc";
import { writeToken } from "@/src/auth/session";
export async function GET(req: Request) {
  if (process.env.AUTH_MODE !== "oidc")
    return new Response(null, { status: 404 });
  const config = await provider(),
    state = oidc.randomState(),
    nonce = oidc.randomNonce(),
    verifier = oidc.randomPKCECodeVerifier();
  const dest =
    new URL(req.url).searchParams.get("surface") === "agent" ? "/" : "/rider";
  await writeToken("raptee-flow", { state, nonce, verifier, dest }, 600);
  return Response.redirect(
    oidc.buildAuthorizationUrl(config, {
      redirect_uri: origin() + "/api/auth/callback",
      scope: "openid profile",
      code_challenge_method: "S256",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      state,
      nonce,
    }),
  );
}
