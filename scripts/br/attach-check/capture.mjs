/** node scripts/br/attach-check/capture.mjs [outDir] — screenshots every gun with attachments. */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const outDir = path.resolve(process.argv[2] ?? "art/br/build/attach-check");
fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/attach-check/entry.ts")],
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
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
await page.evaluate(() => window.ready);
const cases = JSON.parse(process.argv[3] ?? "null") ?? [
  ["ak-bare", { item: "ak47", mag: 30, optic: null, muzzle: null }, false],
  ["ak-red-silencer", { item: "ak47", mag: 30, optic: "sight-red", muzzle: "silencer" }, false],
  ["ak-red-aim", { item: "ak47", mag: 30, optic: "sight-red", muzzle: "silencer" }, true],
  ["m4-bare", { item: "m4", mag: 30, optic: null, muzzle: null }, false],
  ["m4-red-comp", { item: "m4", mag: 30, optic: "sight-red", muzzle: "compensator" }, false],
  ["m4-red-aim", { item: "m4", mag: 30, optic: "sight-red", muzzle: "compensator" }, true],
  ["m4-silencer", { item: "m4", mag: 30, optic: "scope-4x", muzzle: "silencer" }, false],
  ["awp-bare", { item: "awp", mag: 5, optic: null, muzzle: null }, false],
  ["awp-red-flash", { item: "awp", mag: 5, optic: "sight-red", muzzle: "flash-hider" }, false],
  ["ak-6x", { item: "ak47", mag: 30, optic: "scope-6x", muzzle: "compensator" }, false],
  ["side-ak", { item: "ak47", mag: 30, optic: "sight-red", muzzle: "silencer" }, false, true],
  ["side-m4", { item: "m4", mag: 30, optic: "scope-4x", muzzle: "compensator" }, false, true],
  ["side-m4s", { item: "m4", mag: 30, optic: null, muzzle: "silencer" }, false, true],
  ["side-awp", { item: "awp", mag: 5, optic: "scope-6x", muzzle: "flash-hider" }, false, true],
  // Battle royale Hunting Rifle: its own 3× scope, or any optic and muzzle device (as the AWP).
  ["hunting-bare", { item: "hunting", mag: 5, optic: null, muzzle: null }, false],
  ["hunting-silencer", { item: "hunting", mag: 5, optic: null, muzzle: "silencer" }, false],
  [
    "hunting-6x-silencer",
    { item: "hunting", mag: 5, optic: "scope-6x", muzzle: "silencer" },
    false,
  ],
  ["side-hunting", { item: "hunting", mag: 5, optic: null, muzzle: "silencer" }, false, true],
  [
    "side-hunting-6x",
    { item: "hunting", mag: 5, optic: "scope-6x", muzzle: "flash-hider" },
    false,
    true,
  ],
  // Battle royale MP5 (every attachment) and Desert Eagle (a red dot only).
  ["mp5-bare", { item: "mp5", mag: 30, optic: null, muzzle: null }, false],
  ["mp5-iron-aim", { item: "mp5", mag: 30, optic: null, muzzle: null }, true],
  ["mp5-red-silencer", { item: "mp5", mag: 30, optic: "sight-red", muzzle: "silencer" }, false],
  ["mp5-red-aim", { item: "mp5", mag: 30, optic: "sight-red", muzzle: "silencer" }, true],
  ["mp5-red-comp-aim", { item: "mp5", mag: 30, optic: "sight-red", muzzle: "compensator" }, true],
  ["side-mp5", { item: "mp5", mag: 30, optic: "sight-red", muzzle: "silencer" }, false, true],
  ["side-mp5-bare", { item: "mp5", mag: 30, optic: null, muzzle: null }, false, true],
  ["deagle-bare", { item: "deagle", mag: 7, optic: null, muzzle: null }, false],
  ["deagle-iron-aim", { item: "deagle", mag: 7, optic: null, muzzle: null }, true],
  ["deagle-red", { item: "deagle", mag: 7, optic: "sight-red", muzzle: null }, false],
  ["deagle-red-aim", { item: "deagle", mag: 7, optic: "sight-red", muzzle: null }, true],
  ["side-deagle-red", { item: "deagle", mag: 7, optic: "sight-red", muzzle: null }, false, true],
  ["spas12-bare", { item: "spas12", mag: 8, optic: null, muzzle: null }, false],
  ["spas12-iron-aim", { item: "spas12", mag: 8, optic: null, muzzle: null }, true],
  [
    "spas12-red-silencer",
    { item: "spas12", mag: 8, optic: "sight-red", muzzle: "silencer" },
    false,
  ],
  ["spas12-red-aim", { item: "spas12", mag: 8, optic: "sight-red", muzzle: "silencer" }, true],
  [
    "spas12-red-comp-aim",
    { item: "spas12", mag: 8, optic: "sight-red", muzzle: "compensator" },
    true,
  ],
  [
    "spas12-red-flash-aim",
    { item: "spas12", mag: 8, optic: "sight-red", muzzle: "flash-hider" },
    true,
  ],
  ["side-spas12", { item: "spas12", mag: 8, optic: "sight-red", muzzle: "silencer" }, false, true],
  ["side-spas12-bare", { item: "spas12", mag: 8, optic: null, muzzle: null }, false, true],
];
// Optic seats (`--gaps`): every optic on every gun, the gap under it in mm (entry.ts `gap`).
if (process.argv.includes("--gaps")) {
  const guns = { ak47: 30, m4: 30, awp: 5, hunting: 5, mp5: 30, deagle: 7, spas12: 8 };
  const optics = JSON.parse(
    process.argv.find((a) => a.startsWith("--optics="))?.slice(9) ??
      '["sight-red","scope-4x","scope-6x","scope-15x"]',
  );
  const rows = [];
  for (const [item, mag] of Object.entries(guns))
    for (const optic of optics) {
      const gun = { item, mag, optic, muzzle: null };
      const fits = await page.evaluate(([g]) => window.show(g, false, true), [gun]);
      if (!fits) continue;
      const g = await page.evaluate((o) => window.gap(o), optic);
      // Daylight as seen from the side, close up on the optic (closeup: the gun moved near).
      await page.evaluate(
        ([gg]) => {
          window.closeup = [0.2, -0.05, -0.3];
          window.show(gg, false, true);
          return true;
        },
        [gun],
      );
      const d = await page.evaluate((o) => window.daylight(o), optic);
      await page.evaluate(() => {
        window.closeup = undefined;
      });
      // From behind, as the player sees it (entry.ts `rear`).
      await page.evaluate(([gg]) => window.show(gg, false, false), [gun]);
      const back = await page.evaluate((o) => (window.rear(o) ? window.daylight(o) : null), optic);
      if (back)
        Object.assign(d ?? {}, { rearOpen: back.open, rearCols: back.cols, rearMm: back.worstMm });
      if (g) rows.push({ gun: item, optic, ...g, ...(d ?? {}) });
    }
  console.table(rows);
  fs.writeFileSync(path.join(outDir, "gaps.json"), JSON.stringify(rows, null, 1));
}
for (const [name, gun, aim, side, closeup] of cases) {
  // (A fifth entry, [x, y, zoom]: a side view's close-up on that point.)
  await page.evaluate(
    ([g, a, s, c]) => {
      // (closeup "rear": the player's view of the optic's seat, entry.ts `rear`.)
      window.closeup = c === "rear" ? undefined : (c ?? undefined);
      window.show(g, a, s);
      if (c === "rear") {
        window.rear(g.optic);
        window.redraw();
      }
      return true;
    },
    [gun, aim, side, closeup],
  );
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
}
// Spent cases (`--eject`): one shot per gun, the case shortly after leaving the port.
if (process.argv.includes("--eject"))
  for (const [name, gun] of [
    ["eject-ak", { item: "ak47", mag: 30, optic: null, muzzle: null }],
    ["eject-mp5", { item: "mp5", mag: 30, optic: null, muzzle: null }],
    ["eject-deagle", { item: "deagle", mag: 7, optic: null, muzzle: null }],
    ["eject-spas12", { item: "spas12", mag: 8, optic: null, muzzle: null }],
  ])
    for (const ms of [60, 150]) {
      await page.evaluate(([g, t]) => window.eject(g, t), [gun, ms]);
      await page.screenshot({ path: path.join(outDir, `${name}-${ms}.png`) });
    }
// Worn gear (`--gear`): helmet/vest/backpack levels on both characters, front and back.
if (process.argv.includes("--gear")) {
  await page.evaluate(() => window.thirdReady);
  // SKIN=<id>: the characters in that character skin (no helmet or vest drawn over a skin).
  if (process.env.SKIN) {
    await page.evaluate((id) => (window.skin(0, id), window.skin(1, id)), process.env.SKIN);
    await page.waitForTimeout(3000);
  }
  await page.evaluate(() => window.third(0, null, "side", 21));
  await page.evaluate(() => window.third(1, null, "side", 21));
  console.log("helmet fit", JSON.stringify(await page.evaluate(() => window.helmetFit())));
  console.log("torso fit", JSON.stringify(await page.evaluate(() => window.torsoFit())));
  for (const seat of [0, 1])
    console.log(
      "grip gap",
      seat,
      JSON.stringify(await page.evaluate((s) => window.gripGap(s), seat)),
    );
  // GEAR_CODES=4,16 renders single pieces (helmet + 4 × vest + 16 × backpack) instead of the
  // three full sets, named gear-<character>-c<code>-<view>.png.
  const sets = process.env.GEAR_CODES
    ? process.env.GEAR_CODES.split(",").map((c) => [`c${c}`, +c])
    : [1, 2, 3].map((lv) => [lv, lv + lv * 4 + lv * 16]);
  for (const seat of [0, 1])
    for (const [name, code] of sets)
      for (const view of (process.env.GEAR_VIEWS ?? "front,back,side,top,torso").split(",")) {
        const gun = { item: "ak47", mag: 30, optic: null, muzzle: null };
        await page.evaluate(([s, g, v, c]) => window.third(s, g, v, c), [seat, gun, view, code]);
        await page.screenshot({
          path: path.join(outDir, `gear-${seat ? "masked" : "police"}-${name}-${view}.png`),
        });
      }
}
// The beam alone (`--beam`): laser-beam.ts over the grid.
if (process.argv.includes("--beam")) {
  console.log("beam", await page.evaluate(() => window.laserBeam()));
  await page.screenshot({ path: path.join(outDir, "beam.png") });
}
// Laser Sight (`--laser`): every gun with it, in first person, broadside and close on its
// mount, and in a character's hands (attachment-fit.ts LASER_MOUNTS).
if (process.argv.includes("--laser")) {
  await page.evaluate(() => window.thirdReady);
  const guns = [
    ["ak47", 30, "sight-red", "silencer"],
    ["m4", 30, "scope-4x", "compensator"],
    ["awp", 5, "scope-6x", null],
    ["hunting", 5, null, null],
    ["mp5", 30, "sight-red", null],
    ["spas12", 8, "sight-red", null],
    ["deagle", 7, "sight-red", null],
  ];
  const only = process.env.LASER_GUNS?.split(",");
  for (const [item, mag, optic, muzzle] of guns) {
    if (only && !only.includes(item)) continue;
    const gun = { item, mag, optic, muzzle, laser: "laser" };
    for (const [view, aim, side, close] of [
      ["fp", false, false, undefined],
      ["ads", true, false, undefined],
      ["side", false, true, undefined],
      [
        "close",
        false,
        true,
        process.env.LASER_CLOSE ? JSON.parse(process.env.LASER_CLOSE) : undefined,
      ],
    ]) {
      if (view === "close" && !close) continue;
      await page.evaluate(
        ([g, a, s, c]) => {
          window.closeup = c;
          window.show(g, a, s);
          window.closeup = undefined;
          return true;
        },
        [gun, aim, side, close],
      );
      await page.screenshot({ path: path.join(outDir, `laser-${item}-${view}.png`) });
    }
    for (const view of ["close", "left", "front"]) {
      await page.evaluate(([g, v]) => window.third(0, g, v), [gun, view]);
      await page.screenshot({ path: path.join(outDir, `laser-${item}-tp-${view}.png`) });
    }
  }
}
// Third person (`--third`): other players' guns with attachments.
if (process.argv.includes("--third")) {
  await page.evaluate(() => window.thirdReady);
  const third = [
    ["tp-police-ak-red-sil", 0, { item: "ak47", mag: 30, optic: "sight-red", muzzle: "silencer" }],
    ["tp-police-m4-bare", 0, { item: "m4", mag: 30, optic: null, muzzle: null }],
    ["tp-police-m4-4x-sil", 0, { item: "m4", mag: 30, optic: "scope-4x", muzzle: "silencer" }],
    [
      "tp-masked-m4-red-comp",
      1,
      { item: "m4", mag: 30, optic: "sight-red", muzzle: "compensator" },
    ],
    ["tp-masked-ak-bare", 1, { item: "ak47", mag: 30, optic: null, muzzle: null }],
    [
      "tp-masked-awp-6x-flash",
      1,
      { item: "awp", mag: 5, optic: "scope-6x", muzzle: "flash-hider" },
    ],
    ["tp-police-hunting-sil", 0, { item: "hunting", mag: 5, optic: null, muzzle: "silencer" }],
    [
      "tp-masked-hunting-6x-sil",
      1,
      { item: "hunting", mag: 5, optic: "scope-6x", muzzle: "silencer" },
    ],
    ["tp-masked-empty", 1, null],
    ["tp-police-mp5-red-sil", 0, { item: "mp5", mag: 30, optic: "sight-red", muzzle: "silencer" }],
    ["tp-masked-mp5-bare", 1, { item: "mp5", mag: 30, optic: null, muzzle: null }],
    ["tp-police-deagle", 0, { item: "deagle", mag: 7, optic: null, muzzle: null }],
    ["tp-masked-deagle-red", 1, { item: "deagle", mag: 7, optic: "sight-red", muzzle: null }],
    ["tp-police-spas12", 0, { item: "spas12", mag: 8, optic: null, muzzle: null }],
    [
      "tp-masked-spas12-red-sil",
      1,
      { item: "spas12", mag: 8, optic: "sight-red", muzzle: "silencer" },
    ],
  ];
  for (const [name, seat, gun] of third) {
    await page.evaluate(([s, g]) => window.third(s, g), [seat, gun]);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    await page.evaluate(([s, g]) => window.third(s, g, "close"), [seat, gun]);
    await page.screenshot({ path: path.join(outDir, `${name}-close.png`) });
  }
}
// The battle royale snipers without a scope of their own (`--snipers`, owner 2026-11-29): held
// by another player, worn on the back, and lying on the ground.
if (process.argv.includes("--snipers")) {
  await page.evaluate(() => window.thirdReady);
  for (const [name, seat, gun, back] of [
    ["tp-police-awp-bare", 0, { item: "awp", mag: 5, optic: null, muzzle: null }, null],
    ["tp-masked-hunting-bare", 1, { item: "hunting", mag: 5, optic: null, muzzle: null }, null],
    ["tp-police-awp-4x", 0, { item: "awp", mag: 5, optic: "scope-4x", muzzle: null }, null],
    ["tp-police-back-awp-hunting", 0, null, ["awp", "hunting"]],
  ]) {
    for (const view of back ? ["back"] : ["side", "close"]) {
      await page.evaluate(
        ([s, g, v, b]) => window.third(s, g, v, 0, b ?? undefined),
        [seat, gun, view, back],
      );
      await page.screenshot({ path: path.join(outDir, `${name}-${view}.png`) });
    }
  }
  await page.evaluate(() => window.lootReady);
  await page.evaluate(() => window.loot(["awp", "hunting", "m4"]));
  await page.screenshot({ path: path.join(outDir, "loot-awp-hunting-m4.png") });
}
await browser.close();
server.close();
console.log("wrote", outDir);
