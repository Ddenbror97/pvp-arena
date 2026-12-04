/**
 * A walk, frame by frame, as the match draws it (the explorer's `frame`: the panes, the LOD
 * pass a slice a frame, the textures ahead), to see what changes on screen while buildings
 * change LOD (owner, 2026-11-30: "when the player getting close … there is like a quick flash
 * that makes the building change look").
 *
 *   node scripts/br/explorer/lod-walk.mjs <outDir> --from=x,z --to=x,z [--h=1.6] [--speed=6.5]
 *        [--fps=60] [--look=x,z,h] [--size=960x540] [--watch=model-re] [--within=140]
 *        [--query=tier=low] [--every=1] [--chromium=/usr/bin/google-chrome]
 *
 * The camera goes from `from` to `to` at `speed` m/s, looking along its way (or at `look`), a
 * frame every 1/fps s on a clock of its own (16.7 ms a frame, the LOD pass's slice about fifty
 * models a frame, as on a mid-range laptop). Writes frame-0000.jpg … and frames.json: per
 * frame the position, the draw statistics and the LOD of each watched placement (the
 * buildings whose model matches `watch` within `within` m of the path).
 *
 * --pop: each frame is drawn twice, first as the last frame left everything and then as the
 * match draws it (the explorer's popFrame), and frames.json gets what changed between the two:
 * what the frame's LOD changes put on screen, apart from the camera's motion (--keep=N: the
 * two pictures of every frame where more than N pixels changed clearly, pop-0000-a.png and
 * -b.png). --every=0: no screenshots.
 *
 * --fadeviews: after each frame, the explorer's fadeViews: where a LOD fade is under way, how
 * many pixels show the incoming LOD, the outgoing one, or neither (--keep=N: a picture of it,
 * fade-0000.png, for every frame with more than N pixels where the two LODs differ).
 */
import { build } from "esbuild";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(process.argv[2]);
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nums = (v) => v.split(",").map(Number);
const from = nums(arg("from")),
  to = nums(arg("to"));
const h = Number(arg("h", "1.6")),
  speed = Number(arg("speed", "6.5")),
  fps = Number(arg("fps", "60")),
  every = Number(arg("every", "1"));
const look = arg("look") ? nums(arg("look")) : null;
const [W, H] = arg("size", "960x540").split("x").map(Number);
const watchRe = arg("watch", "^(ns|mh|cr|rw|nf|ls|la)-");
const pop = process.argv.includes("--pop");
const fadeViews = process.argv.includes("--fadeviews");
const keep = Number(arg("keep", "Infinity"));
const within = Number(arg("within", "140"));
fs.mkdirSync(outDir, { recursive: true });

const js = (
  await build({
    entryPoints: [process.env.ENTRY ?? path.join(ROOT, "scripts/br/explorer/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
  })
).outputFiles[0].text;
const html =
  "<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}</style><script type=module src=/explorer.js></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/explorer.js")
    return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = path.join(ROOT, "public", url);
  if (!file.startsWith(path.join(ROOT, "public")) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: arg("chromium", "/usr/bin/google-chrome"),
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
    "--disable-dev-shm-usage",
  ],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
// The walk's own clock: a frame's start, and a fiftieth of a millisecond on for every reading
// (the LOD pass reads it once a model and stops a millisecond in: fifty models a frame).
await page.addInitScript(() => {
  const real = performance.now.bind(performance);
  let base = null,
    reads = 0;
  window.__frameClock = (ms) => ((base = ms), (reads = 0));
  performance.now = () => (base === null ? real() : base + reads++ * 0.02);
});
const query = arg("query", "");
await page.goto(`http://127.0.0.1:${server.address().port}/${query ? "?" + query : ""}`);
await page.waitForFunction(() => window.explorer, null, { timeout: 120000 });
await page.evaluate(() => window.explorer.ready);
const timing = await page.evaluate(() => ({
  loadMs: Math.round(window.loadMs ?? 0),
  fadeCompileMs: Math.round(window.fadeCompileMs ?? 0),
  programs: window.explorer.programs().length,
}));

const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
const dir = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
const frames = Math.ceil((length / speed) * fps);
const at = (f) => {
  const d = Math.min(length, (f * speed) / fps);
  return [from[0] + dir[0] * d, from[1] + dir[1] * d];
};
const watch = await page.evaluate(
  ([re, from, to, within]) => {
    const R = new RegExp(re);
    const dx = to[0] - from[0],
      dz = to[1] - from[1],
      l2 = dx * dx + dz * dz;
    return window.explorer
      .layout()
      .map((p, i) => ({ i, model: p.model, x: p.x, y: p.y, z: p.z }))
      .filter((p) => {
        if (!R.test(p.model)) return false;
        const t = Math.max(0, Math.min(1, ((p.x - from[0]) * dx + (p.z - from[1]) * dz) / l2));
        return Math.hypot(p.x - from[0] - t * dx, p.z - from[1] - t * dz) < within;
      });
  },
  [watchRe, from, to, within],
);
// Settled at the start (every LOD chosen for it, as after a stand still), then the walk.
const T0 = 900000;
await page.evaluate((ms) => window.__frameClock(ms), T0);
const eye = (x, z, hh) =>
  page.evaluate(([x, z, hh]) => window.explorer.groundAt(x, z) + hh, [x, z, hh]);
const lookAt = async (x, z) =>
  look
    ? [look[0], await eye(look[0], look[1], look[2] ?? h), look[1]]
    : [x + dir[0] * 50, (await eye(x, z, h)) - 1.5, z + dir[1] * 50];
{
  const [x, z] = at(0);
  await page.evaluate(
    ([p, l]) => window.explorer.view(p, l),
    [[x, await eye(x, z, h), z], await lookAt(x, z)],
  );
}
const log = [];
for (let f = 0; f <= frames; f++) {
  if (f % 50 === 0)
    console.log(`frame ${f} of ${frames} at ${new Date().toISOString().slice(11, 19)}`);
  const [x, z] = at(f);
  await page.evaluate((ms) => window.__frameClock(ms), T0 + (f + 1) * (1000 / fps));
  const s = await page.evaluate(
    ([p, l, dt, w, pop, keep]) =>
      pop ? window.explorer.popFrame(p, l, dt, w, keep) : window.explorer.frame(p, l, dt, w),
    [
      [x, await eye(x, z, h), z],
      await lookAt(x, z),
      1000 / fps,
      watch.map((p) => p.i),
      pop,
      Number.isFinite(keep),
    ],
  );
  if (s.before && s.pop.clear > keep) {
    const name = (k) => path.join(outDir, `pop-${String(f).padStart(4, "0")}-${k}.png`);
    fs.writeFileSync(name("a"), Buffer.from(s.before.split(",")[1], "base64"));
    fs.writeFileSync(name("b"), Buffer.from(s.after.split(",")[1], "base64"));
  }
  const fv = fadeViews
    ? await page.evaluate((keep) => window.explorer.fadeViews(keep), Number.isFinite(keep))
    : null;
  if (fv?.picture) {
    if (fv.differing > keep)
      fs.writeFileSync(
        path.join(outDir, `fade-${String(f).padStart(4, "0")}.png`),
        Buffer.from(fv.picture.split(",")[1], "base64"),
      );
    delete fv.picture;
  }
  if (every > 0 && f % every === 0)
    await page.screenshot({
      path: path.join(outDir, `frame-${String(f).padStart(4, "0")}.jpg`),
      type: "jpeg",
      quality: 92,
    });
  log.push({
    f,
    x: +x.toFixed(2),
    z: +z.toFixed(2),
    calls: s.calls,
    triangles: s.triangles,
    levels: s.levels,
    ...(s.pop ? { pop: s.pop } : {}),
    ...(fv ? { fadeViews: fv } : {}),
    fades: s.fades,
    fadeDraws: s.fadeDraws,
    late: s.late,
    selectMs: s.selectMs,
  });
}
fs.writeFileSync(path.join(outDir, "frames.json"), JSON.stringify({ watch, timing, frames: log }));
console.log(`${frames + 1} frames, ${watch.length} buildings watched → ${outDir}`, timing);
await browser.close();
server.close();
