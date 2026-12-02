/**
 * Render the three Karambit Store cards from the same textured game model used by Inspect.
 * Run `npm run dev`, then `node scripts/store/render-karambit-cards.mjs`.
 * The camera's right-side view presents the full blade beneath the finger ring.
 */
import { chromium } from "playwright";
import sharp from "sharp";
import path from "node:path";

const base = process.env.STORE_PREVIEW_URL ?? "http://127.0.0.1:8080/store";
const output = path.resolve("public/store/weapon-skins");
const skins = [
  ["Purple Haze", "karambit_purple_haze"],
  ["Galaxy Emerald", "karambit_galaxy_emerald"],
  ["Emerald Dream", "karambit_emerald_dream"],
];

const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  for (const [label, id] of skins) {
    await page.goto(base);
    await page
      .getByRole("button", { name: new RegExp(label) })
      .first()
      .click();
    const canvas = page.locator('[role="group"][data-ready="true"] canvas');
    await canvas.waitFor({ timeout: 30_000 });
    const data = await canvas.evaluate((element) => {
      const rightSide = [...document.querySelectorAll('[aria-label="Preview angles"] button')].find(
        (button) => button.textContent === "Right side",
      );
      if (!(rightSide instanceof HTMLButtonElement))
        throw new Error("Right-side preview unavailable");
      rightSide.click(); // Draws and captures in the same task, before WebGL clears its buffer.
      return element.toDataURL("image/png");
    });
    const raw = Buffer.from(data.split(",")[1], "base64");
    const portrait = await sharp(raw).trim().resize({ height: 510 }).png().toBuffer();
    const { width, height } = await sharp(portrait).metadata();
    const card = sharp({
      create: { width: 800, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    }).composite([
      {
        input: portrait,
        left: Math.round((800 - width) / 2),
        top: Math.round((600 - height) / 2),
      },
    ]);
    await card
      .clone()
      .webp({ quality: 86, alphaQuality: 92, effort: 6 })
      .toFile(path.join(output, `${id}-card.webp`));
    await card
      .clone()
      .avif({ quality: 58, effort: 6 })
      .toFile(path.join(output, `${id}-card.avif`));
    console.log(`${id}: full-length right-side render`);
  }
} finally {
  await browser.close();
}
