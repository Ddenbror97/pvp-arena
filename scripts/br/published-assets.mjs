/**
 * What is published under public/fps/br without anything asking for it (cleanup 2026-11-23).
 *
 * Every world revision writes a new manifest, collision file and a few hundred model files
 * beside the old ones, and the old ones stay in public/ unless someone removes them: seven
 * days of revisions had left 192 MB that no player, test or tool ever reads in the deploy
 * (19 superseded manifest pairs, 1,012 model files of older revisions, five older heightfields).
 *
 *   node scripts/br/published-assets.mjs           list what could go, by kind
 *   node scripts/br/published-assets.mjs --check   the same, exit code 1 if there is any
 *
 * A file stays when it is named by
 *  - the live world (src/lib/fps/br/world.ts WORLD_ASSETS and DOOR_ASSETS, and every string in
 *    the manifest, collision and door files they point at), or
 *  - the game's code, a test or a tool, by its file name (templated names: TEMPLATED below).
 *
 * What it reports, and what to do with it:
 *  - "superseded": manifests, collision files, door and facade atlases of older revisions, and
 *    older world steps. Delete the first; move older heights, land covers and metas to
 *    art/br/world-base (the scripts that derive one from the other read them there).
 *  - "base only": named by the art tools' base manifest (models.json) or the art pipeline's
 *    JSON records (art/**\/*.json) alone. Move to art/br/models-base (`node
 *    art/blender/br/model-files.mjs` for models.json's; the tools read both through
 *    model-files.mjs).
 *  - "unnamed": nothing names them. Delete.
 *  - "store": files in art/br/models-base (not published) that nothing names any more. A file
 *    is moved there while models.json names it; when a later revision gives models.json a newer
 *    file, the older one stays behind with no tool left to read it (cleanup 2026-11-30: 416
 *    files, 32 MB, of 36 revisions). Delete.
 * A test that reads a superseded manifest keeps the entries it compares against in
 * tests/fixtures/br-superseded-manifests.json.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readGlb } from "../../art/blender/br/external_textures.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PUBLIC = path.join(REPO, "public");
const worldTs = fs.readFileSync(path.join(REPO, "src/lib/fps/br/world.ts"), "utf8");
// The values of WORLD_ASSETS and DOOR_ASSETS (not the revision history in their comments).
const live = [
  ...worldTs.matchAll(
    /^\s*(?:height|landcover|meta|models|collision|atlas):\s*"(\/fps\/br\/[^"]+)"/gm,
  ),
].map((m) => m[1]);
if (live.length !== 7) throw new Error(`world.ts: expected 7 live files, found ${live.length}`);

function strings(value, out) {
  if (typeof value === "string") out.add(value);
  else if (value && typeof value === "object")
    for (const v of Array.isArray(value) ? value : Object.values(value)) strings(v, out);
  return out;
}
const named = new Set(live);
for (const file of live)
  if (file.endsWith(".json"))
    strings(JSON.parse(fs.readFileSync(path.join(PUBLIC, file), "utf8")), named);
const base = strings(
  JSON.parse(fs.readFileSync(path.join(PUBLIC, "fps/br/models/models.json"), "utf8")),
  new Set(),
);

/** Source text of the game, the tests and the tools (world.ts without its history comments). */
let text = "";
/** Strings in the art pipeline's JSON records (art/**\/*.json). */
const artData = new Set();
function read(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      // (tests/fixtures keeps superseded manifest entries as data for the tests to compare
      // against: it names files the tests never read, and does not keep them published.)
      if (
        !/^(node_modules|models-base|world-base|build|\.git)$/.test(e.name) &&
        p !== path.join(REPO, "tests", "fixtures")
      )
        read(p);
    } else if (p.startsWith(path.join(REPO, "art") + path.sep) && /\.json$/.test(e.name))
      // The art pipeline's own records (far-facades-v3.json: the near LOD each far view was
      // rendered from) name sources the tools read through model-files.mjs: base, not published.
      strings(JSON.parse(fs.readFileSync(p, "utf8")), artData);
    else if (/\.(ts|tsx|mjs|cjs|js|json|jsonc|py|css|html)$/.test(e.name))
      text +=
        (p.endsWith(path.join("br", "world.ts"))
          ? worldTs.replace(/\/\/.*$/gm, "")
          : fs.readFileSync(p, "utf8")) + "\n";
  }
}
for (const dir of ["src", "workers", "plugins", "tests", "scripts", "art"])
  read(path.join(REPO, dir));

/** Names the code builds at run time (`${id}.webp` and the like), and what a licence requires. */
const TEMPLATED = [
  /^fps\/br\/icons\/[^/]+\.webp$/,
  /^fps\/br\/models\/plane-c172\.lod\d\.glb$/,
  // Iron Peak Mines' props (art/br/assets/mine-kit.json, ids ipm-*): mine-renderer.ts loads the
  // near LOD of each one the mine places, `/fps/br/models/${id}.lod0.glb`, and no other LOD.
  /^fps\/br\/models\/ipm-[a-z0-9-]+\.lod0\.glb$/,
  /ATTRIBUTION[^/]*\.md$/,
  // The backpack skins' tiling textures (backpack-skin-material.ts: `${DIR}bp-<name>${sfx}.webp`,
  // the low tier's "-low" copies).
  /^fps\/br\/backpack-skins\/bp-[a-z-]+\.webp$/,
];
const SUPERSEDED =
  /^fps\/br\/models\/(?:(?:models|collision)\.[a-z0-9-]+-v\d+\.json|doors\.v\d+\.(?:json|webp)|atlas\.[a-z-]+-v\d+\.webp)$|^fps\/br\/(?:height\.v\d+\.hf|landcover\.v\d+\.lc|world\.v\d+\.json)$/;
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The file's name as a whole word of a path or a string (`lighthouse.x` does not name `house.x`). */
const inText = (name) => new RegExp(`(^|[/"'\`\\s(,:=])${escaped(name)}`, "m").test(text);

// The pictures a published model file names (art/blender/br/external_textures.mjs: its images
// are files of their own under fps/br/textures, the half-size copies in their `extras.low`).
function glbPictures(file) {
  const { json } = readGlb(fs.readFileSync(path.join(PUBLIC, file)));
  const dir = path.posix.dirname("/" + file);
  for (const im of json.images ?? [])
    for (const uri of [im.uri, im.extras?.low])
      if (typeof uri === "string" && !uri.startsWith("data:"))
        named.add(path.posix.normalize(path.posix.join(dir, uri)));
}
const kinds = { superseded: [], "base only": [], unnamed: [] };
const tracked = execFileSync("git", ["ls-files", "public/fps/br"], {
  cwd: REPO,
  maxBuffer: 1 << 28,
})
  .toString()
  .trim()
  .split("\n")
  // (A file removed but not yet committed is still tracked.)
  .filter((f) => fs.existsSync(path.join(REPO, f)));
for (const published of tracked)
  if (published.endsWith(".glb")) glbPictures(published.slice("public/".length));
for (const published of tracked) {
  const file = published.slice("public/".length);
  if (named.has("/" + file)) continue;
  if (SUPERSEDED.test(file)) kinds.superseded.push(file);
  else if (TEMPLATED.some((t) => t.test(file)) || inText(path.basename(file))) continue;
  else if (base.has("/" + file) || artData.has("/" + file)) kinds["base only"].push(file);
  else kinds.unnamed.push(file);
}
// The tools' store: a file stays while a manifest (live or base), an art record or a source
// file names it (by its file name: the manifests name it under /fps/br/models/).
const STORE = "art/br/models-base";
const storeNamed = new Set();
for (const set of [named, base, artData])
  for (const s of set) if (s.startsWith("/fps/br/models/")) storeNamed.add(path.basename(s));
kinds.store = execFileSync("git", ["ls-files", STORE], { cwd: REPO, maxBuffer: 1 << 28 })
  .toString()
  .trim()
  .split("\n")
  .filter((f) => f && fs.existsSync(path.join(REPO, f)))
  .filter((f) => !storeNamed.has(path.basename(f)) && !inText(path.basename(f)));
let total = 0;
for (const [kind, files] of Object.entries(kinds)) {
  const root = kind === "store" ? REPO : PUBLIC;
  const bytes = files.reduce((sum, f) => sum + fs.statSync(path.join(root, f)).size, 0);
  total += files.length;
  console.log(`${kind}: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
  for (const f of files) console.log("  " + f);
}
if (process.argv.includes("--check") && total) process.exit(1);
