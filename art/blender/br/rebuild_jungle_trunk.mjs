/**
 * The jungle tree's trunk and branches, rebuilt (owner, 2026-11-30: "broken threes … they are
 * invisible", south of Forgotten Ruins).
 *
 * The island's jungle species (vegetation species 3, tree-jungle: "sf:a9fabfb…", art/br/assets/
 * kit.json) came with its bark as a skeleton: every ring of the trunk and of every branch
 * collapsed to one point, so 1,563 of its 1,584 bark triangles have no area. Only the leaves
 * were drawn: a canopy 12–22 m up with nothing under it but a few slivers (the red streaks),
 * and the trunk a post nobody could see (vegetation.ts TRUNK: "a stick 8 cm across").
 *
 * Here the skeleton (789 points, 799 segments, one piece) is grown back into tubes: rooted at
 * its lowest point, each segment as thick as the twigs it carries (the pipe model: radius ∝
 * tips^0.5, the trunk TRUNK_RADIUS at its foot), with the bark's own material and texture
 * (around the tube and along it, a metre of bark a repeat). Twigs thinner than a LOD's least
 * radius are left out (they are inside the leaves), so each LOD keeps to its triangle budget.
 * The leaves, and the few bark triangles that do have an area, are kept as they are.
 *
 *   node art/blender/br/rebuild_jungle_trunk.mjs <manifest-in> <revision>
 *
 * Writes tree-jungle.<revision>.lod<n>.glb and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!manifestIn || !revision) {
  console.error("usage: rebuild_jungle_trunk.mjs <manifest-in> <revision>");
  process.exit(1);
}
const ID = "tree-jungle";
/** The trunk's radius at its foot (m, at the model's scale 1: vegetation.ts TRUNK.jungle). */
export const TRUNK_RADIUS = 0.3;
/** A tip's radius (m): the pipe model's unit. */
const TIP = 0.022;
/** Per LOD: the least radius drawn (m) and the sides of a tube by its radius. */
const LODS = [
  { least: 0.042, sides: (r) => (r > 0.15 ? 7 : r > 0.07 ? 5 : 3) },
  { least: 0.06, sides: (r) => (r > 0.15 ? 6 : 3) },
  { least: 0.09, sides: (r) => (r > 0.15 ? 5 : 3) },
];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The bark's skeleton (model space): points, segments, and the triangles that have an area. */
function skeleton(prim, M) {
  const pos = prim.getAttribute("POSITION"),
    idx = prim.getIndices();
  const P = (i) => {
    const e = pos.getElement(i, []);
    return [
      M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12],
      M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13],
      M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14],
    ];
  };
  const ids = new Map(),
    pts = [];
  const id = (p) => {
    const k = p.map((v) => v.toFixed(3)).join(",");
    if (!ids.has(k)) {
      ids.set(k, pts.length);
      pts.push(p);
    }
    return ids.get(k);
  };
  const edges = new Set(),
    solid = [];
  for (let t = 0; t < idx.getCount(); t += 3) {
    const corners = [0, 1, 2].map((k) => idx.getScalar(t + k));
    const v = [...new Set(corners.map((c) => id(P(c))))];
    if (v.length === 3) {
      const [a, b, c] = corners.map(P);
      if (Math.hypot(...cross(sub(b, a), sub(c, a))) > 1e-6) solid.push(corners);
    }
    for (let i = 0; i < v.length; i++)
      for (let j = i + 1; j < v.length; j++)
        edges.add(`${Math.min(v[i], v[j])}-${Math.max(v[i], v[j])}`);
  }
  const adj = pts.map(() => []);
  for (const e of edges) {
    const [a, b] = e.split("-").map(Number);
    adj[a].push(b);
    adj[b].push(a);
  }
  return { pts, adj, solid, P };
}

/** Rooted at the lowest point: each point's parent and how many tips it carries. */
function grow(pts, adj) {
  let root = 0;
  pts.forEach((p, i) => p[1] < pts[root][1] && (root = i));
  const parent = new Int32Array(pts.length).fill(-2);
  parent[root] = -1;
  const order = [root];
  for (let k = 0; k < order.length; k++)
    for (const w of adj[order[k]])
      if (parent[w] === -2) {
        parent[w] = order[k];
        order.push(w);
      }
  const tips = new Float64Array(pts.length);
  for (let k = order.length - 1; k >= 0; k--) {
    const u = order[k];
    if (tips[u] === 0) tips[u] = 1;
    if (parent[u] >= 0) tips[parent[u]] += tips[u];
  }
  const radius = Array.from(tips, (n) => Math.min(TRUNK_RADIUS, TIP * Math.sqrt(n)));
  // The trunk at its foot is TRUNK_RADIUS whatever its tips say, tapering to its first fork.
  radius[root] = TRUNK_RADIUS;
  return { root, parent, order, radius };
}

/** Tubes along the segments whose far end is at least `least` thick. */
function tubes({ pts }, { parent, order, radius }, lod) {
  const position = [],
    normal = [],
    uv = [],
    index = [];
  const along = new Float64Array(pts.length);
  for (const u of order) {
    const p = parent[u];
    if (p < 0) continue;
    along[u] = along[p] + Math.hypot(...sub(pts[u], pts[p]));
    if (radius[u] < lod.least) continue;
    const a = pts[p],
      b = pts[u];
    const dir = norm(sub(b, a));
    // A side vector not along the segment, then the two across it.
    const ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const s1 = norm(cross(dir, ref)),
      s2 = cross(dir, s1);
    const n = lod.sides(radius[p]);
    const base = position.length / 3;
    for (const [at, r, v] of [
      [a, radius[p], along[p]],
      [b, radius[u], along[u]],
    ])
      for (let k = 0; k <= n; k++) {
        const t = (k / n) * Math.PI * 2;
        const o = [0, 1, 2].map((j) => Math.cos(t) * s1[j] + Math.sin(t) * s2[j]);
        position.push(at[0] + o[0] * r, at[1] + o[1] * r, at[2] + o[2] * r);
        normal.push(...o);
        // Around once, a metre of bark a repeat along (the texture is twice as tall as wide).
        uv.push(k / n, v / 2);
      }
    for (let k = 0; k < n; k++) {
      const i0 = base + k,
        i1 = base + n + 1 + k;
      index.push(i0, i1, i0 + 1, i0 + 1, i1, i1 + 1);
    }
  }
  return { position, normal, uv, index };
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
const m = manifest.models[ID];
for (const [level, lod] of m.lods.entries()) {
  const doc = await io.read(modelFile(lod.file));
  const root = doc.getRoot();
  const node = root
    .listNodes()
    .find(
      (n) =>
        n.getMesh() && /bark/i.test(n.getMesh().listPrimitives()[0].getMaterial()?.getName() ?? ""),
    );
  if (!node) throw new Error(`${lod.file}: no bark`);
  const prim = node.getMesh().listPrimitives()[0];
  const M = node.getWorldMatrix();
  const was = prim.getIndices().getCount() / 3;
  const sk = skeleton(prim, M);
  const tree = grow(sk.pts, sk.adj);
  const t = tubes(sk, tree, LODS[Math.min(level, LODS.length - 1)]);
  // The bark triangles that have an area, as they were.
  const pos = prim.getAttribute("POSITION"),
    nrm = prim.getAttribute("NORMAL"),
    tex = prim.getAttribute("TEXCOORD_0");
  const turned = (e) =>
    norm([
      M[0] * e[0] + M[4] * e[1] + M[8] * e[2],
      M[1] * e[0] + M[5] * e[1] + M[9] * e[2],
      M[2] * e[0] + M[6] * e[1] + M[10] * e[2],
    ]);
  for (const tri of sk.solid) {
    const base = t.position.length / 3;
    for (const c of tri) {
      t.position.push(...sk.P(c));
      t.normal.push(...turned(nrm.getElement(c, [])));
      t.uv.push(...tex.getElement(c, []));
    }
    t.index.push(base, base + 1, base + 2);
  }
  // The new bark: model space, on a node of its own at the origin (the old node's transform
  // was the dequantisation of the old positions).
  const buffer = root.listBuffers()[0];
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const bark = doc
    .createPrimitive()
    .setMaterial(prim.getMaterial())
    .setAttribute("POSITION", acc("VEC3", new Float32Array(t.position)))
    .setAttribute("NORMAL", acc("VEC3", new Float32Array(t.normal)))
    .setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(t.uv)))
    .setIndices(acc("SCALAR", new Uint32Array(t.index)));
  const mesh = doc.createMesh(node.getMesh().getName()).addPrimitive(bark);
  node.setMesh(mesh).setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
  // (A parent's transform, if any, would move it: the bark node must be a root.)
  for (const n of root.listNodes())
    if (n.listChildren().includes(node)) throw new Error("bark node has a parent");
  await doc.transform(
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${ID}.${revision}.lod${level}.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  const tris = root
    .listMeshes()
    .flatMap((x) => x.listPrimitives())
    .reduce(
      (n, p) =>
        n +
        (p.getIndices() ? p.getIndices().getCount() : p.getAttribute("POSITION").getCount()) / 3,
      0,
    );
  out.models[ID].lods[level] = {
    ...lod,
    file,
    tris,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
  console.log(
    `${file}: bark ${t.index.length / 3} triangles (was ${was}, ${sk.solid.length} of them with an area), ${tris} in all`,
  );
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(`models.${revision}.json`);
