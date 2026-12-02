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
 *
 *   --rooms   rooms opened in the one isolate (the second asks while the island is loading)
 *   --ticks   ticks each match then runs (30 a second; 3,600 are the warm-up)
 *   --limit   exit code 1 when the highest sample is over this many MB (0: report only)
 *
 *   --heap    the JS heap V8 may grow to before it must collect (MB, default 48; 0: no cap)
 *
 * Three numbers per stage, each JS heap in use + ArrayBuffers. "peak" is the highest sample,
 * with whatever garbage the collector had not yet taken. "low" is the lowest sample of the
 * stage's second half: taken just after a collection, it is close to what the isolate really
 * holds (the runtime exposes no forced collection; the heap cap makes V8 collect often, and
 * without it tens of MB of garbage stand for seconds). "committed" adds the heap V8 had
 * reserved but not in use. Samples are taken between the Worker's tasks: a peak inside one
 * long task shows only in "committed". If the live heap itself outgrows the cap, workerd dies
 * with an out-of-memory error: that is a failure of the budget, not of the script.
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
  LIMIT = Number(arg("limit", 128)),
  HEAP = Number(arg("heap", 48)),
  // --fail=N: the bake's first chunk answers 500 the first N times (2026-12-02: the site did).
  FAIL = Number(arg("fail", 0)),
  ENTRY = arg("entry", "workers/fps/br-worker.ts"),
  JSON_OUT = process.argv.includes("--json");
if (HEAP > 0) process.env.MINIFLARE_WORKERD_V8_FLAGS = `--max-old-space-size=${HEAP}`;
const MB = 1024 * 1024;
const secret = "isolated-br-memory-probe-".repeat(3);
const origin = "https://casino.test";
const publicDir = path.join(ROOT, "public");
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
export { WORLD_ASSETS } from "./src/lib/fps/br/world";`,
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
const { signAdmission, BR_RULESET_VERSION, WORLD_ASSETS } = await import(
  pathToFileURL(helperPath).href
);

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
  rooms: ROOMS,
  ticks: TICKS,
  limitMB: LIMIT,
  heapCapMB: HEAP,
  stages: [],
};
let nextId = 0,
  stage = "idle";
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.consoleAPICalled") {
    // The Worker's own line when the island is in: the cold start ends there.
    const text = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    if (text.includes('"br_island_loaded"')) {
      report.island = JSON.parse(text);
      if (stage === "cold-start") stage = "first-match";
    } else if (text.includes('"br_island_bake_unusable"')) report.bakeUnusable = JSON.parse(text);
    return;
  }
  if (m.id && waiting.has(m.id)) {
    waiting.get(m.id)(m.result ?? null);
    waiting.delete(m.id);
  }
};
const cdp = (method, params = {}) =>
  new Promise((ok) => {
    const id = ++nextId;
    const timer = setTimeout(() => (waiting.delete(id), ok(null)), 20_000);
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
  report.stages.push({
    stage: name,
    seconds,
    peakMB: top.used,
    peakHeapMB: top.heap,
    peakBuffersMB: top.buffers,
    committedMB: during.reduce((m, s) => Math.max(m, s.committed), 0),
    lowMB: low.used,
    lowHeapMB: low.heap,
    lowBuffersMB: low.buffers,
    samples: during.length,
  });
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
  // Read and dropped: the room sends what it sends to a player; a ping is answered.
  socket.addEventListener("message", (e) => {
    if (typeof e.data !== "string" || !e.data.startsWith('{"type":"ping"')) return;
    try {
      socket.send(JSON.stringify({ v: 1, type: "pong", id: JSON.parse(e.data).id }));
    } catch {}
  });
  socket.accept();
  sockets.push(socket);
};
const tick = async (matchId, n) => {
  const r = await mf.dispatchFetch(`https://runtime.test/internal/br/${matchId}/tick?n=${n}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  if (r.status !== 200) throw new Error(`tick ${r.status}: ${await r.text()}`);
  return r.json();
};

let failure = null;
try {
  await new Promise((r) => setTimeout(r, 200));
  await sample();
  report.baselineMB = samples.at(-1)?.used ?? null;
  const ids = Array.from({ length: ROOMS }, () => crypto.randomUUID());
  // As after a deploy: the first player's room, and a second asking while the island loads.
  let at = begin("cold-start");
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
  if (TICKS > 0) {
    at = begin("matches");
    let last = null;
    for (let done = 0; done < TICKS; done += 150)
      for (const id of ids) last = await tick(id, Math.min(150, TICKS - done));
    report.match = last;
    await end("matches", at);
  }
} catch (error) {
  failure = error;
}
sampling = false;
await sampler;
report.filesMB = fetched.reduce((n, f) => n + f.MB, 0);
report.files = fetched.map((f) => f.path);
report.peakMB = Math.max(0, ...report.stages.map((s) => s.peakMB));
report.committedMB = Math.max(0, ...report.stages.map((s) => s.committedMB));
report.lowMB = report.stages.at(-1)?.lowMB ?? null;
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
    `BR Worker in workerd (${ENTRY}): ${ROOMS} rooms, ${TICKS} ticks each, JS heap cap ${HEAP || "none"}. MB.`,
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
  if (report.match)
    console.log(`matches ended in phase ${report.match.phase}, tick ${report.match.tick}`);
  console.log(
    `highest sample ${f(report.peakMB).trim()} MB, held at the end about ${f(report.lowMB).trim()} MB` +
      (LIMIT ? `, limit ${LIMIT}` : ""),
  );
}
process.exit(LIMIT > 0 && report.peakMB > LIMIT ? 1 : 0);
