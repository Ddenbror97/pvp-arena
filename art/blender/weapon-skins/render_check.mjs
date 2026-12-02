/**
 * Weapon skins (2026-12-01): capture a skinned gun in headless Chromium (software GL) with the
 * game's own skin material. Inspection only, not a performance measurement.
 *
 *   node art/blender/weapon-skins/render_check.mjs <skin id|none> <model file stem> <tier> <out dir>
 *        [views: yaw,pitch,dist;...] [--times=0,2,4]
 */
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";

const [skin, file, tier, outDir, viewsArg, ...rest] = process.argv.slice(2);
const times = (rest.find((a) => a.startsWith("--times="))?.slice(8) ?? "0").split(",").map(Number);
const views = (
  viewsArg && !viewsArg.startsWith("--")
    ? viewsArg
    : "90,-12,1.05;150,-30,0.9;-90,-12,1.05;60,35,0.9"
)
  .split(";")
  .map((v) => v.split(",").map(Number));
const root = resolve(".");
const bundle = (
  await build({
    entryPoints: [join(root, "art/blender/weapon-skins/render_check.ts")],
    bundle: true,
    format: "esm",
    write: false,
    platform: "browser",
    target: "es2022",
    define: { "import.meta.env": "{}" },
  })
).outputFiles[0].text;
const types = {
  ".glb": "model/gltf-binary",
  ".webp": "image/webp",
  ".bin": "application/octet-stream",
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") {
    res.setHeader("content-type", "text/html");
    return res.end(
      `<!doctype html><body style="margin:0"><script type="module" src="/check.js"></script>`,
    );
  }
  if (url.pathname === "/check.js") {
    res.setHeader("content-type", "text/javascript");
    return res.end(bundle);
  }
  try {
    const data = await readFile(join(root, "public", decodeURIComponent(url.pathname)));
    res.setHeader("content-type", types[extname(url.pathname)] ?? "application/octet-stream");
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--disable-gpu-watchdog",
    "--disable-gpu-shader-disk-cache",
  ],
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
const debug = rest.find((a) => a.startsWith("--debug="))?.slice(8);
const opt = (name) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const extra = Object.fromEntries(["w", "h", "bg"].map((k) => [k, opt(k)]).filter(([, v]) => v));
const q = new URLSearchParams({
  file,
  tier,
  ...(skin !== "none" ? { skin } : {}),
  ...(debug ? { debug } : {}),
  ...extra,
});
await page.goto(`http://127.0.0.1:${port}/?${q}`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
console.log("applied:", await page.evaluate(() => window.ok));
await mkdir(outDir, { recursive: true });
const start = Date.now();
for (const t of times) {
  const wait = start + t * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  for (const [i, [yaw, pitch, dist]] of views.entries()) {
    const url = await page.evaluate(([a, b, c]) => window.shot(a, b, c), [yaw, pitch, dist]);
    await writeFile(
      join(outDir, `${file}-${tier}-v${i}-t${t}.png`),
      Buffer.from(url.split(",")[1], "base64"),
    );
  }
}
for (const l of logs) if (!/Download the React DevTools/.test(l)) console.log(l);
await browser.close();
server.close();
