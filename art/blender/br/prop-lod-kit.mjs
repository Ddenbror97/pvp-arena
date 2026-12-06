/**
 * What the props' LOD audit and match share (audit_prop_lods.mjs, match_prop_lods.mjs): a LOD
 * read as triangles with what colours and shades them, points spread over it, the nearest point
 * of another LOD, and how far two LODs are apart in shape, place and look.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
export const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** The renderer's rings (props-renderer.ts RINGS), for where each change happens. */
export const RINGS = {
  small: [50, 180, 1000],
  marking: [40, 70, 70],
  detail: [25, 150, 150],
  clutter: [25, 400, 400],
  prop: [70, 250, 1000],
  vehicle: [35, 160, 1000],
  rock: [60, 250, 1500],
  bush: [40, 160, 600],
  undergrowth: [30, 100, 600],
  "jungle-tree": [70, 250, 1500],
  yard: [35, 140, 500],
  aircraft: [250, 900, 5000],
  structure: [140, 500, 2500],
};
/** The buildings and what is seen through their windows: matched and faded already. */
export const BUILDINGS = new Set([
  "building",
  "dwelling",
  "shop",
  "outbuilding",
  "hero",
  "furniture",
  "fitout",
]);
/** The ring a model is drawn on (props-renderer.ts createProps). */
export const ringOf = (m) => {
  const r = m.class === "tree" && m.ring === "bush" ? "jungle-tree" : (m.ring ?? m.class);
  return RINGS[r] ?? RINGS.prop;
};
export const classOf = (m) =>
  m.class === "tree" && m.ring === "bush" ? "jungle-tree" : (m.ring ?? m.class);
/** Pixels a metre is at 1 m: 1080 px high, a 75° view (the game's on foot). */
export const PX_AT_1M = 1080 / (2 * Math.tan((75 * Math.PI) / 360));

export const lin = (s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
export const srgb = (l) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const area = (t) => 0.5 * Math.hypot(...cross(sub(t.P[1], t.P[0]), sub(t.P[2], t.P[0])));

/** A texture decoded, whole or shrunk to `blur` texels across (as it is seen from afar). */
const images = new Map();
async function image(tex, blur) {
  let e = images.get(tex);
  if (!e) images.set(tex, (e = {}));
  if (!e[blur]) {
    const img = sharp(Buffer.from(tex.getImage())).ensureAlpha();
    const { data, info } = await (blur ? img.resize(blur, blur, { fit: "fill" }) : img)
      .raw()
      .toBuffer({ resolveWithObject: true });
    e[blur] = { data, w: info.width, h: info.height };
  }
  return e[blur];
}
function sample(im, u, v) {
  u -= Math.floor(u);
  v -= Math.floor(v);
  const x = Math.min(im.w - 1, Math.floor(u * im.w));
  const y = Math.min(im.h - 1, Math.floor(v * im.h));
  const i = (y * im.w + x) * 4;
  return [
    lin(im.data[i] / 255),
    lin(im.data[i + 1] / 255),
    lin(im.data[i + 2] / 255),
    im.data[i + 3] / 255,
  ];
}

/**
 * A LOD as triangles in the model's frame: corners `P`, normals `N` (null: none, three shades
 * the face flat), `colour(b0, b1, b2)` (linear), and its material's alpha mode. `atlas`: the
 * shared facade atlas a material named "facade" is lent.
 */
export async function readLod(file, { blur = 0, atlas = null, doc = null } = {}) {
  doc ??= await io.read(modelFile(file));
  const tris = [];
  let normals = true;
  let opaque = true;
  let textured = false;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const mat = p.getMaterial();
      const mode = mat?.getAlphaMode() ?? "OPAQUE";
      if (mode !== "OPAQUE") opaque = false;
      const pos = p.getAttribute("POSITION");
      const nor = p.getAttribute("NORMAL");
      const uv = p.getAttribute("TEXCOORD_0");
      const col = p.getAttribute("COLOR_0");
      if (!nor) normals = false;
      const tex = mat?.getName() === "facade" ? atlas : mat?.getBaseColorTexture();
      if (tex) textured = true;
      const im = tex ? await image(tex, blur) : null;
      // (What is cut out is the texture's own alpha, not a blurred one's.)
      const cut = tex && mode === "MASK" ? await image(tex, 0) : null;
      const f = mat ? mat.getBaseColorFactor() : [1, 1, 1, 1];
      const idx = p.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const v = [0, 0, 0];
      const at = (i) => {
        pos.getElement(i, v);
        return [
          m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
          m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
          m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
        ];
      };
      const nat = (i) => {
        nor.getElement(i, v);
        return norm([
          m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
          m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
          m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
        ]);
      };
      for (let t = 0; t + 2 < n; t += 3) {
        const ids = [0, 1, 2].map((k) => (idx ? idx.getScalar(t + k) : t + k));
        const P = ids.map(at);
        const face = norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
        const N = nor ? ids.map(nat) : null;
        const uvs = uv ? ids.map((i) => uv.getElement(i, [0, 0])) : null;
        const cs = col ? ids.map((i) => col.getElement(i, [0, 0, 0, 0])) : null;
        tris.push({
          P,
          N,
          face,
          mode,
          doubleSided: !!mat?.getDoubleSided(),
          /** Whether the point is drawn (a cut-out material's alpha against its cutoff). */
          shown(b0, b1, b2) {
            if (!cut || !uvs) return true;
            const s = sample(
              cut,
              b0 * uvs[0][0] + b1 * uvs[1][0] + b2 * uvs[2][0],
              b0 * uvs[0][1] + b1 * uvs[1][1] + b2 * uvs[2][1],
            );
            return s[3] * f[3] >= (mat.getAlphaCutoff() ?? 0.5);
          },
          normal(b0, b1, b2) {
            if (!N) return face;
            return norm([0, 1, 2].map((k) => b0 * N[0][k] + b1 * N[1][k] + b2 * N[2][k]));
          },
          colour(b0, b1, b2) {
            let c = [f[0], f[1], f[2]];
            if (im && uvs) {
              const s = sample(
                im,
                b0 * uvs[0][0] + b1 * uvs[1][0] + b2 * uvs[2][0],
                b0 * uvs[0][1] + b1 * uvs[1][1] + b2 * uvs[2][1],
              );
              c = [0, 1, 2].map((k) => c[k] * s[k]);
            }
            if (cs) c = c.map((x, k) => x * (b0 * cs[0][k] + b1 * cs[1][k] + b2 * cs[2][k]));
            return c;
          },
        });
      }
    }
  }
  return { tris, normals, opaque, textured, doc };
}

/** Points spread evenly by area over a LOD's triangles, with their colours. */
export function scatter(lod, n) {
  const areas = lod.tris.map(area);
  const total = areas.reduce((a, b) => a + b, 0);
  const out = [];
  let rnd = 12345;
  const r = () => (rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < lod.tris.length; i++) {
    const want = (areas[i] / total) * n;
    let k = Math.floor(want) + (r() < want - Math.floor(want) ? 1 : 0);
    while (k-- > 0) {
      let a = r(),
        b = r();
      if (a + b > 1) [a, b] = [1 - a, 1 - b];
      const t = lod.tris[i];
      const p = [0, 1, 2].map((j) => t.P[0][j] * (1 - a - b) + t.P[1][j] * a + t.P[2][j] * b);
      out.push({ p, c: t.colour(1 - a - b, a, b), n: t.face, shown: t.shown(1 - a - b, a, b) });
    }
  }
  return { out, total };
}

/** Closest point on a triangle (Ericson), as barycentrics. */
function closest(p, [a, b, c]) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(p, a);
  const d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return [1 - v, v, 0];
  }
  const cp = sub(p, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return [1 - w, 0, w];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const den = 1 / (va + vb + vc);
  const v = vb * den,
    w = vc * den;
  return [1 - v - w, v, w];
}

/**
 * Nearest point of a LOD's surface (a uniform grid of its triangles). With `facing`, a
 * triangle facing more than 90° away from it costs as if it were `away` metres further: what
 * the eye sees on one side of a thin part is that side's, not the other's.
 */
export function nearest(lod) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const t of lod.tris)
    for (const p of t.P)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k]);
        hi[k] = Math.max(hi[k], p[k]);
      }
  const size = Math.max(...sub(hi, lo)) / 32 || 1;
  const cells = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  lod.tris.forEach((t, i) => {
    const a = [0, 1, 2].map((k) =>
      Math.floor((Math.min(t.P[0][k], t.P[1][k], t.P[2][k]) - lo[k]) / size),
    );
    const b = [0, 1, 2].map((k) =>
      Math.floor((Math.max(t.P[0][k], t.P[1][k], t.P[2][k]) - lo[k]) / size),
    );
    for (let x = a[0]; x <= b[0]; x++)
      for (let y = a[1]; y <= b[1]; y++)
        for (let z = a[2]; z <= b[2]; z++) {
          const k = key(x, y, z);
          let l = cells.get(k);
          if (!l) cells.set(k, (l = []));
          l.push(i);
        }
  });
  return (p, facing = null, away = 0) => {
    const c = [0, 1, 2].map((k) => Math.floor((p[k] - lo[k]) / size));
    let best = null,
      bestCost = Infinity,
      bestD = Infinity;
    const test = (i) => {
      const t = lod.tris[i];
      const w = closest(p, t.P);
      const q = [0, 1, 2].map((k) => t.P[0][k] * w[0] + t.P[1][k] * w[1] + t.P[2][k] * w[2]);
      const d = Math.hypot(...sub(p, q));
      const cost = facing && !t.doubleSided && dot(facing, t.face) < 0 ? d + away : d;
      if (cost < bestCost) {
        bestCost = cost;
        bestD = d;
        best = { t, w };
      }
    };
    // Shells of cells round the point; past a few, every triangle (a point far out of a small
    // model's grid would otherwise walk thousands of empty cells, for every point).
    let r = 0;
    for (; r < 4; r++) {
      const seen = new Set();
      for (let x = c[0] - r; x <= c[0] + r; x++)
        for (let y = c[1] - r; y <= c[1] + r; y++)
          for (let z = c[2] - r; z <= c[2] + r; z++) {
            if (Math.max(Math.abs(x - c[0]), Math.abs(y - c[1]), Math.abs(z - c[2])) !== r)
              continue;
            for (const i of cells.get(key(x, y, z)) ?? []) {
              if (seen.has(i)) continue;
              seen.add(i);
              test(i);
            }
          }
      if (best && bestCost <= r * size) break;
    }
    if (r === 4) for (let i = 0; i < lod.tris.length; i++) test(i);
    return {
      d: bestD,
      tri: best?.t ?? null,
      w: best?.w ?? null,
      colour: () => (best ? best.t.colour(...best.w) : [0, 0, 0]),
      normal: () => (best ? best.t.normal(...best.w) : [0, 1, 0]),
    };
  };
}

export const boxOf = (lod) => {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const t of lod.tris)
    for (const p of t.P)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k]);
        hi[k] = Math.max(hi[k], p[k]);
      }
  return { lo, hi };
};
export const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};
const mean3 = (pts) => {
  const s = [0, 0, 0];
  for (const { c } of pts) for (let k = 0; k < 3; k++) s[k] += c[k];
  return s.map((x) => x / Math.max(1, pts.length));
};
/** The largest difference of two linear colours' channels, in 0–255 sRGB steps. */
export const step = (a, b) =>
  Math.max(...[0, 1, 2].map((k) => Math.abs(srgb(Math.min(1, a[k])) - srgb(Math.min(1, b[k]))))) *
  255;

/** How many texels across the near LOD's texture is worth seeing a model `size` m wide at `dist` m. */
export const blurAt = (size, dist) =>
  Math.max(1, Math.min(64, Math.round((Math.max(...size) * PX_AT_1M) / dist)));

/**
 * A coarser LOD against the near one as seen at `dist`: shape (m, and px there), place (box
 * centre and bottom, m), look (colour where it lies and of the whole, sRGB steps), shading.
 */
export function compare(seenNear, lod, dist, nearBox = boxOf(seenNear)) {
  const px = PX_AT_1M / dist;
  const toLod = nearest(lod),
    toNear = nearest(seenNear);
  const S = scatter(seenNear, 3000),
    L = scatter(lod, 3000);
  const fwd = S.out.map((s) => toLod(s.p, s.n, 0.05).d);
  const back = L.out.map((s) => {
    const r = toNear(s.p, s.n, 0.05);
    return { d: r.d, dc: step(s.c, r.colour()) };
  });
  const b = boxOf(lod);
  const ctr = (bx) => bx.lo.map((x, k) => (x + bx.hi[k]) / 2);
  const geo95 = Math.max(
    pct(fwd, 0.95),
    pct(
      back.map((x) => x.d),
      0.95,
    ),
  );
  return {
    at: dist,
    tris: lod.tris.length,
    geo95: +geo95.toFixed(3),
    geoMax: +Math.max(
      pct(fwd, 1),
      pct(
        back.map((x) => x.d),
        1,
      ),
    ).toFixed(3),
    px95: +(geo95 * px).toFixed(2),
    shift: +Math.hypot(...sub(ctr(b), ctr(nearBox))).toFixed(3),
    bottom: +(b.lo[1] - nearBox.lo[1]).toFixed(3),
    colLocal: +pct(
      back.map((x) => x.dc),
      0.5,
    ).toFixed(1),
    colMean: +step(mean3(S.out), mean3(L.out)).toFixed(1),
    areaRatio: +(L.total / S.total).toFixed(2),
    // Of the surface drawn (cut-out texels not), the coarser LOD's against the near one's.
    shownRatio: +(
      (L.total * L.out.filter((x) => x.shown).length) /
      Math.max(1, L.out.length) /
      Math.max(1e-9, (S.total * S.out.filter((x) => x.shown).length) / Math.max(1, S.out.length))
    ).toFixed(2),
    normals: lod.normals,
    textured: lod.textured,
  };
}

/** The facade atlas as a texture-like for readLod (manifest.facades). */
export const facadeAtlas = (manifest) =>
  manifest.facades && {
    getImage: () => fs.readFileSync(path.join(process.cwd(), "public", manifest.facades.atlas)),
  };

/** Placements per model, from `run.mjs model-counts ""`. */
export function readCounts(file) {
  const counts = new Map();
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^(\S+)\s+(\d+)\s/);
    if (m) counts.set(m[1], +m[2]);
  }
  return counts;
}
