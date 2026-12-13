/**
 * The battle royale Worker's memory in the real runtime (workerd, through Miniflare), cold.
 *
 * Cloudflare resets an isolate that holds more than 128 MB, and every room of the Worker
 * shares one isolate with the island. Node's numbers do not tell what the runtime holds: the
 * fetched bodies, their buffers and the collector's timing are workerd's own. This starts the
 * real Worker bundle (workers/fps/br-worker.ts) against the island's files in public/, opens
 * rooms as players do (a signed ticket, a socket), runs their matches through the test tick
 * hook and reads the isolate's heap over the inspector the whole time.
 *
 *   node scripts/br/worker-memory/measure.mjs [--rooms=2] [--ticks=5400] [--limit=128] [--json]
 *   node scripts/br/worker-memory/measure.mjs [--rooms=2] --active=1800 [--cleanup] [--json]
 *
 *   --rooms   rooms opened in the one isolate (the second asks while the island is loading)
 *             (Ten and more run: see --silent-ms. A run where a room let a match go or closed a
 *             player's socket before the cleanup is reported INVALID and exits 3.)
 *   --ticks   ticks each match then runs (30 a second; 3,600 are the warm-up)
 *   --active  instead of --ticks: run every match through the warm-up and the flight until all
 *             its players are on the ground ("flight", at most --flight-max ticks), then this
 *             many ticks of the ground game ("active": looting, doors, glass, fights)
 *   --cleanup then close every player's socket and wait until the rooms let go of their
 *             matches ("cleanup"; the rooms wait 3 s instead of production's two minutes)
 *   --limit   exit code 1 when the highest sample is over this many MB (0: report only)
 *
 *   --heap    the JS heap V8 may grow to before it must collect (MB, default 48; 0: no cap)
 *   --seed    the match ids' first hex digits (the seeds of their bots and loot; default: fixed,
 *             so a run is reproducible; "random" for new ones each run)
 *   --single=N  then N more ticks of each match one request each, timed one by one (p95, p99)
 *   --cycles=K  the rooms' whole life K times over in the one isolate (new matches each time:
 *             with --cleanup, what each cycle leaves behind shows a leak)
 *   --players=N  N players' sockets in each room (default 1; bots fill the other seats)
 *   --act     the players play (active simulated clients): they jump, open their parachutes,
 *             land, run with sprint, strafe and turns, jump and crouch, open the closed doors
 *             they walk into, pick up the loot near them, get into the cars near them (a third
 *             look for one out to 150 m) and drive, slash with the knife, and shoot once they
 *             hold a gun, from what their snapshots show them, an input a tick as a client
 *             sends. They walk straight at what they want (no path search): indoor loot behind
 *             a wall stays out of reach, so few find a gun. report.players says what the room
 *             answered (actions done and refused, shots it counted). With --active
 *             the matches then run in real time from the plane on (a room closes a socket that
 *             sends over 70 messages a second): the rooms' own minute stats (fps_room_stats:
 *             the production tick timings) are in the report
 *   --input-hz  inputs a second each --act player sends (default 30)
 *   --batch   ticks a request steps (default 150)
 *   --silent-ms  how long the rooms wait for a pong before closing a socket as dead (test
 *             only, default 600000). This script steps every room faster than real time in one
 *             process, and with six or more busy rooms their own timers fall seconds behind: a
 *             ping's answer waited behind the steps for over the production 20 s and the room
 *             closed the player as dead (2026-12-12's limit of five rooms). The rooms' own
 *             liveness is tested elsewhere (tests/br-runtime.test.ts); here it only voided runs.
 *   --snapshot=FILE  a heap snapshot after the full collection with the matches (and with
 *             --cleanup FILE-cleanup once they are let go): node scripts/br/worker-memory/attribute.mjs
 *             FILE says what holds the megabytes
 *   --minify=0|1  bundle unminified or minified whatever wrangler.br.jsonc says (it is followed
 *             otherwise, as `wrangler deploy` builds the Worker)
 *   --trees=all  generate every cell of the island's trees first: the tree cache (the
 *             isolate's, shared by its rooms, never emptied) as in an isolate that has run
 *             matches all over the island, about 3 MB more than a fresh isolate's two matches
 *
 * Three numbers per stage, each JS heap in use + ArrayBuffers. "peak" is the highest sample,
 * with whatever garbage the collector had not yet taken. "low" is the lowest sample of the
 * stage's second half: taken just after a collection, it is close to what the isolate really
 * holds (the heap cap makes V8 collect often, and without it tens of MB of garbage stand for
 * seconds). "committed" adds the heap V8 had reserved but not in use. Samples are taken
 * between the Worker's tasks: a peak inside one long task shows only in "committed". If the
 * live heap itself outgrows the cap, workerd dies with an out-of-memory error: that is a
 * failure of the budget, not of the script.
 *
 * With --active (and --cleanup) two more: "retained", after full collections (the inspector's
 * HeapProfiler.collectGarbage, which the runtime serves only while the isolate has work), at
 * the end of the ground game; and the same once the rooms have let their matches go.
 *
 * The island's files must be baked first: node scripts/br/bake-server-world.mjs
 */
import { build } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const ROOMS = Math.max(1, Number(arg("rooms", 2))),
  TICKS = Number(arg("ticks", 5400)),
  ACTIVE = Number(arg("active", 0)),
  FLIGHT_MAX = Number(arg("flight-max", 15000)),
  CLEANUP = process.argv.includes("--cleanup"),
  SEED = arg("seed", "fixed"),
  TREES = arg("trees", ""),
  // --single=N: N more ticks of each match, one a request, timed one by one (p95, p99).
  SINGLE = Number(arg("single", 0)),
  // --cycles=K: the rooms' whole life K times over in the one isolate, each with new matches.
  CYCLES = Math.max(1, Number(arg("cycles", 1))),
  /** How long a room nobody is connected to keeps its match in the cleanup stage (ms). */
  EMPTY_ROOM_MS = 3000,
  LIMIT = Number(arg("limit", 128)),
  HEAP = Number(arg("heap", 48)),
  // --fail=N: the bake's first chunk answers 500 the first N times (2026-12-02: the site did).
  FAIL = Number(arg("fail", 0)),
  ENTRY = arg("entry", "workers/fps/br-worker.ts"),
  JSON_OUT = process.argv.includes("--json"),
  // --snapshot=FILE: a V8 heap snapshot of the isolate after the matches' full collection
  // (scripts/br/worker-memory/attribute.mjs reads it: what holds the megabytes).
  SNAPSHOT = arg("snapshot", ""),
  // --players=N: N players' sockets in each room (default 1; bots take the other seats).
  PLAYERS = Math.max(1, Number(arg("players", 1))),
  ACT = process.argv.includes("--act"),
  // --input-hz: how many inputs a second each player sends with --act (default 30, a tick each;
  // the room holds the last one over the ticks between). Under 30 where many busy rooms share
  // the isolate: its stalls deliver a backlog at once, and over 70 in a second is closed.
  INPUT_HZ = Number(arg("input-hz", 30)),
  BATCH = Math.max(1, Math.min(300, Number(arg("batch", 150)))),
  SILENT_MS = Number(arg("silent-ms", 600_000));
if (HEAP > 0) process.env.MINIFLARE_WORKERD_V8_FLAGS = `--max-old-space-size=${HEAP}`;
const MB = 1024 * 1024;
const secret = "isolated-br-memory-probe-".repeat(3);
const origin = "https://casino.test";
const publicDir = path.join(ROOT, "public");
/**
 * The Worker as `wrangler deploy` builds it from workers/fps/wrangler.br.jsonc: its `minify`, names
 * kept (wrangler's keep_names, on unless the file turns it off) and NODE_ENV production. The
 * isolate holds the source for good (6.5 MB unminified, 2026-12-12), so a bundle made otherwise
 * measures another Worker.
 */
const WRANGLER = readFileSync(path.join(ROOT, "workers/fps/wrangler.br.jsonc"), "utf8").replace(
  /^\s*\/\/.*$/gm,
  "",
);
const deployed = {
  // (--minify=0 or 1 overrides the file: what the minifying saves.)
  minify:
    arg("minify", "") === "" ? /"minify"\s*:\s*true/.test(WRANGLER) : arg("minify", "") === "1",
  keepNames: !/"keep_names"\s*:\s*false/.test(WRANGLER),
};
const bundle = async (entry) =>
  (
    await build({
      entryPoints: [path.join(ROOT, entry)],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "es2022",
      logLevel: "error",
      ...deployed,
      define: { "process.env.NODE_ENV": '"production"' },
    })
  ).outputFiles[0].text;

// The ticket a player's socket carries, and what a client says it was built for.
mkdirSync(path.join(ROOT, ".wrangler/worker-memory"), { recursive: true });
const helperPath = path.join(ROOT, ".wrangler/worker-memory/helper.mjs");
writeFileSync(
  helperPath,
  (
    await build({
      stdin: {
        contents: `export { signAdmission } from "./src/lib/fps/ticket";
export { BR_RULESET_VERSION } from "./src/lib/fps/br/ruleset";
export { WORLD_ASSETS } from "./src/lib/fps/br/world";
import { readFileSync, existsSync } from "node:fs";
import { WORLD_ASSETS } from "./src/lib/fps/br/world";
import { decodeServerIsland } from "./src/lib/fps/br/server-world";
import { restoreServerIsland } from "./src/lib/fps/br/server-island";
import { doorsOf } from "./src/lib/fps/br/doors";
/** The island's doors as the rooms list them (id = index): x, z, y0 each, from the bake. */
export function bakedDoors(publicDir) {
  const read = (p) => {
    const b = readFileSync(publicDir + p);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const name = ["island-v3.json", "island-v2.json"].find((n) =>
    existsSync(publicDir + "/fps/br/server/" + n),
  );
  const manifest = JSON.parse(readFileSync(publicDir + "/fps/br/server/" + name, "utf8"));
  const decoded = decodeServerIsland(manifest, manifest.chunks.map(read), WORLD_ASSETS.revision);
  const meta = JSON.parse(readFileSync(publicDir + WORLD_ASSETS.meta, "utf8"));
  const { island } = restoreServerIsland(meta, decoded.tables, decoded.island);
  const out = [];
  for (const d of doorsOf(island.solid ?? island.world)?.doors ?? []) out.push([d.x, d.z, d.y0]);
  return out;
}`,
        resolveDir: ROOT,
        sourcefile: "worker-memory-helper.ts",
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      logLevel: "error",
    })
  ).outputFiles[0].text,
);
const { signAdmission, BR_RULESET_VERSION, WORLD_ASSETS, bakedDoors } = await import(
  pathToFileURL(helperPath).href
);
// --act: the island's doors (what a client knows from the models it draws), in 16 m cells, so
// a player opens a closed door it walks into as a player presses E.
const DOOR_CELL = 16;
const doorCells = new Map();
const doorList = ACT ? bakedDoors(path.join(ROOT, "public")) : [];
doorList.forEach(([x, z], id) => {
  const key = `${Math.floor(x / DOOR_CELL)},${Math.floor(z / DOOR_CELL)}`;
  (doorCells.get(key) ?? doorCells.set(key, []).get(key)).push(id);
});

const fetched = [];
let failed = 0;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: await bundle(ENTRY),
    compatibilityDate: "2026-10-26",
    compatibilityFlags: ["nodejs_compat"],
    inspectorPort: 0,
    durableObjects: {
      BR_ROOMS: { className: "BrRoom", useSQLite: true },
      BR_LOBBY: { className: "BrLobby", useSQLite: true },
    },
    bindings: {
      FPS_RUNTIME_SECRET: secret,
      SUPABASE_URL: "https://db.test",
      SUPABASE_SERVICE_ROLE_KEY: "test-only",
      ALLOWED_ORIGIN: origin,
      BR_TEST_HOOKS: "1",
      BR_TEST_EMPTY_ROOM_MS: String(EMPTY_ROOM_MS),
      FPS_TEST_SILENT_MS: String(SILENT_MS),
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      // The island's static files, as the site serves them.
      if (url.origin === origin && url.pathname.startsWith("/fps/br/")) {
        const file = path.join(publicDir, url.pathname);
        if (!file.startsWith(publicDir) || !existsSync(file))
          return new Response("no", { status: 404 });
        if (failed < FAIL && /-0\.bin$/.test(url.pathname)) {
          failed++;
          return new Response("error", { status: 500 });
        }
        const bytes = readFileSync(file);
        fetched.push({ path: url.pathname, MB: bytes.length / MB });
        return new Response(bytes);
      }
      // The session check: every asked session is active.
      const body = await request.json().catch(() => ({}));
      const asked = body?.p_sessions ?? [];
      return Response.json(
        asked.map((s) => ({ sessionId: s.session_id, userId: s.user_id, active: true })),
      );
    },
  }),
);
await mf.ready;
// The isolate exists from the first request on.
await mf.dispatchFetch("https://runtime.test/health");

// ---- the inspector: one socket to the Worker's isolate
const inspectorUrl = await mf.getInspectorURL();
const targets = await (await fetch(`http://${inspectorUrl.host}/json`)).json();
const target = targets.find((t) => /user/.test(t.id ?? "")) ?? targets[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => ((ws.onopen = ok), (ws.onerror = bad)));
const report = {
  entry: ENTRY,
  bundle: deployed,
  rooms: ROOMS,
  ticks: ACTIVE > 0 ? undefined : TICKS,
  active: ACTIVE > 0 ? ACTIVE : undefined,
  limitMB: LIMIT,
  heapCapMB: HEAP,
  stages: [],
};
let nextId = 0,
  stage = "idle";
/** Why a run is not what was asked for (a room let its match go, a socket closed early). */
const invalid = [];
const waiting = new Map();
const snapshotChunks = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.consoleAPICalled") {
    // The Worker's own line when the island is in: the cold start ends there.
    const text = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    // A match let go of, or a player closed as dead, before the cleanup: not the run asked for.
    if (
      (text.includes('"fps_match_closed"') || text.includes('"br_player_silent"')) &&
      !stage.startsWith("cleanup")
    )
      invalid.push(`${stage}: ${text.slice(0, 200)}`);
    // The rooms' own minute of ticks (real time: what production logs).
    if (text.includes('"fps_room_stats"'))
      (report.roomStats ??= []).push({ stage, ...JSON.parse(text) });
    if (text.includes('"br_island_loaded"')) {
      report.island = JSON.parse(text);
      if (stage === "cold-start") stage = "first-match";
    } else if (text.includes('"br_island_bake_unusable"')) report.bakeUnusable = JSON.parse(text);
    return;
  }
  if (m.method === "HeapProfiler.addHeapSnapshotChunk") {
    snapshotChunks.push(m.params.chunk);
    return;
  }
  if (m.id && waiting.has(m.id)) {
    waiting.get(m.id)(m.result ?? null);
    waiting.delete(m.id);
  }
};
const cdp = (method, params = {}, timeoutMs = 20_000) =>
  new Promise((ok) => {
    const id = ++nextId;
    const timer = setTimeout(() => (waiting.delete(id), ok(null)), timeoutMs);
    waiting.set(id, (value) => (clearTimeout(timer), ok(value)));
    ws.send(JSON.stringify({ id, method, params }));
  });
await cdp("Runtime.enable");

const samples = [];
const sample = async () => {
  const at = stage;
  const u = await cdp("Runtime.getHeapUsage");
  if (!u || u.usedSize === undefined) return;
  const buffers = (u.backingStorageSize ?? 0) / MB;
  samples.push({
    stage: at,
    heap: u.usedSize / MB,
    buffers,
    used: u.usedSize / MB + buffers,
    committed: u.totalSize / MB + buffers,
  });
};
let sampling = true;
const sampler = (async () => {
  while (sampling) {
    await sample();
    await new Promise((r) => setTimeout(r, 10));
  }
})();
const begin = (name) => {
  stage = name;
  return Date.now();
};
/**
 * Each tick request's time per tick it ran (ms, measured here: the Worker's own clock does
 * not advance while it computes), by stage.
 */
const calls = new Map(),
  singles = new Map();
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
const timing = (list) => {
  if (!list?.length) return undefined;
  const sorted = [...list].sort((a, b) => a - b);
  return {
    n: sorted.length,
    meanMs: +(sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(3),
    p50Ms: +quantile(sorted, 0.5).toFixed(3),
    p95Ms: +quantile(sorted, 0.95).toFixed(3),
    p99Ms: +quantile(sorted, 0.99).toFixed(3),
    p999Ms: +quantile(sorted, 0.999).toFixed(3),
    maxMs: +sorted.at(-1).toFixed(3),
  };
};
const end = async (name, startedAt) => {
  const seconds = (Date.now() - startedAt) / 1000;
  await new Promise((r) => setTimeout(r, 250));
  await sample();
  const during = samples.filter((s) => s.stage === name);
  const top = during.reduce((m, s) => (s.used > m.used ? s : m), during[0]);
  if (!top) return;
  // The lowest sample of the stage's second half: just after a collection, with its work done.
  const late = during.slice(Math.floor(during.length / 2));
  // (While the island loads there is no such sample: its last one stands for it.)
  const low =
    name === "cold-start"
      ? during.at(-1)
      : late.reduce((m, s) => (s.used < m.used ? s : m), late[0]);
  // What the matches allocate (the heap's rises between samples, a lower bound: a collection
  // between two samples hides what was made before it) and the collections seen (drops > 1 MB).
  let allocated = 0,
    collections = 0;
  for (let k = 1; k < during.length; k++) {
    const d = during[k].heap - during[k - 1].heap;
    if (d > 0) allocated += d;
    else if (d < -1) collections++;
  }
  report.stages.push({
    stage: name,
    seconds,
    allocatedMBps: +(allocated / Math.max(seconds, 1e-3)).toFixed(2),
    collections,
    peakMB: top.used,
    peakHeapMB: top.heap,
    peakBuffersMB: top.buffers,
    committedMB: during.reduce((m, s) => Math.max(m, s.committed), 0),
    lowMB: low.used,
    lowHeapMB: low.heap,
    lowBuffersMB: low.buffers,
    samples: during.length,
    ...(calls.has(name) && { request: timing(calls.get(name)) }),
    ...(singles.has(name) && { tick: timing(singles.get(name)) }),
  });
};
/** A full collection (the inspector's), then the heap in use: what the isolate truly holds. */
const collected = async (snapshotTo = "") => {
  // The runtime serves the inspector's collection only while the isolate has work: an idle one
  // (every room let go, no timer left) is kept busy with requests meanwhile.
  let busy = true;
  const keepBusy = (async () => {
    while (busy) {
      await mf.dispatchFetch("https://runtime.test/health").catch(() => {});
      await new Promise((r) => setTimeout(r, 20));
    }
  })();
  const before = await cdp("Runtime.getHeapUsage");
  const enabled = await cdp("HeapProfiler.enable");
  const gc1 = await cdp("HeapProfiler.collectGarbage");
  const gc2 = await cdp("HeapProfiler.collectGarbage");
  const u = await cdp("Runtime.getHeapUsage");
  if (snapshotTo) {
    snapshotChunks.length = 0;
    await cdp("HeapProfiler.takeHeapSnapshot", { reportProgress: false }, 300_000);
    writeFileSync(snapshotTo, snapshotChunks.join(""));
    snapshotChunks.length = 0;
  }
  busy = false;
  await keepBusy;
  if (process.env.DEBUG_GC) console.error(JSON.stringify({ before, enabled, gc1, gc2, after: u }));
  if (!u || u.usedSize === undefined) return null;
  return +((u.usedSize + (u.backingStorageSize ?? 0)) / MB).toFixed(2);
};

// ---- rooms, as players open them
const sockets = [];
const join = async (matchId, sub) => {
  const ticket = await signAdmission(
    {
      v: 2,
      aud: "fps-br",
      matchId,
      sub,
      sessionId: sub,
      authExpiresAt: Date.now() + 3_600_000,
      role: "player",
      nonce: crypto.randomUUID(),
      exp: Date.now() + 60_000,
      name: "Probe",
    },
    secret,
  );
  const r = await mf.dispatchFetch(
    `https://runtime.test/br/${matchId}/socket?worldRevision=${WORLD_ASSETS.revision}&rulesVersion=${BR_RULESET_VERSION}&ticket=${ticket}`,
    { headers: { Upgrade: "websocket", Origin: origin } },
  );
  if (r.status !== 101) throw new Error(`socket ${r.status}: ${await r.text()}`);
  const socket = r.webSocket;
  const player = ACT ? newPlayer(socket, sub) : null;
  if (player) player.driver = (player.seed >>> 0) % 3 === 0;
  if (player) (players.get(matchId) ?? players.set(matchId, []).get(matchId)).push(player);
  // A ping is answered, as a player's page does (`{"v":1,"type":"ping",…}`: a socket that never
  // answers is closed as dead, workers/fps/lifecycle.ts). With --act the snapshots are read too:
  // what the player sees is what it plays on.
  socket.addEventListener("message", (e) => {
    if (typeof e.data !== "string") return;
    const head = e.data.slice(0, 40);
    if (head.includes('"type":"ping"'))
      try {
        socket.send(JSON.stringify({ v: 1, type: "pong", id: JSON.parse(e.data).id }));
      } catch {}
    else if (player && head.includes('"type":"br-snapshot"')) see(player, JSON.parse(e.data));
  });
  socket.addEventListener("close", (e) => {
    if (!stage.startsWith("cleanup") && !closing)
      invalid.push(`${stage}: a player's socket closed (${e.code} ${e.reason})`);
  });
  socket.accept();
  sockets.push(socket);
};

// ---- active simulated clients (--act): what a player does, from what its snapshots show it
/** By match: its players' state. */
const players = new Map();
let closing = false;
const newPlayer = (socket, sub) => ({
  socket,
  seed: [...sub].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7),
  seq: 0,
  you: null,
  loot: new Map(),
  vehicles: new Map(),
  driving: -1,
  armed: false,
  // The gun to draw (guns[] index → slot 0, 1, 3) and whether its magazine is empty.
  draw: -1,
  empty: false,
  // A third of the players head for cars (out to 150 m) before loot.
  driver: false,
  // What it did (the run's evidence that the players played): what the room said it did.
  stats: {
    snapshots: 0,
    landed: false,
    moved: 0,
    pickups: 0,
    got: 0,
    entered: 0,
    drove: 0,
    shots: 0,
    swings: 0,
    ok: {},
    refused: {},
    from: null,
  },
  wander: 0,
  t: 0,
  nextAct: 0,
  drivingSince: null,
  // Open doors (the snapshots' list, then its changes), and when it last tried each door.
  open: new Set(),
  doorTried: new Map(),
});
const see = (p, view) => {
  p.stats.snapshots++;
  if (view.you) {
    p.you = view.you;
    p.stats.shots = Math.max(p.stats.shots, view.you.recoil?.shots ?? 0);
    // (The warm-up is on the ground too: landed means after the plane.)
    if (view.you.phase === "plane") p.flown = true;
    if (p.flown && (view.you.phase === "ground" || view.you.phase === "swim")) {
      p.stats.landed = true;
      p.stats.from ??= [view.you.x, view.you.z];
      p.stats.moved = Math.max(
        p.stats.moved,
        Math.hypot(view.you.x - p.stats.from[0], view.you.z - p.stats.from[1]),
      );
    }
  }
  for (const row of view.loot?.add ?? []) p.loot.set(row[0], [row[2], row[4], row[3]]);
  for (const id of view.loot?.del ?? []) p.loot.delete(id);
  for (const row of view.vehicles?.rows ?? [])
    p.vehicles.set(row[0], [row[2], row[4], row[11], row[12]]);
  for (const id of view.vehicles?.gone ?? []) p.vehicles.delete(id);
  const driving = view.driving ?? -1;
  if (driving >= 0 && p.driving < 0) p.stats.entered++;
  p.driving = driving;
  if (view.doors?.open) p.open = new Set(view.doors.open);
  for (const c of view.doors?.changes ?? []) c & 1 ? p.open.add(c >> 1) : p.open.delete(c >> 1);
  // The room's answer to each of its actions (ok, or why not): in the view's combat events.
  for (const e of view.combat ?? [])
    if (e.type === "act" && e.seat === p.you?.seat) {
      const into = e.ok ? p.stats.ok : p.stats.refused;
      const key = e.ok ? e.act : `${e.act}: ${e.reason}`;
      into[key] = (into[key] ?? 0) + 1;
    }
  if (view.kit) {
    const guns = view.kit.guns ?? [];
    const got =
      guns.filter(Boolean).length +
      (view.kit.bag?.length ?? 0) +
      (view.kit.helmet ? 1 : 0) +
      (view.kit.vest ? 1 : 0);
    // (The warm-up's rifle is taken away at take-off: only what a landed player got counts.)
    if (p.stats.landed) p.stats.got = Math.max(p.stats.got, got);
    p.armed = guns.some(Boolean);
    const at = view.kit.active ?? -1;
    p.draw = at === -1 ? guns.findIndex(Boolean) : -1;
    p.empty = at !== -1 && guns[at] && guns[at].mag === 0;
  }
};
/** The nearest of `list` (Map id → [x, z, …]) to the player, within `range` m. */
const nearest = (p, list, range, ok = () => true) => {
  let best = null,
    d = range;
  for (const [id, v] of list) {
    if (!ok(v)) continue;
    const k = Math.hypot(v[0] - p.you.x, v[1] - p.you.z);
    if (k < d) ((d = k), (best = { id, x: v[0], z: v[1], d: k }));
  }
  return best;
};
/** An action, at most one every 10 ticks (a client's button presses, under the rate limit). */
const act = (p, body) => {
  if (p.t < p.nextAct) return false;
  p.nextAct = p.t + 10;
  try {
    p.socket.send(JSON.stringify({ v: 1, type: "br-act", ...body }));
  } catch {}
  return true;
};
/** The player's inputs for the next `n` ticks (and an action, now and then). */
const play = (p, n) => {
  p.t += n;
  const r = (k) => {
    const h = Math.imul(p.seed ^ (p.t * 2654435761) ^ (k * 40503), 0x9e3779b1);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  };
  const input = { forward: 0, strafe: 0, yaw: 0 };
  const you = p.you;
  if (you?.phase === "plane") input.jumpOut = r(1) < 0.04;
  else if (you?.phase === "freefall") {
    input.forward = 1;
    input.deploy = you.y < 900 || r(2) < 0.05;
  } else if (you?.phase === "parachute") {
    input.forward = 1;
    input.dive = r(3) < 0.3;
  } else if (you) {
    // Driving: on along the road it is on for 10 s or more, then out again.
    if (p.driving >= 0) {
      p.drivingSince ??= p.t;
      p.stats.drove += n;
      input.forward = 1;
      input.strafe = Math.sin(p.t / 90) * 0.6;
      if (p.t - p.drivingSince > 300 && r(4) < 0.01) act(p, { act: "exit" });
    } else {
      p.drivingSince = null;
      // A closed door it walks into: open it (E), once a few seconds a door.
      const cx = Math.floor(you.x / DOOR_CELL),
        cz = Math.floor(you.z / DOOR_CELL);
      for (let a = cx - 1; a <= cx + 1; a++)
        for (let b = cz - 1; b <= cz + 1; b++)
          for (const id of doorCells.get(`${a},${b}`) ?? []) {
            const [x, z, y0] = doorList[id];
            if (p.open.has(id) || Math.hypot(x - you.x, z - you.z) > 1.3) continue;
            if (Math.abs(y0 - you.y) > 1.5 || p.t - (p.doorTried.get(id) ?? -1e9) < 120) continue;
            if (act(p, { act: "door", id })) p.doorTried.set(id, p.t);
          }
      // Loot on its own floor (a pickup reaches 2.6 m from the eyes); free, whole cars.
      // (An item tried twice and still there is out of sight, behind a wall or in a cupboard:
      // the player gives up on it, as a player whose prompt never shows.)
      const loot = nearest(p, p.loot, 45, (v) => Math.abs(v[2] - you.y) < 1.6 && !(v[3] >= 2));
      const car = nearest(p, p.vehicles, p.driver ? 150 : 30, (v) => v[2] < 0 && !v[3]);
      const goal = p.driver ? (car ?? loot) : (loot ?? car);
      if (goal && goal === loot && goal.d < 1.2) {
        if (act(p, { act: "pickup", id: goal.id })) {
          p.stats.pickups++;
          const v = p.loot.get(goal.id);
          v[3] = (v[3] ?? 0) + 1;
        }
      } else if (goal && goal === car && goal.d < 3) act(p, { act: "enter", id: goal.id });
      if (goal) input.yaw = Math.atan2(-(goal.x - you.x), -(goal.z - you.z));
      else {
        if (r(7) < 0.02) p.wander = r(8) * Math.PI * 2;
        input.yaw = p.wander;
      }
      input.forward = goal && goal.d < 0.8 ? 0 : 1;
      input.strafe = goal && goal.d < 6 ? 0 : r(9) < 0.2 ? (r(10) < 0.5 ? -1 : 1) : 0;
      input.sprint = !goal || goal.d > 8;
      input.jump = r(11) < 0.03;
      input.crouch = !goal && r(12) < 0.04;
      // Armed: draw the gun, reload an empty one, and shoot now and then (a burst at whatever
      // is ahead) down the sights.
      if (p.draw >= 0) input.slot = p.draw === 2 ? 3 : p.draw;
      else if (p.empty) input.reload = true;
      else if (p.armed && r(13) < 0.25) {
        input.fire = true;
        input.aim = true;
        input.pitch = (r(14) - 0.5) * 0.3;
      } else if (!p.armed && r(13) < 0.1) {
        // No gun yet: the Karambit's slash (the room's melee hit test).
        input.fire = true;
        p.stats.swings += n;
      }
    }
  }
  for (let k = 0; k < n; k++)
    try {
      p.socket.send(JSON.stringify({ v: 1, type: "br-input", seq: ++p.seq, ...input }));
    } catch {}
};
let treesAsked = false;
const tick = async (matchId, n) => {
  const at = stage,
    started = performance.now();
  const trees = TREES && !treesAsked ? `&trees=${TREES}` : "";
  treesAsked = true;
  const r = await mf.dispatchFetch(
    `https://runtime.test/internal/br/${matchId}/tick?n=${n}&activity=1${trees}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    },
  );
  if (r.status !== 200) throw new Error(`tick ${r.status}: ${await r.text()}`);
  const result = await r.json();
  const into = n === 1 && SINGLE > 0 ? singles : calls;
  if (!into.has(at)) into.set(at, []);
  into.get(at).push((performance.now() - started) / n);
  return result;
};
/** What each match has seen: its first answer (the loot as rolled) and its latest. */
const seen = new Map();
const tickAll = async (ids, n, playing = true) => {
  for (const id of ids) {
    if (playing) for (const p of players.get(id) ?? []) play(p, n);
    const result = await tick(id, n);
    const s = seen.get(id) ?? { first: result };
    s.last = result;
    seen.set(id, s);
  }
};

let failure = null;
try {
  await new Promise((r) => setTimeout(r, 200));
  await sample();
  report.baselineMB = samples.at(-1)?.used ?? null;
  for (let cycle = 1; cycle <= CYCLES; cycle++) {
    // Each cycle's stages are named apart (the first keeps the plain names).
    const named = (stage) => (cycle === 1 ? stage : `${stage}#${cycle}`);
    // Fixed ids by default: the seeds (route, bots, loot) and so the matches are the same each
    // run; each cycle its own.
    const ids = Array.from({ length: ROOMS }, (_, i) =>
      SEED === "random"
        ? crypto.randomUUID()
        : `${(parseInt(SEED === "fixed" ? "5eed0000" : SEED, 16) + i * 0x1111 + (cycle - 1) * 0x100000).toString(16).padStart(8, "0").slice(-8)}-0000-4000-8000-00000000000${i}`,
    );
    let at;
    if (cycle === 1) {
      // As after a deploy: the first player's room, and a second asking while the island loads.
      at = begin("cold-start");
      await Promise.all(
        ids.slice(0, 2).map((id, i) => join(id, `00000000-0000-4000-8000-00000000000${i}`)),
      );
      const matchAt = Date.now();
      await end("cold-start", at);
      await end("first-match", matchAt);
      for (let i = 2; i < ROOMS; i++) {
        at = begin(`room-${i + 1}`);
        await join(ids[i], `00000000-0000-4000-8000-00000000000${i}`);
        await end(`room-${i + 1}`, at);
      }
    } else {
      at = begin(named("rooms"));
      for (let i = 0; i < ROOMS; i++) await join(ids[i], `00000000-0000-4000-8000-00000000000${i}`);
      await end(named("rooms"), at);
    }
    if (PLAYERS > 1) {
      // More players in each room: each its own ticket and socket, as real players.
      at = begin(named("players"));
      for (let i = 0; i < ROOMS; i++)
        for (let k = 1; k < PLAYERS; k++)
          await join(
            ids[i],
            `00000000-0000-4000-8000-${(i * 1000 + k).toString(16).padStart(8, "0")}${(cycle % 256).toString(16).padStart(2, "0")}00`,
          );
      await end(named("players"), at);
    }
    const result = {};
    const grounded = () => ids.every((id) => seen.get(id)?.last.phase === "active");
    if (ACTIVE > 0 && ACT) {
      // The players play (--act): the warm-up in steps of 150 (they wait in it, as players do),
      // then real time. The rooms step on their own timers, 30 a second, as in production; each
      // player sends an input a tick and acts on its snapshots, as a client does (a room closes a
      // socket over 70 messages a second, so the players cannot be run faster than real time).
      // One step a match every two seconds reads how the matches stand.
      at = begin(named("warm-up"));
      const boarded = () =>
        ids.every((id) => ["plane", "active"].includes(seen.get(id)?.last.phase));
      for (let done = 0; done < FLIGHT_MAX && !boarded(); done += 150)
        await tickAll(ids, 150, false);
      await end(named("warm-up"), at);
      const pace = setInterval(() => {
        for (const id of ids) for (const p of players.get(id) ?? []) play(p, 1);
      }, 1000 / INPUT_HZ);
      try {
        at = begin(named("flight"));
        const flightEnd = Date.now() + (FLIGHT_MAX / 30) * 1000;
        while (!grounded() && Date.now() < flightEnd) {
          await new Promise((r) => setTimeout(r, 2000));
          await tickAll(ids, 1, false);
        }
        await end(named("flight"), at);
        if (!grounded()) throw new Error(`matches still in the air after ${FLIGHT_MAX} ticks`);
        at = begin(named("active"));
        const activeEnd = Date.now() + (ACTIVE / 30) * 1000;
        while (Date.now() < activeEnd) {
          await new Promise((r) => setTimeout(r, 2000));
          await tickAll(ids, 1, false);
        }
      } finally {
        clearInterval(pace);
      }
      await end(named("active"), at);
      result.retainedMB = await collected(cycle === 1 ? SNAPSHOT : "");
      result.matches = ids.map((id) => {
        const { first, last } = seen.get(id);
        return { ...last, lootTaken: first.lootLeft - last.lootLeft };
      });
    } else if (ACTIVE > 0) {
      // The warm-up and the flight, until every player of every match is on the ground. A match
      // already on the ground waits for the others (its room's own timer still steps it): with
      // eight rooms stepped one after another, the first down were otherwise minutes into their
      // ground game when the last landed, and a lone idle player shot dead there ends a match
      // ("no living player"), which then reads as one that never came down.
      at = begin(named("flight"));
      for (let done = 0; done < FLIGHT_MAX && !grounded(); done += BATCH)
        await tickAll(
          ids.filter((id) => seen.get(id)?.last.phase !== "active"),
          BATCH,
        );
      await end(named("flight"), at);
      if (!grounded()) throw new Error(`matches still in the air after ${FLIGHT_MAX} ticks`);
      // The ground game: bots loot, open doors, break glass and fight.
      at = begin(named("active"));
      for (let done = 0; done < ACTIVE; done += BATCH)
        await tickAll(ids, Math.min(BATCH, ACTIVE - done));
      // Then single ticks, each its own request: the tick's own spread (p95, p99).
      for (let k = 0; k < SINGLE; k++) await tickAll(ids, 1);
      await end(named("active"), at);
      result.retainedMB = await collected(cycle === 1 ? SNAPSHOT : "");
      result.matches = ids.map((id) => {
        const { first, last } = seen.get(id);
        return { ...last, lootTaken: first.lootLeft - last.lootLeft };
      });
    } else if (TICKS > 0) {
      at = begin(named("matches"));
      let last = null;
      for (let done = 0; done < TICKS; done += BATCH)
        for (const id of ids) {
          for (const p of players.get(id) ?? []) play(p, Math.min(BATCH, TICKS - done));
          last = await tick(id, Math.min(BATCH, TICKS - done));
        }
      result.matches = [last];
      await end(named("matches"), at);
      result.retainedMB = await collected();
    }
    if (CLEANUP) {
      // Everybody leaves: each room lets its match go once it has been empty EMPTY_ROOM_MS.
      at = begin(named("cleanup"));
      for (const socket of sockets.splice(0))
        try {
          socket.close(1000, "done");
        } catch {}
      await new Promise((r) => setTimeout(r, EMPTY_ROOM_MS + 4000));
      await end(named("cleanup"), at);
      result.cleanupRetainedMB = await collected(
        cycle === 1 && SNAPSHOT ? SNAPSHOT.replace(/(\.heapsnapshot)?$/, "-cleanup$1") : "",
      );
    }
    (report.cycles ??= []).push(result);
    if (cycle === 1) {
      report.retainedMB = result.retainedMB;
      report.cleanupRetainedMB = result.cleanupRetainedMB;
      if (ACTIVE > 0) report.matches = result.matches;
      report.match = result.matches?.at(-1);
    }
  }
} catch (error) {
  failure = error;
}
sampling = false;
await sampler;
// With --active every match must have come down and played: one still waiting (started over),
// or not on the ground, is not a running match. (Shorter runs stop where --ticks leaves them.)
for (const [i, m] of ACTIVE > 0 ? (report.matches ?? []).entries() : [])
  if (m.phase !== "active" || m.aboard > 0 || m.landed < 80)
    invalid.push(`match ${i}: ${m.phase}, ${m.aboard} aboard, ${m.landed} landed`);
report.invalid = invalid;
if (ACT) {
  const all = [...players.values()].flat().map((p) => p.stats);
  const count = (f) => all.filter(f).length;
  report.players = {
    n: all.length,
    landed: count((s) => s.landed),
    moved50m: count((s) => s.moved > 50),
    pickedUp: count((s) => s.got > 0),
    pickups: all.reduce((n, s) => n + s.pickups, 0),
    drove: count((s) => s.drove > 0),
    entered: all.reduce((n, s) => n + s.entered, 0),
    shot: count((s) => s.shots > 0),
    shots: all.reduce((n, s) => n + s.shots, 0),
    swung: count((s) => s.swings > 0),
    snapshots: all.reduce((n, s) => n + s.snapshots, 0),
  };
  // What the room answered to the players' actions: done, and refused (by reason).
  const tally = (key) =>
    all.reduce((into, s) => {
      for (const [k, n] of Object.entries(s[key])) into[k] = (into[k] ?? 0) + n;
      return into;
    }, {});
  report.players.ok = tally("ok");
  report.players.refused = tally("refused");
}
report.filesMB = fetched.reduce((n, f) => n + f.MB, 0);
report.files = fetched.map((f) => f.path);
report.peakMB = Math.max(0, ...report.stages.map((s) => s.peakMB));
report.committedMB = Math.max(0, ...report.stages.map((s) => s.committedMB));
// The budget's number: the matches' stage ("active" in the ground game), not the cleanup after.
report.lowMB =
  report.stages.find((s) => s.stage === "active" || s.stage === "matches")?.lowMB ??
  report.stages.at(-1)?.lowMB ??
  null;
closing = true;
for (const socket of sockets)
  try {
    socket.close();
  } catch {}
ws.close();
await mf.dispose();
if (failure) {
  console.error(failure);
  process.exit(2);
}

if (JSON_OUT) console.log(JSON.stringify(report, null, 1));
else {
  const f = (n) => (n === null || n === undefined ? "     –" : n.toFixed(1).padStart(6));
  console.log(
    `BR Worker in workerd (${ENTRY}): ${ROOMS} rooms, ${ACTIVE > 0 ? `through the landing and ${ACTIVE} ticks of the ground game` : `${TICKS} ticks`} each, JS heap cap ${HEAP || "none"}. MB.`,
  );
  console.log(
    `island: ${report.island ? `${report.island.source} in ${report.island.ms} ms` : "not loaded"}` +
      `, ${f(report.filesMB).trim()} MB of files; idle isolate ${f(report.baselineMB).trim()}`,
  );
  if (report.bakeUnusable) console.log(`BAKE NOT USED: ${report.bakeUnusable.reason}`);
  console.log("stage         seconds   peak (heap buffers)  committed     low (heap buffers)");
  for (const s of report.stages)
    console.log(
      `${s.stage.padEnd(12)} ${f(s.seconds)}  ${f(s.peakMB)} ${f(s.peakHeapMB)} ${f(s.peakBuffersMB)}     ${f(s.committedMB)}  ${f(s.lowMB)} ${f(s.lowHeapMB)} ${f(s.lowBuffersMB)}   n=${s.samples}`,
    );
  for (const s of report.stages) {
    if (s.request)
      console.log(
        `${s.stage.padEnd(12)} ms a tick (a request of 150): mean ${s.request.meanMs}, p99 ${s.request.p99Ms}, max ${s.request.maxMs} (n=${s.request.n}); allocated ≥${s.allocatedMBps} MB/s, ${s.collections} collections`,
      );
    if (s.tick)
      console.log(
        `${s.stage.padEnd(12)} ms a single tick (with its request): p50 ${s.tick.p50Ms}, p95 ${s.tick.p95Ms}, p99 ${s.tick.p99Ms}, max ${s.tick.maxMs} (n=${s.tick.n})`,
      );
  }
  if ((report.cycles?.length ?? 0) > 1)
    console.log(
      `cycles (retained with the matches → once let go): ${report.cycles.map((c) => `${c.retainedMB} → ${c.cleanupRetainedMB}`).join(", ")}`,
    );
  for (const m of report.matches ?? [])
    console.log(
      `match: ${m.phase} tick ${m.tick}, landed ${m.landed}, alive ${m.alive}, loot taken ${m.lootTaken}, doors opened ${m.doorsOpened}, panes broken ${m.panesBroken}, fences ${m.fencesBroken}, damage ${m.damage}, kills ${m.kills}`,
    );
  if (report.match && !report.matches)
    console.log(`matches ended in phase ${report.match.phase}, tick ${report.match.tick}`);
  if (report.retainedMB !== undefined)
    console.log(
      `after a full collection: ${report.retainedMB} MB with the matches` +
        (report.cleanupRetainedMB !== undefined
          ? `, ${report.cleanupRetainedMB} MB once the rooms let them go`
          : ""),
    );
  console.log(
    `highest sample ${f(report.peakMB).trim()} MB, held at the end about ${f(report.lowMB).trim()} MB` +
      (LIMIT ? `, limit ${LIMIT}` : ""),
  );
  if (report.players) console.log(`players (--act): ${JSON.stringify(report.players)}`);
  console.log(invalid.length ? `INVALID RUN:\n  ${invalid.join("\n  ")}` : "valid run");
}
process.exit(invalid.length ? 3 : LIMIT > 0 && report.peakMB > LIMIT ? 1 : 0);
