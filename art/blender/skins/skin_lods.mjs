/**
 * Levels of detail for a skin's outfit (Mad Joker first; any skin can use it), added to its
 * GLB in place:
 *
 *   node art/blender/skins/skin_lods.mjs <skin.glb> [--out <lods.glb>] [--levels tris:error,...]
 *        [--poses aim,crouch,... | none] [--cards <n>] [--pose-weight <w>]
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
 *  - UV seams are kept (no Permissive; a vest's on the far level excepted, below) and the UVs
 *    weigh in, so the texture does not smear.
 *  - The shape must hold when posed, not only at rest: the build writes the outfit's vertices
 *    in a few poses as "_pose_<name>" attributes (mad_joker.py LOD_POSES: aiming, crouched,
 *    arms up), and they weigh in as the UVs do, in metres, so a collapse that keeps the rest
 *    shape but tears a raised arm away from its skin costs what it moves there. Removed from
 *    the file here too. An outfit whose build wrote none (the eight skins made before the
 *    levels) is posed here instead, in the game's own poses (game-poses.json: GAME_POSES).
 *  - A vest is reduced apart (2026-12-07: the eight skins made before the levels). An outfit
 *    with a vest carries it as its last triangles ("vestStart" in its node's extras: the index
 *    its vest begins at), which the battle royale leaves out (its vests are loot). Each level
 *    reduces the rest and the vest each to its share of the level's triangles, the vest's
 *    after, and records where its own vest begins ("vestStart" in the level's extras). The
 *    vest's edges are free (they cover nothing), and on the far level its UV seams too.
 *    Without the "_lod" attribute only (a vest with parts that come and go is not handled).
 *  - Cards ("--cards <n>", the Woodland Ghillie's strands): islands of at most n triangles,
 *    reduced with free borders, then thinned to the level's share, those that reach out
 *    furthest from the body kept first, so the outline holds (CARD_TRIANGLES).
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
/**
 * The game's poses an outfit without "_pose_*" attributes of its own is weighed in (the eight
 * skins made before the levels: their builds wrote none), from game-poses.json (the game's own
 * characters and update loop, scripts/fps/skin-preview/poses.mjs): rifle up, deep crouch, both
 * arms up on the canopy's toggles, and mid-stride. "--poses none" weighs the rest shape alone.
 */
const GAME_POSES = opt("--poses", "aim,crouch,canopy,run")
  .split(",")
  .filter((p) => p && p !== "none");
/**
 * Cards ("--cards <n>": islands of at most n triangles, the Woodland Ghillie's strands): loose
 * pieces with an open edge all round, many layers deep. Their edges cover nothing, so they are
 * reduced with their borders free, and a level that cannot reach its share by collapses keeps
 * the ones that reach out furthest and leaves out the ones close under them: the layers thin
 * out, the outline holds.
 */
const CARD_TRIANGLES = Number(opt("--cards", "0"));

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
/** A bone's name as three.js's loader gives it (PropertyBinding.sanitizeNodeName; gamepose.py). */
const sanitized = (name) => name.replace(/\s/g, "_").replace(/[[\].:/]/g, "");
let gamePoseLibrary = null;
/**
 * The outfit's vertices in each of GAME_POSES, as the game draws them: game-poses.json holds per
 * rig and pose every bone's skinning matrix (three.js's column-major, in the character's own
 * space, feet at the origin), and a vertex is its weights' blend of those (gamepose.py does the
 * same in Blender's Python). A bone the outfit's weights use must be in the file.
 */
function posedCopies(rig, prim, skin) {
  if (!GAME_POSES.length) return [];
  gamePoseLibrary ??= JSON.parse(
    fs.readFileSync(new URL("game-poses.json", import.meta.url), "utf8"),
  ).poses;
  const library = gamePoseLibrary[rig];
  if (!library) throw new Error(`game-poses.json: no ${rig}`);
  const P = read(prim.attributes.POSITION);
  const J = read(prim.attributes.JOINTS_0);
  const W = read(prim.attributes.WEIGHTS_0);
  const w = gltf.accessors[prim.attributes.WEIGHTS_0];
  const unit = !w.normalized ? 1 : w.componentType === 5121 ? 1 / 255 : 1 / 65535;
  const names = skin.joints.map((j) => gltf.nodes[j].name ?? "");
  const used = new Set();
  for (let k = 0; k < J.length; k++) if (W[k] > 0) used.add(J[k]);
  return GAME_POSES.map((pose) => {
    const bones = library[pose];
    if (!bones) throw new Error(`game-poses.json: no ${rig} pose "${pose}"`);
    const M = names.map((n, k) => {
      const m = bones[n] ?? bones[sanitized(n)];
      if (!m && used.has(k)) throw new Error(`${rig}: bone ${n} is not in game-poses.json`);
      return m ?? null;
    });
    const Q = new Float32Array(P.length);
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[3 * v],
        y = P[3 * v + 1],
        z = P[3 * v + 2];
      let qx = 0,
        qy = 0,
        qz = 0,
        sum = 0;
      for (let i = 4 * v; i < 4 * v + 4; i++) {
        const f = W[i] * unit;
        if (!(f > 0)) continue;
        const m = M[J[i]];
        qx += f * (m[0] * x + m[4] * y + m[8] * z + m[12]);
        qy += f * (m[1] * x + m[5] * y + m[9] * z + m[13]);
        qz += f * (m[2] * x + m[6] * y + m[10] * z + m[14]);
        sum += f;
      }
      Q[3 * v] = qx / sum;
      Q[3 * v + 1] = qy / sum;
      Q[3 * v + 2] = qz / sum;
    }
    return Q;
  });
}
/**
 * The loose pieces of a triangle list (vertices joined by shared corners or by the same
 * position, so a UV seam does not split one): per vertex its piece, per piece its triangles.
 */
function pieces(indices, positions) {
  const n = positions.length / 3;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const join = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[a] = b;
  };
  const at = new Map();
  for (let v = 0; v < n; v++) {
    const key = `${positions[3 * v]},${positions[3 * v + 1]},${positions[3 * v + 2]}`;
    if (at.has(key)) join(v, at.get(key));
    else at.set(key, v);
  }
  for (let t = 0; t < indices.length; t += 3) {
    join(indices[t], indices[t + 1]);
    join(indices[t], indices[t + 2]);
  }
  const piece = Int32Array.from({ length: n }, (_, v) => find(v));
  const triangles = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const p = piece[indices[t]];
    triangles.set(p, (triangles.get(p) ?? 0) + 1);
  }
  return { piece, triangles };
}
/**
 * How far each piece of `cards` reaches out from `body` (the farthest of its vertices from the
 * body's nearest vertex, at rest), by a 5 cm grid over the body's vertices.
 */
function reach(cards, body, positions, piece) {
  const P = positions;
  const cell = 0.05;
  const key = (x, y, z) => `${x},${y},${z}`;
  const grid = new Map();
  for (const v of new Set(body)) {
    const k = key(
      Math.floor(P[3 * v] / cell),
      Math.floor(P[3 * v + 1] / cell),
      Math.floor(P[3 * v + 2] / cell),
    );
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  }
  const nearest = (v) => {
    const [x, y, z] = [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
    const [cx, cy, cz] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)];
    let best = Infinity;
    // Shell by shell, until no nearer vertex can be in the next one.
    for (let r = 0; r < 12 && best > (r - 1) * cell; r++)
      for (let a = -r; a <= r; a++)
        for (let b = -r; b <= r; b++)
          for (let c = -r; c <= r; c++) {
            if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue;
            for (const w of grid.get(key(cx + a, cy + b, cz + c)) ?? [])
              best = Math.min(best, Math.hypot(P[3 * w] - x, P[3 * w + 1] - y, P[3 * w + 2] - z));
          }
    return best;
  };
  const out = new Map();
  for (const v of new Set(cards)) out.set(piece[v], Math.max(out.get(piece[v]) ?? 0, nearest(v)));
  return out;
}
/** A triangle list's area per piece. */
function areas(indices, positions, piece) {
  const area = new Map();
  const P = positions;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const ux = P[3 * b] - P[3 * a],
      uy = P[3 * b + 1] - P[3 * a + 1],
      uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a],
      vy = P[3 * c + 1] - P[3 * a + 1],
      vz = P[3 * c + 2] - P[3 * a + 2];
    const s = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    area.set(piece[a], (area.get(piece[a]) ?? 0) + s);
  }
  return area;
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
  /** Where the outfit's vest begins (an index), if it has one. */
  const vest = extras.vestStart === undefined ? null : Number(extras.vestStart);
  for (const k of BUILD_ONLY) delete extras[k];
  node.extras = extras;
  const mesh = gltf.meshes[node.mesh];
  if (mesh.primitives.length !== 1) throw new Error(`${rig}-outfit: one primitive expected`);
  const prim = mesh.primitives[0];
  const tierName = Object.keys(prim.attributes).find((k) => k.toLowerCase() === "_lod");
  const tier = tierName ? read(prim.attributes[tierName]) : null;
  if (tier && vest !== null)
    throw new Error(`${rig}-outfit has a vest and parts that come and go: not handled`);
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
  // The attributes the collapses are weighed by: the UVs, then each pose's positions (the
  // build's own, or the game's).
  const weighed = [read(prim.attributes.TEXCOORD_0)];
  const built = Object.keys(prim.attributes).filter((k) => /^_pose_/i.test(k));
  for (const name of built) {
    weighed.push(read(prim.attributes[name]));
    buildOnly.add(prim.attributes[name]);
    delete prim.attributes[name];
  }
  if (!built.length) weighed.push(...posedCopies(rig, prim, gltf.skins[node.skin]));
  const posesWeighed = built.length ? built.map((k) => k.slice(6)) : GAME_POSES;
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
  if (vest !== null && !(vest > 0 && vest < every.length && vest % 3 === 0))
    throw new Error(
      `${rig}-outfit: vestStart ${vest} is not a triangle of its ${every.length / 3}`,
    );
  const indices = drawnAt(every, 0);
  extras.triangles = indices.length / 3;
  if (indices.length !== every.length) {
    // The full outfit without the stand-ins (their vertices stay in the shared buffers).
    buildOnly.add(prim.indices);
    prim.indices = appendIndices(indices, vertexCount);
  }
  const parent = gltf.nodes.find((n) => n.children?.includes(at));
  report[rig] = [{ level: 0, triangles: indices.length / 3, poses: posesWeighed }];
  if (CARD_TRIANGLES && vest !== null)
    throw new Error(`${rig}-outfit has a vest and cards: not handled`);
  const loose = CARD_TRIANGLES ? pieces(every, positions) : null;
  const isCard = (v) => loose.triangles.get(loose.piece[v]) <= CARD_TRIANGLES;
  /**
   * How far each card reaches out from the body: the cards that stand out furthest draw the
   * outline, the ones lying close under them are hidden by them. (The Woodland Ghillie's far
   * level at the same 1,076 strand triangles, its posed outline against the full outfit's, front
   * and side: largest first 0.77 and 0.79 of it, furthest out first 0.86 and 0.91.)
   */
  const reaches = loose
    ? reach(
        indices.filter((v) => isCard(v)),
        indices.filter((v) => !isCard(v)),
        positions,
        loose.piece,
      )
    : null;
  /** A list's cards ("--cards"), furthest out first, to `target` triangles at most. */
  const thin = (list, target) => {
    const count = new Map();
    for (let t = 0; t < list.length; t += 3) {
      const p = loose.piece[list[t]];
      count.set(p, (count.get(p) ?? 0) + 1);
    }
    const keep = new Set();
    let total = 0;
    for (const p of [...count.keys()].sort((a, b) => reaches.get(b) - reaches.get(a))) {
      if (total + count.get(p) > target) continue;
      keep.add(p);
      total += count.get(p);
    }
    const out = [];
    for (let t = 0; t < list.length; t += 3)
      if (keep.has(loose.piece[list[t]])) out.push(list[t], list[t + 1], list[t + 2]);
    return Uint32Array.from(out);
  };
  let previous = 0;
  LEVELS.forEach(({ tris, error }, k) => {
    const level = k + 1;
    const kept = drawnAt(every, level);
    // The rest, then the vest (if any), each to its share of the level's triangles. The vest
    // is reduced first: what it keeps over its share (its pouches and straps are many small
    // pieces, each a few triangles at the least) is taken from the rest's. With cards, the
    // body first and the cards to what it leaves.
    const parts = vest === null ? [kept] : [kept.subarray(0, vest), kept.subarray(vest)];
    let cards = null;
    if (loose) {
      const body = [];
      const card = [];
      for (let t = 0; t < kept.length; t += 3)
        (isCard(kept[t]) ? card : body).push(kept[t], kept[t + 1], kept[t + 2]);
      parts[0] = Uint32Array.from(body);
      cards = Uint32Array.from(card);
    }
    let reached = 0;
    const reduce = (part, target, flags) => {
      const [out, err] = MeshoptSimplifier.simplifyWithAttributes(
        part,
        positions,
        3,
        attributes,
        stride,
        Array.from({ length: stride }, (_, k) => (k < 2 ? 1 : POSE_WEIGHT)),
        lock,
        Math.max(1, Math.round(target)) * 3,
        error,
        flags,
      );
      reached = Math.max(reached, err);
      return out;
    };
    // (The vest is a shell over the shirt with open edges all round its plates: with its
    // borders locked it would barely reduce. Its edges cover nothing, so they may move. On the
    // far level it may also collapse across its UV seams, as far as the UVs' own error allows:
    // its many pieces' seams held Azrael's at 1,300 triangles, half the level, where at 40 m a
    // vest is some 15 pixels tall.)
    const vestOut =
      parts.length > 1
        ? reduce(
            parts[1],
            (tris * parts[1].length) / kept.length,
            level === LEVELS.length ? ["ErrorAbsolute", "Permissive"] : ["ErrorAbsolute"],
          )
        : null;
    // (Under cards, from the second level on, the body's borders are free too, to the level's
    // error: at 24 m a pixel is 3 cm, and every triangle the body keeps is a strand fewer.)
    const restOut = reduce(
      parts[0],
      cards ? (tris * parts[0].length) / kept.length : tris - (vestOut ? vestOut.length / 3 : 0),
      cards && level > 1 ? ["ErrorAbsolute"] : ["LockBorder", "ErrorAbsolute"],
    );
    let cardsOut = null;
    let collapsed = 0;
    if (cards) {
      const share = tris - restOut.length / 3;
      cardsOut = reduce(cards, share, ["ErrorAbsolute"]);
      collapsed = cardsOut.length / 3;
      if (collapsed > share) cardsOut = thin(cardsOut, share);
    }
    const reduced = vestOut ? [restOut, vestOut] : cardsOut ? [restOut, cardsOut] : [restOut];
    const out = new Uint32Array(reduced.reduce((n, r) => n + r.length, 0));
    reduced.reduce((at, r) => (out.set(r, at), at + r.length), 0);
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
      extras: {
        triangles,
        lodError: Number(reached.toFixed(5)),
        lodDistance: distance,
        ...(vest === null ? {} : { vestStart: reduced[0].length }),
      },
    });
    const added = gltf.nodes.length - 1;
    if (parent) parent.children.push(added);
    else for (const scene of gltf.scenes) if (scene.nodes.includes(at)) scene.nodes.push(added);
    report[rig].push({
      level,
      triangles,
      target: tris,
      partsTriangles: kept.length / 3,
      ...(vest === null ? {} : { vestTriangles: reduced[1].length / 3 }),
      ...(cards
        ? {
            cards: cards.length / 3,
            cardsCollapsed: collapsed,
            cardsKept: cardsOut.length / 3,
            cardsArea: Number(
              (
                [...areas(cardsOut, positions, loose.piece).values()].reduce((a, b) => a + b, 0) /
                [...areas(cards, positions, loose.piece).values()].reduce((a, b) => a + b, 0)
              ).toFixed(3),
            ),
          }
        : {}),
      weighed: stride,
      error: Number(reached.toFixed(4)),
      distance,
    });
  });
}
if (buildOnly.size) removeAccessors(buildOnly);
write();
console.log("LODS", JSON.stringify(report));
