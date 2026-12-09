import "./lib/error-capture";

import { applyWorkerEnv } from "./lib/worker-env";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { canonicalHostRedirect, httpsRedirect, withSecurityHeaders } from "./lib/security-headers";
import { fpsLobbyRedirect } from "./lib/seo/fps-lobby-redirect";
import { retiredGuideResponse } from "./lib/guides/retired";
import { homeVideoResponse } from "./lib/home-video.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function movedRedirect(request: Request): Response | null {
  return retiredGuideResponse(new URL(request.url));
}

async function handle(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  const redirect =
    canonicalHostRedirect(request) ??
    httpsRedirect(request) ??
    fpsLobbyRedirect(request) ??
    movedRedirect(request);
  if (redirect) return redirect;
  const video = await homeVideoResponse(request, env);
  if (video) return video;
  applyWorkerEnv(env);
  applyWorkerEnv(typeof process !== "undefined" ? process.env : undefined);
  try {
    const handler = await getServerEntry();
    const response = await handler.fetch(request, env, ctx);
    return await normalizeCatastrophicSsrResponse(response);
  } catch (error) {
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const response = await handle(request, env, ctx);
    // new Response() rejects status 101, so protocol upgrades pass through as-is.
    if (response.status === 101) return response;
    return withSecurityHeaders(request, response);
  },
};
