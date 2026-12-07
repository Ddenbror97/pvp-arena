/**
 * Edge shimmer while walking and looking around (headless Chromium, SwiftShader): the explorer
 * drawing frame after frame as the match does (window.explorer.frame), the camera moving a
 * little each frame, every frame kept as a PNG for edge-walk.py to count what flickers.
 *
 *   node scripts/br/explorer/edge-walk.mjs <outDir> <plan.json> [--chromium=/path] [--size=1280x720]
 *
 * plan.json: { "runs": [ { "name": "low", "query": "tier=low&steady=foot&lite=1",
 *   "set": "window.brSteadyMode.on = true" (optional, run in the page once it is up),
 *   "sequences": ["apron-walk", "apron-pan"] } ] }
 * "each": "(k) => …" is run in the page before each frame (k: the frame's number).
 * A plan may bring sequences of its own beside its runs ("sequences": { "name": { "eye": …,
 * "look": …, "step": …, "turn": …, "ground": true, "lookUp": 3, "frames": 40 } }), as the
 * ones below are written; `turn` there in degrees a frame.
 * Runs that share a query share a page (the world loads once).
 * "scale": 3 draws a run at three times the size each way (and "set" the anti-aliasing off):
 * averaged back down by edge-walk.py it is the picture an ideal anti-aliasing would show, the
 * reference a run's flicker is read against (a thin thing passing a pixel changes it there and
 * back in the ideal picture too).
 *
 * What two runs can be compared on: the buildings are the same picture run after run (their
 * restless points the same to one in a few hundred). The grass is not: it sways with the
 * clock, and a run's clock starts where the page's has got to, so the same settings twice gave
 * 1,149 and 1,595 flashing points on the meadow in the lower third of "northstar-walk".
 * Under about a half, a difference on grass is the wind. To compare two settings of the
 * steadying pass on the same world, give them the same query (one page) and switch with
 * "set": `window.brSteadyMode.extra = { hold: 0 }` is the pass without its edge hold.
 *
 * The sequences (SEQUENCES below): `eye` and `look` at the first frame, and what a frame adds:
 * `step` metres to the eye (the look point moves with it unless `fixed`: then the aim stays on
 * the point, as a player strafing with his sight on a window), `turn` degrees of yaw.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const outDir = path.resolve(args[0] ?? "art/br/build/edge-walk");
const plan = JSON.parse(fs.readFileSync(args[1], "utf8"));
const exe = process.argv.find((a) => a.startsWith("--chromium="))?.slice(11);
const [W, H] = (process.argv.find((a) => a.startsWith("--size="))?.slice(7) ?? "1280x720")
  .split("x")
  .map(Number);

/** A pixel at the screen's middle, in degrees (70° tall view, H pixels). */
const PIXEL_DEG = (2 * Math.atan(Math.tan((35 * Math.PI) / 180) / (H / 2)) * 180) / Math.PI;
/** Northstar Town, Pine Ridge and Crossroads (world.v7.json's places). */
const NS = [-3229, -3568],
  PR = [-873, -2975],
  CR = [17, -1280];
export const SEQUENCES = {
  // The airfield's apron at eye height (owner's screenshot, 2026-12-06): the tower, the brick
  // sheds and the hangar's two windows 60–250 m off.
  // Running forward and a little sideways, 9 cm a frame (5.4 m/s at 60 fps), the aim held.
  "apron-walk": {
    eye: [3297, 10.6, 3825],
    look: [3197, 14.9, 3655],
    step: [0.05, 0, -0.075],
    frames: 40,
  },
  // Standing, looking round slowly: 0.37 of a pixel a frame.
  "apron-pan": {
    eye: [3297, 10.6, 3825],
    look: [3197, 14.9, 3655],
    turn: 0.37 * PIXEL_DEG,
    frames: 40,
  },
  // Both, as a player does: walking, the view drifting.
  "apron-both": {
    eye: [3297, 10.6, 3825],
    look: [3197, 14.9, 3655],
    step: [0.05, 0, -0.075],
    turn: 0.23 * PIXEL_DEG,
    frames: 40,
  },
  // Under the canopy 56 m over Crossroads toward the school (owner's screenshot): 17 m/s
  // forward, sinking 4 m/s, at 45 frames a second.
  "chute-school": {
    eye: [-88, 77, -980],
    look: [-203, 24, -1140],
    step: [-0.22, -0.09, -0.31],
    frames: 40,
  },
  // Standing still on the apron (a stand-in player crosses the view: "each").
  "apron-stand": { eye: [3297, 10.6, 3825], look: [3197, 14.9, 3655], frames: 40 },
  // Under the canopy 320 m up, gliding over the valley south of Crossroads (the explorer's
  // "43-canopy-view"), and in the drop plane 800 m up at 70 m/s.
  "chute-high": {
    eye: [617, 340, 520],
    look: [-183, 20, -3880],
    step: [-0.07, -0.09, -0.37],
    frames: 40,
  },
  "plane-high": {
    eye: [-3200, 800, -2600],
    look: [-1700, 380, 1600],
    step: [0.52, 0, 1.46],
    frames: 40,
  },
  // On foot elsewhere (`ground`: the eye 1.7 m over the ground it walks): Crossroads' houses,
  // Northstar's apartment blocks, a wood's edge and a field of grass.
  "street-walk": {
    eye: [-60, 0, -1100],
    look: [-203, 26, -1140],
    ground: true,
    step: [-0.03, 0, 0.085],
    turn: 0.2 * PIXEL_DEG,
    frames: 40,
  },
  "northstar-walk": {
    eye: [NS[0] - 150, 0, NS[1] + 120],
    look: [NS[0] + 400, 0, NS[1] - 200],
    lookUp: 6,
    ground: true,
    step: [0.06, 0, 0.07],
    turn: 0.2 * PIXEL_DEG,
    frames: 40,
  },
  "wood-walk": {
    eye: [PR[0], 0, PR[1] + 300],
    look: [PR[0] + 300, 0, PR[1] - 400],
    lookUp: 8,
    ground: true,
    step: [0.07, 0, 0.05],
    turn: 0.2 * PIXEL_DEG,
    frames: 40,
  },
  "field-walk": {
    eye: [CR[0] - 300, 0, CR[1] + 900],
    look: [CR[0] - 2000, 0, CR[1] + 1100],
    lookUp: 4,
    ground: true,
    step: [-0.03, 0, 0.085],
    turn: 0.2 * PIXEL_DEG,
    frames: 40,
  },
};

// (A plan's own sequences, beside these.)
Object.assign(SEQUENCES, plan.sequences ?? {});

fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/explorer/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
  })
).outputFiles[0].text;
const html =
  "<!doctype html><meta charset=utf-8><title>edge walk</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}pre{display:none}</style><script type=module src='explorer.js'></script>";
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
  ...(exe ? { executablePath: exe } : {}),
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
    "--disable-dev-shm-usage",
  ],
});

let page = null,
  loaded = null;
const open = async (query, scale = 1) => {
  if (loaded === `${query}@${scale}`) return;
  await page?.close();
  page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
  page.on("pageerror", (e) => console.log("page error", String(e)));
  // A stopped clock: the water and the fades move one frame's time a frame.
  await page.addInitScript(() => {
    const real = performance.now.bind(performance);
    let stopped = null;
    window.__stopClock = (ms) => (stopped = ms);
    performance.now = () => stopped ?? real();
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/?${query}`);
  await page.waitForFunction(() => window.explorer, null, { timeout: 120000 });
  await page.evaluate(() => window.explorer.ready);
  if (scale !== 1) await page.evaluate((r) => window.explorer.setPixelRatio(r), scale);
  loaded = `${query}@${scale}`;
};

const FRAME_MS = 1000 / 60;
for (const run of plan.runs) {
  await open(run.query, run.scale ?? 1);
  if (run.set) await page.evaluate(run.set);
  for (const name of run.sequences) {
    // ("frames": a run's own count: a quick look needs fewer.)
    const q = { ...SEQUENCES[name], ...(run.frames ? { frames: run.frames } : {}) };
    const dir = path.join(outDir, `${run.name}.${name}`);
    fs.mkdirSync(dir, { recursive: true });
    const groundAt = (x, z) => page.evaluate(([x, z]) => window.explorer.groundAt(x, z), [x, z]);
    const [ex, , ez] = q.eye;
    const ey = q.ground ? (await groundAt(ex, ez)) + 1.7 : q.eye[1];
    const lookY =
      q.lookUp !== undefined ? (await groundAt(q.look[0], q.look[2])) + q.lookUp : q.look[1];
    const dx = q.look[0] - ex,
      dy = lookY - ey,
      dz = q.look[2] - ez;
    const reach = Math.hypot(dx, dz);
    const yaw0 = Math.atan2(dx, dz);
    let clock = await page.evaluate(() => performance.now());
    const t0 = Date.now();
    // Eight frames first, standing where the walk begins (the LODs chosen, their fades over,
    // the steadying pass's history made); then the walk.
    const WARM = 8;
    // ("settle": real time to wait first, standing at the start: the LOD files a new place needs
    // come from the page's server and are not there in the first frames after a long jump.)
    if (q.settle) {
      await page.evaluate(
        ([p, l]) => window.explorer.frame(p, l, 100),
        [
          [ex, ey, ez],
          [q.look[0], lookY, q.look[2]],
        ],
      );
      await new Promise((r) => setTimeout(r, q.settle));
    }
    const cameras = [];
    for (let i = -WARM; i < q.frames; i++) {
      const k = Math.max(0, i);
      const eye = [
        ex + (q.step?.[0] ?? 0) * k,
        ey + (q.step?.[1] ?? 0) * k,
        ez + (q.step?.[2] ?? 0) * k,
      ];
      if (q.ground) eye[1] = (await groundAt(eye[0], eye[2])) + 1.7;
      const yaw = yaw0 + ((q.turn ?? 0) * k * Math.PI) / 180;
      const look =
        q.step && !q.turn
          ? [q.look[0], lookY, q.look[2]]
          : [eye[0] + Math.sin(yaw) * reach, eye[1] + dy, eye[2] + Math.cos(yaw) * reach];
      // "each": a function of the frame's number, run in the page before the frame is drawn
      // (a stand-in player walking: window.explorer.figure).
      if (run.each) await page.evaluate(`(${run.each})(${k})`);
      clock += i < 0 ? 100 : FRAME_MS;
      await page.evaluate((ms) => window.__stopClock(ms), clock);
      await page.evaluate(
        ([p, l, dt]) => window.explorer.frame(p, l, dt),
        [eye, look, i < 0 ? 100 : FRAME_MS],
      );
      if (i < 0) continue;
      await page.screenshot({ path: path.join(dir, `${String(i).padStart(3, "0")}.png`) });
      cameras.push({ eye, look });
      // "distances": true keeps each frame's distances too (one run of a sequence is enough:
      // they are the same whatever the anti-aliasing), for edge-walk.py to follow the view by.
      if (run.distances)
        fs.writeFileSync(
          path.join(dir, `${String(i).padStart(3, "0")}.f16`),
          Buffer.from(await page.evaluate(() => window.explorer.distances()), "base64"),
        );
      // "ids": true keeps what the first frame shows, model by model, at three times the size
      // (window.explorer.ids), for flicker to be put down to the things that flicker.
      if (run.ids && i === 0) {
        const got = await page.evaluate(() => window.explorer.ids(3));
        fs.writeFileSync(path.join(dir, "ids.rgba"), Buffer.from(got.ids, "base64"));
        fs.writeFileSync(
          path.join(dir, "ids.json"),
          JSON.stringify({ width: got.width, height: got.height, names: got.names }),
        );
      }
    }
    // (The view's height in degrees: 70 unless the run's query asks, as the page reads it.)
    const fov = Number(new URLSearchParams(run.query).get("fov")) || 70;
    fs.writeFileSync(
      path.join(dir, "cameras.json"),
      JSON.stringify({ width: W, height: H, fov, cameras }),
    );
    console.log(
      `${run.name}.${name}: ${q.frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
  }
}
await browser.close();
server.close();
