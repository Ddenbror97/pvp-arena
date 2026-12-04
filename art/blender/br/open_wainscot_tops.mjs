/**
 * The base courses' tops taken off the doorways they still ran across (owner, 2026-12-04:
 * "still gap at door", a stone strip across the open front door of the Crossroads two-storey
 * ranch, at knee height; after #491 and #499 had opened the string courses and the copings).
 *
 * room_fixes.mjs cut each stone or brick base course (designs.wainscot, 4 cm proud of the wall)
 * open round the doors and windows it covers, with a box from the opening's foot to its head or
 * the course's top, whichever is lower. Where a door is taller than the course (every ground-floor
 * door under a course of 0.9–1.2 m), that box stopped exactly at the course's top, and the top
 * face, lying in that plane, was kept: a 4 cm ledge in the course's finish ran across the
 * doorway, a line over the gap once the door was open. Four designs: Crossroads' two-storey
 * ranch, Riverwood's ranger station, Northfield's mid-century and split-level houses (front and
 * back doors, the split level's garage door too).
 *
 * Here the course's top face is cut away over each such doorway (only the top: its upward faces
 * at the course's height, inside its 4 cm, as lifted). The jambs' reveals room_fixes.mjs added
 * already close the course's ends. Near LOD only (the middle LOD draws its doors shut). Collision
 * unchanged (the course has none).
 *
 *   node art/blender/br/open_wainscot_tops.mjs <manifest-in> <revision>
 *
 * Reads art/br/towns/room-fixes.json (towns/room_fixes.py). Writes <id>.<revision>.lod0.glb for
 * each model changed and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { cutPrimitive } from "./mesh-cut.mjs";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: open_wainscot_tops.mjs <manifest-in> <revision>");
  process.exit(1);
}
const FIXES = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/room-fixes.json"), "utf8"));
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** Faces lifted by the coplanar pass sit up to two lifts (3 cm) off their plane. */
const LIFTED = 0.035;

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}
const primOf = (doc, id, m) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .find((p) => p.getMaterial()?.getName() === `${id}-${m}`);

const triCount = (p) => (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;

/** The course's top cut away over each doorway that reaches it. */
function openTop(doc, id, w, log) {
  // The doorways (and glazed openings run to the ground) as tall as the course or taller.
  const doors = w.holes.filter(([, , , y1, kind]) => kind !== "win" && y1 >= w.h - 1e-3);
  if (!doors.length) return 0;
  const p = primOf(doc, id, w.m);
  if (!p) throw new Error(`${id}: no ${w.m} part`);
  const ax = w.axis === "x" ? 0 : 2,
    cx = w.axis === "x" ? 2 : 0;
  const lo = Math.min(w.plane, w.out),
    hi = Math.max(w.plane, w.out);
  /** The course's top: level at its height, inside its 4 cm (as lifted). */
  const top = (tri) =>
    tri.every(
      (v) =>
        Math.abs(v[1] - w.h) < LIFTED &&
        Math.abs(v[1] - tri[0][1]) < 0.003 &&
        v[cx] > lo - LIFTED &&
        v[cx] < hi + LIFTED,
    );
  const boxes = doors.map(([b0, b1]) => {
    const A = [b0, w.h - LIFTED, lo - LIFTED],
      B = [b1, w.h + LIFTED, hi + LIFTED];
    return w.axis === "x"
      ? [A[0], A[1], A[2], B[0], B[1], B[2]]
      : [A[2], A[1], A[0], B[2], B[1], B[0]];
  });
  const before = triCount(p);
  cutPrimitive(doc, p, boxes, false, top);
  const after = triCount(p);
  log.push(
    `${id}: course ${w.axis}=${w.out} (${w.m}, ${w.h} m) top opened at ${doors.length} doorway(s) (${before} → ${after} triangles)`,
  );
  return doors.length;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const log = [];
for (const [id, fix] of Object.entries(FIXES)) {
  const model = manifest.models[id];
  if (!model || !fix.wainscots?.length) continue;
  const lod = model.lods[0];
  const doc = await readModel(lod.file);
  let changed = 0;
  for (const w of fix.wainscots) changed += openTop(doc, id, w, log);
  if (!changed) continue;
  await doc.transform(
    prune({ keepAttributes: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${id}.${revision}.lod0.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  const tris = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((k, q) => k + (q.getIndices()?.getCount() ?? 0) / 3, 0);
  out.models[id].lods[0] = {
    ...lod,
    file,
    tris,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(log.join("\n"));
