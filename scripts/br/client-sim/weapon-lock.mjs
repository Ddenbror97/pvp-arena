/**
 * The weapon lock after a Laser Sight (owner, 2026-11-29: "when i looted a laser sight and
 * putted it on the AK a bug happend, cant switch weapon from AWP to AK and cannot drop any
 * weapon"), in the real client and HUD against the in-page match: an AWP with a 15× scope and a
 * silencer in hand, an AK-47 with a silencer, an Extended Magazine and a Laser Sight looted and
 * dragged onto the AK; then the guns switched in the room and a gun dropped from the inventory.
 * After every step the HUD's kit must follow the room's (the client never locks up on this
 * kit). Switching is done in the room directly: under software WebGL (about one frame a
 * second) the sim's own input queue drops key presses, which says nothing about a real client.
 *
 *   SINGLE=1 node scripts/br/client-sim/weapon-lock.mjs [outDir] [--chromium=/path] [--size=800x450]
 *
 * (SINGLE=1: one browser process, which fits this machine's memory.)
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
    : "art/br/build/weapon-lock",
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
    ...(process.env.SINGLE ? ["--single-process", "--no-zygote"] : []),
  ],
});
// Reduced motion: software WebGL renders ~1 frame/s, so CSS fades would be caught mid-way.
const page = await browser.newPage({ viewport: { width: W, height: H }, reducedMotion: "reduce" });
// Headless Chromium cannot take the pointer: the client's own flag for these checks.
await page.addInitScript(() => (globalThis.__brAssumeLock = true));
// The low tier (half-size textures): the full client otherwise outgrows this machine's memory.
await page.addInitScript(() =>
  localStorage.setItem("br-tier-learnt-v2", JSON.stringify({ tier: "low", at: Date.now() })),
);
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
const kit = () => page.evaluate(() => window.sim.serverKit?.());
const hudKit = () => page.evaluate(() => window.ui.hud()?.kit ?? null);
const act = (a) => page.evaluate((x) => window.sim.arena.act(x), a);
const summary = (k) =>
  k && {
    active: k.active,
    guns: k.guns.map(
      (g) =>
        g &&
        `${g.item}:${g.optic ?? "-"}/${g.muzzle ?? "-"}/${g.extMag ?? "-"}/${g.laser ?? "-"}:${g.mag}`,
    ),
  };
const first = process.env.AK_FIRST ? ["ak47", null, "silencer"] : ["awp", "scope-15x", "silencer"];
const second = process.env.AK_FIRST ? ["awp", "scope-15x", "silencer"] : ["ak47", null, "silencer"];
await page.evaluate((g) => window.sim.giveGun?.(...g), first);
await wait(1500);
await page.evaluate((g) => window.sim.giveGun?.(...g), second);
await wait(1500);
// The Extended Magazine onto the AK (the AK in hand as it is picked up), then the AWP drawn.
await page.evaluate(() => window.sim.serverSelect(1));
await page.evaluate(() => window.sim.giveItem?.("mag-ext"));
await page.evaluate(() => window.sim.serverSelect(0));
await wait(1500);
console.log("kit before the laser", JSON.stringify(summary(await kit())));
/** After a step: the room's kit, the HUD's kit, and whether they agree. */
const agree = async (label) => {
  await wait(3000);
  const k = await kit();
  const hk = await hudKit();
  const z = await hud();
  console.log(
    label,
    "room",
    JSON.stringify(summary(k)),
    "hud",
    JSON.stringify(summary(hk)),
    "zone",
    JSON.stringify(z?.zone),
  );
  check(
    `${label}: the HUD follows the room`,
    JSON.stringify(summary(k)) === JSON.stringify(summary(hk)),
    { room: summary(k), hud: summary(hk) },
  );
  return k;
};
await page.evaluate(() => window.sim.serverSelect(1));
await agree("AK drawn (no laser)");
await page.evaluate(() => window.sim.serverSelect(0));
await agree("AWP drawn (no laser)");
// The laser looted with the AWP in hand.
await page.evaluate(() => window.sim.giveItem?.("laser"));
await agree("laser looted");
await shot("w1-laser-looted");
await page.evaluate(() => window.ui.open("inventory"));
await wait(2500);
const k0 = await kit();
if (k0.guns[0]?.laser) await act({ act: "move", slot: "laser0", to: "laser1" });
await agree("laser on the AK (inventory open)");
await shot("w2-inventory-laser-on-ak");
await page.evaluate(() => window.ui.open(null));
await page.evaluate(() => window.sim.serverSelect(1));
await agree("AK drawn with the laser");
await shot("w3-ak");
await page.evaluate(() => window.sim.serverSelect(0));
await agree("AWP drawn again");
await page.evaluate(() => window.ui.open("inventory"));
await wait(2000);
await act({ act: "dropEquip", slot: "gun0" });
await agree("after the drop");
await shot("w4-dropped");
await page.evaluate(() => window.ui.open(null));
check("no page errors", errors.length === 0, errors);
fs.writeFileSync(
  path.join(outDir, "report.json"),
  JSON.stringify({ shots, checks, errors }, null, 1),
);
console.log("ALLDONE");
await browser.close();
server.close();
