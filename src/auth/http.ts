import { ApiError } from "../chat/service";
import { ZodError } from "zod";
export async function handle(fn: () => Promise<unknown>) {
  try {
    const result = await fn();
    if (result instanceof Response) return result;
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    const status =
      e instanceof ApiError
        ? e.status
        : e instanceof SyntaxError || e instanceof ZodError
          ? 400
          : 500;
    if (status === 500)
      console.error(
        "Support request failed",
        e instanceof Error ? e.name : "Unknown error",
      );
    return Response.json(
      {
        error:
          e instanceof ApiError
            ? e.message
            : status === 400
              ? "Invalid request"
              : "Service unavailable",
      },
      { status },
    );
  }
}
export function sameOrigin(req: Request) {
  const expected = process.env.PUBLIC_ORIGIN || new URL(req.url).origin;
  if (req.headers.get("origin") !== expected)
    throw new ApiError(403, "Origin denied");
}
