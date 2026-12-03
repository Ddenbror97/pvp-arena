/**
 * Rooftops (owner, 2026-12-03: "some gaps at the high Downtown apartments on the roof around the
 * rooftop, same for some Buildings close to la shopping with rooftop", "reduce the size of the
 * sun chairs at the rooftop"). Four fixes on the published models, one revision:
 *
 * 1. The towers' glass railings (Downtown's and Skyline's condo, office and brick storeys: the
 *    roofs' balustrades and the floors' balconies). Each pane is a closed box whose bottom face
 *    lies on the parapet's or the slab's top, in a double-sided, blended material: the pane's
 *    bottom and the opaque top it stands on fought for the same pixels. The panes' downward
 *    faces are taken out (nothing ever sees them: they stand on the stone).
 * 2. The same towers' lifted tops (closeLifted): the coplanar pass (offset_coplanar.mjs) had
 *    lifted the parapet tops 1.4 cm off the pane bottoms and off each other at the corners,
 *    leaving them over their walls with nothing between; the parapet is hollow, so from the
 *    deck the city showed through that slit all along it. The walls' top corners under such a
 *    top go up to it. Run on La Shopping's eight designs as well, after their coplanar pass.
 * 3. The town kit's copings (the 58 designs in art/br/towns/cap-fixes.json, La Shopping's
 *    among them): the underside close_caps.mjs added ended on the cap's footprint, a millimetre
 *    short of the cap's faces, and seen from the roof the sky showed through that slit as a
 *    bright line between the wall and its coping. Each underside now reaches 3 mm past the
 *    faces of every cap it is under (a side coping's corners are under the long one's end too).
 * 4. The sun loungers (sunchair: 2 m long, 1.6 m wide and 1.65 m tall as fitted) to a
 *    lounger's size, 0.6 of it (1.2 m by 0.95 m, 1 m tall), wherever they stand.
 *
 *   node art/blender/br/roof_fixes.mjs <manifest> <revision> [--only=<id>,…]
 *
 * Run for roofs-v1 on models.caps-v1.json (as models.roofs-v1.json), then offset_coplanar.mjs
 * --tag=roofs-v1 on La Shopping's eight designs (the rooms' wall trim fought the walls: owner,
 * "thise lines makes it flicker"), then this again --only those eight (the copings' undersides
 * back on their plane, the lifted tops' walls up to them). Checked in the island explorer
 * (scripts/br/explorer) from the Downtown pool deck and the La Shopping residences' roof.
 *
 * Edits <manifest> in place: the LODs it rewrites as <id>.<revision>.lod<N>.glb. Collision is
 * unchanged (the panes' and the copings' boxes are as they were; the loungers have none).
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
const [manifestIn, revision] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// `--only=a,b`: just these models (the copings again after the coplanar pass).
const ONLY = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
if (!revision) {
  console.error("usage: roof_fixes.mjs <manifest> <revision>");
  process.exit(1);
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const TOWERS = ["condo", "office", "brick"].flatMap((s) =>
  ["roof-a", "roof-b", "floor"].map((p) => `${s}-${p}`),
);
/** La Shopping's eight designs (the coplanar pass ran on them for roofs-v1). */
const LA_SHOPPING = [
  "residences",
  "boutique-hotel",
  "office",
  "shops-red",
  "shops-teal",
  "townhouses",
  "corner-cafe",
  "clinic",
].map((s) => `ls-${s}`);
const CAPS = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/cap-fixes.json"), "utf8"));
/** How far a coping's underside reaches past its faces (m). */
const REACH = 0.003;
/** Faces lifted by the coplanar pass sit up to two lifts (3 cm) off their plane (close_caps). */
const LIFTED = 0.035;
const LOUNGER = 0.6;

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}
const prims = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives());

/** The glass's downward flat faces out of its index. Returns how many went. */
function dropPaneBottoms(doc) {
  let dropped = 0;
  for (const p of prims(doc)) {
    if (!/glass/i.test(p.getMaterial()?.getName() ?? "")) continue;
    const pos = p.getAttribute("POSITION");
    const idx = p.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const at = (i) => pos.getElement(idx ? idx.getScalar(i) : i, []);
    const keep = [];
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      const flat = Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[1] - c[1]) < 1e-3;
      // Winding: the face's normal's y (down: the pane's bottom).
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (flat && ny < 0) {
        dropped++;
        continue;
      }
      for (let k = 0; k < 3; k++) keep.push(idx ? idx.getScalar(i + k) : i + k);
    }
    if (dropped)
      p.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(keep)));
  }
  return dropped;
}

/** Each coping's underside out past the cap's faces (cap-fixes.json `caps`, its materials). */
function reachUndersides(doc, id, fix) {
  let moved = 0;
  for (const p of prims(doc)) {
    if (!fix.m.some((m) => p.getMaterial()?.getName() === `${id}-${m}`)) continue;
    const pos = p.getAttribute("POSITION"),
      nor = p.getAttribute("NORMAL");
    if (!nor) continue;
    const v = [],
      nv = [];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      nor.getElement(i, nv);
      if (nv[1] > -0.9) continue;
      // Every cap the corner is under (a side coping's corners are under the long one's end
      // too): pushed out past the faces of each, the farthest push on each axis.
      const out = [...v];
      let under = false;
      for (const [x0, y0, z0, x1, , z1] of fix.caps) {
        if (Math.abs(v[1] - y0) > LIFTED) continue;
        if (v[0] < x0 - 0.01 || v[0] > x1 + 0.01 || v[2] < z0 - 0.01 || v[2] > z1 + 0.01) continue;
        // (Back on the cap's plane: the coplanar pass, offset_coplanar.mjs, run after this one
        // on La Shopping's designs for their wall trim, took the side copings' undersides 1.5
        // cm down where they overlap the long ones' at the corners, which opened the slit
        // again. The same material and texture on both: their overlap cannot be seen.)
        if (!under) out[1] = y0;
        under = true;
        const push = (a, lo, hi) => {
          const t =
            Math.abs(v[a] - lo) < 0.01
              ? lo - REACH
              : Math.abs(v[a] - hi) < 0.01
                ? hi + REACH
                : v[a];
          if (Math.abs(t - v[a]) > Math.abs(out[a] - v[a])) out[a] = t;
        };
        push(0, x0, x1);
        push(2, z0, z1);
      }
      if (under && (out[0] !== v[0] || out[1] !== v[1] || out[2] !== v[2])) {
        pos.setElement(i, out);
        moved++;
      }
    }
  }
  return moved;
}

/**
 * Tops the coplanar pass lifted (offset_coplanar.mjs: 1.5 cm up, off the face they fought) with
 * their walls left under them: the towers' parapet tops, lifted off the pane bottoms and off
 * each other where they overlap at the corners, stood 1.4 cm over their walls with nothing
 * between, and the parapet is hollow: from the deck the city showed through that slit all along
 * the parapet. A lifted top faces up and meets no face of another plane at any corner while a
 * wall's top corner stands 8 to 20 mm under one of its own; every wall's top corner on its old
 * plane, under it (on its edges too), goes up to it. Returns how many corners moved.
 */
function closeLifted(doc) {
  const tris = [];
  for (const p of prims(doc)) {
    if (/glass/i.test(p.getMaterial()?.getName() ?? "")) continue;
    const pos = p.getAttribute("POSITION"),
      idx = p.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    for (let i = 0; i < n; i += 3) {
      const ids = [0, 1, 2].map((k) => (idx ? idx.getScalar(i + k) : i + k));
      const vs = ids.map((j) => pos.getElement(j, []));
      const e1 = vs[1].map((x, k) => x - vs[0][k]),
        e2 = vs[2].map((x, k) => x - vs[0][k]);
      const c = [
        e1[1] * e2[2] - e1[2] * e2[1],
        e1[2] * e2[0] - e1[0] * e2[2],
        e1[0] * e2[1] - e1[1] * e2[0],
      ];
      const L = Math.hypot(...c);
      if (L < 1e-9) continue;
      tris.push({ pos, ids, vs, n: c.map((x) => x / L) });
    }
  }
  const key = (v) => v.map((x) => Math.round(x / 0.0006)).join(",");
  const at = new Map();
  tris.forEach((t, i) =>
    t.vs.forEach((v) => (at.get(key(v)) ?? at.set(key(v), []).get(key(v))).push(i)),
  );
  const wall = (t) => Math.abs(t.n[1]) < 0.1;
  // A wall's top corners: the corners at its highest y.
  const topOf = (t, k) => t.vs[k][1] >= Math.max(...t.vs.map((v) => v[1])) - 1e-4;
  const raise = new Map(); // position accessor -> Map(vertex -> y)
  tris.forEach((t, i) => {
    if (t.n[1] < 0.999) return;
    const y = t.vs[0][1];
    const near = t.vs.flatMap((v) => at.get(key(v)) ?? []);
    if (
      near.some((j) => j !== i && !(tris[j].n[1] > 0.999 && Math.abs(tris[j].vs[0][1] - y) < 1e-4))
    )
      return;
    let dd = 0;
    for (let s = 0.008; s <= 0.0201 && !dd; s += 0.0006)
      for (const v of t.vs)
        if ((at.get(key([v[0], v[1] - s, v[2]])) ?? []).some((j) => wall(tris[j]))) dd = s;
    if (!dd) return;
    const old = { n: t.n, vs: t.vs.map((v) => [v[0], v[1] - dd, v[2]]) };
    for (const u of tris) {
      if (!wall(u)) continue;
      u.ids.forEach((j, k) => {
        const v = u.vs[k];
        if (!topOf(u, k) || Math.abs(v[1] - (y - dd)) > 0.0008 || !inside(v, old, 0.0008)) return;
        const m = raise.get(u.pos) ?? raise.set(u.pos, new Map()).get(u.pos);
        m.set(j, Math.max(m.get(j) ?? -Infinity, y));
      });
    }
  });
  let moved = 0;
  for (const [pos, m] of raise)
    for (const [j, y] of m) {
      const v = pos.getElement(j, []);
      v[1] = y;
      pos.setElement(j, v);
      moved++;
    }
  return moved;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Is p (on u's plane) inside triangle u, within tol of it? */
function inside(p, u, tol = 0) {
  const [a, b, c] = u.vs;
  const s = (x, y, z) => {
    const e1 = y.map((q, k) => q - x[k]),
      e2 = z.map((q, k) => q - x[k]);
    return dot(u.n, [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ]);
  };
  const e = (x, y) => -tol * Math.hypot(y[0] - x[0], y[1] - x[1], y[2] - x[2]) - 1e-9;
  return s(a, b, p) >= e(a, b) && s(b, c, p) >= e(b, c) && s(c, a, p) >= e(c, a);
}

/** The whole model scaled about its origin (on the ground at y 0, centred). */
function scaleModel(doc, s) {
  for (const p of prims(doc)) {
    const pos = p.getAttribute("POSITION");
    const v = [];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      pos.setElement(
        i,
        v.map((c) => c * s),
      );
    }
  }
  return 1;
}

const manifestFile = path.join(MODELS, manifestIn);
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const log = [];
const jobs = [
  ...TOWERS.map((id) => [id, (doc) => dropPaneBottoms(doc), "pane bottoms out"]),
  ...[...TOWERS, ...LA_SHOPPING].map((id) => [
    id,
    (doc) => closeLifted(doc),
    "wall corners up to their lifted tops",
  ]),
  ...Object.entries(CAPS).map(([id, fix]) => [
    id,
    (doc) => reachUndersides(doc, id, fix),
    "underside corners out",
  ]),
  ["sunchair", (doc) => scaleModel(doc, LOUNGER), `scaled ${LOUNGER}`],
];
for (const [id, fix, what] of jobs) {
  if (ONLY && !ONLY.includes(id)) continue;
  const model = manifest.models[id];
  if (!model) {
    log.push(`${id}: not in the manifest`);
    continue;
  }
  const done = new Map();
  for (const [li, lod] of model.lods.entries()) {
    if (li > 1 || lod.farFacade) continue;
    // (A LOD listed twice, as the lounger's middle and far, is written once.)
    if (done.has(lod.file)) {
      model.lods[li] = { ...model.lods[done.get(lod.file)] };
      continue;
    }
    const doc = await readModel(lod.file);
    const n = fix(doc);
    if (!n) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium" }),
    );
    const file = `/fps/br/models/${id}.${revision}.lod${li}.glb`;
    await io.write(path.join(REPO, "public", file), doc);
    const tris = prims(doc).reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0);
    const scaled =
      id === "sunchair" && lod.size ? { size: lod.size.map((c) => +(c * LOUNGER).toFixed(2)) } : {};
    model.lods[li] = {
      ...lod,
      ...scaled,
      file,
      tris,
      kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
    };
    done.set(lod.file, li);
    log.push(`${id} lod${li}: ${n} ${what}`);
  }
  if (id === "sunchair") {
    model.size = model.size.map((c) => +(c * LOUNGER).toFixed(2));
    model.scale = +(model.scale * LOUNGER).toFixed(6);
    // The far LOD (the middle one's file) follows it.
    for (const [li, lod] of model.lods.entries())
      if (li > 1 && done.has(lod.file)) model.lods[li] = { ...model.lods[done.get(lod.file)] };
  }
}
fs.writeFileSync(manifestFile, JSON.stringify(manifest));
console.log(log.join("\n"));
