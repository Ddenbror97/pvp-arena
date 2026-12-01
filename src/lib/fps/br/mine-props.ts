import { MINE_SECTORS, MINE_TUNNELS, tunnelLine, type MineTunnel } from "./mine-layout";
import { MAIN_HALL_GALLERY } from "./mine-structures";

/**
 * Iron Peak Mines' furnishing (owner's spec §5): the machinery, the workshop's benches and
 * cabinets, the personnel rooms' lockers, the pumping station, the ventilation fans, the carts
 * on the rails, the fallen rock — the owner's Sketchfab downloads, processed by
 * art/blender/br/process_assets.mjs (art/br/assets/mine-kit.json: ids ipm-*), placed by the
 * tunnels' own geometry so they stand on the floor and against the walls the collision has.
 *
 * Gameplay module: the solid ones collide (a box round each: decorative detail does not catch
 * a body), the server and client prediction alike; mine-renderer.ts draws them all.
 */

export type MineProp = {
  model: string;
  x: number;
  y: number;
  z: number;
  /** Turn about +y (three.js rotation.y): the model's front (+z) faces (sin yaw, cos yaw). */
  yaw: number;
  /** Collides (a box round its turned footprint, a little inside it). */
  solid: boolean;
  sector: number;
};

/** The processed models' sizes (x, y, z m; pivot at the bottom centre, front +z). */
export const MINE_MODEL_SIZE: Record<string, [number, number, number]> = {
  "ipm-cart": [0.76, 0.68, 1.6],
  "ipm-trolley": [1.11, 1.5, 2.2],
  "ipm-cart-b": [0.99, 0.77, 1.5],
  "ipm-loco": [3.6, 2.4, 0.96],
  "ipm-rails-old": [4, 0.4, 2.81],
  "ipm-conveyor-b": [6, 1.81, 2.09],
  "ipm-winch": [3.2, 1.85, 1.61],
  "ipm-crane": [12, 5.54, 7.08],
  "ipm-jackhammer": [0.36, 0.95, 0.33],
  "ipm-compressor": [1.32, 2.03, 2.3],
  "ipm-booster-pump": [1.05, 1.01, 1.1],
  "ipm-motor-pump": [1.6, 1.13, 0.85],
  "ipm-fan": [3.4, 3.36, 2.22],
  "ipm-pipes": [6, 2.14, 4.37],
  "ipm-pipeline": [0.69, 0.57, 2],
  "ipm-valve": [1.2, 1.22, 0.61],
  "ipm-diesel": [1.81, 2.01, 2.4],
  "ipm-generator": [1.06, 1.78, 3.2],
  "ipm-transformer": [0.95, 1.9, 0.42],
  "ipm-panel": [1.21, 1.2, 1.24],
  "ipm-distribution": [0.54, 1.6, 3.2],
  "ipm-switchboard": [1.35, 1.8, 0.49],
  "ipm-fusebox": [0.46, 0.6, 0.61],
  "ipm-elecbox": [0.52, 1.6, 0.92],
  "ipm-scaffold-wood": [1.03, 2.5, 7.68],
  "ipm-scaffold": [6, 4.94, 0.65],
  "ipm-workbench": [0.62, 1.89, 2.2],
  "ipm-vice-bench": [1.8, 1.25, 1.12],
  "ipm-drawers": [0.98, 1, 0.56],
  "ipm-toolbox": [0.65, 1, 1.26],
  "ipm-shelving": [3, 3.28, 0.9],
  "ipm-shelf": [2.5, 1.8, 2.15],
  "ipm-locker-old": [2.85, 1.9, 0.9],
  "ipm-locker": [1.52, 1.9, 0.85],
  "ipm-chairs": [1.4, 0.66, 1.02],
  "ipm-phone": [0.34, 0.45, 0.12],
  "ipm-firstaid": [0.42, 0.18, 0.28],
  "ipm-helmet": [0.24, 0.12, 0.32],
  "ipm-hardhat": [0.21, 0.22, 0.32],
  "ipm-work-light": [1.04, 1.6, 2.29],
  "ipm-drums": [1.5, 0.9, 1.44],
  "ipm-barrel": [1.29, 0.9, 0.9],
  "ipm-crates": [0.8, 0.53, 0.56],
  "ipm-secure-crates": [1.29, 0.65, 1.3],
  "ipm-pallet": [1.2, 0.69, 1.09],
  "ipm-gas": [0.23, 1.2, 0.23],
  "ipm-cashbox": [0.4, 0.12, 0.21],
  "ipm-cave-rock": [2.56, 2.66, 5],
  "ipm-rock-layers": [8, 2.34, 1.48],
  "ipm-rock-wall": [2.57, 0.98, 5],
  "ipm-rubble": [2.94, 0.93, 3],
  "ipm-concrete-rubble": [1.56, 0.52, 1.7],
  "ipm-cracked-slab": [2.98, 0.25, 3.5],
  "ipm-planks": [3.9, 0.19, 2.5],
  "ipm-stalactite": [1.79, 2.4, 1.64],
  "ipm-rocks": [0.85, 0.72, 1.2],
  "ipm-bunker-door": [1.35, 2.2, 1.19],
  "ipm-gate": [2.8, 2.15, 0.63],
};

/** A point along a tunnel's centre line `s` m from its start (negative: from its end). */
function along(t: MineTunnel, s: number) {
  const line = tunnelLine(t);
  let total = 0;
  for (let i = 0; i < line.length - 1; i++)
    total += Math.hypot(line[i + 1]![0] - line[i]![0], line[i + 1]![1] - line[i]![1]);
  let want = s < 0 ? total + s : s;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!,
      b = line[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (want <= len || i === line.length - 2) {
      // (Past the last point: on along the last stretch, into a room's round end.)
      const f = len > 0 ? want / len : 0;
      return {
        x: a[0] + (b[0] - a[0]) * f,
        z: a[1] + (b[1] - a[1]) * f,
        floor: a[2] + (b[2] - a[2]) * f,
        w: a[3] + (b[3] - a[3]) * f,
        crown: a[4] + (b[4] - a[4]) * f,
        ux: len > 0 ? (b[0] - a[0]) / len : 1,
        uz: len > 0 ? (b[1] - a[1]) / len : 0,
      };
    }
    want -= len;
  }
  throw new Error(`mine-props: ${t.id} has no line`);
}

/** A point along a tunnel (by id) `s` m from its start (negative: from its end). */
export const mineAlong = (id: string, s: number) => along(tunnel(id), s);

const tunnel = (id: string) => {
  const t = MINE_TUNNELS.find((x) => x.id === id);
  if (!t) throw new Error(`mine-props: no tunnel ${id}`);
  return t;
};

type Place = {
  /** Along the tunnel (m; negative from its end). */
  s: number;
  /**
   * Across: a wall (-1 right, +1 left: the prop's back to it, facing in), or the line itself
   * (0, facing along it; `turn` adds to that).
   */
  side: -1 | 0 | 1;
  /** Extra offset in from the wall or off the line (m). */
  inset?: number;
  turn?: number;
  /** Over the floor (m): wall lamps, a phone. */
  up?: number;
  solid?: boolean;
};

function placeIn(
  out: MineProp[],
  ground: (x: number, z: number) => number,
  tunnelId: string,
  model: string,
  p: Place,
) {
  const t = tunnel(tunnelId);
  const a = along(t, p.s);
  const size = MINE_MODEL_SIZE[model];
  if (!size) throw new Error(`mine-props: no size for ${model}`);
  // The left normal of the line.
  const nx = -a.uz,
    nz = a.ux;
  let x = a.x,
    z = a.z,
    yaw: number;
  if (p.side === 0) {
    x += nx * (p.inset ?? 0);
    z += nz * (p.inset ?? 0);
    yaw = Math.atan2(a.ux, a.uz) + (p.turn ?? 0);
  } else {
    // Back to the wall: its depth (z) across, 0.25 m clear of the collision's wall.
    const off = a.w - 0.25 - size[2] / 2 - (p.inset ?? 0);
    x += nx * p.side * off;
    z += nz * p.side * off;
    yaw = Math.atan2(-nx * p.side, -nz * p.side) + (p.turn ?? 0);
  }
  out.push({
    model,
    x,
    // Out past a portal the ground is the terrain (the bore's floor runs on in the air there).
    y: Math.min(a.floor, ground(x, z)) + (p.up ?? 0),
    z,
    yaw,
    solid: p.solid ?? true,
    sector: MINE_SECTORS.indexOf(t.sector as (typeof MINE_SECTORS)[number]),
  });
}

let built: MineProp[] | null = null;

/** Every prop (`ground`: the terrain, for those out past a portal). */
export function mineProps(ground: (x: number, z: number) => number): MineProp[] {
  if (built) return built;
  const out: MineProp[] = [];
  const P = (id: string, model: string, p: Place) => placeIn(out, ground, id, model, p);
  // ---- The quarry portal: a cart run out on the rails, drums and crates by the mouth.
  P("t1-q", "ipm-cart", { s: 7, side: 0, solid: true });
  P("t1-q", "ipm-drums", { s: 4, side: 1, inset: -1.2 });
  // (Out on the quarry's floor, clear of the ramp up to the mouth: mine-structures.ts.)
  P("t1-q", "ipm-secure-crates", { s: 1.5, side: -1 });
  P("t1-q", "ipm-crates", { s: 3.1, side: -1, inset: 1.4 });
  P("t1-q", "ipm-work-light", { s: 30, side: 1, solid: false });
  // ---- The main rail tunnel: carts and a trolley left on the line, a few crates in bays.
  P("t1-east", "ipm-cart-b", { s: 140, side: 0 });
  P("t1-east", "ipm-crates", { s: 260, side: -1 });
  P("t1-mid", "ipm-trolley", { s: 60, side: 0 });
  P("t1-mid", "ipm-drums", { s: 205, side: 1 });
  P("t1-valley", "ipm-cart", { s: 120, side: 0, turn: 0.04 });
  P("t1-valley", "ipm-rails-old", { s: 210, side: 1, solid: false });
  P("t1-west", "ipm-cart-b", { s: 90, side: 0 });
  // The railway maintenance station (the alcove off T1).
  P("rail-station", "ipm-workbench", { s: 2, side: 1 });
  P("rail-station", "ipm-drawers", { s: 6, side: 1 });
  P("rail-station", "ipm-toolbox", { s: 9, side: 1 });
  P("rail-station", "ipm-locker", { s: 3, side: -1 });
  P("rail-station", "ipm-jackhammer", { s: 7, side: -1, solid: false });
  P("rail-station", "ipm-gas", { s: 9.5, side: -1 });
  P("rail-station", "ipm-phone", { s: 11, side: -1, up: 1.4, solid: false });
  // ---- The rail junction: the locomotive, crates, the line's power.
  P("junction", "ipm-loco", { s: 34, side: 1, inset: 0.6 });
  P("junction", "ipm-transformer", { s: 24, side: -1 });
  P("junction", "ipm-elecbox", { s: 27, side: -1 });
  P("junction", "ipm-secure-crates", { s: 40, side: -1 });
  P("junction", "ipm-crates", { s: 42, side: -1, inset: 1.5 });
  P("junction", "ipm-pallet", { s: 44, side: 1 });
  P("junction", "ipm-gas", { s: 30, side: 1 });
  // ---- The main hall: the gantry crane over the floor, a conveyor, the hoist, scaffolding.
  // (The south wall from s 16 to 36 has the stair and the gallery; T5 and the collapsed
  // crosscut leave it at s 20 and -10.)
  P("main-hall", "ipm-crane", { s: 20, side: 0, inset: 2, turn: Math.PI / 2, solid: false });
  P("main-hall", "ipm-conveyor-b", { s: 20, side: 1 });
  P("main-hall", "ipm-winch", { s: 6, side: 1, inset: 1 });
  P("main-hall", "ipm-scaffold", { s: 34, side: 1 });
  P("main-hall", "ipm-compressor", { s: 6, side: -1 });
  P("main-hall", "ipm-diesel", { s: 10.5, side: -1 });
  P("main-hall", "ipm-drums", { s: 40, side: 1, inset: 1 });
  // ---- The workshop: benches along the south wall, cabinets and lockers on the north.
  P("workshop", "ipm-workbench", { s: 8, side: -1 });
  P("workshop", "ipm-vice-bench", { s: 13, side: -1 });
  P("workshop", "ipm-workbench", { s: 18, side: -1 });
  P("workshop", "ipm-drawers", { s: 22, side: -1 });
  P("workshop", "ipm-toolbox", { s: 24.5, side: -1 });
  P("workshop", "ipm-shelving", { s: 9, side: 1 });
  P("workshop", "ipm-locker-old", { s: 15, side: 1 });
  P("workshop", "ipm-panel", { s: 20, side: 1 });
  P("workshop", "ipm-fusebox", { s: 22.5, side: 1, up: 1.3, solid: false });
  P("workshop", "ipm-compressor", { s: 28, side: 1 });
  P("workshop", "ipm-diesel", { s: 34, side: 1 });
  P("workshop", "ipm-gas", { s: 31, side: -1 });
  P("workshop", "ipm-drums", { s: 36, side: -1 });
  // ---- The flooded cave: the damaged pumping station on the dry side.
  P("flooded", "ipm-booster-pump", { s: 12, side: 1 });
  P("flooded", "ipm-motor-pump", { s: 16, side: 1 });
  P("flooded", "ipm-valve", { s: 20, side: 1 });
  P("flooded", "ipm-pipeline", { s: 24, side: 1, solid: false });
  P("flooded", "ipm-work-light", { s: 9, side: 1, inset: 1, solid: false });
  // ---- The ventilation and power station.
  P("ventilation", "ipm-fan", { s: 4, side: 1 });
  P("ventilation", "ipm-fan", { s: 4, side: -1 });
  P("ventilation", "ipm-generator", { s: 30, side: 1 });
  P("ventilation", "ipm-diesel", { s: 38, side: 1 });
  P("ventilation", "ipm-distribution", { s: 22, side: -1 });
  P("ventilation", "ipm-transformer", { s: 30, side: -1 });
  P("ventilation", "ipm-transformer", { s: 32, side: -1 });
  P("ventilation", "ipm-switchboard", { s: 36, side: -1 });
  P("ventilation", "ipm-elecbox", { s: 41, side: -1 });
  P("ventilation", "ipm-pipes", { s: 52, side: 1, solid: false });
  // ---- The personnel rooms and the store.
  P("personnel", "ipm-locker-old", { s: 3, side: 1 });
  P("personnel", "ipm-locker", { s: 7, side: 1 });
  P("personnel", "ipm-chairs", { s: 12, side: 0, solid: false });
  P("personnel", "ipm-shelf", { s: 4, side: -1 });
  P("personnel", "ipm-firstaid", { s: 10, side: -1, up: 1.3, solid: false });
  P("personnel", "ipm-phone", { s: 14, side: -1, up: 1.4, solid: false });
  P("personnel", "ipm-helmet", { s: 6, side: 1, inset: 0.9, solid: false });
  P("personnel", "ipm-hardhat", { s: 6.4, side: 1, inset: 1.0, solid: false });
  P("personnel", "ipm-cashbox", { s: 15, side: 1, solid: false });
  P("storage", "ipm-shelving", { s: 4, side: -1 });
  P("storage", "ipm-shelving", { s: 9, side: -1 });
  P("storage", "ipm-secure-crates", { s: 6, side: 1 });
  P("storage", "ipm-crates", { s: 9, side: 1 });
  P("storage", "ipm-barrel", { s: 12, side: 1 });
  P("storage", "ipm-pallet", { s: 15, side: 1 });
  // ---- The collapsed crosscut: fallen rock and broken timber round the crawl.
  P("collapsed", "ipm-rubble", { s: 145, side: 1, solid: false });
  P("collapsed", "ipm-planks", { s: 130, side: 0, inset: 0.4, turn: Math.PI / 2, solid: false });
  P("collapsed", "ipm-concrete-rubble", { s: 186, side: -1, solid: false });
  P("collapsed-deadend", "ipm-rubble", { s: -3, side: 0, solid: false });
  P("collapsed-deadend", "ipm-rock-wall", { s: -1, side: 0, turn: Math.PI / 2, solid: false });
  P("t1-deadend", "ipm-rubble", { s: -3, side: 0, solid: false });
  // ---- The upper mine: the old hoist, timber scaffolding, a cart, loose rock.
  P("upper-mine", "ipm-winch", { s: 50, side: 1 });
  P("upper-mine", "ipm-scaffold-wood", { s: 60, side: -1, turn: Math.PI / 2 });
  P("upper-mine", "ipm-cart", { s: 30, side: -1, inset: 1.5 });
  P("upper-mine", "ipm-rock-layers", { s: 18, side: 1, solid: false });
  P("upper-mine", "ipm-rocks", { s: 10, side: 0, inset: -4, solid: false });
  P("upper-mine", "ipm-work-light", { s: 40, side: 1, inset: 2, solid: false });
  // ---- The caves: stalactites and fallen rock.
  P("t4", "ipm-cave-rock", { s: 80, side: 1, solid: false });
  P("t4", "ipm-rocks", { s: 200, side: -1, solid: false });
  P("t6", "ipm-cave-rock", { s: 120, side: -1, solid: false });
  P("t6", "ipm-rocks", { s: 220, side: 1, solid: false });
  P("flooded", "ipm-rock-layers", { s: 60, side: -1, solid: false });
  // ---- Exit A outside: a cart run off the line.
  P("a-portal", "ipm-cart", { s: -6, side: 0, turn: 0.3 });
  // (No loose length of old rails beside the line: owner, 2026-12-01, "remove the lonely
  // different rail from this entrance".)
  built = out;
  return out;
}

/**
 * The solid props as collision boxes: each one's turned footprint's bounding box, drawn in by
 * 12 % (a body brushes the model's outline, never an invisible corner) and as tall as it is.
 */
export function minePropBoxes(ground: (x: number, z: number) => number): number[][] {
  const out: number[][] = [];
  for (const p of mineProps(ground)) {
    if (!p.solid) continue;
    const [sx, sy, sz] = MINE_MODEL_SIZE[p.model]!;
    const c = Math.abs(Math.cos(p.yaw)),
      s = Math.abs(Math.sin(p.yaw));
    const hx = ((sx * c + sz * s) / 2) * 0.88,
      hz = ((sx * s + sz * c) / 2) * 0.88;
    out.push([p.x - hx, p.y, p.z - hz, p.x + hx, p.y + sy, p.z + hz].map((v) => +v.toFixed(3)));
  }
  return out;
}

/** A loot spot in the mine (loot.ts mineCaches): `tier` 1 by the ways in … 3 deep inside. */
export type MineLootSpot = { x: number; y: number; z: number; tier: 1 | 2 | 3; room: string };

/**
 * Where the mine's loot can lie (owner's spec §9): the workshops and machinery rooms, the store
 * and the personnel rooms, the railway's maintenance station, the main hall's gallery, the side
 * passages and the caves, clear of the props (tests/br-mine.test.ts). By the portals the common
 * finds (tier 1), the better ones deeper in (tier 3: the main hall, the upper mine, the power
 * station, the dead ends).
 */
export function mineLootSpots(): MineLootSpot[] {
  const out: MineLootSpot[] = [];
  const S = (id: string, tier: 1 | 2 | 3, s: number, side: -1 | 0 | 1, inset = 0, room = id) => {
    const a = along(tunnel(id), s);
    const nx = -a.uz,
      nz = a.ux;
    const off = side === 0 ? inset : side * (a.w - 0.75 - inset);
    out.push({
      x: +(a.x + nx * off).toFixed(2),
      y: +a.floor.toFixed(2),
      z: +(a.z + nz * off).toFixed(2),
      tier,
      room,
    });
  };
  // ---- By the ways in.
  // (Past each portal's open cutting, under cover.)
  S("t1-q", 1, 48, 1);
  S("t1-q", 1, 52, -1);
  S("a-portal", 1, -40, 1, 0.3);
  S("a-portal", 1, -48, -1, 0.3);
  S("b-portal", 1, -22, 1);
  S("b-portal", 1, -34, -1);
  S("t11", 1, -14, 1);
  // ---- The main rail tunnel's bays and the railway maintenance station.
  S("t1-east", 1, 262, 1);
  S("t1-mid", 1, 206, -1);
  S("rail-station", 2, 4.5, 0, 0.8);
  S("rail-station", 2, 11, 0, -0.6);
  S("rail-station", 2, 15, 1);
  // ---- The junction and the maintenance way.
  S("junction", 2, 18, 1);
  S("junction", 2, 36, -1, 1.2);
  S("junction", 2, 50, -1);
  S("maintenance", 2, 160, 1, 0.2);
  S("maintenance", 2, -10, -1, 0.2);
  // ---- Side passages (the dead ends) and the crawl.
  S("t1-deadend", 3, -7, 1, 0.2);
  S("t1-deadend", 2, 30, -1, 0.2);
  S("collapsed", 3, 100, 1, 0.2);
  S("collapsed", 2, 170, -1, 0.2);
  S("collapsed-deadend", 3, -7, 0);
  // ---- The workshop.
  S("workshop", 2, 4.5, 0, 1.5);
  S("workshop", 2, 11, 1);
  S("workshop", 3, 26.5, -1);
  S("workshop", 2, 31.5, 1, 0.8);
  S("workshop", 2, 41, 0, -1.5);
  // ---- The store and the personnel rooms.
  S("storage", 2, 3, 1);
  S("storage", 3, 13.5, -1);
  S("storage", 2, 19, 0);
  S("personnel", 2, 9, -1);
  S("personnel", 2, 19, 0, 0.6);
  S("personnel", 2, 22.5, 1);
  // ---- The caves (none in the flooded cave: its floor is under the water).
  S("t4", 2, 60, -1, 0.2);
  S("t4", 2, 140, 1, 0.2);
  S("t4", 3, 300, -1, 0.2);
  S("t6", 2, 170, -1, 0.2);
  S("t6", 2, 60, 1, 0.2);
  // ---- The rail tunnels between (T2, T3) and the drifts.
  S("t2", 1, 320, 1);
  S("t3", 1, 160, -1);
  S("t5", 2, 120, 1, 0.2);
  S("t8", 2, 130, -1, 0.2);
  S("t10", 2, 250, 1, 0.2);
  // ---- The main hall: the floor and the gallery.
  S("main-hall", 3, 26, 0, -5);
  S("main-hall", 3, 44, -1, 1);
  S("main-hall", 2, 0, 0, 6);
  out.push({ x: 338, y: MAIN_HALL_GALLERY, z: -3797, tier: 3, room: "main-hall gallery" });
  out.push({ x: 305, y: MAIN_HALL_GALLERY, z: -3806, tier: 3, room: "main-hall gallery" });
  // ---- The upper mine.
  S("upper-mine", 3, 24, 1);
  S("upper-mine", 3, 44, -1);
  S("upper-mine", 2, 68, 0, 2);
  S("upper-mine", 2, 6, 0, -2);
  // ---- The ventilation and power station.
  S("ventilation", 3, 14, 0, 1.5);
  S("ventilation", 3, 46, -1);
  S("ventilation", 2, 26, 1);
  S("ventilation", 2, 58, 0, -2);
  // ---- Along the tunnels themselves (owner, 2026-12-01: "increase the loot in the tunnels …
  // should be a good loot location"): a find every 70 m or so down the rail tunnels (the
  // warehouse class), every 40–55 m in the drifts, inclines and caves (the city class), on
  // alternate sides, 8 m or more from the spots above, clear of the props, on the floor, well
  // under cover (none in the flooded cave or a portal's tunnel).
  S("t1-east", 1, 35, 1, 0.2);
  S("t1-east", 1, 105, -1, 0.2);
  S("t1-east", 1, 175, 1, 0.2);
  S("t1-east", 1, 245, -1, 0.2);
  S("t1-east", 1, 315, 1, 0.2);
  S("t1-east", 1, 385, -1, 0.2);
  S("t1-mid", 1, 35, 1, 0.2);
  S("t1-mid", 1, 105, -1, 0.2);
  S("t1-mid", 1, 175, 1, 0.2);
  S("t1-mid", 1, 245, -1, 0.2);
  S("t1-mid", 1, 315, 1, 0.2);
  S("t1-valley", 1, 35, 1, 0.2);
  S("t1-valley", 1, 105, -1, 0.2);
  S("t1-valley", 1, 175, 1, 0.2);
  S("t1-valley", 1, 245, -1, 0.2);
  S("t1-valley", 1, 315, 1, 0.2);
  S("t1-valley", 1, 385, -1, 0.2);
  S("t1-west", 1, 35, 1, 0.2);
  S("t1-west", 1, 105, -1, 0.2);
  S("t1-west", 1, 175, 1, 0.2);
  S("t1-west", 1, 245, -1, 0.2);
  S("t1-deadend", 2, 20, 1, 0.2);
  S("maintenance", 2, 20, 1, 0.2);
  S("maintenance", 2, 60, -1, 0.2);
  S("maintenance", 2, 100, 1, 0.2);
  S("maintenance", 2, 140, -1, 0.2);
  S("maintenance", 2, 180, 1, 0.2);
  S("maintenance", 2, 220, -1, 0.2);
  S("maintenance", 2, 260, 1, 0.2);
  S("maintenance", 2, 300, -1, 0.2);
  S("t2", 1, 35, 1, 0.2);
  S("t2", 1, 105, -1, 0.2);
  S("t2", 1, 175, 1, 0.2);
  S("t2", 1, 245, -1, 0.2);
  S("t2", 1, 311, 1, 0.2);
  S("t2", 1, 385, -1, 0.2);
  S("t2", 1, 455, 1, 0.2);
  S("t2", 1, 525, -1, 0.2);
  S("t2", 1, 595, 1, 0.2);
  S("t3", 1, 35, 1, 0.2);
  S("t3", 1, 105, -1, 0.2);
  S("t3", 1, 175, 1, 0.2);
  S("t3", 1, 245, -1, 0.2);
  S("t3", 1, 315, 1, 0.2);
  S("t4", 2, 23, 1, 0.2);
  S("t4", 2, 72, -1, 0.2);
  S("t4", 2, 113, 1, 0.2);
  S("t4", 2, 158, -1, 0.2);
  S("t4", 2, 203, 1, 0.2);
  S("t4", 2, 248, -1, 0.2);
  S("t4", 2, 293, 1, 0.2);
  S("t4", 2, 338, -1, 0.2);
  S("t4", 2, 383, 1, 0.2);
  S("t4", 2, 428, -1, 0.2);
  S("t5", 2, 20, 1, 0.2);
  S("t5", 2, 60, -1, 0.2);
  S("t5", 2, 100, 1, 0.2);
  S("t5", 2, 140, -1, 0.2);
  S("t5", 2, 180, 1, 0.2);
  S("t5", 2, 220, -1, 0.2);
  S("collapsed", 2, 20, 1, 0.2);
  S("collapsed", 2, 60, -1, 0.2);
  S("collapsed", 2, 108, 1, 0.2);
  S("collapsed", 2, 140, -1, 0.2);
  S("collapsed", 2, 180, 1, 0.2);
  S("collapsed", 2, 220, -1, 0.2);
  S("collapsed", 2, 260, 1, 0.2);
  S("collapsed", 2, 300, -1, 0.2);
  S("collapsed-deadend", 2, 20, 1, 0.2);
  S("t6", 2, 23, 1, 0.2);
  S("t6", 2, 68, -1, 0.2);
  S("t6", 2, 113, 1, 0.2);
  S("t6", 2, 158, -1, 0.2);
  S("t6", 2, 203, 1, 0.2);
  S("t6", 2, 248, -1, 0.2);
  S("t7", 2, 28, 1, 0.2);
  S("t7", 2, 83, -1, 0.2);
  S("t7", 2, 138, 1, 0.2);
  S("t7", 2, 193, -1, 0.2);
  S("t7", 2, 248, 1, 0.2);
  S("t7", 2, 303, -1, 0.2);
  S("t7", 2, 358, 1, 0.2);
  S("t8", 2, 20, 1, 0.2);
  S("t8", 2, 60, -1, 0.2);
  S("t8", 2, 100, 1, 0.2);
  S("t8", 2, 140, -1, 0.2);
  S("t8", 2, 180, 1, 0.2);
  S("t8", 2, 220, -1, 0.2);
  S("t9", 2, 28, 1, 0.2);
  S("t9", 2, 83, -1, 0.2);
  S("t9", 2, 138, 1, 0.2);
  S("t9", 2, 193, -1, 0.2);
  S("t9", 2, 248, 1, 0.2);
  S("t10", 2, 20, 1, 0.2);
  S("t10", 2, 60, -1, 0.2);
  S("t10", 2, 100, 1, 0.2);
  S("t10", 2, 140, -1, 0.2);
  S("t10", 2, 180, 1, 0.2);
  S("t10", 2, 220, -1, 0.2);
  S("t10", 2, 260, 1, 0.2);
  S("t10", 2, 300, -1, 0.2);
  S("t11", 2, 20, 1, 0.2);
  S("t11", 2, 60, -1, 0.2);
  S("t11", 2, 100, 1, 0.2);
  S("t11", 2, 140, -1, 0.2);
  S("t11", 2, 180, 1, 0.2);
  S("t11", 2, 220, -1, 0.2);
  return out;
}
