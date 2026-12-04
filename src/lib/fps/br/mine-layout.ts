import { buildMineVoids, type MineVoids, type VoidSegment } from "./mine";

/**
 * Iron Peak Mines: the layout (owner's spec, 2026-11-30; plan in the project doc
 * claude/iron-peak-mines-plan-2026-11-30.md). One entrance in Redstone Quarry's west wall,
 * three on the Iron Peaks face toward the Pine Ridge pool (lake-1), and between them two
 * levels of rail tunnels, drifts, natural caves and chambers under the mountain.
 *
 *   L1 (floors 86–108): the main rail tunnel from the quarry (T1) to the rail junction, the
 *     main hall's floor, the flooded cave, the workshop, the collapsed crosscut, exit B.
 *   L2 (floors 114–143): the main hall's gallery, the upper mine, the ventilation and power
 *     station, the personnel rooms, exit A (by the rail incline), exit C (by the service shaft).
 *
 * A tunnel is a list of control points [x, z, floor, half width, crown height, wall height];
 * smooth ones are a Catmull-Rom curve through them, cut into segments of at most SEG_M (the
 * floor, width and heights by length between the points). Every coordinate here was checked
 * against the heightfield: tests/br-mine.test.ts keeps every void under the terrain by its
 * cover (but at the portals) and every route walkable.
 *
 * Gameplay module (no rendering state): the voids are the collision the server and client
 * prediction share; the renderer builds its rock from the same list.
 */

/** [x, z, floor, half width, crown height over the floor, wall height over the floor]. */
export type MinePoint = [number, number, number, number, number, number];

export type MineTunnelKind = "rail" | "drift" | "cave" | "chamber" | "shaft" | "incline";

export type MineTunnel = {
  id: string;
  kind: MineTunnelKind;
  /** Visibility sector (MINE_SECTORS). */
  sector: string;
  pts: MinePoint[];
  /** Straight segments between the points (chambers, shafts) instead of a curve. */
  straight?: boolean;
};

/** Longest segment of a curved tunnel (m). */
const SEG_M = 4;
/** Exit C's deck and headhouse floor (m): 88 risers of 0.2 m over the shaft's foot at 143 m. */
export const C_DECK = 160.6;
/**
 * Exit C's headhouse (mine-structures.ts serviceShaft): its inside's half width and its walls'
 * thickness (m); and the half width of the strips that square the room under it ("c-house-*":
 * deep enough that the round room and the strips leave none of the square uncovered, the
 * corners' tips inside the walls).
 */
export const C_HOUSE = 4.6;
export const C_HOUSE_WALL = 0.3;
const C_STRIP = 0.85;
/**
 * The room's floor, 10 cm under the house's (its slab stands on it): the terrain keeps the
 * ground within 4 cm over a void's floor (terrain.ts mineHole), which at the deck's level drew
 * the slope's grass as lines across the house's floor. Its roof stays at the slab's underside.
 */
const C_HOUSE_FLOOR = C_DECK - 0.1;

/** The visibility sectors, in order (their index is the segment's sector number). */
export const MINE_SECTORS = [
  "q-portal",
  "t1-east",
  "t1-mid",
  "t1-valley",
  "t1-west",
  "junction",
  "maintenance",
  "t2",
  "main-hall",
  "t3",
  "flooded",
  "t4",
  "workshop",
  "t5",
  "collapsed",
  "t6",
  "b-portal",
  "t7",
  "upper-mine",
  "t8",
  "t9",
  "a-portal",
  "t10",
  "personnel",
  "ventilation",
  "t11",
  "c-shaft",
  "old-shaft",
] as const;
export type MineSector = (typeof MINE_SECTORS)[number];

// Cross-sections: rail tunnel, branch rail, drift, incline, cave (cave widths vary per point).
const T1 = [3.6, 6.4, 3.8] as const;
const T2W = [3.2, 6, 3.6] as const;
const DRIFT = [1.8, 4, 2.7] as const;
const INCLINE = [2.3, 4.6, 3] as const;
const PORTAL_A = [3, 5.6, 3.4] as const;
const p = (x: number, z: number, y: number, s: readonly [number, number, number]): MinePoint => [
  x,
  z,
  y,
  s[0],
  s[1],
  s[2],
];

export const MINE_TUNNELS: MineTunnel[] = [
  // ---- L1: the main rail tunnel, quarry → rail junction (≈ 1.7 km of S-curves) ----
  {
    id: "t1-q",
    kind: "rail",
    sector: "q-portal",
    pts: [
      p(2630, -3524, 90, T1),
      p(2600, -3525, 90, T1),
      p(2560, -3530, 89.9, T1),
      p(2500, -3548, 89.7, T1),
    ],
  },
  {
    id: "t1-east",
    kind: "rail",
    sector: "t1-east",
    pts: [
      p(2500, -3548, 89.7, T1),
      p(2420, -3580, 89.4, T1),
      p(2330, -3618, 89, T1),
      p(2240, -3640, 88.6, T1),
      p(2150, -3634, 88.2, T1),
      p(2060, -3605, 87.8, T1),
    ],
  },
  {
    id: "t1-mid",
    kind: "rail",
    sector: "t1-mid",
    pts: [
      p(2060, -3605, 87.8, T1),
      p(1975, -3592, 87.5, T1),
      p(1890, -3606, 87.2, T1),
      p(1800, -3645, 86.9, T1),
      p(1710, -3680, 86.6, T1),
    ],
  },
  {
    id: "t1-valley",
    kind: "rail",
    sector: "t1-valley",
    pts: [
      p(1710, -3680, 86.6, T1),
      p(1620, -3688, 86.3, T1),
      p(1530, -3672, 86, T1),
      p(1440, -3652, 86.2, T1),
      p(1355, -3662, 87, T1),
      p(1275, -3696, 88.4, T1),
    ],
  },
  {
    id: "t1-west",
    kind: "rail",
    sector: "t1-west",
    pts: [
      p(1275, -3696, 88.4, T1),
      // (Level where the maintenance way branches off.)
      p(1267.5, -3698.8, 88.4, T1),
      p(1195, -3726, 90, T1),
      p(1110, -3734, 92, T1),
      p(1040, -3718, 94.2, T1),
      // (Level with the junction's floor from its round end on: a ledge at its edge else.)
      p(1024, -3711, 95, T1),
      p(1005, -3708, 95, T1),
    ],
  },
  // The railway maintenance station: an alcove off T1's south side.
  {
    id: "rail-station",
    kind: "chamber",
    sector: "t1-mid",
    straight: true,
    pts: [
      [1892, -3602, 87.2, 4.5, 4.6, 3.2],
      [1897, -3584, 87.2, 4.5, 4.6, 3.2],
    ],
  },
  // A collapsed side drift (dead end) north of T1.
  {
    id: "t1-deadend",
    kind: "drift",
    sector: "t1-east",
    pts: [p(2150, -3636, 88.2, DRIFT), p(2157, -3662, 88.4, DRIFT), p(2170, -3690, 88.8, DRIFT)],
  },
  // ---- The rail junction ----
  {
    id: "junction",
    kind: "chamber",
    sector: "junction",
    straight: true,
    pts: [
      [1012, -3708, 95, 9, 10, 6],
      [955, -3700, 95, 9, 10, 6],
    ],
  },
  // The maintenance drift: the concealed way round T1's last stretch into the junction.
  {
    id: "maintenance",
    kind: "drift",
    sector: "maintenance",
    pts: [
      [1272, -3700, 88.4, 1.5, 3.4, 2.4],
      [1267, -3706.3, 88.4, 1.5, 3.4, 2.4],
      [1240, -3740, 89.5, 1.5, 3.4, 2.4],
      [1180, -3772, 91, 1.5, 3.4, 2.4],
      [1110, -3786, 92.6, 1.5, 3.4, 2.4],
      [1050, -3770, 94, 1.5, 3.4, 2.4],
      [1015, -3735, 95, 1.5, 3.4, 2.4],
      [1000, -3714, 95, 1.5, 3.4, 2.4],
    ],
  },
  // ---- T2: rail on to the main hall ----
  {
    id: "t2",
    kind: "rail",
    sector: "t2",
    pts: [
      p(960, -3702, 95, T2W),
      p(942, -3708, 95, T2W),
      p(900, -3722, 95.6, T2W),
      p(830, -3752, 96.4, T2W),
      p(750, -3778, 97.2, T2W),
      p(665, -3792, 98, T2W),
      p(575, -3800, 98.8, T2W),
      p(490, -3806, 99.5, T2W),
      p(405, -3810, 100, T2W),
      p(372, -3810, 100, T2W),
      p(345, -3810, 100, T2W),
    ],
  },
  // ---- The main hall: the central excavation chamber (70 × 30 m, 30 m to the crown) ----
  {
    id: "main-hall",
    kind: "chamber",
    sector: "main-hall",
    straight: true,
    pts: [
      [350, -3810, 100, 15, 30, 20],
      [310, -3810, 100, 15, 30, 20],
    ],
  },
  // ---- T3: the rail spur south to the flooded cave ----
  {
    id: "t3",
    kind: "rail",
    sector: "t3",
    pts: [
      [1000, -3700, 95, 2.2, 4.6, 3],
      [1018, -3660, 94.6, 2.2, 4.6, 3],
      [1010, -3610, 94, 2.2, 4.6, 3],
      [975, -3570, 93.4, 2.2, 4.6, 3],
      [915, -3540, 92.8, 2.2, 4.6, 3],
      [850, -3528, 92.4, 2.2, 4.6, 3],
      [805, -3527, 92.2, 2.4, 5, 3],
    ],
  },
  // ---- The flooded cave (water over its low middle; a dry ledge along it) ----
  {
    id: "flooded",
    kind: "cave",
    sector: "flooded",
    pts: [
      [808, -3527, 92.2, 3, 5.5, 2.4],
      [780, -3532, 91.9, 6, 8, 3],
      [745, -3543, 91.6, 8, 9, 3.4],
      [700, -3566, 91.4, 9, 10, 3.6],
      [662, -3598, 91.7, 6.5, 8, 3],
      [635, -3614, 92, 4.5, 6.5, 2.6],
      [612, -3622, 92, 3.5, 5, 2.4],
    ],
  },
  // ---- T4: the natural cave branch, flooded cave → workshop ----
  {
    id: "t4",
    kind: "cave",
    sector: "t4",
    pts: [
      [612, -3622, 92, 2.6, 4.2, 1.9],
      [603, -3618, 92, 2.5, 4.1, 1.9],
      [575, -3605, 93.2, 2.2, 3.8, 1.8],
      [520, -3584, 94.8, 3.2, 5, 2.2],
      [455, -3572, 96.8, 2.4, 4, 1.9],
      [385, -3578, 99.2, 2, 3.6, 1.7],
      [315, -3590, 101.6, 3, 4.6, 2.1],
      [245, -3600, 104.2, 2.3, 4, 1.9],
      [185, -3606, 106.9, 2.6, 4.2, 2],
      [162, -3607, 108, 2.7, 4.3, 2.1],
      [152, -3608, 108, 2.8, 4.4, 2.2],
    ],
  },
  // ---- The workshop (60 × 14 m) ----
  {
    id: "workshop",
    kind: "chamber",
    sector: "workshop",
    straight: true,
    pts: [
      [150, -3608, 108, 7, 7.5, 5],
      [104, -3613, 108, 7, 7.5, 5],
    ],
  },
  // ---- T5: the L1 crosscut main hall → workshop ----
  {
    id: "t5",
    kind: "drift",
    sector: "t5",
    pts: [
      p(330, -3797, 100, DRIFT),
      p(325.5, -3791.5, 100, DRIFT),
      p(300, -3760, 101, DRIFT),
      p(255, -3705, 103, DRIFT),
      p(205, -3655, 105.6, DRIFT),
      p(160, -3618, 108, DRIFT),
    ],
  },
  // ---- The collapsed section: the old crosscut main hall → flooded cave (a crawl through the
  // fall in its middle), and a blocked side drift ----
  {
    id: "collapsed",
    kind: "drift",
    sector: "collapsed",
    pts: [
      [360, -3797, 100, 1.8, 4, 2.7],
      [430, -3766, 99.2, 1.8, 3.8, 2.6],
      [475, -3738, 98.4, 1.9, 3.4, 2.2],
      [500, -3722, 97.6, 1.6, 1.55, 1.3],
      [515, -3712, 97.1, 1.6, 1.55, 1.3],
      [540, -3694, 96.3, 2, 3.6, 2.4],
      [560, -3676, 95.4, 1.8, 3.8, 2.6],
      [600, -3640, 92.9, 1.8, 3.8, 2.6],
      [607.5, -3632, 92, 1.9, 3.9, 2.6],
      [614, -3622, 92, 2, 4, 2.6],
    ],
  },
  {
    id: "collapsed-deadend",
    kind: "drift",
    sector: "collapsed",
    pts: [
      [430, -3766, 99.2, 1.6, 3.4, 2.4],
      // (Level with T2 where it crosses it: a ledge along T2's sides else.)
      [441, -3794, 99.75, 1.6, 3.4, 2.4],
      [447, -3812, 99.75, 1.6, 3.3, 2.3],
      [452, -3828, 99.75, 1.6, 3, 2.2],
    ],
  },
  // ---- T6: the natural cave from the workshop out to exit B ----
  {
    id: "t6",
    kind: "cave",
    sector: "t6",
    pts: [
      [104, -3613, 108, 2.6, 4.2, 2],
      [62, -3588, 108, 2.4, 4, 1.9],
      [12, -3556, 107.8, 3, 4.6, 2.1],
      [-48, -3530, 107.5, 2.3, 3.9, 1.8],
      [-110, -3510, 107.2, 2.6, 4.2, 2],
      [-165, -3492, 107, 2.2, 3.8, 1.8],
    ],
  },
  {
    id: "b-portal",
    kind: "cave",
    sector: "b-portal",
    pts: [
      [-165, -3492, 107, 2.2, 3.8, 1.8],
      [-205, -3476, 107, 2, 3.7, 1.8],
      [-230, -3462, 107, 1.9, 3.8, 1.9],
      [-242, -3451, 107, 1.9, 3.8, 1.9],
    ],
  },
  // ---- L2: T7, the incline from the junction up to the upper mine ----
  {
    id: "t7",
    kind: "incline",
    sector: "t7",
    pts: [
      p(958, -3698, 95, INCLINE),
      p(943, -3693, 95, INCLINE),
      p(925, -3686, 96.6, INCLINE),
      p(880, -3672, 102.4, INCLINE),
      p(810, -3650, 108.6, INCLINE),
      p(735, -3640, 115.4, INCLINE),
      p(670, -3640, 123.2, INCLINE),
      p(625, -3636, 128.6, INCLINE),
      // (Level with the upper mine's floor from its round end on.)
      p(614, -3633, 130, INCLINE),
      p(598, -3630, 130, INCLINE),
    ],
  },
  // ---- The upper mine (an old stope: 81 × 16 m) ----
  {
    id: "upper-mine",
    kind: "chamber",
    sector: "upper-mine",
    straight: true,
    pts: [
      [603, -3626, 130, 8, 9, 5.5],
      [535, -3645, 130, 8, 9, 5.5],
    ],
  },
  // The old shaft from the flooded cave up into the upper mine (a ladder).
  {
    id: "old-shaft",
    kind: "shaft",
    sector: "old-shaft",
    straight: true,
    pts: [
      [607, -3623, 92, 1.8, 41, 41],
      [607, -3623, 92, 1.8, 41, 41],
    ],
  },
  // ---- T8: the main hall's gallery up to the upper mine ----
  {
    id: "t8",
    kind: "drift",
    sector: "t8",
    pts: [
      p(346, -3797, 114, DRIFT),
      p(372, -3791, 114.4, DRIFT),
      p(410, -3784, 115.5, DRIFT),
      p(460, -3755, 118, DRIFT),
      p(500, -3712, 122.6, DRIFT),
      p(528, -3672, 127.6, DRIFT),
      p(537, -3660, 130, DRIFT),
      p(545, -3648, 130, DRIFT),
    ],
  },
  // ---- T9: exit A's rail incline from the upper mine to the main mountain portal ----
  {
    id: "t9",
    kind: "incline",
    sector: "t9",
    pts: [
      p(545, -3645, 130, PORTAL_A),
      p(524, -3643, 130, PORTAL_A),
      p(515, -3642, 130.2, PORTAL_A),
      p(462, -3628, 130.6, PORTAL_A),
      p(405, -3602, 131, PORTAL_A),
      p(352, -3568, 131, PORTAL_A),
      p(318, -3525, 130.4, PORTAL_A),
    ],
  },
  {
    id: "a-portal",
    kind: "rail",
    sector: "a-portal",
    pts: [
      p(318, -3525, 130.4, PORTAL_A),
      p(303, -3480, 129.6, PORTAL_A),
      p(300, -3446, 129, PORTAL_A),
      p(300, -3428, 129, PORTAL_A),
    ],
  },
  // ---- T10: the gallery's west end to the ventilation and power station ----
  {
    id: "t10",
    kind: "drift",
    sector: "t10",
    pts: [
      p(298, -3808, 114, DRIFT),
      p(262, -3800, 115, DRIFT),
      p(210, -3780, 118, DRIFT),
      // (Level across the stores' and the personnel room's mouths: their floors meet it flush.)
      p(181, -3769.4, 120.6, DRIFT),
      p(168, -3764.6, 120.6, DRIFT),
      p(155, -3759.8, 122, DRIFT),
      p(141, -3755.3, 122, DRIFT),
      p(90, -3740, 126.5, DRIFT),
      p(30, -3730, 133, DRIFT),
      // (At the ventilation room's floor where it meets the room's round end, and level on into
      // it: still climbing inside the room, it left a trench in the room's floor up to 1 m deep,
      // mine collision audit 2026-11-30.)
      p(-21.5, -3723.1, 140, DRIFT),
      p(-30, -3722, 140, DRIFT),
    ],
  },
  // The personnel and storage rooms off T10.
  {
    id: "personnel",
    kind: "chamber",
    sector: "personnel",
    straight: true,
    pts: [
      [150, -3756, 122, 3.2, 3.6, 2.8],
      [141, -3732, 122, 3.2, 3.6, 2.8],
    ],
  },
  {
    id: "storage",
    kind: "chamber",
    sector: "personnel",
    straight: true,
    pts: [
      [172, -3768, 120.6, 3, 3.5, 2.7],
      [180, -3790, 120.6, 3, 3.5, 2.7],
    ],
  },
  // ---- The ventilation and power station (70 × 15 m) ----
  {
    id: "ventilation",
    kind: "chamber",
    sector: "ventilation",
    straight: true,
    pts: [
      [-30, -3722, 140, 7.5, 10, 6.5],
      [-85, -3716, 140, 7.5, 10, 6.5],
    ],
  },
  // ---- T11: on to the service shaft of exit C ----
  {
    id: "t11",
    kind: "drift",
    sector: "t11",
    pts: [
      p(-85, -3716, 140, DRIFT),
      p(-140, -3696, 140.6, DRIFT),
      p(-200, -3672, 141.4, DRIFT),
      p(-260, -3646, 142.2, DRIFT),
      p(-305, -3624, 143, DRIFT),
      p(-330, -3615, 143, DRIFT),
    ],
  },
  // Exit C's service shaft (steel stairs to the headhouse on the slope).
  {
    id: "c-shaft",
    kind: "shaft",
    sector: "c-shaft",
    straight: true,
    pts: [
      [-330, -3615, 143, 3.2, 26, 26],
      [-330, -3615, 143, 3.2, 26, 26],
    ],
  },
  // Exit C's headhouse inside: a room the size of the house at its deck (mine-structures.ts
  // serviceShaft: 88 risers up from 143 m), so the slope's ground stops at its walls instead of
  // rising through it as a mound (owner, 2026-12-01: the dome over the shaft).
  {
    id: "c-house",
    kind: "shaft",
    sector: "c-shaft",
    straight: true,
    pts: [
      [-330, -3615, C_HOUSE_FLOOR, C_HOUSE, 3.7, 3.65],
      [-330, -3615, C_HOUSE_FLOOR, C_HOUSE, 3.7, 3.65],
    ],
  },
  // And the room's corners: the house is square and the room round, so between them the rock
  // and the slope's grass stood inside the walls, under diagonal fillers that showed their
  // edges (owner, 2026-12-04: "poor ux inside the hutt for this cave exit"). A strip along each
  // wall, into its thickness, makes the room the house's square (but for a tip of each corner,
  // inside the walls): rock, ground and the walkable room end at the walls.
  ...(
    [
      ["c-house-n", -1, 0],
      ["c-house-s", 1, 0],
      ["c-house-w", 0, -1],
      ["c-house-e", 0, 1],
    ] as const
  ).map(([id, sz, sx]): MineTunnel => {
    const c = C_HOUSE + C_HOUSE_WALL - C_STRIP;
    const [x, z] = [-330 + sx * c, -3615 + sz * c];
    const [dx, dz] = [sz !== 0 ? c : 0, sx !== 0 ? c : 0];
    return {
      id,
      kind: "shaft",
      sector: "c-shaft",
      straight: true,
      pts: [
        [x - dx, z - dz, C_HOUSE_FLOOR, C_STRIP, 3.7, 3.65],
        [x + dx, z + dz, C_HOUSE_FLOOR, C_STRIP, 3.7, 3.65],
      ],
    };
  }),
];

/** The four ways in (exactly one at the quarry). `dir` points into the mountain. */
export type MinePortal = {
  id: "Q" | "A" | "B" | "C";
  name: string;
  /** The mouth (where the floor meets the terrain) or, for C, the shaft's collar. */
  x: number;
  z: number;
  floor: number;
  dir: [number, number];
  width: number;
  height: number;
};

export const MINE_PORTALS: MinePortal[] = [
  {
    id: "Q",
    name: "Redstone Quarry portal",
    x: 2612,
    z: -3525,
    floor: 90,
    dir: [-1, 0],
    width: 7.2,
    height: 6.4,
  },
  {
    id: "A",
    name: "Exit A — main portal",
    x: 300,
    z: -3446,
    floor: 129,
    dir: [0, -1],
    width: 6,
    height: 5.6,
  },
  {
    id: "B",
    name: "Exit B — mountain cave",
    x: -230,
    z: -3462,
    floor: 107,
    dir: [0.86, -0.51],
    width: 3.8,
    height: 3.8,
  },
  {
    id: "C",
    name: "Exit C — service shaft",
    x: -330,
    z: -3615,
    floor: 143,
    dir: [0, 0],
    width: 6.4,
    height: 26,
  },
];

/** Catmull-Rom (centripetal enough for these gentle curves: uniform) at u in [0, 1]. */
function catmull(a: number, b: number, c: number, d: number, u: number) {
  const u2 = u * u,
    u3 = u2 * u;
  return (
    0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3)
  );
}

/**
 * A tunnel's centre line as points every ≤ SEG_M (curved) or its control points (straight),
 * each with its floor, half width, crown and wall heights.
 */
export function tunnelLine(t: MineTunnel): MinePoint[] {
  const pts = t.pts;
  if (t.straight || pts.length < 3) return pts.map((q) => [...q] as MinePoint);
  const out: MinePoint[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)]!,
      b = pts[i]!,
      c = pts[i + 1]!,
      d = pts[Math.min(pts.length - 1, i + 2)]!;
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / SEG_M));
    for (let k = 0; k < n; k++) {
      const u = k / n;
      // Floor and section linear between control points; the plan a curve through them.
      out.push([
        catmull(a[0], b[0], c[0], d[0], u),
        catmull(a[1], b[1], c[1], d[1], u),
        b[2] + (c[2] - b[2]) * u,
        b[3] + (c[3] - b[3]) * u,
        b[4] + (c[4] - b[4]) * u,
        b[5] + (c[5] - b[5]) * u,
      ]);
    }
  }
  out.push([...pts[pts.length - 1]!] as MinePoint);
  return out;
}

/** Every tunnel as void segments (sector numbers from MINE_SECTORS). */
export function mineSegments(tunnels: MineTunnel[] = MINE_TUNNELS): VoidSegment[] {
  const out: VoidSegment[] = [];
  for (const t of tunnels) {
    const sector = MINE_SECTORS.indexOf(t.sector as MineSector);
    if (sector < 0) throw new Error(`mine: unknown sector ${t.sector}`);
    const line = tunnelLine(t);
    // Each segment's floor slope (rise per metre on the plan) and direction, for its
    // neighbours' caps.
    const slope = (i: number) => {
      const a = line[i]!,
        b = line[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return len > 1e-9 ? (b[2] - a[2]) / len : 0;
    };
    const dir = (i: number): [number, number] => {
      const a = line[i]!,
        b = line[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return len > 1e-9 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [0, 0];
    };
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!,
        b = line[i + 1]!;
      out.push({
        ...(i > 0 ? { sa: slope(i - 1), pa: dir(i - 1) } : {}),
        ...(i < line.length - 2 ? { sb: slope(i + 1), nb: dir(i + 1) } : {}),
        ax: a[0],
        az: a[1],
        bx: b[0],
        bz: b[1],
        ya: a[2],
        yb: b[2],
        wa: a[3],
        wb: b[3],
        ha: a[4],
        hb: b[4],
        ka: a[5],
        kb: b[5],
        sector,
      });
    }
  }
  return out;
}

let built: MineVoids | null = null;
/** The island's mine voids (built once; every StaticWorld shares them: they never change). */
export function islandMine(): MineVoids {
  return (built ??= buildMineVoids(mineSegments()));
}

/** Tree-free circles (x, z, r) round the portals (vegetation clearings). */
export function mineClearings(): Array<[number, number, number]> {
  return MINE_PORTALS.map((p) =>
    p.id === "C" ? [p.x, p.z, 9] : [p.x + p.dir[0] * 6, p.z + p.dir[1] * 6, 15],
  );
}
