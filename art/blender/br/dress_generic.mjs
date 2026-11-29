/**
 * Real surfaces and framed windows for the older procedural buildings' near LOD (owner,
 * 2026-11-29: "All houses/apartments poolished cross map? … no blank grey buildings that
 * generic? all windows have frames? diffrent textures and slitage?").
 *
 * The apartment block, the townhouse, the bungalow, the police station and the strip mall
 * (build_apartment/townhouse/house/police/stripmall.mjs) and the estate's modern house (a
 * download in flat colours) drew their outsides as one material in vertex colours: each wall one
 * flat colour, the windows dark rectangles. Their part 1 paint and wear (building-weather.ts) then
 * had nothing to work on but the colour. This takes the near LOD as published and:
 *
 *  - splits that material by what each face is, read off its colour (the flat kit's palette,
 *    procedural-kit.mjs COLOURS, and the modern house's): brick, siding boards, render, cast
 *    concrete, wood, or paint (glass, rails, signs, furniture, anything dark);
 *  - gives the textured ones a grey detail texture (make_dress_textures.py: the surface only,
 *    averaging 0.86) mapped in world metres by the face's axis, as the textured kit maps its own
 *    (no stretching), and the face's colour ÷ 0.86 as its tint: the same average colour as
 *    before, so the middle and far LODs (flat, unchanged) still match it where they take over;
 *  - frames every window pane (window-panes.json: the panes' boxes) with stiles, sill and head,
 *    and a mullion in a wide one: 7 cm bars in a paint colour of the building's, standing 2.3 cm
 *    proud of the glass on both sides, 3 mm clear of the opening's jambs (no coplanar faces);
 *  - joins the primitives that share a material (the apartment's four klinker floors).
 *
 * Geometry otherwise, collision, the panes themselves and the rooms' materials are unchanged.
 * Writes <id>.<tag>.lod0.glb and points the manifest's LOD 0 at it. (Once per revision: it
 * reads LOD 0 as the manifest names it; the sources are kept in art/br/models-base.)
 *
 *   node art/blender/br/dress_generic.mjs <manifest.json> --only=apartment,townhouse [--tag=dress-v1]
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  clearNodeTransform,
  dequantize,
  join,
  meshopt,
  prune,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const MODELS = "public/fps/br/models";
const TEX = "art/br/blackwater/tex";
const args = process.argv.slice(2);
const manifestName = args.find((a) => !a.startsWith("--"));
const only =
  args
    .find((a) => a.startsWith("--only="))
    ?.slice(7)
    .split(",") ?? [];
const TAG = args.find((a) => a.startsWith("--tag="))?.slice(6) ?? "dress-v1";
if (!manifestName || !only.length) {
  console.error("usage: dress_generic.mjs <manifest.json> --only=id,id [--tag=dress-v1]");
  process.exit(1);
}

/** The detail textures' average (make_dress_textures.py). */
const MEAN = 0.86;
/** Surfaces: texture, metres per tile, roughness. */
const SURFACES = {
  brick: { tex: "dress-brick", tile: 1.8, rough: 0.9 },
  siding: { tex: "dress-siding", tile: 2.4, rough: 0.82 },
  render: { tex: "dress-render", tile: 2.4, rough: 0.9 },
  concrete: { tex: "dress-concrete", tile: 2.4, rough: 0.88 },
  wood: { tex: "dress-wood", tile: 2.0, rough: 0.8 },
  paint: { tex: null, rough: 0.85 },
  // (Its own material: window-frames.ts fades it out with distance.)
  frames: { tex: null, rough: 0.6, name: "Window frames" },
};
/**
 * Models that keep their wood in paint, to stay inside the building class's draws (6, +1 for a
 * fit-out): the apartment block's wood is its floors' undersides, out of sight.
 */
const NO_WOOD = new Set(["apartment"]);
/** Colours as the generators painted them, and what each one is. */
const PALETTE = [
  // procedural-kit.mjs COLOURS
  [[0.93, 0.92, 0.89], "render"], // plaster
  [[0.84, 0.81, 0.75], "render"], // inner (a plastered wall outside too)
  [[0.55, 0.3, 0.24], "brick"],
  [[0.66, 0.6, 0.5], "siding"],
  [[0.55, 0.55, 0.53], "concrete"], // roof slabs and parapets
  [[0.6, 0.6, 0.58], "concrete"], // stairs
  [[0.72, 0.72, 0.7], "concrete"], // counters, sills, kerbs
  [[0.5, 0.38, 0.27], "wood"], // floors, soffits
  [[0.42, 0.29, 0.18], "wood"], // doors, frames of wood
  // the apartment block's and the strip mall's renders, the police station's blue-grey trim
  [[0.95, 0.9, 0.9], "render"],
  [[0.8, 0.75, 0.65], "render"],
  [[0.7, 0.7, 0.7], "concrete"],
  [[0.55, 0.55, 0.6], "concrete"],
  // the modern house: white render, dark grey cladding, timber decks and screens
  [[0.85, 0.85, 0.8], "render"],
  [[0.95, 0.95, 0.95], "render"],
  [[0.3, 0.3, 0.3], "concrete"],
  [[0.5, 0.4, 0.35], "wood"],
  [[0.4, 0.3, 0.2], "wood"],
];
/**
 * Window frames: painted white on the houses and flats, dark aluminium on the police station and
 * the shops. A 7 cm bar is under a pixel from 50 m or so: against the glass it blinked in and out
 * as the view moved (+10–20 % flicker in the apartment and townhouse views, pale or dark alike),
 * so window-frames.ts closes each bar onto its own middle line from 25 to 45 m off (_SHRINK):
 * beyond, the window is as it was.
 */
const FRAME = {
  apartment: [0.82, 0.82, 0.8],
  townhouse: [0.8, 0.78, 0.74],
  bungalow: [0.8, 0.78, 0.74],
  "police-station": [0.12, 0.13, 0.14],
  "strip-mall": [0.14, 0.14, 0.15],
};
const BAR = 0.07,
  PROUD = 0.023,
  CLEAR = 0.003;

function surfaceOf(c) {
  let best = "paint",
    bd = 0.065;
  for (const [p, s] of PALETTE) {
    const d = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]);
    if (d < bd) [best, bd] = [s, d];
  }
  return best;
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "meshopt.encoder": MeshoptEncoder,
});
const manifestPath = path.join(MODELS, manifestName);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const panes = JSON.parse(fs.readFileSync("src/lib/fps/br/window-panes.json", "utf8")).models;

/**
 * A box's twelve triangles (outward), pushed into a group. `shrink`: its long axis (0 x, 1 y,
 * 2 z); each corner also gets the step that takes it onto the box's middle line along that axis
 * (attribute _SHRINK): window-frames.ts closes a frame bar onto that line with distance.
 */
function pushBox(g, [x0, y0, z0, x1, y1, z1], col, shrink = -1) {
  const mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const faces = [
    [
      [1, 0, 0],
      [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
    ],
    [
      [-1, 0, 0],
      [
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
        [x0, y0, z0],
      ],
    ],
    [
      [0, 1, 0],
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
    ],
    [
      [0, -1, 0],
      [
        [x0, y0, z1],
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
      ],
    ],
    [
      [0, 0, 1],
      [
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
        [x0, y0, z1],
      ],
    ],
    [
      [0, 0, -1],
      [
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y0, z0],
      ],
    ],
  ];
  for (const [n, q] of faces)
    for (const t of [
      [0, 1, 2],
      [0, 2, 3],
    ])
      for (const i of t) {
        g.pos.push(...q[i]);
        g.nrm.push(...n);
        g.col.push(...col, 1);
        g.shrink.push(
          ...[0, 1, 2].map((a) =>
            shrink < 0 || a === shrink ? 0 : +(mid[a] - q[i][a]).toFixed(4),
          ),
        );
      }
}

/** The frame bars round one pane (model space x0, x1, z0, z1, y0, y1). */
function frameBars([x0, x1, z0, z1, y0, y1]) {
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1] = alongX ? [x0, x1] : [z0, z1];
  const [t0, t1] = alongX ? [z0 - PROUD, z1 + PROUD] : [x0 - PROUD, x1 + PROUD];
  const box = (b0, b1, c0, c1) => (alongX ? [b0, c0, t0, b1, c1, t1] : [t0, c0, b0, t1, c1, b1]);
  // [box, its long axis]: the stiles and the mullion run up (y), the sill and head along.
  const across = alongX ? 0 : 2;
  const bars = [
    [box(a0 + CLEAR, a0 + BAR, y0 + CLEAR, y1 - CLEAR), 1],
    [box(a1 - BAR, a1 - CLEAR, y0 + CLEAR, y1 - CLEAR), 1],
    [box(a0 + BAR, a1 - BAR, y0 + CLEAR, y0 + BAR), across],
    [box(a0 + BAR, a1 - BAR, y1 - BAR, y1 - CLEAR), across],
  ];
  if (a1 - a0 > 1.2) {
    const m = (a0 + a1) / 2;
    bars.push([box(m - BAR / 2, m + BAR / 2, y0 + BAR, y1 - BAR), 1]);
  }
  return bars;
}

const textures = new Map();
for (const id of only) {
  const entry = manifest.models[id];
  if (!entry) throw new Error(`${id}: not in ${manifestName}`);
  const src = entry.lods[0].file;
  const doc = await io.read(modelFile(src));
  await doc.transform(dequantize());
  const root = doc.getRoot();
  for (const node of root.listNodes()) if (node.getMesh()) clearNodeTransform(node);
  const mesh = root.listMeshes()[0];
  const main = mesh
    .listPrimitives()
    .filter((p) => [id, "flat"].includes(p.getMaterial()?.getName() ?? ""));
  if (!main.length) throw new Error(`${id}: no outside material`);
  const groups = new Map();
  const group = (s) => {
    if (!groups.has(s)) groups.set(s, { pos: [], nrm: [], uv: [], col: [], shrink: [] });
    return groups.get(s);
  };
  const count = new Map();
  for (const prim of main) {
    const pos = prim.getAttribute("POSITION"),
      nrm = prim.getAttribute("NORMAL"),
      col = prim.getAttribute("COLOR_0"),
      idx = prim.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const vi = (k) => (idx ? idx.getScalar(k) : k);
    const P = [[], [], []],
      N = [[], [], []],
      C = [0, 0, 0, 1];
    for (let k = 0; k < n; k += 3) {
      for (let j = 0; j < 3; j++) {
        P[j] = pos.getElement(vi(k + j), []);
        if (nrm) N[j] = nrm.getElement(vi(k + j), []);
      }
      col.getElement(vi(k), C);
      const u = P[1].map((v, i) => v - P[0][i]),
        w = P[2].map((v, i) => v - P[0][i]);
      const fn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const fl = Math.hypot(...fn) || 1;
      const face = fn.map((v) => v / fl);
      let s = surfaceOf(C);
      if (s === "wood" && NO_WOOD.has(id)) s = "paint";
      count.set(s, (count.get(s) ?? 0) + 1);
      const g = group(s);
      const spec = SURFACES[s];
      const ax = Math.abs(face[0]),
        ay = Math.abs(face[1]),
        az = Math.abs(face[2]);
      for (let j = 0; j < 3; j++) {
        const p = P[j];
        g.pos.push(...p);
        g.nrm.push(...(nrm ? N[j] : face));
        if (spec.tex) {
          const [a, b] =
            ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]];
          g.uv.push(a / spec.tile, b / spec.tile);
          g.col.push(...[0, 1, 2].map((i) => Math.min(1, C[i] / MEAN)), 1);
        } else g.col.push(C[0], C[1], C[2], 1);
        g.shrink.push(0, 0, 0);
      }
    }
    prim.dispose();
  }
  let frames = 0;
  for (const pane of process.env.NOFRAMES ? [] : (panes[id] ?? []))
    for (const [bar, axis] of frameBars(pane)) {
      pushBox(group("frames"), bar, FRAME[id] ?? [0.8, 0.8, 0.78], axis);
      frames++;
    }
  for (const [s, g] of groups) {
    const spec = SURFACES[s];
    const mat = doc
      .createMaterial(spec.name ?? `${id}-${s}`)
      .setBaseColorFactor([1, 1, 1, 1])
      .setRoughnessFactor(spec.rough)
      .setMetallicFactor(0);
    // (The modern house's download is open-backed in places: it drew double-sided.)
    if (id === "modern-house") mat.setDoubleSided(true);
    if (spec.tex) {
      if (!textures.has(`${id}:${spec.tex}`)) {
        const t = doc
          .createTexture(spec.tex)
          .setImage(fs.readFileSync(`${TEX}/${spec.tex}.jpg`))
          .setMimeType("image/jpeg");
        textures.set(`${id}:${spec.tex}`, t);
      }
      mat.setBaseColorTexture(textures.get(`${id}:${spec.tex}`));
    }
    const buf = root.listBuffers()[0] ?? doc.createBuffer();
    const prim = doc
      .createPrimitive()
      .setAttribute(
        "POSITION",
        doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.pos)).setBuffer(buf),
      )
      .setAttribute(
        "NORMAL",
        doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.nrm)).setBuffer(buf),
      )
      .setAttribute(
        "COLOR_0",
        doc.createAccessor().setType("VEC4").setArray(new Float32Array(g.col)).setBuffer(buf),
      )
      .setMaterial(mat);
    if (g.shrink.some((v) => v !== 0))
      prim.setAttribute(
        "_SHRINK",
        doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.shrink)).setBuffer(buf),
      );
    if (spec.tex)
      prim.setAttribute(
        "TEXCOORD_0",
        doc.createAccessor().setType("VEC2").setArray(new Float32Array(g.uv)).setBuffer(buf),
      );
    mesh.addPrimitive(prim);
  }
  // Primitives without normals (the modern house's others: none) would not join the rest.
  await doc.transform(
    join({ keepNamed: false }),
    weld(),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${id}.${TAG}.lod0.glb`;
  await io.write(`public${file}`, doc);
  textures.clear();
  const prims = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives());
  let tris = 0;
  for (const p of prims)
    tris += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  const texPx = doc
    .getRoot()
    .listTextures()
    .map(() => 512);
  entry.lods[0] = {
    ...entry.lods[0],
    file,
    tris,
    draws: prims.length,
    kB: Math.round(fs.statSync(`public${file}`).size / 1024),
    textureMB: +(entry.lods[0].textureMB + texPx.reduce((s, px) => s + (px / 512) ** 2, 0)).toFixed(
      2,
    ),
  };
  console.log(
    `${id.padEnd(16)} ${src.split("/").pop()} → ${file.split("/").pop()}: ${[...count].map(([s, n]) => `${s} ${n}`).join(", ")} tris; ${frames} frame bars; ${prims.length} draws, ${tris} tris`,
  );
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
