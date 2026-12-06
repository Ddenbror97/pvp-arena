/**
 * LOD sheets, before and after a revision of the props' LODs: per model one strip, near LOD |
 * LOD1 before | after | LOD2 before | after (entry.ts), labelled.
 *
 *   node scripts/br/lod-sheet/capture.mjs <before-manifest> <after-manifest> <out.png> id[@angle] …
 *        [--chromium=/opt/pw-browsers/chromium]
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { storedFile } from "../../../art/blender/br/model-files.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const args = process.argv.slice(2);
const exe = args.find((a) => a.startsWith("--chromium="))?.slice(11);
const [before, after, out, ...ids] = args.filter((a) => !a.startsWith("--"));
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/lod-sheet/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    logLevel: "error",
  })
).outputFiles[0].text;
const W = 1500,
  H = 300;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/")
    return res.end(
      "<!doctype html><style>body{margin:0}</style><script type=module src='r.js'></script>",
    );
  if (url === "/r.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = storedFile(url) ?? path.join(ROOT, "public", url);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(
  `http://127.0.0.1:${server.address().port}/?w=${W}&h=${H}` +
    `&before=/fps/br/models/${before}&after=/fps/br/models/${after}`,
);
await page.evaluate(() => window.sheet.ready);
const strips = [];
for (const spec of ids) {
  const [id, angle = "0"] = spec.split("@");
  const labels = await page.evaluate(
    ([i, a]) => window.sheet.show(i, (Number(a) * Math.PI) / 180, 5, true),
    [id, angle],
  );
  const shot = await page.screenshot({ type: "png" });
  strips.push({ id, labels, shot: shot.toString("base64") });
}
// The strips stacked, each column named.
const cols = ["near (LOD0)", "LOD1 before", "LOD1 after", "LOD2 before", "LOD2 after"];
const html =
  "<!doctype html><style>body{margin:0;background:#222;font:15px sans-serif;color:#eee}" +
  ".r{position:relative}.l{position:absolute;top:4px;width:300px;text-align:center;text-shadow:0 0 3px #000}" +
  ".t{position:absolute;left:6px;bottom:4px;font-weight:bold;text-shadow:0 0 3px #000}</style>" +
  strips
    .map(
      (s) =>
        `<div class=r><img src="data:image/png;base64,${s.shot}" style="display:block">` +
        cols.map((c, i) => `<div class=l style="left:${i * 300}px">${c}</div>`).join("") +
        `<div class=t>${s.id}</div></div>`,
    )
    .join("");
const sheet = await browser.newPage({ viewport: { width: W, height: H * strips.length } });
await sheet.setContent(html);
await sheet.screenshot({
  path: out,
  type: out.endsWith(".jpg") ? "jpeg" : "png",
  fullPage: true,
  ...(out.endsWith(".jpg") ? { quality: 85 } : {}),
});
console.log("errors", errors.length ? errors : "none");
await browser.close();
server.close();
