/**
 * Render profile (headless, final rendering audit 2026-12-08): the real client standing at a
 * place, the view turned a full circle over `--frames` frames on the lab's own clock, sampled by
 * the browser's CPU profiler. What the frame's script is made of, by function and by the
 * three.js render's own parts: CPU only (the GPU is the software one here; only the main thread
 * is measured). Frame times here are this machine's, relative only.
 *
 *   node scripts/br/client-sim/render-profile.mjs <outDir> [--places=downtown,crossroads]
 *     [--frames=240] [--tier=standard] [--root=<repo>] [--settle=20000]
 *
 * Writes <outDir>/<place>.cpuprofile (open in DevTools) and <place>.json (the summary), and
 * prints the summary: self time by function, inclusive time of the render's parts, draws.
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
  process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "render-profile",
);
fs.mkdirSync(outDir, { recursive: true });
const FRAMES = Number(arg("frames", 240));
const SETTLE = Number(arg("settle", 20000));
const TIER = arg("tier", "standard");
// `--churn`: also count, per frame, the draws whose material had its program looked up again
// (three's setProgram → getProgram: a material drawn under two light setups, tone mappings or
// instancing modes in one frame pays that on every switch), by material and by the reason.
const CHURN = process.argv.includes("--churn");
const exe = arg("chromium", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome");
const PLACES = {
  downtown: [1300, 420],
  crossroads: [17, -1280],
  riverwood: [3152, 203],
  millhaven: [-2415, -1856],
  northstar: [-3229, -3568],
  forest: [-1500, 800],
  airfield: [2600, -1600],
};
const places = arg("places", "downtown,crossroads,riverwood").split(",");

const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/client-sim/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    minify: false,
    keepNames: true,
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
    plugins: [
      {
        name: "render-profile",
        setup(b) {
          // The tier as asked (as the perf lab's `__labTier`).
          if (CHURN)
            b.onLoad({ filter: /three[\\/]build[\\/]three\.module\.js$/ }, (args) => {
              const src = fs.readFileSync(args.path, "utf8");
              const a = "\t\t\tif ( needsProgramChange === true ) {\n";
              if (!src.includes(a)) throw new Error("three setProgram anchor gone");
              return {
                loader: "js",
                contents: src.replace(
                  a,
                  `${a}\t\t\t\tglobalThis.__churn?.( material, object, materialProperties, lights.state.version, toneMapping, scene );\n`,
                ),
              };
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
const html = `<!doctype html><meta charset=utf-8><title>Render profile</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}</style><script>window.__labTier=${JSON.stringify(TIER)}</script><script type=module src='sim.js'></script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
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
  ],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
await page.addInitScript(() => {
  // The draws themselves skipped (the software GPU would take seconds a frame and the page
  // would wait on it): three does everything else as it would, up to the draw call.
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
  // The lab's clock: frames exactly 1000 / fps apart, the match pumped once a frame.
  const realNow = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  let virtual = null,
    stepMs = 1000 / 60,
    queue = [],
    waits = [];
  performance.now = () => virtual ?? realNow();
  window.__frameMs = [];
  window.requestAnimationFrame = (f) => {
    if (virtual === null) return realRaf(f);
    queue.push(f);
    return 0;
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    virtual += stepMs;
    window.__clock.each?.(virtual);
    window.sim.pump();
    const run = queue;
    queue = [];
    const a = realNow();
    for (const f of run) f(virtual);
    if (window.__timing) window.__frameMs.push(realNow() - a);
    window.__clock.after?.();
    if (waits.length) {
      const due = waits.filter((w) => w.at <= virtual);
      waits = waits.filter((w) => w.at > virtual);
      for (const w of due) w.done();
    }
    setTimeout(() => channel.port2.postMessage(0), 0);
  };
  window.__clock = {
    start(fps) {
      stepMs = 1000 / fps;
      if (virtual === null) {
        virtual = realNow();
        channel.port2.postMessage(0);
      }
    },
    wait: (ms) =>
      virtual === null
        ? new Promise((r) => setTimeout(r, ms))
        : new Promise((done) => waits.push({ at: virtual + ms, done })),
  };
});
await page.goto(`http://127.0.0.1:${server.address().port}/?immortal=1`, {
  waitUntil: "domcontentloaded",
  timeout: 120000,
});
await page.waitForFunction(() => window.sim, null, { timeout: 240000 });
await page.evaluate(() => window.sim.ready);
console.log("-- ready");
await page.mouse.click(480, 270);
await page.evaluate(async () => {
  const sim = window.sim;
  const I = sim.internals();
  const { state } = I;
  const wait = (ms) => window.__clock.wait(ms);
  for (let i = 0; i < 400 && state.phase !== "plane"; i++) {
    sim.takeOff();
    await new Promise((r) => setTimeout(r, 50));
  }
  state.planeAt = sim.clock().clock - 3600000;
  sim.net({ hz: 15, seed: 7, manual: true });
  window.__clock.start(60);
  for (let i = 0; i < 400 && state.phase !== "active"; i++) await wait(50);
  // The others far off, still (a town to oneself: the place's own cost).
  let k = 0;
  for (const s of state.seats) {
    if (s.seat === I.me) continue;
    s.bot = false;
    Object.assign(s.body, {
      phase: "ground",
      grounded: true,
      x: -4700 + (k % 10) * 4,
      z: 4600 + Math.floor(k / 10) * 4,
    });
    k++;
  }
});
const cdp = await page.context().newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });

const summaries = {};
for (const place of places) {
  const [x, z] = PLACES[place];
  console.log(`-- ${place}: settling`);
  // Stand there, the stream settled (the place's near LODs in), then the turn, profiled.
  const info = await page.evaluate(
    async ({ x, z, settle }) => {
      const sim = window.sim;
      const wait = (ms) => window.__clock.wait(ms);
      const s = sim.place(x, z);
      sim.face(0, -0.04);
      await wait(settle);
      return { at: s ? [Math.round(s.x), Math.round(s.y), Math.round(s.z)] : null };
    },
    { x, z, settle: SETTLE },
  );
  if (CHURN)
    await page.evaluate(() => {
      const seenVersion = new WeakMap();
      const log = (window.__churnLog = new Map());
      window.__churn = (material, object, mp, lightsVersion, toneMapping, scene) => {
        if (!window.__timing) return;
        const why = [];
        const v = seenVersion.get(material);
        if (v !== undefined && v !== material.version) why.push("version");
        seenVersion.set(material, material.version);
        if (mp.needsLights && mp.lightsStateVersion !== lightsVersion) why.push("lights");
        if (mp.toneMapping !== undefined && mp.toneMapping !== toneMapping) why.push("toneMapping");
        if (mp.instancing !== undefined && mp.instancing !== !!object.isInstancedMesh)
          why.push("instancing");
        if (mp.batching !== undefined && mp.batching !== !!object.isBatchedMesh)
          why.push("batching");
        if (mp.skinning !== undefined && mp.skinning !== !!object.isSkinnedMesh)
          why.push("skinning");
        if (
          object.isInstancedMesh &&
          mp.instancingColor !== undefined &&
          mp.instancingColor !== (object.instanceColor !== null)
        )
          why.push("instanceColor");
        if (mp.fog !== undefined && material.fog && mp.fog !== scene.fog) why.push("fog");
        const path = [];
        for (let o = object; o && path.length < 4; o = o.parent) path.push(o.name || o.type);
        const k = `${material.type}:${material.name || "-"} | ${path.join("<")} | ${scene.name || scene.type} | ${why.join("+") || "other"}`;
        log.set(k, (log.get(k) ?? 0) + 1);
      };
    });
  console.log(`-- ${place}: profiling ${FRAMES} frames`);
  await cdp.send("Profiler.start");
  const frames = await page.evaluate(
    async ({ frames }) => {
      const sim = window.sim;
      const r = sim.arena.debug().renderer;
      const calls = [],
        tris = [];
      window.__frameMs = [];
      window.__timing = true;
      let n = 0;
      await new Promise((done) => {
        window.__clock.after = () => {
          calls.push(r.info.render.calls);
          tris.push(r.info.render.triangles);
          sim.face((n / frames) * Math.PI * 2, -0.04);
          if (++n >= frames) {
            window.__clock.after = null;
            done();
          }
        };
      });
      window.__timing = false;
      const ms = window.__frameMs;
      const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
      return {
        frames: ms.length,
        frameMs: +mean(ms).toFixed(2),
        calls: Math.round(mean(calls)),
        mtris: +(mean(tris) / 1e6).toFixed(2),
      };
    },
    { frames: FRAMES },
  );
  const { profile } = await cdp.send("Profiler.stop");
  if (CHURN) {
    const churn = await page.evaluate(() => [...window.__churnLog].sort((a, b) => b[1] - a[1]));
    const total = churn.reduce((a, [, n]) => a + n, 0);
    console.log(`program look-ups: ${(total / FRAMES).toFixed(1)} a frame`);
    for (const [k, n] of churn.slice(0, 25))
      console.log(`  ${(n / FRAMES).toFixed(2).padStart(6)}  ${k}`);
  }
  fs.writeFileSync(path.join(outDir, `${place}.cpuprofile`), JSON.stringify(profile));
  const s = summarize(profile);
  summaries[place] = { ...info, ...frames, ...s };
  fs.writeFileSync(path.join(outDir, `${place}.json`), JSON.stringify(summaries[place], null, 1));
  console.log(`\n== ${place} ${JSON.stringify({ ...info, ...frames })}`);
  console.log("self ms/frame (top 30):");
  for (const [k, v] of s.self.slice(0, 30)) console.log(`  ${v.toFixed(3).padStart(7)}  ${k}`);
  console.log("inclusive ms/frame:");
  for (const [k, v] of s.incl) console.log(`  ${v.toFixed(3).padStart(7)}  ${k}`);
}
await browser.close();
server.close();

/** Self time by function, and inclusive time of the render's parts, per frame. */
function summarize(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map(profile.nodes.map((n) => [n.id, 0]));
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    self.set(profile.samples[i], self.get(profile.samples[i]) + dt);
  }
  const label = (n) => {
    const f = n.callFrame;
    const file = f.url ? f.url.split("/").pop() : "";
    return `${f.functionName || "(anon)"} ${file}:${f.lineNumber + 1}`;
  };
  const selfBy = new Map();
  for (const n of profile.nodes) {
    const k = label(n);
    selfBy.set(k, (selfBy.get(k) ?? 0) + self.get(n.id));
  }
  // Inclusive: each sample counted once for every distinct function name on its stack.
  const WATCH = [
    "frame", "render", "updateMatrixWorld", "projectObject", "renderScene", "renderObjects",
    "renderObject", "renderBufferDirect", "setProgram", "getProgram", "refreshMaterialUniforms",
    "refreshUniformsCommon", "upload", "setValue", "setup", "update", "sort", "renderTransmissionPass",
    "intersectsObject", "intersectsSphere", "applyMatrix4", "computeBoundingSphere", "multiplyMatrices",
    "drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced", "uniformMatrix4fv",
    "bindVertexArray", "useProgram", "bindTexture",
  ]; // prettier-ignore
  const inclBy = new Map(WATCH.map((w) => [w, 0]));
  const stackNames = (id) => {
    const names = new Set();
    for (let p = id; p !== undefined; p = parent.get(p))
      names.add(byId.get(p).callFrame.functionName);
    return names;
  };
  const cache = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    let names = cache.get(id);
    if (!names) cache.set(id, (names = stackNames(id)));
    for (const w of WATCH) if (names.has(w)) inclBy.set(w, inclBy.get(w) + dt);
  }
  return {
    self: [...selfBy].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v / FRAMES]),
    incl: [...inclBy].map(([k, v]) => [k, v / FRAMES]),
  };
}
