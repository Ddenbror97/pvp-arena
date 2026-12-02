/**
 * node scripts/fps/skin-preview/poses.mjs [skin]: the game's poses, from its own characters and
 * update loop (entry.ts window.posed), for the skin pipeline's checks and passes in Blender's
 * Python (art/blender/skins/gamepose.py): writes art/blender/skins/game-poses.json, per rig and
 * pose the matrix of every bone. The skin (default Azrael's, the one with a cloak of its own
 * bones) only adds its cosmetic bones: the body's are the same in every skin.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
const ROOT = process.cwd();
const SKIN = process.argv[2] ?? "azrael_death_stalker";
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
const html =
  "<!doctype html><meta charset=utf-8><style>html,body{margin:0}</style><script type=module src=/e.js></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const f = path.join(ROOT, "public", url);
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(`http://localhost:${server.address().port}/?w=320&h=320`);
await page.evaluate(() => window.ready);
const poses = await page.evaluate(() => window.poses);
const out = { skin: SKIN, poses: {} };
for (const [seat, rig] of [
  ["A", "police"],
  ["B", "terrorist"],
]) {
  out.poses[rig] = {};
  for (const pose of poses) {
    out.poses[rig][pose] = await page.evaluate((o) => window.posed(o), { seat, skin: SKIN, pose });
    console.log(rig, pose, Object.keys(out.poses[rig][pose]).length, "bones");
  }
}
const file = path.join(ROOT, "art/blender/skins/game-poses.json");
fs.writeFileSync(file, JSON.stringify(out) + "\n");
console.log("WROTE", file, fs.statSync(file).size, "bytes");
await browser.close();
server.close();
