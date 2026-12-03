/**
 * Levels of detail for a skin's outfit (Mad Joker first; any skin without a vest can use it),
 * added to its GLB in place:
 *
 *   node art/blender/skins/skin_lods.mjs <skin.glb> [--out <lods.glb>] [--levels tris:error,...]
 *
 * For each rig ("<rig>-outfit"), level N is the outfit's own triangles reduced by edge collapse
 * (meshoptimizer, the game's copy) to `tris`, never past `error` metres of surface error
 * (default 12000:0.006, 5200:0.015, 2600:0.025). A collapse only ever keeps vertices the full
 * mesh already has, so every level is a new index list over the full mesh's own vertex buffers
 * (positions, normals, UVs, joints, weights): the file grows by the index lists alone, and the
 * game's loader shares the vertex buffers between the levels (one upload per rig). The full
 * mesh's normals stay on the kept vertices, so the shading holds as the shape gets coarser.
 *
 * Rules:
 *  - Small parts leave by name, not by guess: the build gives every vertex a "_lod" attribute,
 *    the last level its part is drawn at (mad_joker.py LOD_LAST: the teeth, the earrings, the
 *    spikes and the chain's links after level 1, the grenades and the shells after level 2).
 *    A part that covers cut skin (the mask, the cuffs, the boots, the clothes) stays at every
 *    level. The attribute is removed from the file here. Without it nothing is left out.
 *  - Open borders are locked (LockBorder): the skin is cut away under the clothes and its cut
 *    edges are tucked under them (mad_joker.py cut_skin), so a border that moved could open a
 *    gap. The clothes and the gear are closed solids: they have no borders.
 *  - UV seams are kept (no Permissive) and the UVs weigh in, so the texture does not smear.
 *  - The error caps keep the limbs round. meshoptimizer's Prune is not used: at a 6 cm error it
 *    took the hands, and the arms collapsed into flat blades whose far side opened up in a
 *    raised pose (hole_check.py --lod 3, 2026-12-03).
 *
 * Each level is a node "<rig>-lod<N>-outfit" beside the outfit, on the same skin (joints), with
 * extras { lodDistance, lodError, triangles }. lodDistance is where the game switches to it
 * (character-skin-mesh.ts): the distance at which the level's error is half a pixel on a 1080 p
 * screen at a 70° vertical field of view (2·d·tan 35° / 1080 m per pixel), but never nearer than
 * MIN_DISTANCE (the locker and store previews stand closer than that). Check every level with
 * hole_check.py / gap_check.py / check_skin.py --lod N.
 *
 * The outfit nodes' build-only extras (source file paths: "part", "image", "normal_image") are
 * dropped on the way.
 */
import fs from "node:fs";
import path from "node:path";

const { MeshoptSimplifier } = await import(
  path.join(process.cwd(), "node_modules/meshoptimizer/index.js")
);
await MeshoptSimplifier.ready;

const args = process.argv.slice(2);
const file = args[0];
if (!file || !fs.existsSync(file)) {
  console.error("usage: node art/blender/skins/skin_lods.mjs <skin.glb> [--levels tris:error,...]");
  process.exit(2);
}
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const LEVELS = opt("--levels", "12000:0.006,5200:0.015,2600:0.025")
  .split(",")
  .map((s) => {
    const [tris, error] = s.split(":").map(Number);
    return { tris, error };
  });
/** Metres per pixel per metre of distance: 1080 p, 70° vertical field of view. */
const PIXEL = (2 * Math.tan((35 * Math.PI) / 180)) / 1080;
/** Nearest switch per level (m), whatever its error. */
const MIN_DISTANCE = [8, 18, 40, 80];
const BUILD_ONLY = ["part", "image", "normal_image"];

// ------------------------------------------------------------------ GLB in and out
const glb = fs.readFileSync(file);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
const binStart = 20 + jsonLength;
const binLength = glb.readUInt32LE(binStart);
let bin = Buffer.from(glb.subarray(binStart + 8, binStart + 8 + binLength));

const COMPONENT = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function read(index) {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const Type = COMPONENT[a.componentType];
  const n = WIDTH[a.type];
  if (view.byteStride && view.byteStride !== n * Type.BYTES_PER_ELEMENT)
    throw new Error(`accessor ${index}: interleaved views are not handled`);
  const offset = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const copy = Buffer.from(bin.subarray(offset, offset + a.count * n * Type.BYTES_PER_ELEMENT));
  return new Type(copy.buffer, copy.byteOffset, a.count * n);
}
function appendIndices(indices, vertexCount) {
  const data = vertexCount < 65536 ? Uint16Array.from(indices) : Uint32Array.from(indices);
  const pad = (4 - (bin.length % 4)) % 4;
  const offset = bin.length + pad;
  bin = Buffer.concat([bin, Buffer.alloc(pad), Buffer.from(data.buffer, 0, data.byteLength)]);
  gltf.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength, target: 34963 });
  gltf.accessors.push({
    bufferView: gltf.bufferViews.length - 1,
    componentType: data instanceof Uint16Array ? 5123 : 5125,
    count: data.length,
    type: "SCALAR",
  });
  return gltf.accessors.length - 1;
}
/** Drop the accessors in `gone`, then every buffer view nothing uses, and pack the buffer. */
function removeAccessors(gone) {
  const accessorAt = new Map();
  gltf.accessors = gltf.accessors.filter((_, i) => {
    if (gone.has(i)) return false;
    accessorAt.set(i, accessorAt.size);
    return true;
  });
  const to = (i) => {
    if (!accessorAt.has(i)) throw new Error(`accessor ${i} is still in use`);
    return accessorAt.get(i);
  };
  for (const mesh of gltf.meshes)
    for (const p of mesh.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = to(p.attributes[k]);
      if (p.indices !== undefined) p.indices = to(p.indices);
      for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = to(t[k]);
    }
  for (const s of gltf.skins ?? [])
    if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = to(s.inverseBindMatrices);
  for (const an of gltf.animations ?? [])
    for (const s of an.samplers) {
      s.input = to(s.input);
      s.output = to(s.output);
    }
  const users = [...gltf.accessors, ...(gltf.images ?? [])].filter((u) => u.bufferView !== undefined);
  const used = new Set(users.map((u) => u.bufferView));
  const viewAt = new Map();
  const parts = [];
  let length = 0;
  gltf.bufferViews = gltf.bufferViews.filter((v, i) => {
    if (!used.has(i)) return false;
    viewAt.set(i, viewAt.size);
    const pad = (4 - (length % 4)) % 4;
    const start = v.byteOffset ?? 0;
    parts.push(Buffer.alloc(pad), bin.subarray(start, start + v.byteLength));
    v.byteOffset = length + pad;
    length += pad + v.byteLength;
    return true;
  });
  bin = Buffer.concat(parts);
  for (const u of users) u.bufferView = viewAt.get(u.bufferView);
}
function write() {
  const binPad = Buffer.alloc((4 - (bin.length % 4)) % 4, 0);
  gltf.buffers[0].byteLength = bin.length + binPad.length;
  const json = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPad = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); // "glTF"
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + jsonPad.length + 8 + bin.length + binPad.length, 8);
  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(json.length + jsonPad.length, 0);
  jsonHead.writeUInt32LE(0x4e4f534a, 4); // "JSON"
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length + binPad.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4); // "BIN\0"
  fs.writeFileSync(
    opt("--out", file),
    Buffer.concat([head, jsonHead, json, jsonPad, binHead, bin, binPad]),
  );
}

// ------------------------------------------------------------------ the levels
const report = {};
const tiers = new Set();
for (const rig of ["police", "terrorist"]) {
  const at = gltf.nodes.findIndex((n) => n.name === `${rig}-outfit`);
  if (at < 0) throw new Error(`${file}: no ${rig}-outfit`);
  const node = gltf.nodes[at];
  if (gltf.nodes.some((n) => n.name?.startsWith(`${rig}-lod`)))
    throw new Error(`${file}: ${rig} already has levels of detail (run on a fresh export)`);
  const extras = node.extras ?? {};
  if (extras.vestStart !== undefined)
    throw new Error(`${rig}-outfit has a vest range: its levels would need it kept apart`);
  for (const k of BUILD_ONLY) delete extras[k];
  node.extras = extras;
  const mesh = gltf.meshes[node.mesh];
  if (mesh.primitives.length !== 1) throw new Error(`${rig}-outfit: one primitive expected`);
  const prim = mesh.primitives[0];
  const tierName = Object.keys(prim.attributes).find((k) => k.toLowerCase() === "_lod");
  const tier = tierName ? read(prim.attributes[tierName]) : null;
  if (tierName) {
    tiers.add(prim.attributes[tierName]);
    delete prim.attributes[tierName];
  }
  const positions = Float32Array.from(read(prim.attributes.POSITION));
  const uvs = Float32Array.from(read(prim.attributes.TEXCOORD_0));
  const indices = Uint32Array.from(read(prim.indices));
  const vertexCount = positions.length / 3;
  const parent = gltf.nodes.find((n) => n.children?.includes(at));
  report[rig] = [{ level: 0, triangles: indices.length / 3 }];
  let previous = 0;
  LEVELS.forEach(({ tris, error }, k) => {
    const level = k + 1;
    // The parts drawn at this level (the "_lod" attribute: the last level of each part).
    let kept = indices;
    if (tier) {
      const list = [];
      for (let t = 0; t < indices.length; t += 3)
        if (tier[indices[t]] >= level - 0.5) list.push(indices[t], indices[t + 1], indices[t + 2]);
      kept = Uint32Array.from(list);
    }
    const [out, reached] = MeshoptSimplifier.simplifyWithAttributes(
      kept,
      positions,
      3,
      uvs,
      2,
      [1, 1],
      null,
      tris * 3,
      error,
      ["LockBorder", "ErrorAbsolute"],
    );
    const triangles = out.length / 3;
    const distance = Math.max(
      MIN_DISTANCE[k] ?? 0,
      Math.ceil(previous * 1.5),
      Math.ceil(reached / (0.5 * PIXEL)),
    );
    previous = distance;
    const indicesAt = appendIndices(out, vertexCount);
    gltf.meshes.push({
      name: `${rig}-lod${level}-outfit`,
      primitives: [{ ...prim, attributes: { ...prim.attributes }, indices: indicesAt }],
    });
    gltf.nodes.push({
      name: `${rig}-lod${level}-outfit`,
      mesh: gltf.meshes.length - 1,
      skin: node.skin,
      ...(node.translation ? { translation: node.translation } : {}),
      ...(node.rotation ? { rotation: node.rotation } : {}),
      ...(node.scale ? { scale: node.scale } : {}),
      extras: { triangles, lodError: Number(reached.toFixed(5)), lodDistance: distance },
    });
    const added = gltf.nodes.length - 1;
    if (parent) parent.children.push(added);
    else for (const scene of gltf.scenes) if (scene.nodes.includes(at)) scene.nodes.push(added);
    report[rig].push({
      level,
      triangles,
      target: tris,
      partsTriangles: kept.length / 3,
      error: Number(reached.toFixed(4)),
      distance,
    });
  });
}
if (tiers.size) removeAccessors(tiers);
write();
console.log("LODS", JSON.stringify(report));
