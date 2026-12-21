import { resolveCustomer, registeredPhone, riderName } from "./customers";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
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
  const unauthorized = new ApiError(401, "DMS could not verify the rider");
  const unavailable = new ApiError(503, "Vehicle access unavailable");
  const response = await fetch(
    "https://dinobackend.catalystappsail.in/api/v1/app/checkDeviceAccess",
    {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    },
  ).catch(() => {
    throw unavailable;
  });
  if (response.status === 401 || response.status === 403) throw unauthorized;
  if (!response.ok) throw unavailable;
  const access = z
    .object({
      status: z.literal("success"),
      devices: z.array(
        z.object({
          phone: z.string(),
          vin_no: z.string().trim().min(1),
          user_type: z.string().trim().min(1),
          model: z.string().nullish(),
          reg_no: z.string().nullish(),
        }),
      ),
    })
    .safeParse(await response.json().catch(() => null));
  if (!access.success) throw unavailable;
  const devices = access.data.devices.filter((d) => d.phone === phone);
  if (access.data.devices.length && !devices.length) throw unauthorized;

  const unique = new Map(devices.map((d) => [d.vin_no, d]));
  const grants = [...unique.values()].map(
    ({ vin_no, user_type, model, reg_no }) => ({
      vin_no,
      user_type,
      model: model ?? null,
      reg_no: reg_no ?? null,
    }),
  );
  const cs_id = await resolveCustomer(phone, grants, expectedId);
  const actor = {
    role: "rider" as const,
    tenant: "raptee",
    sub: cs_id,
    cs_id,
    name: await riderName(cs_id, token, phone),
    channel,
    devices: grants,
  };
  return includeDevices ? { actor, devices: grants } : { actor };
}
