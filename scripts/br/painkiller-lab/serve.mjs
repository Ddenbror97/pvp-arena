/** Shared by the painkiller lab's node drivers: bundle an entry, serve it with /public, open it in headless Chromium. */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
export async function openLab(entry, { width = 960, height = 540, extra = {} } = {}) {
  const js = (
    await build({
      entryPoints: [path.join(ROOT, entry)],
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
    if (extra[url]) return res.end(fs.readFileSync(extra[url]));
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
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction(() => window.ready, null, { timeout: 180_000 });
  await page.evaluate(() => window.ready);
  return {
    page,
    async close() {
      await browser.close();
      server.close();
    },
  };
}
