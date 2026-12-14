/**
 * Link doorways that a room's wall cuts in two, moved clear of it (owner, 2026-12-14: "gap at the
 * wall inside this building", the stepped hillside terraces by Central Hospital).
 *
 * The terraces' doorway from the three-storey limestone block into the timber-clad one (a link,
 * townkit links, ground and first floor) was cut at z -1.0..0.2, and the wall between the block's
 * two back rooms meets the shared wall at z -0.38..-0.22: inside it. Each room got a piece of
 * the doorway, 0.62 m and 0.42 m, both narrower than a player (a 0.7 m hull), so no way through
 * at all, and the narrow one read as a slit up the corner where the partition met the room's
 * accent wall. close_link_slots.mjs walls up a slot beside a way through; here there is no way
 * through to keep, so the doorway moves into one room (the design: designs_hospital.py, at -2.6).
 *
 * The move swaps two pieces of the same wall in the near LOD, storey by storey:
 *
 *  - the doorway's own faces (its reveals at the two jambs, the threshold under it and the head
 *    over it, heads-v1): every triangle inside the wall's thickness, the storey's band and the
 *    old span that has a corner on a jamb, moved along the wall by the move;
 *  - the wall's faces over the new span (both rooms' sides): cut out of the wall's triangles and
 *    moved back by the same distance, over the old span, where the doorway was.
 *
 * Nothing else moves: the partition's end, which stood in the doorway, is now inside the wall.
 * Collision: the head's box moves with the doorway, the wall's boxes lose the new span up to the
 * head's top, and the old span gets a box from the floor to the head's top.
 *
 *   node art/blender/br/move_link_doorways.mjs <manifest-in> <collision-in> <revision> [--only=id,…]
 *
 * The moves: art/br/towns/link-moves.json, in the published model's frame (the town kit's less
 * the model's centre, as link-slots.json gives it): per model, { axis, c: [c0, c1] (the wall's
 * thickness), floor (the storey's floor height), head, from: [a0, a1], to: [b0, b1] }.
 *
 * Writes <id>.<revision>.lod0.glb for each model changed, models.<revision>.json and
 * collision.<revision>.json (every other model's entry as it was).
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
    "usage: move_link_doorways.mjs <manifest-in> <collision-in> <revision> [--only=id,…]",
  );
  process.exit(1);
}
const ONLY = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
const MOVES = Object.fromEntries(
  Object.entries(
    JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/link-moves.json"), "utf8")),
  ).filter(([id]) => !id.startsWith("_") && (!ONLY || ONLY.includes(id))),
);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** On a plane or a jamb: this close (m). The wall's faces: this far out of its core at most. */
const ON = 0.004;
const SKIN = 0.02;
/** A storey's band: from just under its floor (the threshold's foot) to just under the next. */
const BELOW = 0.16;
const ABOVE = 3.005;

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

/** A polygon cut by a box: the piece inside it and the pieces outside (each a convex polygon). */
function cutBox(poly, box) {
  const outside = [];
  let inside = poly;
  for (let axis = 0; axis < 3 && inside.length >= 3; axis++) {
    const lo = splitPoly(inside, axis, box[axis], true);
    if (lo.length >= 3) outside.push(lo);
    inside = splitPoly(inside, axis, box[axis], false);
    if (inside.length < 3) break;
    const hi = splitPoly(inside, axis, box[axis + 3], false);
    if (hi.length >= 3) outside.push(hi);
    inside = splitPoly(inside, axis, box[axis + 3], true);
  }
  return { inside: inside.length >= 3 ? inside : null, outside };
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
const fan = (poly) => {
  const out = [];
  for (let k = 1; k < poly.length - 1; k++) out.push([poly[0], poly[k], poly[k + 1]]);
  return out;
};
const copyVertex = (v) => Object.fromEntries(Object.entries(v).map(([s, a]) => [s, [...a]]));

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

/** One move in one primitive. Returns [doorway triangles moved, wall pieces moved back]. */
function moveDoorway(p, m) {
  const ax = m.axis === "x" ? 0 : 2,
    cx = m.axis === "x" ? 2 : 0;
  const [a0, a1] = m.from,
    shift = m.to[0] - m.from[0],
    [b0, b1] = [a0 + shift, a1 + shift];
  const [c0, c1] = m.c;
  const y0 = m.floor - BELOW,
    y1 = m.floor + ABOVE;
  const within = (v, lo, hi) =>
    v[cx] > c0 - SKIN &&
    v[cx] < c1 + SKIN &&
    v[1] > y0 &&
    v[1] < y1 &&
    v[ax] > lo - ON &&
    v[ax] < hi + ON;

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
  // The region of wall the doorway moves into: its span, the storey's band, the wall's skins.
  const region = [0, y0, 0, 0, y1, 0];
  region[ax] = b0;
  region[ax + 3] = b1;
  region[cx] = c0 - SKIN;
  region[cx + 3] = c1 + SKIN;
  let moved = 0,
    back = 0;
  const out = [];
  for (const t of tris) {
    const n = normalOf(t);
    if (!n) continue;
    const P = t.map((v) => v.POSITION);
    // The doorway's faces: in the old span, a corner on a jamb.
    if (
      P.every((v) => within(v, a0, a1)) &&
      P.some((v) => Math.abs(v[ax] - a0) < ON || Math.abs(v[ax] - a1) < ON)
    ) {
      for (const v of t) v.POSITION[ax] += shift;
      moved++;
      out.push(t);
      continue;
    }
    // The wall's faces, in its two planes, over the new span: the piece there moved back.
    const onPlane =
      Math.abs(n[cx]) > 0.9 &&
      P.every((v) => Math.abs(v[cx] - P[0][cx]) < 1e-4) &&
      (Math.abs(P[0][cx] - c0) < ON || Math.abs(P[0][cx] - c1) < ON);
    const spans = [0, 1, 2].every(
      (k) =>
        Math.max(...P.map((v) => v[k])) > region[k] + 1e-4 &&
        Math.min(...P.map((v) => v[k])) < region[k + 3] - 1e-4,
    );
    if (!onPlane || !spans) {
      out.push(t);
      continue;
    }
    const { inside, outside } = cutBox(t.map(copyVertex), region);
    for (const piece of outside) out.push(...fan(piece));
    if (inside) {
      for (const v of inside) v.POSITION[ax] -= shift;
      out.push(...fan(inside), ...fan(backing(inside, n, ax)));
      back++;
    }
  }
  if (!moved && !back) return [0, 0];
  const arrays = Object.fromEntries(Object.keys(attrs).map((k) => [k, []]));
  for (const t of out) {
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
  return [moved, back];
}

/** Collision boxes less a region (each box that overlaps it split round it). */
function subtract(boxes, r) {
  const out = [];
  for (const b of boxes) {
    if (![0, 1, 2].every((k) => b[k] < r[k + 3] - 1e-6 && b[k + 3] > r[k] + 1e-6)) {
      out.push(b);
      continue;
    }
    let rest = [...b];
    for (let k = 0; k < 3; k++) {
      if (rest[k] < r[k]) {
        const lo = [...rest];
        lo[k + 3] = r[k];
        out.push(lo);
        rest[k] = r[k];
      }
      if (rest[k + 3] > r[k + 3]) {
        const hi = [...rest];
        hi[k] = r[k + 3];
        out.push(hi);
        rest[k + 3] = r[k + 3];
      }
    }
  }
  return out;
}

let ROOT_DOC = null;
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const col = structuredClone(collision);
col.worldRevision = revision;
const log = [];
for (const [id, moves] of Object.entries(MOVES)) {
  const model = manifest.models[id];
  if (!model) throw new Error(`${id}: not in ${manifestIn}`);
  const lod = model.lods[0];
  const doc = (ROOT_DOC = await readModel(lod.file));
  const prims = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .filter((p) => p.getMode() === 4);
  let boxes = col.models[id];
  for (const m of moves) {
    let moved = 0,
      back = 0;
    for (const p of prims) {
      const [a, b] = moveDoorway(p, m);
      moved += a;
      back += b;
    }
    if (!moved || !back)
      throw new Error(
        `${id}: the doorway ${JSON.stringify(m)}: ${moved} faces, ${back} wall pieces`,
      );
    const ax = m.axis === "x" ? 0 : 2,
      cx = m.axis === "x" ? 2 : 0;
    const shift = m.to[0] - m.from[0];
    const box = (lo, hi) => {
      const b = [0, m.floor, 0, 0, m.head, 0];
      b[ax] = lo;
      b[ax + 3] = hi;
      b[cx] = m.c[0];
      b[cx + 3] = m.c[1];
      return b;
    };
    // The doorway's own boxes (its head, heads-v1) move with it; the wall's boxes lose what the
    // moved ones and the opening under them take; the old span is wall from floor to head's top.
    const own = boxes.filter(
      (b) =>
        b[cx] > m.c[0] - 0.01 &&
        b[cx + 3] < m.c[1] + 0.01 &&
        b[ax] > m.from[0] - 0.01 &&
        b[ax + 3] < m.from[1] + 0.01 &&
        b[1] >= m.floor - 0.01 &&
        b[4] <= m.floor + ABOVE,
    );
    if (!own.length) throw new Error(`${id}: no head box over ${JSON.stringify(m)}`);
    const lo = Math.min(...own.map((b) => b[ax])),
      hi = Math.max(...own.map((b) => b[ax + 3])),
      top = Math.max(...own.map((b) => b[4]));
    const r = (v) => Math.round(v * 10000) / 10000;
    const carried = own.map((b) => b.map((v, k) => (k === ax || k === ax + 3 ? r(v + shift) : v)));
    const before = boxes.length;
    boxes = boxes.filter((b) => !own.includes(b));
    const open = box(lo + shift, hi + shift);
    open[4] = top;
    boxes = subtract(boxes, open.map(r));
    const opened = boxes.length - (before - own.length);
    const shut = box(lo, hi);
    shut[4] = top;
    boxes.push(...carried, shut);
    log.push(
      `${id}: doorway ${m.axis} ${m.from[0]}..${m.from[1]} → ${(m.from[0] + shift).toFixed(3)}..${(m.from[1] + shift).toFixed(3)} (floor ${m.floor}): ${moved} doorway triangles moved, ${back} wall triangles cut and moved back; collision: ${own.length} head box(es) moved, ${opened >= 0 ? "+" : ""}${opened} wall boxes round the new opening, 1 closing the old`,
    );
  }
  col.models[id] = boxes;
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
