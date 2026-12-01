/**
 * The rooms' own surfaces in a building's other materials, marked as rooms (owner, 2026-11-30:
 * "arena nighberhood buildinds have this issue with the inside lights up when running close to
 * the propertys").
 *
 * A room is shaded from outside its building (interior-style.ts ROOM_SHADE): its surfaces fall to
 * a quarter of their light, as a room reads from the street. Only the surfaces in the rooms'
 * material were ("Interior walls and ceiling", "Access floor and steps"), and the older procedural
 * buildings dressed by dress_generic.mjs (the Arena district's apartment blocks, its terraced
 * houses, the police station: dress-v1) build much of their rooms in their outside's materials:
 * an apartment block's ceilings are its facade's paint and its slabs' concrete (761 m²), some of
 * its room walls its white render (226 m²). From the street those stood in the full sun while
 * the walls round them were in shade, and running up to a block, looking up through its windows,
 * every storey showed a lit beige ceiling over a dark room.
 *
 * Here a near LOD's triangle in any other material (not glass, not the window frames; a floor
 * finish's tiles and planks too) is a room's surface when the room is in front of it: from a point 5 cm off its
 * face, the level rays along the model's axes that do not go back into it all meet a surface in
 * the rooms' material first, but at most one (a window, a doorway), and the point is within the
 * rooms' box. Or it is a ceiling over a floor, walled round in any material but for one opening,
 * inside the rooms' plan (a terraced house's rooms are walled in its brick and concrete). Such a triangle gets vertices of its own with the attribute `_room` = 1 (0 on the
 * rest, and on every other primitive of the model): interior-style.ts applyRoomShade shades it
 * as the rooms' material is, its own look unchanged.
 *
 *   node art/blender/br/room_surfaces.mjs <manifest-in> <revision> [--only=a,b] [--dry]
 *
 * By default the dress-v1 buildings (DRESSED below). Writes <id>.<revision>.lod0.glb for each
 * model marked and models.<revision>.json (worldRevision unchanged: the shape is the same).
 * --dry: what it would mark, by model and material.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const WALLS = "Interior walls and ceiling";
const FLOORS = "Access floor and steps";
/** Materials that are never a room's surface here (glass is see-through; frames fade). */
const SKIP = /^(Window frames|facade.*)$/;
/** A level ray meets a room's wall within this (m), or it went out. */
const REACH = 40;
/** A ceiling's middle this far (m) inside the rooms' plan at least (see below). */
const CEILING_IN = 0.3;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const [manifestIn, revision] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!manifestIn || !revision) {
  console.error("usage: room_surfaces.mjs <manifest-in> <revision> [--only=a,b] [--dry]");
  process.exit(1);
}
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
/** The older procedural buildings dressed by dress_generic.mjs (their near LODs dress-v1). */
const DRESSED = [
  "apartment",
  "bungalow",
  "modern-house",
  "police-station",
  "strip-mall",
  "townhouse",
];
const only = flag("only")?.split(",") ?? DRESSED;
const dry = process.argv.includes("--dry");
const MODELS = path.join(process.cwd(), "public/fps/br/models");
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const styled = new Set(
  [
    ...fs
      .readFileSync(path.join(process.cwd(), "src/lib/fps/br/interior-style.ts"), "utf8")
      .slice(0)
      .matchAll(
        /^\s+"?([a-z0-9-]+)"?: "(home|shop|office|works|hall|loft|modern|heritage|rustic)",$/gm,
      ),
  ].map((m) => m[1]),
);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

/** A bounding volume tree over triangles, for rays. */
function bvh(tris) {
  const nodes = [];
  const box = (list) => {
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (const t of list)
      for (const p of t.v)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p[k]);
          hi[k] = Math.max(hi[k], p[k]);
        }
    return { lo, hi };
  };
  const make = (list) => {
    const node = { ...box(list) };
    nodes.push(node);
    if (list.length <= 8) node.tris = list;
    else {
      const ext = sub(node.hi, node.lo);
      const axis = ext[0] > ext[1] ? (ext[0] > ext[2] ? 0 : 2) : ext[1] > ext[2] ? 1 : 2;
      const c = (t) => (t.v[0][axis] + t.v[1][axis] + t.v[2][axis]) / 3;
      list.sort((a, b) => c(a) - c(b));
      const mid = list.length >> 1;
      node.a = make(list.slice(0, mid));
      node.b = make(list.slice(mid));
    }
    return node;
  };
  return make([...tris]);
}
function hitBox(n, o, inv, far) {
  let t0 = 0,
    t1 = far;
  for (let k = 0; k < 3; k++) {
    let a = (n.lo[k] - o[k]) * inv[k],
      b = (n.hi[k] - o[k]) * inv[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}
/** The first triangle (not see-through) a ray meets within `far` (`skip`: one to pass). */
function cast(root, o, d, far, skip) {
  const inv = d.map((x) => (Math.abs(x) < 1e-12 ? 1e12 : 1 / x));
  let best = null,
    bestAt = far;
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (!hitBox(n, o, inv, bestAt)) continue;
    if (!n.tris) {
      stack.push(n.a, n.b);
      continue;
    }
    for (const t of n.tris) {
      if (t === skip || t.clear) continue;
      const [a, b, c] = t.v;
      const e1 = sub(b, a),
        e2 = sub(c, a);
      const p = cross(d, e2);
      const det = dot(e1, p);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub(o, a);
      const u = dot(s, p) / det;
      if (u < 0 || u > 1) continue;
      const q = cross(s, e1);
      const v = dot(d, q) / det;
      if (v < 0 || u + v > 1) continue;
      const at = dot(e2, q) / det;
      if (at > 1e-4 && at < bestAt) {
        bestAt = at;
        best = t;
      }
    }
  }
  return best;
}

const AXES = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const report = [];
let changed = 0;
for (const [id, entry] of Object.entries(manifest.models)) {
  if (!styled.has(id) || !only.includes(id)) continue;
  const doc = await io.read(modelFile(entry.lods[0].file));
  const tris = [];
  const prims = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      const name = material?.getName() ?? "";
      const pos = prim.getAttribute("POSITION"),
        idx = prim.getIndices();
      if (!idx) continue;
      prims.set(prim, { node, name });
      for (let k = 0; k < idx.getCount(); k += 3) {
        const v = [0, 1, 2].map((j) => apply(world, pos.getElement(idx.getScalar(k + j), [])));
        const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
        const len = Math.hypot(...n);
        if (len < 1e-9) continue;
        tris.push({
          prim,
          k,
          v,
          n: n.map((x) => x / len),
          name,
          room: name === WALLS || name === FLOORS,
          clear: material?.getAlphaMode() === "BLEND" || name === "Window frames",
        });
      }
    }
  }
  const rooms = tris.filter((t) => t.room);
  if (!rooms.length) continue;
  const lo = [0, 1, 2].map((k) => Math.min(...rooms.flatMap((t) => t.v.map((p) => p[k]))));
  const hi = [0, 1, 2].map((k) => Math.max(...rooms.flatMap((t) => t.v.map((p) => p[k]))));
  const root = bvh(tris);
  const moving = new Map();
  for (const t of tris) {
    if (t.room || t.clear || SKIP.test(t.name)) continue;
    const c = [0, 1, 2].map((k) => (t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3);
    const q = c.map((x, k) => x + t.n[k] * 0.05);
    if (q.some((x, k) => x < lo[k] - 0.01 || x > hi[k] + 0.01)) continue;
    let asked = 0,
      inRoom = 0;
    for (const d of AXES) {
      if (dot(d, t.n) < -0.5) continue;
      asked++;
      const hit = cast(root, q, d, REACH, t);
      if (hit?.room) inRoom++;
    }
    let room = asked >= 3 && inRoom >= asked - 1;
    // A ceiling (facing down) over a floor, walled round (any material: a terraced house's rooms
    // are walled in its brick and concrete) but for one window or doorway, and inside the rooms'
    // plan by CEILING_IN (a balcony's soffit stands out past the facade).
    if (!room && t.n[1] < -0.7) {
      const inside = [0, 2].every((k) => q[k] > lo[k] + CEILING_IN && q[k] < hi[k] - CEILING_IN);
      if (inside && cast(root, q, [0, -1, 0], 8, t)) {
        let walled = 0;
        for (const d of AXES) if (cast(root, q, d, REACH, t)) walled++;
        room = walled >= 3;
      }
    }
    if (!room) continue;
    const to = "room";
    if (!moving.has(t.prim)) moving.set(t.prim, []);
    const area = Math.hypot(...cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]))) / 2;
    moving.get(t.prim).push({ k: t.k, to, area });
    if (process.env.FACES) {
      const col = t.prim.getAttribute("COLOR_0");
      const c = col ? col.getElement(t.prim.getIndices().getScalar(t.k), []) : null;
      const facing = t.n[1] > 0.7 ? "up" : t.n[1] < -0.7 ? "down" : "side";
      const key = `${t.name} ${facing} c=${
        c
          ? c
              .slice(0, 3)
              .map((x) => x.toFixed(1))
              .join(",")
          : "-"
      }`;
      (globalThis.faces ??= new Map()).set(key, (globalThis.faces.get(key) ?? 0) + area);
    }
  }
  if (!moving.size) continue;
  const byMaterial = {};
  for (const [prim, list] of moving) {
    const name = prims.get(prim).name;
    byMaterial[name] = (byMaterial[name] ?? 0) + list.reduce((s, m) => s + m.area, 0);
  }
  report.push(
    `${id}: ${Object.entries(byMaterial)
      .map(([m, a]) => `${m} ${a.toFixed(0)} m²`)
      .join(", ")}`,
  );
  if (dry) continue;
  mark(doc, moving);
  // (Every other primitive of the model too, all 0: a material's shader reads it, and a missing
  // attribute reads whatever generic value WebGL last held at its slot.)
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives())
      if (!prim.getAttribute("_room") && prim.getAttribute("POSITION"))
        prim.setAttribute(
          "_room",
          doc
            .createAccessor()
            .setType("SCALAR")
            .setArray(new Float32Array(prim.getAttribute("POSITION").getCount()))
            .setBuffer(prim.getAttribute("POSITION").getBuffer()),
        );
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = `/fps/br/models/${id}.${revision}.lod0.glb`;
  await io.write(path.join("public", file), doc);
  const kB = Math.round(fs.statSync(path.join("public", file)).size / 1024);
  entry.lods[0] = { ...entry.lods[0], file, kB };
  changed++;
}
console.log(report.join("\n"));
if (globalThis.faces)
  for (const [k, a] of [...globalThis.faces].sort((x, y) => y[1] - x[1]).slice(0, 25))
    console.log(`  ${a.toFixed(0)} m² ${k}`);
if (!dry) {
  fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(manifest));
  console.log(`${changed} near LODs; models.${revision}.json`);
}

/**
 * Give each primitive the attribute `_room`: 1 on its triangles in `moving` (on vertices of their
 * own: a vertex shared with a face outside keeps 0), 0 on the rest.
 */
function mark(doc, moving) {
  for (const [prim, list] of moving) {
    const idx = Array.from(prim.getIndices().getArray());
    const count = prim.getAttribute("POSITION").getCount();
    const copies = [];
    const room = new Set(list.map((m) => m.k));
    for (const k of room)
      for (let j = 0; j < 3; j++) {
        copies.push(idx[k + j]);
        idx[k + j] = count + copies.length - 1;
      }
    for (const name of prim.listSemantics()) {
      const src = prim.getAttribute(name);
      const size = src.getElementSize();
      const data = src.getArray();
      const next = new data.constructor((count + copies.length) * size);
      next.set(data);
      copies.forEach((v, i) => {
        for (let c = 0; c < size; c++) next[(count + i) * size + c] = data[v * size + c];
      });
      prim.setAttribute(
        name,
        doc
          .createAccessor()
          .setType(src.getType())
          .setNormalized(src.getNormalized())
          .setArray(next)
          .setBuffer(src.getBuffer()),
      );
    }
    const flags = new Float32Array(count + copies.length);
    flags.fill(1, count);
    prim.setAttribute(
      "_room",
      doc
        .createAccessor()
        .setType("SCALAR")
        .setArray(flags)
        .setBuffer(prim.getIndices().getBuffer()),
    );
    const big = count + copies.length > 65535;
    prim.setIndices(
      doc
        .createAccessor()
        .setType("SCALAR")
        .setArray(big ? Uint32Array.from(idx) : Uint16Array.from(idx))
        .setBuffer(prim.getIndices().getBuffer()),
    );
  }
}
