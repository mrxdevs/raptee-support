import * as oidc from "openid-client";
export function origin() {
  return new URL(process.env.PUBLIC_ORIGIN!).origin;
}
export function provider() {
  if (process.env.AUTH_MODE !== "oidc") throw Error("OIDC disabled");
  return oidc.discovery(
    new URL(process.env.OIDC_ISSUER!),
    process.env.OIDC_CLIENT_ID!,
    process.env.OIDC_CLIENT_SECRET!,
  );
}
