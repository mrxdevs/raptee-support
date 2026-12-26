import {
  checkDeviceAccess,
  customerName,
  resolveCustomer,
  registeredPhone,
} from "./customers";
import { SignJWT, jwtVerify } from "jose";

import { ApiError } from "../chat/service";

export async function mobile(header: string, includeDevices = false) {
  const token = header.match(/^Bearer ([^ ]+)$/i)?.[1];
  const key = process.env.JWT_SECRET;
  if (!key || key.length < 32) throw Error("Mobile verification unavailable");
  const unauthorized = new ApiError(401, "Invalid mobile session");
  if (!token) throw unauthorized;
  const { payload } = await jwtVerify(token, new TextEncoder().encode(key), {
    algorithms: ["HS256"],
    requiredClaims: ["exp", "iat"],
  }).catch(() => {
    throw unauthorized;
  });
  const phone = payload.phoneNumber;
  if (
    typeof phone !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(phone) ||
    payload.source !== "app" ||
    !payload.iat ||
    payload.iat > Date.now() / 1000 + 30
  )
    throw unauthorized;
  return resolveRider(token, phone, "App", includeDevices);
}

// TODO: Replace local signing with DMS OTP verification. See docs/support-auth.md.
export async function webRiderSession(id: string) {
  return webRiderAfterOtp(await registeredPhone(id), id);
}
export async function webRiderAfterOtp(phone: string, expectedId?: string) {
  const key = process.env.JWT_SECRET;
  if (!key || key.length < 32) throw Error("DMS signing unavailable");
  const token = await new SignJWT({ phoneNumber: phone, source: "web" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(new TextEncoder().encode(key));
  return (await resolveRider(token, phone, "Web", false, expectedId)).actor;
}

async function resolveRider(
  token: string,
  phone: string,
  channel: "App" | "Web",
  includeDevices: boolean,
  expectedId?: string,
) {
  const devices = await checkDeviceAccess(token, phone);
  const unique = new Map(devices.map((d) => [d.vin_no, d]));
  const grants = [...unique.values()].map(
    ({ vin_no, user_type, model, reg_no }) => {
      const customer = customerName(devices.filter((d) => d.vin_no === vin_no));
      return {
        vin_no,
        user_type,
        ...(customer ? { customer } : {}),
        model: model ?? null,
        reg_no: reg_no ?? null,
      };
    },
  );
  const cs_id = await resolveCustomer(phone, grants, expectedId, devices);
  const actor = {
    role: "rider" as const,
    tenant: "raptee",
    sub: cs_id,
    cs_id,
    name: "Rider · " + phone.slice(-4),
    channel,
    devices: grants,
  };
  return includeDevices ? { actor, devices: grants } : { actor };
}
