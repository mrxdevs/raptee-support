import { actor } from "@/src/auth/session";
import { subscribe } from "@/src/db/events";
import { db } from "@/src/db";
import { ApiError } from "@/src/chat/service";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  let a;
  try {
    a = await actor(new URL(req.url).searchParams.get("surface") ?? undefined);
  } catch (e) {
    return new Response(null, {
      status: e instanceof ApiError ? e.status : 500,
    });
  }
  await db();
  let cleanup = () => {};
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const emit = (s: string) => controller.enqueue(encoder.encode(s));
      const off = await subscribe(a, (notice) =>
        emit(`data: ${notice ? JSON.stringify(notice) : "refresh"}\n\n`),
      );
      const heartbeat = setInterval(() => emit(": keepalive\n\n"), 20000);
      const timeout = setTimeout(() => {
        cleanup();
        controller.close();
      }, 120000);
      cleanup = () => {
        clearInterval(heartbeat);
        clearTimeout(timeout);
        off();
        req.signal.removeEventListener("abort", cleanup);
      };
      req.signal.addEventListener("abort", cleanup, { once: true });
      if (req.signal.aborted) {
        cleanup();
        controller.close();
      } else emit("retry: 2000\n\n");
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
    },
  });
}
