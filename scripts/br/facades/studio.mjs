/**
 * The photo studio the facade tools share: a headless Chrome on scripts/br/facades/entry.ts,
 * which draws a model's near LOD with the game's own renderer and photographs it
 * (scripts/br/facades/bake.mjs for the atlases, art/blender/br/match_mid_lods.mjs for the
 * middle LODs' faces).
 *
 *   const studio = await openStudio({ chromium });   // window.facades is ready on studio.page
 *   …
 *   await studio.close();                            // throws what the page reported
 */
import { build } from "esbuild";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { storedFile } from "../../../art/blender/br/model-files.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");

export async function openStudio({ chromium: exe } = {}) {
  const js = (
    await build({
      entryPoints: [path.join(root, "scripts/br/facades/entry.ts")],
      bundle: true,
      write: false,
      format: "esm",
      target: "es2022",
      alias: { "@": path.join(root, "src") },
      logLevel: "error",
    })
  ).outputFiles[0].text;
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === "/")
      return res.end('<!doctype html><script type="module" src="/bake.js"></script>');
    if (url === "/bake.js")
      return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (url === "/favicon.ico") return res.writeHead(204).end();
    // (A base file the tools keep out of the deploy: art/blender/br/model-files.mjs.)
    const file = storedFile(url) ?? path.join(root, "public", url);
    if (!(file.startsWith(path.join(root, "public")) || storedFile(url)) || !fs.existsSync(file))
      return res.writeHead(404).end();
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({
    ...(exe ? { executablePath: exe } : {}),
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--no-sandbox",
    ],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.facades, null, { timeout: 60000 });
  return {
    page,
    errors,
    async close() {
      await browser.close();
      server.close();
      if (errors.length) throw new Error(`the studio's page reported:\n${errors.join("\n")}`);
    },
  };
}

/** The five views (shared with art/blender/br/build_facades.mjs and entry.ts). */
export const VIEWS = [
  { id: "+x", u: [2, -1], v: [1, 1], toward: [0, 1] },
  { id: "-x", u: [2, 1], v: [1, 1], toward: [0, -1] },
  { id: "+z", u: [0, 1], v: [1, 1], toward: [2, 1] },
  { id: "-z", u: [0, -1], v: [1, 1], toward: [2, -1] },
  { id: "top", u: [0, 1], v: [2, -1], toward: [1, 1] },
];
