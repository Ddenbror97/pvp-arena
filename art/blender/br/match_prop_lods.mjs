/**
 * The props' coarser LODs made to look like their near LOD (final map LOD audit, 2026-12-06,
 * owner: "i have seen some single items change form/shift depend on distance, example Rocks.
 * none drivable cars, often single objects on fields … i dont want any item randomly
 * shift/change style").
 *
 * audit_prop_lods.mjs found, of the 560 placed models that are not buildings:
 *  - nearly every coarser LOD without normals: process_assets.mjs's silhouette LODs drop them
 *    (and the facade atlas' middle LODs never had them), so three shades them faceted. A rock
 *    smooth and textured up close turned into a cut gem at 60 or 250 m, a car's body into flat
 *    panels: the "change of style".
 *  - an untextured LOD's colour one mean per material, so a rock's moss, a car's rust and
 *    paint, a container's markings went to one flat tone (up to half the sRGB range off).
 *  - shapes reduced to a triangle budget, not to an error: some lost whole parts (a fence box
 *    to 1 % of its surface, a lamp's head), others sat metres off where the change happens.
 *
 * Here, per model and coarser LOD (`ring`: where it takes over):
 *  - untextured: rebuilt from the near LOD by edge collapse to an error of `PX` pixels at its
 *    ring (meshopt, absolute error), unless that is no nearer the near LOD than what it has, or
 *    takes over `GROW` its triangles; then the LOD keeps its own triangles. Either way it is
 *    given the near LOD's normals and colours where it lies: each corner of a triangle the
 *    normal and the colour of the near LOD's surface nearest it on its side (the colour of the
 *    texture as seen from the ring: blurred to the texels a pixel covers there).
 *  - on a texture (its own or the facade atlas) but without normals: the near LOD's normals.
 *  - anything else is left as it is.
 * Nothing moves: every LOD keeps the near LOD's frame, and the near LOD (and the collision
 * built from it) is never rewritten. A rewritten LOD is kept only when audit says it is no
 * worse in shape and look than the old one.
 *
 *   node art/blender/br/match_prop_lods.mjs <manifest-in> <revision> <counts.txt> [--only=a,b]
 *
 * Writes public/fps/br/models/<id>.<revision>.lod<N>.glb and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { Document } from "@gltf-transform/core";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import {
  BUILDINGS,
  PX_AT_1M,
  blurAt,
  boxOf,
  classOf,
  compare,
  cross,
  dot,
  facadeAtlas,
  io,
  nearest,
  norm,
  readCounts,
  readLod,
  ringOf,
  sub,
} from "./prop-lod-kit.mjs";

const { MeshoptSimplifier } = await import(
  path.join(process.cwd(), "node_modules/meshoptimizer/index.js")
);
await MeshoptSimplifier.ready;

const MODELS = "public/fps/br/models";
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const [manifestIn, revision, countsFile] = args;
if (!manifestIn || !revision || !countsFile) {
  console.error("usage: match_prop_lods.mjs <manifest-in> <revision> <counts.txt> [--only=a,b]");
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const counts = readCounts(countsFile);
const only = flag("only")?.split(",");
const atlas = facadeAtlas(manifest);
// --part=k/n: only every n-th model from the k-th (one process a core), written to a part file;
// --merge=n: the n parts into the manifest.
const part = flag("part")?.split("/").map(Number);
const merge = Number(flag("merge") ?? 0);
const partFile = (k) => `art/br/${revision}.part${k}.json`;

/** The error a rebuilt LOD is reduced to, in pixels at its ring (1080 p, 75°). */
const PX = 0.5;
/** A rebuild may have at most this many times the old LOD's triangles (and `ADD` more). */
const GROW = 2.5;
const ADD = 120;
/** Never more than this share of the near LOD's triangles. */
const OF_NEAR = 0.6;
/** Corners sample the near LOD this far in from the corner, toward the triangle's middle. */
const INSET = 0.2;
/** A normal turned more than this from its face (cos) is the face's instead. */
const AGREE = 0.15;

/** The near LOD's surface as one welded, indexed mesh (1 mm), for the simplifier. */
function welded(near) {
  const ids = new Map();
  const pos = [];
  const idx = [];
  for (const t of near.tris)
    for (const p of t.P) {
      const key = p.map((x) => Math.round(x * 1000)).join(",");
      let i = ids.get(key);
      if (i === undefined) {
        i = pos.length / 3;
        ids.set(key, i);
        pos.push(...p);
      }
      idx.push(i);
    }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** The near LOD reduced to `error` m (and no fewer than `floor` triangles), or to `goal`. */
function rebuild(mesh, { error, goal, floor }) {
  const flags = ["ErrorAbsolute", "Prune"];
  let [out] = MeshoptSimplifier.simplify(mesh.indices, mesh.positions, 3, floor * 3, error, flags);
  if (out.length / 3 > goal)
    [out] = MeshoptSimplifier.simplify(mesh.indices, mesh.positions, 3, goal * 3, 1e9, flags);
  const tris = [];
  for (let i = 0; i + 2 < out.length; i += 3) {
    const P = [0, 1, 2].map((k) => {
      const v = out[i + k] * 3;
      return [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]];
    });
    const face = norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
    if (!Number.isFinite(face[0]) || Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0]))) < 1e-10)
      continue;
    tris.push({ P, face });
  }
  return tris;
}

/**
 * Normals (and with `seen`, colours) for triangles from the near LOD: per corner, from the
 * near surface nearest a point a little in from it, on the triangle's side. Corners at one
 * point whose normals agree are one vertex (normal and colour averaged): smooth where the
 * near LOD is, a crease where it has one.
 */
function paint(tris, near, seen) {
  const toNear = nearest(near);
  const toSeen = seen ? nearest(seen) : null;
  const verts = new Map();
  const list = [];
  const index = [];
  for (const t of tris) {
    const face = t.face;
    const c = [0, 1, 2].map((k) => (t.P[0][k] + t.P[1][k] + t.P[2][k]) / 3);
    for (let j = 0; j < 3; j++) {
      const q = t.P[j].map((x, k) => x * (1 - INSET) + c[k] * INSET);
      let n = toNear(q, face, 0.05).normal();
      if (dot(n, face) < AGREE) n = face;
      const col = toSeen ? toSeen(q, face, 0.05).colour() : null;
      // (Texture coordinates part vertices too: a facade atlas' views meet at its edges.)
      const key = `${t.P[j].map((x) => Math.round(x * 1e4)).join(",")}|${n
        .map((x) => Math.round(x * 4))
        .join(",")}|${t.uv?.[j].map((x) => Math.round(x * 1e5)).join(",") ?? ""}`;
      let v = verts.get(key);
      if (!v) {
        v = { p: t.P[j], n: [0, 0, 0], c: [0, 0, 0], k: 0, uv: t.uv?.[j] ?? null, i: list.length };
        verts.set(key, v);
        list.push(v);
      }
      for (let k = 0; k < 3; k++) {
        v.n[k] += n[k];
        if (col) v.c[k] += col[k];
      }
      v.k++;
      index.push(v.i);
    }
  }
  return { verts: list, index };
}

/** A one-mesh LOD file: positions, normals, colours or texture coordinates, one material. */
async function write(file, { verts, index }, { colours, material }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const acc = (type, array, normalized = false) =>
    doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", Float32Array.from(verts.flatMap((v) => v.p))))
    .setAttribute("NORMAL", acc("VEC3", Float32Array.from(verts.flatMap((v) => norm(v.n)))))
    .setIndices(acc("SCALAR", Uint32Array.from(index)));
  if (colours)
    prim.setAttribute(
      "COLOR_0",
      acc("VEC3", Float32Array.from(verts.flatMap((v) => v.c.map((x) => Math.min(1, x / v.k))))),
    );
  else prim.setAttribute("TEXCOORD_0", acc("VEC2", Float32Array.from(verts.flatMap((v) => v.uv))));
  const mat = doc
    .createMaterial(material.name)
    .setBaseColorFactor(material.color)
    .setRoughnessFactor(material.roughness)
    .setMetallicFactor(material.metalness)
    .setDoubleSided(material.doubleSided);
  prim.setMaterial(mat);
  doc
    .createScene()
    .addChild(doc.createNode("lod").setMesh(doc.createMesh("lod").addPrimitive(prim)));
  await doc.transform(
    prune({ keepAttributes: true }),
    meshopt({
      encoder: MeshoptEncoder,
      level: "high",
      quantizeNormal: 8,
      quantizeColor: 8,
      quantizeTexcoord: 16,
    }),
  );
  await io.write(path.join("public", file), doc);
  return Math.round(fs.statSync(path.join("public", file)).size / 1024);
}

/** Whether `after` is no worse than `before`, in shape and look (a little slack for noise). */
const noWorse = (after, before) =>
  !!process.env.FORCE ||
  (after.px95 <= Math.max(before.px95 * 1.1, 0.6) &&
    after.colLocal <= before.colLocal + 3 &&
    // (The whole model's mean is a looser test: a lamp's far LOD that lost its head and pole
    // had the right mean colour, and the one that has them back is 14 steps off it.)
    after.colMean <= Math.max(before.colMean + 3, 16) &&
    Math.abs(after.bottom) <= Math.abs(before.bottom) + 0.05);

/**
 * Still off where it takes over, whatever was tried (its shape by more than `px` pixels, or a
 * part of it gone that was `lost` pixels from what is left, or, cut out of a texture, a fifth of
 * what it draws gone): drawn as the next finer LOD instead, the same
 * file, if that is at most `tris` triangles. Not the foliage (by the thousand, and it thins
 * out and fades anyway). E.g. the scarecrow's middle LOD had lost its arms, the shopping
 * cart's its basket: models whose near LOD is cut out of a texture (alpha), which the
 * vertex-coloured rebuild cannot be.
 */
const NEAR_COPY = {
  px: 2,
  lost: 4,
  /** Cut out of a texture: at least this share of what the near LOD draws. */
  shown: 0.8,
  tris: 2000,
  skip: new Set(["bush", "undergrowth", "undergrowth-heavy", "jungle-tree"]),
};
const stillOff = (s, opaque, tris = 0, finerTris = Infinity) =>
  tris > finerTris ||
  (!opaque && s.shownRatio < NEAR_COPY.shown) ||
  s.px95 > NEAR_COPY.px ||
  (s.geoMax * PX_AT_1M) / s.at > NEAR_COPY.lost;

const out = structuredClone(manifest);
const report = [];
let trisBefore = 0;
let trisAfter = 0;
const ids = merge ? [] : Object.keys(manifest.models);
for (const [n, id] of ids.entries()) {
  const m = manifest.models[id];
  const cls = classOf(m);
  if (BUILDINGS.has(cls) || !counts.get(id) || (only && !only.includes(id))) continue;
  if (part && n % part[1] !== part[0]) continue;
  const ring = ringOf(m);
  const near = await readLod(m.lods[0].file, { atlas });
  if (!near.tris.length) continue;
  const nearBox = boxOf(near);
  const mesh = near.opaque ? welded(near) : null;
  for (let level = 1; level < m.lods.length; level++) {
    const dist = ring[level - 1];
    const seen = await readLod(m.lods[0].file, {
      blur: blurAt(m.size, dist),
      atlas,
      doc: near.doc,
    });
    // (A far LOD built for its model on purpose is left alone: far-flat-v1, the ruins' paving and
    // tall plants cut from what their middle LOD shows, br-one-look.)
    if (/\.far-flat-v\d+\./.test(m.lods[level].file)) continue;
    const old = await readLod(m.lods[level].file, { atlas });
    if (!old.tris.length) continue;
    const before = compare(seen, old, dist, nearBox);
    const nearCopy = (final) => {
      const finer = out.models[id].lods[level - 1];
      if (
        NEAR_COPY.skip.has(cls) ||
        !stillOff(final, near.opaque, final.tris, finer.tris) ||
        finer.tris > NEAR_COPY.tris ||
        // (The farthest LOD stays one draw: br-models.)
        (level === m.lods.length - 1 && (finer.draws ?? 1) > 1)
      )
        return false;
      out.models[id].lods[level] = { ...finer };
      report.push({
        id,
        cls,
        placed: counts.get(id),
        level,
        how: "near-copy",
        keep: true,
        before,
        after: final,
      });
      trisBefore += before.tris * counts.get(id);
      trisAfter += finer.tris * counts.get(id);
      console.log(
        `${id.padEnd(26)} L${level} drawn as L${level - 1} (px ${final.px95}, lost ${final.geoMax} m)`,
      );
      return true;
    };
    // Already smooth, on a texture or in colours of its own, and in shape: as it is.
    if (old.normals && before.px95 <= 2) {
      nearCopy(before);
      continue;
    }
    const doubleSided = old.tris.some((t) => t.doubleSided);
    const file = `/fps/br/models/${id}.${revision}.lod${level}.glb`;
    // Every way of making this LOD that applies, each tried and measured.
    const tries = [];
    const tryOut = async (how, make) => {
      const f = `/fps/br/models/${id}.${revision}.lod${level}.${tries.length}.tmp.glb`;
      const { tris, kB } = await make(f);
      const after = compare(seen, await readLod(f, { atlas }), dist, nearBox);
      tries.push({ how, f, tris, kB, after });
    };
    const flat = (tris) => async (f) => ({
      tris: tris.length,
      kB: await write(f, paint(tris, near, seen), {
        colours: true,
        material: { name: "flat", color: [1, 1, 1, 1], roughness: 0.9, metalness: 0, doubleSided },
      }),
    });
    if (old.textured && !old.normals) {
      // On a texture: its triangles and texture coordinates, the near LOD's normals.
      const prims = old.doc
        .getRoot()
        .listMeshes()
        .flatMap((x) => x.listPrimitives());
      const mats = new Set(prims.map((p) => p.getMaterial()));
      if (prims.length === 1 && mats.size === 1) {
        const p = prims[0];
        const uv = p.getAttribute("TEXCOORD_0");
        const idx = p.getIndices();
        const n = idx ? idx.getCount() : p.getAttribute("POSITION").getCount();
        const tris = old.tris.map((t, i) => ({
          P: t.P,
          face: t.face,
          uv: [0, 1, 2].map((k) =>
            uv.getElement(idx ? idx.getScalar(i * 3 + k) : i * 3 + k, [0, 0]),
          ),
        }));
        if (tris.length * 3 !== n) throw new Error(`${id} LOD${level}: triangles do not line up`);
        const painted = paint(tris, near, null);
        await tryOut("normals", async (f) => ({
          tris: tris.length,
          kB: await writeTextured(f, painted, old.doc, [...mats][0]),
        }));
      }
    } else await tryOut("own", flat(old.tris.map((t) => ({ P: t.P, face: t.face }))));
    // The near LOD reduced to an error: for an untextured LOD, and for a textured one whose
    // shape is off by more than a couple of pixels where it takes over.
    if (mesh && (!old.textured || before.px95 > 2)) {
      const goal = Math.min(
        Math.max(Math.round(old.tris.length * GROW), old.tris.length + ADD),
        Math.round(near.tris.length * OF_NEAR),
        // (Never more than the finer LOD it follows: br-models.)
        out.models[id].lods[level - 1].tris,
      );
      const tris = rebuild(mesh, {
        error: (PX * dist) / PX_AT_1M,
        goal,
        floor: Math.min(old.tris.length, 12),
      });
      if (tris.length >= 4) await tryOut("rebuilt", flat(tris));
    }
    // The best of those that are no worse than the LOD as it is: shape first, then look; a
    // rebuild that is no nearer in shape than the old triangles is not worth its triangles.
    const fit = tries
      .filter((t) => noWorse(t.after, before))
      // (A coarser LOD never has more triangles than the finer one it follows: br-models.)
      .filter((t) => t.tris <= out.models[id].lods[level - 1].tris)
      .filter((t) => t.how !== "rebuilt" || t.after.px95 < before.px95 - 0.1 || old.textured)
      .sort(
        (x, y) => x.after.px95 + x.after.colLocal / 10 - (y.after.px95 + y.after.colLocal / 10),
      );
    const best = fit[0];
    for (const t of tries) if (t !== best) fs.rmSync(path.join("public", t.f));
    const keep = !!best;
    const after = best?.after ?? tries[0]?.after;
    const how = best?.how ?? tries.map((t) => t.how).join("/");
    if (best) fs.renameSync(path.join("public", best.f), path.join("public", file));
    const tmp = { tris: best?.tris ?? 0, kB: best?.kB ?? 0 };
    if (nearCopy(after ?? before)) {
      if (best) fs.rmSync(path.join("public", file));
      continue;
    }
    report.push({ id, cls, placed: counts.get(id), level, how, keep, before, after });
    if (!keep) continue;
    trisBefore += before.tris * counts.get(id);
    trisAfter += tmp.tris * counts.get(id);
    const { facade: _wasFacade, ...rest } = m.lods[level];
    out.models[id].lods[level] = {
      ...(how === "normals" ? m.lods[level] : rest),
      file,
      tris: tmp.tris,
      draws: 1,
      kB: tmp.kB,
    };
    console.log(
      `${id.padEnd(26)} L${level} ${how.padEnd(7)} px ${before.px95}→${after.px95} ` +
        `col ${before.colLocal}/${before.colMean}→${after.colLocal}/${after.colMean} ` +
        `bot ${before.bottom}→${after.bottom} tris ${before.tris}→${tmp.tris}`,
    );
  }
}

/** A textured LOD written again: new geometry, the old material and its texture. */
async function writeTextured(file, { verts, index }, docOld, mat) {
  const doc = docOld; // re-used: its material and texture stay, its mesh is replaced
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", Float32Array.from(verts.flatMap((v) => v.p))))
    .setAttribute("NORMAL", acc("VEC3", Float32Array.from(verts.flatMap((v) => norm(v.n)))))
    .setAttribute("TEXCOORD_0", acc("VEC2", Float32Array.from(verts.flatMap((v) => v.uv))))
    .setIndices(acc("SCALAR", Uint32Array.from(index)))
    .setMaterial(mat);
  for (const node of doc.getRoot().listNodes()) node.dispose();
  for (const mesh of doc.getRoot().listMeshes()) mesh.dispose();
  for (const s of doc.getRoot().listScenes()) s.dispose();
  doc
    .createScene()
    .addChild(doc.createNode("lod").setMesh(doc.createMesh("lod").addPrimitive(prim)));
  await doc.transform(
    prune({ keepAttributes: true }),
    meshopt({
      encoder: MeshoptEncoder,
      level: "high",
      quantizeNormal: 8,
      quantizeColor: 8,
      quantizeTexcoord: 16,
    }),
  );
  await io.write(path.join("public", file), doc);
  return Math.round(fs.statSync(path.join("public", file)).size / 1024);
}

if (part) {
  const lods = {};
  for (const r of report) if (r.keep) (lods[r.id] ??= {})[r.level] = out.models[r.id].lods[r.level];
  fs.writeFileSync(partFile(part[0]), JSON.stringify({ lods, report, trisBefore, trisAfter }));
  process.exit(0);
}
for (let k = 0; k < merge; k++) {
  const p = JSON.parse(fs.readFileSync(partFile(k), "utf8"));
  for (const [id, lods] of Object.entries(p.lods))
    for (const [level, lod] of Object.entries(lods)) out.models[id].lods[level] = lod;
  report.push(...p.report);
  trisBefore += p.trisBefore;
  trisAfter += p.trisAfter;
  fs.rmSync(partFile(k));
}
// (The facade atlas keeps every model's views; it is named by the middle LODs still on it.)
if (out.facades)
  out.facades.models = Object.values(out.models).filter((m) => m.lods[1]?.facade).length;
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
fs.writeFileSync(`art/br/${revision}.report.json`, JSON.stringify(report, null, 1));
const kept = report.filter((r) => r.keep).length;
console.log(
  `models.${revision}.json: ${kept} LODs rewritten, ${report.length - kept} left as they were; ` +
    `placed triangles of those LODs ${trisBefore} → ${trisAfter}`,
);
