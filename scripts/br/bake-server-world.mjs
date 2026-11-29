import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
mkdirSync(".wrangler/server-world", { recursive: true });
const entry = `import fs from 'node:fs';
import {decodeHeightfield} from './src/lib/fps/br/heightfield';
import {decodeLandCover} from './src/lib/fps/br/landcover';
import {buildIsland} from './src/lib/fps/br/island';
import {WORLD_ASSETS} from './src/lib/fps/br/world';
import {encodeServerWorld} from './src/lib/fps/br/server-world';
const bytes=p=>{const b=fs.readFileSync('public'+p);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};
const hf=await decodeHeightfield(bytes(WORLD_ASSETS.height),true),cover=await decodeLandCover(bytes(WORLD_ASSETS.landcover));
const meta=JSON.parse(fs.readFileSync('public'+WORLD_ASSETS.meta,'utf8')),collision=JSON.parse(fs.readFileSync('public'+WORLD_ASSETS.collision,'utf8'));
const island=buildIsland(hf,cover,meta,collision);export const result=encodeServerWorld(island.solid.bakedTables(),WORLD_ASSETS.revision);`;
const built = await build({
  stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "server-world-bake.ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  metafile: true,
  write: false,
});
// Fingerprint source and inputs, so a normal site build always regenerates changed geometry.
const hash = createHash("sha256");
for (const file of Object.keys(built.metafile.inputs).sort()) {
  hash.update(file);
  if (file !== "server-world-bake.ts") hash.update(readFileSync(file));
}
for (const file of ["height.v6.hf", "landcover.v5.lc", "world.v5.json"])
  hash.update(readFileSync("public/fps/br/" + file));
const collisionPath = /collision:\s*"([^"]+)"/.exec(
  readFileSync("src/lib/fps/br/world.ts", "utf8"),
)?.[1];
if (!collisionPath) throw new Error("Missing collision asset path");
hash.update(readFileSync("public" + collisionPath));
hash.update(readFileSync(new URL(import.meta.url)));
const digest = hash.digest("hex").slice(0, 20);
const dir = "public/fps/br/server";
mkdirSync(dir, { recursive: true });
const manifestPath = dir + "/world-v1.json";
let previous;
try {
  previous = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch {}
if (
  previous?.digest === digest &&
  previous.chunks.every((p) => {
    try {
      readFileSync("public" + p);
      return true;
    } catch {
      return false;
    }
  })
) {
  console.log("Server collision bake current");
  process.exit(0);
}
const modulePath = ".wrangler/server-world/bake-" + digest + ".mjs";
writeFileSync(modulePath, built.outputFiles[0].contents);
const { result } = await import(pathToFileURL(process.cwd() + "/" + modulePath));
for (const file of readdirSync(dir)) if (file.endsWith(".bin")) rmSync(dir + "/" + file);
result.manifest.chunks = result.chunks.map((chunk, i) => {
  const file = "world-" + digest + "-" + i + ".bin";
  writeFileSync(dir + "/" + file, chunk);
  return "/fps/br/server/" + file;
});
writeFileSync(manifestPath, JSON.stringify({ ...result.manifest, digest }));
console.log(
  JSON.stringify({
    serverCollisionMiB: result.chunks.reduce((n, b) => n + b.length, 0) / 1048576,
    chunks: result.chunks.length,
    digest,
  }),
);
