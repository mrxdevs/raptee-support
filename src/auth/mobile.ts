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
export async function webRiderAfterOtp(phone: string) {
  const key = process.env.JWT_SECRET;
  if (!key || key.length < 32) throw Error("DMS signing unavailable");
  const token = await new SignJWT({ phoneNumber: phone, source: "web" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(new TextEncoder().encode(key));
  return (await resolveRider(token, phone, "Web", false)).actor;
}

async function resolveRider(
  token: string,
  phone: string,
  channel: "App" | "Web",
  includeDevices: boolean,
) {
  const unauthorized = new ApiError(401, "DMS could not verify the rider");
  async function get(path: string) {
    const unavailable = new ApiError(503, "Customer service unavailable");
    const r = await fetch(
      "https://dinobackend.catalystappsail.in/api/v1/" + path,
      {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(7000),
      },
    ).catch(() => {
      throw unavailable;
    });
    if (r.status === 401 || r.status === 403) throw unauthorized;
    if (!r.ok) throw unavailable;
    return r.json().catch(() => {
      throw unavailable;
    });
  }
  const profile = z
    .object({
      status: z.literal("success"),
      data: z.object({
        phone: z.literal(phone),
        rowid: z.string().regex(/^\d+$/),
        lead_id: z.string().min(1).nullish(),
      }),
    })
    .safeParse(await get("user/profile"));
  if (!profile.success) throw unauthorized;
  const { rowid, lead_id } = profile.data.data;
  const actor = {
    role: "rider" as const,
    tenant: "raptee",
    sub: "dms:" + rowid,
    name: "Rider · " + phone.slice(-4),
    channel,
  };
  if (!includeDevices) return { actor };
  const access = z
    .object({
      status: z.literal("success"),
      devices: z.array(
        z.object({
          phone: z.string(),
          user_id: z.string(),
          vin_no: z.string(),
          user_type: z.string(),
          model: z.string(),
          reg_no: z.string().nullable(),
        }),
      ),
    })
    .safeParse(await get("app/checkDeviceAccess"));
  if (!access.success) throw new ApiError(503, "Vehicle access unavailable");
  return {
    actor,
    devices: access.data.devices
      .filter((d) => d.phone === phone && d.user_id === lead_id)
      .map(({ vin_no, user_type, model, reg_no }) => ({
        vin_no,
        user_type,
        model,
        reg_no,
      })),
  };
}
