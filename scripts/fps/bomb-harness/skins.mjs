/**
 * Weapon skins through a 5v5 life (owner, 2026-12-02: "when i died it was gone ... no skin on
 * any weapon even that i bought all and equiped them"): every first-person gun wears its
 * equipped skin at spawn, loses it only while you watch a teammate, and wears it again on the
 * next life, whatever gun you then hold.
 *
 *   node scripts/fps/bomb-harness/skins.mjs   (CHROME_PATH=/path/to/chrome)
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
const root = process.cwd();
const types = {
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bin": "application/octet-stream",
};
let bundle = "";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/")
    return res.end(
      '<!doctype html><html><body style="margin:0"><script type="module" src="/h.js"></script></body></html>',
    );
  if (url === "/h.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle);
  const file = path.join(root, "public", url);
  if (
    !file.startsWith(path.join(root, "public")) ||
    !fs.existsSync(file) ||
    fs.statSync(file).isDirectory()
  )
    return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
bundle = (
  await build({
    entryPoints: [path.join(root, "scripts/fps/bomb-harness/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    loader: { ".webp": "empty", ".png": "empty", ".css": "empty" },
    alias: { "@": path.join(root, "src") },
    logLevel: "error",
  })
).outputFiles[0].text;
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const ALL = {
  ak47: "ak47_rainbow_overdrive",
  m4: "m4_galaxy_rift",
  awp: "awp_crimson_cosmos",
  deagle: "deagle_scarlet_nebula",
  spas12: "spas12_cosmic_marble",
  mp5: "mp5_crystal_chrome",
  hunting: "hunting_astral_gilt",
  karambit: "karambit_galaxy_emerald",
};
const GUN = {
  ak: "ak47",
  m4: "m4",
  awpT: "awp",
  awpP: "awp",
  mp5T: "mp5",
  mp5P: "mp5",
  spasT: "spas12",
  spasP: "spas12",
  deagleT: "deagle",
  deagleP: "deagle",
  huntT: "hunting",
  huntP: "hunting",
  "knife-terrorist": "karambit",
  "knife-police": "karambit",
};
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.text().includes("weapon-skin") && console.log("console:", m.text()));
  // Software GL draws a frame in seconds: drawing is skipped (the skins are scene state).
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    for (const name of [
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
      "drawRangeElements",
    ]) {
      const real = gl[name];
      gl[name] = function (...args) {
        if (!window.__noDraw) return real.apply(this, args);
      };
    }
  });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction(() => !!window.harness);
  await page.evaluate((all) => {
    void window.harness.start(0);
    return new Promise((r) => setTimeout(r, 50)).then(() => window.harness.set(0, { wskins: all }));
  }, ALL);
  console.log("loading", new Date().toISOString());
  await page.waitForFunction(() => window.harness.view() !== null, null, { timeout: 300000 });
  console.log("loaded", new Date().toISOString());
  await page.evaluate((all) => {
    window.harness.set(0, { wskins: all });
    window.harness.freezeBots(true);
    window.__noDraw = true;
  }, ALL);
  const skins = () => page.evaluate(() => window.harness.diagnostics().weaponSkins);
  const expectAll = async (label, on) => {
    await page
      .waitForFunction(
        ([on]) => {
          const s = window.harness.diagnostics().weaponSkins ?? {};
          const keys = Object.keys(s);
          return keys.length >= 14 && keys.every((k) => (on ? s[k].drawn > 0 : s[k].drawn === 0));
        },
        [on],
        { timeout: 120000 },
      )
      .catch(() => {});
    const s = await skins();
    console.log(label, JSON.stringify(s));
    for (const [k, gun] of Object.entries(GUN)) {
      assert.ok(s[k], `${label}: ${k} reported`);
      assert.equal(s[k].wanted, on ? ALL[gun] : null, `${label}: ${k} wants its skin`);
      assert.ok(on ? s[k].drawn > 0 : s[k].drawn === 0, `${label}: ${k} drawn ${s[k].drawn}`);
    }
    console.log("ok", label);
  };
  await expectAll("spawn: every gun skinned", true);
  // Die and watch a teammate (a bot, no skins).
  await page.evaluate(() => {
    window.harness.live();
    window.harness.set(0, { hp: 0 });
  });
  await expectAll("dead, watching a bot: standard guns", false);
  // Next life.
  await page.evaluate(() => window.harness.set(0, { hp: 100 }));
  await expectAll("alive again: every gun skinned", true);
  // A new round (the room respawns everyone at freeze), then buy another gun.
  // The room's own round change (match.ts startRound builds every player afresh).
  const round = await page.evaluate(() => {
    const s = window.harness.state();
    window.harness.set(0, { hp: 0, dead: true });
    s.phase = "round-end";
    s.phaseEndsAt = Date.now();
    return s.round;
  });
  await page.waitForFunction((r) => window.harness.state().round > r, round, { timeout: 60000 });
  await expectAll("new round: every gun skinned", true);
  assert.equal(await page.evaluate(() => window.harness.buy("awp")), true, "bought the AWP");
  await expectAll("after buying: every gun skinned", true);
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
  server.close();
}
