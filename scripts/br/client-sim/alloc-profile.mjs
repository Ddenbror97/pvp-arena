/**
 * Allocation profile (headless, memory and garbage collection audit 2026-12-09): the real
 * client against the in-page match, played as a late joiner (straight into the plane, the
 * flight while the island streams, the jump, the fastest descent, the landing, then a town on
 * foot), with V8's sampling heap profiler on over the whole of it. Every sampled allocation is
 * kept, the ones collected since as well, so the profile is the garbage as much as what is
 * held: who allocates, how much, and from which file (the client's own code, three.js, the
 * loaders, or the match the page runs in place of the server). Beside it the V8 heap and the
 * ArrayBuffers' backing stores a second, and every collection the trace saw (minor or major,
 * how long).
 *
 *   node scripts/br/client-sim/alloc-profile.mjs <outDir> [--tier=standard] [--plane=40]
 *     [--town=downtown] [--interval=16384] [--draw]
 *
 * Writes <outDir>/alloc.heapprofile (open in DevTools' Memory panel), alloc.json (the summary)
 * and gc.json, and prints the summary. Times here are the sandbox's, relative only.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const arg = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const ROOT = path.resolve(arg("root", path.resolve(HERE, "../../..")));
const outDir = path.resolve(
  process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "alloc-profile",
);
fs.mkdirSync(outDir, { recursive: true });
const TIER = arg("tier", "standard");
const PLANE_S = Number(arg("plane", 40));
const TOWN = arg("town", "downtown");
const INTERVAL = Number(arg("interval", 16384));
const DRAW = process.argv.includes("--draw");
// `--no-sample`: the collections alone (the sampling profiler keeps a weak handle a sample,
// which is work for every collection it watches).
const SAMPLE = !process.argv.includes("--no-sample");
// `--old`: only what reached the old generation (objects a minor collection freed are left out
// of the profile): the allocation that makes the major collections, not the short-lived garbage.
const OLD_ONLY = process.argv.includes("--old");
const SECTIONS = process.argv.includes("--sections");
// `--js-flags=...`: V8 flags for the page (e.g. --trace-gc, read from the browser's output
// with DEBUG=pw:browser).
const JS_FLAGS = arg("js-flags", "");
const exe = arg("chromium", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome");
const TOWNS = { downtown: [1300, 420], crossroads: [17, -1280], riverwood: [3152, 203] };

// `--hud`: the React HUD mounted over the client (client-sim/ui.tsx, as the perf lab and the
// game's page have it), not the bare client: the HUD's renders are the page's garbage too.
const HUD = process.argv.includes("--hud");
// (The HUD's imports a bare page has no use for, stood in for as the perf lab does,
// perf-lab/build.mjs: pictures as a transparent pixel, the site's server functions never
// answering, the server's own modules empty.)
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const NOTHING = `const hole = new Proxy(function () {}, {
  get: (_, k) => (k === "then" || k === "__esModule" ? undefined : hole),
  apply: () => hole,
  construct: () => hole,
});
module.exports = hole;`;
const NO_SERVER = `const never = () => new Promise(() => {});
const chain = () => {
  const call = new Proxy(function () {}, {
    get: (_, k) => (k === "then" ? undefined : () => call),
    apply: () => never(),
  });
  return call;
};
export const createServerFn = () => chain();
export const createMiddleware = () => chain();
export const createCsrfMiddleware = () => chain();
export const createStart = () => ({});
export const useServerFn = (fn) => fn;
export const createIsomorphicFn = () => {
  let client = () => undefined;
  const fn = (...args) => client(...args);
  fn.client = (f) => ((client = f), fn);
  fn.server = () => fn;
  return fn;
};`;
const hudStubs = {
  name: "hud-stubs",
  setup(b) {
    b.onResolve({ filter: /\.(webp|png|jpe?g|gif|avif|svg)$/ }, (args) =>
      args.kind === "import-statement" || args.kind === "dynamic-import"
        ? { path: args.path, namespace: "lab-picture" }
        : null,
    );
    b.onLoad({ filter: /.*/, namespace: "lab-picture" }, () => ({
      loader: "js",
      contents: `export default ${JSON.stringify(PIXEL)};`,
    }));
    b.onResolve({ filter: /^@tanstack\/react-start$/ }, (args) => ({
      path: args.path,
      namespace: "lab-no-server",
    }));
    b.onLoad({ filter: /.*/, namespace: "lab-no-server" }, () => ({
      loader: "js",
      contents: NO_SERVER,
    }));
    b.onResolve(
      { filter: /^(node:|#tanstack-|tanstack-start-manifest:|@tanstack\/react-start\/)/ },
      (args) => ({ path: args.path, namespace: "lab-nothing" }),
    );
    b.onLoad({ filter: /.*/, namespace: "lab-nothing" }, () => ({
      loader: "js",
      contents: NOTHING,
    }));
  },
};
const js = (
  await build({
    entryPoints: [
      path.join(ROOT, HUD ? "scripts/br/client-sim/ui.tsx" : "scripts/br/client-sim/entry.ts"),
    ],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    minify: false,
    keepNames: true,
    jsx: "automatic",
    loader: { ".css": "text" },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.DEV": "false",
    },
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
    ...(HUD ? { ignoreAnnotations: true } : {}),
    plugins: [
      ...(HUD ? [hudStubs] : []),
      {
        name: "alloc-profile",
        setup(b) {
          // `--sections`: the arena frame's own stretches (the perf lab's marks, build.mjs), each
          // charged with the heap it grew by: what of the frame's garbage each stretch makes.
          if (SECTIONS)
            b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]br-arena\.ts$/ }, (args) => {
              let src = fs.readFileSync(args.path, "utf8");
              const a = "  function frame(now: number) {\n";
              if (!src.includes(a)) throw new Error("frame anchor gone");
              src = src.replace(
                a,
                a + '    (globalThis as { __labMark?: (k: string) => void }).__labMark?.("<");\n',
              );
              src = src.replace(
                /\n(    )(drawOrder\.frame\(\);|vehiclesFx\?\.update\(now, carPose, dtMs, camera\.position, t\);|aircraftFx\?\.update\(plane3d, dtMs, camera\.position, now\);|others\.sort\(\(x, y\) => |rappelRopes\?\.begin\(\);|swimSplash\.update\(dtMs\);|bareSnipers\(me\);|rappelRopes\?\.end\(\);|liftFx\?\.update\(|nadeFx\.update\(solid\(\), server, now, camera\);|dropSmoke\.update\(smoking, server, camera\.position\);|nadePreview\.update\(|camera\.getWorldDirection\(listenAt\);|rappelSound\(-1, myRopeHeard\(\), null, body\.y\);|const \{ selectMs \} = island\.update\(camera\);|gpu\.begin\(\);|overlay\.frame\(\{)/g,
                (all, indent, stmt) =>
                  `\n${indent}(globalThis as { __labMark?: (k: string) => void }).__labMark?.(${JSON.stringify(stmt.slice(0, 18))});\n${indent}${stmt}`,
              );
              return { loader: "ts", contents: src };
            });
          b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]quality-tier\.ts$/ }, (args) => {
            const src = fs.readFileSync(args.path, "utf8");
            const a = "function detect(): BrTierInfo {";
            if (!src.includes(a)) throw new Error("quality-tier anchor gone");
            return {
              loader: "ts",
              contents: src.replace(
                a,
                `${a}\n  const forced = (globalThis as { __labTier?: BrTier }).__labTier;\n  if (forced) return { tier: forced, reason: "lab", gpu: "lab", probeMs: null };`,
              ),
            };
          });
        },
      },
    ],
  })
).outputFiles[0].text;
// (Kept beside the results: the profile's lines are this bundle's.)
fs.writeFileSync(path.join(outDir, "sim.js"), js);
// Bundle line → source file (esbuild's `// src/...` markers), for the profile's call frames.
const fileAt = (() => {
  const marks = [];
  js.split("\n").forEach((l, i) => {
    const m = /^\/\/ ((?:src|node_modules|scripts)\/\S+)$/.exec(l);
    if (m) marks.push([i, m[1]]);
  });
  return (line) => {
    let lo = 0,
      hi = marks.length - 1,
      at = "(bundle)";
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (marks[mid][0] <= line) {
        at = marks[mid][1];
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return at;
  };
})();
// The tactical map's worker, served beside the bundle as the site serves it (without it the
// client falls back to rasterising the 4096 px map on the main thread, which is not a player's
// page: 70 % of the first profile's allocation was that fallback).
const workerJs = (
  await build({
    entryPoints: [path.join(ROOT, "src/lib/fps/br/tactical-map.worker.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    logLevel: "error",
  })
).outputFiles[0].text;
const html = `<!doctype html><meta charset=utf-8><title>Alloc profile</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}</style><script>window.__labTier=${JSON.stringify(TIER)};window.__brAssumeLock=true</script>${HUD ? "<div id=hud></div>" : ""}<script type=module src='sim.js'></script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/tactical-map.worker.ts")
    return res.writeHead(200, { "content-type": "text/javascript" }).end(workerJs);
  if (url === "/") return res.end(html);
  if (url === "/sim.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = path.join(ROOT, "public", url);
  if (!file.startsWith(path.join(ROOT, "public")) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: exe,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--enable-precise-memory-info",
    ...(JS_FLAGS ? [`--js-flags=${JS_FLAGS}`] : []),
  ],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
if (SECTIONS)
  await page.addInitScript(() => {
    // The heap at each mark: what it grew by since the mark before is charged to the stretch that
    // mark ends ("<": the frame's start, so the stretch before it is everything between frames).
    // A fall (a collection) is left out.
    const sec = (window.__sections = { bytes: {}, n: {}, frames: 0, on: false });
    let last = 0,
      lastKey = "between frames";
    window.__labMark = (k) => {
      const now = performance.memory.usedJSHeapSize;
      if (sec.on && last && now >= last) {
        sec.bytes[lastKey] = (sec.bytes[lastKey] ?? 0) + (now - last);
        sec.n[lastKey] = (sec.n[lastKey] ?? 0) + 1;
      }
      if (k === "<") sec.frames++;
      last = now;
      lastKey = k === "<" ? "frame start" : `before ${k}`;
      if (k === "<") lastKey = "frame start";
    };
  });
// Frames drawn (animation frames), to put the allocation per frame beside the laptop's.
await page.addInitScript(() => {
  window.__frames = 0;
  const tick = () => {
    window.__frames++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
// `--ab`: the memory outside V8's heap, by where it is made: every ArrayBuffer and typed array
// made with its own storage (a view of an existing buffer is not counted), the buffers fetch
// and blobs hand back, copies (slice, map, filter, from), canvas pixels read back and decoded
// pictures (createImageBitmap). An allocation of 64 kB or more is always attributed (its stack);
// a smaller one with a chance of its size in 64 kB, weighted as 64 kB (the sampling profiler's
// way). On only between `__abOn(true)` and `__abOn(false)`.
const AB = process.argv.includes("--ab");
if (AB)
  await page.addInitScript(() => {
    const rec = { total: 0, n: 0, sites: new Map(), byKind: {} };
    let on = false;
    window.__abRec = rec;
    window.__abOn = (v) => (on = v);
    const SAMPLE = 64 * 1024;
    Error.stackTraceLimit = 14;
    const note = (bytes, kind) => {
      if (!on || !(bytes > 0)) return;
      rec.total += bytes;
      rec.n++;
      rec.byKind[kind] = (rec.byKind[kind] ?? 0) + bytes;
      if (bytes >= SAMPLE || Math.random() < bytes / SAMPLE) {
        const w = Math.max(bytes, SAMPLE);
        const stack = (new Error().stack || "")
          .split("\n")
          .slice(3, 14)
          .map((x) => x.trim())
          .join(" | ");
        const k = `${kind} @ ${stack}`;
        const e = rec.sites.get(k);
        if (e) {
          e.w += w;
          e.n++;
        } else rec.sites.set(k, { w, n: 1 });
      }
    };
    window.__abNote = note;
    const names = [
      "Int8Array",
      "Uint8Array",
      "Uint8ClampedArray",
      "Int16Array",
      "Uint16Array",
      "Int32Array",
      "Uint32Array",
      "Float32Array",
      "Float64Array",
      "BigInt64Array",
      "BigUint64Array",
    ];
    const RAB = ArrayBuffer;
    // Subclasses in the globals' place, not proxies: code that tests `array.constructor ===
    // Float32Array` (three's denormalize) still matches, as every array the page makes with
    // `new` or a copy (slice, map, from: the species) is made by the subclass and counted there.
    for (const name of names) {
      const R = window[name];
      if (!R) continue;
      const C = class extends R {
        constructor(...args) {
          const a0 = args[0];
          if (typeof a0 === "number") note(a0 * R.BYTES_PER_ELEMENT, name);
          else if (
            a0 &&
            typeof a0 === "object" &&
            !(a0 instanceof RAB) &&
            !(typeof SharedArrayBuffer !== "undefined" && a0 instanceof SharedArrayBuffer)
          )
            note((a0.length ?? 0) * R.BYTES_PER_ELEMENT, `${name} (copy)`);
          super(...args);
        }
      };
      Object.defineProperty(C, "name", { value: name });
      // (An array the browser made, a worker's or a decoder's, is still `instanceof` it.)
      Object.defineProperty(C, Symbol.hasInstance, { value: (x) => x instanceof R });
      window[name] = C;
    }
    window.ArrayBuffer = class extends RAB {
      constructor(...args) {
        note(Number(args[0]) || 0, "ArrayBuffer");
        super(...args);
      }
    };
    Object.defineProperty(window.ArrayBuffer, "name", { value: "ArrayBuffer" });
    Object.defineProperty(window.ArrayBuffer, Symbol.hasInstance, {
      value: (x) => x instanceof RAB,
    });
    window.ArrayBuffer.isView = RAB.isView;
    const wrap = (proto, key, size, kind) => {
      const f = proto[key];
      if (typeof f !== "function") return;
      proto[key] = function (...args) {
        const r = f.apply(this, args);
        if (r && typeof r.then === "function")
          return r.then((v) => {
            note(size(v, this, args), kind);
            return v;
          });
        note(size(r, this, args), kind);
        return r;
      };
    };
    // (Copies by slice, map, filter and from are made through the species: the subclasses.)
    wrap(Response.prototype, "arrayBuffer", (r) => r?.byteLength ?? 0, "fetch arrayBuffer");
    wrap(Blob.prototype, "arrayBuffer", (r) => r?.byteLength ?? 0, "blob arrayBuffer");
    wrap(TextEncoder.prototype, "encode", (r) => r?.byteLength ?? 0, "text encode");
    wrap(
      CanvasRenderingContext2D.prototype,
      "getImageData",
      (r) => r?.data?.byteLength ?? 0,
      "getImageData",
    );
    wrap(
      CanvasRenderingContext2D.prototype,
      "createImageData",
      (r) => r?.data?.byteLength ?? 0,
      "createImageData",
    );
    if (window.OffscreenCanvasRenderingContext2D) {
      wrap(
        OffscreenCanvasRenderingContext2D.prototype,
        "getImageData",
        (r) => r?.data?.byteLength ?? 0,
        "getImageData",
      );
    }
    const cib = window.createImageBitmap;
    window.createImageBitmap = function (...args) {
      return cib.apply(this, args).then((b) => {
        note(b.width * b.height * 4, "createImageBitmap (decoded)");
        return b;
      });
    };
  });
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
await page.addInitScript((draw) => {
  // The draws skipped (the software GPU would take seconds a frame); everything up to them as
  // it would be, the uploads included.
  if (!draw) {
    const gl = WebGL2RenderingContext.prototype;
    for (const name of [
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
      "drawRangeElements",
    ]) {
      const real = gl[name];
      gl[name] = function (...args) {
        if (!window.__draw) return undefined;
        return real.apply(this, args);
      };
    }
  }
}, DRAW);
await page.goto(`http://127.0.0.1:${server.address().port}/?immortal=1`, {
  waitUntil: "domcontentloaded",
  timeout: 120000,
});
const t0 = Date.now();
await page.waitForFunction(() => window.sim, null, { timeout: 240000 });
await page.evaluate(() => window.sim.ready);
const readyS = (Date.now() - t0) / 1000;
console.log(`-- ready in ${readyS.toFixed(1)} s`);
await page.mouse.click(480, 270);

const cdp = await page.context().newCDPSession(page);
await cdp.send("HeapProfiler.enable");
// The collections, from the trace (V8's own events: a scavenge or a mark-compact and how long).
const gcEvents = [];
cdp.on("Tracing.dataCollected", ({ value }) => {
  for (const e of value) {
    if (e.ph !== "X" && e.ph !== "B") continue;
    if (!/^(MinorGC|MajorGC|V8\.GC|BlinkGC|CppGC)/.test(e.name)) continue;
    gcEvents.push({
      name: e.name,
      ts: e.ts,
      dur: (e.dur ?? 0) / 1000,
      tid: e.tid,
      args: e.args ?? null,
    });
  }
});
const traced = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
await cdp.send("Tracing.start", {
  traceConfig: {
    includedCategories: ["v8", "devtools.timeline", "disabled-by-default-v8.gc"],
    recordMode: "recordContinuously",
  },
  transferMode: "ReportEvents",
});
if (SAMPLE)
  await cdp.send("HeapProfiler.startSampling", {
    samplingInterval: INTERVAL,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: !OLD_ONLY,
  });
if (AB) await page.evaluate(() => window.__abOn(true));
if (SECTIONS) await page.evaluate(() => (window.__sections.on = true));
// The heap a second: V8's own, and the ArrayBuffers' backing stores (outside it).
const heapLine = [];
let stage = "ready";
const heapTimer = setInterval(async () => {
  try {
    const u = await cdp.send("Runtime.getHeapUsage");
    // What the page's performance.memory reads (V8's heap plus all external memory V8 is told
    // of: ArrayBuffers and what the browser reports, decoded pictures and canvases among it).
    const pm = await page
      .evaluate(() => performance.memory?.usedJSHeapSize ?? null)
      .catch(() => null);
    heapLine.push([
      +((Date.now() - t0) / 1000).toFixed(0),
      stage,
      +(u.usedSize / 1048576).toFixed(1),
      +(u.totalSize / 1048576).toFixed(1),
      u.backingStorageSize !== undefined ? +(u.backingStorageSize / 1048576).toFixed(1) : null,
      u.embedderHeapUsedSize !== undefined ? +(u.embedderHeapUsedSize / 1048576).toFixed(1) : null,
      pm !== null ? +(pm / 1048576).toFixed(1) : null,
    ]);
  } catch {
    // (The page busy: the next second.)
  }
}, 1000);
const stages = [];
const mark = async (name) => {
  const frames = await page.evaluate(() => window.__frames).catch(() => null);
  if (stages.length) stages[stages.length - 1].push(frames);
  stage = name;
  stages.push([name, +((Date.now() - t0) / 1000).toFixed(1)]);
  console.log(`-- ${name} at ${((Date.now() - t0) / 1000).toFixed(1)} s`);
};
const phase = () =>
  page.evaluate(() => window.sim.internals().state.seats[window.sim.internals().me].body.phase);
const until = async (test, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

// The late joiner: into the plane at once.
await mark("takeoff");
await page.evaluate(async () => {
  const { state } = window.sim.internals();
  for (let i = 0; i < 400 && state.phase !== "plane"; i++) {
    window.sim.takeOff();
    await new Promise((r) => setTimeout(r, 50));
  }
});
await until(async () => (await phase()) === "plane", 60000);
await mark("plane");
await new Promise((r) => setTimeout(r, PLANE_S * 1000));
// Out of the door, the canopy dived (Q) all the way down.
await mark("jump");
// (Keys as the lab presses them: events on the window, which is where the client listens.)
const key = (code, down) =>
  page.evaluate(
    ({ code, down }) =>
      dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, bubbles: true })),
    { code, down },
  );
for (let i = 0; i < 40 && (await phase()) === "plane"; i++) {
  await key("Space", true);
  await new Promise((r) => setTimeout(r, 400));
  await key("Space", false);
  await until(async () => (await phase()) !== "plane", 1500);
}
await until(async () => (await phase()) === "parachute", 8000);
console.log(`-- phase after the jump: ${await phase()}`);
await key("KeyQ", true);
await mark("descent");
await until(async () => !["plane", "freefall", "parachute"].includes(await phase()), 180000);
await key("KeyQ", false);
console.log(`-- phase at the end of the descent: ${await phase()}`);
await mark("landed");
await new Promise((r) => setTimeout(r, 15000));
// On foot into a town while the rest streams.
const [tx, tz] = TOWNS[TOWN] ?? TOWNS.downtown;
await page.evaluate(({ tx, tz }) => window.sim.place(tx, tz), { tx, tz });
await mark("town");
await page.evaluate(async () => {
  for (let i = 0; i < 60; i++) {
    window.sim.face((i / 60) * Math.PI * 2, -0.04);
    await new Promise((r) => setTimeout(r, 250));
  }
});
await mark("end");
clearInterval(heapTimer);

const { profile } = SAMPLE
  ? await cdp.send("HeapProfiler.stopSampling")
  : { profile: { head: { id: 0, callFrame: {}, children: [] }, samples: [] } };
await cdp.send("Tracing.end");
await traced;
fs.writeFileSync(path.join(outDir, "alloc.heapprofile"), JSON.stringify(profile));
if (SECTIONS) {
  const sec = await page.evaluate(() => window.__sections);
  const rows = Object.entries(sec.bytes)
    .map(([k, b]) => [k, +(b / 1024 / Math.max(1, sec.frames)).toFixed(1), sec.n[k]])
    .sort((a, b) => b[1] - a[1]);
  fs.writeFileSync(
    path.join(outDir, "sections.json"),
    JSON.stringify({ frames: sec.frames, kBPerFrame: rows }, null, 1),
  );
  console.log("SECTIONS (kB a frame)", JSON.stringify(rows));
}
// The memory outside the heap, by site: each stack's frames turned into file and function.
let external = null;
if (AB) {
  const raw = await page.evaluate(() => {
    window.__abOn(false);
    const r = window.__abRec;
    return {
      total: r.total,
      n: r.n,
      byKind: r.byKind,
      sites: [...r.sites].map(([k, v]) => [k, v.w, v.n]),
    };
  });
  const frameName = (fr) => {
    // "at fn (http://127.0.0.1:port/sim.js:LINE:COL)" or "at http://.../sim.js:LINE:COL"
    const m = /^at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/.exec(fr);
    if (!m) return fr;
    const [, fn, url, line] = m;
    const file = url.endsWith("sim.js") ? fileAt(Number(line) - 1) : url;
    return `${fn || "(anon)"} ${file.replace(/^.*?(src|node_modules|scripts)\//, "$1/")}`;
  };
  const bySite = new Map(),
    byFileX = new Map(),
    byFirstClient = new Map();
  for (const [k, w, n] of raw.sites) {
    const [kind, stack = ""] = k.split(" @ ");
    const frames = stack.split(" | ").filter(Boolean).map(frameName);
    const site = `${kind} @ ${frames.slice(0, 4).join(" < ")}`;
    bySite.set(site, (bySite.get(site) ?? 0) + w);
    const f0 = frames[0]?.split(" ").slice(1).join(" ") ?? "?";
    byFileX.set(f0, (byFileX.get(f0) ?? 0) + w);
    // The first frame in the game's own code (src/), for allocations made inside three.js or a loader.
    const own = frames.find((x) => / src\//.test(x)) ?? frames[0] ?? "?";
    byFirstClient.set(own, (byFirstClient.get(own) ?? 0) + w);
  }
  const topX = (m, n) =>
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => [+(v / 1048576).toFixed(1), k]);
  external = {
    totalMB: +(raw.total / 1048576).toFixed(1),
    count: raw.n,
    byKindMB: Object.fromEntries(
      Object.entries(raw.byKind)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => [k, +(v / 1048576).toFixed(1)]),
    ),
    byFile: topX(byFileX, 25),
    byOwnCode: topX(byFirstClient, 30),
    bySite: topX(bySite, 40),
  };
  fs.writeFileSync(path.join(outDir, "external.json"), JSON.stringify(external, null, 1));
}

// Bytes by function (self) and by file, from every sample.
const nodes = new Map();
const walk = (n, parent) => {
  nodes.set(n.id, { n, parent });
  for (const c of n.children ?? []) walk(c, n.id);
};
walk(profile.head, null);
const bySelf = new Map(),
  byFile = new Map(),
  byOwner = new Map();
const owner = (file) =>
  /node_modules\/three\/examples|node_modules\/three\/addons/.test(file)
    ? "three addons (loaders, utils)"
    : /node_modules\/three\//.test(file)
      ? "three"
      : /node_modules\/react|node_modules\/scheduler/.test(file)
        ? "React"
        : /node_modules\//.test(file)
          ? "other packages"
          : /scripts\/br\/client-sim/.test(file)
            ? "harness (fake socket)"
            : /src\/lib\/fps\/br\/(match|server|bots?|bot-|ruleset|actions|drop|loot\.ts|vehicles\.ts|static-world|island\.ts|collision|world\.ts)/.test(
                  file,
                )
              ? "shared simulation (the match in the page; the client's prediction too)"
              : "client";
let total = 0;
const sizeOf = new Map();
for (const s of profile.samples ?? []) sizeOf.set(s.nodeId, (sizeOf.get(s.nodeId) ?? 0) + s.size);
for (const [id, { n }] of nodes) {
  const size = sizeOf.get(id) ?? 0;
  if (!size) continue;
  total += size;
  const f = n.callFrame;
  const file = f.url && f.url.endsWith("sim.js") ? fileAt(f.lineNumber) : f.url || "(native)";
  const fn = `${f.functionName || "(anon)"} ${file.replace(/^.*?(src|node_modules|scripts)\//, "$1/")}:${f.lineNumber + 1}`;
  bySelf.set(fn, (bySelf.get(fn) ?? 0) + size);
  byFile.set(file, (byFile.get(file) ?? 0) + size);
  const o = owner(file);
  byOwner.set(o, (byOwner.get(o) ?? 0) + size);
}
const mb = (b) => +(b / 1048576).toFixed(1);
const top = (m, n) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => [mb(v), k]);
// The collections: how many, how long, the longest, by kind.
const gc = { minor: [], major: [] };
for (const e of gcEvents) {
  if (/Scavenge|MinorGC|SCAVENGER/i.test(e.name)) gc.minor.push(e.dur);
  else if (/MajorGC|MARK_COMPACTOR|FinalizeMC|MC_/i.test(e.name)) gc.major.push(e.dur);
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
const seconds = (Date.now() - t0) / 1000 - readyS;
const summary = {
  tier: TIER,
  readyS,
  stages,
  sampledMB: mb(total),
  sampledMBPerSecond: +(mb(total) / seconds).toFixed(1),
  byOwner: top(byOwner, 12),
  byFile: top(byFile, 30),
  byFunction: top(bySelf, 50),
  gc: {
    minor: {
      n: gc.minor.length,
      ms: +sum(gc.minor).toFixed(1),
      max: +Math.max(0, ...gc.minor).toFixed(1),
    },
    major: {
      n: gc.major.length,
      ms: +sum(gc.major).toFixed(1),
      max: +Math.max(0, ...gc.major).toFixed(1),
    },
    names: [...new Set(gcEvents.map((e) => e.name))],
  },
  heapLine,
};
fs.writeFileSync(path.join(outDir, "alloc.json"), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(outDir, "gc.json"), JSON.stringify(gcEvents));
console.log(
  JSON.stringify(
    { ...summary, heapLine: undefined, byFunction: summary.byFunction.slice(0, 30) },
    null,
    1,
  ),
);
await browser.close();
server.close();
