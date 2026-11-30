/**
 * Far-tree impostors: one transparent side-view image per tree model, written next to the
 * models (public/fps/br/models/<id>.impostor.png) and their sizes into models.json.
 *
 *   node scripts/br/impostors/capture.mjs [--chromium=/path]
 *
 * One tree again in a later revision of the game's manifest (2026-11-30: the jungle tree with
 * its trunk rebuilt): its image as <id>.<revision>.impostor.png, into that manifest only.
 *
 *   node scripts/br/impostors/capture.mjs --manifest=models.trunk-v1.json --only=tree-jungle
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { storedFile } from "../../../art/blender/br/model-files.mjs";
import { bleed } from "./bleed.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const exe = process.argv.find((a) => a.startsWith("--chromium="))?.slice(11);
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const manifestName = flag("manifest") ?? "models.json";
const revision = flag("manifest") ? /^models\.(.+)\.json$/.exec(manifestName)?.[1] : null;
const only = flag("only")?.split(",");
const manifestPath = path.join(ROOT, "public/fps/br/models", manifestName);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const trees = Object.entries(manifest.models).filter(
  ([id, m]) => m.class === "tree" && (!only || only.includes(id)),
);
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/impostors/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    logLevel: "error",
  })
).outputFiles[0].text;
const html =
  "<!doctype html><meta charset=utf-8><style>body{margin:0;background:transparent}</style><script type=module src='i.js'></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/i.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  // (A base file the tools keep out of the deploy: art/blender/br/model-files.mjs.)
  const file = storedFile(url) ?? path.join(ROOT, "public", url);
  if (!(file.startsWith(path.join(ROOT, "public")) || storedFile(url)) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 256, height: 512 } });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => typeof window.impostor === "function");
for (const [id, m] of trees) {
  const size = await page.evaluate(([f]) => window.impostor(f, 256, 512), [m.lods[0].file]);
  const name = revision ? `${id}.${revision}.impostor.png` : `${id}.impostor.png`;
  const out = path.join(ROOT, "public/fps/br/models", name);
  await page.locator("canvas").screenshot({ path: out, omitBackground: true });
  await bleed(out);
  m.impostor = {
    file: `/fps/br/models/${name}`,
    width: +size.width.toFixed(2),
    height: +size.height.toFixed(2),
  };
  console.log(id, m.impostor, `${Math.round(fs.statSync(out).size / 1024)} kB`);
}
// (A game manifest stays on one line, as its tools write it.)
fs.writeFileSync(
  manifestPath,
  revision ? JSON.stringify(manifest) : JSON.stringify(manifest, null, 1) + "\n",
);
await browser.close();
server.close();
