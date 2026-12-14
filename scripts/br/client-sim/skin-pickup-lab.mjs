/**
 * First pickup of a skinned gun, timed frame by frame (skin-pickup-lab.ts): the battle royale's
 * first-person guns prepared as behind the loading screen, then a skinned AK-47, a skinned M4
 * with a 4x scope and Silencer, and a plain MP5 (no skin, for comparison) put in the hand.
 * Software WebGL: every frame's time includes its GPU work (gl.finish). Writes frames.json.
 *
 *   node scripts/br/client-sim/skin-pickup-lab.mjs [outDir] [--chromium=/path] [--tier=balanced]
 *     [--wskin=ak47_rainbow_overdrive,m4_galaxy_rift] [--noprep]
 *
 * Before each pickup the gun lies "near" for APPROACH_MS (2500): what br-arena.ts does for a gun
 * within 15 m (viewmodel.prepareSkin + warmTextures), where the build has it. Env: UNSENT=1
 * lists what the pickup still uploads (and which material it belongs to); PROFILE=<item>
 * prints a CPU profile of that pickup. Results 2026-12-14 (software GPU, balanced tier):
 * pickup frame AK-47 466 -> 4.7 ms, M4 + 4x + Silencer 279 -> 12.3 ms, MP5 263 -> 4.3 ms.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const outDir = path.resolve(
  process.argv[2] && !process.argv[2].startsWith("--")
    ? process.argv[2]
    : "art/br/build/skin-pickup",
);
const exe = arg("chromium");
const tier = arg("tier", "balanced");
const wskin = arg("wskin", "ak47_rainbow_overdrive,m4_galaxy_rift");
fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/client-sim/skin-pickup-lab.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    alias: { "@": path.join(ROOT, "src") },
    loader: { ".css": "empty", ".webp": "dataurl", ".png": "dataurl" },
    logLevel: "error",
  })
).outputFiles[0].text;
const html = `<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#000}</style><script type=module src='lab.js'></script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/lab.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = path.join(ROOT, "public", url);
  if (!file.startsWith(path.join(ROOT, "public")) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
  ],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.addInitScript((t) => {
  localStorage.setItem("br-tier-learnt-v2", JSON.stringify({ tier: t, at: Date.now() }));
}, tier);
// Main-thread blocks over 50 ms (the browser's long tasks), whatever caused them.
await page.addInitScript(() => {
  globalThis.__long = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) globalThis.__long.push({ at: e.startTime, ms: e.duration });
  }).observe({ type: "longtask", buffered: true });
});
// Each frame's picture uploads (count, megapixels) and program link checks, by the lab's frame.
await page.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype;
  globalThis.__gl = { tex: 0, px: 0, texMs: 0, link: 0 };
  for (const n of ["texImage2D", "texSubImage2D"]) {
    const f = P[n];
    P[n] = function (...a) {
      const t = performance.now();
      try {
        return f.apply(this, a);
      } finally {
        const g = globalThis.__gl;
        g.tex++;
        g.texMs += performance.now() - t;
        const img = a.find((x) => x && typeof x === "object" && "width" in x);
        g.px += img ? img.width * img.height : (a[3] | 0) * (a[4] | 0);
        if (globalThis.__traceTex)
          (globalThis.__texBound ??= []).push(this.getParameter(this.TEXTURE_BINDING_2D));
        if (globalThis.__traceTex)
          (globalThis.__texTrace ??= []).push(
            `${n} target=${a[0]} ${img ? `${img.constructor.name} ${img.width}x${img.height}` : `${a[3]}x${a[4]}`} ` +
              (new Error().stack ?? "")
                .split("\n")
                .slice(2, 9)
                .map((l) => l.trim().replace(/https?:\/\/[^ )]+\//, ""))
                .join(" < "),
          );
      }
    };
  }
  for (const n of ["bufferData", "bufferSubData"]) {
    const f = P[n];
    P[n] = function (...a) {
      const g = globalThis.__gl;
      g.buf = (g.buf ?? 0) + (a[1]?.byteLength ?? (typeof a[1] === "number" ? a[1] : 0));
      return f.apply(this, a);
    };
  }
  const lp = P.linkProgram;
  P.linkProgram = function (...a) {
    globalThis.__gl.link++;
    return lp.apply(this, a);
  };
});
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
});
page.on("response", (r) => r.status() === 404 && errors.push(`404 ${r.url()}`));
const q = `?wskin=${wskin}${process.argv.includes("--noprep") ? "&noprep=1" : ""}`;
await page.goto(`http://127.0.0.1:${server.address().port}/${q}`);
await page.waitForFunction(() => window.lab, null, { timeout: 120000 });
await page.evaluate(() => window.lab.ready);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(2500);
if (process.argv.includes("--texinfo"))
  console.log(JSON.stringify(await page.evaluate(() => window.lab.texInfo()), null, 1));
const [ak, m4] = wskin.split(",");
const picks = [
  ["ak47", ak, null, null],
  ["m4", m4, "scope-4x", "silencer"],
  ["mp5", null, null, null],
];
const marks = [];
for (const p of picks) {
  // Walking up to it: 2.5 s within 15 m (about 12 m at a run).
  console.log(
    "approach",
    p[0],
    JSON.stringify(
      await page.evaluate(
        (x) => window.lab.approach(x[0], x[1], x[2], x[3], x[4]),
        [...p, Number(process.env.APPROACH_MS ?? 2500)],
      ),
    ),
  );
  if (process.env.UNSENT) {
    const u = await page.evaluate(() => window.lab.unsent());
    console.log("unsent before pick", p[0], u.length, JSON.stringify(u));
  }
  await page.evaluate(() => window.lab.mark?.());
  const prof = process.env.PROFILE === p[0] ? await page.context().newCDPSession(page) : null;
  if (prof) {
    await prof.send("Profiler.enable");
    await prof.send("Profiler.setSamplingInterval", { interval: 200 });
    await prof.send("Profiler.start");
  }
  const at = await page.evaluate(
    (x) => (
      (globalThis.__traceTex = true),
      (globalThis.__texTrace = []),
      window.lab.pick(...x),
      performance.now()
    ),
    p,
  );
  if (process.env.UNSENT) {
    await wait(1500);
    const tr = await page.evaluate(
      () => ((globalThis.__traceTex = false), globalThis.__texTrace ?? []),
    );
    console.log(
      "uploads after pick",
      p[0],
      tr.length,
      JSON.stringify(
        await page.evaluate(() => window.lab.whoBound((globalThis.__texBound ?? []).splice(0))),
      ),
    );
    for (const l of tr.slice(0, 12)) console.log("   ", l.slice(0, 400));
  }
  // The skin on and drawn (or 5 s).
  const t = Date.now();
  while (p[1] && Date.now() - t < 5000 && !(await page.evaluate(() => window.lab.skinned())))
    await wait(50);
  const on = await page.evaluate(() => performance.now());
  if (prof) {
    const { profile } = await prof.send("Profiler.stop");
    // Total time by function (inclusive, by walking parents), top 25.
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const self = new Map();
    const dts = profile.timeDeltas;
    profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (dts[i] ?? 0)));
    const incl = new Map();
    for (const [id, t] of self) {
      const seen = new Set();
      for (let x = id; x !== undefined; x = parent.get(x)) {
        const f = byId.get(x).callFrame;
        const k = `${f.functionName || "(anon)"} ${f.url.split("/").pop()}:${f.lineNumber}`;
        if (seen.has(k)) continue;
        seen.add(k);
        incl.set(k, (incl.get(k) ?? 0) + t);
      }
    }
    console.log(
      "profile",
      p[0],
      [...incl]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([k, t]) => `${Math.round(t / 1000)}ms ${k}`)
        .join("\n  "),
    );
  }
  if (process.env.UNSENT) {
    // What was drawn new: the textures in the scene now and their programs.
    const u = await page.evaluate(() => window.lab.unsent());
    console.log("unsent after pick", p[0], u.length);
    const fresh = await page.evaluate(() => window.lab.newSince?.());
    console.log(
      "new since pick",
      p[0],
      JSON.stringify(fresh.filter((x) => x.startsWith("program"))),
    );
    console.log(
      "re-sent since pick",
      p[0],
      JSON.stringify(await page.evaluate(() => window.lab.resent())),
    );
  }
  await wait(2500);
  await page.screenshot({ path: path.join(outDir, `${p[0]}.png`) });
  marks.push({ item: p[0], skin: p[1], at, skinOnBy: on });
}
const frames = await page.evaluate(() => window.lab.frames);
const longTasks = await page.evaluate(() => globalThis.__long);
const r1 = (x) => Math.round(x * 10) / 10;
const idle = frames
  .filter((f) => f.at < marks[0].at - 200)
  .slice(-60)
  .map((f) => f.ms)
  .sort((a, b) => a - b);
const med = idle[Math.floor(idle.length / 2)];
console.log(`idle median ${r1(med)} ms (${idle.length} frames)`);
for (const [i, m] of marks.entries()) {
  const end = marks[i + 1]?.at ?? Infinity;
  const fs_ = frames.filter((f) => f.at >= m.at && f.at < end);
  const worst = fs_.reduce((w, f) => (f.ms > w.ms ? f : w), { ms: 0, at: 0 });
  const p0 = fs_[0]?.programs ?? 0,
    p1 = fs_.at(-1)?.programs ?? 0;
  const lt = longTasks.filter((t) => t.at >= m.at - 50 && t.at < Math.min(end, m.at + 4000));
  const ltApproach = longTasks.filter((t) => t.at >= m.at - 2600 && t.at < m.at - 50);
  console.log(
    `${m.item}: long tasks after pick: ${lt.map((t) => `+${Math.round(t.at - m.at)}:${Math.round(t.ms)}ms`).join(" ") || "none"}; while near: ${ltApproach.map((t) => Math.round(t.ms)).join(",") || "none"}`,
  );
  console.log(
    `${m.item} ${m.skin ?? "(no skin)"}: longest gap ${r1(Math.max(...fs_.slice(1).map((f, j) => f.at - fs_[j].at)))} ms; worst ${r1(worst.ms)} ms at +${Math.round(worst.at - m.at)} ms; frames over 2x idle: ${fs_.filter((f) => f.ms > 2 * med).length}; programs ${p0}->${p1}; skin drawn after ${Math.round(m.skinOnBy - m.at)} ms`,
  );
  console.log(
    "   ",
    fs_
      .slice(0, 14)
      .map(
        (f) =>
          `${Math.round(f.at - m.at)}:${r1(f.ms)}${f.tex ? `[${f.tex}tex ${r1(f.px / 1e6)}MP]` : ""}${f.link ? `[${f.link}link]` : ""}${f.buf > 1e5 ? `[buf ${r1(f.buf / 1e6)}MB]` : ""}`,
      )
      .join(" "),
  );
}
fs.writeFileSync(
  path.join(outDir, "frames.json"),
  JSON.stringify({ tier, wskin, med, marks, frames, longTasks }),
);
console.log("errors", errors.slice(0, 8));
await browser.close();
server.close();
