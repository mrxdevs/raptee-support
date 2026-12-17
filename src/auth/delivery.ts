import nodemailer from "nodemailer";
import { z } from "zod";

function setting(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error("Missing " + key);
  return value;
}

const code = z.string().regex(/^\d{6}$/);

// Call only after eligibility and rate checks in the challenge service.
export async function sendRiderCode(phone: string, otp: string) {
  z.string()
    .regex(/^\d{4}$/)
    .parse(otp);
  z.string()
    .regex(/^\+91[0-9]{10}$/)
    .parse(phone);
  const url = new URL("/v1/sms/messages", setting("QUIKBERRY_BASE_URL"));
  if (url.origin !== "https://rest.qikberry.ai")
    throw Error("Invalid SMS host");
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization:
        "Bearer " + setting("QUIKBERRY_AUTH").replace(/^Bearer\s+/i, ""),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: "RAPTEE",
      to: phone,
      service: "T",
      Type: "A",
      Template_id: "1007622888555669784",
      message:
        "Welcome to Raptee! Your OTP is: " +
        otp +
        ". Thrilled to have you with us!",
    }),
  });
  // An SMS can arrive even when the gateway times out or returns a different
  // acknowledgement. Never consume an OTP based on the delivery receipt.
  if (!response.ok) {
    console.warn("SMS gateway HTTP error", response.status);
    return response.status >= 500 || response.status === 408
      ? "unknown"
      : "rejected";
  }
  const body = await response.json().catch(() => null);
  const status = String(body?.status ?? "")
    .trim()
    .toLowerCase();
  if (
    body?.success === false ||
    ["failed", "failure", "error", "rejected"].includes(status)
  )
    return "rejected";
  return body?.success === true ||
    ["success", "accepted", "queued"].includes(status)
    ? "accepted"
    : "unknown";
}

export async function sendAgentCode(email: string, otp: string) {
  code.parse(otp);
  z.email().parse(email);
  const host = setting("ZEPTO_MAIL_SERVER");
  if (host !== "smtp.zeptomail.in") throw Error("Invalid mail host");
  const port = Number(process.env.ZEPTO_MAIL_PORT || 587);
  if (![465, 587].includes(port)) throw Error("Invalid SMTP port");
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: setting("ZEPTO_MAIL_USERNAME"),
      pass: setting("ZEPTO_MAIL_PASS"),
    },
  });
  await transport
    .sendMail({
      from: {
        name: "Raptee Support",
        address: z.email().parse(setting("ZEPTO_MAIL_FROM")),
      },
      to: email,
      subject: "Raptee Support sign-in code",
      text:
        "Your Raptee Support sign-in code is " +
        otp +
        ". Do not share it with anyone.",
    })
    .catch(() => {
      throw Error("Email delivery failed");
    });
}
