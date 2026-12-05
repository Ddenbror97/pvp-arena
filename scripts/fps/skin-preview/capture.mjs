/**
 * node scripts/fps/skin-preview/capture.mjs <outDir> [--sheets] [--bench] [--serve]
 *
 *  --sheets  every skin on both rigs: front/back/side/diagonal/above/below/close-up, then the
 *            poses (run, crouch, prone, crawl, swim, canopy, bike, zip, reload, death), the
 *            lighting presets and the battle royale gear; PNG sheets per rig and skin.
 *  --bench   frame time, draw calls and triangles with 1/2/10/25/50 operators, default vs skins.
 *  SKINS / BENCH_SKINS (comma lists) pick the skins; BENCH_N the crowd sizes, BENCH_S seconds.
 *  --lods    a skin's levels of detail in the game's renderer (SKINS, default mad_joker): the
 *            level and triangles drawn from 3 to 90 m at the game's 70° view, a shot at each,
 *            and the same distances through a 4x scope (the level held by the size on screen).
 *  --packs   the backpack skins (backpack-skins.ts) worn: each skin on each pack level on both
 *            rigs from the back, three-quarter and side, in the motion poses, and one skinned
 *            pack on every character skin (PACK_SKINS, PACK_CHARS, PACK_POSES pick).
 *  --serve   keep the page up for a browser: http://localhost:<port>/?ui
 * Headless Chromium on SwiftShader (software): relative numbers only, not a graphics card.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const args = process.argv.slice(2);
const outDir = path.resolve(
  args.find((a) => !a.startsWith("--")) ?? "art/blender/skins/build/preview",
);
fs.mkdirSync(outDir, { recursive: true });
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
await new Promise((r) => server.listen(Number(process.env.PORT ?? 0), r));
const port = server.address().port;
if (args.includes("--serve")) {
  console.log(`skin preview: http://localhost:${port}/?ui`);
  await new Promise(() => {});
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const size = { width: Number(process.env.W ?? 480), height: Number(process.env.H ?? 640) };
const page = await browser.newPage({ viewport: size });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on(
  "console",
  (m) => m.type() === "error" && !/GPU stall/.test(m.text()) && console.log("console", m.text()),
);
page.on("response", (r) => r.status() >= 400 && console.log("http", r.status(), r.url()));
await page.goto(`http://localhost:${port}/?w=${size.width}&h=${size.height}`);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
await page.evaluate(() => window.ready);
const shot = async (name, o) => {
  const info = await page.evaluate((o) => window.show(o), o);
  const file = path.join(outDir, `${name}.png`);
  await page.locator("canvas").screenshot({ path: file });
  return { file, ...info };
};
const report = { shots: [], bench: [] };
if (args.includes("--sheets")) {
  const skins = (
    process.env.SKINS ??
    "shadow_operator,desert_raider,woodland_ghillie,azrael_death_stalker,the_enforcer,neon_maverick"
  ).split(",");
  for (const seat of ["A", "B"])
    for (const skin of skins) {
      const rig = seat === "A" ? "police" : "terrorist";
      for (const view of [
        "front",
        "back",
        "left",
        "right",
        "diag",
        "back-diag",
        "above",
        "below",
        "close",
      ])
        report.shots.push(await shot(`${skin}-${rig}-view-${view}`, { seat, skin, view }));
      for (const pose of [
        "run",
        "sprint",
        "strafe",
        "crouch",
        "crouch-walk",
        "reload",
        "aim",
        "prone",
        "crawl",
        "swim",
        "canopy",
        "bike",
        "zip",
        "jump",
        "death",
      ])
        for (const view of ["diag", "left"])
          report.shots.push(
            await shot(`${skin}-${rig}-pose-${pose}-${view}`, { seat, skin, pose, view }),
          );
      for (const light of ["dark-interior", "forest", "mountain", "sand", "industrial", "mine"])
        report.shots.push(
          await shot(`${skin}-${rig}-light-${light}`, { seat, skin, view: "diag", light }),
        );
      for (const gear of [0, 21, 42, 63])
        report.shots.push(
          await shot(`${skin}-${rig}-br-gear${gear}`, { seat, skin, view: "diag", br: true, gear }),
        );
    }
  for (const seat of ["A", "B"])
    for (const light of ["day", "dark-interior", "sand", "forest"])
      report.shots.push(
        await shot(`compare-${seat === "A" ? "police" : "terrorist"}-${light}`, {
          seat,
          skin: "default",
          row: ["default", ...skins],
          view: "front",
          light,
        }),
      );
}
if (args.includes("--packs")) {
  // gear: the pack's level × 16 + the skin's code × 67108864 (backpack-skins.ts BR_PACK_SKIN_UNIT).
  const codes = { default: 0, molten_core: 1, cosmic_infinity: 2, rgb_hyperdrive: 3 };
  const packs = (process.env.PACK_SKINS ?? "molten_core,cosmic_infinity,rgb_hyperdrive").split(",");
  for (const pack of packs)
    for (const lv of [1, 2, 3])
      for (const seat of ["A", "B"])
        for (const view of ["back", "back-diag", "left"])
          report.shots.push(
            await shot(`pack-${pack}-L${lv}-${seat === "A" ? "police" : "terrorist"}-${view}`, {
              seat,
              skin: "default",
              view,
              br: true,
              gear: 16 * lv + 67108864 * codes[pack],
            }),
          );
  for (const pack of packs)
    for (const pose of (
      process.env.PACK_POSES ??
      "run,sprint,crouch,crouch-walk,prone,crawl,swim,canopy,bike,zip,jump,death"
    ).split(","))
      report.shots.push(
        await shot(`pack-${pack}-L3-pose-${pose}`, {
          seat: "B",
          skin: "default",
          pose,
          view: "back-diag",
          br: true,
          gear: 48 + 67108864 * codes[pack],
        }),
      );
  const chars = process.env.PACK_CHARS
    ? process.env.PACK_CHARS.split(",")
    : await page.evaluate(() => window.skins);
  for (const skin of chars)
    for (const seat of ["A", "B"])
      report.shots.push(
        await shot(`pack-on-${skin}-${seat === "A" ? "police" : "terrorist"}`, {
          seat,
          skin,
          view: "back-diag",
          br: true,
          gear:
            16 * ((chars.indexOf(skin) % 3) + 1) +
            67108864 * codes[packs[chars.indexOf(skin) % packs.length]],
        }),
      );
}
if (args.includes("--quick")) {
  for (const seat of ["A", "B"]) {
    const rig = seat === "A" ? "police" : "terrorist";
    report.shots.push(
      await shot(`q-${rig}-row-front`, {
        seat,
        skin: "default",
        row: [
          "default",
          "shadow_operator",
          "desert_raider",
          "woodland_ghillie",
          "azrael_death_stalker",
          "the_enforcer",
          "neon_maverick",
        ],
        view: "front",
      }),
    );
    report.shots.push(
      await shot(`q-${rig}-row-back`, {
        seat,
        skin: "default",
        row: [
          "default",
          "shadow_operator",
          "desert_raider",
          "woodland_ghillie",
          "azrael_death_stalker",
          "the_enforcer",
          "neon_maverick",
        ],
        view: "back",
      }),
    );
    for (const pose of (process.env.POSES ?? "run,crouch-walk,prone,bike").split(","))
      report.shots.push(
        await shot(`q-${rig}-row-${pose}`, {
          seat,
          skin: "default",
          row: [
            "default",
            "shadow_operator",
            "desert_raider",
            "woodland_ghillie",
            "azrael_death_stalker",
            "the_enforcer",
            "neon_maverick",
          ],
          pose,
          view: "diag",
        }),
      );
  }
}
if (args.includes("--lods")) {
  report.lods = [];
  const scope = (2 * Math.atan(Math.tan((70 * Math.PI) / 360) / 4) * 180) / Math.PI;
  for (const skin of (process.env.SKINS ?? "mad_joker").split(","))
    for (const seat of ["A", "B"])
      for (const distance of [3, 6, 10, 16, 22, 30, 45, 60, 90])
        for (const [view, fov] of [
          ["eye", 70],
          ["scope4x", scope],
        ]) {
          const r = await page.evaluate((o) => window.lodProbe(o), { seat, skin, distance, fov });
          const rig = seat === "A" ? "police" : "terrorist";
          const file = path.join(outDir, `lod-${skin}-${rig}-${view}-${distance}m.png`);
          await page.locator("canvas").screenshot({ path: file });
          const row = { skin, rig, view, distance, ...r, file };
          console.log(JSON.stringify(row));
          report.lods.push(row);
        }
}
if (args.includes("--bench")) {
  const seconds = Number(process.env.BENCH_S ?? 4);
  for (const n of (process.env.BENCH_N ?? "1,2,10,25,50").split(",").map(Number))
    for (const skin of (
      process.env.BENCH_SKINS ??
      "default,shadow_operator,desert_raider,woodland_ghillie,azrael_death_stalker,the_enforcer,neon_maverick"
    ).split(",")) {
      const r = await page.evaluate((o) => window.bench(o), { seat: "mixed", skin, n, seconds });
      console.log(JSON.stringify(r));
      report.bench.push(r);
    }
}
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 1));
await browser.close();
server.close();
console.log("wrote", outDir);
