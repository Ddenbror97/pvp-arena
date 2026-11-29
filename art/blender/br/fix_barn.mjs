/**
 * The barn with the mini-shop (kit `barn`, a download; owner, 2026-11-29, Riverwood: "gap" round
 * the shop's floor, and its outside stair "not walkable"):
 *
 *  - the shop's floor (the access pass's slab, repair_building_access.mjs) stopped 0.3–0.45 m
 *    short of three walls, so the grass showed under the gap: floor carried to the walls, drawn
 *    (patch_parts.mjs, its spec written here) and colliding;
 *  - the stair to the loft was voxel collision (0.3 m cubes): its rails took the flight's width,
 *    a post stood in the middle of it, and the loft's floor collided 0.26 m over the drawn one.
 *    The flight is now the treads' line in 5 cm slices (stair_ramps.mjs's way), thin rails at
 *    its sides, the landing and its posts as drawn; the loft's floor at the drawn height;
 *  - the loft's door was a closed panel drawn on the wall: opened, so the stair leads in.
 *
 *   node art/blender/br/fix_barn.mjs <collision.json> <parts-spec.json> <tag>
 * (edits the barn's boxes in the collision file in place; writes the patch_parts spec.)
 */
import fs from "node:fs";

const [collisionFile, specFile, tag] = process.argv.slice(2);
if (!tag) throw new Error("usage: fix_barn.mjs <collision.json> <parts-spec.json> <tag>");
const collision = JSON.parse(fs.readFileSync(collisionFile, "utf8"));
let boxes = collision.models.barn;
const r3 = (v) => Math.round(v * 1000) / 1000;
const hits = (b, q) =>
  b[0] < q[3] && b[3] > q[0] && b[1] < q[4] && b[4] > q[1] && b[2] < q[5] && b[5] > q[2];
/** Box b less box q: up to six boxes. */
function minus(b, q) {
  if (!hits(b, q)) return [b];
  const out = [];
  let [x0, y0, z0, x1, y1, z1] = b;
  if (q[0] > x0) (out.push([x0, y0, z0, q[0], y1, z1]), (x0 = q[0]));
  if (q[3] < x1) (out.push([q[3], y0, z0, x1, y1, z1]), (x1 = q[3]));
  if (q[1] > y0) (out.push([x0, y0, z0, x1, q[1], z1]), (y0 = q[1]));
  if (q[4] < y1) (out.push([x0, q[4], z0, x1, y1, z1]), (y1 = q[4]));
  if (q[2] > z0) out.push([x0, y0, z0, x1, y1, q[2]]);
  if (q[5] < z1) out.push([x0, y0, q[5], x1, y1, z1]);
  return out.filter((c) => c[3] - c[0] > 0.004 && c[4] - c[1] > 0.004 && c[5] - c[2] > 0.004);
}
const before = boxes.length;

// The loft's floor at its drawn height (4.536; the voxels' 4.8), the walls on it down to it.
const FLOOR = 4.536;
const LOFT = [-4.36, 0.25, -3.75, 5.7];
boxes = boxes.map((b) => {
  if (b[0] < LOFT[0] - 1e-3 || b[3] > LOFT[1] + 1e-3 || b[5] < LOFT[2] || b[2] > LOFT[3]) return b;
  const c = [...b];
  if (Math.abs(c[4] - 4.8) < 1e-3 && c[1] < FLOOR) c[4] = FLOOR;
  if (Math.abs(c[1] - 4.8) < 1e-3) c[1] = FLOOR;
  return c;
});

// The stair, its landing and their posts: the voxels out, the drawn shapes in.
const STAIR = [-6.12, 0, -3.75, -4.355, 6.0, 3.4];
boxes = boxes.flatMap((b) => minus(b, STAIR));
// The loft's door (the panel drawn on the wall at x -4.17: z -3.04..-2.28, 4.54..6.40 high).
const DOOR = [-4.36, FLOOR, -3.04, -3.95, 6.4, -2.28];
boxes = boxes.flatMap((b) => minus(b, DOOR));
const add = [];
// Treads: a rise of 0.27 m on a 0.277 m going, from 0.15 m at z 2.69 (the first tread's back)
// to 4.48 m at z -1.75 (the last's); the landing at 4.53 beyond.
const tread = (z) => 0.15 + (2.69 - z) * (4.33 / 4.44);
const X0 = -5.69,
  X1 = -4.65;
for (let z = 3.08; z > -1.6; z -= 0.05) {
  const top = r3(Math.min(4.48, tread(z - 0.025)) + 0.27 / 4);
  if (top <= 0.05) continue;
  add.push([X0, r3(Math.max(0, top - 0.3)), r3(z - 0.05), X1, top, r3(z)]);
}
// Its rails (stepped every 0.25 m, a metre over the treads), the outer side and the inner.
for (const [a, b] of [
  [-5.8, X0],
  [X1, -4.56],
])
  for (let z = 3.08; z > -1.6; z -= 0.25) {
    const lo = Math.max(0, tread(z) - 0.1),
      hi = Math.min(4.53, tread(z - 0.25)) + 1.0;
    add.push([a, r3(lo), r3(z - 0.25), b, r3(hi), r3(z)]);
  }
// The landing (as drawn: 6.05 to the wall, z -3.44..-1.59, 4.53 m) and the doorway's floor.
add.push([-6.05, 4.23, -3.44, -4.1, 4.53, -1.6]);
add.push([-4.36, FLOOR - 0.3, -3.04, -3.95, FLOOR, -2.28]);
// The landing's rails: the outer side and the far end (the drawn rail, 1.05 m).
add.push([-6.08, 4.53, -3.44, -6.0, 5.58, -1.6]);
add.push([-6.08, 4.53, -3.48, -4.36, 5.58, -3.4]);
add.push([-6.08, 4.53, -1.64, X0, 5.58, -1.56]);
// Posts: the landing's four and the flight's, as drawn (0.1 m square).
for (const [x, z, top] of [
  [-5.7, -2.015, 5.58],
  [-5.7, -3.33, 5.58],
  [-4.39, -3.33, 4.53],
  [-4.39, -2.015, 4.53],
  [-5.04, -3.33, 5.58],
  [-4.64, -2.015, 5.58],
  [-5.72, 0.03, tread(0.03) + 1.0],
  [-4.62, 0.03, tread(0.03) + 1.0],
  [-5.72, 2.585, tread(2.585) + 1.0],
  [-4.62, 2.585, tread(2.585) + 1.0],
])
  add.push([r3(x - 0.05), 0, r3(z - 0.05), r3(x + 0.05), r3(top), r3(z + 0.05)]);

// The shop's floor carried to its walls (0.855; the walls' inner faces 0.18, 5.735 and -3.5).
const SHOP = 0.855;
const strips = [
  [0.426, -3.5, 5.735, -3.05],
  [0.18, -3.5, 0.426, -3.314],
  [0.426, -3.05, 0.6, -0.999],
  [0.18, -0.999, 0.6, 5.1],
  [5.3, -3.05, 5.735, 5.1],
];
for (const [x0, z0, x1, z1] of strips) add.push([x0, SHOP - 0.1, z0, x1, SHOP, z1]);

collision.models.barn = [...boxes.map((b) => b.map(r3)), ...add.map((b) => b.map(r3))];
fs.writeFileSync(collisionFile, JSON.stringify(collision));
console.log(`barn: ${before} boxes → ${collision.models.barn.length} (${add.length} drawn shapes)`);

fs.writeFileSync(
  specFile,
  JSON.stringify(
    {
      tag,
      models: {
        barn: {
          lods: [0],
          parts: strips.map(([x0, z0, x1, z1]) => ({
            prim: "Access floor and steps",
            poly: [
              [x0, z0],
              [x1, z0],
              [x1, z1],
              [x0, z1],
            ],
            y: SHOP,
            why: "barn: the shop's floor carried to its walls (the grass showed between)",
          })),
          cuts: [
            {
              prim: "barn",
              box: [-4.19, 4.5, -3.06, -4.15, 6.45, -2.26],
              why: "barn: the loft's door panel, opened (its stair leads in)",
            },
          ],
        },
      },
    },
    null,
    1,
  ) + "\n",
);
