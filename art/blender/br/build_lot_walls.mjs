/**
 * Low garden walls for the towns' house lots (world polish, 2026-11-29; owner: the old yard
 * fences were "generic and players can walk over it like its nothing"; reference: low concrete
 * walls, some broken, round PUBG's neighbourhoods): one 2.4 m section each, the length of a lot's
 * fence section (layout.ts YARD_FENCE), so a run of them meets end to end.
 *
 *   node art/blender/br/build_lot_walls.mjs        (run from the repo root)
 *
 * 0.9 m of wall: cover from the chest down, jumped onto and over (a jump reaches 1.16 m,
 * movement.ts AIR_STEP), stepped round at the gate. Rendered walls on a dark plinth under a
 * concrete coping in three paints (white, sand, terracotta), a grey concrete wall with a pillar
 * at one end (a run's pillars every 2.4 m), and a broken concrete one, its top knocked down to
 * 0.55 and 0.3 m in the middle, the rubble at its foot. Vertex colours, no textures; the
 * building weathering (building-weather.ts) ages them, their paint their own.
 * Writes public/fps/br/models/<id>.lod{0,1,2}.glb, art/br/procedural/<id>.boxes.json and the
 * models.json entries. Original work.
 */
import { createKit, publish } from "./procedural-kit.mjs";

const L = 2.4,
  half = L / 2;
const H = 0.9;
const PLINTH = [0.16, 0.15, 0.14],
  COPING = [0.42, 0.41, 0.39],
  CONCRETE = [0.36, 0.35, 0.33];

/** A rendered wall: plinth, painted body, coping (all three collide as one box). */
async function rendered(id, paint, title) {
  const near = createKit();
  near.box([-half, 0, -0.15, half, 0.14, 0.15], PLINTH, { collide: false });
  near.box([-half, 0.14, -0.12, half, H - 0.07, 0.12], paint, { collide: false });
  near.box([-half, H - 0.07, -0.15, half, H, 0.15], COPING, { collide: false });
  near.box([-half, 0, -0.15, half, H, 0.15], paint, { collide: true, visible: false });
  const far = createKit();
  far.box([-half, 0, -0.14, half, H, 0.14], paint, { lod: 2, collide: false });
  return publish(id, near, far, {
    title,
    source: "art/blender/br/build_lot_walls.mjs",
    use: "World polish (2026-11-29): a house lot's low garden wall, 0.9 m (cover, jumped over)",
    class: "small",
    ring: "yard",
    size: [L, H, 0.3],
  });
}

await rendered("lot-wall-white", [0.62, 0.6, 0.55], "Rendered garden wall, white (lot)");
await rendered("lot-wall-sand", [0.55, 0.43, 0.27], "Rendered garden wall, sand (lot)");
await rendered("lot-wall-terra", [0.46, 0.23, 0.15], "Rendered garden wall, terracotta (lot)");

// Grey concrete, a pillar at its -x end (a run of sections: a pillar every 2.4 m), 1.05 m high.
{
  const near = createKit();
  near.box([-half, 0, -0.12, half, H - 0.05, 0.12], CONCRETE, { collide: false });
  near.box([-half, H - 0.05, -0.14, half, H, 0.14], COPING, { collide: false });
  near.box([-half, 0, -0.18, -half + 0.36, 1.0, 0.18], CONCRETE, { collide: false });
  near.box([-half - 0.02, 1.0, -0.2, -half + 0.38, 1.05, 0.2], COPING, { collide: false });
  near.box([-half, 0, -0.14, half, H, 0.14], CONCRETE, { visible: false });
  near.box([-half, 0, -0.18, -half + 0.36, 1.05, 0.18], CONCRETE, { visible: false });
  const far = createKit();
  far.box([-half, 0, -0.13, half, H, 0.13], CONCRETE, { lod: 2, collide: false });
  far.box([-half, 0, -0.18, -half + 0.36, 1.05, 0.18], CONCRETE, { lod: 2, collide: false });
  await publish("lot-wall-concrete", near, far, {
    title: "Concrete garden wall with a pillar (lot)",
    source: "art/blender/br/build_lot_walls.mjs",
    use: "World polish (2026-11-29): a house lot's grey concrete wall, a pillar at one end, 0.9 m (cover, jumped over)",
    class: "small",
    ring: "yard",
    size: [L, 1.05, 0.4],
  });
}

// Broken concrete: whole to x = -0.3, then knocked down to 0.55 and 0.3 m, rubble at its foot.
{
  const near = createKit();
  const steps = [
    [-half, -0.3, H],
    [-0.3, 0.25, 0.55],
    [0.25, 0.75, 0.3],
    [0.75, half, 0.62],
  ];
  for (const [x0, x1, top] of steps) {
    near.box([x0, 0, -0.12, x1, top, 0.12], CONCRETE, { collide: false });
    near.box([x0, 0, -0.12, x1, top, 0.12], CONCRETE, { visible: false });
  }
  near.box([-half, H - 0.05, -0.14, -0.3, H, 0.14], COPING, { collide: false });
  // Rubble: lumps on the ground both sides (drawn only: under a step's height).
  for (const [x, z, s] of [
    [0.1, 0.32, 0.22],
    [0.42, -0.36, 0.18],
    [0.6, 0.4, 0.14],
    [-0.05, -0.3, 0.16],
  ])
    near.box([x - s, 0, z - s * 0.8, x + s, s * 0.7, z + s * 0.8], COPING, { collide: false });
  const far = createKit();
  for (const [x0, x1, top] of steps)
    far.box([x0, 0, -0.12, x1, top, 0.12], CONCRETE, { lod: 2, collide: false });
  await publish("lot-wall-broken", near, far, {
    title: "Broken concrete garden wall (lot)",
    source: "art/blender/br/build_lot_walls.mjs",
    use: "World polish (2026-11-29): a house lot's concrete wall, its top knocked down in the middle (cover, jumped over; the low part stepped over)",
    class: "small",
    ring: "yard",
    size: [L, H, 0.3],
  });
}
