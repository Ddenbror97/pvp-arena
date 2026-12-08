/**
 * The battle royale's match server, as the site's server functions reach it: its own Worker when
 * one is deployed, otherwise the combined one, and the shared secret its internal routes take.
 * Server side only (called inside server function handlers).
 */
export async function brRuntime() {
  const { workerEnv } = await import("@/lib/worker-env");
  const origin = workerEnv("FPS_BR_RUNTIME_ORIGIN") || workerEnv("FPS_RUNTIME_ORIGIN"),
    secret = workerEnv("FPS_RUNTIME_SECRET");
  if (!origin || !secret || secret.length < 32) throw new Error("FPS_RUNTIME_UNAVAILABLE");
  const url = new URL(origin);
  if (
    url.protocol !== "https:" &&
    !(process.env["NODE_ENV"] !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname))
  )
    throw new Error("INVALID_FPS_RUNTIME");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("INVALID_FPS_RUNTIME");
  return { origin: url.origin, secret };
}
