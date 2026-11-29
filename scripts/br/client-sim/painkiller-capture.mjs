/**
 * Painkillers in the battle royale (headless, real client and HUD against the in-page match):
 * land with an AK-47 and Painkillers at 40 health; start taking them (8) and stop (X): the hands
 * drop out, the gun comes back, nothing used; then the whole use on the M4: the first-person
 * hands at each step, the HUD's progress, no health before the use completes, then the dose
 * working by the health bar. Screenshots and checks.
 *
 *   node scripts/br/client-sim/painkiller-capture.mjs [outDir] [--chromium=/path] [--size=1280x720]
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
    : "art/br/build/painkiller-sim",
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
    loader: { ".css": "empty" },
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
await page.goto(`http://127.0.0.1:${server.address().port}/`, {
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
await wait(3000);
// The other player 2.6 m in front, facing you; your AK out; Painkillers for both at 40 HP.
await page.evaluate(() => window.sim.laserOther?.(2.6, 0.4, 0.15, -0.1, "m4"));
await page.evaluate(() => window.sim.giveGun?.("ak47", "sight-red", null, null));
await page.evaluate(() => window.sim.givePills?.(40));
await page.evaluate(() => window.sim.face?.(0.6, -0.05));
await wait(3000);
const hp = () => page.evaluate(() => window.ui.hud()?.kit?.hp ?? null);
// The in-page match steps on the page's timers, slower than the wall clock under the software
// renderer: every wait below is on the match's own clock.
const clock = () => page.evaluate(() => window.sim.clock?.().clock ?? 0);
const untilClock = async (ms) => {
  const now = await clock();
  if (ms > now) await page.evaluate((d) => window.sim.advance?.(d), ms - now);
  // A few frames for the client to draw the new state.
  await wait(2500);
};
const viewmodelUp = () => page.evaluate(() => window.sim.painkillersReady?.() ?? null);
check("the hands' clip is loaded", (await viewmodelUp()) !== false, await viewmodelUp());
// The whole use on the Police sleeves (the M4).
await page.evaluate(() => window.sim.giveGun?.("m4", "sight-red", null, null));
await wait(2500);
await page.keyboard.press("Digit8");
await until((s) => s.myHeal === "painkillers", "the use", 30000).catch(() => null);
let c0 = await clock();
for (const [ms, name] of [
  [250, "p0-gun-down"],
  [800, "p1-bottle-up"],
  [1300, "p2-lid"],
  [2350, "p3-pour"],
  [2900, "p4-to-mouth"],
  [4000, "p5-closing"],
  [4750, "p6-gun-up"],
]) {
  await untilClock(c0 + ms);
  await shot(name);
  if (ms === 2350) {
    const during = await page.evaluate(() => {
      const h = window.ui.hud();
      return { heal: h?.heal?.item ?? null, hp: h?.kit?.hp };
    });
    check('the HUD shows "Taking Painkillers…"', during.heal === "Taking Painkillers…", during);
    check("no health before the use completes", during.hp === 40, during);
  }
}
await untilClock(c0 + 5000 + 2600);
await wait(1500);
const after = await page.evaluate(() => {
  const h = window.ui.hud();
  return { regen: h?.regen ?? null, hp: h?.kit?.hp, heal: h?.heal ?? null };
});
check(
  "the dose is working (countdown by the health bar)",
  !!after.regen && after.regen.left > 20,
  after,
);
await shot("p7-dose");
const drawnRegen = await page.evaluate(() => !!document.querySelector(".br-regen"));
check("the dose indicator is drawn", drawnRegen);
check("health rising 2 a second (server)", after.hp > 40 && after.hp <= 48, after.hp);
// A use cut short (X) on the AK's sleeves (the Terrorist's smock): the hands drop out with the
// bottle, the gun comes back, nothing is used.
await page.evaluate(() => window.sim.giveGun?.("ak47", "sight-red", null, null));
await page.evaluate(() => window.sim.givePills?.(40));
await wait(2500);
await page.keyboard.press("Digit8");
await until((s) => s.myHeal === "painkillers", "the use", 30000).catch(() => null);
c0 = await clock();
await untilClock(c0 + 1300);
await shot("c1-jacket-lid");
await untilClock(c0 + 2350);
await shot("c2-jacket-pour");
await page.keyboard.press("KeyX");
await untilClock(c0 + 2350 + 130);
await shot("c3-cancel-dropping");
await untilClock(c0 + 2350 + 900);
await shot("c4-cancel-gun-back");
const cancelled = await page.evaluate(() => {
  const h = window.ui.hud();
  return { heal: h?.heal ?? null, hp: h?.kit?.hp, regen: h?.regen ?? null };
});
check("stopped with nothing used", !cancelled.heal && cancelled.hp === 40, cancelled);
check("no page errors", errors.filter((e) => !/tactical-map/.test(e)).length === 0, errors);
fs.writeFileSync(
  path.join(outDir, "report.json"),
  JSON.stringify({ shots, checks, errors }, null, 1),
);
console.log("ALLDONE");
await browser.close();
server.close();
