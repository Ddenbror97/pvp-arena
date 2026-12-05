/**
 * node scripts/br/backpack-check/capture.mjs <outDir> ['[[name, {…show options}], …]'] [--bench]
 *
 * The worn backpacks (gear.glb "backpack-1" … "backpack-3") in the game's own materials and in
 * each backpack skin (backpack-skins.ts), from the QA angles, under the QA lights; --bench draws
 * 1/5/10/25/50 packs (BENCH_N) in a skin against the default. Headless Chromium on SwiftShader
 * (software): relative numbers only. W, H: the picture's size.
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const args = process.argv.slice(2);
const outDir = path.resolve(
  args.find((a) => !a.startsWith("--") && !a.startsWith("[")) ?? "art/br/build/backpack-check",
);
fs.mkdirSync(outDir, { recursive: true });
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/backpack-check/entry.ts")],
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
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const [W, H] = [Number(process.env.W ?? 960), Number(process.env.H ?? 540)];
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on(
  "console",
  (m) => (m.type() === "error" || m.type() === "warning") && console.log("console", m.text()),
);
await page.goto(`http://localhost:${server.address().port}/?w=${W}&h=${H}`);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
if (args.includes("--bench")) {
  const out = [];
  for (const n of (process.env.BENCH_N ?? "1,5,10,25,50").split(",").map(Number))
    for (const skin of (
      process.env.BENCH_SKINS ?? "default,molten_core,cosmic_infinity,rgb_hyperdrive,mixed"
    ).split(",")) {
      const r = await page.evaluate((o) => window.bench(o), {
        n,
        skin,
        seconds: Number(process.env.BENCH_S ?? 4),
        tier: process.env.TIER ?? "high",
        dist: Number(process.env.DIST ?? 0),
      });
      console.log(JSON.stringify(r));
      out.push(r);
    }
  fs.writeFileSync(path.join(outDir, "bench.json"), JSON.stringify(out, null, 1));
} else {
  const cases = JSON.parse(args.find((a) => a.startsWith("[")) ?? "null") ?? [["levels", {}]];
  for (const [name, o] of cases) {
    await page.evaluate((x) => window.show(x), o);
    await page.screenshot({
      path: path.join(outDir, `${name}.png`),
      omitBackground: Boolean(o.alpha),
    });
  }
  console.log("wrote", cases.length, "to", outDir);
}
await browser.close();
server.close();
