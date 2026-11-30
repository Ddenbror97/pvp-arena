/**
 * Take models the island no longer places out of the game's files (cleanup 2026-11-30).
 *
 * A model the layout stops placing (a downloaded building replaced by a built one, a prop
 * dropped from a place) stays in the manifests, the collision file and the model folder: every
 * player still downloads its collision boxes, and its files stay in the deploy. 24 of them had
 * gathered by 2026-11-30 (3.1 MB of model files, 0.5 MB of the 6.4 MB collision file).
 *
 *   node scripts/br/retire-models.mjs <model id> …           retire them
 *   node scripts/br/retire-models.mjs <model id> … --dry     say what would change
 *   … --named-ok                                               go on although the code names one
 *   (`node scripts/br/map-audit/run.mjs model-use` lists the models that are not placed)
 *
 * It refuses a model the island places, and one the game's code still names (a footprint row
 * in layout.ts, a loot class in loot.ts, a call that tries to place it: take those out first,
 * and check that the layout comes out the same). Then it removes the model from
 *  - the live manifest and the tools' base manifest (models.json), with their counts of
 *    buildings on the two facade atlases; the atlases' own records under art/br;
 *  - the live collision file and the base one (boxes, entrances, see-through list);
 *  - the door atlas' list, the window panes, the furniture sites, the bullet fill and the
 *    checked walk routes;
 *  - the model folder and the tools' store (the files no other model shares);
 *  - the credits (ATTRIBUTION.md), and art/br/assets/kit.json, where it moves from `assets` to
 *    `skipped` with the date, so the source record stays.
 * The atlases' pictures keep the retired buildings' cells (unused) until they are next baked.
 * Every file keeps its formatting: members are cut out of the text, nothing is re-serialised.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BASE_STORE, editedManifests, PUBLISHED } from "../../art/blender/br/model-files.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dry = process.argv.includes("--dry");
const ids = new Set(process.argv.slice(2).filter((a) => !a.startsWith("--")));
if (!ids.size) throw new Error("usage: node scripts/br/retire-models.mjs <model id> … [--dry]");
const rel = (p) => path.relative(REPO, p);

// ------------------------------------------------------------------ JSON text, cut in place
/**
 * Walk JSON text and call `visit(path, key, start, end)` for every member of an object and
 * every element of an array (`key`: the member's name or the element's index; `start`..`end`:
 * the member with its name, or the element). `path`: the names and indexes above it.
 */
function walk(text, visit) {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const string = () => {
    const from = i++;
    while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    i++;
    return JSON.parse(text.slice(from, i));
  };
  const value = (at) => {
    ws();
    const c = text[i];
    if (c === "{" || c === "[") {
      const close = c === "{" ? "}" : "]";
      i++;
      ws();
      for (let n = 0; text[i] !== close; n++) {
        ws();
        const start = i;
        const key = c === "{" ? string() : n;
        if (c === "{") {
          ws();
          i++; // :
        }
        value([...at, key]);
        visit(at, key, start, i);
        ws();
        if (text[i] === ",") i++;
        ws();
      }
      i++;
    } else if (c === '"') string();
    else while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
  };
  value([]);
}
/** `text` without the members and elements `drop(path, key, valueText)` picks. */
function strip(text, drop) {
  const cuts = [];
  walk(text, (at, key, start, end) => {
    if (drop(at, key, () => text.slice(start, end))) cuts.push([start, end]);
  });
  let out = text,
    removed = 0;
  // From the last to the first, each with one comma: the one after it, or (the last member of
  // its object or array) the one before it.
  for (const [start, end] of cuts.sort((a, b) => b[0] - a[0])) {
    let to = end;
    while (/\s/.test(out[to])) to++;
    if (out[to] === ",") {
      to++;
      while (/\s/.test(out[to])) to++;
      out = out.slice(0, start) + out.slice(to);
    } else {
      let from = start;
      while (/\s/.test(out[from - 1])) from--;
      if (out[from - 1] === ",") from--;
      else from = start;
      out = out.slice(0, from) + out.slice(end);
    }
    removed++;
  }
  return { text: out, removed };
}
/** `text` with the number at `where` (a path of names) set to `n`. */
function setNumber(text, where, n) {
  let span = null;
  walk(text, (at, key, start, end) => {
    if (at.length === where.length - 1 && [...at, key].every((k, j) => k === where[j]))
      span = [start, end];
  });
  if (!span) return text;
  const member = text.slice(span[0], span[1]);
  return text.slice(0, span[0]) + member.replace(/-?[\d.]+$/, String(n)) + text.slice(span[1]);
}
const same = (a, b) => a.length === b.length && a.every((k, j) => k === b[j]);
/** A member named after a retired model, directly under one of `parents` (paths of names). */
const memberOf =
  (...parents) =>
  (at, key) =>
    ids.has(key) && parents.some((p) => same(at, p));

// ------------------------------------------------------------------ what is live
const worldTs = fs.readFileSync(path.join(REPO, "src/lib/fps/br/world.ts"), "utf8");
const liveFile = (kind, pattern) => {
  const m = new RegExp(`\\b${kind}:\\s*"(/fps/br/models/${pattern})"`).exec(worldTs);
  if (!m) throw new Error(`world.ts: ${kind} not found`);
  return path.join(PUBLISHED, m[1]);
};
const [liveName] = editedManifests();
const manifests = [liveName, "models.json"].map((f) => path.join(PUBLISHED, "fps/br/models", f));
const collisions = [
  liveFile("collision", "collision\\.[\\w.-]+\\.json"),
  path.join(PUBLISHED, "fps/br/models/collision.json"),
];
const doorsFile = /"(\/fps\/br\/models\/doors\.v\d+\.json)"/.exec(worldTs)?.[1];
if (!doorsFile) throw new Error("world.ts: the door atlas' list not found");
const live = JSON.parse(fs.readFileSync(manifests[0], "utf8"));
for (const id of ids) if (!live.models[id]) throw new Error(`${id}: not in ${rel(manifests[0])}`);

// ------------------------------------------------------------------ guards
{
  const out = path.join(os.tmpdir(), `model-use-${process.pid}.json`);
  execFileSync("node", ["scripts/br/map-audit/run.mjs", "model-use", "--json", out], {
    cwd: REPO,
    stdio: "ignore",
  });
  const { placed } = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.rmSync(out, { force: true });
  const still = [...ids].filter((id) => placed[id]);
  if (still.length) throw new Error(`placed on the island: ${still.join(", ")}`);
}
{
  // The game's code: a quoted name, or the name as a table's key, is a row about the model or a
  // call that places it. (`--named-ok`: the lines listed are something else of the same name,
  // a kind of place called "hospital".)
  const named = [];
  for (const id of ids) {
    const key = /^[a-z_$][\w$]*$/i.test(id) ? `|^[[:space:]]*${id}[[:space:]]*:` : "";
    let hits = "";
    try {
      hits = execFileSync(
        "git",
        // (Not the data files this script edits.)
        ["grep", "-n", "-E", `["'\`]${id}["'\`]${key}`, "--", "src", "workers", ":!*.json"],
        { cwd: REPO },
      ).toString();
    } catch {
      /* no match */
    }
    for (const line of hits.split("\n").filter(Boolean))
      // (A comment that tells what a model was is not a use of it.)
      if (!/^[^:]+:\d+:\s*(\/\/|\*|\/\*)/.test(line)) named.push(line.slice(0, 150));
  }
  if (named.length) {
    console.log("still named by the game's code:\n  " + named.join("\n  "));
    if (!dry && !process.argv.includes("--named-ok"))
      throw new Error("take the model out of the code first (or --named-ok)");
  }
}

// ------------------------------------------------------------------ files
const filesOf = (manifest, keep) => {
  const out = new Set();
  for (const [id, m] of Object.entries(manifest.models))
    if (ids.has(id) !== keep) for (const lod of m.lods ?? []) out.add(lod.file);
  return out;
};
const gone = new Set(),
  kept = new Set();
for (const file of manifests) {
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const f of filesOf(manifest, false)) gone.add(f);
  for (const f of filesOf(manifest, true)) kept.add(f);
}
let bytes = 0,
  deleted = 0;
for (const f of gone) {
  if (kept.has(f)) continue; // a file another model shares
  for (const at of [path.join(PUBLISHED, f), path.join(BASE_STORE, path.basename(f))]) {
    if (!fs.existsSync(at)) continue;
    bytes += fs.statSync(at).size;
    deleted++;
    if (!dry) fs.rmSync(at);
  }
}
console.log(`${deleted} model files, ${(bytes / 1e6).toFixed(2)} MB`);

// ------------------------------------------------------------------ data
function edit(file, drop, after = (t) => t) {
  if (!fs.existsSync(file)) return;
  const before = fs.readFileSync(file, "utf8");
  const { text, removed } = strip(before, drop);
  const out = after(text);
  JSON.parse(out); // still JSON
  console.log(
    `${rel(file)}: ${removed} entries, ${((before.length - out.length) / 1e3).toFixed(1)} kB`,
  );
  if (!dry && out !== before) fs.writeFileSync(file, out);
}
const models = memberOf(["models"]);
// The manifests; the live one counts its buildings on each facade atlas.
edit(manifests[0], models, (text) => {
  const m = JSON.parse(text);
  const count = (flag) =>
    Object.values(m.models).filter((e) => e.lods.some((lod) => lod[flag])).length;
  if (m.farFacades) text = setNumber(text, ["farFacades", "models"], count("farFacade"));
  if (m.facades) text = setNumber(text, ["facades", "models"], count("facade"));
  return text;
});
edit(manifests[1], models);
for (const file of collisions)
  edit(
    file,
    (at, key, valueText) =>
      memberOf(["models"], ["entrances"])(at, key) ||
      (same(at, ["seeThrough"]) && ids.has(JSON.parse(valueText()))),
  );
edit(path.join(PUBLISHED, doorsFile), models);
edit(path.join(REPO, "src/lib/fps/br/window-panes.json"), memberOf(["models"], ["cuts"]));
edit(path.join(REPO, "src/lib/fps/br/furniture-sites.json"), memberOf(["models"], ["kinds"]));
edit(path.join(REPO, "src/lib/fps/br/collision-fill.json"), memberOf([]));
// The atlases' records (what each building's cells are): art/br/<atlas revision>.json.
for (const atlas of [live.farFacades?.atlas, live.facades?.atlas]) {
  const revision = /atlas\.([\w-]+)\.webp$/.exec(atlas ?? "")?.[1];
  if (revision) edit(path.join(REPO, `art/br/${revision}.json`), models);
}
// The checked walks: rows of [model, points, options].
edit(
  path.join(REPO, "art/br/building-access-routes.json"),
  (at, key, valueText) => at.length === 0 && ids.has(JSON.parse(valueText())[0]),
);

// ------------------------------------------------------------------ credits and the kit's record
{
  const file = path.join(PUBLISHED, "fps/br/models/ATTRIBUTION.md");
  const before = fs.readFileSync(file, "utf8");
  const lines = before.split("\n");
  const out = lines.filter((l) => !ids.has(/^- `([^`]+)`:/.exec(l)?.[1]));
  console.log(`${rel(file)}: ${lines.length - out.length} credits`);
  if (!dry) fs.writeFileSync(file, out.join("\n"));
}
{
  const file = path.join(REPO, "art/br/assets/kit.json");
  const before = fs.readFileSync(file, "utf8");
  const records = [];
  let { text } = strip(before, (at, key, valueText) => {
    if (!same(at, ["assets"])) return false;
    const asset = JSON.parse(valueText());
    if (!ids.has(asset.id)) return false;
    records.push(asset);
    return true;
  });
  // Appended to `skipped`, in the file's own layout (two spaces a level).
  const today = new Date().toISOString().slice(0, 10);
  const entries = records.map((a) => {
    const source = a.key ? { key: a.key } : { procedural: a.procedural };
    const record = {
      ...source,
      title: `${a.id} (removed ${today})`,
      reason: `no longer placed on the island; retired with scripts/br/retire-models.mjs. Was: ${a.use ?? a.class}`,
    };
    return JSON.stringify(record, null, 2).replace(/^/gm, "    ");
  });
  let end = -1;
  walk(text, (at, key, start, to) => {
    if (at.length === 0 && key === "skipped") end = to;
  });
  if (records.length && end > 0) {
    // (`end` is just past the list's closing bracket.)
    const close = text.lastIndexOf("]", end - 1);
    const head = text.slice(0, close).replace(/\s+$/, "");
    text = `${head},\n${entries.join(",\n")}\n  ${text.slice(close)}`;
  }
  JSON.parse(text);
  console.log(`${rel(file)}: ${records.length} assets moved to skipped`);
  if (!dry && text !== before) fs.writeFileSync(file, text);
}
console.log(
  dry
    ? "(dry run: nothing written)"
    : "done: `node scripts/br/published-assets.mjs --check` and the BR tests next",
);
