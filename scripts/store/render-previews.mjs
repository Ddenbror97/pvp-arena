/**
 * Store preview art (public/store/skins): real renders of the game's own characters in each
 * skin, from the skin preview page (scripts/fps/skin-preview/entry.ts) on a transparent
 * background, then WebP and AVIF. No generated or painted images.
 *
 *   node scripts/store/render-previews.mjs [skin ...]     (default: every store skin)
 *
 * Per skin: <id>-card (portrait, one operator) and <id>-hero (wide, both rigs).
 * "default" (the standard outfit, for My Locker) gets the card only.
 * Headless Chromium on SwiftShader, rendered at twice the size and scaled down.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const OUT = path.join(ROOT, "public/store/skins");
fs.mkdirSync(OUT, { recursive: true });
const SKINS = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      "default",
      "shadow_operator",
      "desert_raider",
      "woodland_ghillie",
      "azrael_death_stalker",
      "the_enforcer",
      "neon_maverick",
      "sakura_rogue",
      "whiskey_rose",
      "mad_joker",
      "mad_queen",
      "the_undertaker",
      "the_champion",
      "battle_bunny",
      "officer_vice",
      "blackwater_raider",
    ];

/**
 * Which rig the portrait card shows, and the pose (the art direction of each outfit). Every
 * operator holds a rifle with an AWP and a SPAS-12 slung on the back (owner, 2026-12-02), turned
 * so the slung guns show.
 */
const BACK = ["awp", "spas12"];
const CARD = {
  default: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.3 },
  shadow_operator: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.5 },
  desert_raider: { seat: "B", pose: "aim", yaw: -0.75, exposure: 1.1 },
  woodland_ghillie: { seat: "B", pose: "aim", yaw: -0.75, exposure: 1.3 },
  azrael_death_stalker: { seat: "B", pose: "aim", yaw: -0.75, exposure: 1.55 },
  the_enforcer: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.35 },
  neon_maverick: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.2 },
  sakura_rogue: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.25 },
  whiskey_rose: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.3 },
  mad_joker: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.25 },
  mad_queen: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.25 },
  the_undertaker: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.4 },
  the_champion: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.3 },
  battle_bunny: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.2 },
  officer_vice: { seat: "A", pose: "aim", yaw: -0.75, exposure: 1.25 },
};
/**
 * The homepage's launch reward announcement (owner: "a cool pose on the character with two guns
 * on the back"): the operator in a ready stance turned so the AWP and the SPAS-12 on her back
 * both show, trimmed to her outline.
 */
const PROMO = { sakura_rogue: { seat: "A", pose: "idle", yaw: 0.95, exposure: 1.35, zoom: 1.2 } };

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
  "<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:transparent}</style><script type=module src=/e.js></script>";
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
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function page(w, h) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  await p.goto(`http://localhost:${port}/?alpha&w=${w}&h=${h}`);
  await p.waitForFunction(() => window.ready, null, { timeout: 120_000 });
  await p.evaluate(() => window.ready);
  return p;
}

async function save(png, name, width, height) {
  const img = sharp(png).resize(width, height, { kernel: "lanczos3" });
  await img
    .clone()
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(path.join(OUT, `${name}.webp`));
  await img
    .clone()
    .avif({ quality: 58, effort: 6 })
    .toFile(path.join(OUT, `${name}.avif`));
  const sizes = ["webp", "avif"].map((ext) => fs.statSync(path.join(OUT, `${name}.${ext}`)).size);
  console.log(
    name,
    `${width}x${height}`,
    sizes.map((b) => `${(b / 1024).toFixed(1)} KiB`).join(" / "),
  );
}

const card = await page(1200, 1520); // 600 x 760 at 2x
for (const skin of SKINS) {
  const c = CARD[skin] ?? { seat: "A", pose: "aim", yaw: -0.75 };
  await card.evaluate((o) => window.show(o), {
    seat: c.seat,
    skin,
    pose: c.pose,
    view: "front",
    light: "studio",
    yaw: c.yaw,
    exposure: c.exposure,
    zoom: 1.25,
    back: BACK,
  });
  await save(
    await card.locator("canvas").screenshot({ omitBackground: true }),
    `${skin}-card`,
    600,
    760,
  );
}
await card.close();

const promos = SKINS.filter((s) => PROMO[s]);
if (promos.length) {
  const shot = await page(800, 1100);
  for (const skin of promos) {
    const c = PROMO[skin];
    await shot.evaluate((o) => window.show(o), {
      seat: c.seat,
      skin,
      pose: c.pose,
      view: "front",
      light: "studio",
      yaw: c.yaw,
      exposure: c.exposure,
      zoom: c.zoom,
      back: BACK,
      primary: "m4",
    });
    // Trimmed to her (and the guns'), then fitted into 360 x 440 on transparency.
    const trimmed = await sharp(await shot.locator("canvas").screenshot({ omitBackground: true }))
      .trim()
      .png()
      .toBuffer();
    const fitted = await sharp(trimmed)
      .resize(360, 440, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    await save(fitted, `${skin}-promo`, 360, 440);
  }
  await shot.close();
}

const hero = await page(2400, 1350); // 1200 x 675 at 2x
for (const skin of SKINS.filter((s) => s !== "default")) {
  await hero.evaluate((o) => window.show(o), {
    seat: "A",
    skin,
    pair: true,
    pose: "aim",
    view: "front",
    light: "studio",
    yaw: -0.7,
    offsetX: 0.95,
    exposure: (CARD[skin] ?? {}).exposure,
    zoom: 1.2,
    back: BACK,
  });
  await save(
    await hero.locator("canvas").screenshot({ omitBackground: true }),
    `${skin}-hero`,
    1200,
    675,
  );
}
await hero.close();
await browser.close();
server.close();
