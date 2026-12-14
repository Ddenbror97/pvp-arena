/**
 * The narrow slots beside a partition that ends inside a doorway walled up (owner, 2026-12-04:
 * "other gap found in northfield", a hand-wide gap between two papered walls in the colonial
 * revival house's hall).
 *
 * A link between two volumes (townkit links, a doorway in the wall they share) is cut where the
 * design puts it, and in six designs a room's partition meets that wall inside the doorway: the
 * partition splits it into a way through (0.8–1 m) and a slot of 0.17–0.28 m beside it, which
 * reads as a gap between the walls. towns/audit_straddles.py finds them and writes their places
 * (art/br/towns/link-slots.json, the town kit's frame and the model's centre).
 *
 * Here each slot is walled up on the near LOD: the wall's faces from the strip just past the
 * doorway's jamb (both of its finishes, the wainscot or base board too) copied over the slot, and
 * the jamb's reveal moved to the slot's far side, where the doorway now ends. Horizontal faces at
 * the floor and the head are not copied (the floor and the lintel's underside are there already).
 * Collision: a box in each slot (too narrow to pass, but shots went through).
 *
 *   node art/blender/br/close_link_slots.mjs <manifest-in> <collision-in> <revision> [--only=id,…]
 *     [--slots=art/br/towns/link-slots-2.json] [--reveals-only]
 *
 * (linkmove-v1, 2026-12-14, owner: "gap at the wall inside this building": the supermarket's and
 * the hill restaurant's second doorway into the hall opens onto the side of the stair flight;
 * hqslots-v1 walled up the narrow side of the step that ends in it and left 0.44 m and 0.52 m
 * beside it, narrower than a player (a 0.7 m hull), a slit up the stair. link-slots-2.json walls
 * up the rest of each; the block's first doorway is the way through.)
 *
 * (slotjamb-v1, 2026-12-14, owner: "still gap inside this building", the specialist centre's
 * entrance hall: hqslots-v1 walled its link slot up but left the jamb's reveal where it was. That
 * reveal ran the storey's full height (no lintel break over the link), past the y window below, so
 * it was neither moved nor copied, and the filled slot stood open on its doorway side: a hollow
 * 0.22 m box whose back faces are culled, a slit to the room behind from any slant. A reveal past
 * the window is now copied, cut to the floor..head, to the slot's open end. --reveals-only adds
 * just those copies to a slot walled up already (no wall copies, no collision box).)
 *
 * (hqslots-v1, 2026-12-08, owner: "gap inside this building. fix buttom floor", the specialist
 * centre's ground floor: the hospital quarter's designs had not been through the audit. Run with
 * --only for them; the three earlier ones are walled up already.)
 *
 * Writes <id>.<revision>.lod0.glb for each model changed, models.<revision>.json and
 * collision.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, collisionIn, revision] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"));
if (!revision) {
  console.error(
    "usage: close_link_slots.mjs <manifest-in> <collision-in> <revision> [--only=id,…]",
  );
  process.exit(1);
}
// --only: these models' slots alone (the others' were walled up by an earlier revision).
const ONLY = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
// --slots: another list of slots (link-slots-2.json: what a doorway's other side left, 2026-12-14).
const SLOTS_FILE =
  process.argv.find((a) => a.startsWith("--slots="))?.slice(8) ?? "art/br/towns/link-slots.json";
// --reveals-only: the slots are walled up already; add the reveal at their open end alone.
const REVEALS_ONLY = process.argv.includes("--reveals-only");
// Backed pieces (see backing): the slots of --slots files; hqslots-v1's were written without.
const BACKING = process.argv.some((a) => a.startsWith("--slots="));
const SLOTS = Object.fromEntries(
  Object.entries(JSON.parse(fs.readFileSync(path.join(REPO, SLOTS_FILE), "utf8"))).filter(
    ([id]) => !id.startsWith("_") && (!ONLY || ONLY.includes(id)),
  ),
);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** The wall's skins reach this far out of its core (wainscot 4 cm, lifted trim). */
const SKIN = 0.07;
const EPS = 0.002;

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}

function splitPoly(poly, axis, edge, keepBelow) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const da = (a.POSITION[axis] - edge) * (keepBelow ? 1 : -1),
      db = (b.POSITION[axis] - edge) * (keepBelow ? 1 : -1);
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db),
        v = {};
      for (const sem of Object.keys(a)) v[sem] = a[sem].map((n, k) => n + (b[sem][k] - n) * t);
      out.push(v);
    }
  }
  return out;
}

/** The part of a polygon inside a box. */
function clip(poly, box) {
  for (let axis = 0; axis < 3 && poly.length >= 3; axis++) {
    poly = splitPoly(poly, axis, box[axis], false);
    if (poly.length >= 3) poly = splitPoly(poly, axis, box[axis + 3], true);
  }
  return poly.length >= 3 ? poly : null;
}

const normalOf = (t) => {
  const [a, b, c] = t.map((v) => v.POSITION);
  const ab = b.map((n, i) => n - a[i]),
    ac = c.map((n, i) => n - a[i]);
  const n = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const len = Math.hypot(...n);
  return len < 1e-10 ? null : n.map((x) => x / len);
};

/**
 * A copy of a piece set 4 mm back into the wall and 2 cm wider each way along it and up it: the
 * piece's edges meet its neighbours' at corners that are not theirs (T-junctions), and a hairline
 * opens there in the rasteriser, the stair or the room behind showing through (linkmove-v1). Seen
 * through such a crack the backing is the same wall.
 */
function backing(piece, n, ax) {
  const lo = (k) => Math.min(...piece.map((v) => v.POSITION[k])),
    hi = (k) => Math.max(...piece.map((v) => v.POSITION[k]));
  const [a0, a1, y0, y1] = [lo(ax), hi(ax), lo(1), hi(1)];
  return piece.map((v) => {
    const c = Object.fromEntries(Object.entries(v).map(([s, a]) => [s, [...a]]));
    const P = c.POSITION;
    for (let k = 0; k < 3; k++) P[k] -= n[k] * 0.004;
    if (Math.abs(P[ax] - a0) < 1e-4) P[ax] -= 0.02;
    if (Math.abs(P[ax] - a1) < 1e-4) P[ax] += 0.02;
    if (Math.abs(P[1] - y0) < 1e-4) P[1] -= 0.02;
    if (Math.abs(P[1] - y1) < 1e-4) P[1] += 0.02;
    return c;
  });
}

/** A copy of a vertex moved along an axis. */
const moved1 = (v, ax, shift) =>
  Object.fromEntries(
    Object.entries(v).map(([sem, a]) => [
      sem,
      sem === "POSITION" ? a.map((x, k) => (k === ax ? x + shift : x)) : [...a],
    ]),
  );

/** One slot in one primitive: the strip past the jamb copied over the slot, the jamb moved. */
function fillSlot(p, s, centre) {
  const ax = s.axis === "x" ? 0 : 2,
    cx = s.axis === "x" ? 2 : 0;
  const off = ax === 0 ? centre[0] : centre[1],
    coff = cx === 0 ? centre[0] : centre[1];
  const a0 = s.a[0] - off,
    a1 = s.a[1] - off,
    jamb = s.jamb - off,
    w = a1 - a0,
    shift = s.into * w;
  const c0 = s.c[0] - coff - SKIN,
    c1 = s.c[1] - coff + SKIN;
  const [y0, y1] = s.y;
  // The source strip: past the jamb, the slot's width.
  const src0 = Math.min(jamb, jamb - shift),
    src1 = Math.max(jamb, jamb - shift);
  const box = (lo, hi, ylo, yhi) => {
    const b = [0, ylo, 0, 0, yhi, 0];
    b[ax] = lo;
    b[ax + 3] = hi;
    b[cx] = c0;
    b[cx + 3] = c1;
    return b;
  };
  const srcBox = box(
    src0 + (s.into < 0 ? EPS : 0),
    src1 - (s.into > 0 ? EPS : 0),
    y0 - 0.01,
    y1 + 0.01,
  );

  const attrs = Object.fromEntries(p.listSemantics().map((k) => [k, p.getAttribute(k)]));
  const index = p.getIndices(),
    count = index?.getCount() ?? attrs.POSITION.getCount();
  const tris = [];
  for (let i = 0; i < count; i += 3)
    tris.push(
      [0, 1, 2].map((k) =>
        Object.fromEntries(
          Object.entries(attrs).map(([sem, a]) => [
            sem,
            a.getElement(index ? index.getScalar(i + k) : i + k, []),
          ]),
        ),
      ),
    );
  let moved = 0,
    copied = 0;
  const added = [];
  for (const t of tris) {
    const n = normalOf(t);
    if (!n) continue;
    const P = t.map((v) => v.POSITION);
    // The jamb's reveal: in the jamb's plane, facing into the doorway, within the wall (the wall
    // segment's end, its storey high: the part over the head goes into the lintel). Moved to the
    // slot's far side.
    if (
      Math.abs(n[ax]) > 0.9 &&
      P.every(
        (v) =>
          Math.abs(v[ax] - jamb) < 0.01 &&
          v[cx] > c0 &&
          v[cx] < c1 &&
          v[1] > y0 - 0.4 &&
          v[1] < y1 + 0.75,
      )
    ) {
      if (REVEALS_ONLY) {
        if (n[ax] * s.into > 0.9) {
          added.push(t.map((v) => moved1(v, ax, shift)));
          moved++;
        }
        continue;
      }
      for (const v of t) v.POSITION[ax] += shift;
      moved++;
      continue;
    }
    // A reveal taller than that window (the storey's full height, no lintel over the link): a
    // copy cut to the floor..head at the slot's open end, facing the doorway (slotjamb-v1).
    if (
      n[ax] * s.into > 0.9 &&
      P.every((v) => Math.abs(v[ax] - jamb) < 0.01 && v[cx] > c0 && v[cx] < c1)
    ) {
      const cut = clip(t, box(jamb - 0.01, jamb + 0.01, y0 - 0.01, y1));
      if (cut) {
        const piece = cut.map((v) => moved1(v, ax, shift));
        for (let k = 1; k < piece.length - 1; k++) added.push([piece[0], piece[k], piece[k + 1]]);
        moved++;
      }
      continue;
    }
    if (REVEALS_ONLY) continue;
    // The wall's faces past the jamb: copied over the slot. Not the floor or the head.
    const flat = Math.abs(n[1]) > 0.9;
    if (flat && P.every((v) => Math.abs(v[1] - y0) < 0.02 || Math.abs(v[1] - y1) < 0.02)) continue;
    if (Math.abs(n[ax]) > 0.9) continue; // ends and reveals in the strip: none belongs in a wall
    const clipped = clip(t, srcBox);
    if (!clipped) continue;
    // (Copies: a corner inside the strip is the face's own vertex, and moving it moved the face.
    // Under a link's head, heads-v1, that was the head's corner over the slot, a sliver open.)
    const piece = clipped.map((v) =>
      Object.fromEntries(Object.entries(v).map(([sem, a]) => [sem, [...a]])),
    );
    for (const v of piece) v.POSITION = v.POSITION.map((x, k) => (k === ax ? x + shift : x));
    for (let k = 1; k < piece.length - 1; k++) added.push([piece[0], piece[k], piece[k + 1]]);
    if (BACKING) {
      const b = backing(piece, n, ax);
      for (let k = 1; k < b.length - 1; k++) added.push([b[0], b[k], b[k + 1]]);
    }
    copied++;
  }
  if (!moved && !copied) return [0, 0];
  const all = [...tris, ...added];
  const arrays = Object.fromEntries(Object.keys(attrs).map((k) => [k, []]));
  for (const t of all) {
    if (!normalOf(t)) continue;
    for (const v of t)
      for (const sem of Object.keys(attrs)) {
        if (sem === "NORMAL") {
          const len = Math.hypot(...v[sem]) || 1;
          arrays[sem].push(...v[sem].map((x) => x / len));
        } else arrays[sem].push(...v[sem]);
      }
  }
  p.setIndices(null);
  for (const [sem, a] of Object.entries(attrs))
    p.setAttribute(
      sem,
      ROOT_DOC.createAccessor().setType(a.getType()).setArray(new Float32Array(arrays[sem])),
    );
  return [moved, added.length];
}

let ROOT_DOC = null;
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const col = structuredClone(collision);
col.worldRevision = revision;
const log = [];
for (const [id, { centre, slots }] of Object.entries(SLOTS)) {
  const model = manifest.models[id];
  if (!model) throw new Error(`${id}: not in ${manifestIn}`);
  const lod = model.lods[0];
  const doc = (ROOT_DOC = await readModel(lod.file));
  const prims = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .filter((p) => p.getMode() === 4);
  for (const s of slots) {
    let moved = 0,
      added = 0;
    for (const p of prims) {
      const [m, a] = fillSlot(p, s, centre);
      moved += m;
      added += a;
    }
    if (!added) throw new Error(`${id}: nothing to copy over the slot ${JSON.stringify(s)}`);
    if (REVEALS_ONLY) {
      log.push(
        `${id}: slot ${s.a.join("..")} y ${s.y.join("..")}: reveal at its open end, ${added} triangles`,
      );
      continue;
    }
    // Its collision box.
    const ax = s.axis === "x" ? 0 : 2,
      cx = s.axis === "x" ? 2 : 0;
    const b = [0, s.y[0], 0, 0, s.y[1], 0];
    const off = (k) => (k === 0 ? centre[0] : centre[1]);
    b[ax] = s.a[0] - off(ax);
    b[ax + 3] = s.a[1] - off(ax);
    b[cx] = s.c[0] - off(cx);
    b[cx + 3] = s.c[1] - off(cx);
    const r = b.map((v) => Math.round(v * 100) / 100);
    col.models[id].push(r);
    log.push(
      `${id}: slot ${s.axis} ${r[ax]}..${r[ax + 3]} (${(s.a[1] - s.a[0]).toFixed(2)} m, y ${s.y[0]}..${s.y[1]}) walled up: ${added} triangles, jamb ${moved} moved; box ${JSON.stringify(r)}`,
    );
  }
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
fs.writeFileSync(path.join(MODELS, `collision.${revision}.json`), JSON.stringify(col));
console.log(log.join("\n"));
