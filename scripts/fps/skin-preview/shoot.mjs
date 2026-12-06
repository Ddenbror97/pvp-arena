/** node scripts/fps/skin-preview/shoot.mjs <json list of window.show options> [outPrefix]: one PNG per entry. */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
const ROOT = process.cwd();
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
  "<!doctype html><meta charset=utf-8><style>html,body{margin:0}</style><script type=module src=/e.js></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const f = path.join(ROOT, "public", url);
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: Number(process.env.SZ ?? 480), height: Number(process.env.SZ ?? 480) },
});
page.on("pageerror", (e) => console.log("pageerror", e.message));
if (process.env.LOG) page.on("console", (m) => console.log("console", m.text()));
await page.goto(
  `http://localhost:${server.address().port}/?w=${process.env.SZ ?? 480}&h=${process.env.SZ ?? 480}`,
);
await page.evaluate(() => window.ready);
const shots = JSON.parse(process.argv[2]);
let i = 0;
for (const s of shots) {
  const r = await page.evaluate((o) => (o.firstPerson ? window.firstPerson(o) : window.show(o)), s);
  await page.locator("canvas").screenshot({ path: `${process.argv[3] ?? "skin-shot"}-${i++}.png` });
  console.log(JSON.stringify(r));
}
await browser.close();
server.close();
