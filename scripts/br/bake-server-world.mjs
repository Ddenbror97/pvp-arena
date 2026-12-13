/**
 * The match server's island, worked out at deployment (src/lib/fps/br/server-island.ts).
 * Run by the site build (vite.config.ts) and safe to run by hand:
 *
 *   node scripts/br/bake-server-world.mjs
 *
 * Writes to public/fps/br/server/ (not in git: the files follow from the source):
 *   world-<hash>.bin   the sections, in chunks under the static-asset size limit, each named by
 *                      its own bytes (the two manifests share the island's chunks)
 *   island-v3.json     what a room reads: the collision tables and the rest of the island
 *   island-v2.json     the same island with the tables in the format before 2026-12-13, for the
 *                      Worker deployed before it while a deployment is half done (site first);
 *                      drop it once that Worker is gone
 *
 * Nothing is written when the source and the world's files are unchanged (the digest).
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

mkdirSync(".wrangler/server-world", { recursive: true });
const built = await build({
  entryPoints: ["scripts/br/server-world-bake.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  metafile: true,
  write: false,
  logLevel: "error",
});
// Fingerprint source and inputs, so a normal site build always regenerates changed geometry.
const hash = createHash("sha256");
for (const file of Object.keys(built.metafile.inputs).sort()) {
  hash.update(file);
  hash.update(readFileSync(file));
}
const world = readFileSync("src/lib/fps/br/world.ts", "utf8");
for (const key of ["height", "landcover", "meta", "collision"]) {
  const path = new RegExp(`^\\s*${key}:\\s*"([^"]+)"`, "m").exec(world)?.[1];
  if (!path) throw new Error(`Missing ${key} asset path`);
  hash.update(readFileSync("public" + path));
}
hash.update(readFileSync(new URL(import.meta.url)));
const digest = hash.digest("hex").slice(0, 20);
const dir = "public/fps/br/server";
mkdirSync(dir, { recursive: true });
const islandPath = dir + "/island-v3.json",
  legacyPath = dir + "/island-v2.json";
const published = (path) => {
  try {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    if (manifest.digest !== digest) return false;
    for (const chunk of manifest.chunks) readFileSync("public" + chunk);
    return true;
  } catch {
    return false;
  }
};
if (published(islandPath) && published(legacyPath)) {
  console.log("Server island bake current");
  process.exit(0);
}
const modulePath = ".wrangler/server-world/bake-" + digest + ".mjs";
writeFileSync(modulePath, built.outputFiles[0].contents);
const { result, legacy, summary } = await import(
  pathToFileURL(process.cwd() + "/" + modulePath)
);
for (const file of readdirSync(dir)) if (file.endsWith(".bin")) rmSync(dir + "/" + file);
/** A chunk's file, named by its bytes: the same bytes in both manifests are one file. */
const written = new Set();
const save = (chunk) => {
  const file = "world-" + createHash("sha256").update(chunk).digest("hex").slice(0, 24) + ".bin";
  if (!written.has(file)) writeFileSync(dir + "/" + file, chunk);
  written.add(file);
  return "/fps/br/server/" + file;
};
const chunks = result.chunks.map(save);
writeFileSync(islandPath, JSON.stringify({ ...result.islandManifest, chunks, digest }));
writeFileSync(
  legacyPath,
  JSON.stringify({ ...legacy.islandManifest, chunks: legacy.chunks.map(save), digest }),
);
// (world-v1.json, the tables alone for Workers older than island-v2, is no longer written.)
rmSync(dir + "/world-v1.json", { force: true });
rmSync(modulePath);
console.log(
  JSON.stringify({
    serverIslandMiB: +(result.chunks.reduce((n, b) => n + b.length, 0) / 1048576).toFixed(1),
    chunks: result.chunks.length,
    legacyMiB: +(legacy.chunks.reduce((n, b) => n + b.length, 0) / 1048576).toFixed(1),
    files: written.size,
    tableChunks: result.tableChunks,
    ...summary,
    digest,
  }),
);
