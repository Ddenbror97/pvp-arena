/**
 * What a match costs the match server after its last real player leaves (lifecycle audit,
 * 2026-12-09). The real Worker bundle (workers/fps/index.ts: 1v1, 5v5 and battle royale rooms)
 * runs in workerd through Miniflare. One player joins a match of the chosen mode, plays it for a
 * while (the 1v1 practice bot, the 5v5's nine bots, the battle royale's 99 bots on the ground),
 * then closes their socket. From then on the script samples the workerd process's CPU time
 * (Linux /proc) and the isolate's heap (the inspector) every second, and reports how much CPU the
 * abandoned match still used and when it stopped.
 *
 *   node scripts/fps/lifecycle/measure.mjs --mode=br|bomb|practice [--after=150] [--json]
 *
 *   --mode    br: battle royale (run to the ground game through the test tick hook first);
 *             bomb: 5v5 practice; practice: 1v1 against the practice bot
 *   --after   seconds watched after the player leaves (default 150)
 *   --play    seconds the player stays connected before leaving (default 15)
 *   --back    seconds after leaving at which the player comes back (0: never; default 0)
 *
 * The CPU is the whole workerd process (every room, the runtime itself): a room that keeps
 * ticking shows as a steady share of a core; a stopped one as the runtime's idle few tenths of
 * a percent. The battle royale's island files must be baked (node scripts/br/bake-server-world.mjs).
 */
import { build } from "esbuild";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const MODE = arg("mode", "br");
const AFTER_S = Number(arg("after", 150));
const PLAY_S = Number(arg("play", 15));
const BACK_S = Number(arg("back", 0));
const JSON_OUT = process.argv.includes("--json");
if (!["br", "bomb", "practice"].includes(MODE)) throw new Error(`unknown --mode=${MODE}`);
const MB = 1024 * 1024;
const secret = "isolated-lifecycle-probe-".repeat(3);
const origin = "https://casino.test";
const publicDir = path.join(ROOT, "public");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(path.join(ROOT, ".wrangler/lifecycle"), { recursive: true });
const helperPath = path.join(ROOT, ".wrangler/lifecycle/helper.mjs");
writeFileSync(
  helperPath,
  (
    await build({
      stdin: {
        contents: `export { signAdmission } from "./src/lib/fps/ticket";
export { BR_RULESET_VERSION } from "./src/lib/fps/br/ruleset";
export { WORLD_ASSETS } from "./src/lib/fps/br/world";
export { PRACTICE_BOT_ID } from "./src/lib/fps/practice";`,
        resolveDir: ROOT,
        sourcefile: "lifecycle-helper.ts",
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      logLevel: "error",
    })
  ).outputFiles[0].text,
);
const { signAdmission, BR_RULESET_VERSION, WORLD_ASSETS, PRACTICE_BOT_ID } = await import(
  pathToFileURL(helperPath).href
);

/** Database calls the rooms made, by RPC name, with the second they came (after the leave). */
const calls = [];
let leftAt = 0;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: (
      await build({
        entryPoints: [path.join(ROOT, "workers/fps/index.ts")],
        bundle: true,
        write: false,
        format: "esm",
        platform: "node",
        target: "es2022",
        logLevel: "error",
      })
    ).outputFiles[0].text,
    compatibilityDate: "2026-10-26",
    compatibilityFlags: ["nodejs_compat"],
    inspectorPort: 0,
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
      // The battle royale's tick hook only (to reach the ground game quickly); production's own
      // timings otherwise (no BR_TEST_EMPTY_ROOM_MS, no zone scale).
      BR_TEST_HOOKS: "1",
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      if (url.origin === origin && url.pathname.startsWith("/fps/br/")) {
        const file = path.join(publicDir, url.pathname);
        if (!file.startsWith(publicDir) || !existsSync(file))
          return new Response("no", { status: 404 });
        return new Response(readFileSync(file));
      }
      const rpc = url.pathname.split("/").at(-1);
      const body = await request.json().catch(() => ({}));
      calls.push({ rpc, at: leftAt ? +((Date.now() - leftAt) / 1000).toFixed(1) : null });
      const asked = body?.p_sessions ?? [];
      if (asked.length)
        return Response.json(
          asked.map((s) => ({ sessionId: s.session_id, userId: s.user_id, active: true })),
        );
      return Response.json({ ok: true });
    },
  }),
);
await mf.ready;
await mf.dispatchFetch("https://runtime.test/health");

// ---- the workerd process, for its CPU time
const children = (pid) =>
  readdirSync("/proc")
    .filter((d) => /^\d+$/.test(d))
    .flatMap((d) => {
      try {
        const stat = readFileSync(`/proc/${d}/stat`, "utf8");
        const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        return Number(fields[1]) === pid ? [Number(d)] : [];
      } catch {
        return [];
      }
    });
const workerd = (() => {
  const queue = [process.pid];
  while (queue.length) {
    const pid = queue.shift();
    for (const child of children(pid)) {
      const comm = readFileSync(`/proc/${child}/comm`, "utf8").trim();
      if (comm === "workerd") return child;
      queue.push(child);
    }
  }
  throw new Error("workerd process not found");
})();
const TICKS_PER_S = 100; // sysconf(_SC_CLK_TCK) on Linux
const cpuSeconds = () => {
  const stat = readFileSync(`/proc/${workerd}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  // utime and stime are fields 14 and 15 (1-based) of the whole line: 11 and 12 here.
  return (Number(fields[11]) + Number(fields[12])) / TICKS_PER_S;
};

// ---- the inspector, for the isolate's heap
const inspectorUrl = await mf.getInspectorURL();
const targets = await (await fetch(`http://${inspectorUrl.host}/json`)).json();
const target = targets.find((t) => /user/.test(t.id ?? "")) ?? targets[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => ((ws.onopen = ok), (ws.onerror = bad)));
let nextId = 0;
const waiting = new Map();
const logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.consoleAPICalled") {
    const text = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    if (text.startsWith("{")) logs.push({ at: leftAt ? (Date.now() - leftAt) / 1000 : null, text });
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
const heapMB = async () => {
  const u = await cdp("Runtime.getHeapUsage");
  return u?.usedSize === undefined
    ? null
    : +((u.usedSize + (u.backingStorageSize ?? 0)) / MB).toFixed(2);
};
/** After two full collections (the runtime serves them only while the isolate has work). */
const retainedMB = async () => {
  let busy = true;
  const keepBusy = (async () => {
    while (busy) {
      await mf.dispatchFetch("https://runtime.test/health").catch(() => {});
      await pause(20);
    }
  })();
  await cdp("HeapProfiler.enable");
  await cdp("HeapProfiler.collectGarbage");
  await cdp("HeapProfiler.collectGarbage");
  const mb = await heapMB();
  busy = false;
  await keepBusy;
  return mb;
};

// ---- one player, as the site admits them
const sub = crypto.randomUUID();
const ticketFor = (aud, matchId) =>
  signAdmission(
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
      name: "Probe",
    },
    secret,
  );
const answerPings = (socket, frames) => {
  socket.addEventListener("message", (e) => {
    const frame = JSON.parse(String(e.data));
    frames.push(frame.type);
    if (frame.type === "ping" && socket.readyState === 1)
      socket.send(JSON.stringify({ v: 1, type: "pong", id: frame.id }));
  });
  socket.accept();
};
const post = (url, body) =>
  mf.dispatchFetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

let matchId;
const connectPlayer = async () => {
  const frames = [];
  let response;
  if (MODE === "br") {
    const t = await ticketFor("fps-br", matchId);
    response = await mf.dispatchFetch(
      `https://runtime.test/br/${matchId}/socket?worldRevision=${WORLD_ASSETS.revision}&rulesVersion=${BR_RULESET_VERSION}&ticket=${t}`,
      { headers: { Upgrade: "websocket", Origin: origin } },
    );
  } else if (MODE === "bomb") {
    const t = await ticketFor("fps-bomb", matchId);
    response = await mf.dispatchFetch(`https://runtime.test/bomb/${matchId}/socket?ticket=${t}`, {
      headers: { Upgrade: "websocket", Origin: origin },
    });
  } else {
    const t = await ticketFor("fps-duel", matchId);
    response = await mf.dispatchFetch(
      `https://runtime.test/matches/${matchId}/socket?ticket=${t}`,
      {
        headers: { Upgrade: "websocket", Origin: origin },
      },
    );
  }
  if (response.status !== 101)
    throw new Error(`socket ${response.status}: ${await response.text()}`);
  const socket = response.webSocket;
  answerPings(socket, frames);
  if (MODE === "practice") socket.send(JSON.stringify({ v: 1, type: "ready", combatVersion: 2 }));
  return { socket, frames };
};

const report = { mode: MODE, playS: PLAY_S, afterS: AFTER_S, backS: BACK_S };
const series = [];
const watch = async (seconds, label) => {
  let last = cpuSeconds();
  for (let s = 0; s < seconds; s++) {
    await pause(1000);
    const now = cpuSeconds();
    series.push({ label, s, cpuPct: +((now - last) * 100).toFixed(1), heapMB: await heapMB() });
    last = now;
  }
};

await watch(5, "idle");
report.idleCpuPct = +(series.reduce((a, b) => a + b.cpuPct, 0) / series.length).toFixed(2);

if (MODE === "br") {
  const joined = await post("https://runtime.test/internal/br/join", { sub });
  matchId = (await joined.json()).matchId;
} else if (MODE === "bomb") {
  matchId = (await (await post("https://runtime.test/internal/bomb/join")).json()).matchId;
} else {
  matchId = crypto.randomUUID();
  const config = await post(`https://runtime.test/internal/matches/${matchId}`, {
    id: matchId,
    creator_id: sub,
    opponent_id: PRACTICE_BOT_ID,
    best_of: 13,
    stake: 0,
    private: true,
    practice: true,
    expiresAt: Date.now() + 20 * 60_000,
    map_id: "dustfront",
  });
  if (config.status !== 200) throw new Error(`practice config ${config.status}`);
}
let player = await connectPlayer();
if (MODE === "br") {
  // To the ground game: the countdown and the flight through the tick hook, then some looting.
  const ticks = async (n) =>
    (await post(`https://runtime.test/internal/br/${matchId}/tick?n=${n}`)).json();
  let state = await ticks(300);
  while (
    state.phase === "waiting" ||
    state.phase === "starting" ||
    state.aboard > 0 ||
    state.airborne > 0
  )
    state = await ticks(300);
  for (let i = 0; i < 6; i++) state = await ticks(300);
  report.brStateAtLeave = state;
}
await watch(PLAY_S, "playing");
const playing = series.filter((x) => x.label === "playing");
report.playingCpuPct = +(playing.reduce((a, b) => a + b.cpuPct, 0) / playing.length).toFixed(1);

// ---- the last player leaves
const cpuAtLeave = cpuSeconds();
leftAt = Date.now();
player.socket.close(1000, "Left");
if (BACK_S > 0) {
  await watch(BACK_S, "away");
  player = await connectPlayer();
  report.backFrames = await (async () => {
    await pause(3000);
    return player.frames.slice(0, 6);
  })();
  await watch(Math.max(0, AFTER_S - BACK_S - 3), "back");
} else await watch(AFTER_S, "left");
report.cpuSecondsAfterLeave = +(cpuSeconds() - cpuAtLeave).toFixed(2);
const after = series.filter((x) => x.label === "left");
// The room counts as stopped once the process stays at the idle level (plus a margin) to the end.
const quiet = report.idleCpuPct + 1.5;
let stoppedAt = 0;
for (let i = after.length - 1; i >= 0; i--)
  if (after[i].cpuPct > quiet) {
    stoppedAt = i + 1;
    break;
  }
report.busyForS = BACK_S > 0 ? undefined : stoppedAt;
report.meanCpuPctFirst60s = +(
  after.slice(0, 60).reduce((a, b) => a + b.cpuPct, 0) / Math.max(1, Math.min(60, after.length))
).toFixed(1);
report.retainedMBAtEnd = await retainedMB();
// Database calls by name: while playing, and after the leave (with the last one's second).
report.databaseCalls = {};
for (const c of calls) {
  const row = (report.databaseCalls[c.rpc] ??= { whilePlaying: 0, afterLeave: 0, lastAtS: null });
  if (c.at === null) row.whilePlaying++;
  else {
    row.afterLeave++;
    row.lastAtS = c.at;
  }
}
report.roomLogs = logs
  .filter((l) => /fps_room_stats|settled|abandon|closed|freeze|resum/i.test(l.text))
  .slice(-12);
report.series = series.map((x) => [x.label, x.s, x.cpuPct, x.heapMB]);
if (JSON_OUT) console.log(JSON.stringify(report));
else {
  const { series: _, ...rest } = report;
  console.log(JSON.stringify(rest, null, 2));
  console.log("after leave, CPU % per second:", after.map((x) => x.cpuPct).join(" "));
}
try {
  player.socket.close();
} catch {
  // Closed already.
}
ws.close();
await mf.dispose();
