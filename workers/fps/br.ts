import {
  packedRows,
  restoreServerIslandSteps,
  type ServerIsland,
} from "../../src/lib/fps/br/server-island";
import { decodeServerIsland, type ServerIslandManifest } from "../../src/lib/fps/br/server-world";
import { LiveCalibration, type CalibrationRow } from "./calibration";
import { GamesPlayed } from "./games-played";
import { isolateOnce, SUPERSEDED } from "./isolate-once";
import { OCCUPIED_CLOSE, pageName, seatClaim } from "./seat-claim";
import { BR_RULESET_VERSION } from "../../src/lib/fps/br/ruleset";
import { AimWatch, logAimReport, type WatchPlayer } from "../../src/lib/fps/anticheat/aim-watch";

/** The aim analysis looks at enemies within this range (m) of a watched player. */
const AIM_WATCH_M = 150;
import { validateBrAct, type BrAct } from "../../src/lib/fps/br/actions";
import { decodeHeightfield } from "../../src/lib/fps/br/heightfield";
import { hasLoot, rollLoot, warmedLootCollision, warmLootSteps } from "../../src/lib/fps/br/loot";
import {
  DWELLINGS,
  spawnVehicles,
  stepVehicle,
  type DriveInput,
  type Vehicle,
} from "../../src/lib/fps/br/vehicles";
import { CELLS as VEGETATION_CELLS, cellTrees } from "../../src/lib/fps/br/vegetation";
import { buildIslandSteps, type Island } from "../../src/lib/fps/br/island";
import { decodeLandCover } from "../../src/lib/fps/br/landcover";
import {
  brFrameRow,
  BrSeatSync,
  BrSight,
  brResult,
  checkpointBrMatch,
  restoreBrMatch,
  type BrCheckpoint,
  brFastEvents,
  brViewFor,
  brViewFrame,
  brFootInput,
  createBrMatch,
  releaseSeat,
  seatHuman,
  stepBrMatch,
  validateBrInput,
  type BrInput,
  type BrMatchState,
  BR_RULES,
} from "../../src/lib/fps/br/match";
import type { CollisionData } from "../../src/lib/fps/br/static-world";
import { assertIslandRevision, WORLD_ASSETS, type WorldMeta } from "../../src/lib/fps/br/world";
import { ConnectionTiming } from "../../src/lib/fps/network";
import { TICK_MS } from "../../src/lib/fps/simulation";
import { stepDrop, type DropBody, type DropInput } from "../../src/lib/fps/br/drop";
import { BrInputQueue } from "./br-input";
import { botNavForget } from "../../src/lib/fps/br/bots";
import { brViewLookbackMs } from "../../src/lib/fps/br/lag";
import {
  joinCheckpoint,
  LOOT_CHUNK_IDS,
  lootChunkCount,
  lootKeys,
  splitCheckpoint,
  touchedChunks,
} from "./br-checkpoint";
import { Cadence, RoomClock, sendRate } from "./room-clock";
import { RoomTelemetry } from "./room-telemetry";
import { continentOf, LatencyTelemetry } from "./latency";
import { LOBBY_HEARTBEAT_MS, MatchLobby } from "./lobby";
import {
  RESTRICTED_CLOSE,
  SESSION_CHECK_MS,
  UUID,
  admit,
  authorized,
  json,
  pongId,
  sanitizeName,
  sweepSessions,
  withinRate,
} from "./room-kit";
import { sessionReader, type SessionIdentity } from "./session-auth";
import { abandonMs, Liveness, logLifecycle, SILENT_CLOSE, silentMs } from "./lifecycle";
import { BrCanaries } from "../../src/lib/fps/br/canary";
import { waterSurface } from "../../src/lib/fps/br/drop";
import { evidenceRow, submitEvidence, TamperCounts, type TamperReason } from "./anticheat";
import type { Env } from "./index";

/**
 * Battle royale practice on Project Island (PLAN §6, §7 Phase 2): one BrRoom Durable Object per
 * match (100 seats, bots until humans take them), one BrLobby routing joins to an open match.
 * Free practice: no money, no ledger, no database rows (the result row arrives in Phase 3).
 *
 * The room loads the island from the site's static files once per isolate (the same files the
 * clients render and predict with, so server and client geometry cannot differ), builds the
 * shared collision world, and runs the shared match at 30 Hz.
 */

/** A checkpoint nobody has written to or resumed from for this long is deleted (alarm). */
const STALE_CHECKPOINT_MS = 15 * 60_000;
/** A disconnected human keeps their seat this long (reconnect), then a bot takes it (PLAN §6.1). */
const RECONNECT_MS = 60_000;
/**
 * Snapshots a second (foundation audit 2026-11-10). Views went out on every tick (30 a
 * second): with a full lobby, building and serialising them was the room's largest cost and
 * 130–175 KB/s per player during the drop. 15 a second is one snapshot every other tick, 67 ms
 * apart; clients draw others 110 ms behind and predict themselves, so every drawn moment still
 * lies between two snapshots. BR_SNAPSHOT_HZ (10 to 30) changes it without a code deploy.
 */
const BR_SNAPSHOT_HZ = 15;
/** The checkpointed ground loot is rewritten when it changed, and at least this often. */
const LOOT_REFRESH_MS = 30_000;
/** Pending inventory/pickup actions per seat (applied up to 4 per tick). */
const MAX_ACT_BACKLOG = 8;

// ------------------------------------------------------------------------------ island
/** The longest a cold island build may hold the isolate before letting other work run. */
const BUILD_SLICE_MS = 8;
/**
 * Run a stepped job to its end, yielding to the event loop every BUILD_SLICE_MS of work (and
 * telling `beat` it is still going).
 */
async function paced<T>(steps: Generator<void, T, void>, beat: () => void = () => {}): Promise<T> {
  let since = Date.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (Date.now() - since >= BUILD_SLICE_MS) {
      beat();
      await new Promise((resolve) => setTimeout(resolve, 0));
      since = Date.now();
    }
  }
}
type Loaded = { island: Island; meta: WorldMeta; collision: CollisionData };
/**
 * Keep model coordinates packed: the loot roll's room test reads them flat (`packed`), and
 * any other reader gets temporary row arrays.
 */
export function packCollisionModels(collision: CollisionData) {
  collision.packed = {};
  for (const [name, rows] of Object.entries(collision.models)) {
    const coordinates = new Float64Array(rows.length * 6);
    for (let i = 0; i < rows.length; i++) coordinates.set(rows[i]!, i * 6);
    collision.models[name] = packedRows(coordinates);
    collision.packed[name] = coordinates;
  }
}

/**
 * The island, once per isolate (isolate-once.ts): every room in the isolate, and every retry
 * of a socket while it is being built, waits for the one build instead of starting its own.
 * (After a deploy several at once took the isolate past its memory, and it was reset again
 * and again: players stuck on "Waiting for players", 2026-11-23.)
 */
const island = isolateOnce<Loaded>();

/** The island's manifest the deployment build publishes (scripts/br/bake-server-world.mjs). */
const SERVER_ISLAND_MANIFEST = "/fps/br/server/island-v3.json";
/**
 * The same island with its collision tables in the format before 2026-12-13: what a site not yet
 * deployed with island-v3.json has (this Worker deployed first). Upgraded in the room
 * (StaticWorld.upgradeTables): it holds a few MB more than the new format, never a build.
 */
const LEGACY_ISLAND_MANIFEST = "/fps/br/server/island-v2.json";
/** How often a room asks for the bake before it builds the island itself. */
const BAKE_ATTEMPTS = 3;
/** How often one file of the bake is asked for before the attempt fails. */
const FILE_ATTEMPTS = 5;
/** A file whose answer has not fully arrived in this long is asked for again (ms). */
const FILE_STALL_MS = 30_000;
/** The bake is not there, or is another world's: asking again will not help. */
class BakeAbsent extends Error {}

/**
 * The island, loaded once per isolate from the site's static files (`BR_ASSETS_URL`).
 *
 * From the deployment's bake (server-island.ts): the room downloads the island as it will
 * hold it and computes nothing. Building it here from the world's files took ten seconds and
 * went past the isolate's 128 MB while it ran, so every cold room after a deploy was reset
 * and its players hung in "waiting for game server" (2026-11-28). The build remains only as
 * the way out when the bake cannot be read (a site deployed without it): logged loudly, since
 * it is the path that does not fit.
 */
export async function loadIsland(env: Env): Promise<Loaded> {
  if (island.value) return island.value;
  return island.get(async (beat) => {
    const started = Date.now();
    const base = (env.BR_ASSETS_URL ?? env.ALLOWED_ORIGIN).replace(/\/$/, "");
    /**
     * One file, retried on its own, beating while it arrives (owner, 2026-12-02: stuck at 99 %
     * for six minutes). The 16 MB first chunk answered 500 now and then, and a fetch gave no
     * beat until its whole body was in: after 20 s another socket's request took the build
     * over (isolate-once.ts) and started the island again from its first file, which failed
     * the same way, so the room loaded nothing until one try went through. Now a file that
     * fails or stalls is asked for again by itself, and the build beats while it waits.
     */
    const fetchFile = async (path: string) => {
      for (let attempt = 1; ; attempt++) {
        const abort = new AbortController();
        const stall = setTimeout(() => abort.abort(), FILE_STALL_MS);
        const ticking = setInterval(beatQuietly, 2_000);
        try {
          const r = await fetch(`${base}${path}`, { signal: abort.signal });
          // Not published (a site deployed without the bake) is not worth asking for again.
          if (r.status === 404) throw new BakeAbsent(`${path}: 404`);
          if (!r.ok) throw new Error(`${path}: ${r.status}`);
          const body = await r.arrayBuffer();
          return new Response(body, { status: 200, headers: r.headers });
        } catch (error) {
          if (error instanceof BakeAbsent || attempt >= FILE_ATTEMPTS) throw error;
          console.error(
            JSON.stringify({
              event: "br_island_file_retry",
              path,
              attempt,
              reason: error instanceof Error ? error.message.slice(0, 200) : "unknown",
            }),
          );
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        } finally {
          clearTimeout(stall);
          clearInterval(ticking);
        }
        beat();
      }
    };
    /** A beat from a timer: a superseded build stops at its next own beat instead. */
    let superseded = false;
    const beatQuietly = () => {
      try {
        beat();
      } catch {
        superseded = true;
      }
    };
    const get = async (path: string) => {
      const r = await fetchFile(path);
      if (superseded) throw new Error(SUPERSEDED);
      return r;
    };
    let loaded: Loaded | null = null,
      source = "baked",
      fetchedMs = 0,
      manifestPath = SERVER_ISLAND_MANIFEST;
    // A fetch that fails for a moment is tried again: the build below is the last resort.
    for (let attempt = 1; !loaded && attempt <= BAKE_ATTEMPTS; attempt++)
      try {
        const [manifest, meta] = await Promise.all([
          get(manifestPath)
            .catch((error) => {
              // A site of before 2026-12-13 publishes the older format only.
              if (!(error instanceof BakeAbsent) || manifestPath === LEGACY_ISLAND_MANIFEST)
                throw error;
              manifestPath = LEGACY_ISLAND_MANIFEST;
              source = "baked-v2";
              return get(manifestPath);
            })
            .then((r) => r.json() as Promise<ServerIslandManifest>),
          get(WORLD_ASSETS.meta).then((r) => r.json() as Promise<WorldMeta>),
        ]);
        if (manifest.revision !== WORLD_ASSETS.revision)
          throw new BakeAbsent(
            `baked for ${manifest.revision}, the room runs ${WORLD_ASSETS.revision}`,
          );
        // One chunk at a time: two bodies in flight would be held twice while they arrive.
        const chunks: ArrayBuffer[] = [];
        for (const path of manifest.chunks) {
          chunks.push(await get(path).then((r) => r.arrayBuffer()));
          beat();
        }
        fetchedMs = Date.now() - started;
        const decoded = decodeServerIsland(manifest, chunks, WORLD_ASSETS.revision);
        const restored = await paced(
          restoreServerIslandSteps(meta, decoded.tables, decoded.island as unknown as ServerIsland),
          beat,
        );
        loaded = { island: restored.island, meta, collision: restored.collision };
      } catch (error) {
        if (error instanceof Error && error.message === SUPERSEDED) throw error;
        const absent = error instanceof BakeAbsent;
        console.error(
          JSON.stringify({
            event:
              absent || attempt === BAKE_ATTEMPTS
                ? "br_island_bake_unusable"
                : "br_island_bake_retry",
            worldRevision: WORLD_ASSETS.revision,
            attempt,
            reason: error instanceof Error ? error.message.slice(0, 300) : "unknown",
          }),
        );
        if (absent) break;
        if (attempt < BAKE_ATTEMPTS)
          await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
        beat();
      }
    if (!loaded) {
      source = "built";
      loaded = await buildIslandCold(get, beat);
    }
    const built = loaded.island;
    // Rendering placements have already become collision, doors and panes. Retain only
    // placements used by per-match loot rolls and driveway vehicle spawning.
    built.layout = built.layout.filter((p) => hasLoot(p.model) || DWELLINGS.has(p.model));
    // Every cell of the island's trees may stay generated: all 1,600 are a few megabytes, and a
    // cell is costly to make. Kept to 64 cells (to save about 1 MB, 2026-11-28) the rooms made
    // the same cells over and over, and a tick took four to five times as long.
    built.vegetation.cacheCells = VEGETATION_CELLS * VEGETATION_CELLS;
    built.vegetation.cache.clear();
    // Two generations share at most 1 MiB across rooms; direct slots cannot pin old ones.
    built.solid.setCellCacheBudget(512 * 1024);
    // One line per cold start (they are rare): how the island came and how long it took.
    console.log(
      JSON.stringify({
        event: "br_island_loaded",
        source,
        worldRevision: WORLD_ASSETS.revision,
        ms: Date.now() - started,
        fetchedMs,
      }),
    );
    return loaded;
  });
}

/**
 * The island built in the room from the world's files, as every room did before the bake.
 * Only when the bake cannot be read: this is the work that does not fit a cold isolate.
 */
async function buildIslandCold(
  get: (path: string) => Promise<Response>,
  beat: () => void,
): Promise<Loaded> {
  const [hfBuf, lcBuf, meta, collision] = await Promise.all([
    get(WORLD_ASSETS.height).then((r) => r.arrayBuffer()),
    get(WORLD_ASSETS.landcover).then((r) => r.arrayBuffer()),
    get(WORLD_ASSETS.meta).then((r) => r.json() as Promise<WorldMeta>),
    get(WORLD_ASSETS.collision).then((r) => r.json() as Promise<CollisionData>),
  ]);
  beat();
  assertIslandRevision(collision);
  const [hf, cover] = await Promise.all([decodeHeightfield(hfBuf, true), decodeLandCover(lcBuf)]);
  beat();
  // Built in steps with pauses (foundation audit 2026-11-10): seconds of work that used to
  // run in one piece and stall every other room in this isolate.
  const built = await paced(buildIslandSteps(hf, cover, meta, collision), beat);
  await paced(warmLootSteps(built.layout, collision, built.solid, meta), beat);
  const lootCollision = warmedLootCollision(built.layout, collision);
  packCollisionModels(lootCollision);
  return { island: built, meta, collision: lootCollision };
}

// ------------------------------------------------------------------------------ lobby
/**
 * The battle royale lobby: the shared match lobby (lobby.ts) with a hundred seats, open only
 * while a match boards, and remembering who plays where (PLAN §11.2 reconnect: a player who
 * drops out mid-match and asks to join again goes back to their own match).
 */
export class BrLobby extends MatchLobby {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env.FPS_RUNTIME_SECRET, { capacity: 100, members: true });
  }
}

// ------------------------------------------------------------------------------ room
type Attachment = SessionIdentity & {
  worldRevision?: string;
  rulesVersion?: number;
  seat: number;
  connectionId: string;
  window: number;
  count: number;
  seq: number;
  /** The page this connection came from (seat-claim.ts). */
  page?: string | null;
};

export class BrRoom {
  private state: BrMatchState | null = null;
  private loaded: Loaded | null = null;
  private matchId = "";
  private sight = new BrSight();
  private queues = new Map<number, BrInputQueue>();
  private acts = new Map<number, BrAct[]>();
  /** Per connection: the loot and loadout it has been sent. */
  private syncs = new Map<string, BrSeatSync>();
  /** Events since the last snapshot (a snapshot can cover more than one tick). */
  private pendingCombat: BrMatchState["combat"] = [];
  private pendingEvents: BrMatchState["events"] = [];
  /** Users whose seat was released since the last report to the lobby. */
  private released: string[] = [];
  /** Rejections per user this match (suspicious-event counter). */
  private rejects = new Map<string, number>();
  private lastCheckpoint = 0;
  /** The result row has been written (once per match). */
  private recorded = false;
  private timing = new Map<string, ConnectionTiming>();
  /** Seats whose human disconnected, and when (reconnect window). */
  private away = new Map<number, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private snapshots: Cadence;
  private lastSessionCheck = 0;
  private checkingSessions = false;
  /**
   * When the last player left (lifecycle.ts): the match is frozen (no timer, no steps) and kept
   * for them until `teardown` fires. Null while the match runs.
   */
  private frozenAt: number | null = null;
  private teardown: ReturnType<typeof setTimeout> | null = null;
  /** The match being destroyed (close): a join waits for it, then starts a new match. */
  private closing: Promise<void> | null = null;
  /** Dead sockets (lifecycle.ts): when each connection last spoke and was last pinged. */
  private liveness = new Liveness();
  private livenessAt = 0;
  private readSessions: ReturnType<typeof sessionReader>;
  private busy = false;
  /** Simulation clock: advances one TICK_MS per step (deterministic, independent of timers). */
  private clock = 0;
  /** Real-time pacing of the steps (bounded catch-up), and the room's health numbers. */
  private pace = new RoomClock();
  /** The loot last written beside the checkpoint (see saveCheckpoint). */
  private savedLoot = { revision: -1, at: 0, chunks: 0 };
  /** Match clock when the stale-checkpoint alarm was last pushed forward. */
  private alarmAt = -Infinity;
  /** When a failed tick was last logged (at most one line per 10 s). */
  private errorAt = -Infinity;
  private stats = new RoomTelemetry("br");
  /** Per-continent round trips and input waits (latency.ts), logged every 30 s. */
  private latency = new LatencyTelemetry();
  private continents = new Map<number, string>();
  private latencyAt = 0;
  /** How much of pendingCombat publishFast has looked at since the last snapshot. */
  private fastFrom = 0;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.readSessions = sessionReader(env);
    this.snapshots = new Cadence(sendRate(env.BR_SNAPSHOT_HZ, BR_SNAPSHOT_HZ));
  }

  /** Seats with an open, current socket. */
  private liveSeats() {
    return new Set(this.sockets().map((s) => (s.deserializeAttachment() as Attachment).seat));
  }

  private sockets() {
    return this.ctx.getWebSockets().filter((s) => {
      if (s.readyState !== WebSocket.OPEN) return false;
      const attachment = s.deserializeAttachment() as Attachment;
      if (
        attachment.worldRevision !== WORLD_ASSETS.revision ||
        attachment.rulesVersion !== BR_RULESET_VERSION
      ) {
        s.close(4409, "Game updated; reload the page");
        return false;
      }
      return true;
    });
  }

  /** When the lobby last heard from this room (it forgets rooms silent for five minutes). */
  private lastReport = 0;
  private async report() {
    this.lastReport = Date.now();
    const humans = this.state ? this.state.seats.filter((s) => !s.bot).length : -1;
    const open =
      !!this.state && (this.state.phase === "waiting" || this.state.phase === "starting");
    await this.env.BR_LOBBY.get(this.env.BR_LOBBY.idFromName("lobby"))
      .fetch("https://lobby/report", {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.env.FPS_RUNTIME_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          matchId: this.matchId,
          humans,
          open,
          // Players who no longer hold a seat here (left while boarding, or the reconnect
          // window passed): the lobby stops sending them back to this match.
          released: this.released.splice(0, 100),
          ended: !this.state || this.state.phase === "ending" || this.state.phase === "completed",
          // While it counts down: when the plane takes off, on the wall clock (the site's
          // "takes off in 1:12"). Reported at the countdown's start and at every join.
          ...(this.state?.phase === "starting"
            ? { takeoffAt: Date.now() + Math.max(0, this.state.phaseAt - this.clock) }
            : {}),
        }),
      })
      .catch(() => {});
  }

  private async ensureMatch(matchId: string) {
    this.loaded ??= await loadIsland(this.env);
    if (!this.state) {
      // A restarted room resumes its match from the last checkpoint (≤ 5 s old).
      const saved = await this.ctx.storage.get<{
        matchId: string;
        clock: number;
        data: BrCheckpoint;
        lootChunks?: number;
      }>("br:checkpoint");
      // The ground loot is stored beside the checkpoint in chunks (see saveCheckpoint).
      if (saved?.lootChunks) {
        const keys = lootKeys(saved.lootChunks);
        saved.data = joinCheckpoint(saved.data, keys, await this.ctx.storage.get(keys));
        this.savedLoot = { revision: -1, at: 0, chunks: saved.lootChunks };
      }
      if (saved && saved.matchId === matchId && saved.data.phase !== "completed") {
        const hf = this.loaded.island.solid.hf;
        const scale = this.env.BR_TEST_HOOKS === "1" ? Number(this.env.BR_TEST_ZONE_SCALE ?? 1) : 1;
        this.matchId = matchId;
        const solid = this.loaded.island.solid;
        this.state = restoreBrMatch(this.loaded.meta, (x, z) => hf.heightAt(x, z), saved.data, {
          zoneTimeScale: scale > 0 && scale <= 1 ? scale : 1,
          open: (x, z) => !solid.blocked(x, hf.heightAt(x, z) + 0.1, z, 1.8, 0.6),
        });
        this.clock = saved.clock;
        this.sight = new BrSight();
        this.canaries.forget();
        this.tamper.clear();
        this.syncs.clear();
        // Humans are back to their seats when they reconnect; until then their bodies idle. A
        // player whose socket outlived the restart (a hibernated connection) is not away: they
        // were released to a bot 60 s later while still playing, and their next join put them
        // in a new match's countdown (owner, 2026-11-13: "landed, then the game reset to the
        // lobby with the countdown").
        const live = this.liveSeats();
        for (const s of this.state.seats)
          if (!s.bot && !live.has(s.seat)) this.away.set(s.seat, Date.now());
        if (["plane", "active", "ending"].includes(this.state.phase)) this.logGame(this.state);
        return this.state;
      }
    }
    if (!this.state) {
      this.matchId = matchId;
      // Seed from the match id: the route and bot plans are reproducible for a given match.
      const seed = parseInt(matchId.replace(/-/g, "").slice(0, 8), 16) | 0;
      const hf = this.loaded.island.solid.hf;
      const { island, collision, meta } = this.loaded;
      const loot = rollLoot(seed, island.layout, collision, island.solid, meta);
      // Tests may run the zone faster (never in production: the hooks flag is unset there).
      const scale = this.env.BR_TEST_HOOKS === "1" ? Number(this.env.BR_TEST_ZONE_SCALE ?? 1) : 1;
      this.state = createBrMatch(meta, seed, (x, z) => hf.heightAt(x, z), loot, {
        zoneTimeScale: scale > 0 && scale <= 1 ? scale : 1,
        vehicles: spawnVehicles(meta, island.solid, seed, island.layout),
        // The last circles close on open ground, never inside a building (zone.ts).
        open: (x, z) => !island.solid.blocked(x, hf.heightAt(x, z) + 0.1, z, 1.8, 0.6),
      });
      this.recorded = false;
      this.syncs.clear();
      this.clock = 0;
      this.sight = new BrSight();
      this.canaries.forget();
      this.tamper.clear();
    }
    return this.state;
  }

  /**
   * The stale-checkpoint alarm: fires STALE_CHECKPOINT_MS after the last checkpoint was
   * written. A match still running here has pushed it forward since; one that fires found a
   * room that stopped (finished, abandoned, or evicted and never rejoined).
   */
  async alarm() {
    // A running match here, or players still connected to a room that was restarted under
    // them (their sockets outlive it): the checkpoint is how that match resumes, never stale.
    if (
      (this.timer && this.state) ||
      this.frozenAt !== null ||
      this.closing ||
      this.ctx.getWebSockets().length
    ) {
      await this.ctx.storage.setAlarm(Date.now() + STALE_CHECKPOINT_MS);
      return;
    }
    // Only a checkpoint nobody has written for STALE_CHECKPOINT_MS goes.
    const saved = await this.ctx.storage.get<{ savedAt?: number }>("br:checkpoint");
    if (saved?.savedAt && Date.now() - saved.savedAt < STALE_CHECKPOINT_MS) {
      await this.ctx.storage.setAlarm(saved.savedAt + STALE_CHECKPOINT_MS);
      return;
    }
    await this.ctx.storage.deleteAll();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // Test-only hook (never set in production): run N ticks synchronously for the runtime test.
    const hook = /^\/internal\/br\/([0-9a-f-]{36})\/tick$/.exec(url.pathname);
    if (hook) {
      if (
        this.env.BR_TEST_HOOKS !== "1" ||
        !(await authorized(request, this.env.FPS_RUNTIME_SECRET))
      )
        return json({ error: "FORBIDDEN" }, 403);
      // n=0: only what the room holds now, without a step and without making a match.
      if (url.searchParams.get("n") === "0")
        return json({
          phase: this.state?.phase ?? null,
          tick: this.state?.tick ?? null,
          frozen: this.frozenAt !== null,
          running: this.timer !== null,
        });
      const state = await this.ensureMatch(hook[1]!);
      // trees=all: every cell of the island's trees generated, as in an isolate that has run
      // matches all over the island (the cache is the isolate's, shared by its rooms).
      if (url.searchParams.get("trees") === "all") {
        const vegetation = this.loaded!.island.vegetation;
        for (let j = 0; j < VEGETATION_CELLS; j++)
          for (let i = 0; i < VEGETATION_CELLS; i++) cellTrees(vegetation, i, j);
      }
      const n = Math.min(300, Math.max(1, Number(url.searchParams.get("n") ?? 1) | 0));
      for (let i = 0; i < n; i++) this.step();
      if (url.searchParams.get("snapshot") === "1") this.publishSnapshot(Date.now());
      // With activity=1, what the match has seen happen so far, all from its state (the room's
      // own timer steps it too): the memory test checks the bots landed, looted, opened doors,
      // broke glass and fought before it trusts its numbers. (Asked for only: counting the
      // loot is no cost a tick's timing should carry.)
      let activity = {};
      if (url.searchParams.get("activity") === "1") {
        let damage = 0,
          kills = 0;
        for (const s of state.seats) {
          damage += s.damage;
          kills += s.kills;
        }
        const lootLeft = state.loot.count((item) => !item.dropped);
        activity = {
          lootLeft,
          doorsOpened: state.doorLog.filter((d) => d % 2 === 1).length,
          panesBroken: state.paneLog.length,
          fencesBroken: state.fenceLog?.length ?? 0,
          damage,
          kills,
        };
      }
      return json({
        phase: state.phase,
        tick: state.tick,
        alive: state.seats.filter((s) => !s.dead).length,
        winner: state.winner,
        recorded: this.recorded,
        aboard: state.seats.filter((s) => s.body.phase === "plane").length,
        landed: state.seats.filter((s) => s.body.phase === "ground" || s.body.phase === "swim")
          .length,
        airborne: state.seats.filter(
          (s) => !s.dead && s.body.phase !== "ground" && s.body.phase !== "swim",
        ).length,
        ...activity,
      });
    }
    const m = /^\/br\/([0-9a-f-]{36})\/socket$/.exec(url.pathname);
    if (!m || !UUID.test(m[1]!)) return json({ error: "NOT_FOUND" }, 404);
    const claims = await admit(
      url,
      m[1]!,
      "fps-br",
      this.env.FPS_RUNTIME_SECRET,
      this.readSessions,
      this.ctx.storage,
      // A client built for another world or ruleset is told to reload (a socket closed 4409).
      () => {
        if (
          url.searchParams.get("worldRevision") === WORLD_ASSETS.revision &&
          url.searchParams.get("rulesVersion") === String(BR_RULESET_VERSION)
        )
          return null;
        const pair = new WebSocketPair();
        pair[1].accept();
        pair[1].close(4409, "Game updated; reload the page");
        return new Response(null, { status: 101, webSocket: pair[0] });
      },
    );
    if (claims instanceof Response) {
      if (claims.status === 503)
        console.error(
          JSON.stringify({
            event: "br_admission_unavailable",
            reason: ((await claims.clone().json()) as { error?: string }).error,
          }),
        );
      return claims;
    }
    // A match being destroyed (lifecycle.ts) is gone first: this join then starts a new one.
    if (this.closing) await this.closing;
    // A frozen match's teardown waits while someone joins it; it is armed again (same deadline)
    // when the join ends without a socket.
    if (this.teardown) {
      clearTimeout(this.teardown);
      this.teardown = null;
    }
    let state: BrMatchState;
    try {
      state = await this.ensureMatch(m[1]!);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "br_world_unavailable",
          reason: error instanceof Error ? error.message.slice(0, 200) : "Unknown startup failure",
        }),
      );
      this.armTeardown();
      return json({ error: "WORLD_UNAVAILABLE" }, 503);
    }
    // A newcomer during the countdown holds the plane for a warm-up (BR_RULES.lateJoinMs).
    const seat = seatHuman(state, claims.sub, sanitizeName(claims.name), this.clock);
    if (seat < 0) {
      // Refused (the match took off, or every seat is taken). The lobby had sent this player
      // here and remembers it as their match, so every retry came straight back to the same
      // refusal until the client gave up: "The Battle Royale server is temporarily unavailable"
      // (owner, 2026-11-18: "sometimes … stuck in loading screen"). Released before answering,
      // so the next join finds an open match.
      this.released.push(claims.sub);
      this.armTeardown();
      await this.report();
      return json({ error: "MATCH_IN_PROGRESS" }, 409);
    }
    if (typeof claims.avatar === "string" && claims.avatar.length <= 2048)
      state.seats[seat]!.avatar = claims.avatar;
    else delete state.seats[seat]!.avatar;
    // The character skin from the signed ticket (verifyAdmission keeps only known ids), taken
    // until take-off (warm-up included). In flight and on the ground a reconnect keeps it: a
    // Locker change made during the match waits for the next one.
    if (state.phase === "waiting" || state.phase === "starting") {
      if (claims.skin) state.seats[seat]!.skin = claims.skin;
      else delete state.seats[seat]!.skin;
      // The parachute skin likewise (parachute-skins.ts; cosmetic, drawn by each client).
      if (claims.chute) state.seats[seat]!.chute = claims.chute;
      else delete state.seats[seat]!.chute;
      // The backpack skin likewise (backpack-skins.ts; cosmetic, drawn by each client on
      // whichever level of pack the player wears).
      if (claims.pack) state.seats[seat]!.pack = claims.pack;
      else delete state.seats[seat]!.pack;
    }
    // Weapon skins (weapon-skins.ts), put on the guns they pick up without one: the Locker as it
    // is now, on every connect (owner, 2026-12-02). A gun already carried keeps its own skin.
    if (claims.wskins) state.seats[seat]!.wskins = claims.wskins;
    else delete state.seats[seat]!.wskins;
    // The same user's older socket: replaced when it is this page's (a reconnect) or the
    // player asked to play here; another page that plays the seat keeps it (seat-claim.ts).
    const page = pageName(url.searchParams.get("page"));
    const mine = this.ctx
      .getWebSockets()
      .filter((old) => (old.deserializeAttachment() as Attachment).sub === claims.sub);
    const claim = seatClaim(
      mine.map((old) => ({
        page: (old.deserializeAttachment() as Attachment).page,
        open: old.readyState === WebSocket.OPEN,
      })),
      page,
      url.searchParams.get("takeover") === "1",
    );
    if (claim === "refuse") {
      this.armTeardown();
      const pair = new WebSocketPair();
      pair[1].accept();
      pair[1].close(OCCUPIED_CLOSE, "Open on this account elsewhere");
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    for (const old of mine) old.close(4001, "Replaced by a new connection");
    this.away.delete(seat);
    const now = Date.now();
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      worldRevision: WORLD_ASSETS.revision,
      rulesVersion: BR_RULESET_VERSION,
      sub: claims.sub,
      sessionId: claims.sessionId,
      authExpiresAt: claims.authExpiresAt,
      seat,
      connectionId: claims.nonce,
      window: now,
      count: 0,
      seq: -1,
      page,
    } satisfies Attachment);
    this.queues.delete(seat);
    if (this.state?.seats[seat]) delete this.state.seats[seat].ownBody;
    this.acts.delete(seat);
    this.continents.set(seat, continentOf(request));
    this.timing.set(claims.nonce, new ConnectionTiming());
    const sync = new BrSeatSync();
    sync.farHalf = this.env.BR_FAR_HALF_RATE === "1";
    this.syncs.set(claims.nonce, sync);
    this.liveness.heard(claims.nonce, now);
    // Back within the window: the frozen match goes on from where it stopped (its clock did not
    // move; the timer below starts it again).
    if (this.frozenAt !== null) {
      logLifecycle("fps_match_resumed", {
        mode: "br",
        matchId: this.matchId,
        idleMs: now - this.frozenAt,
      });
      this.frozenAt = null;
    }
    this.send(server, {
      v: 1,
      type: "welcome",
      worldRevision: WORLD_ASSETS.revision,
      rulesVersion: BR_RULESET_VERSION,
      mode: "br",
      matchId: this.matchId,
      seat,
      seed: state.seed,
      route: state.route,
    });
    this.send(server, {
      ...brViewFor(
        state,
        this.loaded!.island.solid,
        this.sight,
        seat,
        this.clock,
        sync,
        undefined,
        this.env.FPS_AC_CANARY === "1" && !!this.canaries.trialOf(seat),
      ),
      events: [],
      combat: [],
    });
    void this.report();
    if (!this.timer) {
      this.pace.reset();
      // A little faster than the tick: the clock (room-clock.ts) decides when a step is due.
      this.timer = setInterval(() => void this.tick(), Math.floor(TICK_MS));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (!this.state || typeof message !== "string" || message.length > 512) {
      this.reject(socket, 1009, "Invalid message");
      return;
    }
    const a = socket.deserializeAttachment() as Attachment;
    if (a.worldRevision !== WORLD_ASSETS.revision || a.rulesVersion !== BR_RULESET_VERSION) {
      this.reject(socket, 4409, "Game updated; reload the page");
      return;
    }
    const now = Date.now();
    if (a.authExpiresAt <= now) {
      this.reject(socket, 1008, "Session expired");
      return;
    }
    if (!withinRate(a, now)) {
      this.reject(socket, 1008, "Input rate exceeded");
      return;
    }
    this.liveness.heard(a.connectionId, now);
    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      this.reject(socket, 1008, "Invalid JSON");
      return;
    }
    const data = raw as { type?: unknown };
    const pong = pongId(raw);
    if (pong !== null) {
      const timing = this.timing.get(a.connectionId);
      if (timing?.pong(pong, now))
        this.latency.rtt(this.continents.get(a.seat), timing.latestRttMs);
      return;
    }
    if (data?.type === "br-act") {
      const act = validateBrAct(raw);
      if (!act) {
        this.reject(socket, 1008, "Invalid action");
        return;
      }
      const list = this.acts.get(a.seat) ?? [];
      if (list.length < MAX_ACT_BACKLOG) list.push(act);
      this.acts.set(a.seat, list);
      return;
    }
    const input = validateBrInput(raw);
    if (!input) {
      this.reject(socket, 1008, "Invalid input");
      return;
    }
    if (input.seq <= a.seq) return;
    a.seq = input.seq;
    socket.serializeAttachment(a);
    const queue = this.queues.get(a.seat) ?? new BrInputQueue();
    // The sender's view of the others is one measured round trip plus their playback delay
    // old (lag.ts). The round trip is the room's own measurement, never the client's claim.
    queue.push(
      input,
      now,
      brViewLookbackMs(this.timing.get(a.connectionId)?.minRttMs ?? NaN, input.playbackMs),
    );
    this.queues.set(a.seat, queue);
  }

  /**
   * Close a socket for a broken rule, with a structured log line (PLAN §11.2 anti-cheat:
   * suspicious-event counters per player). Nothing private is logged: the user id and reason.
   */
  private reject(socket: WebSocket, code: number, reason: string) {
    let sub = "?";
    try {
      sub = (socket.deserializeAttachment() as Attachment).sub;
    } catch {
      // A socket without an attachment.
    }
    const n = (this.rejects.get(sub) ?? 0) + 1;
    this.rejects.set(sub, n);
    const tamper: TamperReason | null =
      reason === "Invalid JSON"
        ? "json"
        : reason === "Invalid input"
          ? "input"
          : reason === "Invalid action"
            ? "action"
            : reason === "Invalid message" && this.state
              ? "oversize"
              : null;
    if (tamper) this.tamper.note(sub, tamper);
    console.log(JSON.stringify({ event: "br_reject", match: this.matchId, sub, reason, count: n }));
    socket.close(code, reason);
  }

  webSocketClose(socket: WebSocket, code?: number) {
    if (code !== undefined && socket.readyState !== WebSocket.CLOSED)
      socket.close(1000, "Connection closed");
    const a = socket.deserializeAttachment() as Attachment;
    this.timing.delete(a.connectionId);
    this.syncs.delete(a.connectionId);
    this.liveness.forget(a.connectionId);
    if (!this.state) return;
    const still = this.sockets().some(
      (s) => s !== socket && (s.deserializeAttachment() as Attachment).sub === a.sub,
    );
    if (still) return;
    if (this.frozenAt !== null || this.closing) return;
    this.checkpointAim("leave");
    this.queues.delete(a.seat);
    if (this.state?.seats[a.seat]) delete this.state.seats[a.seat].ownBody;
    // Boarding: the seat goes straight back to a bot. In the air or on the ground: kept for the
    // reconnect window (the body idles), then handed to a bot.
    if (this.state.phase === "waiting" || this.state.phase === "starting") {
      this.aim.forget(a.sub);
      this.canaries.forgetPlayer(a.sub, a.seat);
      this.tamper.forget(a.sub);
      this.calibration.forget(a.sub);
      releaseSeat(this.state, a.seat);
      this.released.push(a.sub);
    } else this.away.set(a.seat, Date.now());
    // The last player gone: the match stops now (lifecycle.ts), not after minutes of bots.
    if (!this.sockets().some((s) => s !== socket)) this.abandon(Date.now());
    else void this.report();
  }

  /**
   * The last player left (lifecycle.ts). A match they can come back to is frozen: the timer is
   * cleared, so nothing steps (no bots, no physics, no snapshots, no checkpoints) and the match
   * clock stands still, and it is kept ABANDON_MS for them. One nobody can come back to (over, or
   * every human seat dead or handed to a bot after take-off) is destroyed at once.
   */
  private abandon(now: number) {
    const state = this.state;
    if (!state || this.closing || this.frozenAt !== null) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const boarding = state.phase === "waiting" || state.phase === "starting";
    const playable =
      state.phase !== "completed" && (boarding || state.seats.some((s) => !s.bot && !s.dead));
    if (!playable) {
      void this.close(state.phase === "completed" ? "completed" : "no living player");
      return;
    }
    this.frozenAt = now;
    this.armTeardown(now);
    void this.report();
  }

  /** The frozen match's teardown, at its deadline (ABANDON_MS after the last player left). */
  private armTeardown(now = Date.now()) {
    if (this.frozenAt === null || this.closing) return;
    if (this.teardown) clearTimeout(this.teardown);
    this.teardown = setTimeout(
      () => {
        this.teardown = null;
        // Nobody came back (a join in progress holds the teardown: see fetch).
        if (this.frozenAt !== null && !this.sockets().length) void this.close("abandoned");
      },
      Math.max(0, this.frozenAt + abandonMs(this.env) - now),
    );
  }

  /**
   * Destroy the match and everything the room holds for it: timers, state, the per-player maps,
   * the stored checkpoint and replay guards, and its place in the lobby (reported gone). Safe to
   * call more than once: a second call returns the first one's promise.
   */
  private close(reason: string): Promise<void> {
    if (this.closing) return this.closing;
    const matchId = this.matchId;
    const idleMs = this.frozenAt === null ? undefined : Date.now() - this.frozenAt;
    const had = this.state !== null;
    // A match still being played when its room closes was left (finished ones ended above).
    this.endGame(this.state?.phase === "completed" ? "completed" : "abandoned", reason);
    this.closing = (async () => {
      if (this.timer) clearInterval(this.timer);
      if (this.teardown) clearTimeout(this.teardown);
      this.timer = this.teardown = null;
      this.frozenAt = null;
      // Its bots' searches go with it (they hold the match: bots.ts botNavForget).
      if (this.state) botNavForget(this.state);
      this.state = null;
      this.queues.clear();
      this.acts.clear();
      this.syncs.clear();
      this.away.clear();
      this.timing.clear();
      this.continents.clear();
      this.pendingCombat = [];
      this.pendingEvents = [];
      this.fastFrom = 0;
      this.aim.forget();
      this.canaries.forget();
      this.tamper.clear();
      // The checkpoint (about 1 MB with its loot) and the replay guards go with the match.
      await this.ctx.storage.deleteAll();
      this.savedLoot = { revision: -1, at: 0, chunks: 0 };
      if (had) logLifecycle("fps_match_closed", { mode: "br", matchId, reason, idleMs });
      await this.report();
    })().finally(() => {
      this.closing = null;
    });
    return this.closing;
  }

  webSocketError(socket: WebSocket) {
    socket.close(1011, "Connection failed");
    this.webSocketClose(socket);
  }

  private send(socket: WebSocket, value: unknown) {
    try {
      if (socket.readyState === WebSocket.OPEN) {
        const text = typeof value === "string" ? value : JSON.stringify(value);
        socket.send(text);
        this.stats.sent(text.length);
      }
    } catch {
      socket.close(1011, "Connection lost");
    }
  }

  /**
   * The result rows, once per match (PLAN §11.2): idempotent by match id in the database
   * (supabase/migrations/…_br_match_results.sql), so a retry after a restart is harmless.
   */
  private async record() {
    if (!this.state || !this.env.SUPABASE_URL || !this.env.SUPABASE_SERVICE_ROLE_KEY) return;
    const r = brResult(this.state);
    const winner = r.winner >= 0 ? r.players[r.winner] : undefined;
    try {
      const response = await fetch(`${this.env.SUPABASE_URL}/rest/v1/rpc/br_record_result`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: this.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${this.env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          p_match: this.matchId,
          p_result: {
            winnerUser: winner && !winner.bot ? winner.id : null,
            winnerName: winner?.name ?? null,
            players: r.players.map((p) => ({
              seat: p.seat,
              id: p.bot ? null : p.id,
              name: p.name,
              bot: p.bot,
              place: p.place,
              kills: p.kills,
              damage: p.damage,
              survived_ms: p.survivedMs,
            })),
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      // Best effort, but not silent: without the br_match_results migration the function does
      // not exist and every match's result was dropped unseen.
      if (!response.ok)
        console.warn(
          JSON.stringify({
            event: "br_result_not_recorded",
            match: this.matchId,
            status: response.status,
          }),
        );
    } catch (error) {
      // The match itself is unaffected.
      console.warn(
        JSON.stringify({
          event: "br_result_not_recorded",
          match: this.matchId,
          reason: error instanceof Error ? error.message.slice(0, 120) : "unknown",
        }),
      );
    }
  }

  /**
   * Anti-cheat aim analysis (anticheat/aim-watch.ts): the humans on foot against everyone
   * within AIM_WATCH_M, with the room's own fog-of-war answer for who is in whose view.
   */
  private aim = new AimWatch();
  private calibration = new LiveCalibration();
  /**
   * Games played for the admin panel (games-played.ts): a battle royale is a game from take-off
   * (players who left while boarding don't count), with every human seated then; it ends
   * completed, or abandoned when the room closes first. A room restarted mid-match resumes the
   * same game (its id is the match's).
   */
  private games = new GamesPlayed("br");
  private logGame(state: BrMatchState) {
    this.games.begin(
      this.matchId,
      this.matchId,
      true,
      state.seats.filter((s) => s && !s.bot).map((s) => s.id),
    );
    this.ctx.waitUntil(this.games.flush(this.env));
  }
  private endGame(outcome: "completed" | "abandoned", reason: string) {
    if (!this.games.game) return;
    this.games.end(outcome, reason);
    this.ctx.waitUntil(this.games.flush(this.env));
  }
  private checkpointAim(reason: CalibrationRow["reason"] = "periodic") {
    const state = this.state;
    if (!state || this.env.FPS_AC_EVIDENCE !== "1") return;
    const rows = [];
    for (const p of state.seats) {
      if (!p || p.bot) continue;
      const row = evidenceRow(
        "br",
        this.matchId,
        p.id,
        this.aim.report(p.id, false),
        this.tamper.of(p.id),
        this.canaries.tally(p.id),
      );
      if (row) rows.push(row);
    }
    this.calibration.capture(rows, reason, Date.now());
    this.ctx.waitUntil(this.calibration.flush(this.env));
  }
  /** Messages only a modified client sends, per user this match (anticheat.ts). */
  private tamper = new TamperCounts();
  /**
   * Wallhack canaries (br/canary.ts): on with FPS_AC_CANARY=1. Their coin flips are the room's
   * secret, so they come from crypto, never from the match seed.
   */
  private canaries = new BrCanaries(
    () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32,
    (x, z, ground) => !!this.loaded && waterSurface(this.loaded.meta, ground, x, z) !== null,
  );
  private aimWatched: WatchPlayer[] = [];
  private aimOthers: WatchPlayer[] = [];
  private watchAim(state: BrMatchState) {
    if (!["active", "ending", "completed"].includes(state.phase)) return;
    const world = this.loaded!.island.solid;
    const row = (s: BrMatchState["seats"][number]): WatchPlayer => ({
      id: s.id,
      yaw: s.yaw,
      pitch: s.pitch,
      x: s.body.x,
      y: s.body.y,
      z: s.body.z,
      alive: !s.dead && s.body.phase === "ground" && s.vehicle === undefined,
      recoilPitch: s.hands.recoilPitch,
    });
    const watched = this.aimWatched,
      others = this.aimOthers;
    watched.length = others.length = 0;
    const seats = new Map<string, BrMatchState["seats"][number]>();
    for (const s of state.seats) {
      if (!s.bot && !s.dead) watched.push(row(s));
      seats.set(s.id, s);
    }
    for (const s of state.seats) if (!s.dead) others.push(row(s));
    const near2 = AIM_WATCH_M * AIM_WATCH_M;
    const far = (a: WatchPlayer, b: WatchPlayer) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 > near2;
    if (watched.length)
      this.aim.observe(
        this.clock,
        watched,
        others,
        (a, b) =>
          !far(a, b) &&
          this.sight.near(
            world,
            seats.get(a.id)!.body,
            seats.get(b.id)!.body,
            seats.get(a.id)!.seat,
            seats.get(b.id)!.seat,
            this.clock,
          ),
        // Out of reach of the watch, or within earshot of footsteps: never "tracked blind".
        (a, b) => far(a, b) || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < BR_RULES.fogAlwaysM ** 2,
      );
    for (const e of state.combat) {
      if (e.type === "shot") this.aim.shot(state.seats[e.seat]!.id, this.clock);
      else if (e.type === "hit")
        this.aim.hit(
          state.seats[e.seat]!.id,
          state.seats[e.victim]!.id,
          e.zone === "head",
          this.clock,
        );
      if (e.type === "elim" && e.by !== e.seat) {
        const killer = state.seats[e.by];
        if (killer && !killer.bot) this.calibration.kill(killer.id);
      }
    }
    if (this.calibration.due(Date.now())) this.checkpointAim(this.calibration.reason);
  }

  /** One simulation step: one queued input per human seat (bursts add no movement time). */
  private step(catchUp = 0) {
    const state = this.state!;
    const inputs = new Map<number, BrInput>();
    // A late input stepped in place of the room's guess at it (br-guessed-steps.ts): on the world
    // the match steps everyone on, as a step on foot (never the plane's, so no plane clock).
    // (The match's world, the countdown's warm-up included: match.ts matchWorld.)
    const world = state.solid;
    const foot = (body: DropBody, input: DropInput) =>
      stepDrop(world!, this.loaded!.meta, state.route, body, input, 0, TICK_MS);
    // The same for a driver's vehicle (br-guessed-drive.ts): on the island the match drives
    // vehicles on (match.ts stepVehicles), among the others.
    const drive = (v: Vehicle, input: DriveInput) =>
      stepVehicle(this.loaded!.island.solid, this.loaded!.meta, v, input, TICK_MS, state.vehicles);
    const driven = (s: { vehicle?: number }) =>
      s.vehicle === undefined ? undefined : state.vehicles.find((v) => v.id === s.vehicle);
    for (const [seat, queue] of this.queues) {
      const input = queue.take(this.clock, Date.now(), catchUp);
      const s = state.seats[seat];
      if (input && s && !s.bot) {
        inputs.set(seat, input);
        if (world)
          queue.guessed.before(
            s.body,
            queue.bridged,
            queue.paid.map((p) => brFootInput(s, p, false)),
            foot,
          );
        queue.drive.before(driven(s), queue.bridged, queue.paid, drive);
      }
      if (Number.isFinite(queue.lastWaitMs))
        this.latency.command(this.continents.get(seat), queue.lastWaitMs);
    }
    const acts = new Map<number, BrAct[]>();
    for (const [seat, list] of this.acts) {
      if (state.seats[seat]!.bot || !list.length) continue;
      acts.set(seat, list.splice(0, 4));
    }
    this.clock += TICK_MS;
    const before = state.phase;
    stepBrMatch(
      state,
      this.loaded!.island.solid,
      this.loaded!.meta,
      inputs,
      this.clock,
      TICK_MS,
      acts,
    );
    for (const [seat, queue] of this.queues) {
      const s = state.seats[seat];
      if (!s || s.bot) continue;
      const moved = s.moved;
      delete s.moved;
      // (Not on the tick the world is made: the step before it was on none.)
      if (world && world === state.solid && !s.dead)
        queue.guessed.after(s.body, inputs.has(seat) && queue.bridged, moved, queue.lead, foot);
      else queue.guessed.after(s.body, false, undefined, 0, foot);
      // While guesses are owed: the body the player's own inputs left them, and nothing to skip.
      // Otherwise the bridged steps not yet paid back: the client replays after them (br-input.ts).
      const own = queue.guessed.view;
      if (own) s.ownBody = own;
      else delete s.ownBody;
      const drove = s.drove;
      delete s.drove;
      const v = s.dead ? undefined : driven(s);
      queue.drive.after(v, inputs.has(seat) && queue.bridged, drove, queue.lead, drive);
      const ownVehicle = queue.drive.view;
      if (ownVehicle) s.ownVehicle = ownVehicle;
      else delete s.ownVehicle;
      s.lead = queue.lead || undefined;
    }
    this.watchAim(state);
    if (this.env.FPS_AC_CANARY === "1")
      this.canaries.step(
        state,
        this.loaded!.island.solid,
        this.clock,
        (seat) => !state.seats[seat]!.bot,
      );
    this.pendingCombat.push(...state.combat);
    this.pendingEvents.push(...state.events);
    // Ticks run without a snapshot only in the test hook: keep the buffers bounded.
    if (this.pendingCombat.length > 2000) this.pendingCombat.splice(0, 1000);
    if (this.pendingEvents.length > 2000) this.pendingEvents.splice(0, 1000);
    if (before !== state.phase && (before === "starting" || state.phase === "starting"))
      void this.report();
    if ((before === "waiting" || before === "starting") && state.phase === "plane")
      this.logGame(state);
    if (state.phase === "completed" && !this.recorded) {
      this.recorded = true;
      this.endGame("completed", "completed");
      // Anti-cheat: each human's evidence for the match, submitted once (anticheat.ts).
      const rows = [];
      for (const seat of state.seats)
        if (!seat.bot) {
          const r = this.aim.report(seat.id);
          if (r) logAimReport("br", this.matchId, seat.id, r);
          const row = evidenceRow(
            "br",
            this.matchId,
            seat.id,
            r,
            this.tamper.of(seat.id),
            this.canaries.tally(seat.id),
          );
          if (row) rows.push(row);
        }
      this.checkpointAim("completed");
      this.calibration.finish();
      this.aim.forget();
      this.canaries.forget();
      this.tamper.clear();
      this.ctx.waitUntil(submitEvidence(this.env, rows));
      this.ctx.waitUntil(this.record());
      this.ctx.waitUntil(
        this.ctx.storage.delete(["br:checkpoint", ...lootKeys(this.savedLoot.chunks)]),
      );
    }
    // Checkpoint every 5 s of match time while the match runs (restart recovery).
    if (
      (state.phase === "plane" || state.phase === "active" || state.phase === "ending") &&
      this.clock - this.lastCheckpoint >= 5000
    ) {
      this.lastCheckpoint = this.clock;
      this.ctx.waitUntil(this.saveCheckpoint(state));
    }
  }

  /**
   * The checkpoint (foundation audit 2026-11-10: one value of about 1 MB, nine tenths of it the
   * ground loot, against a 2 MB limit per stored value). The loot is stored in its own chunks,
   * one per id range (br-checkpoint.ts LOOT_CHUNK_IDS), and a checkpoint rewrites only the
   * chunks whose items changed since the last one (all of them every LOOT_REFRESH_MS, in case
   * an item was altered in place); the rest of the match is about 150 KB every 5 s. One `put`
   * of several keys is atomic, so the chunks and the checkpoint that counts them agree. A failed
   * write is logged, and the next checkpoint rewrites every chunk: without a checkpoint a
   * restarted room cannot resume the match.
   */
  private async saveCheckpoint(state: BrMatchState) {
    // (Taken now: the match steps on while the write is awaited.)
    const revision = state.loot.revision;
    const touched = state.loot.takeTouched();
    try {
      const count = lootChunkCount(state.loot.idEnd);
      const full = this.savedLoot.revision < 0 || this.clock - this.savedLoot.at >= LOOT_REFRESH_MS;
      const write = full
        ? Array.from({ length: count }, (_, k) => k)
        : touchedChunks(touched).filter((k) => k < count);
      const { data } = splitCheckpoint(checkpointBrMatch(state, false));
      const entries: Record<string, unknown> = {};
      const keys = lootKeys(count);
      for (const k of write)
        entries[keys[k]!] = state.loot.checkpointRows(k * LOOT_CHUNK_IDS, (k + 1) * LOOT_CHUNK_IDS);
      entries["br:checkpoint"] = {
        matchId: this.matchId,
        clock: this.clock,
        savedAt: Date.now(),
        data,
        lootChunks: count,
      };
      await this.ctx.storage.put(entries);
      // A room that is evicted or restarted and never rejoined runs no code to clean up after
      // itself: an alarm, pushed forward once a minute while checkpoints are written, does.
      if (this.clock - this.alarmAt >= 60_000 || this.alarmAt > this.clock) {
        this.alarmAt = this.clock;
        await this.ctx.storage.setAlarm(Date.now() + STALE_CHECKPOINT_MS);
      }
      // Chunks past the ones the loot now needs (a checkpoint stored before the id ranges).
      const stale = lootKeys(this.savedLoot.chunks).slice(count);
      if (stale.length) await this.ctx.storage.delete(stale);
      this.savedLoot = { revision, at: full ? this.clock : this.savedLoot.at, chunks: count };
    } catch (error) {
      // (The changes taken for this write are not stored: the next checkpoint writes them all.)
      this.savedLoot = { ...this.savedLoot, revision: -1 };
      console.error(
        JSON.stringify({
          event: "br_checkpoint_failed",
          match: this.matchId,
          reason: error instanceof Error ? error.message.slice(0, 200) : "unknown",
        }),
      );
    }
  }

  /**
   * Between snapshots: a player's own hits, the hits on them and their eliminations go out at
   * once (brFastEvents) instead of waiting up to 67 ms for the next view, which then leaves
   * them out for that connection. A few hundred bytes to the two players involved.
   */
  private publishFast() {
    if (this.fastFrom >= this.pendingCombat.length) return;
    const fresh = this.pendingCombat.slice(this.fastFrom);
    this.fastFrom = this.pendingCombat.length;
    const bySeat = brFastEvents(fresh);
    if (!bySeat.size) return;
    for (const s of this.sockets()) {
      const a = s.deserializeAttachment() as Attachment;
      const events = bySeat.get(a.seat);
      const sync = this.syncs.get(a.connectionId);
      if (!events || !sync) continue;
      for (const e of events) sync.early.add(e);
      this.send(s, { v: 1, type: "br-fast", combat: events });
    }
  }

  /** The same publication path for the live timer and an explicitly requested test snapshot. */
  private publishSnapshot(now: number) {
    if (!this.state || !this.loaded) return;
    this.fastFrom = 0;
    // Every event since the last snapshot goes out once.
    this.state.combat = this.pendingCombat;
    this.state.events = this.pendingEvents;
    this.pendingCombat = [];
    this.pendingEvents = [];
    // Rows and counts every recipient gets alike are built once for this publication.
    const frame = brViewFrame(this.state);
    for (const s of this.sockets()) {
      const a = s.deserializeAttachment() as Attachment;
      let sync = this.syncs.get(a.connectionId);
      if (!sync) {
        this.syncs.set(a.connectionId, (sync = new BrSeatSync()));
        sync.farHalf = this.env.BR_FAR_HALF_RATE === "1";
      }
      const view = brViewFor(
        this.state,
        this.loaded.island.solid,
        this.sight,
        a.seat,
        this.clock,
        sync,
        frame,
        this.env.FPS_AC_CANARY === "1" && !!this.canaries.trialOf(a.seat),
      );
      // A running canary trial for this viewer rides in their view only.
      this.canaries.inject(a.seat, view.players, (seat) => brFrameRow(this.state!, frame, seat));
      this.send(s, view);
      const challenge = this.timing.get(a.connectionId)?.challenge(now);
      if (challenge) {
        this.send(s, { v: 1, type: "ping", id: challenge.id });
        this.liveness.pinged(a.connectionId, now);
      }
    }
    this.state.loot.flush();
  }

  private async tick() {
    if (this.busy) this.stats.skip();
    if (this.busy || !this.state || !this.loaded) return;
    this.busy = true;
    const started = Date.now();
    let steps = 0;
    try {
      const now = started;
      const sockets = this.sockets();
      if (
        !this.checkingSessions &&
        now - this.lastSessionCheck > SESSION_CHECK_MS &&
        sockets.length
      ) {
        this.lastSessionCheck = now;
        this.checkingSessions = true;
        this.ctx.waitUntil(
          sweepSessions<Attachment>(sockets, this.readSessions, (s, restricted) => {
            if (restricted) s.close(RESTRICTED_CLOSE, "Account restricted");
            else s.close(1008, "Session revoked");
            this.webSocketClose(s);
          })
            .catch(() => {})
            .finally(() => {
              this.checkingSessions = false;
            }),
        );
      }
      // Reconnect window over: bots take the seats. Never a seat someone is connected to.
      const live = this.away.size ? this.liveSeats() : null;
      for (const [seat, since] of this.away)
        if (live?.has(seat)) this.away.delete(seat);
        else if (now - since > RECONNECT_MS) {
          this.checkpointAim("leave");
          const departing = this.state.seats[seat]!.id;
          this.aim.forget(departing);
          this.canaries.forgetPlayer(departing, seat);
          this.tamper.forget(departing);
          this.calibration.forget(departing);
          this.released.push(departing);
          releaseSeat(this.state, seat);
          this.away.delete(seat);
          void this.report();
        }
      // Never a step without a player (lifecycle.ts): normally the last close froze the match.
      if (!sockets.length) {
        this.abandon(now);
        return;
      }
      // Dead sockets (lifecycle.ts), checked once a second: closed and handled as a disconnect.
      if (now - this.livenessAt >= 1000) {
        this.livenessAt = now;
        const silence = silentMs(this.env);
        for (const s of sockets) {
          const a = s.deserializeAttachment() as Attachment;
          if (!this.liveness.silent(a.connectionId, now, silence)) continue;
          s.close(SILENT_CLOSE, "Connection timed out");
          this.webSocketClose(s);
        }
        if (!this.state || this.frozenAt !== null || this.closing) return;
      }
      if (now - this.lastReport > LOBBY_HEARTBEAT_MS) void this.report();
      // As many steps as real time has earned since the last firing (usually one).
      const dropped = this.pace.dropped;
      steps = this.pace.due(now);
      // (Ticks the room let go after a long stall: every player's inputs for them as well.)
      if (this.pace.dropped > dropped)
        for (const queue of this.queues.values()) queue.lose(this.pace.dropped - dropped);
      for (let i = 0; i < steps; i++) this.step(steps - 1 - i);
      if (this.snapshots.due(now)) {
        this.stats.snapshot();
        this.publishSnapshot(now);
      } else this.publishFast();
    } catch (error) {
      // Logged and survived: an exception escaping the interval is an unhandled rejection in
      // the room, which can reset it (the match then resumes from its checkpoint at best).
      if (started - this.errorAt >= 10_000) {
        this.errorAt = started;
        console.error(
          JSON.stringify({
            event: "br_tick_failed",
            match: this.matchId,
            phase: this.state?.phase,
            reason:
              error instanceof Error
                ? `${error.message} ${error.stack ?? ""}`.slice(0, 400)
                : "unknown",
          }),
        );
      }
    } finally {
      this.busy = false;
      this.stats.tick(Date.now() - started, steps);
      if (started - this.latencyAt >= 30_000) {
        this.latencyAt = started;
        // Per-continent p50/p95/p99 (US/EU/LatAm split), no user identifiers: the input wait
        // is arrival to the tick that applied it; skipped counts backlog drains (br-input.ts).
        const regions = this.latency.report();
        if (regions.rows.length)
          console.log(
            JSON.stringify({
              event: "fps_region_latency",
              mode: "br",
              matchId: this.matchId,
              skippedInputs: [...this.queues.values()].reduce((n, q) => n + q.skipped, 0),
              regions: regions.rows,
            }),
          );
      }
      this.stats.flush(Date.now(), this.matchId, {
        sockets: this.ctx.getWebSockets().length,
        humans: this.state ? this.state.seats.filter((s) => !s.bot).length : 0,
        alive: this.state ? this.state.seats.filter((s) => !s.dead).length : 0,
        droppedSteps: this.pace.dropped,
      });
    }
  }
}
