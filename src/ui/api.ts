export const surface = () =>
  /^\/(rider|widget)(\/|$)/.test(location.pathname) ? "rider" : "agent";
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    signal,
    cache: "no-store",
    headers: {
      "X-Support-Surface": surface(),
      ...(data ? { "Content-Type": "application/json" } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (
    response.status === 401 &&
    (path.startsWith("conversations") || path === "v1/agents")
  ) {
    window.dispatchEvent(new Event("support-session-ended"));
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(error.error || "The request could not be completed");
  }
  return response.json();
}
