/**
 * Heals taken while driving (headless, real client and HUD against the in-page match): land,
 * get in the nearest car with Painkillers and Bandages at 40 health, drive, take Painkillers (8):
 * the HUD counts down and the use completes in the driver's seat (owner, 2026-12-06: it sat at
 * 0.0 seconds until you got out), the dose works; then Bandages the same way.
 *
 *   node scripts/br/client-sim/driving-pills-capture.mjs [outDir] [--chromium=/path] [--size=1280x720]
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
    : "art/br/build/driving-pills-sim",
);
const exe = process.argv.find((a) => a.startsWith("--chromium="))?.slice(11);
const [W, H] = (process.argv.find((a) => a.startsWith("--size="))?.slice(7) ?? "1600x900")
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
    // The spectator card's avatar looks players' frames up through the app's providers (auth,
    // the request): none here, so no frames.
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
// Reduced motion: software WebGL renders ~1 frame/s, so CSS fades would be caught mid-way.
const page = await browser.newPage({ viewport: { width: W, height: H }, reducedMotion: "reduce" });
// Headless Chromium cannot take the pointer: the client's own flag for these checks.
await page.addInitScript(() => (globalThis.__brAssumeLock = true));
const errors = [];
page.on("pageerror", (e) => (errors.push(String(e)), console.log("pageerror", String(e))));
page.on(
  "console",
  (m) => m.type() === "error" && !/status of 404/.test(m.text()) && errors.push(m.text()),
);
// Missing files are listed by URL (favicon.ico is the page's own, not the client's).
page.on("response", (r) => {
  if (r.status() === 404 && !r.url().endsWith("/favicon.ico")) errors.push(`404 ${r.url()}`);
});
await page.goto(`http://127.0.0.1:${server.address().port}/?vehicles=1`, {
  waitUntil: "domcontentloaded",
  timeout: 120000,
});
await page
  .waitForFunction(() => window.sim, null, { timeout: 180000 })
  .catch((e) => {
    console.log("errors so far", errors);
    throw e;
  });
await page.evaluate(() => window.sim.ready);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const status = () => page.evaluate(() => window.sim.status());
const hud = () =>
  page.evaluate(() => {
    const h = window.ui.hud();
    return h && { phase: h.phase, my: h.myPhase, zone: h.zone, nearby: h.nearby?.length ?? 0 };
  });
const until = async (pred, label, ms = 120000) => {
  const t = Date.now();
  for (;;) {
    const s = await status();
    if (pred(s)) return s;
    if (Date.now() - t > ms)
      throw new Error(`timed out waiting for ${label}: ${JSON.stringify(s)}`);
    await wait(250);
  }
};
const shots = [];
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, detail });
  console.log(ok ? "PASS" : "FAIL", name, detail === undefined ? "" : JSON.stringify(detail));
};
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `${name}.jpg`), quality: 84 });
  shots.push(name);
  console.log("shot", name);
};
const click = async (button) => {
  await page.mouse.down({ button });
  await wait(80);
  await page.mouse.up({ button });
};
await page.mouse.click(W / 2, H / 2);
await page.evaluate(() => window.sim.takeOff?.());
await until((s) => s.phase !== "waiting" && s.phase !== "starting", "take-off");
await page.evaluate(() => window.sim.knifeSetup?.());
await until((s) => s.predicted.phase === "ground", "on foot", 30000);
await wait(2000);
const clock = () => page.evaluate(() => window.sim.clock?.().clock ?? 0);
const untilClock = async (ms) => {
  const now = await clock();
  if (ms > now) await page.evaluate((d) => window.sim.advance?.(d), ms - now);
  await wait(2500);
};
const car = await page.evaluate(() => window.sim.toCar?.());
check("a car to get in", car >= 0, car);
await untilClock((await clock()) + 600);
check(
  "driving",
  !!(await page.evaluate(() => window.sim.car?.())),
  await page.evaluate(() => window.sim.car?.()),
);
await page.evaluate(() => window.sim.givePills?.(40));
await page.evaluate(() => window.sim.giveItem?.("bandage", 3));
// Drive off (W held) and take Painkillers on the move.
await page.keyboard.down("KeyW");
await untilClock((await clock()) + 1500);
const hudNow = () =>
  page.evaluate(() => {
    const h = window.ui.hud();
    return { heal: h?.heal ?? null, hp: h?.kit?.hp, regen: h?.regen ?? null };
  });
for (const [key, item, useMs] of [
  ["Digit8", "painkillers", 5000],
  ["Digit7", "bandage", 3000],
]) {
  await page.keyboard.press(key);
  await until((s) => s.myHeal === item, `the ${item} use`, 30000).catch(() => null);
  const c0 = await clock();
  await untilClock(c0 + useMs * 0.5);
  check(`${item}: counting down while driving`, !!(await hudNow()).heal, await hudNow());
  await shot(`${item}-1-counting-down`);
  await untilClock(c0 + useMs - 150);
  await shot(`${item}-2-last-moment`);
  await untilClock(c0 + useMs + 2500);
  const after = await hudNow();
  const driving = await page.evaluate(() => window.sim.car?.());
  check(`${item}: the use completed in the car`, !after.heal && !!driving, { after, driving });
  await shot(`${item}-3-done`);
}
const end = await hudNow();
check("health went up while driving", end.hp > 40, end);
await page.keyboard.up("KeyW");
check("no page errors", errors.filter((e) => !/tactical-map/.test(e)).length === 0, errors);
fs.writeFileSync(
  path.join(outDir, "report.json"),
  JSON.stringify({ shots, checks, errors }, null, 1),
);
console.log("ALLDONE");
await browser.close();
server.close();
