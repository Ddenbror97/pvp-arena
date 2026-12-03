/**
 * A skin's review video: a turntable of each rig, then the game's poses turning slowly, rendered
 * by the skin preview page (entry.ts) in headless Chromium, frame by frame, into an MP4 (ffmpeg).
 *
 *   node scripts/fps/skin-preview/turntable.mjs <skin> <out.mp4> [--size=720x960] [--fps=24]
 *        [--light=day] [--seconds=6]
 *
 * SwiftShader (software): every frame is rendered and captured, so playback is smooth however
 * slow the render.
 */
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const [skin, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!skin || !out) throw new Error("usage: turntable.mjs <skin> <out.mp4>");
const flag = (name, d) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? d;
const [w, h] = flag("size", "720x960").split("x").map(Number);
const fps = Number(flag("fps", "24"));
const light = flag("light", "day");
const spin = Number(flag("seconds", "6"));
const POSES = ["idle", "aim", "run", "crouch", "reload", "prone", "swim", "canopy", "bike", "zip"];

const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/fps/skin-preview/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
  })
).outputFiles[0].text;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/")
    return res.end(
      "<!doctype html><meta charset=utf-8><style>html,body{margin:0}</style><script type=module src=/e.js></script>",
    );
  if (url === "/e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = path.join(ROOT, "public", url);
  if (!file.startsWith(path.join(ROOT, "public")) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: w, height: h } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(`http://localhost:${server.address().port}/?w=${w}&h=${h}`);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
await page.evaluate(() => window.ready);

const frames = fs.mkdtempSync(path.join(os.tmpdir(), "turntable-"));
let n = 0;
const shot = async (o) => {
  await page.evaluate((x) => window.show(x), { skin, view: "front", light, zoom: 1.1, ...o });
  await page
    .locator("canvas")
    .screenshot({ path: path.join(frames, `f${String(n++).padStart(5, "0")}.png`) });
};
// One full turn per rig (Police, then Terrorist), then each pose for a second, turning slowly.
for (const seat of ["A", "B"])
  for (let i = 0; i < spin * fps; i++)
    await shot({ seat, pose: "idle", yaw: (i / (spin * fps)) * Math.PI * 2 });
for (const [k, pose] of POSES.entries())
  for (let i = 0; i < fps; i++)
    await shot({ seat: k % 2 ? "B" : "A", pose, yaw: -0.6 + (i / fps) * 0.5 });
await browser.close();
server.close();

const ff = spawnSync(
  "ffmpeg",
  [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(fps),
    "-i",
    path.join(frames, "f%05d.png"),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "20",
    "-movflags",
    "+faststart",
    out,
  ],
  { stdio: "inherit" },
);
fs.rmSync(frames, { recursive: true, force: true });
if (ff.status !== 0) throw new Error("ffmpeg failed");
console.log("wrote", out, `${n} frames`);
