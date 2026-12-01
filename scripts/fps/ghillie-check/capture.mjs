/**
 * Woodland Ghillie check (art/blender/ghillie): both characters, their model files swapped for
 * the fitted suits, driven by the game's own update (gaits, crouch, prone and crawl, death),
 * seen from a ring of cameras, at a chosen LOD.
 *
 *   node scripts/fps/ghillie-check/capture.mjs <outDir>
 *     [CASES='[["A","crawl",2.6,"top",0], ...]']   seat, pose, seconds, view, lod
 *     [MAP='{"/fps/models/police-swat.glb":"/abs/other.glb"}']   any served file swapped
 *
 * Views: front back left right f45 b45 top below ground close. Poses: idle walk run sprint back
 * strafe crouch crouchwalk prone crawl death. Without MAP the shipped suits replace the stock
 * characters (public/fps/models/skins).
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(process.argv[2] ?? "art/blender/ghillie/build/check");
fs.mkdirSync(outDir, { recursive: true });
const MAP = JSON.parse(
  process.env.MAP ??
    JSON.stringify({
      "/fps/models/police-swat.glb": path.join(ROOT, "public/fps/models/skins/ghillie-police.glb"),
      "/fps/models/terrorist-fighter.glb": path.join(
        ROOT,
        "public/fps/models/skins/ghillie-terrorist.glb",
      ),
    }),
);
const DEFAULT = ["A", "B"].flatMap((seat) =>
  ["idle", "walk", "run", "crouch", "prone", "crawl", "death"].flatMap((pose) =>
    ["front", "back", "left", "f45"].map((view) => [
      seat,
      pose,
      pose === "idle" ? 1 : 1.3,
      view,
      0,
    ]),
  ),
);
const cases = process.env.CASES ? JSON.parse(process.env.CASES) : DEFAULT;
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/fps/ghillie-check/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
  })
).outputFiles[0].text;
const html =
  "<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#000}</style><script type=module src=/e.js></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = MAP[url] ?? path.join(ROOT, "public", url);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 640, height: 720 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.ready, null, { timeout: 180_000 });
await page.evaluate(() => window.ready);
for (const seat of ["A", "B"])
  console.log(seat, JSON.stringify(await page.evaluate((s) => window.stats(s), seat)));
for (const [seat, gait, t, view, lod = 0] of cases) {
  await page.evaluate((x) => window.show(x), { seat, gait, t, view, lod });
  await page.screenshot({ path: path.join(outDir, `${seat}-${gait}-${view}-${t}-L${lod}.png`) });
}
console.log("wrote", cases.length, "to", outDir);
await browser.close();
server.close();
process.exit(0);
