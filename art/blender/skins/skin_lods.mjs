/**
 * Levels of detail for a skin's outfit (Mad Joker first; any skin without a vest can use it),
 * added to its GLB in place:
 *
 *   node art/blender/skins/skin_lods.mjs <skin.glb> [--out <lods.glb>] [--levels tris:error,...]
 *
 * For each rig ("<rig>-outfit"), level N is the outfit's own triangles reduced by edge collapse
 * (meshoptimizer, the game's copy) to `tris`, never past `error` metres of surface error
 * (default 12000:0.006, 5200:0.015, 2600:0.027). A collapse only ever keeps vertices the full
 * mesh already has, so every level is a new index list over the full mesh's own vertex buffers
 * (positions, normals, UVs, joints, weights): the file grows by the index lists alone, and the
 * game's loader shares the vertex buffers between the levels (one upload per rig). The full
 * mesh's normals stay on the kept vertices, so the shading holds as the shape gets coarser.
 *
 * Rules:
 *  - Parts come and go by name, not by guess: the build gives every vertex a "_lod" attribute,
 *    10 × the first level its part is drawn at + the last (mad_joker.py LOD_RANGE: the
 *    earrings, the spikes and the chain's links leave after level 1, the grenades and the
 *    shells after level 2; the teeth and the red tufts give way to plain stand-ins from level
 *    2, which only those levels draw). A part that covers cut skin (the mask, the cuffs, the
 *    boots, the clothes) stays at every level. The full outfit's own triangle list is cut to
 *    its level-0 parts here, and the attribute removed. Without it every part is drawn at
 *    every level.
 *  - Open borders are locked (LockBorder): the skin is cut away under the clothes and its cut
 *    edges are tucked under them (mad_joker.py cut_skin), so a border that moved could open a
 *    gap. The clothes and the gear are closed solids: they have no borders, but the build may
 *    name rim vertices to keep where they are ("_lodlock" > 0.5: mad_joker.py LOCK_RIMS, the
 *    tank's rim over the cut edges). Removed from the file too.
 *  - UV seams are kept (no Permissive) and the UVs weigh in, so the texture does not smear.
 *  - The shape must hold when posed, not only at rest: the build writes the outfit's vertices
 *    in a few poses as "_pose_<name>" attributes (mad_joker.py LOD_POSES: aiming, crouched,
 *    arms up), and they weigh in as the UVs do, in metres, so a collapse that keeps the rest
 *    shape but tears a raised arm away from its skin costs what it moves there. Removed from
 *    the file here too.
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
 * On the way the weights and UVs are stored smaller (quantize) and the outfit nodes'
 * build-only extras (source file paths: "part", "image", "normal_image") are dropped.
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
const LEVELS = opt("--levels", "12000:0.006,5200:0.015,2600:0.027")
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
/**
 * How much a posed vertex's move weighs against the rest shape's (1: the same, in metres). At 1
 * the far level still folded the Police's right elbow straight (rest is a T, the aim bends it
 * 30°: 769 of 3,588 rays through the upper arm); at 3 none.
 */
const POSE_WEIGHT = Number(opt("--pose-weight", "3"));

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
function append(data, componentType, type, extra = {}) {
  const pad = (4 - (bin.length % 4)) % 4;
  const offset = bin.length + pad;
  bin = Buffer.concat([bin, Buffer.alloc(pad), Buffer.from(data.buffer, 0, data.byteLength)]);
  gltf.bufferViews.push({
    buffer: 0,
    byteOffset: offset,
    byteLength: data.byteLength,
    target: type === "SCALAR" ? 34963 : 34962,
  });
  gltf.accessors.push({
    bufferView: gltf.bufferViews.length - 1,
    componentType,
    count: data.length / WIDTH[type],
    type,
    ...extra,
  });
  return gltf.accessors.length - 1;
}
function appendIndices(indices, vertexCount) {
  return vertexCount < 65536
    ? append(Uint16Array.from(indices), 5123, "SCALAR")
    : append(Uint32Array.from(indices), 5125, "SCALAR");
}
/**
 * The weights as normalised bytes (each vertex's four still summing to exactly 255) and the
 * UVs as normalised 16-bit values (the atlas is 0–1): core glTF, read by the game's loader as
 * the same floats to 1/255 and 1/65535. A third off the file; positions and normals stay
 * floats (smaller ones would need KHR_mesh_quantization).
 */
function quantize(prim) {
  const gone = [];
  const w = gltf.accessors[prim.attributes.WEIGHTS_0];
  if (w && w.componentType === 5126) {
    const f = read(prim.attributes.WEIGHTS_0);
    const q = new Uint8Array(f.length);
    for (let v = 0; v < f.length; v += 4) {
      let sum = 0,
        top = v;
      for (let k = v; k < v + 4; k++) {
        q[k] = Math.max(0, Math.min(255, Math.round(f[k] * 255)));
        sum += q[k];
        if (f[k] > f[top]) top = k;
      }
      q[top] += 255 - sum; // (the strongest takes the rounding: never below zero, as it is ≥ 64)
    }
    gone.push(prim.attributes.WEIGHTS_0);
    prim.attributes.WEIGHTS_0 = append(q, 5121, "VEC4", { normalized: true });
  }
  const t = gltf.accessors[prim.attributes.TEXCOORD_0];
  if (t && t.componentType === 5126) {
    const f = read(prim.attributes.TEXCOORD_0);
    const q = Uint16Array.from(f, (x) => Math.round(Math.max(0, Math.min(1, x)) * 65535));
    gone.push(prim.attributes.TEXCOORD_0);
    prim.attributes.TEXCOORD_0 = append(q, 5123, "VEC2", { normalized: true });
  }
  return gone;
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
  const users = [...gltf.accessors, ...(gltf.images ?? [])].filter(
    (u) => u.bufferView !== undefined,
  );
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
/** Accessors removed from the file at the end (build-only ones, the float weights and UVs). */
const buildOnly = new Set();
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
    buildOnly.add(prim.attributes[tierName]);
    delete prim.attributes[tierName];
  }
  const lockName = Object.keys(prim.attributes).find((k) => k.toLowerCase() === "_lodlock");
  let lock = null;
  if (lockName) {
    lock = Uint8Array.from(read(prim.attributes[lockName]), (x) => (x > 0.5 ? 1 : 0));
    buildOnly.add(prim.attributes[lockName]);
    delete prim.attributes[lockName];
  }
  const positions = Float32Array.from(read(prim.attributes.POSITION));
  // The attributes the collapses are weighed by: the UVs, then each pose's positions.
  const weighed = [read(prim.attributes.TEXCOORD_0)];
  for (const name of Object.keys(prim.attributes).filter((k) => /^_pose_/i.test(k))) {
    weighed.push(read(prim.attributes[name]));
    buildOnly.add(prim.attributes[name]);
    delete prim.attributes[name];
  }
  const stride = weighed.reduce((n, a) => n + a.length / (positions.length / 3), 0);
  const attributes = new Float32Array((positions.length / 3) * stride);
  for (let v = 0, o = 0; v < positions.length / 3; v++)
    for (const a of weighed) {
      const n = a.length / (positions.length / 3);
      for (let k = 0; k < n; k++) attributes[o++] = a[v * n + k];
    }
  const vertexCount = positions.length / 3;
  /** The triangles of the parts drawn at `level` ("_lod": 10 × first level + last). */
  const drawnAt = (all, level) => {
    if (!tier) return all;
    const list = [];
    for (let t = 0; t < all.length; t += 3) {
      const code = Math.round(tier[all[t]]);
      if (Math.floor(code / 10) <= level && level <= code % 10)
        list.push(all[t], all[t + 1], all[t + 2]);
    }
    return Uint32Array.from(list);
  };
  for (const a of quantize(prim)) buildOnly.add(a);
  const every = Uint32Array.from(read(prim.indices));
  const indices = drawnAt(every, 0);
  extras.triangles = indices.length / 3;
  if (indices.length !== every.length) {
    // The full outfit without the stand-ins (their vertices stay in the shared buffers).
    buildOnly.add(prim.indices);
    prim.indices = appendIndices(indices, vertexCount);
  }
  const parent = gltf.nodes.find((n) => n.children?.includes(at));
  report[rig] = [{ level: 0, triangles: indices.length / 3 }];
  let previous = 0;
  LEVELS.forEach(({ tris, error }, k) => {
    const level = k + 1;
    const kept = drawnAt(every, level);
    const [out, reached] = MeshoptSimplifier.simplifyWithAttributes(
      kept,
      positions,
      3,
      attributes,
      stride,
      Array.from({ length: stride }, (_, k) => (k < 2 ? 1 : POSE_WEIGHT)),
      lock,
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
      weighed: stride,
      error: Number(reached.toFixed(4)),
      distance,
    });
  });
}
if (buildOnly.size) removeAccessors(buildOnly);
write();
console.log("LODS", JSON.stringify(report));
