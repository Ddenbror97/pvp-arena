import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { signAdmission } from "../src/lib/fps/ticket";
import { BR_RULESET_VERSION } from "../src/lib/fps/br/ruleset";
import { WORLD_ASSETS } from "../src/lib/fps/br/world";
import { PRACTICE_BOT_ID } from "../src/lib/fps/practice";
import { TIMING_RETRY } from "./setup/timing-retry";

/**
 * What happens to a match when its players leave (workers/fps/lifecycle.ts), in all three modes,
 * on the real Worker bundle (Miniflare/workerd). The owner's rule (2026-12-09): a match never
 * runs on for its bots; it stops when the last real player leaves, is kept 90 s for that player
 * (2 s here), then destroyed. Dead sockets (a player who stopped answering) count as gone.
 */
const secret = "isolated-room-lifecycle-test-".repeat(3);
const origin = "https://casino.test";
const ABANDON_MS = 2000;
const SILENT_MS = 1500;
let mf: Miniflare;
type Socket = NonNullable<Awaited<ReturnType<Miniflare["dispatchFetch"]>>["webSocket"]>;
const sockets: Socket[] = [];
const finished: Array<Record<string, unknown>> = [];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Frame = Record<string, unknown> & { type: string };

async function until<T>(
  get: () => T | undefined | false | Promise<T | undefined | false>,
  ms = 10_000,
) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const v = await get();
    if (v) return v;
    await pause(20);
  }
  throw Error("Timed out");
}
function ticket(aud: "fps-duel" | "fps-bomb" | "fps-br", matchId: string, sub: string) {
  return signAdmission(
    {
      v: 2,
      aud,
      matchId,
      sub,
      sessionId: sub,
      authExpiresAt: Date.now() + 3_600_000,
      role: "player",
      nonce: crypto.randomUUID(),
      exp: Date.now() + 60_000,
      name: "Tester",
    },
    secret,
  );
}
/** A player's socket. `silent`: answers nothing (a dead connection, as the room sees one). */
async function open(url: string, silent = false) {
  const r = await mf.dispatchFetch(url, { headers: { Upgrade: "websocket", Origin: origin } });
  expect(r.status).toBe(101);
  const s = r.webSocket!;
  const frames: Frame[] = [];
  const closed: { code?: number } = {};
  s.addEventListener("message", (e: { data: unknown }) => {
    const frame = JSON.parse(String(e.data)) as Frame;
    frames.push(frame);
    if (frames.length > 300) frames.splice(0, 150);
    if (!silent && frame.type === "ping" && s.readyState === 1)
      s.send(JSON.stringify({ v: 1, type: "pong", id: frame.id }));
  });
  s.addEventListener("close", (e: { code: number }) => (closed.code = e.code));
  s.accept();
  sockets.push(s);
  return { s, frames, closed };
}
/** The room closed a dead socket: nothing more reaches it (Miniflare hands the close frame itself
 * to the client only some seconds later). */
async function stopsSending(frames: Frame[]) {
  await until(() => frames.length > 0, 10_000);
  // Closed within the silence (1.5 s) plus a check (1 s) plus a margin: then nothing for 2 s.
  await pause(SILENT_MS + 2000);
  const count = frames.length;
  await pause(2000);
  expect(frames.length).toBe(count);
}
const post = (url: string, body?: unknown) =>
  mf.dispatchFetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

// ---- 1v1 practice
async function practiceMatch() {
  const id = crypto.randomUUID(),
    sub = crypto.randomUUID();
  const r = await post(`https://runtime.test/internal/matches/${id}`, {
    id,
    creator_id: sub,
    opponent_id: PRACTICE_BOT_ID,
    best_of: 13,
    stake: 0,
    private: true,
    practice: true,
    expiresAt: Date.now() + 20 * 60_000,
    map_id: "dustfront",
  });
  expect(r.status).toBe(200);
  const url = async () =>
    `https://runtime.test/matches/${id}/socket?ticket=${await ticket("fps-duel", id, sub)}`;
  return { id, sub, url };
}
type DuelSnapshot = Frame & { state: { phase: string; tick: number; winner?: string } };
const duelLatest = (frames: Frame[]) =>
  [...frames].reverse().find((f) => f.type === "snapshot") as DuelSnapshot | undefined;

// ---- 5v5
async function bombJoin(sub: string) {
  const r = await post("https://runtime.test/internal/bomb/join", { sub });
  expect(r.status).toBe(200);
  return ((await r.json()) as { matchId: string }).matchId;
}
const bombUrl = async (matchId: string, sub: string) =>
  `https://runtime.test/bomb/${matchId}/socket?ticket=${await ticket("fps-bomb", matchId, sub)}`;
const welcomeOf = (frames: Frame[]) =>
  frames.find((f) => f.type === "welcome") as
    (Frame & { slot?: number; seat?: number }) | undefined;

// ---- battle royale
async function brJoin(sub: string) {
  const r = await post("https://runtime.test/internal/br/join", { sub });
  expect(r.status).toBe(200);
  return ((await r.json()) as { matchId: string }).matchId;
}
const brUrl = async (matchId: string, sub: string) =>
  `https://runtime.test/br/${matchId}/socket?worldRevision=${WORLD_ASSETS.revision}&rulesVersion=${BR_RULESET_VERSION}&ticket=${await ticket("fps-br", matchId, sub)}`;
async function brTicks(matchId: string, n: number) {
  const r = await post(`https://runtime.test/internal/br/${matchId}/tick?n=${n}`);
  expect(r.status).toBe(200);
  return (await r.json()) as {
    phase: string | null;
    tick: number | null;
    frozen?: boolean;
    running?: boolean;
  };
}

describe("Match lifecycle when players leave (all modes)", TIMING_RETRY, () => {
  beforeAll(async () => {
    const bundled = await build({
      entryPoints: ["workers/fps/index.ts"],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "es2022",
    });
    const publicDir = path.resolve("public");
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: bundled.outputFiles[0]!.text,
        compatibilityDate: "2026-10-26",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: {
          DUELS: { className: "DuelRoom", useSQLite: true },
          BOMB_ROOMS: { className: "BombRoom", useSQLite: true },
          BOMB_LOBBY: { className: "BombLobby", useSQLite: true },
          BR_ROOMS: { className: "BrRoom", useSQLite: true },
          BR_LOBBY: { className: "BrLobby", useSQLite: true },
        },
        bindings: {
          FPS_RUNTIME_SECRET: secret,
          SUPABASE_URL: "https://db.test",
          SUPABASE_SERVICE_ROLE_KEY: "test-only",
          ALLOWED_ORIGIN: origin,
          BR_TEST_HOOKS: "1",
          FPS_TEST_HOOKS: "1",
          FPS_TEST_ABANDON_MS: String(ABANDON_MS),
          FPS_TEST_SILENT_MS: String(SILENT_MS),
        },
        outboundService: async (request) => {
          const url = new URL(request.url);
          if (url.origin === origin && url.pathname.startsWith("/fps/br/")) {
            const file = path.join(publicDir, url.pathname);
            if (!file.startsWith(publicDir)) return new Response("no", { status: 404 });
            return new Response(readFileSync(file));
          }
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          if (url.pathname.endsWith("/fps_practice_finish")) finished.push(body);
          const requested = (body["p_sessions"] ?? []) as Array<{
            session_id: string;
            user_id: string;
          }>;
          return Response.json(
            requested.length
              ? requested.map((s) => ({
                  sessionId: s.session_id,
                  userId: s.user_id,
                  active: true,
                }))
              : { ok: true },
          );
        },
      }),
    );
    await mf.ready;
  }, 60_000);
  afterAll(async () => {
    for (const s of sockets)
      try {
        s.close();
      } catch {
        /* already closed */
      }
    await mf?.dispose();
  });

  // ------------------------------------------------------------------ 1v1 practice
  it("1v1 practice: the bot stops while its player is away, and the match goes on when they are back", async () => {
    const m = await practiceMatch();
    const a = await open(await m.url());
    a.s.send(JSON.stringify({ v: 1, type: "ready", combatVersion: 2 }));
    await until(() => duelLatest(a.frames)?.state.phase === "live", 15_000);
    await pause(500);
    const before = duelLatest(a.frames)!.state.tick;
    a.s.close(1000, "Reload");
    await pause(1200);
    const b = await open(await m.url());
    const back = await until(() => duelLatest(b.frames));
    // About 1.2 s away: 36 steps if the match had run on. Only the steps before the room saw the
    // socket go (a tick or two) and since the return may show.
    expect(back.state.tick - before).toBeLessThan(12);
    expect(["live", "countdown", "round-end"]).toContain(back.state.phase);
    expect(finished.some((f) => f["p_match"] === m.id)).toBe(false);
    b.s.close();
  }, 40_000);

  it("1v1 practice: a player who does not come back loses by disconnect once the window has passed", async () => {
    const m = await practiceMatch();
    const a = await open(await m.url());
    a.s.send(JSON.stringify({ v: 1, type: "ready", combatVersion: 2 }));
    await until(() => duelLatest(a.frames)?.state.phase === "live", 15_000);
    a.s.close(1000, "Left");
    const result = await until(() => finished.find((f) => f["p_match"] === m.id), 15_000);
    expect(result).toMatchObject({ p_reason: "DISCONNECT", p_winner: PRACTICE_BOT_ID });
    // Settled once.
    await pause(1500);
    expect(finished.filter((f) => f["p_match"] === m.id)).toHaveLength(1);
  }, 40_000);

  it("1v1: a player socket that answers nothing is closed as dead", async () => {
    const m = await practiceMatch();
    const a = await open(await m.url(), true);
    await stopsSending(a.frames);
    await until(() => a.closed.code !== undefined, 40_000);
    expect(a.closed.code).toBe(4008);
  }, 60_000);

  // ------------------------------------------------------------------ 5v5
  it("5v5: the last player's match waits for them, frozen, with their own slot", async () => {
    const sub = crypto.randomUUID();
    const matchId = await bombJoin(sub);
    const a = await open(await bombUrl(matchId, sub));
    const slot = (await until(() => welcomeOf(a.frames)))!.slot;
    await until(() => a.frames.some((f) => f.type === "bomb-snapshot"));
    a.s.close(1000, "Reload");
    await pause(600);
    // The lobby sends them back to it, and they get their slot back.
    expect(await bombJoin(sub)).toBe(matchId);
    const b = await open(await bombUrl(matchId, sub));
    expect((await until(() => welcomeOf(b.frames)))!.slot).toBe(slot);
    await until(() => b.frames.some((f) => f.type === "bomb-snapshot"));
    b.s.close();
  }, 30_000);

  it("5v5: a match nobody comes back to is destroyed, and the next join starts a new one", async () => {
    const one = crypto.randomUUID(),
      two = crypto.randomUUID();
    const matchId = await bombJoin(one);
    expect(await bombJoin(two)).toBe(matchId);
    const a = await open(await bombUrl(matchId, one));
    const b = await open(await bombUrl(matchId, two));
    await until(() => a.frames.some((f) => f.type === "bomb-snapshot"));
    await until(() => b.frames.some((f) => f.type === "bomb-snapshot"));
    // Both leave at the same moment.
    a.s.close(1000, "Left");
    b.s.close(1000, "Left");
    await pause(ABANDON_MS + 1500);
    // Gone from the lobby: neither is sent back to it.
    const next = await bombJoin(one);
    expect(next).not.toBe(matchId);
    expect(await bombJoin(two)).not.toBe(matchId);
  }, 30_000);

  it("5v5: a socket that answers nothing is closed as dead", async () => {
    const sub = crypto.randomUUID();
    const matchId = await bombJoin(sub);
    const a = await open(await bombUrl(matchId, sub), true);
    await stopsSending(a.frames);
    await until(() => a.closed.code !== undefined, 40_000);
    expect(a.closed.code).toBe(4008);
  }, 60_000);

  // ------------------------------------------------------------------ battle royale
  it("battle royale: the last player's match freezes at once, goes on for them, then is destroyed", async () => {
    const sub = crypto.randomUUID();
    const matchId = await brJoin(sub);
    const a = await open(await brUrl(matchId, sub));
    const seat = (await until(() => welcomeOf(a.frames), 60_000))!.seat;
    // Into the plane (the seat is then kept for its player, not handed to a bot at once).
    let state = await brTicks(matchId, 300);
    while (state.phase !== "plane") state = await brTicks(matchId, 60);
    expect((await brTicks(matchId, 0)).running).toBe(true);
    a.s.close(1000, "Reload");
    const frozen = await until(async () => {
      const s = await brTicks(matchId, 0);
      return s.frozen && s;
    });
    expect(frozen.running).toBe(false);
    await pause(800);
    // Nothing stepped: no bots, no plane, no clock.
    expect((await brTicks(matchId, 0)).tick).toBe(frozen.tick);
    // Back within the window: the same match and seat, running again.
    expect(await brJoin(sub)).toBe(matchId);
    const b = await open(await brUrl(matchId, sub));
    expect((await until(() => welcomeOf(b.frames)))!.seat).toBe(seat);
    const again = await until(async () => {
      const s = await brTicks(matchId, 0);
      return s.running && s;
    });
    expect(again.frozen).toBe(false);
    expect(again.phase).toBe("plane");
    // Gone for good: destroyed after the window, and forgotten by the lobby.
    b.s.close(1000, "Left");
    await pause(ABANDON_MS + 1000);
    expect((await brTicks(matchId, 0)).phase).toBeNull();
    expect(await brJoin(sub)).not.toBe(matchId);
  }, 120_000);

  it("battle royale: a socket that answers nothing is closed as dead and the match freezes", async () => {
    const sub = crypto.randomUUID();
    const matchId = await brJoin(sub);
    const a = await open(await brUrl(matchId, sub), true);
    await until(() => a.closed.code !== undefined, 15_000);
    expect(a.closed.code).toBe(4008);
    const s = await until(async () => {
      const probe = await brTicks(matchId, 0);
      return (probe.frozen || probe.phase === null) && probe;
    });
    expect(s.running).toBe(false);
  }, 60_000);
});
