import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

type SlotWindow = Window & {
  startSlotSpin: (pending?: boolean) => number[];
  resolveSlotSpin: () => void;
  receiveSlotSpins: (count: number, completed?: boolean) => void;
};
let server: http.Server, origin: string;
test.beforeAll(async () => {
  const root = process.cwd();
  const styles = fs
    .readdirSync(path.join(root, ".output/public/assets"))
    .find((n) => /^styles-.*\.css$/.test(n));
  if (!styles) throw Error("Run npm run build before this browser regression.");
  const bundle = await build({
    entryPoints: ["tests/e2e/helpers/slott-reveal-harness.tsx"],
    bundle: true,
    write: false,
    outdir: ".wrangler/slott-reveal",
    format: "esm",
    jsx: "automatic",
    alias: { "@": path.resolve("src") },
    loader: { ".webp": "dataurl" },
    logLevel: "silent",
  });
  const matchBundle = await build({
    entryPoints: ["tests/e2e/helpers/slott-match-harness.tsx"],
    bundle: true,
    write: false,
    outdir: ".wrangler/slott-match",
    format: "esm",
    jsx: "automatic",
    alias: { "@": path.resolve("src") },
    loader: { ".webp": "dataurl" },
    logLevel: "silent",
    plugins: [
      {
        name: "slot-fixture-boundaries",
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(@\/lib\/(auth|bots|sound|jackpot\/api|slott\/api)|@\/components\/prestige\/(PrestigeProvider|PlayerPrestigeIdentity)|@tanstack\/react-router|\.\/sfx)$/,
            },
            () => ({ path: path.resolve("tests/e2e/helpers/slott-match-mocks.tsx") }),
          );
        },
      },
    ],
  });
  server = http.createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost").pathname;
    if (url === "/" || url === "/match")
      return res.end(
        `<!doctype html><html class="dark"><head><link rel="stylesheet" href="/assets/${styles}"><link rel="stylesheet" href="${url === "/match" ? "/match.css" : "/harness.css"}"></head><body><div id="root"></div><script type="module" src="${url === "/match" ? "/match.js" : "/harness.js"}"></script></body></html>`,
      );
    if (["/harness.js", "/harness.css", "/match.js", "/match.css"].includes(url)) {
      const output = (url.startsWith("/match") ? matchBundle : bundle).outputFiles.find((f) =>
        f.path.endsWith(url.endsWith(".js") ? ".js" : ".css"),
      )!;
      return res
        .writeHead(200, { "content-type": url.endsWith(".js") ? "text/javascript" : "text/css" })
        .end(output.contents);
    }
    const file = path.join(root, ".output/public", url);
    if (!file.startsWith(path.join(root, ".output/public")) || !fs.existsSync(file))
      return res.writeHead(404).end();
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

test("the real match loops through a delayed request, then reveals every batched result before the final window", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${origin}/match`);
  await page.getByRole("button", { name: "Spin", exact: true }).click();
  await page.waitForTimeout(3000);
  await expect(page.locator(".slott-reel-live")).toHaveCount(5);
  await expect(page.locator(".slott-score-burst")).toHaveCount(0);
  // Batched results must not drop either reveal. The next server turn stays
  // playable while their presentation catches up (real turns can be only 3.5s).
  await page.evaluate(() => (window as SlotWindow).receiveSlotSpins(2));
  await expect(page.locator(".slott-score-burst-num")).toHaveText("+20", { timeout: 12000 });
  await page.getByRole("button", { name: "Spin", exact: true }).click();
  await expect(page.locator(".slott-score-burst-num")).toHaveText("+20");
  await page.evaluate(() => (window as SlotWindow).receiveSlotSpins(3, true));
  await expect(page.locator(".slott-score-burst-num")).toHaveText("+20");
  for (const score of [40, 60]) {
    await expect(page.locator(".slott-score-burst-num")).toHaveText(`+${score}`, {
      timeout: 12000,
    });
    await expect(page.locator(".slott-score-burst")).toHaveCount(1);
    await expect(page.locator(".slott-result, .slott-callout")).toHaveCount(0);
  }
  await expect(page.locator(".slott-result")).toHaveCount(1, { timeout: 6000 });
  await expect(page.locator(".slott-score-burst")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("stopped reels restore symbol effects and preserve the final landing flash", async ({
  page,
}) => {
  await page.goto(origin);
  await page.waitForFunction(() => typeof (window as SlotWindow).startSlotSpin === "function");
  await page.evaluate(() => (window as SlotWindow).startSlotSpin());
  await expect(page.locator(".slott-reel-live")).toHaveCount(5);
  const first = page.locator(".slott-reel-seam").first();
  await first.locator(".slott-strip").evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await expect(first).not.toHaveClass(/slott-reel-live/);
  expect(
    await first
      .locator(".slott-cell")
      .last()
      .evaluate((el) => getComputedStyle(el, "::before").content),
  ).not.toBe("none");
  await page.locator(".slott-strip").evaluateAll(async (strips) => {
    await Promise.all(strips.flatMap((el) => el.getAnimations().map((a) => a.finished)));
  });
  await expect(page.locator(".slott-reel-live")).toHaveCount(0);
  const lastFlash = page.locator(".slott-stop-flash").last();
  await expect(lastFlash).toHaveCount(1);
  await lastFlash.evaluate((el) => {
    const a = el.getAnimations()[0]!;
    a.pause();
    a.currentTime = Number(a.effect!.getTiming().delay) + 140;
  });
  expect(
    await lastFlash.evaluate((el) => parseFloat(getComputedStyle(el).opacity)),
  ).toBeGreaterThan(0);
  await page.screenshot({ path: test.info().outputPath("landed-reveal.png") });
  await lastFlash.evaluate((el) => {
    const a = el.getAnimations()[0]!;
    a.currentTime = Number(a.effect!.getTiming().delay) + 400;
  });
  expect(await lastFlash.evaluate((el) => parseFloat(getComputedStyle(el).opacity))).toBe(0);
  await page.evaluate(() => (window as SlotWindow).startSlotSpin(true));
  await expect(page.locator(".slott-reel-live")).toHaveCount(5);
  await page.waitForTimeout(500);
  await expect(page.locator(".slott-reel-live")).toHaveCount(5);
  await page.evaluate(() => (window as SlotWindow).resolveSlotSpin());
  await expect(page.locator(".slott-reel-live")).toHaveCount(0, { timeout: 4000 });
  await expect(page.locator(".slott-hit")).not.toHaveCount(0);
});

test("reduced motion shows the resolved symbols without moving reels", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(origin);
  await page.waitForFunction(() => typeof (window as SlotWindow).startSlotSpin === "function");
  await page.evaluate(() => (window as SlotWindow).startSlotSpin());
  await expect(page.locator(".slott-reel-live")).toHaveCount(0);
  await expect(page.locator(".slott-stop-flash")).toHaveCount(0);
});

test("a slow response still lands all reels and replays the score on consecutive identical grids", async ({
  page,
}) => {
  await page.goto(`${origin}/?lineScore=75`);
  await page.waitForFunction(() => typeof (window as SlotWindow).startSlotSpin === "function");
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => (window as SlotWindow).startSlotSpin(true));
    await expect(page.locator(".slott-score-burst")).toHaveCount(0);
    // Longer than the entire normal reel run: a pending response must keep looping.
    await page.waitForTimeout(2500);
    await expect(page.locator(".slott-reel-live")).toHaveCount(5);
    await page.evaluate(() => (window as SlotWindow).resolveSlotSpin());
    await expect(page.locator(".slott-stop-flash")).toHaveCount(5);
    const firstDelay = await page
      .locator(".slott-stop-flash")
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).animationDelay));
    expect(firstDelay).toBeGreaterThan(0.5);
    await expect(page.locator(".slott-reel-live")).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator(".slott-score-burst-num")).toHaveText("+75", { timeout: 5000 });
    await expect(page.locator(".slott-score-burst")).toHaveCount(1);
    await expect(page.locator(".slott-banner, .slott-callout")).toHaveCount(0);
  }
});

for (const lineScore of [20, 75, 250]) {
  test(`player points replace the legacy win banner at line score ${lineScore}`, async ({
    page,
  }) => {
    await page.goto(`${origin}/?lineScore=${lineScore}`);
    await page.waitForFunction(() => typeof (window as SlotWindow).startSlotSpin === "function");
    await page.evaluate(() => (window as SlotWindow).startSlotSpin());
    await expect(page.locator(".slott-score-burst-name")).toHaveText("ddenbror97", {
      timeout: 8000,
    });
    await expect(page.locator(".slott-score-burst-num")).toHaveText(`+${lineScore}`);
    await expect(page.locator(".slott-score-burst")).toHaveCount(1);
    await expect(page.locator(".slott-banner")).toHaveCount(0);
    await expect(page.locator(".slott-score-burst")).toHaveAttribute("data-parked", "false");
    if (lineScore === 250)
      await page.screenshot({ path: test.info().outputPath("single-score.png") });
  });
}

test("cash bonus stays separate from the player points", async ({ page }) => {
  await page.goto(`${origin}/?lineScore=250&bonus=1`);
  await page.waitForFunction(() => typeof (window as SlotWindow).startSlotSpin === "function");
  await page.evaluate(() => (window as SlotWindow).startSlotSpin());
  await expect(page.locator(".slott-score-burst-name")).toHaveText("ddenbror97", { timeout: 8000 });
  await expect(page.locator(".slott-banner")).toHaveCount(1);
  await expect(page.locator(".slott-banner")).toContainText("WILD BONUS");
  await expect(page.locator(".slott-banner")).toContainText("to the pot");
  await expect(page.locator(".slott-score-burst")).toHaveAttribute("data-parked", "true");
});
