/**
 * Iron Peak Mines' rock surface, baked from the source (scripts/br/mine-bake.ts). Run by the
 * site build and the development server (vite.config.ts), and safe to run by hand:
 *
 *   node scripts/br/bake-mine.mjs
 *
 * Writes public/fps/br/mine/ (not in git: the files follow from the source): mine.json and
 * one chunk-<id>-<digest>.bin a chunk. Nothing is done when the source and the heightfield are
 * unchanged (the digest).
 */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

mkdirSync(".wrangler/mine-bake", { recursive: true });
const built = await build({
  entryPoints: ["scripts/br/mine-bake.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  metafile: true,
  write: false,
  logLevel: "error",
  // meshoptimizer's WebAssembly loads itself; keep it a package import.
  external: ["meshoptimizer"],
});
const hash = createHash("sha256");
for (const file of Object.keys(built.metafile.inputs).sort()) {
  hash.update(file);
  hash.update(readFileSync(file));
}
const world = readFileSync("src/lib/fps/br/world.ts", "utf8");
const height = /^\s*height:\s*"([^"]+)"/m.exec(world)?.[1];
if (!height) throw new Error("Missing height asset path");
hash.update(readFileSync("public" + height));
hash.update(readFileSync(new URL(import.meta.url)));
const digest = hash.digest("hex").slice(0, 20);
const dir = "public/fps/br/mine";
mkdirSync(dir, { recursive: true });
const manifestPath = dir + "/mine.json";
try {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.digest === digest) {
    for (const c of manifest.chunks) readFileSync("public" + c.file);
    console.log("Mine bake current");
    process.exit(0);
  }
} catch {
  // Missing or stale: bake.
}
const modulePath = ".wrangler/mine-bake/bake-" + digest + ".mjs";
// (Written inside the repository, so the bundle's package import resolves from node_modules.)
writeFileSync(modulePath, built.outputFiles[0].contents);
const { bakeMine } = await import(pathToFileURL(process.cwd() + "/" + modulePath));
for (const file of readdirSync(dir)) if (file.endsWith(".bin")) rmSync(dir + "/" + file);
const { manifest, summary } = await bakeMine(digest, dir);
writeFileSync(manifestPath, JSON.stringify(manifest));
rmSync(modulePath);
console.log(JSON.stringify({ mine: summary, digest }));
