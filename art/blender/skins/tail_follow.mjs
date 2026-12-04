/**
 * Battle Bunny's pom-pom tail weighted to the seat it sits on (owner, 2026-12-04: on the rope
 * "its a gap there at butt section"). bunny.py made the tail rigid on the Hips (rigid_at: the
 * weights at its centre, the hips only), while the suit's seat under it bends with both thighs:
 * sitting back on the rope, the seat swung forward with the thighs and left the tail hanging
 * in the air behind it, a gap between the two.
 *
 * Here each of the tail's vertices takes the suit's weights where it sits: the mean of the
 * nearest suit vertices (the seat's mix of the hips and both thighs under it, the back's above),
 * top four joints, so it rides the seat in every pose. Both rigs; the levels
 * of detail share the full model's vertices, so they follow. Edits the GLB in place (its
 * weights only, the same size).
 *
 *   node art/blender/skins/tail_follow.mjs [public/fps/models/skins/battle_bunny.glb]
 */
import fs from "node:fs";

const file = process.argv[2] ?? "public/fps/models/skins/battle_bunny.glb";
const buf = fs.readFileSync(file);
const jsonLength = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString());
const bin = 28 + jsonLength;
const NEAREST = 12;

/** An accessor's elements as [byte offset of element i, components, component size]. */
function view(index) {
  const a = json.accessors[index];
  const v = json.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
  const stride = v.byteStride ?? n * size;
  const base = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return { a, n, size, at: (i, c) => base + i * stride + c * size };
}
const read = (acc, i, c) =>
  acc.size === 4
    ? acc.a.componentType === 5126
      ? buf.readFloatLE(acc.at(i, c))
      : buf.readUInt32LE(acc.at(i, c))
    : acc.size === 2
      ? buf.readUInt16LE(acc.at(i, c))
      : buf.readUInt8(acc.at(i, c));

const done = new Set();
for (const [mi, mesh] of json.meshes.entries()) {
  const attrs = mesh.primitives[0].attributes;
  if (done.has(attrs.JOINTS_0)) continue; // the LODs share the full model's vertices
  done.add(attrs.JOINTS_0);
  const skin = json.skins[json.nodes.find((n) => n.mesh === mi).skin];
  const hips = skin.joints.findIndex((j) => json.nodes[j].name === "Hips");
  const P = view(attrs.POSITION),
    J = view(attrs.JOINTS_0),
    W = view(attrs.WEIGHTS_0);
  if (W.a.componentType !== 5121 || J.a.componentType !== 5121)
    throw new Error(`${mesh.name}: expected 8-bit joints and weights`);
  const count = P.a.count;
  const pos = (i) => [0, 1, 2].map((c) => read(P, i, c));
  const weights = (i) => [0, 1, 2, 3].map((c) => [read(J, i, c), read(W, i, c) / 255]);
  const rigidHips = (i) => {
    const w = weights(i);
    return w[0][0] === hips && w[0][1] > 0.995;
  };
  // The tail: the rigid-on-the-hips pieces on the middle of the back at the seat (the belt's
  // pouches, rigid on the hips too, hang at the sides).
  const rigid = [];
  for (let i = 0; i < count; i++) if (rigidHips(i)) rigid.push(i);
  const back = Math.min(...rigid.map((i) => pos(i)[2]));
  const tail = rigid.filter((i) => {
    const [x, , z] = pos(i);
    return Math.abs(x) < 0.07 && z < back + 0.09;
  });
  if (tail.length < 100 || tail.length > 600)
    throw new Error(`${mesh.name}: ${tail.length} tail vertices, expected a few hundred`);
  const c = [0, 1, 2].map((k) => tail.reduce((s, i) => s + pos(i)[k], 0) / tail.length);
  // The suit round it: skinned to more than one bone (not the rigid parts), near the tail.
  const suit = [];
  for (let i = 0; i < count; i++) {
    const w = weights(i);
    const p = pos(i);
    if (w[1][1] > 0.02 && Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < 0.3) suit.push(i);
  }
  // Each tail vertex the mean of the NEAREST suit vertices to it: the seat's mix of the hips
  // and the thighs under its lower half, the back's above, so it sits on the seat as it moves.
  const mixes = [];
  for (const i of tail) {
    const p = pos(i);
    const near = suit
      .map((k) => {
        const q = pos(k);
        return [Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), k];
      })
      .sort((a, b) => a[0] - b[0])
      .slice(0, NEAREST);
    const sum = new Map();
    for (const [, k] of near)
      for (const [j, v] of weights(k)) if (v > 0) sum.set(j, (sum.get(j) ?? 0) + v);
    const top = [...sum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, v]) => s + v, 0);
    // To 8 bits, summing to 255 exactly.
    const bytes = top.map(([j, v]) => [j, Math.round((v / total) * 255)]);
    bytes[0][1] += 255 - bytes.reduce((s, [, v]) => s + v, 0);
    while (bytes.length < 4) bytes.push([0, 0]);
    for (let k = 0; k < 4; k++) {
      buf.writeUInt8(bytes[k][0], J.at(i, k));
      buf.writeUInt8(bytes[k][1], W.at(i, k));
    }
    mixes.push(bytes);
  }
  const thigh = (bytes) =>
    bytes
      .filter(([j]) => /UpLeg|Thigh/.test(json.nodes[skin.joints[j]].name))
      .reduce((s, [, v]) => s + v / 255, 0);
  const t = mixes.map(thigh);
  console.log(
    mesh.name,
    `${tail.length} tail vertices at ${c.map((v) => v.toFixed(3))}: on the thighs`,
    `${Math.min(...t).toFixed(2)}–${Math.max(...t).toFixed(2)}`,
  );
}
fs.writeFileSync(file, buf);
