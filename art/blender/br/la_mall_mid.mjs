/**
 * La Shopping's mall: its middle LOD as the near one looks (owner, 2026-11-30: "houses around la
 * shopping change design on the roofs/door", seen from the plane about 300 m up and driving).
 *
 * The middle LOD (looks-v2) differed from the near one and from the far one, which is a picture
 * of the near one, in the two things that show from the air:
 *  - its four entrances were black slabs, 8 by 4 m and 6 by 3.6 m: the model's old doors, kept
 *    in the middle LOD after the near one was cut open round them (rooms-v1), and painted black.
 *    Near and far, an entrance shows the lit hall or the passage through it;
 *  - its 86 by 10 m skylight looked down onto the ground floor in the middle LOD's cast
 *    concrete, a third as bright as the polished floors and galleries the near LOD has under it:
 *    a dark blue strip on the roof between two light ones.
 * So from the plane the mall's roof went light, dark blue and light again, and its entrances
 * from wall to black, as it went far, middle and near.
 *
 * Here each such face of the middle LOD takes the colour of what the near LOD shows there,
 * through the entrance (looking 35° down, as from the plane) or straight down through the glass:
 * the first surface the near LOD has behind it, by its vertex colour, its material's colour and its texture's mean (linear), for
 * the middle LOD's own material (its texture's mean taken out again). Each recoloured triangle
 * gets vertices of its own. Nothing else changes: same triangles, same materials, the glass as
 * see-through as it was.
 *
 *   node art/blender/br/la_mall_mid.mjs <manifest-in> <revision>
 *
 * And the car park beside it keeps its middle LOD out to 800 m, as the mall does (below).
 *
 * Writes public/fps/br/models/la-shopping-mall.<revision>.lod1.glb and models.<revision>.json
 * (the manifest in with that file; worldRevision unchanged: placements and collision are the
 * same). Prints what it recoloured and to what.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { NodeIO } from "@gltf-transform/core";
import { meshopt } from "@gltf-transform/functions";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2);
if (!manifestIn || !revision) {
  console.error("usage: la_mall_mid.mjs <manifest-in> <revision>");
  process.exit(1);
}
const ID = "la-shopping-mall";
const GARAGE = "la-shopping-garage";
/** An entrance sheet: no channel of its colour above this. */
const BLACK = 0.04;
/** Rays a side across a face sampled (its grid). */
const GRID = 9;
/** The near LOD has no surface this close (m) to a sheet's plane: it is open there. */
const OPEN = 0.6;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const linear = (b) => (b <= 0.04045 ? b / 12.92 : ((b + 0.055) / 1.055) ** 2.4);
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

/** A texture's mean colour (linear RGB), 1 for none. */
const means = new Map();
async function textureMean(texture) {
  if (!texture) return [1, 1, 1];
  if (means.has(texture)) return means.get(texture);
  const { data, info } = await sharp(Buffer.from(texture.getImage()))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += info.channels)
    for (let c = 0; c < 3; c++) sum[c] += linear(data[i + c] / 255);
  const mean = sum.map((v) => v / (data.length / info.channels));
  means.set(texture, mean);
  return mean;
}

/** A document's triangles in model space, each with what colours it (linear). */
async function triangles(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      const tex = await textureMean(material?.getBaseColorTexture());
      const base = material?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const pos = prim.getAttribute("POSITION"),
        col = prim.getAttribute("COLOR_0"),
        idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      for (let k = 0; k < count; k += 3) {
        const ii = idx ? [0, 1, 2].map((j) => idx.getScalar(k + j)) : [k, k + 1, k + 2];
        const v = ii.map((i) => apply(world, pos.getElement(i, [])));
        const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
        const len = Math.hypot(...n);
        if (len < 1e-9) continue;
        const vc = col ? col.getElement(ii[0], []) : [1, 1, 1, 1];
        out.push({
          prim,
          k,
          v,
          n: n.map((x) => x / len),
          material,
          tex,
          base,
          vc,
          glass: material?.getAlphaMode() === "BLEND",
          // What it shows (linear RGB): vertex colour × material colour × texture mean.
          shows: [0, 1, 2].map((c) => vc[c] * base[c] * tex[c]),
        });
      }
    }
  }
  return out;
}

/** The first triangle (not glass) a ray meets after `from` m, and where. */
function cast(tris, o, d, from = 1e-4) {
  let best = null;
  for (const t of tris) {
    if (t.glass) continue;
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
    if (at > from && (!best || at < best.at)) best = { t, at };
  }
  return best;
}

/** Mean of what the near LOD shows along rays `d` from points `o` past `from` m. */
function looking(near, rays, from) {
  const sum = [0, 0, 0];
  let n = 0;
  for (const [o, d] of rays) {
    const hit = cast(near, o, d, from);
    if (!hit) continue;
    for (let c = 0; c < 3; c++) sum[c] += hit.t.shows[c];
    n++;
  }
  return n ? { colour: sum.map((v) => v / n), seen: n / rays.length } : null;
}

/** Grid points over a triangle list's box on its plane (axis `a`, `b` across). */
function gridOver(tris, a, b, at) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const t of tris)
    for (const p of t.v)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k]);
        hi[k] = Math.max(hi[k], p[k]);
      }
  const points = [];
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      const p = [0, 0, 0];
      p[a] = lo[a] + (hi[a] - lo[a]) * ((i + 0.5) / GRID);
      p[b] = lo[b] + (hi[b] - lo[b]) * ((j + 0.5) / GRID);
      p[3 - a - b] = at(lo, hi);
      points.push(p);
    }
  return { points, lo, hi };
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const entry = manifest.models[ID];
const nearDoc = await io.read(modelFile(entry.lods[0].file));
const midDoc = await io.read(modelFile(entry.lods[1].file));
const near = await triangles(nearDoc);
const mid = await triangles(midDoc);

/** Per primitive of the middle LOD: triangle start index → its new colour (linear RGB). */
const recolour = new Map();
const setColour = (t, rgb) => {
  // The colour the middle LOD's material and texture are to show: its vertex colour.
  const vc = [0, 1, 2].map((c) => Math.min(1, rgb[c] / Math.max(1e-3, t.base[c] * t.tex[c])));
  if (!recolour.has(t.prim)) recolour.set(t.prim, new Map());
  recolour.get(t.prim).set(t.k, [...vc, t.vc[3] ?? 1]);
};

// 1. The entrance sheets: black boxes (a door slab: its faces and sides, joined within 0.35 m),
// where the near LOD is open. Seen as from the plane: rays 35° down through the opening onto what the near LOD has
// behind it (the hall's floor, a passage's).
const black = mid.filter(
  (t) => !t.glass && Math.max(t.vc[0], t.vc[1], t.vc[2]) < BLACK && Math.abs(t.n[1]) < 0.1,
);
const slabs = [];
const boxOf = (t) => {
  const lo = [0, 1, 2].map((k) => Math.min(...t.v.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...t.v.map((p) => p[k])));
  return { lo, hi };
};
for (const t of black) {
  const b = boxOf(t);
  const slab = slabs.find((s) =>
    [0, 1, 2].every((k) => b.lo[k] <= s.hi[k] + 0.35 && b.hi[k] >= s.lo[k] - 0.35),
  );
  if (slab) {
    slab.tris.push(t);
    for (let k = 0; k < 3; k++) {
      slab.lo[k] = Math.min(slab.lo[k], b.lo[k]);
      slab.hi[k] = Math.max(slab.hi[k], b.hi[k]);
    }
  } else slabs.push({ tris: [t], lo: b.lo, hi: b.hi });
}
// (Slabs that grew into each other are one.)
for (let merged = true; merged;) {
  merged = false;
  for (let i = 0; i < slabs.length && !merged; i++)
    for (let j = i + 1; j < slabs.length && !merged; j++) {
      const a = slabs[i],
        b = slabs[j];
      if (![0, 1, 2].every((k) => b.lo[k] <= a.hi[k] + 0.35 && b.hi[k] >= a.lo[k] - 0.35)) continue;
      a.tris.push(...b.tris);
      for (let k = 0; k < 3; k++) {
        a.lo[k] = Math.min(a.lo[k], b.lo[k]);
        a.hi[k] = Math.max(a.hi[k], b.hi[k]);
      }
      slabs.splice(j, 1);
      merged = true;
    }
}
const DOWN = (35 * Math.PI) / 180;
for (const slab of slabs) {
  const { lo, hi, tris } = slab;
  // Its thin side is across the opening; it faces out from the middle of the model.
  const axis = hi[0] - lo[0] < hi[2] - lo[2] ? 0 : 2;
  const across = axis === 0 ? 2 : 0;
  const out = Math.sign(lo[axis] + hi[axis]) || 1;
  const face = out > 0 ? hi[axis] : lo[axis];
  const back = out > 0 ? lo[axis] : hi[axis];
  const rays = [];
  const straight = [];
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      const p = [0, 0, 0];
      p[axis] = face;
      p[across] = lo[across] + (hi[across] - lo[across]) * ((i + 0.5) / GRID);
      p[1] = lo[1] + (hi[1] - lo[1]) * ((j + 0.5) / GRID);
      const d = [0, -Math.sin(DOWN), 0];
      d[axis] = -out * Math.cos(DOWN);
      // (Started where the ray crosses the opening's outer plane, 3 m back along it.)
      rays.push([
        sub(
          p,
          d.map((x) => x * 3),
        ),
        d,
      ]);
      const o = [...p];
      o[axis] = face + out * 3;
      const s = [0, 0, 0];
      s[axis] = -out;
      straight.push([o, s]);
    }
  // Open in the near LOD: straight in, nothing within OPEN of the slab's planes.
  const open = straight.filter(([o, d]) => {
    const hit = cast(near, o, d);
    return !hit || hit.at > 3 + Math.abs(face - back) + OPEN;
  }).length;
  const name = `${axis === 0 ? "x" : "z"} ${face.toFixed(1)} (${(hi[across] - lo[across]).toFixed(1)} × ${(hi[1] - lo[1]).toFixed(1)} m)`;
  if (open < straight.length * 0.8) {
    console.log(
      `black sheet at ${name}: the near LOD is not open there (${open}/${straight.length}), left`,
    );
    continue;
  }
  // Past the slab: 3 m to its face, its thickness, then what the near LOD has.
  const look = looking(near, rays, 3 + Math.abs(face - back) / Math.cos(DOWN) + 0.05);
  if (!look) {
    console.log(`black sheet at ${name}: nothing seen through it, left`);
    continue;
  }
  for (const t of tris) setColour(t, look.colour);
  console.log(
    `entrance at ${name}: ${tris.length} triangles, black → ${look.colour.map((v) => v.toFixed(2))} (the near LOD's behind it, ${Math.round(look.seen * 100)} % of rays)`,
  );
}

// 2. Under the skylight: what the middle LOD shows straight down through its glass.
const glass = mid.filter((t) => t.glass && Math.abs(t.n[1]) > 0.9);
if (glass.length) {
  const { points, lo, hi } = gridOver(glass, 0, 2, (l) => l[1]);
  const down = [0, -1, 0];
  const rays = points.map((p) => [[p[0], lo[1] - 0.01, p[2]], down]);
  const look = looking(near, rays, 0);
  const under = new Set();
  for (const [o, d] of rays) {
    const hit = cast(mid, o, d);
    if (hit && hit.t.n[1] > 0.9) under.add(hit.t);
  }
  if (look)
    for (const t of under) {
      setColour(t, look.colour);
      console.log(
        `under the glass (${(hi[0] - lo[0]).toFixed(0)} × ${(hi[2] - lo[2]).toFixed(0)} m): ${t.material?.getName()} at y ${t.v[0][1].toFixed(1)}, ${t.shows.map((v) => v.toFixed(2))} → ${look.colour.map((v) => v.toFixed(2))}`,
      );
    }
}

// Each recoloured triangle on vertices of its own, with its colour.
for (const [prim, colours] of recolour) {
  const idx = prim.getIndices();
  const names = prim.listSemantics();
  const count = prim.getAttribute("POSITION").getCount();
  const added = [];
  const indices = Array.from(idx.getArray());
  for (const [k, rgba] of colours)
    for (let j = 0; j < 3; j++) {
      added.push({ from: indices[k + j], rgba });
      indices[k + j] = count + added.length - 1;
    }
  for (const name of names) {
    const src = prim.getAttribute(name);
    const size = src.getElementSize();
    const data = src.getArray();
    const next = new data.constructor((count + added.length) * size);
    next.set(data);
    added.forEach((a, i) => {
      for (let c = 0; c < size; c++) next[(count + i) * size + c] = data[a.from * size + c];
    });
    const acc = midDoc
      .createAccessor()
      .setType(src.getType())
      .setNormalized(src.getNormalized())
      .setArray(next)
      .setBuffer(src.getBuffer());
    if (name === "COLOR_0") {
      const scale = src.getNormalized() ? (data instanceof Uint8Array ? 255 : 65535) : 1;
      added.forEach((a, i) => {
        for (let c = 0; c < size; c++)
          acc.getArray()[(count + i) * size + c] =
            scale === 1 ? a.rgba[c] : Math.round(a.rgba[c] * scale);
      });
    }
    prim.setAttribute(name, acc);
  }
  const big = count + added.length > 65535;
  prim.setIndices(
    midDoc
      .createAccessor()
      .setType("SCALAR")
      .setArray(big ? Uint32Array.from(indices) : Uint16Array.from(indices))
      .setBuffer(idx.getBuffer()),
  );
}

// The garage beside it: its far LOD is a box, and the front of it the photograph of its open
// decks' dark inside, where from the air the decks are lit: it keeps its middle LOD to the
// building ring (800 m) as the mall does, not the houses' (600 m).
const garage = manifest.models[GARAGE];
if (garage && garage.ring === "dwelling") {
  garage.ring = "building";
  console.log(`${GARAGE}: ring dwelling → building`);
}

const file = `${ID}.${revision}.lod1.glb`;
await midDoc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(path.join(MODELS, file), midDoc);
entry.lods[1] = { ...entry.lods[1], file: `/fps/br/models/${file}` };
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(manifest));
console.log(`wrote ${file} and models.${revision}.json`);
