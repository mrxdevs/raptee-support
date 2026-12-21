export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.AUTH_MODE !== "support" ||
    process.env.NEXT_PHASE === "phase-production-build"
  )
    return;
  const { syncRiderNames } = await import("./src/auth/customers");
  async function run() {
    try {
      await syncRiderNames();
    } catch {
      console.error("Rider name sync unavailable");
    } finally {
      setTimeout(run, 30000).unref();
    }
  }
  void run();
}
