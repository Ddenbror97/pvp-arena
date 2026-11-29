/**
 * A board fence's boards widened to meet (world polish, 2026-11-29). The plank lot boundaries
 * (lot-planks, lot-planks-broken: the owner's privacy fence download) stand their boards 3 mm
 * apart, at three depths. They collide as one solid box, so nobody sees or shoots through the
 * gaps, and a gap is under a pixel wide from two metres on: drawn, the fence's face broke into
 * bright lines that came and went as the camera turned (a Millhaven street: 1.0 → 2.8
 * flickering pixels per mille in the fence's part of the view), and the steps between the
 * boards' depths, a few millimetres of side face each, did the same. Each board is widened
 * about its middle to the pitch of the boards, so neighbours meet, and its faces are set flush
 * with the others' (the boards' front at the frontmost board's, their back at the backmost's):
 * the fence reads as boards by their texture, with nothing behind them showing through and no
 * sliver between them. A broken fence's missing boards stay missing. Render only: the
 * collision is unchanged.
 *
 *   node art/blender/br/close_boards.mjs <manifest.json> --only=<ids> [--tag=boards-v1] [--dry]
 *
 * A board is a run of faces facing ±z, at least BOARD_H tall and at most BOARD_W wide (strips
 * that meet are one board); the rails (the full width of the fence) are left as they are.
 * Writes `<id>.<tag>.lod<N>.glb` for every LOD that has boards and points the manifest's LODs
 * at them.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune, unweld, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const dir = "public/fps/br/models";
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const TAG = args.find((a) => a.startsWith("--tag="))?.slice(6) ?? "boards-v1";
const ONLY = args
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
const manifestArg = args.find((a) => !a.startsWith("--"));
if (!manifestArg || !ONLY) throw new Error("usage: close_boards.mjs <manifest.json> --only=<ids>");
const manifestFile = path.join(dir, manifestArg);
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
/** A board: faces at least this tall (m), at most this wide. */
const BOARD_H = 0.6;
const BOARD_W = 0.2;
/** A triangle on a board: within this of its x-range (m). */
const SAME = 0.001;

const report = [];
for (const id of ONLY) {
  const model = manifest.models[id];
  if (!model) throw new Error(`${id}: not in ${manifestArg}`);
  for (const [level, lod] of model.lods.entries()) {
    const doc = await io.read(modelFile(lod.file));
    await doc.transform(dequantize(), unweld());
    // Every triangle in model space (the nodes' transforms are applied to find them, and undone
    // to move them).
    const tris = [];
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const m = node.getWorldMatrix();
      for (const p of mesh.listPrimitives()) {
        const pos = p.getAttribute("POSITION");
        for (let i = 0; i + 2 < pos.getCount(); i += 3) {
          const v = [0, 1, 2].map((k) => {
            const a = pos.getElement(i + k, []);
            return [
              m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12],
              m[1] * a[0] + m[5] * a[1] + m[9] * a[2] + m[13],
              m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14],
            ];
          });
          const u = v[1].map((x, k) => x - v[0][k]),
            w = v[2].map((x, k) => x - v[0][k]);
          const n = [
            u[1] * w[2] - u[2] * w[1],
            u[2] * w[0] - u[0] * w[2],
            u[0] * w[1] - u[1] * w[0],
          ];
          const len = Math.hypot(...n);
          tris.push({
            p,
            m,
            i,
            v,
            nx: len > 1e-12 ? n[0] / len : 0,
            nz: len > 1e-12 ? n[2] / len : 0,
          });
        }
      }
    }
    // The boards: x-ranges of tall, narrow faces facing ±z.
    const boards = [];
    const tall = (t) => {
      const ys = t.v.map((p) => p[1]);
      return Math.max(...ys) - Math.min(...ys) >= BOARD_H;
    };
    for (const t of tris) {
      if (Math.abs(t.nz) < 0.9 || !tall(t)) continue;
      const xs = t.v.map((p) => p[0]);
      const x0 = Math.min(...xs),
        x1 = Math.max(...xs);
      if (x1 - x0 > BOARD_W) continue;
      boards.push({ x0, x1 });
    }
    // A board's face may be split in strips (its texture's seams): ranges that overlap or meet
    // are one board.
    boards.sort((a, b) => a.x0 - b.x0);
    for (let k = boards.length - 1; k > 0; k--)
      if (boards[k].x0 <= boards[k - 1].x1 + 0.001) {
        boards[k - 1].x1 = Math.max(boards[k - 1].x1, boards[k].x1);
        boards.splice(k, 1);
      }
    if (boards.length < 2) continue;
    const mids = boards.map((b) => (b.x0 + b.x1) / 2);
    const steps = mids
      .slice(1)
      .map((c, k) => c - mids[k])
      .sort((a, b) => a - b);
    // The pitch: the commonest step (a broken fence's missing boards leave longer ones).
    const pitch = steps[Math.floor(steps.length / 4)];
    // The boards' depths: the planes their tall faces lie in. A triangle is a board's when it is
    // within a board's x-range and the boards' depth, and, facing ±z, in one of those planes
    // (a rail's face crossing a board is not).
    const planes = [];
    for (const t of tris) {
      if (Math.abs(t.nz) < 0.9 || !tall(t)) continue;
      const z = t.v[0][2];
      if (!planes.some((q) => Math.abs(q - z) < 0.0005)) planes.push(z);
    }
    const zFront = Math.min(...planes),
      zBack = Math.max(...planes),
      zMid = (zFront + zBack) / 2;
    const onBoard = (t) => {
      const xs = t.v.map((p) => p[0]),
        zs = t.v.map((p) => p[2]);
      if (Math.min(...zs) < zFront - 0.0005 || Math.max(...zs) > zBack + 0.0005) return null;
      if (Math.abs(t.nz) >= 0.9 && !planes.some((q) => Math.abs(q - zs[0]) < 0.0005)) return null;
      return boards.find((q) => Math.min(...xs) >= q.x0 - SAME && Math.max(...xs) <= q.x1 + SAME);
    };
    const xMin = Math.min(...tris.flatMap((t) => t.v.map((p) => p[0]))),
      xMax = Math.max(...tris.flatMap((t) => t.v.map((p) => p[0])));
    // Each board's new edges: halfway to its neighbour, the same number for both (so the two
    // meet exactly), or half a pitch out where the neighbour is missing (a broken fence), not past
    // the fence's ends.
    for (const [k, b] of boards.entries()) {
      const c = (b.x0 + b.x1) / 2;
      const prev = boards[k - 1],
        next = boards[k + 1];
      const mid = (q) => (q.x0 + q.x1) / 2;
      b.L =
        prev && c - mid(prev) < pitch * 1.5
          ? (mid(prev) + c) / 2
          : Math.max(xMin, Math.min(b.x0, c - pitch / 2));
      b.R =
        next && mid(next) - c < pitch * 1.5
          ? (c + mid(next)) / 2
          : Math.min(xMax, Math.max(b.x1, c + pitch / 2));
      b.L = Math.min(b.L, b.x0);
      b.R = Math.max(b.R, b.x1);
      b.shareL = !!prev && c - mid(prev) < pitch * 1.5;
      b.shareR = !!next && mid(next) - c < pitch * 1.5;
    }
    for (let k = 1; k < boards.length; k++)
      if (boards[k].L < boards[k - 1].R) boards[k].L = boards[k - 1].R;
    // Each board's mapped x values snapped together where they fall within 1.5 mm (a bevel's
    // strip and the board's face overlapped by a millimetre at their depths; set flush, that
    // millimetre would be two faces in one plane), its meeting edges exact.
    const mapX = (b, x) =>
      x <= b.x0 + 1e-5
        ? b.L
        : x >= b.x1 - 1e-5
          ? b.R
          : b.L + ((x - b.x0) / (b.x1 - b.x0)) * (b.R - b.L);
    for (const b of boards) {
      const xs = [
        ...new Set(
          tris.filter((t) => onBoard(t) === b).flatMap((t) => t.v.map((p) => mapX(b, p[0]))),
        ),
      ].sort((p, q) => p - q);
      const snap = new Map();
      let run = [];
      const close = () => {
        const v = run.includes(b.L)
          ? b.L
          : run.includes(b.R)
            ? b.R
            : run.reduce((a, c) => a + c, 0) / run.length;
        for (const x of run) snap.set(x, v);
        run = [];
      };
      for (const x of xs) {
        if (run.length && x - run[run.length - 1] > 0.0015) close();
        run.push(x);
      }
      if (run.length) close();
      b.snap = snap;
    }
    let moved = 0;
    const counts = new Map();
    for (const t of tris) {
      const b = onBoard(t);
      if (!b) continue;
      counts.set(t.p, (counts.get(t.p) ?? 0) + 1);
      const pos = t.p.getAttribute("POSITION");
      const inv = invert(t.m);
      // A side where the board meets its neighbour is inside the fence now: gone (a hair's
      // crack there would show it, lit from the side, a bright line).
      const side = Math.abs(t.nx) > 0.9;
      const xs = t.v.map((p) => p[0]);
      const inner =
        side &&
        ((b.shareL && Math.max(...xs) <= b.x0 + 1e-5) ||
          (b.shareR && Math.min(...xs) >= b.x1 - 1e-5));
      for (let j = 0; j < 3; j++) {
        const p = (inner ? t.v[0] : t.v[j]).slice();
        p[0] = b.snap.get(mapX(b, p[0]));
        // (A face toward −z or +z to its side's plane; a side or a top by which half it is in.)
        p[2] = Math.abs(t.nz) >= 0.9 ? (t.nz < 0 ? zFront : zBack) : p[2] < zMid ? zFront : zBack;
        const a = [
          inv[0] * p[0] + inv[4] * p[1] + inv[8] * p[2] + inv[12],
          inv[1] * p[0] + inv[5] * p[1] + inv[9] * p[2] + inv[13],
          inv[2] * p[0] + inv[6] * p[1] + inv[10] * p[2] + inv[14],
        ];
        pos.setElement(t.i + j, a);
      }
      moved++;
    }
    // Set flush, a face laid on another (a batten on its board) is in its plane: drawn twice
    // there, the two would fight for the pixel. The smaller of two such faces goes, or the later
    // of two the same.
    const flat = tris.filter((t) => Math.abs(t.nz) >= 0.9 && onBoard(t));
    const now = (t) => {
      const pos = t.p.getAttribute("POSITION");
      const m = t.m;
      return [0, 1, 2].map((j) => {
        const a = pos.getElement(t.i + j, []);
        return [
          m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12],
          m[1] * a[0] + m[5] * a[1] + m[9] * a[2] + m[13],
          m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14],
        ];
      });
    };
    const at = new Map(flat.map((t) => [t, now(t)]));
    const area2 = (v) =>
      Math.abs(
        (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[2][0] - v[0][0]) * (v[1][1] - v[0][1]),
      );
    const inTri = (v, p) => {
      const s = (a, b) => (a[0] - p[0]) * (b[1] - p[1]) - (b[0] - p[0]) * (a[1] - p[1]);
      const d = [s(v[0], v[1]), s(v[1], v[2]), s(v[2], v[0])];
      return d.every((x) => x > 1e-9) || d.every((x) => x < -1e-9);
    };
    // Lies on `b`: its centre and three points between its centre and its corners inside b.
    const onTop = (a, b) => {
      const v = at.get(a),
        c = [0, 1].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3);
      const pts = [c, ...v.map((p) => [0, 1].map((k) => c[k] + (p[k] - c[k]) * 0.8))];
      return pts.filter((p) => inTri(at.get(b), p)).length >= 3;
    };
    const order = new Map(flat.map((t, k) => [t, k]));
    let dropped = 0;
    for (const a of flat) {
      const A = at.get(a);
      const under = flat.some((b) => {
        if (b === a || Math.sign(b.nz) !== Math.sign(a.nz)) return false;
        const B = at.get(b);
        if (Math.abs(A[0][2] - B[0][2]) > 0.0005 || !onTop(a, b)) return false;
        // (The smaller goes; of two the same, the later.)
        const sa = area2(A),
          sb = area2(B);
        return sa < sb * 0.98 || (sa <= sb * 1.02 && order.get(a) > order.get(b));
      });
      if (!under) continue;
      const pos = a.p.getAttribute("POSITION");
      const p0 = pos.getElement(a.i, []);
      pos.setElement(a.i + 1, p0);
      pos.setElement(a.i + 2, p0);
      dropped++;
    }
    // Behind the boards, inside them, a panel the colour of the boards' darkest wood: where two
    // boards' edges meet a hair apart once quantized, a pixel shows that, not the grass behind.
    // One a board, so a broken fence's holes stay open.
    // (Not on the far LOD: past 140 m a crack is under a tenth of a pixel, and the panel's
    // triangles would be a third more for the fence's thousand placements in a town.)
    const far = level === model.lods.length - 1 && level > 0;
    const host = far ? undefined : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    let panels = 0;
    if (host) {
      const ht = tris.find((t) => t.p === host);
      const dark = await darkest(
        host,
        tris.filter((t) => t.p === host && onBoard(t)),
      );
      for (const b of boards) {
        const bt = tris.filter((t) => onBoard(t) === b).flatMap((t) => t.v.map((p) => p[1]));
        const y0 = Math.min(...bt) + 0.01,
          y1 = Math.max(...bt) - 0.03;
        if (y1 - y0 < 0.2) continue;
        // (6 and 8 mm behind the boards' front: clear of the rails' faces, which run through
        // the boards, by more than a plane's 4 mm in offset_coplanar.mjs.)
        for (const [z, nz] of [
          [zFront + 0.006, -1],
          [zFront + 0.008, 1],
        ]) {
          const q = [
            [b.L + 0.002, y0, z],
            [b.R - 0.002, y0, z],
            [b.R - 0.002, y1, z],
            [b.L + 0.002, y1, z],
          ];
          const quad =
            nz < 0 ? [q[0], q[2], q[1], q[0], q[3], q[2]] : [q[0], q[1], q[2], q[0], q[2], q[3]];
          appendTris(host, ht.m, quad, [0, 0, nz], dark);
        }
        panels++;
      }
    }
    report.push(
      `${id} lod${level}: ${boards.length} boards, pitch ${pitch.toFixed(3)} m, flush ${zFront.toFixed(3)}..${zBack.toFixed(3)}, ${moved} triangles moved, ${dropped} under others dropped, ${panels} panels`,
    );
    if (dry) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16 }),
    );
    const file = `/fps/br/models/${id}.${TAG}.lod${level}.glb`;
    await io.write("public" + file, doc);
    // (Triangles as written: the panels added.)
    let triCount = 0;
    for (const mesh of doc.getRoot().listMeshes())
      for (const p of mesh.listPrimitives())
        triCount += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
    model.lods[level] = {
      ...lod,
      file,
      tris: triCount,
      kB: Math.round(fs.statSync("public" + file).size / 1024),
    };
  }
}
if (!dry) fs.writeFileSync(manifestFile, JSON.stringify(manifest));
console.log(report.join("\n"));

/** A 4×4 column-major matrix's inverse (an affine one: rotation, scale, translation). */
function invert(m) {
  const [a00, a01, a02, , a10, a11, a12, , a20, a21, a22, , a30, a31, a32] = m;
  const b01 = a22 * a11 - a12 * a21,
    b11 = -a22 * a10 + a12 * a20,
    b21 = a21 * a10 - a11 * a20;
  const det = a00 * b01 + a01 * b11 + a02 * b21;
  const r = [
    b01,
    -a22 * a01 + a02 * a21,
    a12 * a01 - a02 * a11,
    0,
    b11,
    a22 * a00 - a02 * a20,
    -a12 * a00 + a02 * a10,
    0,
    b21,
    -a21 * a00 + a01 * a20,
    a11 * a00 - a01 * a10,
    0,
  ].map((x) => x / det);
  const t = [a30, a31, a32];
  r.push(
    -(r[0] * t[0] + r[4] * t[1] + r[8] * t[2]),
    -(r[1] * t[0] + r[5] * t[1] + r[9] * t[2]),
    -(r[2] * t[0] + r[6] * t[1] + r[10] * t[2]),
    1,
  );
  return r;
}

/**
 * The boards' darkest wood, as a primitive draws it: the texture coordinate of the darkest
 * patch of its base colour texture (an 8 × 8 average of it), else its darkest vertex colour.
 */
async function darkest(prim, boardTris) {
  const tex = prim.getMaterial()?.getBaseColorTexture();
  if (tex) {
    const N = 32;
    const { data } = await sharp(Buffer.from(tex.getImage()))
      .resize(N, N, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Only where the boards' own texture coordinates fall.
    const uv = prim.getAttribute("TEXCOORD_0");
    const used = new Set();
    for (const t of boardTris)
      for (let j = 0; j < 3; j++) {
        const [u, v] = uv.getElement(t.i + j, []);
        const px = Math.min(N - 1, Math.max(0, Math.floor((u - Math.floor(u)) * N))),
          py = Math.min(N - 1, Math.max(0, Math.floor((v - Math.floor(v)) * N)));
        used.add(py * N + px);
      }
    let best = -1,
      bestL = Infinity;
    for (const i of used) {
      const l = data[i * 3] + data[i * 3 + 1] + data[i * 3 + 2];
      if (l < bestL) [best, bestL] = [i, l];
    }
    return { uv: [((best % N) + 0.5) / N, (Math.floor(best / N) + 0.5) / N] };
  }
  const col = prim.getAttribute("COLOR_0");
  let c = null,
    cl = Infinity;
  for (const t of boardTris)
    for (let j = 0; j < 3; j++) {
      const v = col.getElement(t.i + j, []);
      const l = v[0] + v[1] + v[2];
      if (l < cl) [c, cl] = [v, l];
    }
  return { color: c };
}

/** Triangles (model-space points) appended to a de-indexed primitive, every attribute filled. */
function appendTris(prim, m, pts, normal, dark) {
  const inv = invert(m);
  // The normal into the primitive's space (rotation part transposed, scale undone).
  const s = Math.hypot(m[0], m[1], m[2]);
  let ln = [
    (m[0] * normal[0] + m[1] * normal[1] + m[2] * normal[2]) / s,
    (m[4] * normal[0] + m[5] * normal[1] + m[6] * normal[2]) / s,
    (m[8] * normal[0] + m[9] * normal[1] + m[10] * normal[2]) / s,
  ];
  const nl = Math.hypot(...ln);
  ln = ln.map((x) => x / nl);
  for (const semantic of prim.listSemantics()) {
    const acc = prim.getAttribute(semantic);
    const size = acc.getElementSize();
    const old = acc.getArray();
    const add = new old.constructor(pts.length * size);
    for (const [k, p] of pts.entries()) {
      let v;
      if (semantic === "POSITION")
        v = [
          inv[0] * p[0] + inv[4] * p[1] + inv[8] * p[2] + inv[12],
          inv[1] * p[0] + inv[5] * p[1] + inv[9] * p[2] + inv[13],
          inv[2] * p[0] + inv[6] * p[1] + inv[10] * p[2] + inv[14],
        ];
      else if (semantic === "NORMAL") v = ln;
      else if (semantic.startsWith("TEXCOORD") && dark.uv) v = dark.uv;
      else if (semantic === "COLOR_0" && dark.color) v = dark.color;
      else v = acc.getElement(0, []);
      for (let j = 0; j < size; j++) add[k * size + j] = v[j] ?? 0;
    }
    const out = new old.constructor(old.length + add.length);
    out.set(old);
    out.set(add, old.length);
    acc.setArray(out);
  }
  if (prim.getIndices()) throw new Error("appendTris: an indexed primitive (unweld it first)");
}
