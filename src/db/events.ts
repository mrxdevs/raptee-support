import { EventEmitter } from "node:events";
import pg from "pg";
import type { Actor } from "../chat/types";
const g = globalThis as typeof globalThis & {
  rapteeEvents?: EventEmitter;
  rapteeListener?: Promise<void>;
};
const bus = (g.rapteeEvents ??= new EventEmitter());
bus.setMaxListeners(0);
type Notice = { tenant: string; rider: string };
function topic(tenant: string, rider?: string) {
  return JSON.stringify([tenant, rider ?? null]);
}
export function deliver(payload: string) {
  try {
    const n: Notice = JSON.parse(payload);
    if (typeof n.tenant !== "string" || typeof n.rider !== "string") return;
    bus.emit(topic(n.tenant));
    bus.emit(topic(n.tenant, n.rider));
  } catch {
    /* A malformed notification cannot invalidate a conversation. */
  }
}
export async function subscribe(a: Actor, refresh: () => void) {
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
  bus.on(key, refresh);
  return () => {
    bus.off(key, refresh);
  };
}
