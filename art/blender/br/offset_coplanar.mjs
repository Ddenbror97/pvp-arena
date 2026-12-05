/**
 * Coplanar faces lifted apart (owner, 2026-11-11: "there is some flicker cross some
 * buildings/towers", on the coping of a wall beside a roof stair). Within a model, two
 * triangles in the same plane, facing the same way and overlapping, z-fight: neither wins the
 * depth test, so the surface shimmers as the camera moves. A sweep of every building and
 * structure found them on roof parapets and copings (the prison block, the school, the airport
 * terminal, the superstore's wing roofs), on trim and window glazing laid on walls, and on a few
 * towers' platforms.
 *
 * The smaller triangle of each overlapping pair (trim, a coping, glazing: the detail laid on the
 * larger surface) is lifted `LIFT` along its normal, so it is drawn on top; identical duplicates
 * have one of them lifted. Each lifted triangle gets its own vertices, so nothing around it
 * moves. Collision is unchanged (render only). Writes `<id>.zfix-v1.lod<N>.glb` for the models
 * that have any and points the manifest's LODs at them.
 *
 *   node art/blender/br/offset_coplanar.mjs <manifest.json> [--dry] [--tag=zfix-v1]
 *
 * Run on paint-v1 (the eastport-v1 models) and then on the estates' eight models (access-v14).
 * The LODs it replaced were removed from public/ where nothing else reads them (models.json's
 * lod0s stay: build_collision and the door bake read those); they are in git at ce06bb85.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune, unweld, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const dir = "public/fps/br/models";
const args = process.argv.slice(2);
const dry = args.includes("--dry");
// `--tag=<name>`: the output files' tag (default zfix-v1); a rebuilt model's files get a new one so
// the zfix-v1 files older revisions use stay as they are.
const TAG = args.find((a) => a.startsWith("--tag="))?.slice(6) ?? "zfix-v1";
// Run once on models.paint-v1.json; old revisions are not kept, so the manifest is named.
const manifestArg = args.find((a) => !a.startsWith("--"));
if (!manifestArg) throw new Error("usage: offset_coplanar.mjs <manifest.json> [--tag=<name>]");
const manifestFile = path.join(dir, manifestArg);
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
// `--only=a,b,c`: just these model ids (a fix for one district leaves the rest as they are).
const ONLY = args
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
// `--why`: list each lifted face (its normal, centre and area) for checking against a report.
const WHY = args.includes("--why");
const CLASSES = new Set(["building", "structure", "dwelling", "outbuilding", "hero"]);
/** How far the smaller face is lifted (m): beyond the depth buffer's step at LOD distances. */
const LIFT = 0.015;
/** Most times one face is lifted (faces stacked on one plane). */
const ROUNDS = 4;
/** Same plane: normals within ~2.5°, offsets within this (m). */
const PLANE = 0.004;

function inside(t, p) {
  const n = t.n;
  const ax =
    Math.abs(n[0]) > Math.abs(n[1])
      ? Math.abs(n[0]) > Math.abs(n[2])
        ? 0
        : 2
      : Math.abs(n[1]) > Math.abs(n[2])
        ? 1
        : 2;
  const [i, j] = [0, 1, 2].filter((k) => k !== ax);
  const s = (p1, p2, p3) => (p1[i] - p3[i]) * (p2[j] - p3[j]) - (p2[i] - p3[i]) * (p1[j] - p3[j]);
  const d1 = s(p, t.v[0], t.v[1]),
    d2 = s(p, t.v[1], t.v[2]),
    d3 = s(p, t.v[2], t.v[0]);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/**
 * The area two triangles of one plane share (m², projected on the plane's main axis). Thin
 * overlaps (a floor board's corner tucked over a wall's top, a sill's sliver along a roof) hold
 * neither triangle's centre inside the other, so `inside` alone missed them (owner,
 * 2026-11-18: the fortress's tower roofs flickered along their rims).
 */
function overlapArea(t, u) {
  const n = t.n;
  const ax =
    Math.abs(n[0]) > Math.abs(n[1])
      ? Math.abs(n[0]) > Math.abs(n[2])
        ? 0
        : 2
      : Math.abs(n[1]) > Math.abs(n[2])
        ? 1
        : 2;
  const [i, j] = [0, 1, 2].filter((k) => k !== ax);
  const P = (v) => [v[i], v[j]];
  const ccw = (q) => {
    const a = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    return a < 0 ? [q[0], q[2], q[1]] : q;
  };
  let poly = ccw(t.v.map(P));
  const clip = ccw(u.v.map(P));
  for (let e = 0; e < 3 && poly.length; e++) {
    const a = clip[e],
      b = clip[(e + 1) % 3];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k],
        q = poly[(k + 1) % poly.length];
      const sp = side(p),
        sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) {
        const f = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      }
    }
    poly = out;
  }
  let area = 0;
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k],
      q = poly[(k + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(area) / 2 / Math.max(1e-6, Math.abs(n[ax]));
}
/** Overlaps smaller than this (m²) are edges meeting, not faces fighting. */
const MIN_OVERLAP = 0.0004;

/**
 * Lifted edges closed (owner, 2026-12-05: "check for no gaps for the new buildings, rooftops,
 * edges, corners", two screenshots of a hairline down a brick and a stone wall's corner). A face
 * lifted LIFT off its plane leaves a slit along its edges where nothing in that plane continues
 * it: at a wall's corner, a pier's or a parapet's end, the street saw between the lifted face and
 * the one round the corner, a dashed line of the room or the sky behind. Each such edge gets a
 * skirt, two triangles from the plane (or from a neighbour's lower lift) up to the lifted edge,
 * facing out of the patch, with the edge's own texture coordinates. Returns how many.
 */
function closeLiftedEdges(tris, lifts) {
  const q = (x) => Math.round(x * 1e4);
  const plane = (t, c) =>
    [q(t.n[0] / 10), q(t.n[1] / 10), q(t.n[2] / 10), Math.round((t.d - LIFT * c) / PLANE)].join();
  const orig = (t, c) => t.v.map((v) => v.map((x, k) => x - t.n[k] * LIFT * c));
  const ekey = (a, b) => {
    const A = a.map(q).join(),
      B = b.map(q).join();
    return A < B ? A + "|" + B : B + "|" + A;
  };
  // Every triangle's edges, by plane (at its height before any lift) and end points.
  const edges = new Map();
  for (const t of tris) {
    const c = lifts.get(t) ?? 0;
    const o = orig(t, c),
      pk = plane(t, c);
    for (let k = 0; k < 3; k++) {
      const key = pk + "/" + ekey(o[k], o[(k + 1) % 3]);
      (edges.get(key) ?? edges.set(key, []).get(key)).push([t, c]);
    }
  }
  const add = new Map(); // primitive → { [attribute]: number[] }
  let count = 0;
  for (const [t, c] of lifts) {
    const o = orig(t, c),
      pk = plane(t, c);
    const pos = t.p.getAttribute("POSITION");
    const m = t.m,
      s = t.scale;
    const ln = [
      (m[0] * t.n[0] + m[1] * t.n[1] + m[2] * t.n[2]) / s,
      (m[4] * t.n[0] + m[5] * t.n[1] + m[6] * t.n[2]) / s,
      (m[8] * t.n[0] + m[9] * t.n[1] + m[10] * t.n[2]) / s,
    ];
    for (let k = 0; k < 3; k++) {
      const others = edges.get(pk + "/" + ekey(o[k], o[(k + 1) % 3])).filter(([u]) => u !== t);
      if (others.some(([, cu]) => cu >= c)) continue;
      const from = Math.max(0, ...others.map(([, cu]) => cu));
      const ia = t.i + k,
        ib = t.i + ((k + 1) % 3);
      const a = pos.getElement(ia, []),
        b = pos.getElement(ib, []);
      const top = (LIFT * c) / s,
        bottom = (LIFT * from) / s;
      const at = (v, h) => v.map((x, j) => x - ln[j] * ((LIFT * c) / s) + ln[j] * h);
      const e = b.map((x, j) => x - a[j]);
      let out = [
        e[1] * ln[2] - e[2] * ln[1],
        e[2] * ln[0] - e[0] * ln[2],
        e[0] * ln[1] - e[1] * ln[0],
      ];
      const len = Math.hypot(...out);
      if (len < 1e-9) continue;
      out = out.map((x) => x / len);
      // (a, b, b'), (a, b', a'): a and b at the bottom, primes at the lifted edge.
      const verts = [
        [ia, at(a, bottom)],
        [ib, at(b, bottom)],
        [ib, at(b, top)],
        [ia, at(a, bottom)],
        [ib, at(b, top)],
        [ia, at(a, top)],
      ];
      const bucket = add.get(t.p) ?? add.set(t.p, {}).get(t.p);
      for (const sem of t.p.listSemantics()) {
        const acc = t.p.getAttribute(sem);
        const arr = (bucket[sem] ??= []);
        for (const [src, p] of verts) {
          if (sem === "POSITION") arr.push(...p);
          else if (sem === "NORMAL") arr.push(...out);
          else arr.push(...acc.getElement(src, []));
        }
      }
      count++;
    }
  }
  for (const [p, bucket] of add) {
    if (p.getIndices()) throw new Error("offset_coplanar: an indexed primitive after unweld");
    for (const sem of p.listSemantics()) {
      const acc = p.getAttribute(sem);
      const old = acc.getArray();
      const grown = new old.constructor(old.length + bucket[sem].length);
      grown.set(old);
      grown.set(bucket[sem], old.length);
      acc.setArray(grown);
    }
  }
  return count;
}

const report = [];
for (const [id, model] of Object.entries(manifest.models)) {
  // (Models named with --only are taken whatever their class: the lot boundaries, 2026-11-29.)
  if (!ONLY && !CLASSES.has(model.class)) continue;
  if (ONLY && !ONLY.includes(id)) continue;
  for (const [level, lod] of model.lods.entries()) {
    const doc = await io.read(modelFile(lod.file));
    await doc.transform(dequantize(), unweld());
    const root = doc.getRoot();
    // Triangles of every primitive in model space (node transforms applied for the test only).
    const tris = [];
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const m = node.getWorldMatrix();
      const w = (v) => [
        m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
        m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
        m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
      ];
      // The lift in the primitive's own space: the inverse of the node's linear part applied
      // to a world-space normal is approximated by its transpose scaled (rigid + uniform scale).
      const scale = Math.hypot(m[0], m[1], m[2]) || 1;
      for (const p of mesh.listPrimitives()) {
        if (p.getMode() !== 4) continue;
        const mat = p.getMaterial();
        if (mat && mat.getAlphaMode() !== "OPAQUE") continue; // glass and decals blend anyway
        const pos = p.getAttribute("POSITION");
        for (let i = 0; i + 2 < pos.getCount(); i += 3) {
          const v = [0, 1, 2].map((k) => w(pos.getElement(i + k, [])));
          const u = v[1].map((x, k) => x - v[0][k]),
            q = v[2].map((x, k) => x - v[0][k]);
          let n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
          const len = Math.hypot(...n);
          if (len < 2e-4) continue;
          n = n.map((x) => x / len);
          tris.push({
            p,
            i,
            v,
            n,
            m,
            scale,
            d: n[0] * v[0][0] + n[1] * v[0][1] + n[2] * v[0][2],
            area: len / 2,
            c: [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3),
          });
        }
      }
    }
    // Lifted in rounds (2026-11-24): two smaller faces on one larger one (a sill and a door
    // frame on a wall, the base's plinth and the wall's lining) were both lifted the same
    // 1.5 cm and fought again one level up; each round looks again at the planes as lifted, and
    // a face lifted n times moves n * LIFT. Up to ROUNDS levels.
    const key = (t, dd = 0) =>
      [
        Math.round(t.n[0] * 20),
        Math.round(t.n[1] * 20),
        Math.round(t.n[2] * 20),
        Math.round(t.d / 0.05) + dd,
      ].join();
    const lifts = new Map();
    for (let round = 0; round < ROUNDS; round++) {
      const grid = new Map();
      for (const t of tris) {
        const k = key(t);
        (grid.get(k) ?? grid.set(k, []).get(k)).push(t);
      }
      const now = new Set();
      for (const t of tris) {
        if (now.has(t)) continue;
        for (const dd of [-1, 0, 1])
          for (const u of grid.get(key(t, dd)) ?? []) {
            if (u === t || now.has(u)) continue;
            const dot = t.n[0] * u.n[0] + t.n[1] * u.n[1] + t.n[2] * u.n[2];
            if (dot < 0.999 || Math.abs(t.d - u.d) > PLANE) continue;
            if (!(inside(t, u.c) || inside(u, t.c)) && overlapArea(t, u) < MIN_OVERLAP) continue;
            now.add(u.area <= t.area ? u : t);
          }
      }
      if (!now.size) break;
      for (const t of now) {
        lifts.set(t, (lifts.get(t) ?? 0) + 1);
        t.d += LIFT;
        t.v = t.v.map((v) => v.map((x, k) => x + t.n[k] * LIFT));
        t.c = t.c.map((x, k) => x + t.n[k] * LIFT);
      }
    }
    const lift = new Set(lifts.keys());
    if (!lift.size) continue;
    for (const t of lift) {
      const pos = t.p.getAttribute("POSITION");
      // World normal → the primitive's space (rotation part transposed, scale undone).
      const m = t.m,
        s = t.scale;
      const ln = [
        (m[0] * t.n[0] + m[1] * t.n[1] + m[2] * t.n[2]) / s,
        (m[4] * t.n[0] + m[5] * t.n[1] + m[6] * t.n[2]) / s,
        (m[8] * t.n[0] + m[9] * t.n[1] + m[10] * t.n[2]) / s,
      ];
      const off = (LIFT * lifts.get(t)) / s;
      for (let k = 0; k < 3; k++) {
        const v = pos.getElement(t.i + k, []);
        pos.setElement(t.i + k, [v[0] + ln[0] * off, v[1] + ln[1] * off, v[2] + ln[2] * off]);
      }
    }
    const skirts = closeLiftedEdges(tris, lifts);
    report.push(`${id} lod${level}: ${lift.size} faces lifted, ${skirts} edges skirted`);
    if (WHY)
      for (const t of lift)
        report.push(
          `  n ${t.n.map((x) => x.toFixed(2))} at ${t.c.map((x) => x.toFixed(2))} area ${t.area.toFixed(3)}`,
        );
    if (dry) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16 }),
    );
    const file = `/fps/br/models/${id}.${TAG}.lod${level}.glb`;
    await io.write("public" + file, doc);
    model.lods[level] = { ...lod, file, kB: Math.round(fs.statSync("public" + file).size / 1024) };
  }
}
if (!dry) fs.writeFileSync(manifestFile, JSON.stringify(manifest));
console.log(report.join("\n"));
