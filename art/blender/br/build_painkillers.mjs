/**
 * The battle royale's Painkillers (owner, 2026-11-29: "a nice looking painkiller … our own label,
 * no real branding"), from "Pill Bottle_Morphine medicine bottle_3_MB" by Mehdi Shahsavan (CC BY
 * 4.0, https://sketchfab.com/3d-models/pill-bottle-morphine-medicine-bottle-3-mb-78cd0ddf66654467b4aef48e0634f1b5).
 *
 *   node br/build_painkillers.mjs <extracted scene.gltf> <out.glb>   (from art/blender)
 *
 * The download's label (a real drug's, with its maker's name and numbers) and the "Morphine"
 * print on its capsules are painted over: an original label drawn here (PAINKILLERS, field
 * medical, a green first-aid cross, an invented code), the capsules plain. Two top nodes, in
 * metres:
 *   "Painkillers"     the bottle upright, its base centred on the origin, 9.2 cm tall with the
 *                     lid: "Bottle", a "Collar" with the hinge, the "Mouth", and "Lid" (the
 *                     hinge's node: the download's cap, a thumb tab, its underside);
 *   "Painkiller Pill" one capsule, centred, along X.
 * Used for the floor pickup (build_ground_loot.mjs), the inventory icon and the hands that take
 * them (painkiller-view.ts; the anchors in the node's extras).
 * The 6.2k-triangle bottle is simplified to about 1.5k, the 2K texture goes to 512 px WebP.
 */
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  meshopt,
  prune,
  simplify,
  textureCompress,
  transformMesh,
  unpartition,
  weld,
} from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const [src, out] = process.argv.slice(2);
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();

// The label: drawn upright (1416 × 912 px, as it reads round the bottle), then mirrored and
// turned a quarter to where the download keeps its label in the texture (u 52–964, v 592–2008
// of 2048).
const W = 1416,
  H = 912;
let bars = "";
// An invented barcode (no real number system): bars from a fixed sequence.
let x = 1130,
  seed = 7;
for (let i = 0; i < 38; i++) {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  const w = 3 + (seed % 4) * 3;
  if (i % 2 === 0) bars += `<rect x="${x}" y="560" width="${w}" height="190" fill="#15171a"/>`;
  x += w + 2;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#1d1d1d"/>
  <rect x="26" y="26" width="${W - 52}" height="${H - 52}" rx="38" fill="#f1efe8"/>
  <rect x="26" y="26" width="${W - 52}" height="232" rx="38" fill="#2f4a3a"/>
  <rect x="26" y="200" width="${W - 52}" height="58" fill="#2f4a3a"/>
  <rect x="26" y="258" width="${W - 52}" height="14" fill="#c9a227"/>
  <g transform="translate(86 62)">
    <rect width="150" height="150" rx="20" fill="#f1efe8"/>
    <rect x="55" y="22" width="40" height="106" rx="6" fill="#3f8f4f"/>
    <rect x="22" y="55" width="106" height="40" rx="6" fill="#3f8f4f"/>
  </g>
  <text x="270" y="160" font-family="Poppins" font-weight="700" font-size="112" fill="#f1efe8" letter-spacing="6">PAINKILLERS</text>
  <text x="274" y="222" font-family="Poppins" font-weight="500" font-size="40" fill="#c9d8c9" letter-spacing="10">FIELD ANALGESIC · 30 TABLETS</text>
  <text x="90" y="372" font-family="Poppins" font-weight="700" font-size="54" fill="#2f4a3a">PVPSTRIKE FIELD MEDICAL</text>
  <text x="90" y="440" font-family="Poppins" font-weight="400" font-size="36" fill="#33373b">Swallow 2 tablets with water.</text>
  <text x="90" y="490" font-family="Poppins" font-weight="400" font-size="36" fill="#33373b">Restores health slowly over 30 seconds.</text>
  <text x="90" y="540" font-family="Poppins" font-weight="400" font-size="36" fill="#33373b">One dose at a time. Keep away from the zone.</text>
  <rect x="90" y="598" width="560" height="150" rx="18" fill="none" stroke="#c0392b" stroke-width="6"/>
  <text x="120" y="660" font-family="Poppins" font-weight="700" font-size="40" fill="#c0392b">ISSUE ONLY IN THE FIELD</text>
  <text x="120" y="714" font-family="Poppins" font-weight="400" font-size="32" fill="#33373b">Not for use in the lobby.</text>
  <text x="700" y="640" font-family="Poppins" font-weight="700" font-size="84" fill="#2f4a3a">2 HP/s</text>
  <text x="702" y="696" font-family="Poppins" font-weight="500" font-size="30" fill="#33373b">for 30 s · up to 60 HP</text>
  ${bars}
  <text x="1110" y="800" font-family="DejaVu Sans Mono" font-size="30" fill="#15171a">PK-30 · LOT 29</text>
  <text x="90" y="830" font-family="Poppins" font-weight="500" font-size="30" fill="#6b6f72" letter-spacing="4">ISLAND SUPPLY · BATTLE ROYALE ISSUE</text>
</svg>`;
// (Mirrored as well: the download's UVs run round the bottle the other way.)
const labelPng = await sharp(await sharp(Buffer.from(svg)).flop().png().toBuffer())
  .rotate(270)
  .png()
  .toBuffer();
// The capsules' print: their white halves blank and their red halves plain where "Morphine"
// and "200 mg" were (positions in the 2048 px texture).
const blank = (x, y, w, h, fill) => ({
  input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`,
  ),
  left: x,
  top: y,
});
const texture = root.listTextures().find((t) => /baseColor/i.test(t.getURI() ?? t.getName()));
const base = sharp(Buffer.from(texture.getImage()));
const meta = await base.metadata();
const k = meta.width / 2048;
const painted = await base
  .composite([
    {
      input: await sharp(labelPng)
        .resize(Math.round(912 * k), Math.round(1416 * k))
        .toBuffer(),
      left: Math.round(52 * k),
      top: Math.round(592 * k),
    },
    blank(
      Math.round(1490 * k),
      Math.round(110 * k),
      Math.round(240 * k),
      Math.round(80 * k),
      "#ffffff",
    ),
    blank(
      Math.round(1490 * k),
      Math.round(370 * k),
      Math.round(240 * k),
      Math.round(80 * k),
      "#ffffff",
    ),
    blank(
      Math.round(1270 * k),
      Math.round(60 * k),
      Math.round(150 * k),
      Math.round(90 * k),
      "#eb2e2e",
    ),
    blank(
      Math.round(1270 * k),
      Math.round(340 * k),
      Math.round(150 * k),
      Math.round(90 * k),
      "#eb2e2e",
    ),
  ])
  .png()
  .toBuffer();
texture.setImage(new Uint8Array(painted)).setMimeType("image/png");

// Parts in metres, upright; the bottle's base on the origin.
const SCALE = 0.095 / 1.043;
const parts = {};
for (const n of root.listNodes()) {
  const mesh = n.getMesh();
  if (!mesh) continue;
  const copy = mesh.clone();
  const m = n.getWorldMatrix().slice();
  transformMesh(copy, m);
  transformMesh(copy, [SCALE, 0, 0, 0, 0, SCALE, 0, 0, 0, 0, SCALE, 0, 0, 0, 0, 1]);
  const name = /Cylinder/.test(n.getName())
    ? "Cap"
    : /Capsule/.test(n.getName())
      ? "Pill"
      : "Bottle";
  parts[name] = copy;
}
const sceneNode = root.listScenes()[0];
for (const c of sceneNode.listChildren()) sceneNode.removeChild(c);
for (const n of root.listNodes()) n.dispose();
const bounds = (mesh) => getBounds(doc.createNode().setMesh(mesh));
const b = bounds(parts.Bottle);
const shift = (mesh, x, y, z) =>
  transformMesh(mesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const cx = (b.min[0] + b.max[0]) / 2,
  cz = (b.min[2] + b.max[2]) / 2,
  floor = b.min[1];
shift(parts.Bottle, -cx, -floor, -cz);
shift(parts.Cap, -cx, -floor, -cz);
// The cap's own origin at its base centre (it sits there on the neck).
const cb = bounds(parts.Cap);
const capAt = [(cb.min[0] + cb.max[0]) / 2, cb.min[1], (cb.min[2] + cb.max[2]) / 2];
shift(parts.Cap, -capAt[0], -capAt[1], -capAt[2]);
const pb = bounds(parts.Pill);
shift(
  parts.Pill,
  -(pb.min[0] + pb.max[0]) / 2,
  -(pb.min[1] + pb.max[1]) / 2,
  -(pb.min[2] + pb.max[2]) / 2,
);
// A flip lid (owner, 2026-11-29: the cap must never float): the download's screw cap on a hinge
// at the back of the neck (−Z, away from the label), with a collar round the neck that carries
// the hinge, a thumb tab at the front and the bottle's open mouth under it. The hands pinch the
// tab and swing the lid about the hinge; it is on the bottle from the first frame to the last.
const plastic = (name, rgb, rough = 0.5) =>
  doc
    .createMaterial(name)
    .setBaseColorFactor([...rgb, 1])
    .setRoughnessFactor(rough)
    .setMetallicFactor(0);
const RED = plastic("PainkillerPlastic", [0.58, 0.035, 0.03]),
  DARK = plastic("PainkillerMouth", [0.012, 0.012, 0.012], 0.8);
const buffer = root.listBuffers()[0];
/** A surface of revolution about +Y from [radius, y] pairs (hard edge between segments). */
function lathe(profile, material, segments = 28) {
  const P = [],
    N = [],
    I = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, y0] = profile[k],
      [r1, y1] = profile[k + 1];
    const len = Math.hypot(r1 - r0, y1 - y0) || 1;
    // Outward for a profile drawn bottom to top on the outside, top to bottom on the inside.
    const nr = (y1 - y0) / len,
      ny = -(r1 - r0) / len;
    const base = P.length / 3;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2,
        c = Math.cos(a),
        s = Math.sin(a);
      P.push(r0 * c, y0, r0 * s, r1 * c, y1, r1 * s);
      N.push(nr * c, ny, nr * s, nr * c, ny, nr * s);
    }
    for (let i = 0; i < segments; i++) {
      const q = base + i * 2;
      I.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
    }
  }
  return prim(P, N, I, material);
}
function box(w, h, d, material) {
  const P = [],
    N = [],
    I = [];
  const faces = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
  const half = [w / 2, h / 2, d / 2];
  for (const [n, u, v] of faces) {
    const base = P.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      P.push(...[0, 1, 2].map((i) => (n[i] + u[i] * a + v[i] * b) * half[i]));
      N.push(...n);
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return prim(P, N, I, material);
}
function prim(P, N, I, material) {
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  return doc.createMesh().addPrimitive(
    doc
      .createPrimitive()
      .setAttribute("POSITION", acc("VEC3", new Float32Array(P)))
      .setAttribute("NORMAL", acc("VEC3", new Float32Array(N)))
      .setIndices(acc("SCALAR", new Uint16Array(I)))
      .setMaterial(material),
  );
}
const capR = (cb.max[0] - cb.min[0]) / 2,
  capH = cb.max[1] - cb.min[1],
  neckTop = bounds(parts.Bottle).max[1];
// The hinge: along X, just outside the cap's rim at the back, at the cap's lower edge.
const PIVOT = [capAt[0], capAt[1] + 0.0006, capAt[2] - capR - 0.0016];
const TAB = { width: 0.013, thick: 0.0022, out: 0.0062 };
const bottle = doc.createNode("Painkillers");
bottle.addChild(doc.createNode("Bottle").setMesh(parts.Bottle));
// Collar (a band under the cap) and the hinge's barrel on it.
const collar = doc.createNode("Collar").setTranslation([capAt[0], 0, capAt[2]]);
collar.setMesh(
  lathe(
    [
      [capR - 0.002, capAt[1] - 0.0026],
      [capR + 0.0007, capAt[1] - 0.0026],
      [capR + 0.0007, capAt[1] + 0.0002],
      [capR - 0.002, capAt[1] + 0.0002],
    ],
    RED,
  ),
);
const barrel = doc
  .createNode("HingeBarrel")
  .setTranslation(PIVOT)
  .setRotation([0, 0, Math.SQRT1_2, Math.SQRT1_2])
  .setMesh(
    lathe(
      [
        [0, -0.0062],
        [0.0019, -0.0062],
        [0.0019, 0.0062],
        [0, 0.0062],
      ],
      RED,
      12,
    ),
  );
bottle.addChild(collar).addChild(barrel);
// The open mouth (seen only with the lid up).
bottle.addChild(
  doc
    .createNode("Mouth")
    .setTranslation([capAt[0], neckTop + 0.0003, capAt[2]])
    .setMesh(
      lathe(
        [
          [0.0128, 0],
          [0, 0],
        ],
        DARK,
      ),
    ),
);
// The lid: its node is the hinge (closed at identity, open by turning about −X).
const lid = doc.createNode("Lid").setTranslation(PIVOT);
const rel = (p) => p.map((v, i) => v - PIVOT[i]);
lid.addChild(doc.createNode("Cap").setMesh(parts.Cap).setTranslation(rel(capAt)));
const tabAt = [capAt[0], capAt[1] + TAB.thick / 2 + 0.0004, capAt[2] + capR + TAB.out / 2 - 0.0012];
lid.addChild(
  doc
    .createNode("LidTab")
    .setTranslation(rel(tabAt))
    .setMesh(box(TAB.width, TAB.thick, TAB.out + 0.0024, RED)),
);
// The lid's underside (seen only with the lid up).
lid.addChild(
  doc
    .createNode("LidLiner")
    .setTranslation(rel([capAt[0], capAt[1] + 0.0002, capAt[2]]))
    .setMesh(
      lathe(
        [
          [0, 0],
          [capR - 0.0012, 0],
        ],
        plastic("PainkillerLiner", [0.34, 0.02, 0.018], 0.7),
      ),
    ),
);
// Two lugs from the lid's rim to the barrel.
for (const x of [-0.0044, 0.0044])
  lid.addChild(
    doc
      .createNode("HingeLug")
      .setTranslation([x, 0.0012, 0.0012])
      .setMesh(box(0.0026, 0.0036, 0.0044, RED)),
  );
bottle.addChild(lid);
const pill = doc.createNode("Painkiller Pill").setMesh(parts.Pill);
sceneNode.addChild(bottle);
sceneNode.addChild(pill);
await doc.transform(
  prune(),
  dedup(),
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.004 }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 82 }),
);
const nb = getBounds(bottle);
bottle.setExtras({
  kind: "heal",
  size: nb.max.map((v, i) => +(v - nb.min[i]).toFixed(4)),
  // Where the cap sits on the neck (metres from the base centre).
  cap: capAt.map((v) => +v.toFixed(4)),
  // The interaction anchors the hands are fitted to (painkiller lab; metres, bottle space).
  hinge: PIVOT.map((v) => +v.toFixed(4)),
  capRadius: +capR.toFixed(4),
  capHeight: +capH.toFixed(4),
  tab: { ...TAB, at: tabAt.map((v) => +v.toFixed(4)) },
  mouth: [capAt[0], neckTop, capAt[2]].map((v) => +v.toFixed(4)),
});
await doc.transform(unpartition(), prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(out, doc);
for (const n of sceneNode.listChildren()) {
  let t = 0;
  n.traverse((c) => {
    for (const p of c.getMesh()?.listPrimitives() ?? []) t += p.getIndices().getCount() / 3;
  });
  console.log(n.getName(), JSON.stringify(n.getExtras()), "triangles", t);
}
