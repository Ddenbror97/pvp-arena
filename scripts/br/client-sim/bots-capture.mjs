/**
 * Bots playing (headless, real client against the in-page match with its loot rolled; owner
 * 2026-12-10: bots should loot and move "like humans", not stand still in buildings). A few
 * minutes after take-off: watch bots that are looting inside a building (the spectator's view of
 * them), and stand beside a town to see them come and go. Each shot's caption (what the bot was
 * doing, and its loot so far) goes in report.json.
 *
 *   node scripts/br/client-sim/bots-capture.mjs [outDir] [--chromium=/path] [--size=1280x720]
 *     [--minutes=3]
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(
  process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "art/br/build/bots-sim",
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
await page.goto(`http://127.0.0.1:${server.address().port}/?vehicles=1&loot=1`, {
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
const clock = () => page.evaluate(() => window.sim.clock?.().clock ?? 0);
const untilClock = async (ms) => {
  const now = await clock();
  if (ms > now) await page.evaluate((d) => window.sim.advance?.(d), ms - now);
  await wait(2500);
};
const minutes = Number(process.argv.find((a) => a.startsWith("--minutes="))?.slice(10) ?? 3);
const advance = async (ms) => {
  for (let left = ms; left > 0; left -= 10_000)
    await page.evaluate((d) => window.sim.advance?.(d), Math.min(10_000, left));
};
// Bots land and loot: the match a few minutes on.
await advance(minutes * 60_000);
await wait(1500);
/** The bots on foot now: where, what they are doing, what they carry, under a roof or not. */
const bots = () =>
  page.evaluate(() => {
    const { state, world } = window.sim.internals();
    return state.seats
      .filter((s) => s.bot && !s.dead && s.body.phase === "ground")
      .map((s) => {
        const m = state.minds[s.seat];
        const b = s.body;
        const item = m.goalItem !== null ? state.loot.items.get(m.goalItem) : undefined;
        return {
          seat: s.seat,
          x: b.x,
          y: b.y,
          z: b.z,
          mode: m.mode,
          roof: !!world.raycast(b.x, b.y + 1.7, b.z, 0, 1, 0, 25),
          path: m.path ? m.path.length / 3 : 0,
          goal: item ? { item: item.item, dy: Math.round((item.y - b.y) * 10) / 10 } : null,
          guns: s.kit.guns.filter(Boolean).map((g) => g.item),
          vest: s.kit.armour.vest?.item ?? null,
          helmet: s.kit.armour.helmet?.item ?? null,
          bag: s.kit.bag.map((x) => x.item),
        };
      });
  });
const all = await bots();
console.log(
  "bots on foot",
  all.length,
  "modes",
  JSON.stringify(all.reduce((m, b) => ((m[b.mode] = (m[b.mode] ?? 0) + 1), m), {})),
);
// Watch looters inside buildings: one going up or down a floor first, then others.
const looters = all
  .filter((b) => b.mode === "loot" && b.roof)
  .sort((a, b) => Math.abs(b.goal?.dy ?? 0) - Math.abs(a.goal?.dy ?? 0) || b.path - a.path);
const captions = [];
let n = 0;
for (const bot of looters.slice(0, Number(process.env.WATCH ?? 3))) {
  await page.evaluate((seat) => window.sim.spectate?.(seat), bot.seat);
  await wait(4000);
  for (let k = 0; k < 3; k++) {
    const now = (await bots()).find((b) => b.seat === bot.seat);
    if (!now) break;
    const name = `${++n}-bot${bot.seat}-${now.mode}`;
    await shot(name);
    captions.push({ shot: name, ...now });
    console.log(name, JSON.stringify(now));
    await advance(2500);
    await wait(3500);
  }
}
check("bots looting inside buildings", looters.length > 0, looters.length);
// Then from beside a town: a few bots on foot close together, seen from 18 m off, a little up.
const groups = (await bots())
  .map((b, _, list) => ({
    b,
    near: list.filter((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < 45),
  }))
  .filter((g) => g.near.length >= 1)
  .sort((x, y) => y.near.length - x.near.length);
for (const g of groups.slice(0, 2)) {
  const pts = [g.b, ...g.near];
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length,
    cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
  // Stand where the view onto them is clearest: of eight places round them, the one with the
  // most of them in sight.
  const spot = await page.evaluate(
    ({ cx, cz, pts }) => {
      const { world, hf } = window.sim.internals();
      let best = null;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const x = cx + Math.cos(a) * 22,
          z = cz + Math.sin(a) * 22;
        const y = world.supportAt(x, z, 0.35, hf.heightAt(x, z) + 30);
        if (world.blocked(x, y + 0.05, z, 1.8, 0.35)) continue;
        const seen = pts.filter((p) => {
          const dx = p.x - x,
            dy = p.y + 1 - (y + 1.6),
            dz = p.z - z;
          const d = Math.hypot(dx, dy, dz);
          const hit = world.raycast(x, y + 1.6, z, dx, dy, dz, d);
          return !hit || hit.distance > d - 0.5;
        }).length;
        if (!best || seen > best.seen) best = { x, z, y, seen };
      }
      return best;
    },
    { cx, cz, pts },
  );
  if (!spot) continue;
  await page.evaluate(
    () => (window.sim.internals().state.seats[window.sim.internals().me].dead = false),
  );
  await page.evaluate(({ x, z, y }) => window.sim.place?.(x, z, y + 0.01, y + 1), spot);
  const yaw = Math.atan2(-(cx - spot.x), -(cz - spot.z));
  await page.evaluate((yaw) => window.sim.face?.(yaw, -0.08), yaw);
  await wait(9000);
  for (let k = 0; k < 2; k++) {
    const now = await bots();
    const seen = now.filter((b) => Math.hypot(b.x - cx, b.z - cz) < 45);
    const name = `${++n}-town-${seen.length}-bots`;
    await page.evaluate((yaw) => window.sim.face?.(yaw, -0.08), yaw);
    await wait(2500);
    await shot(name);
    captions.push({
      shot: name,
      bots: seen.map((b) => ({ seat: b.seat, mode: b.mode, guns: b.guns, vest: b.vest })),
    });
    console.log(name, JSON.stringify(seen.map((b) => [b.seat, b.mode, b.guns.join("+")])));
    await advance(2000);
  }
}
check("no page errors", errors.filter((e) => !/tactical-map/.test(e)).length === 0, errors);
fs.writeFileSync(
  path.join(outDir, "report.json"),
  JSON.stringify({ shots, checks, errors, captions, all }, null, 1),
);
console.log("ALLDONE");
await browser.close();
server.close();
