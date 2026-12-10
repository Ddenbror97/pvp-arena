/**
 * Enemy vehicle markers on the minimap (headless, real client and HUD against the in-page
 * match): enemies driving cars and a bike around you, one beyond the radius, the aircraft
 * overhead; then a driver gets out (the marker goes at once though the car rolls on); the
 * tactical map; and the markers' own per-frame cost.
 *
 *   node scripts/br/client-sim/minimap-vehicles-capture.mjs [outDir] [--chromium=/path] [--size=1280x720]
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(
  process.argv[2] && !process.argv[2].startsWith("--")
    ? process.argv[2]
    : "art/br/build/minimap-vehicles-sim",
);
const exe = process.argv.find((a) => a.startsWith("--chromium="))?.slice(11);
const [W, H] = (process.argv.find((a) => a.startsWith("--size="))?.slice(7) ?? "1280x720")
  .split("x")
  .map(Number);
fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/client-sim/ui.tsx")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    alias: { "@": path.join(ROOT, "src") },
    loader: { ".css": "empty", ".webp": "dataurl", ".png": "dataurl" },
    plugins: [
      {
        name: "no-prestige-lookup",
        setup(b) {
          b.onResolve({ filter: /PrestigeProvider$/ }, () => ({ path: "x", namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: "export const usePrestigeIdentities = () => new Map();",
            loader: "js",
          }));
        },
      },
    ],
    logLevel: "error",
  })
).outputFiles[0].text;
const css = ["src/components/fps/duel.css", "src/components/fps/br.css"]
  .map((f) => fs.readFileSync(path.join(ROOT, f), "utf8"))
  .join("\n");
const html = `<!doctype html><meta charset=utf-8><title>Project Island HUD check</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}${css}</style><div class="duel-game br-game"><div class="duel-render-host" id="arena"></div><div id="hud"></div></div><script type=module src='ui.js'></script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/ui.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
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
const page = await browser.newPage({
  viewport: { width: W, height: H },
  reducedMotion: "reduce",
  deviceScaleFactor: 2,
});
await page.addInitScript(() => (globalThis.__brAssumeLock = true));
const errors = [];
page.on("pageerror", (e) => (errors.push(String(e)), console.log("pageerror", String(e))));
page.on(
  "console",
  (m) => m.type() === "error" && !/status of 404/.test(m.text()) && errors.push(m.text()),
);
await page.goto(`http://127.0.0.1:${server.address().port}/?vehicles=1&immortal=1`, {
  waitUntil: "domcontentloaded",
  timeout: 120000,
});
await page.waitForFunction(() => window.sim, null, { timeout: 180000 });
await page.evaluate(() => window.sim.ready);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const status = () => page.evaluate(() => window.sim.status());
const until = async (pred, label, ms = 120000) => {
  const t = Date.now();
  for (;;) {
    const s = await status();
    if (pred(s)) return s;
    if (Date.now() - t > ms) throw new Error(`timed out waiting for ${label}`);
    await wait(250);
  }
};
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, detail });
  console.log(ok ? "PASS" : "FAIL", name, detail === undefined ? "" : JSON.stringify(detail));
};
const shot = async (name, clip) => {
  await page.screenshot({ path: path.join(outDir, `${name}.png`), ...(clip ? { clip } : {}) });
  console.log("shot", name);
};
const mapClip = async () => {
  const b = await page.locator(".br-map").boundingBox();
  return { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 };
};
await page.mouse.click(W / 2, H / 2);
await page.evaluate(() => window.sim.takeOff?.());
await until((s) => s.phase !== "waiting" && s.phase !== "starting", "take-off");
await page.evaluate(() => window.sim.knifeSetup?.());
await until((s) => s.predicted.phase === "ground", "on foot", 30000);
await wait(2000);
// Cars SE and S (off the river to the north), a bike to the W, one car well beyond the radius (E, 700 m), the aircraft N.
const advance = async (ms) => {
  await page.evaluate((d) => window.sim.advance(d), ms);
  await wait(2500); // frames to draw it (software WebGL is slow)
};
const ids = await page.evaluate(() =>
  window.sim.enemyDrivers([
    [135, 220],
    [300, 150, "bike"],
    [190, 300],
    [90, 900],
  ]),
);
await page.evaluate(() => window.sim.enemyPlane(10, 450));
await advance(3000);
console.log(JSON.stringify(await page.evaluate(() => window.sim.enemyState())));
let m = await page.evaluate(() => window.sim.markers());
check("4 markers drawn (2 cars, the bike, the aircraft), not the car 900 m off", m.drawn === 4, m);
await shot("1-minimap", await mapClip());
await shot("1-full");
const before = await page.evaluate(() =>
  [...document.querySelectorAll(".br-map-vehicles path")].map((p) => p.getAttribute("transform")),
);
await advance(1000);
const after = await page.evaluate(() =>
  [...document.querySelectorAll(".br-map-vehicles path")].map((p) => p.getAttribute("transform")),
);
check(
  "the markers move",
  before.some((t, i) => t !== after[i]),
  { before: before[0], after: after[0] },
);
await shot("2-minimap-moved", await mapClip());
// The NE car's driver gets out: the car rolls on its circle, the marker goes.
console.log(JSON.stringify(await page.evaluate(() => window.sim.enemyState())));
const ids0 = (await page.evaluate(() => window.sim.markers())).vm;
const count0 = (await page.evaluate(() => window.sim.markers())).drawn;
await page.evaluate(() => window.sim.enemyLeave(0));
await advance(400);
m = await page.evaluate(() => window.sim.markers());
const listed = (vm) => (vm ?? []).filter((_, i) => i % 5 === 0);
check(
  "the marker goes when the driver gets out (the car rolls on)",
  m.drawn === count0 - 1 && (m.vm === null || !listed(m.vm).includes(ids[0])),
  { left: ids[0], before: count0, m, ids0 },
);
await shot("3-minimap-driver-out", await mapClip());
await page.evaluate(() => window.ui.open("map"));
await wait(3000);
await shot("4-tactical-map");
await page.evaluate(() => window.ui.open(null));
const cost = await page.evaluate(() => window.sim.markerBench(8, 6000));
check("8 markers cost under 50 µs a frame (sample + draw)", cost.usPerFrame < 50, cost);
check("no page errors", errors.filter((e) => !/tactical-map/.test(e)).length === 0, errors);
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify({ checks, errors }, null, 1));
console.log("ALLDONE");
await browser.close();
server.close();
