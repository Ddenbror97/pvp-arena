/**
 * node scripts/br/canopy-check/capture.mjs [outDir] ['[[name, {view, deploy, brakeL…}], …]'] —
 * renders the parachute (entry.ts) from the QA angles and in the deploy, steer, dive and landing
 * poses. SKIN=<parachute skin> [Q=low|balanced|high]: a canopy skin, with its smoke trails;
 * W, H: the picture's size; SKY=1: no QA grid (the Store's art).
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(process.argv[2] ?? "art/br/build/canopy-check");
fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/canopy-check/entry.ts")],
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
// W×H (default 960×540): the picture's size.
const [W, H] = [Number(process.env.W ?? 960), Number(process.env.H ?? 540)];
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
// `SKIN=purple_dominion` (and `Q=low|balanced|high`): a parachute skin and its smoke.
await page.goto(
  `http://localhost:${server.address().port}/?skin=${process.env.SKIN ?? ""}&q=${process.env.Q ?? "high"}&w=${W}&h=${H}&sky=${process.env.SKY ?? ""}&logdepth=${process.env.LOGDEPTH ?? ""}&pipeline=${process.env.PIPELINE ?? ""}&steady=${process.env.STEADY ?? ""}&alpha=${process.env.ALPHA ?? ""}&bg=${process.env.BG ?? ""}`,
);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
await page.evaluate(() => window.ready);
// --bench: 1/5/10/25/50 canopies, the skin against the default (BENCH_N, BENCH_S, Q);
// BENCH_SHOT=1: a picture of each run's last frame (the run is left up: one run per page).
if (process.argv.includes("--bench")) {
  const out = [];
  for (const n of (process.env.BENCH_N ?? "1,5,10,25,50").split(",").map(Number))
    for (const skin of (
      process.env.BENCH_SKINS ?? `default,${process.env.SKIN || "purple_dominion"}`
    ).split(",")) {
      const r = await page.evaluate((o) => window.bench(o), {
        n,
        seconds: Number(process.env.BENCH_S ?? 5),
        skin,
        q: process.env.Q ?? "high",
        keep: Boolean(process.env.BENCH_SHOT),
        noSmoke: Boolean(process.env.BENCH_NOSMOKE),
      });
      if (process.env.BENCH_SHOT)
        await page.screenshot({ path: path.join(outDir, `bench-${n}-${skin}.png`) });
      console.log(JSON.stringify(r));
      out.push(r);
    }
  fs.writeFileSync(path.join(outDir, "bench.json"), JSON.stringify(out, null, 1));
  await browser.close();
  server.close();
  process.exit(0);
}
const cases = JSON.parse(process.argv[3] ?? "null") ?? [
  ["1-rear", { view: "rear" }],
  ["2-side", { view: "side" }],
  ["3-front", { view: "front" }],
  ["4-top", { view: "top" }],
  ["5-low", { view: "low" }],
  ["6-three-quarter", { view: "three-quarter" }],
  ["7-game-camera", { view: "game" }],
  ["8-steer-right", { view: "three-quarter", brakeR: 1 }],
  ["9-dive", { view: "side", dive: 1 }],
  ["10-deploy-0.3s", { view: "rear", deploy: 0.3 }],
  ["11-deploy-0.8s", { view: "rear", deploy: 0.8 }],
  ["12-deploy-1.3s", { view: "rear", deploy: 1.3 }],
  ["13-flare", { view: "side", brakeL: 1, brakeR: 1, flare: 1 }],
  ["14-landed-0.7s", { view: "three-quarter", landed: 0.7 }],
];
for (const [name, o] of cases) {
  await page.evaluate((x) => window.show(x), o);
  await page.screenshot({
    path: path.join(outDir, `${name}.png`),
    omitBackground: Boolean(process.env.ALPHA),
  });
}
console.log("wrote", cases.length, "to", outDir);
await browser.close();
server.close();
