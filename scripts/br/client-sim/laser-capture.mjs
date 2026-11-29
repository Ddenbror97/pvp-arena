/**
 * The Laser Sight in the battle royale (headless, real client and HUD against the in-page
 * match): land, an AK-47 with a red dot and a laser; its beam and dot in first person (idle,
 * aimed, looking down at the ground, switched off and on with L), then another player's beam
 * crossing the view and pointed at you, and the drawn beam and dot counts. Screenshots and
 * checks.
 *
 *   node scripts/br/client-sim/laser-capture.mjs [outDir] [--chromium=/path] [--size=1280x720]
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(
  process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "art/br/build/laser-sim",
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
// The other player out of the way first (behind you), then your AK with its laser.
await page.evaluate(() => window.sim.laserOther?.(-30, 0, 0, 0, "m4"));
await page.evaluate(() => window.sim.giveGun?.("ak47", "sight-red", null, "laser"));
await wait(3000);
const drawn = () => page.evaluate(() => window.sim.laserDrawn?.() ?? null);
await page.evaluate(() => window.sim.face?.(0, -0.12));
await wait(2500);
await shot("l1-hip");
const on = await drawn();
check("your beam and its dot are drawn", on?.beams >= 1 && on?.dots >= 1, on);
check(
  "the crosshair is the laser's (tighter)",
  await page.evaluate(() => !!document.querySelector(".br-laser-on .duel-crosshair")),
);
await page.evaluate(() => window.sim.face?.(0, -0.45));
await wait(2500);
await shot("l2-down");
await page.mouse.down({ button: "right" });
await wait(2000);
await shot("l3-aim");
await page.mouse.up({ button: "right" });
await wait(1000);
await page.keyboard.press("KeyL");
await wait(2500);
check("L switches it off (server)", await page.evaluate(() => window.sim.laserOff?.()));
const off = await drawn();
check("one beam fewer with it off", off?.beams === on.beams - 1, { on, off });
await shot("l4-off");
await page.keyboard.press("KeyL");
await wait(2500);
check("L switches it on again", !(await page.evaluate(() => window.sim.laserOff?.())));
// Another player's laser: 9 m ahead, 4 m to the right, turned to point across your view.
await page.evaluate(() => window.sim.face?.(0, -0.05));
await page.evaluate(() => window.sim.laserOther?.(9, 4, -1.1, -0.08));
await wait(3500);
await shot("l5-other-across");
check("their beam is drawn too", (await drawn())?.beams >= 2, await drawn());
// Pointed at you (their dot on your body is hidden to you: their beam comes at the camera).
await page.evaluate(() => window.sim.laserOther?.(9, 2, 0.2, -0.04));
await wait(3500);
await shot("l6-other-at-you");
// Their laser on the ground near you, your own off.
await page.keyboard.press("KeyL");
await page.evaluate(() => window.sim.laserOther?.(7, -3, 0.5, -0.3));
await wait(3500);
await shot("l7-other-ground");
// The cost (owner's spec: "performance with multiple nearby players using laser sights"): the
// frames' drawLasers time with 24 armed players in view, their lasers off, then on.
const cost = async (on) => {
  await page.evaluate((o) => window.sim.laserCrowd?.(24, o), on);
  await wait(3000);
  const a = await drawn();
  await wait(8000);
  const b = await drawn();
  return {
    beams: b.beams,
    dots: b.dots,
    msPerFrame: +((b.ms - a.ms) / Math.max(1, b.frames - a.frames)).toFixed(3),
    frames: b.frames - a.frames,
  };
};
await page.keyboard.press("KeyL");
const crowdOff = await cost(false);
const crowdOn = await cost(true);
await shot("l8-crowd");
console.log("laser cost", JSON.stringify({ crowdOff, crowdOn }));
check("a crowd's lasers drawn (up to the cap)", crowdOn.beams >= 4, crowdOn);
fs.writeFileSync(path.join(outDir, "cost.json"), JSON.stringify({ crowdOff, crowdOn }, null, 1));
check("no page errors", errors.length === 0, errors);
fs.writeFileSync(
  path.join(outDir, "report.json"),
  JSON.stringify({ shots, checks, errors }, null, 1),
);
console.log("ALLDONE");
await browser.close();
server.close();
