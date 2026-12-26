import { EventEmitter } from "node:events";
import pg from "pg";
import type { Actor, TypingNotice } from "../chat/types";
const g = globalThis as typeof globalThis & {
  rapteeEvents?: EventEmitter;
  rapteeListener?: Promise<void>;
};
const bus = (g.rapteeEvents ??= new EventEmitter());
bus.setMaxListeners(0);
type Notice = { tenant: string; rider: string; vin?: string };
function topic(tenant: string, rider?: string) {
  return JSON.stringify([tenant, rider ?? null]);
}
export function deliver(payload: string) {
  try {
    const n: Notice | TypingNotice = JSON.parse(payload);
    if (typeof n.tenant !== "string" || typeof n.rider !== "string") return;
    const event = "type" in n && n.type === "typing" ? n : undefined;
    if (
      event &&
      (typeof event.case_id !== "string" || typeof event.sub !== "string")
    )
      return;
    bus.emit(topic(n.tenant), event);
    if (typeof n.vin === "string" && n.vin)
      bus.emit(JSON.stringify([n.tenant, "vin", n.vin]), event);
    else bus.emit(topic(n.tenant, n.rider), event);
  } catch {
    /* A malformed notification cannot invalidate a conversation. */
  }
}
export async function subscribe(
  a: Actor,
  refresh: (notice?: TypingNotice) => void,
) {
  if (process.env.DATABASE_URL && !g.rapteeListener) {
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
    });
    client.on("notification", (n) => {
      if (n.payload) deliver(n.payload);
    });
    client.on("error", () => {
      g.rapteeListener = undefined;
      void client.end().catch(() => {});
    });
    g.rapteeListener = client
      .connect()
      .then(() => client.query("LISTEN raptee_cases"))
      .then(() => {})
      .catch((e) => {
        g.rapteeListener = undefined;
        throw e;
      });
  }
  await g.rapteeListener;
  const key = topic(a.tenant, a.role === "rider" ? a.sub : undefined);
  const keys = [key];
  if (a.role === "rider")
    for (const d of a.devices ?? [])
      keys.push(JSON.stringify([a.tenant, "vin", d.vin_no]));
  for (const channel of keys) bus.on(channel, refresh);
  return () => {
    for (const channel of keys) bus.off(channel, refresh);
  };
}
