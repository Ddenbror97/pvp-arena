import { createRoadGrade, OFF_ROAD_SURFACE, ROAD_GRADE } from "./road-grade";
import { DAM, STRAIT, STRAIT_BRIDGES, deckHeight } from "./bridges";
import { onRopeRoute } from "./rope";
import { islandWalls, PRISON_WALL } from "./walls";
import entranceSites from "./entrance-sites.json";
import arenaPlan from "./arena-plan.json";
import hospitalPlan from "./hospital-plan.json";
import hospitalQuarterPlan from "./hospital-quarter.json";
import blackwaterPlan from "./blackwater-plan.json";
import locationBuildings from "./location-buildings.json";
import { FORTRESS } from "./fortress-plan";
import { districtOf } from "./districts";
import { condoTower, skyline } from "./skyline";
import { PARKED_FOOT, swapParkedCars } from "./parked-cars";
import type { WorldMeta } from "./world";

/**
 * Where every processed model stands on Project Island (shared by the server's collision and the
 * client's rendering, so both see the same buildings). Deterministic: authored layouts per POI
 * plus integer-hash scatter; no randomness at runtime.
 *
 * Rotations are quarter turns only, so the models' axis-aligned collision boxes stay exact.
 */
export type Placement = {
  model: string;
  x: number;
  y: number;
  z: number;
  /** Quarter turns about +y (0..3): 1 = 90° counter-clockwise seen from above. */
  turn: 0 | 1 | 2 | 3;
  poi: string;
};

// Authored fixes for hillside approaches: face the entrance toward reachable ground and
// keep the two sides of its threshold clear. Applied once, identically in render and physics.
const entranceSiteIndex = new Map(
  entranceSites.map((s) => [`${s.model}:${s.from[0]}:${s.from[1]}`, s]),
);

function hash(a: number, b: number) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type Poi = WorldMeta["pois"][number];

function builder(poi: Poi, out: Placement[]) {
  const y = poi.padHeight ?? 0;
  /** `up`: metres over the pad (a helicopter on a helideck's deck). */
  const at = (model: string, dx: number, dz: number, turn: Placement["turn"] = 0, up = 0) =>
    out.push({
      model,
      x: +(poi.x + dx).toFixed(2),
      y: +(y + up).toFixed(2),
      z: +(poi.z + dz).toFixed(2),
      turn,
      poi: poi.id,
    });
  /** A straight run of `model` every `step` metres from (x0,z0) to (x1,z1), skipping gaps. */
  const row = (
    model: string,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    step: number,
    turn: Placement["turn"] = 0,
    gaps: Array<[number, number]> = [],
  ) => {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.floor(length / step));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const dx = x0 + (x1 - x0) * t,
        dz = z0 + (z1 - z0) * t;
      if (gaps.some(([gx, gz]) => Math.hypot(dx - gx, dz - gz) < 9)) continue;
      at(model, dx, dz, turn);
    }
  };
  /** `count` copies scattered in a rectangle on a 4 m lattice (deterministic, no overlaps). */
  const scatter = (
    model: string,
    count: number,
    cx: number,
    cz: number,
    w: number,
    d: number,
    salt: number,
  ) => {
    const taken = new Set<string>();
    for (let k = 0, tries = 0; k < count && tries < count * 20; tries++) {
      const gx = Math.floor(hash(salt, tries * 2) * (w / 4)),
        gz = Math.floor(hash(salt, tries * 2 + 1) * (d / 4));
      const key = `${gx},${gz}`;
      if (taken.has(key)) continue;
      taken.add(key);
      at(
        model,
        cx - w / 2 + gx * 4 + 2,
        cz - d / 2 + gz * 4 + 2,
        (Math.floor(hash(salt + 7, tries) * 4) % 4) as Placement["turn"],
      );
      k++;
    }
  };
  return { at, row, scatter };
}

/**
 * The Southern Military Base's small props (owner's 2026-11-23 downloads, milprops-v1: "find
 * sketch 3D items aswell to download"), in base coordinates (the compound ±165 m, its south wall
 * at z 235, the flight line's level apron south of it to the runway). Nothing on a road.
 *
 * The sandbag corner (mb-sandbag-corner) is an L: its long leg on its -z side, its short leg on
 * its +x side, so turn 0 covers north and east, 1 west and north, 2 south and west, 3 east and
 * south. Beside each field gate, one either side, its legs to the outside and to the gap.
 */
function baseProps(at: ReturnType<typeof builder>["at"]) {
  // Field gates (north, west, east; no road through them): a chicane of roadblocks just inside.
  // The wall's 4 m sections leave the north and east gaps open from -9 to 11 and the west one
  // from -49 to -29; a row of five 1.92 m blocks runs from one side of the gap to just short of
  // its middle, and 7-8 m further in a row from the other side, so a vehicle has to weave (on
  // foot there is a 0.7 m lane straight through). The north rows stop short of the radar truck.
  for (let i = 0; i < 5; i++) {
    const a = 0.96 + 0.04 + i * 1.92;
    at("mb-roadblock", -9 + a, -153, 0); // north
    at("mb-roadblock", 11 - a, -146, 0);
    at("mb-roadblock", -150, -49 + a, 1); // west
    at("mb-roadblock", -142, -29 - a, 1);
    at("mb-roadblock", 150, -9 + a, 1); // east
    at("mb-roadblock", 142, 11 - a, 1);
  }
  // Sandbag corners either side of each field gate (clear of the jeep and the humvee parked
  // there), west of the south gate's booth, and in front of the field hangars facing the runway
  // (between the hangar row, to z 306, and the parked aircraft, from z 357).
  for (const [x, z, t] of [
    [-14, -150, 0],
    [21, -155, 1],
    [-148, -52, 2],
    [-148, -28, 1],
    [152, -22, 3],
    [150, 12, 0],
    [-70, 224, 3],
    [-115, 325, 2],
    [0, 322, 3],
    [85, 325, 2],
  ] as Array<[number, number, Placement["turn"]]>)
    at("mb-sandbag-corner", x, z, t);
  // Ammunition beside the armouries (off their ends) and on the flight line: crates on the
  // ground, metal boxes beside them two high.
  const ammo = (x: number, z: number) => {
    at("mb-ammo-crate", x, z, 1);
    at("mb-ammo-crate", x, z + 2, 1);
    at("mb-ammo-box", x + 1.6, z + 0.4, 0);
    at("mb-ammo-box", x + 1.6, z + 0.4, 0, 0.31);
    at("mb-ammo-box", x + 1.6, z + 1.2, 0);
  };
  ammo(9.5, 108); // the armoury south of the HQ
  ammo(125.5, -152); // the north-east armoury (west of it)
  ammo(-125, 196); // the south-west armoury, short of the ops tower
  ammo(-15, 325); // the flight line
  ammo(75, 325);
  // Drums in tight clusters (0.67 m drums at 0.75 m): fuel by the fuel tanks and in the gaps
  // between the hangars, olive by the industrial hangar and the tents.
  const drums = (model: string, x: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) at(model, x + (i % 3) * 0.75, z + Math.floor(i / 3) * 0.75, 0);
  };
  drums("mb-barrel-fuel", 147, 43, 5);
  drums("mb-barrel-fuel", 95, 245, 4);
  drums("mb-barrel-fuel", -128, 268, 4);
  drums("mb-barrel-green", -58, -150, 3);
  drums("mb-barrel-green", 112, -75, 4);
  // Loaded munitions racks on the flight line, one in front of each parked jet.
  for (const x of [-67, -42, -17]) at("mb-missile-rack", x, 333, 0); // the F-16s
  for (const x of [22, 47]) at("mb-missile-rack", x, 330, 0); // the A-10s
}

/** Southern Military Base (G7, mainland, north of the strait): a walled compound with gates and
 * towers, HQ, barracks, camp, helipads. */
function militaryBase(poi: Poi, out: Placement[]) {
  const { at, scatter } = builder(poi, out);
  const h = 165; // half width of the walled compound (pad radius 280 m)
  // The wall (owner, 2026-11-23: "road at the airfield going incorrectly, there is some metalic
  // mini wall that the road cross … maybe a wall around the military base"). Until then the
  // compound was ringed by knee-high hesco baskets (1.2 m of wire mesh) on a square of ±h, with
  // gaps at x 0 and z 0 only: the base's two roads end in a turning loop at its south side
  // (z 147–220) and ran through the baskets twice, 30 m and 55 m off the gap. Now 3.6 m of
  // precast concrete (mb-wall, 4 m sections) takes the loop in: its south side at S, gates
  // where the roads come through (the south road at x −36, the east road at z 195), and the
  // north, west and east gates for the fields.
  const S = 235;
  const GATE = 8; // half width of a gate (a road and its verges)
  const wall = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    gates: number[],
    turn: Placement["turn"],
  ) => {
    const alongX = z0 === z1;
    const a0 = alongX ? x0 : z0,
      a1 = alongX ? x1 : z1;
    for (let c = a0 + 2; c <= a1 - 2 + 1e-6; c += 4) {
      if (gates.some((g) => Math.abs(c - g) < GATE + 2)) continue;
      if (alongX) at("mb-wall", c, z0, turn);
      else at("mb-wall", x0, c, turn);
    }
  };
  wall(-h, -h, h, -h, [0], 0); // north: the field gate
  // south: the road out on to the flight line (it went on across the runway to the coast road
  // until world.v5, art/br/runway_road.py)
  wall(-h, S, h, S, [-36], 0);
  wall(-h, -h, -h, S, [-40], 1); // west: the field gate
  wall(h, -h, h, S, [0, 195], 1); // east: the field gate and the road from Riverwood
  // Gates: a booth just inside, barriers just outside (beside the roads), a pillbox either
  // side outside the wall, its slits on the approach.
  at("checkpoint", 12, -h + 9, 0);
  at("jersey", -4, -h - 14, 1);
  at("jersey", 4, -h - 16, 1);
  at("checkpoint", h - 9, 12, 1);
  at("jersey", h + 14, -4, 0);
  at("jersey", h + 16, 4, 0);
  at("checkpoint", h - 9, 208, 1);
  at("jersey", h + 10, 188.5, 0);
  at("jersey", h + 10, 202.5, 0);
  at("checkpoint", -52, S - 9, 0);
  at("jersey", -50, S + 10, 1);
  at("jersey", -30, S + 10, 1);
  at("checkpoint", -h + 9, -52, 1);
  at("jersey", -h - 12, -49, 0);
  at("jersey", -h - 12, -31, 0);
  for (const [x, z, t] of [
    [-16, -h - 11, 2],
    [16, -h - 11, 2],
    [-58, S + 12, 0],
    [-16, S + 13, 0],
    [h + 11, -16, 1],
    [h + 11, 16, 1],
    [h + 11, 180, 1],
    [h + 11, 211, 1],
    [-h - 11, -56, 3],
    [-h - 11, -24, 3],
  ] as Array<[number, number, Placement["turn"]]>)
    at("mb-pillbox", x, z, t);
  for (const [x, z] of [
    [-h + 4, -h + 4],
    [h - 4, -h + 4],
    [-h + 4, S - 4],
    [h - 4, S - 4],
    [-h + 4, 0],
    [0, -h + 4 + 40],
  ])
    at("guard-tower", x!, z!, 0);
  at("watchtower", 95, S - 6, 0);
  at("watchtower", -60, -h + 6, 2);
  // The new buildings (2026-11-23; owner: "its way to much dead space areas … build new
  // military buildings", "fun military buildings, bunkers maybe aswell? enterble multible
  // floros"): build_garrison.mjs. In the compound's empty quarters: the air operations tower
  // over the flight line by the south gate, the command bunkers (their berms up on to the
  // roof) in the south-west and against the west wall, armouries south of the HQ, in the
  // north-east and the south-west corner, three-storey barrack blocks along the north wall, in
  // the north and either side of the east road inside the south wall.
  at("mb-ops-tower", -110, 205, 0);
  at("mb-command-bunker", -100, 150, 0);
  at("mb-command-bunker", -146, 60, 1);
  at("mb-armory", -5, 112, 0);
  at("mb-armory", 140, -148, 0);
  at("mb-armory", -140, 200, 0);
  at("mb-barracks-3s", -25, -88, 0);
  at("mb-barracks-3s", 55, -152, 0);
  at("mb-barracks-3s", 110, 160, 2);
  at("mb-barracks-3s", 125, 220, 2);
  baseProps(at);
  // Headquarters in the middle, barracks rows to the west, tents to the east.
  at("military-hq", 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    at("barracks", -110, -70 + i * 32, 1);
    at("barracks", -70, -70 + i * 32, 1);
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++) at(i % 2 ? "tent" : "tent-large", 70 + j * 22, -90 + i * 20, 0);
  // Helipads with a parked Chinook, radar trucks, the radio mast, fuel and supplies.
  // (The helidecks: build_helideck.mjs, their decks 2.7 m up; the Chinook parked on one.)
  at("helideck", 40, 95, 0);
  at("chinook", 40, 95, 1, HELIDECK_TOP);
  at("helideck", 85, 95, 0);
  at("radar-truck", -30, 75, 0);
  at("radar-truck", -48, 75, 0);
  at("radio-mast", -130, 120, 0);
  at("fuel-tank", 130, 40, 1);
  at("fuel-tank", 130, 55, 1);
  for (let i = 0; i < 3; i++) {
    at("container-40", 125, -130 + i * 6, 0);
    at("container-20", 105, -130 + i * 6, 0);
  }
  at("sandbags", 0, 140, 0);
  at("sandbags", -140, 0, 1);
  at("sandbags", 140, -60, 3);
  scatter("military-crate", 14, 30, -40, 60, 30, 101);
  scatter("military-crate", 8, -40, 120, 40, 24, 102);
  // Aircraft hangars on the western service road (north and south of the barracks), a motor
  // pool and a second container stack: big covered loot halls the concept map draws there.
  at("ind-hangar", -90, -125, 0);
  // (The Sketchfab "hangar" until 2026-11-22: imported at a tenth of its triangles, it stood
  // broken; the base's own procedural hangar here since.)
  at("mil-hangar", -95, 75, 0);
  for (let i = 0; i < 3; i++) at("radar-truck", -20 + i * 14, -140, 1);
  for (let i = 0; i < 4; i++) at("container-40", 60, 130 + i * 5, 0);
  at("barracks", 130, -10, 0);
  at("barracks", 130, 15, 0);
  // The 2026-11-09 audit: the compound was a concrete plain of parked armour round the HQ.
  // The command post (enterable, two floors) beside the HQ; control posts at the north and
  // east gates; the motor pool in the south-east (open vehicle sheds, trucks, jeeps, armoured
  // cars and Humvees on the line); the ammunition dump in the north-east (air-raid bunkers,
  // ammo stacks behind sandbags); Humvees at the gates.
  at("command-post", -35, 40, 0);
  at("control-post", 35, 130, 0);
  at("control-post", 140, -38, 1);
  for (const x of [45, 75]) {
    at("field-hangar", x, -128, 0);
    at("mil-truck", x - 6, -128, 0);
    at("mil-truck", x, -128, 0);
    at(x === 45 ? "mil-armoured-car" : "mil-truck", x + 6, -128, 0);
  }
  for (let i = 0; i < 9; i++)
    at(["humvee", "mil-jeep", "mil-armoured-car"][i % 3]!, 30 + i * 7, -104, 0);
  at("fuel-truck", 98, -110, 0);
  for (const x of [112, 128, 144]) at("air-raid-bunker", x, 122, 0);
  for (const x of [104, 120, 136, 152]) at("ammo-stack", x, 100, 0);
  at("sandbags", 128, 88, 0);
  at("sandbags", 104, 88, 0);
  at("humvee", -62, 221, 0);
  at("humvee", h - 16, -14, 0);
  at("mil-jeep", 14, -h + 16, 1);
}

/**
 * Island Superstore (F9), following the concept map (owner, 2026-11-04: "an important part of
 * the map that should be fun to play at … should look like the map"): the concept's complex
 * compressed around our 150 m store inside a ring road (build_world.py SUPERSTORE_RING,
 * x −560…600, z −300…262 m) with a street grid. The store stands in the middle, its service
 * yard behind it and a fire lane in front; painted car parks north and south with abandoned
 * cars, trolleys and lot lights; shop rows (strip malls, a diner, townhouses) facing the lots
 * across the north and south streets; west and east the concept's block columns: large halls
 * and apartment blocks on the inner streets, small shops and houses on the ring road, yards and
 * depots between them with water towers and lookouts as high ground.
 */
/** Vehicles parked in the Superstore's bays, by cumulative share. */
const BAY_CARS: Array<[string, number]> = [
  ["car-sedan", 0.3],
  ["car-pickup", 0.52],
  ["car-cruiser", 0.68],
  ["cadillac", 0.8],
  ["burned-car-b", 1],
];
/** Vehicle models authored lengthwise along z (the car-* ones run along x). */
const LONG_Z = new Set([
  "rusty-truck",
  "cadillac",
  "cargo-van",
  "crashed-car",
  "burned-car-b",
  "burned-police-a",
  "burned-police-b",
  "semi-cab",
  "reefer-trailer",
]);

function superstore(poi: Poi, out: Placement[]) {
  const { at, scatter } = builder(poi, out);
  at("superstore", 0, 0, 0);
  /** Stack the last placement on what is below it (containers two high). */
  const lift = (dy: number) => (out[out.length - 1]!.y += dy);
  // Shop and house rows: `front` is where the facades stand (a street 6 m away).
  const col = (front: number, turn: 1 | 3, items: Array<[string, number]>) => {
    for (const [m, z] of items) {
      const dx = footAt(m, turn)[0] / 2;
      at(m, turn === 1 ? front - dx : front + dx, z, turn);
    }
  };
  const row = (front: number, turn: 0 | 2, items: Array<[string, number]>) => {
    for (const [m, x] of items) {
      const dz = footAt(m, turn)[1] / 2;
      at(m, x, turn === 0 ? front - dz : front + dz, turn);
    }
  };
  // Car parks: painted double rows of bays (36.4 × 10.6 m modules), abandoned vehicles parked in
  // about one bay in `fill` (mostly the three car types, some old, burned out or wrecked), a
  // lot light between every other pair of modules, and a trolley corral in about a quarter of the
  // modules (owner, 2026-11-08: "around the superstore and the parking lot need to be improved").
  let lights = 0;
  const lot = (xs: number[], zs: number[], fill: number, salt: number) => {
    for (const z of zs)
      xs.forEach((x, i) => {
        at("lot-lines", x, z, 0);
        if (i % 2 === 1 && i < xs.length - 1 && Math.abs(x + 20) > 10) {
          at("lot-light", x + 20, z, 0);
          lights++;
        }
        const corral =
          hash(salt + 3, Math.round(x) * 7 + Math.round(z)) < 0.25
            ? 1 + Math.floor(hash(salt + 5, Math.round(x) + Math.round(z) * 3) * 11)
            : -1;
        for (let b = 0; b < 13; b++)
          for (const side of [-1, 1]) {
            const bx = x - 18.2 + (b + 0.5) * 2.8;
            if (b === corral && side < 0) {
              // Five nested trolleys down the bay.
              for (let k = 0; k < 5; k++) at("shop-cart", bx, z - 0.8 - k * 0.72, 0);
              continue;
            }
            const h = hash(salt + Math.round(z), Math.round(x) * 31 + b * 2 + side);
            if (h > fill) continue;
            const pick = hash(salt + 7, Math.round(x) * 13 + b + side * 5 + Math.round(z));
            const model = BAY_CARS.find(([, p]) => pick < p)![0];
            // The long ones (vans, the old Cadillac) overhang the bay's end line a little.
            if (LONG_Z.has(model)) at(model, bx, z + side * 3, side > 0 ? 0 : 2);
            else at(model, bx, z + side * 2.7, side > 0 ? 1 : 3);
          }
      });
  };
  const lotXs = [-224, -184, -144, -104, -64, -24, 24, 64, 104, 144, 184, 224];
  lot(lotXs, [-125, -150, -175, -200, -225], 0.12, 411);
  lot(lotXs, [80, 102, 124, 146], 0.16, 412);
  scatter("trolley", 26, 0, 53, 170, 12, 403);
  scatter("trolley", 10, 0, -240, 400, 14, 406);
  // Service yard behind the store (inside the loop road): trailers at the docks, dumpsters,
  // pallets, the forklift. (Never stacked: CONTAINER_STACK.)
  for (let i = 0; i < 6; i++) {
    at("container-40", -62 + i * 9, -55, 1);
  }
  for (let i = 0; i < 3; i++) at("dumpsters", 30 + i * 7, -50, 0);
  scatter("pallets", 10, 55, -75, 40, 22, 404);
  scatter("boxes", 6, -40, -80, 50, 14, 405);
  at("forklift", 40, -62, 0);
  at("pallet-truck", 48, -66, 1);
  // The fit-out inside the shell (build_superstore_interior.mjs): aisles, tills, wings,
  // stockroom and office mezzanine; the stairs up onto the wing roofs.
  at("superstore-interior", 0, 0, 0);
  at("superstore-stairs", 0, 0, 0);
  superstoreFitout(at, lift);

  // North shop row (backs to the ring road, fronts to the north car park).
  row(-276, 0, [
    ["strip-mall", -200],
    ["strip-mall", -140],
    ["rural-diner", -75],
    ["townhouse", 60],
    ["townhouse", 78],
    ["strip-mall", 140],
    ["strip-mall", 200],
  ]);
  // South shop row (across the south street from the south car park).
  row(166, 2, [
    ["strip-mall", -200],
    ["strip-mall", -140],
    ["rural-diner", -75],
    ["townhouse", -40],
    ["strip-mall", 60],
    ["strip-mall", 120],
    ["apartment", 175],
    ["apartment", 205],
    ["townhouse", 232],
  ]);
  // West blocks: small shops and houses on the ring road, halls and flats on the inner street.
  col(-554, 3, [
    ["townhouse", -270],
    ["bungalow", -245],
    ["townhouse", -220],
    ["police-station", -190],
    ["townhouse", -155],
    ["bungalow", -130],
    ["townhouse", -100],
    ["bauhaus-block", -68],
    ["townhouse", -30],
    ["bungalow", 25],
    ["townhouse", 50],
    ["bungalow", 80],
    ["townhouse", 110],
    ["bungalow", 138],
  ]);
  col(-256, 1, [
    ["ind-warehouse-3", -265],
    ["fire-station", -222],
    ["apartment", -185],
    ["apartment", -158],
    ["strip-mall", -115],
    ["strip-mall", -62],
    ["ind-building-1", -10],
    ["strip-mall", 35],
    ["ind-warehouse-1", 82],
    ["apartment", 115],
    ["townhouse", 140],
  ]);
  // East blocks, the same pattern (warehouses at the north end of the ring road).
  col(256, 3, [
    ["ind-warehouse-3", -265],
    ["police-station", -228],
    ["strip-mall", -185],
    ["strip-mall", -132],
    ["apartment", -92],
    ["apartment", -65],
    ["fire-station", -20],
    ["ind-building-1", 22],
    ["strip-mall", 70],
    ["ind-warehouse-3", 112],
    ["townhouse", 140],
  ]);
  at("warehouse", 586, -262, 0);
  at("warehouse", 586, -205, 0);
  col(594, 1, [
    ["townhouse", -165],
    ["bungalow", -140],
    ["townhouse", -115],
    ["bauhaus-block", -85],
    ["townhouse", -55],
    ["bungalow", -30],
    ["townhouse", -5],
    ["bungalow", 20],
    ["townhouse", 45],
    ["bungalow", 70],
    ["townhouse", 95],
    ["bungalow", 120],
    ["townhouse", 145],
  ]);
  // South-west and south-east corner blocks on the south street.
  row(166, 2, [
    ["brick-shop", -530],
    ["brick-shop", -500],
    ["apartment", -460],
    ["bauhaus-block", -420],
    ["strip-mall", -350],
    ["townhouse", -300],
    ["townhouse", -285],
    ["strip-mall", 300],
    ["strip-mall", 350],
    ["apartment", 410],
    ["apartment", 440],
    ["bauhaus-block", 480],
    ["fire-station", 540],
  ]);
  at("ind-warehouse-3", 320, 232, 0);
  at("ind-warehouse-3", -330, 232, 0);
  // Yards between the block columns: small car parks, depots, high ground.
  lot([-470, -430, -390, -350], [-230, -175, -120], 0.12, 413);
  lot([-410, -370], [40, 100], 0.2, 417);
  lot([350, 390, 430, 470, 510], [-230, -175], 0.12, 414);
  lot([430], [40], 0.2, 418);
  at("ind-warehouse-1", -430, -60, 0);
  at("ind-warehouse-1", 450, -120, 0);
  lot([-150, 100], [225], 0.2, 415);
  lot([430], [225], 0.2, 416);
  at("water-tower", -470, -150, 0);
  at("water-tower", 470, 95, 0);
  at("lookout", -365, 75, 0);
  // The climbable mast over the west yard: a sniper's view over the lots and the store roof.
  at("sniper-mast", -372, -40, 0);
  at("lookout", 365, -40, 0);
  for (let i = 0; i < 4; i++) {
    at("container-40", -480, -20 + i * 5, 0);
    at("container-40", 380, 130 + i * 5, 0);
  }
  for (let i = 0; i < 4; i++) at("rural-trailer", 470 + i * 5, -95, 0);
  at("fuel-tank", 520, 30, 0);
  at("fuel-tank", 520, 45, 0);
  for (const [x, z] of [
    [-380, -60],
    [-380, 150],
    [380, -260],
    [380, 150],
    [-60, 240],
    [200, 240],
  ])
    at("dumpsters", x!, z!, 0);
  scatter("pallets", 8, -480, 60, 40, 30, 407);
  scatter("boxes", 6, 380, 80, 40, 30, 408);
  // Street furniture: lamps along the inside of the ring road, bus stops at its entrances,
  // bins and picnic tables by the shop rows.
  for (let x = -520; x <= 560; x += 45) {
    if (Math.abs(x - 88) < 12 || Math.abs(x) < 8 || Math.abs(Math.abs(x) - 250) < 8) continue;
    at("street-lamp", x, -300 + 5.5 - 1.5, 1);
    if (Math.abs(x + 103) > 12 && Math.abs(x - 141) > 12) at("street-lamp", x, 262 - 5.5 + 1.5, 3);
  }
  at("bus-stop", -545, 14, 0);
  at("bus-stop", 100, -294, 1);
  at("bus-stop", -120, 256, 1);
  for (const x of [-200, -140, 140, 200, 60, 120]) {
    at("trash-can", x - 25, -265, 0);
    at("trash-can", x - 25, 158 - 1.5 + 13, 0);
  }
  for (const [x, z] of [
    [-62, -262],
    [-56, -262],
    [-88, 178],
    [-62, 182],
  ])
    at("picnic-table", x!, z!, 0);
  superstoreDressing(at, scatter, lot);
  void lights;
}

type Builder = ReturnType<typeof builder>;

/**
 * The Superstore's furniture (owner, 2026-11-11: "audit inside superstore … see if there are any
 * 3D objects I can download to make the super store complete"; the owner's downloads, kit ids
 * `ss-*`). Store frame, as build_superstore_interior.mjs, which keeps the gondola maze, the
 * fitting rooms, the counters and the mezzanine and leaves these places free: tills behind the
 * entrances, fridges and produce in the grocery wing, wall shelving, clothing, pallet racking in
 * the wing stockrooms, the offices' furniture. Fronts: a turn faces a model's front (+z) to
 * +z (0), +x (1), −z (2), −x (3); the drinks cooler's front is +x.
 */
function superstoreFitout(
  at: (model: string, dx: number, dz: number, turn?: Placement["turn"]) => void,
  lift: (dy: number) => void,
) {
  const MEZZ_Y = 4.6;
  const ENTRANCES: Array<[number, number]> = [
    [-9.9, -6.6],
    [-2.75, 0.5],
    [11.0, 14.3],
    [18.15, 21.4],
  ];
  // Checkout lanes: L-shaped counters along z every 4.4 m, clear of the entrances; self-checkout
  // kiosks either side of the lanes; coolers and basket stacks along the front wall.
  for (let x = -30; x <= 32; x += 4.4)
    if (!ENTRANCES.some(([a, b]) => x > a - 1.2 && x < b + 1.2)) at("ss-checkout", x, 25.5, 1);
  for (const z of [23, 25, 27]) {
    at("ss-kiosk", 35, z, 3);
    at("ss-kiosk", -34.5, z, 1);
  }
  for (let i = 0; i < 6; i++) {
    at("ss-cooler", -34.6 + i * 1.65, 33.6, 1);
    at("ss-cooler", 24.4 + i * 1.65, 33.6, 1);
  }
  for (const [a, b] of ENTRANCES)
    for (const x of [a - 0.7, b + 0.7]) {
      at("ss-basket", x, 32.9, 0);
      for (let k = 1; k < 4; k++) {
        at("ss-basket", x, 32.9, 0);
        lift(k * 0.1);
      }
    }
  // Promotion tables with groceries at the hall's sides, dump bins at the aisles' ends.
  for (const [x, z] of [
    [-30.5, 15],
    [-33.5, -6],
    [33.5, 10],
    [33.5, -4],
  ] as const) {
    at("ss-promo-table", x, z, 1);
    at("ss-groceries", x, z, 1);
    lift(1.07);
  }
  for (const [x, z] of [
    [-29, 0],
    [29, 0],
    [-29.5, 21.5],
    [29.5, 21.5],
  ] as const)
    at("ss-wire-bin", x, z, 0);

  // Grocery wing: glass-door fridges against the stockroom partition (gaps at its doorways)
  // and along the west wall; produce displays and freezer islands on the old grid.
  for (const x of [
    -72.3, -70.2, -68.1, -66, -63.9, -61.8, -59.7, -57.6, -55.5, -49.4, -47.3, -45.2, -43.1,
  ])
    at("ss-fridge", x, -23.2, 0);
  for (let z = -19.8; z <= -2.9; z += 2.1) at("ss-fridge", -72.8, z, 1);
  for (const [r, z] of [-19, -14.7, -10.4, -6.1].entries())
    for (let x = -68; x <= -42; x += 4.6)
      at(r < 2 ? "ss-produce" : "ss-freezer-island", x, z, (r % 2 ? 2 : 0) as Placement["turn"]);
  // Pharmacy strip: shelving down the west wall (the strip's gondola run stays).
  for (let i = 0; i < 14; i++) at("ss-shelf", -72.8, 3 + i * 1.8, 1);

  // Clothing (east wing): rack gondolas on a grid, mannequins at the aisle heads and by the
  // fitting rooms; shelving down the east wall between its doors and the fitting rooms.
  for (let r = 0; r < 8; r++)
    for (let x = 42.5; x <= 56.2; x += 3.4) at("ss-clothes-rack", x, 1.5 + r * 3, r % 2 ? 2 : 0);
  for (const [x, z, t] of [
    [40.4, 4, 1],
    [40.4, 10, 1],
    [40.4, 16, 1],
    [40.4, 22, 1],
    [61, 4.2, 3],
    [61, 11.8, 3],
  ] as const)
    at("ss-mannequin", x, z, t);
  for (const z of [
    -21.6, -19.8, -18, -16.2, -14.4, -12.6, -7.7, -5.9, -4.1, -2.3, -0.5, 15.9, 17.7, 22.3,
  ])
    at("ss-shelf", 74.1, z, 3);

  // Wing stockrooms: two rows of 4 m pallet racking (the fit-out puts pallets on their beams),
  // wire shelving on the end walls, a ramp up onto a 2 m racking deck in each, chest freezers;
  // roll cages by the docks.
  for (const z of [-35.5, -30.6])
    for (const [x0, n] of [
      [-71.2, 2],
      [-58.6, 3],
      [33.4, 3],
      [50, 3],
      [64.2, 2],
    ] as const)
      for (let i = 0; i < n; i++) at("ss-pallet-rack", x0 + 2.1 + i * 4.2, z, 0);
  for (const z of [-25.4, -27.7, -33, -35.6]) {
    at("ss-wire-shelf", -72.8, z, 1);
    at("ss-wire-shelf", 74.1, z, 3);
  }
  at("ss-rack-ramp", -64, -26.6, 0);
  at("ss-rack-ramp", 58, -26.6, 2);
  for (const x of [-58.4, -57]) at("ss-chest-freezer", x, -25.1, 0);
  for (const [x, z] of [
    [-13, -26.8],
    [-11.7, -26.8],
    [12.6, -26.8],
    [13.9, -26.8],
    [-12.5, -35.9],
    [15.5, -35.9],
  ] as const)
    at("ss-roll-cage", x, z, 0);

  // Mezzanine offices: a desk and a chair, a filing cabinet; a vending machine and a water
  // cooler on the walkway.
  for (const o0 of [-30, -15, 0, 15]) {
    at("ss-desk", o0 + 4.5, -34.2, 1);
    lift(MEZZ_Y);
    at("ss-office-chair", o0 + 4.5, -33.1, 1);
    lift(MEZZ_Y);
    at("ss-filing", o0 + 13.9, -36.7, 0);
    lift(MEZZ_Y);
  }
  at("ss-vending", -27.5, -29.8, 0);
  lift(MEZZ_Y);
  at("ss-water-cooler", 28.5, -30, 0);
  lift(MEZZ_Y);
  at("ss-vending", 36.5, 32.6, 2);
}

/**
 * The Superstore's grounds (owner, 2026-11-08: "it looks too flat with dead space; around the
 * superstore and the parking lot need to be improved"). Store-relative metres: the store is
 * 150 × 83 m at the centre, the loop road runs at x ±96 and z −96 / +64, the front car parks
 * south of it, the service yard behind it (north), open pads east and west of it.
 */
function superstoreDressing(
  at: Builder["at"],
  scatter: Builder["scatter"],
  lot: (xs: number[], zs: number[], fill: number, salt: number) => void,
) {
  /** Chain-link fence from (x0,z0) to (x1,z1), 2.93 m sections, 6 m gates `gates` metres along. */
  const fence = (x0: number, z0: number, x1: number, z1: number, gates: number[] = []) => {
    const length = Math.hypot(x1 - x0, z1 - z0),
      n = Math.round(length / 2.93);
    const turn = Math.abs(x1 - x0) > Math.abs(z1 - z0) ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (gates.some((g) => Math.abs(t * length - g) < 3.2)) continue;
      at("chainlink", x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, turn);
    }
  };
  /** Jersey barriers staggered across a road, a car's width left open at one end. */
  const roadblock = (x: number, z: number, turn: 0 | 1) => {
    for (const [a, b] of [
      [-3.3, 0],
      [-1.2, 0],
      [1.6, 1.4],
    ])
      at("jersey", turn ? x + a! : x + b!, turn ? z + b! : z + a!, turn);
  };
  const each = (model: string, turn: Placement["turn"], points: number[][]) => {
    for (const [x, z] of points) at(model, x!, z!, turn);
  };

  // Store front: propane cages, ice chests, cash machines and paper boxes along the facade, a
  // checkpoint of T-walls across the fire lane either side of the doors, a burned police car.
  each("propane-cage", 0, [
    [-62, 44],
    [62, 44],
  ]);
  each("ice-machine", 0, [
    [-55, 44],
    [55, 44],
  ]);
  each("atm", 0, [
    [-46, 43.6],
    [46, 43.6],
  ]);
  each("news-box", 0, [
    [-43.6, 43.6],
    [-42.9, 43.6],
    [43.6, 43.6],
  ]);
  for (let k = 0; k < 11; k++) {
    at("wall-barrier", -20 + k * 1.05, 61, 0);
    at("wall-barrier", 9.5 + k * 1.05, 61, 0);
  }
  each("road-barrier", 1, [
    [-30, 61],
    [30, 61],
  ]);
  each("cone", 0, [
    [-7, 62],
    [-5.5, 62.4],
    [5.5, 62.4],
    [7, 62],
  ]);
  at("burned-police-a", 36, 61.6, 1);
  each("traffic-drum", 0, [
    [41, 60.5],
    [31.5, 62.5],
  ]);

  // Car parks: wrecks across the aisles (cover on the long open runs), roadblocks on the axis
  // road, trolleys left in the aisles.
  at("burned-police-b", -118, 113, 1);
  at("crashed-car", -111, 113, 1);
  each("road-barrier", 1, [
    [-126, 109.5],
    [-102, 116.5],
  ]);
  at("road-barrier", -122, 117.5, 0);
  each("cone", 0, [
    [-108, 109],
    [-106, 110],
    [-104, 111],
    [-127, 116],
  ]);
  at("cargo-van", 150, 135, 1);
  roadblock(0, 120, 1);
  roadblock(0, -140, 1);
  at("wreck-bus", -60, -187.5, 0);
  at("ambulance", 88, -162.5, 0);
  at("burned-car-b", 95.5, -162.5, 1);
  each("traffic-drum", 0, [
    [82, -159],
    [83.5, -166],
    [100, -159.5],
  ]);
  at("tow-truck", -150, -212.5, 0);
  at("burned-car-b", -143.5, -212.5, 1);
  each("cone", 0, [
    [-156, -209],
    [-156, -216],
  ]);

  // West pad: a filling station on the inner street (pumps under the canopy, propane and ice at
  // its edge, a van and a wreck at the pumps, the tow truck's tyre pile) and a fenced works yard.
  at("gas-forecourt", -200, -20, 0);
  // The station's shop, its door facing the pumps.
  at("rural-store-1", -200, 4, 2);
  at("cargo-van", -200, -21, 0);
  at("crashed-car", -189.7, -24, 2);
  at("propane-cage", -186, -4.5, 0);
  at("ice-machine", -192, -4.5, 0);
  at("news-box", -196.5, -4.5, 0);
  at("propane-tank", -222, -36, 0);
  each("road-barrier", 1, [
    [-222, -39],
    [-222, -33],
  ]);
  at("tow-truck", -178, -42, 0);
  each("tires", 0, [
    [-178, -36],
    [-176.6, -36],
    [-177.3, -34.6],
  ]);
  at("oil-drums", -183, -37, 0);
  // The works yard, gates north (toward the filling station), south and east.
  fence(-236, 14, -150, 14, [41]);
  fence(-236, 56, -150, 56, [20]);
  fence(-236, 14, -236, 56);
  fence(-150, 14, -150, 56, [21]);
  at("awning", -222, 22, 0);
  each("cement-pallet", 0, [
    [-226, 21.5],
    [-224.5, 21.5],
    [-225.2, 23.2],
  ]);
  at("plank-stack", -219.5, 22.5, 1);
  each("con-pipe-long", 0, [
    [-208, 26],
    [-205.5, 26],
    [-203, 26],
  ]);
  each("con-pipe", 0, [
    [-190, 24],
    [-187.4, 24],
    [-188.7, 26.6],
  ]);
  each("cable-reel", 0, [
    [-175, 22],
    [-172.5, 22],
    [-175, 24.6],
    [-169, 31],
  ]);
  each("pipe-stack", 0, [
    [-180, 44],
    [-176.6, 44],
  ]);
  each("plank-stack", 1, [
    [-202, 46],
    [-202, 48.2],
  ]);
  each("porta-potty", 2, [
    [-232, 50],
    [-230.9, 50],
    [-229.8, 50],
  ]);
  at("box-truck", -163, 47, 0);
  each("traffic-drum", 0, [
    [-212, 40],
    [-210.5, 40],
    [-209, 40],
  ]);
  each("cone", 0, [
    [-198.5, 11.5],
    [-191.5, 11.5],
    [-216, 58.5],
  ]);
  at("road-barrier", -188, 11.5, 1);
  at("oil-drums", -160, 19, 0);
  // Stock rows down the middle of the yard.
  for (let k = 0; k < 4; k++) {
    at("cement-pallet", -228 + k * 1.5, 34, 0);
    at("cement-pallet", -228 + k * 1.5, 35.8, 0);
    at("con-pipe-long", -214 + k * 2.6, 36, 0);
    at("cable-reel", -190 + k * 2.4, 37, 0);
  }
  each("pipe-stack", 0, [
    [-172, 44],
    [-168.6, 44],
  ]);
  each("con-pipe", 0, [
    [-182, 32],
    [-179.4, 32],
  ]);
  each("plank-stack", 0, [
    [-230, 42],
    [-228, 42],
  ]);
  for (let k = 0; k < 5; k++) at("jersey", -158, 22 + k * 2.1, 0);
  each("road-barrier", 0, [
    [-147, 30],
    [-147, 40],
  ]);
  // A wrecked bus and burned cars on the west pad's open south-west corner.
  at("wreck-bus", -160, -70, 0);
  at("burned-car-b", -149, -66, 2);
  at("burned-police-a", -170, -76, 1);
  each("cone", 0, [
    [-153, -74],
    [-151, -75],
    [-149, -76],
  ]);
  // Overflow parking down the west pad, beside the loop road.
  lot([-123], [-75, -53, -31, -9, 13, 35, 57], 0.22, 426);

  // East pad: a truck stop (trailers and tractors in a row, box trucks), a crash scene, two
  // more car park modules and a market of awnings by the inner street.
  for (let i = 0; i < 6; i++) {
    at("reefer-trailer", 116 + i * 5.2, -50, 0);
    if (i % 2 === 0) at("semi-cab", 116 + i * 5.2, -50 - 6.75 - 3.71 - 0.4, 0);
  }
  each("box-truck", 1, [
    [165, -50],
    [172, -50],
  ]);
  at("ambulance", 190, -50, 0);
  at("burned-police-b", 197, -45.5, 1);
  each("road-barrier", 1, [
    [184, -45],
    [203, -54],
  ]);
  each("cone", 0, [
    [186, -55],
    [188, -56],
    [194, -56],
  ]);
  lot([140, 196], [-2, 20, 42], 0.22, 419);
  // Dropped trailers waiting behind the truck stop.
  for (let i = 0; i < 6; i++) if (i !== 2) at("reefer-trailer", 116 + i * 5.2, -80, 2);
  for (let i = 0; i < 3; i++) at("awning", 226, -20 + i * 11, 1);
  each("pallets", 0, [
    [222, -8],
    [222, 3],
  ]);
  each("cement-pallet", 0, [
    [228, -20],
    [228, -18.5],
  ]);
  each("oil-drums", 0, [
    [228, 2],
    [229, 13],
  ]);

  // Service yard behind the store: reefer trailers backed onto the docks (one with its tractor),
  // a box truck, bin bags round the dumpsters, drums and tyres, gas, toilets, a shelter, and a
  // chain-link fence along the loop road with gates at the axis road and either side.
  at("reefer-trailer", -4, -49.5, 0);
  at("reefer-trailer", 3.5, -49.5, 0);
  at("semi-cab", 3.5, -49.5 - 6.75 - 3.71 - 0.4, 0);
  at("box-truck", 14, -48, 1);
  each("trash-bags", 0, [
    [27, -47.5],
    [47.5, -48.5],
  ]);
  at("trash-bags", 33.5, -47.4, 1);
  each("oil-drums", 0, [
    [62, -48],
    [65, -48],
  ]);
  each("tires", 0, [
    [70, -48],
    [71.4, -49.4],
  ]);
  at("propane-tank", 86, -52, 1);
  each("porta-potty", 2, [
    [88, -86],
    [89.1, -86],
  ]);
  fence(-92, -90, 92, -90, [32, 92, 152]);
  at("awning", -80, -78, 0);
  each("cement-pallet", 0, [
    [-83, -78],
    [-81.5, -78],
  ]);
  each("cable-reel", 0, [
    [-77, -77.5],
    [-88, -70],
  ]);
  each("cone", 0, [
    [-10, -43],
    [10, -43],
  ]);

  // Store sides: drums, tyres and a tow truck in the strips beside the walls.
  each("oil-drums", 0, [
    [-85, -20],
    [-85, 12],
  ]);
  at("tires", -85, -8, 0);
  at("tow-truck", 86, 10, 1);
  at("propane-tank", 85, -22, 1);

  // Trolleys left in the aisles.
  scatter("shop-cart", 10, 0, 91, 440, 8, 421);
  scatter("shop-cart", 10, 0, 113, 440, 8, 422);
  scatter("shop-cart", 10, 0, 135, 440, 8, 423);
  scatter("shop-cart", 10, 0, -137.5, 440, 8, 424);
  scatter("shop-cart", 10, 0, -187.5, 440, 8, 425);
}

/** Island Village (D9): the small grid of houses west of the Superstore. */
function islandVillage(poi: Poi, out: Placement[], ctx: Context) {
  const { at } = builder(poi, out);
  // (Locations upgrade 2026-11-15, owner: "more buildings unique ones": the enterable
  // procedural village buildings, build_locations.mjs.)
  const houses = [
    "village-inn",
    "village-store",
    "bakery",
    "schoolhouse",
    "cottage-white",
    "cottage-stone",
    "cottage-wood",
    "cottage-white",
  ];
  let k = 0;
  for (let gz = -1; gz <= 1; gz++)
    for (let gx = -1; gx <= 1; gx++) {
      if (gx === 0 && gz === 0) continue; // the crossroads in the middle
      const x = gx * 38,
        z = gz * 34;
      at(
        houses[k++ % houses.length]!,
        x - 6,
        z,
        (gx < 0 ? 1 : gx > 0 ? 3 : gz < 0 ? 0 : 2) as Placement["turn"],
      );
      at("garage", x + 10, z + 6, 0);
      if (hash(501, k) < 0.5) at(hash(502, k) < 0.5 ? "car-sedan" : "car-pickup", x + 12, z - 9, 0);
    }
  // Owner, 2026-11-08 ("polish the entire island"): the village was eight houses in the middle
  // of an empty concrete plaza. A village square (church, gazebo, playground, phone box) in the
  // middle, and houses, shops, a diner and garages along every road through it, cars at the kerb.
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 260);
  const sq = (model: string, dx: number, dz: number, turn: Placement["turn"]) =>
    put(model, poi.x + dx, poi.z + dz, turn, { margin: 0.6, flat: 1.2 });
  sq("church", 0, -14, 0);
  sq("gazebo", -14, 12, 0);
  sq("playground", 14, 13, 2);
  sq("phone-booth", 6, -4, 0);
  for (const [dx, dz] of [
    [-8, 6],
    [8, 6],
    [-20, 2],
  ])
    sq("picnic-table", dx!, dz!, 0);
  sq("bus-stop", -4, 22, 1);
  sq("carousel", 26, 12, 0);
  sq("swings", 26, -4, 1);
  sq("payphone", 9, -4, 0);
  // Market day on the square: stalls and produce (the owner's 2026-11-15 download).
  for (const [dx, dz, t] of [
    [24, -16, 1],
    [-26, -12, 1],
    [6, 34, 0],
  ] as Array<[number, number, Placement["turn"]]>)
    sq("market-props", dx, dz, t);
  for (const [dx, dz, turn] of [
    [-6, -2, 0],
    [4, 26, 2],
    [-24, 14, 1],
    [20, 24, 2],
  ] as Array<[number, number, Placement["turn"]]>)
    sq("bench", dx, dz, turn);
  const core = [
    "townhouse",
    "cottage-white",
    "rural-store-1",
    "village-store",
    "cottage-stone",
    "rural-diner",
    "bakery",
    "cottage-wood",
  ];
  const homes = [
    "cottage-stone",
    "rural-house",
    "cottage-wood",
    "house",
    "cottage-white",
    "bungalow",
    "cottage-wood",
    "cottage-stone",
  ];
  roadFrontage(ctx, put, poi.x, poi.z, 230, 520, (n, d) =>
    d < 90 ? core[n % core.length]! : homes[n % homes.length]!,
  );
}

/**
 * Model-space points just outside each authored entrance (building-access-routes.json, the
 * building-access-v3 test routes, the terminal's porch steps): kept clear of anything placed
 * later, and level with the building, so a placement never blocks or buries a door.
 */
const ENTRANCE_APRONS: Record<string, Array<[number, number]>> = {
  // The mega hospital's ground-floor doors (build_hospital.mjs, 2026-11-13).
  ...(Object.fromEntries(
    Object.entries(hospitalPlan.blocks).map(([id, b]) => [id, b.aprons]),
  ) as Record<string, Array<[number, number]>>),
  apartment: [[-11, -4.8]],
  barn: [[8.4, 6.25]],
  barracks: [[0, 12]],
  "bauhaus-block": [[0, 6.5]],
  "brick-shop": [[11.5, 0]],
  cabin: [[1.35, 5.8]],
  church: [[0, 6.2]],
  "fire-station": [
    [-9.8, 12],
    [-14.4, -2.6],
  ],
  garage: [
    [3.6, -1.93],
    [-3.6, 1.935],
  ],
  house: [[-1.4, 5]],
  "ind-generic-2": [[-1.45, 3.7]],
  "ind-office-trailer": [[-1.5, 5]],
  "ind-warehouse-1": [[18, -4.38]],
  "ind-warehouse-3": [[6.081, 13.3]],
  "military-hq": [[9.095, 4.6]],
  "rural-diner": [[5.4, 3.7]],
  "rural-house": [[0.05, 5.6]],
  "rural-mobile-home": [[2.4, 2.3]],
  "rural-quonset": [[0, 7.5]],
  "rural-store-1": [[-2.6, 5.7]],
  "rural-store-5": [[-5.2, -3.75]],
  "rural-trailer": [[-2.8, -0.385]],
  "rural-wood-1": [[10.8, 7.15]],
  "rural-wood-4": [[0, 7.5]],
  shed: [[-2.1, 3]],
  "strip-mall": [[22.65, 8.5]],
  // Southern Military Base's posts and Murder Cabins' camp cabin (military.py, 2026-11-09).
  "control-post": [
    [0.8, 7.2],
    [0.8, -7.4],
  ],
  "command-post": [
    [-10, 9.9],
    [14.9, 0],
  ],
  "camp-cabin": [[-0.75, 5.3]],
  // Blackwater Prison's cell house (prison.py): main, back and the wings' end doors.
  "prison-block": [
    [0, 3.4],
    [0, -7.4],
    [-27.4, 0],
    [27.4, 0],
  ],
  // The Millhaven works halls' steel doors (locations.py shells), in their long sides.
  "factory-hall": [
    [8.3, 0],
    [-8.3, 0],
  ],
  "ind-warehouse-4": [
    [0, 7.8],
    [0, -7.8],
  ],
  "ind-warehouse-5": [
    [17.5, 0],
    [-17.5, 0],
  ],
  "ind-smith": [
    [0, 6.9],
    [0, -6.9],
  ],
  townhouse: [[0, 6]],
  warehouse: [
    [0, 24.5],
    [0, -24.5],
  ],
};
// The procedural buildings of the 2026-11-15 locations upgrade (build_locations.mjs).
for (const [id, b] of Object.entries(locationBuildings))
  if (b.aprons.length) ENTRANCE_APRONS[id] = b.aprons as Array<[number, number]>;

/**
 * Places a model on the ground with an overlap test against everything already placed nearby:
 * the low point under its footprint, refused on slopes (`flat`), under water, on a road, a
 * runway or a bridge. Returns whether it was placed.
 */
type GroundPut = (
  model: string,
  x: number,
  z: number,
  turn: Placement["turn"],
  opts?: { margin?: number; flat?: number; onRoad?: boolean; sink?: number },
) => boolean;
function groundPlacer(
  ctx: Context,
  out: Placement[],
  poiId: string,
  cx: number,
  cz: number,
  radius: number,
): GroundPut {
  const taken: Array<[number, number, number, number]> = [];
  /** World points just outside a placement's entrances. */
  const apronsOf = (model: string, x: number, z: number, turn: number) =>
    (ENTRANCE_APRONS[model] ?? []).map(([ax, az]) => {
      const [dx, dz] = turnXZ(ax, az, turn);
      return [x + dx, z + dz] as [number, number];
    });
  const keepClear = ([ax, az]: [number, number]) =>
    taken.push([ax - 1.2, az - 1.2, ax + 1.2, az + 1.2]);
  for (const p of out)
    if (Math.abs(p.x - cx) < radius + 120 && Math.abs(p.z - cz) < radius + 120) {
      const [w, d] = footAt(p.model, p.turn);
      taken.push([p.x - w / 2, p.z - d / 2, p.x + w / 2, p.z + d / 2]);
      apronsOf(p.model, p.x, p.z, p.turn).forEach(keepClear);
    }
  return (
    model,
    x,
    z,
    turn,
    { margin = 1.5, flat = 1.0, onRoad = false, sink = Infinity } = {},
  ) => {
    const [w, d] = footAt(model, turn);
    const box: [number, number, number, number] = [
      x - w / 2 - margin,
      z - d / 2 - margin,
      x + w / 2 + margin,
      z + d / 2 + margin,
    ];
    if (taken.some(([a, b, c, e]) => box[0] < c && box[2] > a && box[1] < e && box[3] > b))
      return false;
    // The centre and the outline every ~4 m (a road can cross a long wall between its corners).
    const pts: Array<[number, number]> = [[x, z]];
    const nx = Math.max(1, Math.ceil(w / 4)),
      nz = Math.max(1, Math.ceil(d / 4));
    for (let i = 0; i <= nx; i++)
      for (const sz of [-1, 1]) pts.push([x - w / 2 + (w * i) / nx, z + (sz * d) / 2]);
    for (let i = 1; i < nz; i++)
      for (const sx of [-1, 1]) pts.push([x + (sx * w) / 2, z - d / 2 + (d * i) / nz]);
    const hs = pts.map(([px, pz]) => ctx.heightAt(px, pz));
    const low = Math.min(...hs);
    if (Math.max(...hs) - low > flat || underwater(ctx.meta, x, z, low)) return false;
    if (onRunway(ctx.meta, x, z, Math.max(w, d) / 2 + 12)) return false;
    if (bridgeDistance(ctx.meta, x, z) < Math.max(w, d) / 2 + 14) return false;
    if (!onRoad && pts.some(([px, pz]) => roadDistance(ctx.meta, px, pz) < 4.6)) return false;
    // Level with the POI's pad: one of its buildings; beyond it, on the terrain like the
    // countryside sites (static-world tests hold POI placements to the pad height).
    const poi = ctx.meta.pois.find((p) => p.id === poiId);
    const onPad =
      poi?.padHeight !== undefined &&
      pts.every(([px, pz]) => Math.abs(ctx.heightAt(px, pz) - poi.padHeight!) < 1.5);
    // (Never over the ground: within 1.5 m of the pad's height counts as on the pad, and where
    // the ground there lies lower than the pad, a model at the pad's height stood in the air,
    // 0.2–1.4 m at the airfield's shelters, Forgotten Ruins' street and the hospital, owner
    // 2026-11-18: "those items is placed above the ground … put them on the ground". It goes
    // down to the ground's lowest point under it, as off the pads.)
    // (Painted markings lie on the ground's highest point under them instead: a 5 cm line laid
    // lower is buried where the ground rises, and its edges come and go through the ground as
    // the camera moves.)
    const markingTop = () => {
      let top = -Infinity;
      for (let i = 0; i <= 12; i++)
        for (let j = 0; j <= 6; j++)
          top = Math.max(top, ctx.heightAt(x - w / 2 + (w * i) / 12, z - d / 2 + (d * j) / 6));
      return top;
    };
    const y = model === "lot-lines" ? markingTop() : onPad ? Math.min(poi!.padHeight!, low) : low;
    // `sink`: how far the model may stand into the ground at the pad's height (a stilt house's
    // stairs and stilts read wrong buried where the ground rises above the pad).
    if (low - y > sink) return false;
    // Its doors: outside them, clear of everything and level with the building (never dug in).
    const doors = apronsOf(model, x, z, turn);
    for (const [ax, az] of doors) {
      if (
        taken.some(([a, b, c, e]) => ax > a - 0.6 && ax < c + 0.6 && az > b - 0.6 && az < e + 0.6)
      )
        return false;
      // A step up of at most ~0.33 m onto the floor (some sit 0.12 m proud), never a ledge.
      const rise = y - ctx.heightAt(ax, az);
      if (rise > 0.2 || rise < -0.3) return false;
    }
    out.push({
      model,
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi: onPad ? poiId : "countryside",
    });
    taken.push(box);
    doors.forEach(keepClear);
    return true;
  };
}

/**
 * Buildings along every road within `radius` of (cx, cz), both sides, set back from the kerb
 * and facing the road (quarter turns: the nearest), `pick(n, distance from the centre)` for the
 * model; a car at the kerb now and then. Deterministic (`salt`).
 */
function roadFrontage(
  ctx: Context,
  put: GroundPut,
  cx: number,
  cz: number,
  radius: number,
  salt: number,
  pick: (n: number, d: number) => string,
  density = 0.8,
) {
  let n = 0;
  for (const road of ctx.meta.roads) {
    const half = road.width / 2;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 1)) continue;
      const dx = (bx - ax) / len,
        dz = (bz - az) / len;
      for (const side of [-1, 1] as const) {
        const nx = -dz * side,
          nz = dx * side;
        // Face the road: the model's front (+z at turn 0) points back along −n.
        const fx = -nx,
          fz = -nz;
        const turn = (
          Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : fz > 0 ? 0 : 2
        ) as Placement["turn"];
        for (let t = 2; t < len - 2;) {
          const px = ax + dx * t,
            pz = az + dz * t;
          const dist = Math.hypot(px - cx, pz - cz);
          if (dist > radius) {
            t += 6;
            continue;
          }
          const h = hash(salt + k * 7 + (side > 0 ? 1 : 0), Math.round(px) * 31 + Math.round(pz));
          const model = pick(n++, dist);
          const [w, d] = footAt(model, turn);
          const front = Math.abs(nx) > Math.abs(nz) ? d : w,
            depth = Math.abs(nx) > Math.abs(nz) ? w : d;
          const setback = half + 2.5 + hash(salt + 3, n) * 3;
          if (
            h < density &&
            put(model, px + nx * (setback + depth / 2), pz + nz * (setback + depth / 2), turn)
          ) {
            if (hash(salt + 5, n) < 0.25) {
              const car = hash(salt + 6, n) < 0.5 ? "car-sedan" : "car-pickup";
              const along = Math.abs(dx) > Math.abs(dz);
              put(
                car,
                px + nx * (half - 1.3),
                pz + nz * (half - 1.3),
                (along ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3) as Placement["turn"],
                { margin: 0.5, flat: 1.5, onRoad: true },
              );
            }
            t += front + 3 + hash(salt + 7, n) * 6;
          } else t += 4;
        }
      }
    }
  }
}

/** West Point (C9/D9): the red-roofed compound at the island's western end. */
function westPoint(poi: Poi, out: Placement[], ctx: Context) {
  const { at } = builder(poi, out);
  at("fire-station", 0, 0, 0);
  at("garage", 24, -8, 1);
  at("container-20", -22, 10, 1);
  at("car-pickup", 18, 12, 0);
  // Owner, 2026-11-08: one fire station on a bare pad. The compound gets its yard (a water tower,
  // fuel, a radio mast, sheds and stores) and a hamlet along the roads up the hill.
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 200);
  const yard: Array<[string, number, number, Placement["turn"]]> = [
    ["water-tower", -24, -18, 0],
    ["fuel-tank", 26, 18, 1],
    ["radio-tower", -34, 22, 0],
    ["shed", 32, -22, 1],
    ["rural-quonset", -40, -4, 1],
    ["container-40", -10, 26, 0],
    ["container-20", 4, 26, 0],
    ["hay-bales", 12, -26, 0],
    ["wreck-car", 40, 4, 1],
    ["dumpsters", -18, 18, 0],
  ];
  for (const [m, dx, dz, turn] of yard)
    put(m, poi.x + dx, poi.z + dz, turn, { margin: 0.8, flat: 1.6 });
  const homes = ["rural-house", "house", "barn", "rural-house", "cabin", "bungalow"];
  roadFrontage(ctx, put, poi.x, poi.z, 190, 530, (n) => homes[n % homes.length]!, 0.7);
}

/**
 * Island Airfield (I9): a small civilian airstrip on the Superstore island, as on the concept
 * map (a Verdansk-style Superstore island, not a military island; the military base is on the
 * mainland at G7): a row of hangars along the north side, the control tower and a few
 * buildings in the middle, fuel and freight. The runway passes ~85 m south-west of the centre.
 */
function airfield(poi: Poi, out: Placement[], ctx: Context) {
  const { at, scatter } = builder(poi, out);
  at("hangar-j", -150, -170, 0);
  // The middle two: the procedural maintenance hangar, doors to the runway (owner, 2026-11-22:
  // the Sketchfab "hangar" here was imported at a tenth of its triangles and stood broken).
  // (The eastern one 13 m east of the old hangar's centre: smaller, it clears the apron road
  // that ran under the old one's corner.)
  at("air-hangar", -70, -160, 0);
  at("air-hangar", 18, -162, 0);
  at("hangar-j", 85, -170, 0);
  at("warehouse", 160, -150, 0);
  at("atc-tower", -90, -60, 0);
  at("fire-station", -30, -70, 0);
  at("brick-shop", 30, -60, 0);
  at("warehouse", 100, -60, 1);
  for (let i = 0; i < 3; i++) at("fuel-tank", -160, -90 + i * 14, 0);
  for (let i = 0; i < 3; i++) at("container-20", 160, -90 + i * 4, 0);
  at("container-40", 150, -40, 0);
  at("forklift", 135, -45, 1);
  scatter("pallets", 8, 60, -110, 50, 14, 301);
  scatter("boxes", 6, 60, -110, 50, 14, 302);
  at("car-pickup", -50, -100, 0);
  at("car-sedan", -40, -100, 0);
  airfieldPolish(poi, out, ctx);
}

/**
 * The airfield beyond its hangar row (owner, 2026-11-08: "audit the rest of the island, the
 * airstrip …, polish the entire island"): the apron and the concrete round it were empty. A cargo
 * plane and a helicopter on the apron (big cover), ground vehicles and freight by the hangars, a
 * logistics terminal with its car park on the west side, a fuel farm, and a cargo district of
 * warehouses, container stacks and parked rigs along the roads west of the field. Everything is
 * kept off the runway and the roads.
 */
function airfieldPolish(poi: Poi, out: Placement[], ctx: Context) {
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 700);
  const at = (model: string, dx: number, dz: number, turn: Placement["turn"] = 0, flat = 1.2) =>
    put(model, poi.x + dx, poi.z + dz, turn, { margin: 1, flat });
  // The apron (between the buildings and the runway; it widens to the west).
  at("cargo-plane", -100, 45, 0, 2);
  at("helideck", -235, 15, 0, 1.5);
  at("chinook", -232, 60, 1, 2);
  for (const [m, dx, dz, turn] of [
    ["box-truck", 40, -22, 0],
    ["cargo-van", 62, -24, 0],
    ["tow-truck", -58, -22, 0],
    ["container-20", -20, -30, 0],
    ["container-20", -12, -30, 0],
    ["box-truck", -150, 10, 1],
    ["burned-car-b", -60, 20, 1],
    ["ambulance", -2, -6, 0],
    ["semi-cab", 120, -20, 1],
    ["reefer-trailer", 132, -20, 1],
  ] as Array<[string, number, number, Placement["turn"]]>)
    at(m, dx, dz, turn);
  for (let i = 0; i < 6; i++) at("pallets", -120 + i * 4, -40, 0);
  for (let i = 0; i < 4; i++) at("boxes", 70 + i * 3, -35, 1);
  /** The first of the candidate spots that takes the model. */
  const first = (model: string, turn: Placement["turn"], spots: number[][], flat = 1.5) =>
    spots.some(([dx, dz]) => at(model, dx!, dz!, turn, flat));
  // The passenger terminal, airliner and light aircraft (owner's 2026-11-08 downloads). The
  // terminal is the procedural one since 2026-11-22 (owner: "not completed/incorrect built": the
  // Gore Bay download was imported at a tenth of its triangles, its walls torn).
  first("air-terminal", 0, [
    [-330, -40],
    [-300, -20],
    [-360, -70],
  ]);
  first(
    "airliner",
    0,
    [
      [-190, 70],
      [-260, 90],
      [-300, 60],
    ],
    2,
  );
  first(
    "bizjet",
    0,
    [
      [-30, 30],
      [10, 20],
      [-40, 50],
      // (The joined-up road network, 2026-11-05, brings the access road across the first
      // three spots.)
      [0, 40],
      [10, 30],
      [-10, 40],
    ],
    2,
  );
  first("plane-shelter", 0, [
    [60, 10],
    [90, 0],
  ]);
  first(
    "cessna-172",
    0,
    [
      [35, 12],
      [110, -2],
    ],
    2,
  );
  first(
    "cessna-172",
    1,
    [
      [-180, -20],
      [-200, 0],
    ],
    2,
  );
  first(
    "cessna-402",
    0,
    [
      [170, -25],
      [-140, 35],
    ],
    2,
  );
  first("fuel-truck", 1, [
    [-150, 55],
    [-130, 60],
  ]);
  first("fuel-truck", 0, [
    [-190, -60],
    [-175, -55],
  ]);
  first("oil-tanker", 0, [
    [-240, -170],
    [-250, -140],
  ]);
  for (let i = 0; i < 6; i++)
    first("bag-cart", 0, [
      [-300 + i * 3, 0],
      [-300 + i * 3, 10],
    ]);
  first("windsock", 0, [
    [150, 40],
    [130, 50],
    [-380, 200],
  ]);
  first(
    "plane-wreck",
    1,
    [
      [-380, 260],
      [-420, 230],
      [-330, 300],
    ],
    2,
  );
  // Logistics terminal with its car park, on the west side of the field.
  at("ind-terminal", -270, -110, 0, 1.5);
  for (const dz of [-74, -52]) {
    if (!at("lot-lines", -270, dz, 0, 1.5)) continue;
    for (let b = 0; b < 13; b++)
      for (const side of [-1, 1]) {
        const h = hash(540 + dz, b * 2 + side);
        if (h > 0.3) continue;
        const model = BAY_CARS.find(([, p]) => hash(541 + dz, b + side * 3) < p)![0];
        const bx = -270 - 18.2 + (b + 0.5) * 2.8;
        if (LONG_Z.has(model)) at(model, bx, dz + side * 3, side > 0 ? 0 : 2, 2);
        else at(model, bx, dz + side * 2.7, side > 0 ? 1 : 3, 2);
      }
  }
  // Fuel farm behind the fuel tanks, fenced.
  at("ind-tank", -215, -150, 0, 1.5);
  at("ind-tank", -215, -120, 0, 1.5);
  // The cargo district west of the field: warehouses, a hangar, site offices and container
  // stacks along the roads; rigs parked between them.
  const industry = [
    "ind-warehouse-1",
    "warehouse",
    "ind-warehouse-3",
    "container-40",
    "ind-warehouse-1",
    "container-40",
    "ind-office-trailer",
    "warehouse",
    "ind-hangar",
    "ind-warehouse-3",
    "container-40",
  ];
  roadFrontage(
    ctx,
    put,
    poi.x - 470,
    poi.z - 80,
    360,
    550,
    (n) => industry[n % industry.length]!,
    0.4,
  );
  // Mixed buildings along the roads north and east of the field (it was all bare concrete).
  const mixed = [
    "ind-warehouse-3",
    "rural-store-5",
    "rural-quonset",
    "brick-shop",
    "rural-store-1",
  ];
  roadFrontage(ctx, put, poi.x + 120, poi.z - 260, 260, 560, (n) => mixed[n % mixed.length]!, 0.45);
  for (let i = 0; i < 10; i++) {
    const x = poi.x - 560 + hash(570, i) * 260,
      z = poi.z - 260 + hash(571, i) * 300;
    if (put("reefer-trailer", x, z, 0)) put("semi-cab", x, z - 6.75 - 3.71 - 0.6, 0);
  }
}

/** Shared context for layouts that need the world beyond their own POI (roads, ground). */
type Context = {
  meta: WorldMeta;
  heightAt: (x: number, z: number) => number;
  /** Land-cover class id (landcover.ts): 0 water, 1 sand, 2 grass, 3 field, 4 forest, … */
  coverAt: (x: number, z: number) => number;
};

/** Road segments bucketed in a 64 m grid (built once per world metadata object). */
const ROAD_CELL = 64;
const roadIndex = new WeakMap<WorldMeta, Map<number, number[]>>();
function roadSegments(meta: WorldMeta) {
  let index = roadIndex.get(meta);
  if (index) return index;
  index = new Map();
  for (const r of meta.roads)
    for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, az] = r.points[k]!,
        [bx, bz] = r.points[k + 1]!;
      for (
        let cz = Math.floor(Math.min(az, bz) / ROAD_CELL);
        cz <= Math.floor(Math.max(az, bz) / ROAD_CELL);
        cz++
      )
        for (
          let cx = Math.floor(Math.min(ax, bx) / ROAD_CELL);
          cx <= Math.floor(Math.max(ax, bx) / ROAD_CELL);
          cx++
        ) {
          const key = cz * 4096 + cx;
          let list = index.get(key);
          if (!list) index.set(key, (list = []));
          list.push(ax, az, bx, bz);
        }
    }
  roadIndex.set(meta, index);
  return index;
}

/** Length (m) of segment a→b inside the rectangle [x0, x1] × [z0, z1] (Liang–Barsky). */
function clippedLength(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
) {
  let t0 = 0,
    t1 = 1;
  const dx = bx - ax,
    dz = bz - az;
  for (const [p, q] of [
    [-dx, ax - x0],
    [dx, x1 - ax],
    [-dz, az - z0],
    [dz, z1 - az],
  ] as const) {
    if (p === 0) {
      if (q < 0) return 0;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dz) : 0;
}

/**
 * Whether a road's centreline crosses the rectangle (road audit 2026-11-11: the samples a
 * footprint was checked at lay 11-21 m apart on a big building, and a 7 m street ran between
 * them, through the building).
 */
function roadInRect(meta: WorldMeta, x0: number, z0: number, x1: number, z1: number) {
  const index = roadSegments(meta);
  for (let cz = Math.floor(z0 / ROAD_CELL); cz <= Math.floor(z1 / ROAD_CELL); cz++)
    for (let cx = Math.floor(x0 / ROAD_CELL); cx <= Math.floor(x1 / ROAD_CELL); cx++) {
      const list = index.get(cz * 4096 + cx);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 4)
        if (clippedLength(list[k]!, list[k + 1]!, list[k + 2]!, list[k + 3]!, x0, z0, x1, z1) > 0)
          return true;
    }
  return false;
}

/** Distance from a world point to the nearest road centreline, or `limit` if none is closer. */
function roadDistance(meta: WorldMeta, x: number, z: number, limit = 40) {
  const index = roadSegments(meta);
  let best = limit;
  for (
    let cz = Math.floor((z - limit) / ROAD_CELL);
    cz <= Math.floor((z + limit) / ROAD_CELL);
    cz++
  )
    for (
      let cx = Math.floor((x - limit) / ROAD_CELL);
      cx <= Math.floor((x + limit) / ROAD_CELL);
      cx++
    ) {
      const list = index.get(cz * 4096 + cx);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 4) {
        const ax = list[k]!,
          az = list[k + 1]!,
          vx = list[k + 2]! - ax,
          vz = list[k + 3]! - az,
          len2 = vx * vx + vz * vz || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2));
        best = Math.min(best, Math.hypot(x - ax - vx * u, z - az - vz * u));
      }
    }
  return best;
}

/** Footprints (x, z extent in m at turn 0, models.json sizes rounded up) of town buildings. */
const FOOT: Record<string, [number, number]> = {
  ...PARKED_FOOT,
  // Big models the placers did not know the size of (a hospital landed against a 43 × 83 m
  // clinic block, 2026-11-08): their real footprints.
  "ind-building-10": [43.5, 83.3],
  // (2026-11-11 location upgrades: small kit set in rows and nests.)
  "rock-big-1": [7, 5],
  "rock-big-2": [8.9, 9],
  "pipe-stack": [1.6, 2.3],
  "cement-pallet": [1, 1.3],
  checkpoint: [4.5, 4.1],
  // (2026-11-11 strait: bridgeheads and shores.)
  "bridge-booth": [5.7, 5.8],
  "bridge-lookout": [2.2, 2.2],
  "bridge-guardtower": [6.2, 6.1],
  "roadside-motel": [37.1, 17.1],
  "motel-sign": [2.1, 6.3],
  "rest-shelter": [10.4, 8.6],
  "payphone-booth": [1.2, 1.2],
  "modular-motel": [24.5, 11],
  "roadside-gas": [12.9, 17.5],
  "fuel-dispenser": [0.6, 1.3],
  "road-pole": [0.5, 0.5],
  "bridge-watchtower": [5.9, 5.3],
  tetrapod: [2.4, 2.6],
  "shore-breakwater": [92, 17.2],
  "shore-slab": [11.8, 8.7],
  "shore-cliff-a": [11, 17.3],
  "shore-cliff-b": [9.6, 8.5],
  driftwood: [6.5, 7],
  "beach-wreck": [6.1, 13],
  watchtower: [4.4, 4.4],
  "guard-tower": [5, 4.6],
  "road-barrier": [1.7, 2.3],
  "military-crate": [0.9, 1.6],
  hesco: [1.3, 1.3],
  "radar-truck": [5.8, 10],
  // (2026-11-11 location models.)
  "stone-crusher": [9, 8.4],
  "mine-cart": [1.1, 2.2],
  "chemical-tank": [2.9, 6.5],
  "security-booth": [2.9, 3],
  wharf: [30, 29.9],
  "old-pier": [18.2, 40],
  "treatment-plant": [25.1, 60],
  "coastal-bunker": [15.3, 22],
  "transformer-booth": [8, 4.4],
  "military-hq": [40.2, 33.7],
  barracks: [11.8, 19.6],
  tent: [11.2, 10.6],
  "ind-portal-crane": [9.4, 20.9],
  "radio-mast": [11.7, 11.8],
  pier: [8.2, 24],
  awning: [10.3, 4.8],
  yc130: [40.4, 29.4],
  // Landmarks (2026-11-08): railways, port, power station, hospital, schools, salvage, graves.
  "fire-hydrant": [0.5, 0.5],
  "gravel-mound": [6.8, 11],
  // Location polish (2026-11-09): the quarry pit, Iron Peaks, Pine Ridge, Northstar's yards.
  conveyor: [42, 5.9],
  "cable-reel": [2, 2],
  "con-pipe-long": [2.3, 4],
  "quarry-face": [14, 11.2],
  // The owner's 2026-11-11 downloads (eastport-v1): Eastport's hut and boats, mountain rock.
  "fishing-hut": [4.3, 7],
  // (2026-11-11 estates: art/br/fitout/estates.py.)
  "pool-villa": [34.7, 35],
  "modern-house": [36, 15.2],
  "cove-yacht": [8.2, 40],
  "swimming-pool": [16.4, 12],
  "lifeguard-tower": [4.4, 6.3],
  parasol: [2.8, 3.3],
  surfboards: [3, 1],
  fountain: [1.2, 1],
  "small-motorboat": [5.2, 1.7],
  "oselvar-boat": [1.6, 6],
  "sea-cliff": [30, 19.6],
  "big-boulder": [5.7, 6],
  "rock-scan-15": [3, 1],
  "mine-entrance": [36, 13.9],
  "old-hut": [6.2, 7.8],
  "log-cabin": [6.3, 4.4],
  "privacy-fence": [2.72, 0.08],
  "privacy-fence-broken": [2.72, 0.08],
  ifv: [3.4, 7],
  "rail-track": [4, 2.9],
  "diesel-loco": [3.6, 16],
  boxcar: [4.8, 13],
  "old-wagon": [2.3, 12],
  "rail-depot": [16.4, 27.2],
  "rail-crossing": [2.8, 0.7],
  "port-crane": [42.7, 19.6],
  "cargo-ship": [13.2, 70],
  "container-ship": [22.1, 150],
  "brick-substation": [7.1, 10.5],
  "transformer-kiosk": [3.2, 4.2],
  transformer: [1.6, 0.7],
  "smoke-stacks": [13.3, 3],
  // The mega hospital's blocks and sky bridges (2026-11-13, build_hospital.mjs).
  "hosp-main": [98, 20],
  "hosp-west": [20, 70],
  "hosp-east": [20, 70],
  "hosp-er": [91, 20],
  "hosp-bridge-14": [14, 3.7],
  "hosp-bridge-60": [60, 3.7],
  school: [62, 52.7],
  "basketball-hoop": [2.7, 1.8],
  bleacher: [6, 7],
  "junk-pile": [8, 8],
  "scrap-pile": [3, 2],
  "rust-sedan": [2.9, 4.8],
  "school-bus": [4.4, 11],
  btr: [7.7, 2.9],
  "church-ruins": [18.3, 8.7],
  "crashed-truck": [4.7, 6.5],
  "grave-row": [3.2, 2.5],
  "range-target": [2.4, 0.3],
  "range-booth": [1.1, 0.7],
  chapel: [12, 6.8],
  "sat-dish": [5.5, 6.1],
  tank: [3.6, 9.5],
  "traffic-signal": [7.3, 0.7],
  tires: [1.3, 1.3],
  "oil-drums": [1.9, 1.8],
  // The open country (wildlands): relief, ruins and story spots.
  "abbey-ruins": [44, 16.5],
  "arch-ruins": [17.5, 4.1],
  "fire-lookout": [9.4, 9],
  pylon: [14.4, 7.1],
  "wind-pump": [4.2, 5.1],
  "rail-tank": [2.7, 12],
  excavator: [3.9, 9.9],
  "wreck-sedan": [5.2, 2.7],
  "rust-container": [12.2, 6.4],
  outhouse: [1.3, 1.6],
  "log-pile-s": [3.2, 1.2],
  "log-stack": [4.9, 8],
  "ruined-cabin": [5.4, 6],
  "rock-tall": [5.6, 6],
  "rock-grey": [4.5, 3.7],
  "river-rock-a": [2.6, 3],
  "rock-cluster": [3.8, 5],
  house: [12.2, 7.7],
  "rural-house": [7.1, 8],
  "rural-wood-1": [21.3, 17.5],
  "rural-wood-4": [27.9, 14.7],
  "rural-store-1": [8.5, 12.8],
  "rural-store-5": [8.6, 20.3],
  "brick-shop": [24.4, 7.4],
  "rural-diner": [18.5, 9.2],
  "fire-station": [31.5, 23.8],
  garage: [5.3, 8.2],
  "rural-mobile-home": [6.8, 11.6],
  shed: [6.2, 4.2],
  "ind-warehouse-1": [34, 13.6],
  "ind-warehouse-3": [24.6, 25.4],
  warehouse: [16.2, 46.5],
  "ind-generic-2": [5.1, 4.8],
  "rural-quonset": [9.6, 12.7],
  barn: [19, 19],
  "ind-office-trailer": [11.5, 6],
  cabin: [7.8, 9.2],
  "ind-factory": [46.7, 95.5],
  "ind-hangar": [50, 60.2],
  "ind-building-1": [27.2, 47.7],
  "ind-watertower": [10, 10],
  "ind-tank": [17.9, 18],
  "container-40": [12.2, 3.8],
  "container-20": [6, 3.2],
  "ind-silo": [3.2, 3.4],
  "fuel-tank": [8, 9.2],
  "rural-trailer": [3, 10.1],
  dumpsters: [5.1, 2.2],
  "hay-bales": [3.7, 2.6],
  "car-cruiser": [5.3, 2],
  "car-pickup": [5.1, 2.2],
  boxes: [1.7, 1.3],
  sandbags: [9.3, 10.4],
  "barbed-barrier": [5.4, 1.8],
  forklift: [1.2, 3.4],
  pallets: [2.6, 3.9],
  jersey: [1, 2.2],
  "bauhaus-block": [18.2, 10.9],
  // 20 × 12 m walls; the balcony band adds 1.4 m on its front (kept symmetric here).
  apartment: [20.4, 15.2],
  townhouse: [10.2, 10.2],
  bungalow: [11.4, 8.2],
  "police-station": [18.2, 12.2],
  // The canopy and the roof stair stick out: front +9.8 m, east +23.3 m (kept symmetric).
  "strip-mall": [46.6, 19.6],
  // The owner's 2026-11-04 downloads (art/br/assets/kit.json).
  church: [8.6, 10.4],
  playground: [9, 6.8],
  gazebo: [3.6, 4.3],
  "picnic-table": [1.9, 1.9],
  trampoline: [3.4, 3.4],
  "dog-house": [1.2, 1.4],
  "trash-can": [1.1, 0.9],
  "phone-booth": [1, 1],
  "bus-stop": [2.2, 4.4],
  "gas-pump": [0.7, 0.4],
  "grain-silo": [6.7, 6.7],
  "silo-cluster": [24.7, 34.7],
  "old-barn": [16, 12.1],
  "orchard-tree": [3.2, 4],
  "chicken-coop": [3.5, 3.1],
  "sniper-mast": [7, 7],
  lighthouse: [28.6, 20.6],
  "tower-crane": [7.7, 7.7],
  "dump-truck": [2.5, 6.5],
  // Island polish (2026-11-08).
  "ind-terminal": [53.6, 16],
  helideck: [22.6, 22.8],
  chinook: [20.5, 30],
  "cargo-plane": [40.5, 29.5],
  airliner: [32.4, 34],
  "cessna-172": [11, 8.2],
  "cessna-402": [12.8, 10.5],
  bizjet: [19.4, 22],
  carousel: [4.4, 4.5],
  swings: [6.4, 5.9],
  bench: [2, 0.5],
  payphone: [0.9, 0.9],
  "old-bridge": [2.7, 19],
  "rusty-truck": [2.6, 5.5],
  "boat-wreck": [5.4, 2],
  "tent-dome": [2.4, 2.4],
  "plane-shelter": [21.1, 12],
  "plane-wreck": [4, 13.5],
  "bag-cart": [1.5, 3],
  "fuel-truck": [2.5, 8.5],
  "oil-tanker": [19, 2.9],
  "hunting-stand": [2.6, 4],
  "mossy-log": [4.2, 1.4],
  stump: [1.6, 1.6],
  "tent-canvas": [4.2, 2.9],
  campfire: [3, 2.3],
  "hangar-j": [62, 90],
  "atc-tower": [8.2, 8.2],
  "semi-cab": [3.6, 7.5],
  "reefer-trailer": [2.7, 13.6],
  "box-truck": [6.1, 2.7],
  "cargo-van": [2.5, 5.8],
  "tow-truck": [5.7, 2.1],
  ambulance: [5.1, 2.4],
  "wreck-bus": [11.1, 3],
  "burned-car-b": [2, 4.6],
  "crashed-car": [3.3, 4.9],
  cadillac: [1.9, 5.7],
  lookout: [6.1, 7.4],
  campsite: [12, 12],
  log: [4.6, 1.8],
  "wreck-car": [2.3, 4.9],
  "street-lamp": [4.2, 1.2],
  "car-sedan": [4.8, 1.8],
  "lot-lines": [36.4, 10.4],
  // The 2026-11-09 location audit's downloads.
  "gantry-crane": [25, 14.8],
  stretcher: [0.7, 2.2],
  wheelchair: [0.8, 1.1],
  "oxygen-tank": [0.4, 0.4],
  buoy: [0.7, 0.7],
  "army-tent": [7.5, 7.5],
  "medical-tent": [4.5, 6],
  "factory-hall": [14.6, 26],
  "ind-warehouse-4": [42.1, 13.6],
  "ind-warehouse-5": [33, 55],
  "ind-smith": [18.3, 11.8],
  "ind-loadbay": [14.9, 27.8],
  "ind-tank-2": [19.8, 19.8],
  "ind-substation": [11.8, 4.4],
  "water-tower": [5.1, 4.8],
  "radio-tower": [5.1, 5.1],
  "gas-forecourt": [21.7, 16.8],
  windmill: [11.9, 5.5],
  // Blackwater Prison and Riverwood (2026-11-09 audit downloads).
  "prison-block": [52, 13.1],
  floodlight: [2.3, 4.7],
  "yard-shelter": [5.7, 8.5],
  "cell-bars": [3.5, 0.2],
  "prison-bed": [0.8, 2],
  sawmill: [10.6, 11.4],
  "river-shack": [4.5, 5],
  motorboat: [2.3, 4.4],
  "plank-stack": [1.7, 3],
  "lot-light": [4.5, 0.8],
  // Southern Military Base and Murder Cabins (2026-11-09 audit downloads).
  humvee: [2.7, 4.9],
  "mil-truck": [2.2, 7.4],
  "mil-jeep": [2.2, 4],
  "mil-armoured-car": [2.9, 5.7],
  "air-raid-bunker": [6, 14.2],
  "ammo-stack": [4.9, 4.9],
  "control-post": [19.9, 12.9],
  "command-post": [28.5, 18.5],
  "field-hangar": [21.1, 11.9],
  "camp-cabin": [10.5, 9.2],
  "swamp-shack": [8, 4.1],
  "camp-gear": [4, 4],
  canoe: [0.9, 4.6],
  "archery-target": [0.9, 0.4],
  "camper-van": [1.8, 4.5],
  "camp-dock": [8.4, 14],
  arena: [186, 150],
  "rail-station": [48.2, 15.4],
  "station-platform": [123.6, 7.2],
  "passenger-car": [2.24, 20.5],
  "signal-box": [14, 11.8],
  "platform-bench": [1.56, 0.57],
  "ticket-office": [2.2, 1.4],
  "crowd-barrier": [3.6, 0.8],
  "police-barrier": [2, 1.8],
  "parking-deck": [24, 21.2],
  "pitch-lines": [105, 68],
  "condo-club": [31.2, 28.5],
  // Downtown and the Stadium (2026-11-13 downloads, models.downtown-v1.json sizes).
  "score-hut": [8, 6.2],
  goal: [7.3, 2.6],
  "hotdog-cart": [1.7, 2.4],
  "coffee-cart": [0.9, 2.4],
  "tram-shelter": [2.4, 6],
  "city-lamp": [0.6, 1.6],
  "phone-booth-2": [0.8, 0.7],
  "kiosk-rusty": [3.6, 3.2],
  kiosk: [3.2, 3.0],
  "bench-modern": [1.8, 0.8],
  "bench-park": [1.8, 0.9],
  "wheelie-bins": [0.8, 3.4],
  "city-bin": [0.7, 0.7],
  "atm-2": [0.6, 0.6],
  "billboard-tall": [11.0, 5.9],
  "sign-gantry": [1.4, 12],
  "jersey-scan": [3, 1.4],
  taxi: [5, 2.0],
  "town-bus": [11.5, 2.8],
  "computer-desk": [1.3, 1.6],
  "desk-set": [2, 1.7],
  // Blackwater Prison, the flagship (2026-11-14).
  "bw-keep": [110, 55],
  "bw-quay": [152, 97],
  "bw-bridge": [6.2, 18],
  "bw-tower": [15.8, 15.8],
  "bw-cliff-18": [14, 12.3],
  "bw-cliff-7": [16, 9.5],
  "bw-cliff-23": [10, 5.1],
  "bw-rockface-a": [22, 5.1],
  "bw-rockface-b": [14, 2.9],
  "bw-armored": [2.7, 6.3],
  "bw-police-heli": [11.4, 12.5],
  "bw-greenhouse": [16, 7.9],
  "bw-firing-tower": [6.8, 6.8],
  "bw-bunker": [9, 6.2],
  "bw-scaffold": [3.7, 1.3],
  "bw-fence": [0.4, 3.9],
  "bw-post": [7, 7],
  // The Downtown metro (2026-11-14): the owner's downloads.
  "car-wash": [56, 39.7],
  "car-showroom": [18, 11],
  conservatory: [21.3, 10.4],
  "tennis-court": [25, 30],
  "skate-ramp": [10.4, 4.7],
  "skate-wedge": [10.4, 7.3],
  "skate-rail": [3.1, 0.7],
  // The locations upgrade (2026-11-15): the owner's downloads for Eastport's harbour, the
  // military base, the airfield and the villages (the procedural buildings come from
  // location-buildings.json below).
  "port-bus": [12.0, 4.0],
  apache: [17.7, 13.9],
  "e7-awacs": [35.7, 33.8],
  "mooring-bollard": [0.8, 0.8],
  "d30-howitzer": [7.3, 8.0],
  f16: [15.0, 13.7],
  "lct-ferry": [7.0, 40.0],
  a10: [17.5, 17.4],
  mi24: [18.0, 12.9],
  tugboat: [11.5, 28.0],
  "reach-stacker": [12.0, 7.4],
  sailboat: [10.0, 3.5],
  "trawler-big": [6.3, 26.0],
  "sts-crane": [95.3, 25.2],
  "straddle-carrier": [18.9, 9.2],
  trawler: [20.0, 5.1],
  "fishing-ship": [15.0, 30.0],
  "stair-truck": [3.5, 9.0],
  cessna172: [11.0, 8.7],
  cessna310: [11.3, 10.0],
  gulfstream: [29.0, 30.0],
  "pier-hut": [12.0, 10.8],
  "lifeguard-hut": [4.6, 8.6],
  "market-props": [22.4, 5.8],
  "maz-uragan": [3.2, 14.7],
  patriot: [10.5, 5.8],
  "private-jet": [20.0, 19.3],
  sx2190: [2.6, 9.5],
  a320: [34.2, 37.6],
  // Forgotten Ruins (2026-11-17): the owner's downloads (trees by their trunks).
  "coconut-palm": [2.0, 2.0],
  "bald-cypress": [2.0, 2.0],
  "banana-plant": [3.1, 3.0],
  "banana-grove": [12.2, 11.9],
  "palm-tall": [2.0, 2.0],
  "palm-fan": [2.0, 2.0],
  "palm-short": [2.6, 2.5],
  "palm-young-a": [3.7, 3.5],
  "palm-young-b": [3.0, 3.3],
  "palm-clump": [6.1, 6.5],
  "tall-tree": [2.0, 2.0],
  // East Works (2026-11-17): the owner's downloads.
  "ew-smoke-stacks": [3.3, 11],
  "ew-cooling-tower": [13.4, 8],
  "ew-tank-farm": [25.5, 30],
  "ew-horizontal-tank": [12, 4.3],
  "ew-boiler": [1.6, 1.6],
  "ew-machine": [2.2, 4.3],
  "ew-control-cabinet": [0.6, 0.9],
  "ew-electrical-box": [1.15, 1.0],
  "ew-warning-light": [0.21, 0.12],
  "ew-conveyor": [8, 2.1],
  "ew-roller": [3, 1.1],
  "ew-pipe-bend": [7.6, 7.3],
  "ew-pipe-run": [2.8, 14.6],
  "ew-valve": [0.7, 0.43],
  "torch-stake": [0.4, 0.4],
  "torch-medieval": [0.2, 0.36],
  "torch-holder": [0.31, 0.35],
  "torch-rusty": [0.34, 0.31],
  "chac-mool": [1.7, 0.8],
  skeleton: [0.7, 1.8],
  "old-ladder": [1.8, 2.1],
  "jungle-rock-a": [2.7, 3],
  "jungle-rock-b": [2.5, 2.8],
  "fern-grass": [3.6, 3.6],
  "fern-big": [2.7, 2.8],
  "fern-small": [1.7, 1.7],
  "bounce-cap": [2.4, 3.2],
  "big-bush": [4.5, 1.3],
  "bush-round": [2.0, 0.9],
  "tropical-plant": [0.9, 0.9],
  "vines-hanging": [2.7, 1.3],
  "vine-branch": [1.3, 1.4],
  "vine-branch-b": [2.9, 2.5],
  "aztec-shrine": [5, 4.0],
  "lily-pad": [4.0, 4],
  "mossy-stones-b": [0.9, 0.7],
  "mossy-stones-c": [1, 0.9],
  "aztec-pillar": [0.8, 0.8],
  "treasure-chest": [1.4, 0.7],
  "wooden-crate": [0.9, 0.6],
  "rope-bridge": [2.2, 16.4],
  "ancient-vase": [0.4, 0.3],
  "willys-jeep": [1.7, 3.4],
  "red-banner": [1.1, 0.2],
  "skull-pile": [1.4, 1.3],
  "rusty-house": [8.0, 10],
  "tree-jungle": [2.5, 2.5],
  "tree-palm": [2.5, 2.5],
  "palm-small": [3.8, 3.4],
  "bamboo-clump": [2.8, 2.8],
  alocasia: [2.7, 2.8],
  "elephant-ear": [3.9, 4.1],
  "pink-plant": [0.9, 0.8],
  "jungle-tall-plant": [1.4, 1.1],
  "jungle-fan-plant": [1.8, 2.2],
  "jungle-bulb-plant": [1.7, 1.5],
  "jungle-thistle": [1.8, 1.8],
  "jungle-fern": [2.2, 1.8],
  "fern-sword": [2.8, 2.8],
  "fern-cluster": [2.8, 2.9],
  "fern-beech": [1.7, 1.5],
  "fern-tall": [3.1, 2.6],
  "grass-tall": [2.2, 2.2],
  "rainforest-log": [6.0, 13],
  "rainforest-log-b": [6.3, 15],
  "monstera-a": [3.2, 2.5],
  "aztec-god": [3.8, 1.2],
  "dead-trunk": [1.9, 1.7],
  kukulcan: [33.5, 34],
  "root-rock": [16, 12.9],
  lotus: [0.9, 1],
  "mangrove-roots": [1.5, 1.2],
  "mossy-rock-b": [4.4, 5],
  "mossy-rock-c": [2.2, 2.5],
  "mossy-stones": [1.2, 0.9],
  "ruined-temple-prop": [8, 6.8],
  "jungle-stump": [1.6, 1.4],
  brazier: [0.8, 0.8],
  "calendar-stone": [3.5, 0.4],
  "aztec-effigy": [0.5, 0.5],
  "stela-copan": [1.5, 1.2],
  "column-torch": [1.1, 1.2],
  "crates-barrels": [2.3, 4.5],
  "jaguar-statue": [0.9, 1],
  "honduran-statue": [1.0, 1.1],
  "jungle-tent": [5, 2.2],
  "rubble-pile": [1.3, 2.9],
  "maya-head": [4.3, 6],
  "croc-statue": [1.1, 1.0],
  "maize-god": [1.2, 1.0],
  "maya-statue-big": [2.3, 2.4],
  "wooden-boxes": [1.4, 4],
  "tribal-pillar": [2.4, 2.2],
  "old-chest": [1, 0.6],
  "pillar-ruin": [1.4, 1.0],
  "oil-lantern": [0.3, 0.4],
  "stela-tikal": [1.9, 1.1],
  "stone-foundation": [9, 6.6],
  "stone-statue": [1.2, 0.4],
  // The coastal towns (owner's 2026-11-17 downloads for Fisher's Cove and Bayview). The palms
  // and parasols by their trunk or pole (no collision; the canopy hangs over the pavement).
  "cove-fisher-boat": [3.6, 9],
  "cove-fishing-boat": [2.0, 4.6],
  "cove-old-rowboat": [4.1, 4.2],
  "cove-victorian-rowboat": [1.5, 3.8],
  "cove-lobster-pot": [0.9, 0.9],
  "cove-bucket": [0.3, 0.4],
  "cove-tackle-box": [0.6, 0.3],
  "cove-hand-net": [0.5, 0.5],
  "cove-fishing-net": [0.1, 6],
  "cove-fish-crate": [0.5, 0.8],
  "cove-barrel": [0.6, 0.6],
  "cove-tarp-crates": [2.3, 2.4],
  "cove-dock-cleat": [0.5, 0.1],
  "cove-lifebuoy": [0.8, 0.5],
  "cove-rope-coil": [0.7, 0.7],
  "cove-harbour-buoy": [1.0, 1.0],
  "cove-walkway": [8.7, 9.4],
  "cove-bench": [1.6, 0.6],
  "cove-street-light": [0.8, 0.8],
  "cove-fishing-rod": [0.1, 2.2],
  "bay-yacht": [4.9, 24],
  "bay-sailboat": [2.7, 9],
  "bay-speedboat": [6.5, 2.4],
  "bay-cruiser": [3.3, 11],
  "bay-jetski": [1.0, 3],
  "bay-jetski-trailer": [1.7, 4.1],
  "bay-kayak": [2.1, 4.9],
  "bay-palm": [1.2, 1.2],
  "bay-palm-2": [1.2, 1.2],
  "bay-coconut-palm": [1.2, 1.2],
  "bay-lounge-chair": [1.0, 1.1],
  "bay-lounge-sofa": [1.6, 0.8],
  "bay-lounge-table": [1.2, 0.6],
  "bay-beach-table": [2.1, 2.1],
  "bay-lifeguard-chair": [1.1, 1.4],
  "bay-parasol": [0.6, 0.6],
  "bay-sunbed": [1.9, 0.8],
  "bay-surfboard": [0.9, 0.8],
  "bay-volley-net": [9, 0.1],
  "bay-beach-flag": [0.2, 1.7],
  "bay-pergola": [4.3, 4.8],
  "bay-street-lamp": [0.8, 0.4],
  "bay-trash-can": [1.3, 1.1],
  "bay-planter": [0.5, 0.5],
  "bay-bike-stand": [1.6, 0.4],
  // The Old Fortress's downloads (2026-11-17).
  barrow: [0.7, 2],
  "cheval-de-frise": [2.3, 3.6],
  "cell-grate": [1.1, 0.3],
  "medieval-chest-b": [1.2, 0.6],
  trebuchet: [24.9, 8.3],
  "trebuchet-b": [12.4, 15.6],
  "wood-crane": [3.2, 4.8],
  anvil: [0.6, 1.0],
  "anvil-trough": [3.2, 2.3],
  "arch-door": [3.4, 2.1],
  "arched-door": [1.4, 0.2],
  ballista: [1.9, 2.4],
  "ballista-b": [3.5, 4.2],
  "battering-ram": [6.5, 6.5],
  bell: [0.7, 0.7],
  bookshelf: [1.8, 0.7],
  bookshelves: [2.5, 0.8],
  cannon: [1.3, 2.3],
  "cannon-b": [2.6, 1.5],
  cannonballs: [1.2, 1.2],
  "castle-flag-blue": [1.4, 5.0],
  "castle-flag-red": [2.6, 4.5],
  catapult: [6.4, 7.0],
  "catapult-b": [5.0, 6.0],
  cauldron: [1.0, 1.0],
  "chandelier-ring": [1.8, 1.8],
  "city-gate": [6.0, 13.2],
  "crusader-shield": [1.0, 0.4],
  gargoyle: [0.8, 0.9],
  "hanging-banner": [5.7, 0.2],
  "hay-bale": [0.9, 1.6],
  "heater-shield": [0.9, 0.4],
  "kings-throne": [1.9, 1.5],
  "knight-statue": [1.1, 0.8],
  "lantern-iron": [0.3, 0.3],
  "market-stall": [2.8, 4.9],
  "market-stall-b": [4.4, 1.9],
  mortar: [1.8, 1.3],
  "old-cart": [1.4, 3.6],
  "old-chest-b": [1.0, 0.6],
  "old-well": [2.6, 1.9],
  "prison-cage": [2.5, 3.0],
  "rusted-chandelier": [1.4, 1.4],
  "siege-tower": [7.6, 6.2],
  "siege-tower-b": [6.2, 6.7],
  "smith-workbench": [2.7, 1.3],
  "spear-rack": [1.9, 0.6],
  "tavern-bench": [2.0, 0.4],
  "tavern-stool": [0.4, 0.4],
  "tavern-table": [2.2, 1.0],
  throne: [0.8, 1.1],
  "weapon-rack": [2.0, 0.9],
  "weapon-rack-b": [1.7, 1.3],
  "wooden-cart": [1.9, 4.6],
  // La Shopping's street furniture (the owner's downloads, 2026-11-29): without a footprint a
  // model counts as 10 × 10 m, so a row of bollards 3.5 m apart kept every other one.
  "ls-billboard": [8.0, 1.95],
  "ls-bollard": [0.35, 0.35],
  "ls-concrete-block": [1.8, 1.5],
  "ls-crowd-barrier": [2.4, 0.45],
  "ls-food-truck": [3.4, 6.0],
  "ls-jersey-fence": [3.6, 0.5],
  "ls-street-shop": [1.7, 1.65],
};
for (const [id, b] of Object.entries(locationBuildings)) FOOT[id] = b.foot as [number, number];
/** A footprint turned by quarter turns: [x extent, z extent]. */
const footAt = (model: string, turn: Placement["turn"]): [number, number] => {
  const [w, d] = FOOT[model] ?? [10, 10];
  return turn % 2 ? [d, w] : [w, d];
};

/** A street block's buildable area (inside the pavements), world coordinates. */
type Block = { x0: number; z0: number; x1: number; z1: number; cx: number; cz: number };
/** Put a model at (x, z) with a quarter turn unless it would overlap; true when placed. */
type Put = (
  model: string,
  x: number,
  z: number,
  turn: Placement["turn"],
  margin?: number,
  /** Stack on what is below (m above the pad), skipping the overlap test. */
  lift?: number,
) => boolean;
/**
 * A town's own character (owner, 2026-11-04: "should not be generic towns"): a block near
 * `near` (m from the POI) is given over to `build` instead of the usual frontage.
 */
type Feature = { near: [number, number]; build: (b: Block, put: Put) => void };

type TownPalettes = {
  /** Dense blocks (roof density ≥ 0.3): shops, apartments, commercial. */
  core: string[];
  /** Ordinary blocks: houses. */
  homes: string[];
  /** Sparse blocks (< 0.15): farmhouses, sheds, barns. */
  edge: string[];
  /** Blocks from this column eastward use the industrial palette. */
  industryFrom?: number;
  industry?: string[];
  /**
   * A city district (La Shopping, 2026-11-29): no back-yard sheds and garages, no garden
   * trampolines or dog houses (the downloaded sketch outbuildings).
   */
  city?: boolean;
  /**
   * The town's new buildings on its empty frontage (owner, 2026-11-29: the towns' "open/dead
   * space … developed to a more complete nighberhood"): `count` of them, the designs in turn,
   * on the housing blocks nearest the middle first (infill, after every block is built).
   */
  infill?: { designs: string[]; count: number };
  /**
   * The third round (owner, 2026-11-29: "build more buildings, unqiue designs"; the audit's empty
   * ground): `courts`, a ring of buildings inside each big block, 30 m in from its streets, their
   * fronts out to the street houses and their backs round a green; `edge`, a row along the far
   * side of the grid's outer streets, facing in, where the town's pad runs on past them.
   */
  /**
   * The third round (more()): `count` buildings in all, the first `rows` of them along the
   * streets of the town's bare blocks.
   */
  more?: { designs: string[]; count: number; rows?: number };
};

/**
 * A town on its concept-map street grid (world.v3.json `town`): every built block gets buildings
 * along its four street fronts, facing the street, as many as the block's roof density on the map
 * calls for, with yards between them; sparse blocks get a few farm buildings; parked cars line
 * the streets. `landmarks` (model, x, z offsets from the POI, turn) are placed first. Buildings
 * never overlap (axis-aligned footprints, quarter turns).
 */
function gridTown(
  poi: Poi,
  out: Placement[],
  ctx: Context,
  pal: TownPalettes,
  salt: number,
  landmarks: Array<[string, number, number, Placement["turn"]]> = [],
  features: Feature[] = [],
) {
  const t = poi.town;
  if (!t) return;
  const y = poi.padHeight ?? 0;
  const taken: Array<[number, number, number, number]> = [];
  const kitDesigns = new Set([...(pal.infill?.designs ?? []), ...(pal.more?.designs ?? [])]);
  const free = (x0: number, z0: number, x1: number, z1: number) =>
    !taken.some(([a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b);
  const put: Put = (model, x, z, turn, margin = 1.5, lift = 0) => {
    if (lift > 0) {
      out.push({ model, x: +x.toFixed(2), y: y + lift, z: +z.toFixed(2), turn, poi: poi.id });
      return true;
    }
    const [w, d] = footAt(model, turn);
    // Only on the flat pad (a lot at a block's edge can run onto the pad's blend).
    const ground = (
      [
        [x - w / 2, z - d / 2],
        [x + w / 2, z - d / 2],
        [x - w / 2, z + d / 2],
        [x + w / 2, z + d / 2],
        [x, z],
      ] as const
    ).map(([cx, cz]) => ctx.heightAt(cx, cz));
    if (ground.some((g) => Math.abs(g - y) > 1.2)) return false;
    // Something small (a bin, a car, a lamp, a fence's run) where the blend falls away from the
    // pad stands on the ground there, not in the air at the pad's height (owner, 2026-11-27:
    // "make sure no … items standing in the air"); on a slope steeper than that, not at all.
    let py = y;
    const low = Math.min(...ground);
    // Nor a building over ground that falls away from the pad by more than a step anywhere
    // under it (a 1.5 m grid): it stood on nothing there, and its doors over that ground were
    // out of reach without a jump (new-buildings collision audit 2026-11-29: a Cape Cod house
    // and the corner pharmacy at Northfield's pad edge, their floors 0.42 to 0.95 m over the
    // ground all round). 0.35 m is the movement's STEP_HEIGHT. (The town kit's designs only:
    // they stand on a 0.15 m slab, no plinth or porch steps under it.)
    if (kitDesigns.has(model) && Math.max(w, d) > 6)
      for (let gx = x - w / 2; gx <= x + w / 2 + 1e-6; gx += w / Math.ceil(w / 1.5))
        for (let gz = z - d / 2; gz <= z + d / 2 + 1e-6; gz += d / Math.ceil(d / 1.5))
          if (ctx.heightAt(gx, gz) < y - 0.35) return false;
    if (Math.max(w, d) <= 6 && y - low > 0.05) {
      if (Math.max(...ground) - low > 0.35) return false;
      py = +low.toFixed(2);
    }
    const x0 = x - w / 2 - margin,
      x1 = x + w / 2 + margin,
      z0 = z - d / 2 - margin,
      z1 = z + d / 2 + margin;
    if (!free(x0, z0, x1, z1)) return false;
    taken.push([x0, z0, x1, z1]);
    out.push({ model, x: +x.toFixed(2), y: py, z: +z.toFixed(2), turn, poi: poi.id });
    return true;
  };
  for (const [model, dx, dz, turn] of landmarks) put(model, poi.x + dx, poi.z + dz, turn, 4);
  const half = t.street / 2 + 3; // half the street plus a pavement
  const blockOf = (i: number, j: number): Block => {
    const x0 = t.xs[i]! + half,
      x1 = t.xs[i + 1]! - half,
      z0 = t.zs[j]! + half,
      z1 = t.zs[j + 1]! - half;
    return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
  };
  // Feature blocks first: the built block nearest each feature's point.
  const used = new Set<string>();
  for (const f of features) {
    let best: [number, number] | null = null,
      bestD = Infinity;
    for (const [i, j, dens] of t.blocks) {
      const b = blockOf(i, j);
      if (dens < 0.08 || used.has(`${i},${j}`) || b.x1 - b.x0 < 40 || b.z1 - b.z0 < 40) continue;
      const d = Math.hypot(b.cx - poi.x - f.near[0], b.cz - poi.z - f.near[1]);
      if (d < bestD) [best, bestD] = [[i, j], d];
    }
    if (!best) continue;
    used.add(`${best[0]},${best[1]}`);
    f.build(blockOf(best[0], best[1]), put);
  }
  // Traffic signals at about half the inner junctions, on the south-east corner's pavement, the
  // mast arm over the street (real-world street detail, 2026-11-08).
  for (let i = 1; i + 1 < t.xs.length; i++)
    for (let j = 1; j + 1 < t.zs.length; j++) {
      if (hash(salt + 23, i * 31 + j) > 0.5) continue;
      const x = t.xs[i]! + t.street / 2 + 1.2,
        z = t.zs[j]! + t.street / 2 + 1.2;
      put("traffic-signal", x - 3.65, z, 2, 0.2);
    }
  // Fire hydrants on the north-west corners of about two junctions in three.
  for (let i = 1; i + 1 < t.xs.length; i++)
    for (let j = 1; j + 1 < t.zs.length; j++)
      if (hash(salt + 29, i * 37 + j) < 0.65)
        put("fire-hydrant", t.xs[i]! - t.street / 2 - 1, t.zs[j]! - t.street / 2 - 1, 0, 0.1);
  let n = 0;
  /** Houses on the ordinary (housing) blocks, for their fenced lots after every block is built. */
  const homes: YardHome[] = [];
  for (const [i, j, dens] of t.blocks) {
    if (dens < 0.08 || used.has(`${i},${j}`)) continue;
    const bx0 = t.xs[i]! + half,
      bx1 = t.xs[i + 1]! - half,
      bz0 = t.zs[j]! + half,
      bz1 = t.zs[j + 1]! - half;
    if (bx1 - bx0 < 14 || bz1 - bz0 < 14) continue;
    const industrial = pal.industryFrom !== undefined && i >= pal.industryFrom && !!pal.industry;
    const palette = industrial
      ? pal.industry!
      : dens >= 0.3
        ? pal.core
        : dens >= 0.15
          ? pal.homes
          : pal.edge;
    // Share of the frontage that is built (the rest is yards and gaps).
    const fill = Math.min(1, Math.max(0.35, dens / 0.3));
    const sides: Array<{ turn: Placement["turn"]; along: "x" | "z"; at: number; inward: 1 | -1 }> =
      [
        { turn: 2, along: "x", at: bz0, inward: 1 }, // north front, faces -z
        { turn: 0, along: "x", at: bz1, inward: -1 }, // south front
        { turn: 3, along: "z", at: bx0, inward: 1 }, // west front, faces -x
        { turn: 1, along: "z", at: bx1, inward: -1 }, // east front
      ];
    for (const [k, side] of sides.entries()) {
      const start = side.along === "x" ? bx0 : bz0,
        end = side.along === "x" ? bx1 : bz1;
      let pos = start + 2 + hash(salt + k, i * 97 + j) * 6;
      let tries = 0;
      while (pos < end - 4 && tries++ < 60) {
        const model = palette[Math.floor(hash(salt + 11, n++) * palette.length)]!;
        const [w, d] = footAt(model, side.turn);
        const front = side.along === "x" ? w : d,
          depth = side.along === "x" ? d : w;
        if (pos + front > end) {
          pos += 3;
          continue;
        }
        const setback = 1.5 + hash(salt + 13, n) * 3.5;
        const across = side.at + side.inward * (setback + depth / 2);
        const cx = side.along === "x" ? pos + front / 2 : across,
          cz = side.along === "x" ? across : pos + front / 2;
        const placed = hash(salt + 17, n) <= fill && put(model, cx, cz, side.turn);
        // A fenced yard round it (neighbourhoods, 2026-11-05), dressed after every block is
        // built. (Northstar's yards, 2026-11-09, are these too: one fence system, not two.)
        if (placed && YARD_HOUSES.has(model))
          homes.push({
            model,
            cx,
            cz,
            turn: side.turn,
            along: side.along,
            inward: side.inward,
            at: side.at,
            front,
            depth,
          });
        if (placed && MAILBOX.has(model)) {
          // Its mailbox at the kerb, by the drive (real-world street detail, 2026-11-08).
          const along = pos + front * 0.3,
            kerb = side.at + side.inward * 0.6;
          out.push({
            model: "mailbox",
            x: +(side.along === "x" ? along : kerb).toFixed(2),
            y,
            z: +(side.along === "x" ? kerb : along).toFixed(2),
            turn: side.turn,
            poi: poi.id,
          });
        }
        // A yard or a driveway between buildings.
        pos += front + 3 + hash(salt + 19, n) * (industrial ? 6 : 10);
      }
    }
    // Back yards: a shed or a garage now and then, inside the block.
    const cx = (bx0 + bx1) / 2,
      cz = (bz0 + bz1) / 2;
    for (let k = 0; k < (pal.city ? 0 : 3); k++) {
      if (hash(salt + 23, i * 31 + j * 7 + k) > 0.45) continue;
      const model = industrial
        ? "ind-office-trailer"
        : hash(salt + 29, n++) < 0.5
          ? "shed"
          : "garage";
      const ox = (hash(salt + 31, n) - 0.5) * (bx1 - bx0) * 0.4,
        oz = (hash(salt + 37, n) - 0.5) * (bz1 - bz0) * 0.4;
      put(model, cx + ox, cz + oz, (Math.floor(hash(salt + 41, n) * 4) % 4) as Placement["turn"]);
    }
    // Gardens in the housing blocks: a trampoline, a dog house, a picnic table now and then.
    if (palette === pal.homes && !pal.city)
      for (const [k, model] of (["trampoline", "dog-house", "picnic-table"] as const).entries()) {
        if (hash(salt + 59 + k, i * 37 + j) > 0.45) continue;
        const ox = (hash(salt + 61 + k, n) - 0.5) * (bx1 - bx0) * 0.5,
          oz = (hash(salt + 67 + k, n) - 0.5) * (bz1 - bz0) * 0.5;
        put(model, cx + ox, cz + oz, 0, 0.5);
        n++;
      }
  }
  if (pal.infill) infill(pal.infill, t, blockOf, used, pal, poi, put, homes);
  if (pal.more) more(pal.more, t, poi, ctx, taken, put, blockOf, used, pal, salt);
  yards(homes, out, ctx, poi, y, taken, free, put, salt);
  // Parked cars along the streets (cover between blocks), on the kerb side.
  for (let j = 0; j < t.zs.length; j++)
    for (let x = t.xs[0]! + 20; x < t.xs[t.xs.length - 1]! - 20; x += 23) {
      if (hash(salt + 43, j * 1009 + Math.round(x)) > 0.22) continue;
      const side = hash(salt + 47, j * 13 + Math.round(x)) < 0.5 ? -1 : 1;
      const z = t.zs[j]! + side * (t.street / 2 - 1.3);
      if (!free(x - 3, z - 1.5, x + 3, z + 1.5)) continue;
      // Only on the town's level ground (a street running off the pad into a river valley has
      // no kerb at pad height; 2026-11-27: nor a car's wheels, by 10 cm, where its blend falls).
      if ([-3, 0, 3].some((dx) => Math.abs(ctx.heightAt(x + dx, z) - y) > 0.1)) continue;
      const model = hash(salt + 53, Math.round(x) + j) < 0.6 ? "car-sedan" : "car-pickup";
      out.push({ model, x: +x.toFixed(2), y, z: +z.toFixed(2), turn: 1, poi: poi.id });
    }
  streetFurniture(poi, out, ctx, t, put, salt);
}

/**
 * The town's new buildings on the frontage its blocks left empty: the housing and edge blocks
 * (not the industry, not the features), nearest the middle first, each front walked in 2 m
 * steps; at each the designs are tried in turn from the next one due, the first that fits
 * (flat pad, clear of everything with its margin) stands there, 2 m back from the pavement.
 */
function infill(
  spec: NonNullable<TownPalettes["infill"]>,
  t: NonNullable<Poi["town"]>,
  blockOf: (i: number, j: number) => Block,
  used: ReadonlySet<string>,
  pal: TownPalettes,
  poi: Poi,
  put: Put,
  homes: YardHome[],
) {
  const blocks = t.blocks
    .filter(
      ([i, j, dens]) =>
        dens >= 0.08 &&
        !used.has(`${i},${j}`) &&
        !(pal.industryFrom !== undefined && i >= pal.industryFrom && !!pal.industry),
    )
    .map(([i, j]) => blockOf(i, j))
    .filter((b) => b.x1 - b.x0 >= 14 && b.z1 - b.z0 >= 14)
    .sort(
      (a, b) => Math.hypot(a.cx - poi.x, a.cz - poi.z) - Math.hypot(b.cx - poi.x, b.cz - poi.z),
    );
  frontRows(
    blocks.map((b) => ({ b, sides: blockSides(b) })),
    spec,
    put,
    homes,
  );
}

type FrontSide = { turn: Placement["turn"]; along: "x" | "z"; at: number; inward: 1 | -1 };

/** A block's four street fronts, as infill walks them. */
const blockSides = (b: Block): FrontSide[] => [
  { turn: 2, along: "x", at: b.z0, inward: 1 },
  { turn: 0, along: "x", at: b.z1, inward: -1 },
  { turn: 3, along: "z", at: b.x0, inward: 1 },
  { turn: 1, along: "z", at: b.x1, inward: -1 },
];

/**
 * Buildings along fronts: each walked in 2 m steps; at each the designs are tried in turn from
 * the next one due, the ones placed least first (a big one that fits few gaps is not passed over
 * at every gap for the next small one), the first that fits (flat pad, clear of everything with
 * its margin) standing there, 2 m back from the front's line.
 */
function frontRows(
  targets: Array<{ b: Block; sides: FrontSide[] }>,
  spec: { designs: string[]; count: number },
  put: Put,
  homes: YardHome[],
) {
  let placed = 0;
  const times = new Map<string, number>(spec.designs.map((m) => [m, 0]));
  const order = () =>
    spec.designs
      .map((m, k) => ({ m, k: (k - placed + spec.designs.length * 64) % spec.designs.length }))
      .sort((a, b) => times.get(a.m)! - times.get(b.m)! || a.k - b.k)
      .map(({ m }) => m);
  for (const { b, sides } of targets) {
    if (placed >= spec.count) break;
    for (const side of sides) {
      const start = side.along === "x" ? b.x0 : b.z0,
        end = side.along === "x" ? b.x1 : b.z1;
      for (let pos = start + 2; pos < end - 8 && placed < spec.count; pos += 2) {
        for (const model of order()) {
          const [w, d] = footAt(model, side.turn);
          const front = side.along === "x" ? w : d,
            depth = side.along === "x" ? d : w;
          if (pos + front > end - 1) continue;
          const across = side.at + side.inward * (2 + depth / 2);
          const cx = side.along === "x" ? pos + front / 2 : across,
            cz = side.along === "x" ? across : pos + front / 2;
          if (!put(model, cx, cz, side.turn)) continue;
          placed++;
          times.set(model, times.get(model)! + 1);
          if (YARD_HOUSES.has(model))
            homes.push({
              model,
              cx,
              cz,
              turn: side.turn,
              along: side.along,
              inward: side.inward,
              at: side.at,
              front,
              depth,
            });
          pos += front + 2;
          break;
        }
      }
      if (placed >= spec.count) break;
    }
  }
}

/**
 * The third round's buildings (TownPalettes.more, 2026-11-29; owner: "build more buildings,
 * unqiue designs to what we already have" for the five-town audit's dead space). First (`rows`)
 * along the streets of the blocks the town's rows leave bare (Millhaven's east half,
 * Riverwood's middle); then where the town is still empty as scripts/br/map-audit/deadspace.ts
 * measures it: inside the town's pad, a 50 m lot with no building within 45 m (what is left of
 * those blocks' insides, Northfield's ring past its outer streets). Each of those goes
 * where it clears the most such lots (a 25 m grid of spots, the nearest the middle first on a
 * tie), facing the nearest street and moved up to it where it still clears one from there, off
 * the streets and the roads, on the pad; the designs taken in turn, the ones placed least first.
 */
function more(
  spec: NonNullable<TownPalettes["more"]>,
  t: NonNullable<Poi["town"]>,
  poi: Poi,
  ctx: Context,
  taken: ReadonlyArray<readonly [number, number, number, number]>,
  put: Put,
  blockOf: (i: number, j: number) => Block,
  used: ReadonlySet<string>,
  pal: TownPalettes,
  salt: number,
) {
  const LOT = 50,
    REACH = 45,
    r = poi.padRadius ?? poi.radius * 0.5;
  const half = t.street / 2 + 3;
  const gx0 = t.xs[0]! - half,
    gx1 = t.xs[t.xs.length - 1]! + half,
    gz0 = t.zs[0]! - half,
    gz1 = t.zs[t.zs.length - 1]! + half;
  // What counts as built (the audit's buildings and structures): anything 50 m² or more.
  const builtNear = (x: number, z: number) =>
    taken.some(
      ([x0, z0, x1, z1]) =>
        (x1 - x0) * (z1 - z0) >= 50 &&
        Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) <= REACH,
    );
  const lots: Array<[number, number]> = [];
  for (let z = poi.z - r; z <= poi.z + r; z += LOT)
    for (let x = poi.x - r; x <= poi.x + r; x += LOT)
      if (Math.hypot(x - poi.x, z - poi.z) <= r) lots.push([x, z]);
  let empty = lots.filter(([x, z]) => !builtNear(x, z));
  const spots: Array<[number, number]> = [];
  for (let z = poi.z - r; z <= poi.z + r; z += LOT / 2)
    for (let x = poi.x - r; x <= poi.x + r; x += LOT / 2)
      if (Math.hypot(x - poi.x, z - poi.z) <= r - 10) spots.push([x, z]);
  const dead = new Set<number>();
  // Off the streets (the grid's lines and their pavements) and every other road.
  const onStreet = (x0: number, z0: number, x1: number, z1: number) =>
    t.xs.some((sx) => x0 < sx + half && x1 > sx - half && z1 > gz0 && z0 < gz1) ||
    t.zs.some((sz) => z0 < sz + half && z1 > sz - half && x1 > gx0 && x0 < gx1);
  // The nearest street: a grid line within the grid's span (or the grid's edge outside), the
  // way to face it, and its line.
  const nearest = (x: number, z: number) => {
    let best = Infinity,
      turn: Placement["turn"] = 0,
      axis: "x" | "z" = "x",
      at = 0;
    for (const sx of t.xs) {
      const d = Math.abs(sx - x) + Math.max(0, gz0 - z, z - gz1);
      if (d < best) [best, turn, axis, at] = [d, sx > x ? 1 : 3, "x", sx];
    }
    for (const sz of t.zs) {
      const d = Math.abs(sz - z) + Math.max(0, gx0 - x, x - gx1);
      if (d < best) [best, turn, axis, at] = [d, sz > z ? 0 : 2, "z", sz];
    }
    return { turn, axis, at };
  };
  const covers = (x: number, z: number) =>
    empty.some(([lx, lz]) => Math.hypot(lx - x, lz - z) <= REACH - 6);
  const times = new Map<string, number>(spec.designs.map((m) => [m, 0]));
  let placed = 0;
  const next = () =>
    spec.designs
      .map((m, k) => ({ m, k: (k - placed + spec.designs.length * 64) % spec.designs.length }))
      .sort((a, b) => times.get(a.m)! - times.get(b.m)! || a.k - b.k)[0]!.m;
  // First the streets of the blocks the town's rows left bare (too sparse for any: density
  // under 0.08), the blocks and their sides nearest the middle first, a house's gap apart.
  const rows = spec.rows
    ? t.blocks
        .filter(
          ([i, j, dens]) =>
            dens < 0.08 &&
            !used.has(`${i},${j}`) &&
            !(pal.industryFrom !== undefined && i >= pal.industryFrom && pal.industry),
        )
        .map(([i, j]) => ({ i, j, b: blockOf(i, j) }))
        .filter(({ b }) => b.x1 - b.x0 >= 40 && b.z1 - b.z0 >= 40)
        .flatMap(({ i, j, b }) =>
          blockSides(b).map((side, k) => {
            const mid =
              side.along === "x" ? [b.cx, side.at] : ([side.at, b.cz] as [number, number]);
            return { i, j, k, b, side, d: Math.hypot(mid[0]! - poi.x, mid[1]! - poi.z) };
          }),
        )
        .sort((a, c) => a.d - c.d)
    : [];
  for (const { i, j, k, b, side } of rows) {
    if (placed >= spec.rows!) break;
    const start = side.along === "x" ? b.x0 : b.z0,
      end = side.along === "x" ? b.x1 : b.z1;
    let pos = start + 4 + hash(salt + 71 + k, i * 97 + j) * 8;
    while (pos < end - 6 && placed < spec.rows!) {
      const model = next();
      const [w, d] = footAt(model, side.turn);
      const front = side.along === "x" ? w : d,
        depth = side.along === "x" ? d : w;
      if (pos + front > end - 2) break;
      const across = side.at + side.inward * (3 + depth / 2);
      const cx = side.along === "x" ? pos + front / 2 : across,
        cz = side.along === "x" ? across : pos + front / 2;
      if (put(model, cx, cz, side.turn, 1.5)) {
        times.set(model, times.get(model)! + 1);
        placed++;
        pos += front + 8 + hash(salt + 73, placed + i * 31 + j) * 10;
      } else pos += 3;
    }
  }
  empty = empty.filter(([lx, lz]) => !builtNear(lx, lz));
  while (placed < spec.count && empty.length) {
    let pick = -1,
      score = 0,
      far = Infinity;
    for (let k = 0; k < spots.length; k++) {
      if (dead.has(k)) continue;
      const [x, z] = spots[k]!;
      let n = 0;
      for (const [lx, lz] of empty) if (Math.hypot(lx - x, lz - z) <= REACH - 6) n++;
      const d = Math.hypot(x - poi.x, z - poi.z);
      if (n > score || (n === score && n > 0 && d < far)) [pick, score, far] = [k, n, d];
    }
    if (pick < 0) break;
    dead.add(pick);
    const [x, z] = spots[pick]!;
    const street = nearest(x, z);
    const turn = street.turn;
    const order = spec.designs
      .map((m, k) => ({ m, k: (k - placed + spec.designs.length * 64) % spec.designs.length }))
      .sort((a, b) => times.get(a.m)! - times.get(b.m)! || a.k - b.k)
      .map(({ m }) => m);
    let done = false;
    for (const model of order) {
      const [w, d] = footAt(model, turn);
      // Up to its street, 3 m off the pavement, where it still clears an empty lot from there
      // (a town's houses stand along its streets); else where the spot is.
      const back = half + 3 + (street.axis === "x" ? w : d) / 2;
      const sx = street.axis === "x" ? street.at + (x < street.at ? -back : back) : x,
        sz = street.axis === "z" ? street.at + (z < street.at ? -back : back) : z;
      const tries: Array<[number, number]> = [];
      if (covers(sx, sz))
        for (const o of [0, 6, -6, 12, -12])
          tries.push(street.axis === "x" ? [sx, sz + o] : [sx + o, sz]);
      for (const [ox, oz] of [
        [0, 0],
        [6, 0],
        [-6, 0],
        [0, 6],
        [0, -6],
      ] as const)
        tries.push([x + ox, z + oz]);
      for (const [cx, cz] of tries) {
        const fx0 = cx - w / 2 - 3,
          fx1 = cx + w / 2 + 3,
          fz0 = cz - d / 2 - 3,
          fz1 = cz + d / 2 + 3;
        if (onStreet(fx0, fz0, fx1, fz1)) continue;
        if (roadDistance(ctx.meta, cx, cz, 30) < Math.max(w, d) / 2 + 5) continue;
        if (!put(model, cx, cz, turn, 2.5)) continue;
        times.set(model, times.get(model)! + 1);
        placed++;
        done = true;
        break;
      }
      if (done) break;
    }
    if (done) empty = empty.filter(([lx, lz]) => !builtNear(lx, lz));
  }
}

type YardHome = {
  model: string;
  cx: number;
  cz: number;
  turn: Placement["turn"];
  along: "x" | "z";
  /** +1/−1: the direction from the street into the block. */
  inward: 1 | -1;
  /** The street front's line (the block edge) across `along`. */
  at: number;
  front: number;
  depth: number;
};

/** The rebuilt towns' houses that stand in a garden of their own (fenced lot, a mailbox). */
const HOMES_WITH_LOTS = [
  "ns-victorian",
  "ns-colonial",
  "ns-saltbox",
  "ns-fourplex",
  "ns-cottage-tower",
  "ns-triple-decker",
  "mh-company-house",
  "mh-foreman-house",
  "mh-gambrel-house",
  "mh-worker-row",
  "cr-hacienda",
  "cr-adobe-courtyard",
  "cr-ranch-two",
  "cr-foursquare",
  "cr-desert-modern",
  "cr-barn-lofts",
  "rw-log-house",
  "rw-craftsman",
  "rw-chalet",
  "rw-cabin-duplex",
  "rw-stone-cottage",
  "rw-lookout-house",
  "rw-split-modern",
  // The five towns' new houses (2026-11-29; the flats, shops, hotel and halls stand on the
  // street without a fenced lot).
  "ns-federal-house",
  "ns-shingle-cottage",
  "mh-pumphouse-flats",
  "cr-spanish-revival",
  "cr-stone-ranch",
  "cr-casita-mirador",
  "rw-a-frame",
  "rw-black-barnhouse",
  "rw-fisher-house",
  "rw-glass-cabin",
  "nf-split-level",
  "nf-modern-box",
  "nf-colonial-revival",
];
/** Houses that get a fenced lot (not shops, garages or barns). */
const YARD_HOUSES = new Set([
  "house",
  "rural-house",
  "bungalow",
  "rural-wood-1",
  "rural-mobile-home",
  "cabin",
  // The rebuilt towns' detached houses (2026-11-27).
  ...HOMES_WITH_LOTS,
]);

/** Yard fence section length (m): every lot piece is one section (build_lot_walls.mjs). */
const YARD_FENCE = 2.4;

/**
 * A lot's boundary by district (world polish, 2026-11-29; owner: the old white and board yard
 * fences were "generic and players can walk over it like its nothing"): [front, the other three
 * sides, weight]. Every piece collides and stands at most 1.05 m, so a player jumps it as any
 * low wall (movement.ts AIR_STEP: 1.16 m); bars, rails and broken pickets stop bodies only, not
 * shots or sight (static-world.ts seeThrough). Each district its own: Northstar's clapboard
 * streets white walls, bars and board fences; Millhaven concrete and boards; Crossroads stucco
 * in sand and terracotta and stone; Riverwood rails and stone; the coast white walls.
 */
const LOT_STYLES: Record<string, Array<[string, string, number]>> = {
  residential: [
    ["lot-wall-white", "lot-planks", 3],
    ["lot-bars", "lot-planks", 3],
    ["lot-planks", "lot-planks", 3],
    ["lot-pickets-broken", "lot-pickets-broken", 1],
    ["lot-wall-white", "lot-wall-white", 1],
    ["lot-wall-concrete", "lot-planks", 1],
  ],
  industrial: [
    ["lot-wall-concrete", "lot-planks", 3],
    ["lot-wall-concrete", "lot-wall-concrete", 2],
    ["lot-planks", "lot-planks", 3],
    ["lot-wall-broken", "lot-planks-broken", 1],
    ["lot-bars", "lot-planks", 1],
  ],
  adobe: [
    ["lot-wall-sand", "lot-wall-sand", 3],
    ["lot-wall-terra", "lot-wall-terra", 2],
    ["lot-wall-sand", "lot-wall-stone", 2],
    ["lot-wall-stone", "lot-wall-stone", 2],
    ["lot-rail", "lot-rail", 1],
    ["lot-wall-white", "lot-wall-sand", 1],
  ],
  forest: [
    ["lot-rail", "lot-rail", 3],
    ["lot-wall-stone", "lot-rail", 2],
    ["lot-planks", "lot-planks", 2],
    ["lot-pickets-broken", "lot-rail", 1],
    ["lot-wall-stone", "lot-wall-stone", 1],
  ],
  urban: [
    ["lot-bars", "lot-planks", 3],
    ["lot-wall-white", "lot-planks", 2],
    ["lot-wall-concrete", "lot-wall-concrete", 2],
    ["lot-bars", "lot-bars", 1],
    ["lot-planks", "lot-planks", 2],
  ],
  coastal: [
    ["lot-wall-white", "lot-wall-white", 3],
    ["lot-bars", "lot-wall-white", 2],
    ["lot-wall-white", "lot-planks", 2],
    ["lot-pickets-broken", "lot-planks", 1],
    ["lot-wall-sand", "lot-wall-sand", 1],
  ],
  rural: [
    ["lot-rail", "lot-rail", 2],
    ["lot-planks", "lot-planks", 2],
    ["lot-pickets-broken", "lot-pickets-broken", 1],
  ],
};
/** A section of these is now and then broken (`[piece, broken piece, share]`). */
const LOT_DAMAGE: Record<string, [string, number]> = {
  "lot-planks": ["lot-planks-broken", 0.1],
  "lot-wall-concrete": ["lot-wall-broken", 0.12],
  "lot-rail": ["lot-pickets-broken", 0],
};
/** Every lot boundary piece (lot-clear.ts clears them off the buildings' doorways). */
export const LOT_BOUNDARIES: ReadonlySet<string> = new Set([
  ...Object.values(LOT_STYLES).flatMap((list) => list.flatMap(([front, sides]) => [front, sides])),
  ...Object.values(LOT_DAMAGE).map(([broken]) => broken),
]);
/** Of the sides and the back, this share of the sections are gone (a way through). */
const LOT_GONE = 0.04;
/** The front's gap: a gate and a drive, centred on the door (m). */
const LOT_GATE = 4.8;

/**
 * Fenced house lots (owner, 2026-11-05: neighbourhoods like H1Z1's): after a town's blocks are
 * built, about half the houses on the housing blocks get their lot fenced — from the pavement
 * to a back yard 9–15 m behind the house, a gate in front of the door — and the yard dressed:
 * a parked car, a shed, bins, a picnic table, a dog house or a trampoline, pallets, bushes along
 * the fence. A lot is only made where it is free (never through a neighbour or a street); the
 * houses themselves, and so the loot, are unchanged. The fences are see-through and have no
 * collision (build_yard_fence.mjs); the yard props are the towns' usual ones.
 */
function yards(
  homes: YardHome[],
  out: Placement[],
  ctx: Context,
  poi: Poi,
  y: number,
  taken: Array<[number, number, number, number]>,
  free: (x0: number, z0: number, x1: number, z1: number) => boolean,
  put: Put,
  salt: number,
) {
  let n = 0;
  for (const h of homes) {
    n++;
    if (hash(salt + 101, n) > 0.75) continue;
    // Lot in (a, c): a along the street, c from the street into the block.
    const back = 9 + hash(salt + 103, n) * 6;
    const front = h.at + h.inward * 0.6; // just inside the pavement
    const houseC = h.along === "x" ? h.cz : h.cx;
    const houseA = h.along === "x" ? h.cx : h.cz;
    const rear = houseC + h.inward * (h.depth / 2 + back);
    const a0 = houseA - h.front / 2 - 3,
      a1 = houseA + h.front / 2 + 3;
    const c0 = Math.min(front, rear),
      c1 = Math.max(front, rear);
    const rect = (p0: number, p1: number, q0: number, q1: number) =>
      h.along === "x"
        ? ([p0, q0, p1, q1] as [number, number, number, number])
        : ([q0, p0, q1, p1] as [number, number, number, number]);
    const [x0, z0, x1, z1] = rect(a0, a1, c0, c1);
    // Free of everything but the house itself (its own footprint is in `taken`).
    const own = taken.findIndex(([p, q, r, s]) => h.cx > p && h.cx < r && h.cz > q && h.cz < s);
    const ownBox = own >= 0 ? taken.splice(own, 1)[0]! : null;
    const clear = free(x0, z0, x1, z1);
    if (ownBox) taken.push(ownBox);
    if (!clear) continue;
    // On the flat pad all round (corners and mid-sides).
    if (
      [
        [x0, z0],
        [x1, z0],
        [x0, z1],
        [x1, z1],
        [(x0 + x1) / 2, z0],
        [(x0 + x1) / 2, z1],
      ].some(([px, pz]) => Math.abs(ctx.heightAt(px!, pz!) - y) > 1.2)
    )
      continue;
    // Yard dressing, behind the house (back yard) and beside it (the driveway side).
    const at = (pa: number, pc: number): [number, number] =>
      h.along === "x" ? [pa, pc] : [pc, pa];
    const backMid = houseC + h.inward * (h.depth / 2 + back / 2);
    const turnAlong = (h.along === "x" ? 0 : 1) as Placement["turn"];
    const turnAcross = (h.along === "x" ? 1 : 0) as Placement["turn"];
    const r = (k: number) => hash(salt + 107 + k, n);
    if (r(0) < 0.35) {
      const car = r(1) < 0.45 ? "car-pickup" : r(1) < 0.8 ? "car-sedan" : "wreck-car";
      // Wrecks are modelled lengthwise along z, the cars along x.
      const t = car === "wreck-car" ? turnAlong : turnAcross;
      put(car, ...at(houseA + (r(2) < 0.5 ? -1 : 1) * (h.front / 2 - 2.5), backMid), t, 0.6);
    }
    if (r(3) < 0.4)
      put("shed", ...at(r(4) < 0.5 ? a0 + 4 : a1 - 4, rear - h.inward * 3), turnAlong, 0.4);
    // Budget (hundreds of lots per town): one bin on half the lots, small bushes only.
    if (r(5) < 0.5)
      put(
        "trash-can",
        ...at(houseA + (r(22) < 0.5 ? -1 : 1) * (h.front / 2 + 2.2), houseC),
        0,
        0.1,
      );
    const extra = ["picnic-table", "dog-house", "trampoline", "pallets", "boxes"][
      Math.floor(r(6) * 5)
    ]!;
    if (r(7) < 0.7) put(extra, ...at(houseA + (r(8) - 0.5) * h.front * 0.6, backMid), 0, 0.4);
    // Yard trees (planted: island.ts hands them to the vegetation, so they draw and collide
    // like any tree): one to three in the back corners and along the back fence, clear of the
    // house by a crown's width.
    for (let k = 0; k < 3; k++) {
      if (k > 0 && r(23 + k) < 0.5) continue;
      const pa =
        k === 0 ? (r(26) < 0.5 ? a0 + 2.5 : a1 - 2.5) : a0 + 2.5 + r(27 + k) * (a1 - a0 - 5);
      const pc = rear - h.inward * (2.5 + r(30 + k) * 2);
      const [tx, tz] = at(pa, pc);
      if (!free(tx - 2.5, tz - 2.5, tx + 2.5, tz + 2.5)) continue;
      taken.push([tx - 0.8, tz - 0.8, tx + 0.8, tz + 0.8]);
      const s = r(33 + k);
      out.push({
        model: s < 0.55 ? "tree-oak" : s < 0.85 ? "tree-birch" : "tree-pine",
        x: +tx.toFixed(2),
        y,
        z: +tz.toFixed(2),
        turn: 0,
        poi: poi.id,
      });
    }
    // Bushes along the inside of the back fence and in the front corners.
    for (let k = 0; k < 4; k++) {
      if (r(9 + k) < 0.35) continue;
      const pa = a0 + 1 + r(13 + k) * (a1 - a0 - 2);
      const pc = k < 3 ? rear - h.inward * 1.1 : front + h.inward * 1.1;
      put("bush-small", ...at(pa, pc), 0, 0);
    }
    taken.push([x0, z0, x1, z1]);
    // The boundary: the front with a gate and drive in front of the door, then the sides and
    // the back, each lot its district's way (LOT_STYLES), a section broken or gone here and
    // there; one gap at the back on most lots, so nobody is shut in a back yard but by a jump.
    const styles = LOT_STYLES[districtOf(poi)] ?? LOT_STYLES["rural"]!;
    let pickW = r(21) * styles.reduce((sum, st) => sum + st[2], 0);
    const style = styles.find((st) => (pickW -= st[2]) < 0) ?? styles[0]!;
    const gate0 = houseA - LOT_GATE / 2,
      gate1 = houseA + LOT_GATE / 2;
    let section = 0;
    const backGap = r(36) < 0.75 ? Math.floor(r(37) * 1000) : -1;
    const run = (p0: number, p1: number, fixed: number, alongA: boolean, gate: boolean) => {
      const len = Math.abs(p1 - p0);
      const count = Math.max(1, Math.round(len / YARD_FENCE));
      const back = !gate && fixed === rear;
      for (let k = 0; k < count; k++) {
        const p = p0 + ((p1 - p0) * (k + 0.5)) / count;
        if (gate && p > gate0 && p < gate1) continue;
        const roll = hash(salt + 109, n * 64 + section++);
        if (!gate && (roll < LOT_GONE || (back && k === backGap % count))) continue;
        const piece = gate ? style[0] : style[1];
        const damage = LOT_DAMAGE[piece];
        const model = damage && hash(salt + 113, n * 64 + section) < damage[1] ? damage[0] : piece;
        const [x, z] = alongA ? at(p, fixed) : at(fixed, p);
        // A section along world x is turn 0, along world z turn 1.
        const alongWorldX = (h.along === "x") === alongA;
        // On the ground where a lot's corner runs onto the pad's blend, not in the air over it.
        const half = len / count / 2;
        const low = Math.min(
          ...[-half, 0, half].map((o) =>
            alongWorldX ? ctx.heightAt(x + o, z) : ctx.heightAt(x, z + o),
          ),
        );
        out.push({
          model,
          x: +x.toFixed(2),
          y: y - low > 0.05 ? +low.toFixed(2) : y,
          z: +z.toFixed(2),
          turn: alongWorldX ? 0 : 1,
          poi: poi.id,
        });
      }
    };
    run(a0, a1, front, true, true);
    run(a0, a1, rear, true, false);
    run(c0, c1, a0, false, false);
    run(c0, c1, a1, false, false);
  }
}

/**
 * Street furniture along a town's streets (owner, 2026-11-04 downloads): lamps every ~42 m on
 * alternating pavements (the arm over the road), bins and phone booths at some corners, bus
 * stops on the long streets. Placed through the town's `put`, so never into a building.
 */
function streetFurniture(
  poi: Poi,
  out: Placement[],
  ctx: Context,
  t: NonNullable<Poi["town"]>,
  put: Put,
  salt: number,
) {
  const off = t.street / 2 + 1.4;
  const nearCross = (v: number, lines: number[]) => lines.some((c) => Math.abs(c - v) < 9);
  // The lamp's pole is 1.9 m from its centre, its arm pointing along local +x.
  for (const [j, z] of t.zs.entries())
    for (let x = t.xs[0]! + 21, k = 0; x < t.xs[t.xs.length - 1]! - 10; x += 42, k++) {
      if (nearCross(x, t.xs) || hash(salt + 71, j * 211 + k) < 0.15) continue;
      const side = k % 2 ? 1 : -1; // +1: south pavement, arm to −z
      put("street-lamp", x, z + side * (off - 1.9), side > 0 ? 1 : 3, 0.2);
    }
  for (const [i, x] of t.xs.entries())
    for (let z = t.zs[0]! + 21, k = 0; z < t.zs[t.zs.length - 1]! - 10; z += 42, k++) {
      if (nearCross(z, t.zs) || hash(salt + 73, i * 211 + k) < 0.15) continue;
      const side = k % 2 ? 1 : -1; // +1: east pavement, arm to −x
      put("street-lamp", x + side * (off - 1.9), z, side > 0 ? 2 : 0, 0.2);
    }
  // Corners: a bin on one in three, a phone booth on one in eight.
  for (const [i, x] of t.xs.entries())
    for (const [j, z] of t.zs.entries()) {
      const r = hash(salt + 79, i * 53 + j);
      const cx = x + off + 1.5,
        cz = z + off + 1.5;
      if (r < 0.33) put("trash-can", cx, cz, 0, 0.2);
      else if (r < 0.45) put("phone-booth", cx, cz, 0, 0.2);
    }
  // Bus stops on the two longest east–west streets (the middle ones), every ~260 m.
  const mid = Math.floor(t.zs.length / 2);
  for (const j of [mid - 1, mid]) {
    const z = t.zs[j];
    if (z === undefined) continue;
    for (let x = t.xs[0]! + 60, k = 0; x < t.xs[t.xs.length - 1]! - 30; x += 260, k++)
      if (!nearCross(x, t.xs)) put("bus-stop", x, z + (k % 2 ? 1 : -1) * (off + 1.2), 1, 0.3);
  }
  void out;
  void ctx;
  void poi;
}

/** Whether a point lies in a town grid (plus `margin` m). */
function inTown(meta: WorldMeta, x: number, z: number, margin: number) {
  return meta.pois.some((p) => {
    const t = p.town;
    if (!t) return false;
    return (
      x > t.xs[0]! - margin &&
      x < t.xs[t.xs.length - 1]! + margin &&
      z > t.zs[0]! - margin &&
      z < t.zs[t.zs.length - 1]! + margin
    );
  });
}

/** Whether ground at height `h` is under a lake or the sea there. */
function underwater(meta: WorldMeta, x: number, z: number, h: number, margin = 0.5) {
  if (h < 2) return true;
  for (const w of meta.waterBodies) {
    const [x0, z0, x1, z1] = w.bounds;
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && h < w.level + margin) return true;
  }
  return false;
}

/** Whether a point is on a runway or within `margin` m of its edge. */
function onRunway(meta: WorldMeta, x: number, z: number, margin: number) {
  return meta.runways.some((r) => {
    const vx = r.b[0] - r.a[0],
      vz = r.b[1] - r.a[1];
    const u = Math.max(
      0,
      Math.min(1, ((x - r.a[0]) * vx + (z - r.a[1]) * vz) / (vx * vx + vz * vz)),
    );
    return Math.hypot(x - r.a[0] - vx * u, z - r.a[1] - vz * u) < r.width / 2 + margin;
  });
}

/** Distance from a point to the nearest bridge or dam centreline. */
function bridgeDistance(meta: WorldMeta, x: number, z: number) {
  let best = Infinity;
  for (const { a, b } of meta.bridges) {
    const vx = b[0] - a[0],
      vz = b[1] - a[1];
    const u = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - a[0] - vx * u, z - a[1] - vz * u));
  }
  return best;
}

/**
 * Buildings scattered on flat-enough ground around a POI without a pad (cabins, forest camps,
 * quarry benches): each footprint of half-size `foot` must vary by under `flat` metres, be dry,
 * and keep clear of roads, bridges and the dam.
 */
function hamlet(
  poi: Poi,
  out: Placement[],
  ctx: Context,
  o: {
    radius: number;
    palette: string[];
    count: number;
    salt: number;
    /** Centre offset from the POI (m). */
    at?: [number, number];
    foot?: number;
    flat?: number;
    /** The quarter turn tried first (a harbour village's houses look out to sea). */
    face?: Placement["turn"];
  },
) {
  const foot = o.foot ?? 5;
  const flat = o.flat ?? 1.2;
  const [cx, cz] = [poi.x + (o.at?.[0] ?? 0), poi.z + (o.at?.[1] ?? 0)];
  const placed: Array<[number, number]> = [];
  const grid = placementGrid(out, 60);
  for (let tries = 0; placed.length < o.count && tries < o.count * 60; tries++) {
    const a = hash(o.salt, tries) * Math.PI * 2,
      d = Math.sqrt(hash(o.salt + 1, tries)) * o.radius;
    const x = cx + Math.cos(a) * d,
      z = cz + Math.sin(a) * d;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < Math.max(28, foot * 2 + 8)))
      continue;
    const low = buildable(ctx, x, z, foot, flat);
    if (low === null) continue;
    const model = o.palette[(placed.length + 1) % o.palette.length]!;
    // An enterable building wants level ground: the floor must not be under the terrain
    // (a house on a 0.9 m rise at Fisher's Cove could not be walked into).
    if (ENTRANCE_APRONS[model] && buildable(ctx, x, z, foot, 0.6) === null) continue;
    // Its doors a step at most above the ground outside (the first quarter turn that allows
    // it): a warehouse on a sloping bank by the Old Dam had its door 0.4 m over the ground.
    const first = o.face ?? Math.floor(hash(o.salt + 2, tries) * 4) % 4;
    const turn = [0, 1, 2, 3]
      .map((k) => ((first + k) % 4) as Placement["turn"])
      .find((t) =>
        (ENTRANCE_APRONS[model] ?? []).every(([ax, az]) => {
          const [dx, dz] = turnXZ(ax, az, t);
          const rise = low - ctx.heightAt(x + dx, z + dz);
          return rise <= 0.2 && rise >= -0.3;
        }),
      );
    if (turn === undefined) continue;
    // Clear of what the POI already placed (Fisher's Cove's quay diner had a bungalow on it).
    const [fw, fd] = footAt(model, turn);
    if (
      grid.some(x - fw / 2, z - fd / 2, x + fw / 2, z + fd / 2, (p) => {
        const [pw, pd] = footAt(p.model, p.turn);
        return Math.abs(p.x - x) < (fw + pw) / 2 + 2 && Math.abs(p.z - z) < (fd + pd) / 2 + 2;
      })
    )
      continue;
    placed.push([x, z]);
    out.push({
      model,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi: poi.id,
    });
  }
}

/**
 * Redstone Quarry (I2): the terraced pit is carved by the world builder; the processing plant
 * sits on the eastern benches and a small works yard on the south-western rim (as drawn).
 */
function quarry(poi: Poi, out: Placement[], ctx: Context) {
  // Landmarks: the processing hall on the flat pit floor, the big shed and factory on the benches.
  hamlet(poi, out, ctx, {
    radius: 60,
    foot: 30,
    flat: 2,
    count: 1,
    salt: 615,
    palette: ["ind-hangar"],
  });
  // The factory is 47 × 95 m: sampled at its own half length, or a bench edge ends under it.
  hamlet(poi, out, ctx, {
    at: [560, -40],
    radius: 260,
    foot: 48,
    flat: 2.5,
    count: 1,
    salt: 616,
    palette: ["ind-factory"],
  });
  hamlet(poi, out, ctx, {
    at: [560, -40],
    radius: 260,
    foot: 17,
    flat: 2.5,
    count: 1,
    salt: 617,
    palette: ["ind-warehouse-1"],
  });
  hamlet(poi, out, ctx, {
    at: [560, -40],
    radius: 220,
    foot: 13,
    flat: 1.5,
    count: 9,
    salt: 611,
    palette: [
      "ind-warehouse-3",
      "ind-tank",
      "ind-portal-crane",
      "ind-silo",
      "ind-office-trailer",
      "container-40",
    ],
  });
  hamlet(poi, out, ctx, {
    at: [-520, 420],
    radius: 180,
    foot: 7,
    count: 7,
    salt: 612,
    palette: ["ind-office-trailer", "rural-quonset", "ind-generic-2", "garage", "rural-trailer"],
  });
}

/**
 * Iron Peaks (E–F1): sniper positions (spec §3) on the summit perches the world builder flattens
 * (world.v3.json `perches`, highest first): a radio mast on the top summit as the landmark seen
 * across the map, then guard towers and sandbag nests with an ammo crate.
 */
function ironPeaks(poi: Poi, out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const perches = meta.perches ?? [];
  perches.forEach(({ x, z, y }, i) => {
    const model = i === 0 ? "radio-mast" : i % 2 ? "watchtower" : "sandbags";
    out.push({ model, x, y, z, turn: 0, poi: poi.id });
    if (model === "sandbags")
      out.push({ model: "military-crate", x: x + 5, y, z, turn: 1, poi: poi.id });
    // The rim (map audit, 2026-11-04: a bare table top): rocks to peek around at its edge.
    for (let k = 0; k < 5; k++) {
      const a = ((k + hash(1400 + i, k)) / 5) * Math.PI * 2,
        d = 11.5 + hash(1410 + i, k) * 2;
      crag(
        k % 2 ? "rock-mid-1" : "rock-mid-2",
        x + Math.cos(a) * d,
        z + Math.sin(a) * d,
        1420 + i * 10 + k,
      );
    }
  });
  // Outcrops on the upper faces: cover on the climb and a broken, rocky read. They sit into the
  // slope (buried uphill, standing out downhill, toward a climber), on steeper ground than the
  // countryside's boulders tolerate.
  function crag(model: string, x: number, z: number, salt: number) {
    const [foot, relief] = CRAG_FIT[model]!;
    // Not on a climbing rope's line or where its climber steps off (rope.ts).
    if (onRopeRoute(x, z, foot + 3)) return;
    const hs = [-foot, foot].flatMap((ox) =>
      [-foot, foot].map((oz) => ctx.heightAt(x + ox, z + oz)),
    );
    const low = Math.min(...hs);
    if (Math.max(...hs) - low > relief) return;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +(low - 0.3).toFixed(2),
      z: +z.toFixed(2),
      turn: (Math.floor(hash(salt, 9) * 4) % 4) as Placement["turn"],
      poi: poi.id,
    });
  }
  const CELL = 28;
  const n = Math.ceil(poi.radius / CELL);
  for (let gz = -n; gz <= n; gz++)
    for (let gx = -n; gx <= n; gx++) {
      const salt = 1500_000 + (gz + n) * 100 + (gx + n);
      if (hash(salt, 1) > 0.5) continue;
      const x = poi.x + (gx + hash(salt, 2)) * CELL,
        z = poi.z + (gz + hash(salt, 3)) * CELL;
      if (Math.hypot(x - poi.x, z - poi.z) > poi.radius) continue;
      if (ctx.heightAt(x, z) < 180) continue; // the forest below has its own cover
      if (perches.some((p) => Math.hypot(p.x - x, p.z - z) < 22)) continue;
      if (roadDistance(meta, x, z, 10) < 9) continue;
      const r = hash(salt, 4);
      crag(
        r < 0.3 ? "rock-big-1" : r < 0.5 ? "rock-big-2" : r < 0.75 ? "rock-mid-1" : "rock-mid-2",
        x,
        z,
        salt,
      );
      if (hash(salt, 5) < 0.5) {
        const a = hash(salt, 6) * Math.PI * 2;
        crag("rock-mid-2", x + Math.cos(a) * 7, z + Math.sin(a) * 7, salt + 7);
      }
    }
}
/** Half-size and the most ground relief under it for an outcrop set into a slope. */
const CRAG_FIT: Record<string, [number, number]> = {
  "rock-big-1": [3.5, 3.6],
  "rock-big-2": [4.5, 3.6],
  "rock-mid-1": [1.75, 2.2],
  "rock-mid-2": [1.5, 1.9],
};

/** Old Dam (C5): the dam wall is world data (bridges.ts); a power house and sheds by its ends. */
function oldDam(poi: Poi, out: Placement[], ctx: Context) {
  const dam = ctx.meta.bridges.find((b) => b.id === "old-dam");
  if (!dam) return;
  for (const [end, salt] of [
    [dam.a, 613],
    [dam.b, 614],
  ] as const)
    hamlet(poi, out, ctx, {
      at: [end[0] - poi.x, end[1] - poi.z],
      radius: 160,
      foot: 9,
      flat: 1.5,
      count: 4,
      salt,
      palette: ["ind-warehouse-1", "ind-office-trailer", "ind-generic-2", "shed"],
    });
}

/**
 * Town features (owner, 2026-11-04: "should not be generic towns"). Block edges: z0 is the north
 * street; turn 0 faces +z (south), 1 faces +x (east), 2 faces −z, 3 faces −x.
 */
/** Homes that get a mailbox at the kerb. */
const MAILBOX = new Set([
  "house",
  "rural-house",
  "bungalow",
  "rural-wood-1",
  "rural-mobile-home",
  ...HOMES_WITH_LOTS,
]);

/** A school (Erangel's school): the building on the block's north half, a basketball court
 * with bleachers to the south, school buses at the kerb (2026-11-08 audit). */
const schoolBlock: Feature["build"] = (b, put) => {
  // (The school rebuilt in the town kit, 2026-11-29: its roof plant is its own.)
  put("school", b.cx, b.z0 + 30, 0, 2);
  put("basketball-hoop", b.cx - 14, b.z1 - 22, 1, 0.3);
  put("basketball-hoop", b.cx + 14, b.z1 - 22, 3, 0.3);
  put("bleacher", b.cx - 4, b.z1 - 9, 2, 0.5);
  put("bleacher", b.cx + 4, b.z1 - 9, 2, 0.5);
  put("school-bus", b.x0 + 8, b.z1 - 14, 0, 0.5);
  put("school-bus", b.x1 - 8, b.z1 - 14, 0, 0.5);
  for (let k = 0; k < 4; k++) put("car-sedan", b.x1 - 10, b.z0 + 70 + k * 7, 1, 0.5);
};

/** A gas station on a town corner: the forecourt, its shop behind, cars at the pumps. */
const gasStation: Feature["build"] = (b, put) => {
  put("gas-forecourt", b.x0 + 16, b.z0 + 14, 0, 1);
  put("rural-store-1", b.x0 + 16, b.z0 + 36, 2, 1);
  put("car-pickup", b.x0 + 10, b.z0 + 12, 1, 0.3);
  put("car-sedan", b.x0 + 22, b.z0 + 16, 1, 0.3);
  put("transformer-kiosk", b.x0 + 34, b.z0 + 40, 0, 0.5);
};

/** Northstar's town square: fire station, shops and diner round a plaza the police held
 * (cruisers, jersey-barrier lines, sandbags, wire). */
const townSquare: Feature["build"] = (b, put) => {
  put("fire-station", b.cx, b.z0 + 13, 0, 1);
  // (The rebuilt town, 2026-11-27: its main-street blocks and corner store round the square in
  // place of the downloaded one-storey shops.)
  let k = 0;
  for (let x = b.x0 + 12; x + 9 < b.x1; x += 22)
    put(k++ % 2 ? "ns-corner-store" : "ns-main-street", x, b.z1 - 8, 2, 1);
  put("police-station", b.x0 + 6.5, b.cz + 6, 1, 1);
  put("ns-corner-store", b.x1 - 8, b.cz + 6, 3, 1);
  for (const [dx, dz, turn] of [
    [-14, 0, 1],
    [14, 8, 1],
    [-4, 18, 0],
    [8, -6, 0],
    [22, -4, 1],
    [-22, 14, 1],
  ] as const)
    put("car-cruiser", b.cx + dx, b.cz + 10 + dz, turn, 0.6);
  for (let k = -4; k <= 4; k++) put("jersey", b.cx + k * 2.3, b.cz + 36, 1, 0.1);
  for (let k = -3; k <= 3; k++) put("jersey", b.cx - 30, b.cz + 10 + k * 2.3, 0, 0.1);
  put("sandbags", b.cx + 32, b.cz + 4, 0, 0.5);
  put("barbed-barrier", b.cx, b.cz + 42, 0, 0.3);
};
/**
 * Apartment blocks along both long fronts of a block, balconies to the street, a car park
 * between the rows: our enterable 4-storey block (art/blender/br/build_apartment.mjs: stairwell,
 * corridor, three flats a floor), every third one the Bauhaus shell (solid) for variety.
 */
const apartments: Feature["build"] = (b, put) =>
  apartmentsOf(["apartment", "apartment", "bauhaus-block"])(b, put);
/** The apartments feature with a town's own blocks (the rebuilt towns, 2026-11-27). */
const apartmentsOf =
  (blocks: string[]): Feature["build"] =>
  (b, put) => {
    let k = 0;
    for (let x = b.x0 + 12; x + 10 < b.x1; x += 27) {
      const model = () => blocks[k % blocks.length]!;
      put(model(), x, b.z0 + 8.5, 2, 1.5);
      k++;
      if (b.z1 - b.z0 > 70) {
        put(model(), x, b.z1 - 8.5, 0, 1.5);
        k++;
      }
      if (hash(721, k) < 0.6) put("car-sedan", x + 3, b.cz, 1, 0.6);
      if (hash(722, k) < 0.4) put("car-pickup", x - 5, b.cz + 6, 1, 0.6);
    }
  };
/** A town's police station (our enterable two-storey station) facing the street, cruisers
 * parked in front, a jersey-barrier line and a car park behind. */
const policeBlock: Feature["build"] = (b, put) => {
  put("police-station", b.cx, b.z0 + 7.5, 2, 1.5);
  for (let i = 0; i < 4; i++) put("car-cruiser", b.cx - 9 + i * 6, b.z0 + 17, 1, 0.6);
  for (let i = -4; i <= 4; i++) put("jersey", b.cx + i * 2.3, b.z0 + 21, 1, 0.1);
  put("car-sedan", b.cx + 14, b.cz + 4, 1, 0.6);
};
/** Millhaven's rail yard: rows of containers, some stacked two high, forklifts and pallets. */
const containerYard: Feature["build"] = (b, put) => {
  // At most 130 × 90 m in the block's middle (a yard, not a city of containers).
  const x0 = Math.max(b.x0 + 10, b.cx - 65),
    x1 = Math.min(b.x1 - 10, b.cx + 65),
    z0 = Math.max(b.z0 + 8, b.cz - 45),
    z1 = Math.min(b.z1 - 8, b.cz + 45);
  let k = 0;
  for (let z = z0; z < z1; z += 11)
    for (let x = x0; x < x1; x += 15) {
      k++;
      if (hash(701, k) < 0.2) continue;
      const big = hash(702, k) < 0.7;
      if (!put(big ? "container-40" : "container-20", x, z, 0, 0.8)) continue;
      if (!big && hash(703, k) < 0.35) put("container-20", x, z, 0, 0, CONTAINER_STACK);
      if (hash(704, k) < 0.15) put("forklift", x, z + 5, 1, 0.3);
      else if (hash(705, k) < 0.2) put("pallets", x + 4, z + 5, 1, 0.3);
    }
};
/** Millhaven's grain elevator: silo rows, two tanks, huts and a loading yard. */
const grainElevator: Feature["build"] = (b, put) => {
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 6; c++) put("ind-silo", b.cx - 12 + c * 4.6, b.cz - 20 + r * 5, 0, 0.6);
  put("ind-tank", b.cx - 28, b.cz + 16, 0, 1);
  put("ind-tank", b.cx + 4, b.cz + 16, 0, 1);
  put("rural-quonset", b.cx + 30, b.cz - 18, 0, 1);
  put("rural-quonset", b.cx + 30, b.cz + 4, 0, 1);
  put("ind-office-trailer", b.cx - 30, b.cz - 20, 0, 1);
  for (let k = 0; k < 4; k++) put("pallets", b.cx - 10 + k * 4, b.cz + 34, 0, 0.3);
  put("forklift", b.cx + 10, b.cz + 34, 1, 0.3);
  put("grain-silo", b.cx - 40, b.cz - 20, 0, 1);
  put("grain-silo", b.cx - 40, b.cz - 10, 0, 1);
};
/** Crossroads' truck stop at the junction: the diner, fuel tanks, parked rigs and pickups. */
const truckStop: Feature["build"] = (b, put) => {
  put("rural-diner", b.cx - 10, b.z0 + 6, 2, 1);
  put("dumpsters", b.cx - 10, b.z0 + 16, 0, 0.5);
  put("fuel-tank", b.cx + 18, b.cz - 6, 0, 1);
  put("fuel-tank", b.cx + 30, b.cz - 6, 0, 1);
  for (let k = 0; k < 4; k++) put("rural-trailer", b.cx - 24 + k * 7, b.cz + 18, 0, 0.8);
  for (let k = 0; k < 4; k++) put("car-pickup", b.cx + 12 + k * 7, b.cz + 20, 0, 0.6);
  put("rural-store-1", b.x1 - 8, b.cz, 3, 1);
  for (let k = 0; k < 3; k++)
    for (const dz of [0, 5]) put("gas-pump", b.cx + 6 + k * 4, b.z0 + 14 + dz, 0, 0.3);
  // Rigs parked overnight along the back of the lot (big cover by the junction).
  for (let k = 0; k < 3; k++) {
    put("semi-cab", b.x0 + 8 + k * 9, b.z1 - 30, 0, 0.6);
    put("reefer-trailer", b.x0 + 8 + k * 9, b.z1 - 19, 0, 0.6);
  }
};
/** Millhaven's works (location audit 2026-11-09): a factory hall, the foundry, a loading shed
 * on the old spur, the gas holder and the works' substation, with yard clutter to fight
 * through. */
const worksYard: Feature["build"] = (b, put) => {
  put("factory-hall", b.x0 + 12, b.cz, 0, 1);
  put("ind-smith", b.cx + 6, b.z0 + 12, 0, 1);
  put("ind-loadbay", b.x1 - 12, b.cz + 4, 0, 1);
  if (!put("ind-tank-2", b.cx + 8, b.z1 - 16, 0, 1)) put("ind-tank-2", b.cx - 6, b.z1 - 16, 0, 1);
  put("ind-substation", b.cx - 2, b.cz + 4, 0, 0.6);
  for (const [dx, dz, m, t] of [
    [-6, -8, "container-20", 0],
    [-6, -4.5, "container-20", 0],
    [10, 10, "forklift", 1],
    [14, 6, "pallets", 0],
    [2, 14, "oil-drums", 0],
    [-10, 16, "pallets", 1],
    [18, -6, "dumpsters", 0],
  ] as const)
    put(m, b.cx + dx, b.cz + dz, t as Placement["turn"], 0.5);
};
/** Crossroads' farm market: two barns, hay stacks, a hut and pickups. */
const farmMarket: Feature["build"] = (b, put) => {
  put("barn", b.cx - 16, b.cz - 12, 0, 1);
  put("barn", b.cx + 16, b.cz - 12, 0, 1);
  put("rural-quonset", b.cx, b.cz + 22, 0, 1);
  for (let k = 0; k < 8; k++)
    put("hay-bales", b.cx - 30 + (k % 4) * 6, b.cz + 10 + Math.floor(k / 4) * 5, 0, 0.3);
  put("car-pickup", b.cx + 22, b.cz + 14, 1, 0.6);
  put("car-pickup", b.cx + 28, b.cz + 14, 1, 0.6);
  // The concrete silo cluster: Crossroads' landmark over the fields.
  if (!put("silo-cluster", b.x1 - 16, b.z1 - 20, 0, 1))
    put("silo-cluster", b.x0 + 16, b.z1 - 20, 0, 1);
};
/**
 * A town park (owner, 2026-11-04 downloads): the church on the street with its steeple as a
 * landmark, a playground, a gazebo, picnic tables, apple trees and bins.
 */
const park: Feature["build"] = (b, put) => {
  put("church", b.cx - 18, b.z0 + 7, 2, 1.5);
  put("playground", b.cx + 14, b.cz - 4, 0, 1);
  put("gazebo", b.cx - 14, b.cz + 14, 0, 1);
  for (const [dx, dz] of [
    [6, 16],
    [12, 20],
    [-4, 24],
    [22, 12],
  ] as const)
    put("picnic-table", b.cx + dx, b.cz + dz, 0, 0.6);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    put("orchard-tree", b.cx + Math.cos(a) * 30, b.cz + Math.sin(a) * 24, 0, 0.5);
  }
  put("trash-can", b.cx + 2, b.cz + 10, 0, 0.3);
  put("trash-can", b.cx - 24, b.cz + 6, 0, 0.3);
};
/**
 * Northfield's building site: a tower crane over a half-built block (foundations and the
 * container site office), dump trucks, pallets and a jersey-barrier fence.
 */
const constructionSite: Feature["build"] = (b, put) => {
  put("tower-crane", b.cx - 10, b.cz, 1, 1);
  put("soil-patch", b.cx + 14, b.cz - 12, 0, 0.2);
  put("soil-patch", b.cx + 14, b.cz + 2, 0, 0.2);
  put("container-20", b.cx + 32, b.cz - 20, 0, 0.6);
  put("container-20", b.cx + 32, b.cz - 15, 0, 0.6);
  put("dump-truck", b.cx + 30, b.cz + 10, 0, 0.6);
  put("dump-truck", b.cx - 30, b.cz + 22, 1, 0.6);
  put("forklift", b.cx + 4, b.cz + 22, 1, 0.3);
  for (let k = 0; k < 4; k++) put("pallets", b.cx - 4 + k * 4, b.cz + 28, 0, 0.3);
  for (let k = -6; k <= 6; k++) put("jersey", b.cx + k * 2.3, b.z0 + 4, 1, 0.1);
};
/** Riverwood's trailer park: mobile homes in rows with sheds and pickups between. */
const trailerPark: Feature["build"] = (b, put) => {
  const x0 = Math.max(b.x0 + 6, b.cx - 70),
    x1 = Math.min(b.x1 - 6, b.cx + 70),
    z0 = Math.max(b.z0 + 9, b.cz - 45),
    z1 = Math.min(b.z1 - 9, b.cz + 45);
  let k = 0;
  for (let z = z0; z < z1; z += 17)
    for (let x = x0; x < x1; x += 12) {
      k++;
      const r = hash(711, k);
      if (r < 0.62) put("rural-mobile-home", x, z, hash(712, k) < 0.5 ? 0 : 2, 0.8);
      else if (r < 0.74) put("shed", x, z, 0, 0.8);
      else if (r < 0.86) put("car-pickup", x, z, 1, 0.6);
      else if (r < 0.92) put("rural-trailer", x, z, 0, 0.8);
    }
};

/**
 * The four first towns rebuilt (owner, 2026-11-27: "re-build 4 major citys … i dont want to have
 * the sketch houses because they are boring no secound floors … build 12 diffrent
 * apartment/houses for each nighberhood with multible floors and roof topps"): each grid is
 * built of its own twelve houses (art/blender/br/towns, modelled in Blender), two to four
 * storeys, a stair to every floor and a roof top on every one, in place of the downloaded
 * one-storey houses, shops and bungalows. The towns' landmarks (the square, the school, the
 * gas station, the works, the truck stop, the farm market, the trailer park) stay.
 */
const TOWN_HOUSES = {
  northstar: {
    core: [
      "ns-brick-walkup",
      "ns-corner-store",
      "ns-main-street",
      "ns-mansard-flats",
      "ns-rowhouses",
      "ns-garden-apartments",
      "ns-triple-decker",
      "ns-main-street",
    ],
    homes: [
      "ns-victorian",
      "ns-colonial",
      "ns-saltbox",
      "ns-fourplex",
      "ns-cottage-tower",
      "ns-triple-decker",
      "ns-rowhouses",
      "ns-colonial",
      "garage",
    ],
    edge: ["barn", "shed", "ns-colonial", "ns-saltbox"],
    blocks: ["ns-brick-walkup", "ns-garden-apartments", "ns-mansard-flats"],
  },
  millhaven: {
    core: [
      "mh-corner-tavern",
      "mh-tenement",
      "mh-dutch-duplex",
      "mh-garage-flats",
      "mh-mill-lofts",
      "mh-container-flats",
      "mh-sawtooth-works",
      "mh-tenement",
    ],
    homes: [
      "mh-worker-row",
      "mh-company-house",
      "mh-foreman-house",
      "mh-gambrel-house",
      "mh-dutch-duplex",
      "mh-container-flats",
      "mh-worker-row",
      "mh-company-house",
      "mh-corner-tavern",
      "mh-garage-flats",
      "mh-sawtooth-works",
      "mh-tenement",
      "garage",
    ],
    edge: ["shed", "rural-quonset", "mh-company-house", "mh-gambrel-house"],
    blocks: ["mh-block-flats", "mh-mill-lofts", "mh-block-flats", "mh-tenement"],
  },
  crossroads: {
    core: [
      "cr-trading-post",
      "cr-feed-store",
      "cr-motor-court",
      "cr-mission-house",
      "cr-pueblo-terraces",
      "cr-stucco-duplex",
      "cr-trading-post",
    ],
    homes: [
      "cr-hacienda",
      "cr-adobe-courtyard",
      "cr-ranch-two",
      "cr-foursquare",
      "cr-desert-modern",
      "cr-stucco-duplex",
      "cr-barn-lofts",
      "cr-pueblo-terraces",
      "cr-mission-house",
      "cr-motor-court",
      "cr-feed-store",
      "cr-trading-post",
      "garage",
    ],
    edge: ["barn", "shed", "rural-quonset", "cr-barn-lofts", "cr-ranch-two"],
  },
  riverwood: {
    core: [
      "rw-mercantile",
      "rw-river-flats",
      "rw-boathouse",
      "rw-mill-row",
      "rw-timber-lodge",
      "rw-split-modern",
      "rw-mercantile",
    ],
    homes: [
      "rw-log-house",
      "rw-craftsman",
      "rw-chalet",
      "rw-cabin-duplex",
      "rw-stone-cottage",
      "rw-lookout-house",
      "rw-split-modern",
      "rw-chalet",
      "rw-timber-lodge",
      "rw-boathouse",
      "rw-river-flats",
      "rw-mill-row",
      "garage",
    ],
    edge: ["barn", "shed", "rw-log-house", "rw-stone-cottage"],
  },
} as const;
/** Every rebuilt town's house (yards, mailboxes, the tests). */
export const TOWN_HOUSE_MODELS = new Set<string>(
  Object.values(TOWN_HOUSES).flatMap((t) =>
    [...t.core, ...t.homes, ...t.edge, ...("blocks" in t ? t.blocks : [])].filter((m) =>
      /^(ns|mh|cr|rw)-/.test(m),
    ),
  ),
);

/** Northstar Town (B1–C2): the map's largest street grid; the town square (fire station and a
 * police checkpoint) in the middle, main-street blocks and walk-ups round it, its painted
 * houses beyond, farm buildings on the fringes (TOWN_HOUSES.northstar). */
function northstar(poi: Poi, out: Placement[], ctx: Context) {
  const T = TOWN_HOUSES.northstar;
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [...T.core],
      homes: [...T.homes],
      edge: [...T.edge],
      infill: {
        designs: [
          "ns-deco-hotel",
          "ns-federal-house",
          "ns-shingle-cottage",
          "ns-firehouse-lofts",
          "ns-glass-townhouses",
          "ns-bank-flats",
        ],
        count: 7,
      },
    },
    601,
    [],
    [
      { near: [0, 0], build: townSquare },
      { near: [-250, 150], build: apartmentsOf([...T.blocks]) },
      { near: [250, -150], build: apartmentsOf([...T.blocks].reverse()) },
      { near: [-120, -60], build: park },
      { near: [200, 200], build: schoolBlock },
      { near: [-350, -250], build: gasStation },
    ],
  );
}

/** Millhaven (B3–D4): the industrial town: the water tower over the main street (as drawn), its
 * mill town's brick lofts, tenements and worker rows in the west and middle, warehouses and a
 * factory in the eastern blocks (TOWN_HOUSES.millhaven). */
function millhaven(poi: Poi, out: Placement[], ctx: Context) {
  const T = TOWN_HOUSES.millhaven;
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [...T.core],
      homes: [...T.homes],
      edge: [...T.edge],
      industryFrom: 6,
      infill: {
        designs: [
          "mh-union-hall",
          "mh-brewery",
          "mh-bakery-row",
          "mh-steel-lofts",
          "mh-boarding-house",
          "mh-pumphouse-flats",
        ],
        count: 14,
      },
      more: {
        designs: [
          "mh-court-tenement",
          "mh-clock-hall",
          "mh-owners-villa",
          "mh-print-works",
          "mh-chapel-lofts",
          "mh-dock-flats",
        ],
        count: 44,
        rows: 32,
      },
      // (Location audit 2026-11-09: two warehouse models were all of Millhaven's industry.)
      industry: [
        "ind-warehouse-1",
        "factory-hall",
        "ind-warehouse-3",
        "ind-smith",
        "ind-warehouse-4",
        "rural-quonset",
        "ind-warehouse-1",
        "factory-hall",
      ],
    },
    602,
    [
      // Concept map px (356, 335) and (410, 385).
      ["ind-watertower", 322, -398, 0],
      ["ind-factory", 779, 25, 0],
    ],
    [
      { near: [560, -250], build: containerYard },
      { near: [-450, 150], build: grainElevator },
      { near: [-150, -150], build: apartmentsOf([...T.blocks]) },
      { near: [150, 100], build: policeBlock },
      { near: [-60, 200], build: park },
      { near: [250, -150], build: schoolBlock },
      { near: [-300, 250], build: gasStation },
      { near: [620, 60], build: worksYard },
    ],
  );
}

/** Crossroads (E3–F5): the junction town of the plains: its trading post, feed store and motor
 * court round the truck stop, adobe, hacienda and ranch houses toward the fields around it
 * (TOWN_HOUSES.crossroads). */
function crossroads(poi: Poi, out: Placement[], ctx: Context) {
  const T = TOWN_HOUSES.crossroads;
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [...T.core],
      homes: [...T.homes],
      edge: [...T.edge],
      infill: {
        designs: [
          "cr-spanish-revival",
          "cr-territorial",
          "cr-diner-flats",
          "cr-courtyard-flats",
          "cr-stone-ranch",
          "cr-casita-mirador",
        ],
        count: 7,
      },
    },
    603,
    [],
    [
      { near: [0, 0], build: truckStop },
      { near: [350, 250], build: farmMarket },
      { near: [-200, -100], build: policeBlock },
      { near: [120, -120], build: park },
      // (Location audit 2026-11-09: the junction town had no school; its children went to
      // Millhaven's.)
      { near: [-260, 160], build: schoolBlock },
    ],
  );
}

/**
 * Central Hospital (H4): the mega hospital (2026-11-13, hospitalCampus): the main block, the two
 * wings and the emergency department round the courtyard, joined by sky bridges; round it the
 * outer ring of staff blocks, the ambulance station and the pharmacy, two helipads, car parks.
 */
function hospital(poi: Poi, out: Placement[], ctx: Context) {
  const { at, scatter } = builder(poi, out);
  // The mega hospital (2026-11-13): four blocks round the courtyard and their sky bridges, in
  // place of the two industrial wings, the north block and the terminal.
  hospitalCampus(poi, out);
  hospitalRing(poi, out);
  at("ind-building-1", 110, -30, 0);
  at("warehouse", -110, -30, 0);
  at("helideck", 110, 50, 0);
  at("ind-generic-2", -110, 40, 0);
  // Campus outer ring: the ambulance station on the west, staff and clinic blocks to the south,
  // a pharmacy by the main entrance and a second helipad.
  at("fire-station", -110, 62, 0);
  at("ind-building-1", -80, -112, 1);
  at("ind-building-1", 50, -152, 1);
  at("brick-shop", -40, -142, 0);
  at("helideck", 160, 50, 0);
  scatter("car-sedan", 8, -35, -175, 50, 20, 607);
  // (Inside the quarter's ring road since 2026-12-05: they stood across Market Street.)
  scatter("car-sedan", 8, 100, 112, 40, 14, 604);
  scatter("car-cruiser", 4, -110, 90, 40, 40, 605);
  scatter("car-pickup", 5, 110, -100, 40, 30, 606);
  // The courtyard between the two wings (location audit 2026-11-09: 36 m of bare paving): a
  // decontamination line of tents, ambulances backed up to it, barriers and planting as cover.
  at("army-tent", 0, -46, 0);
  at("medical-tent", -8, -22, 1);
  at("medical-tent", 8, -22, 3);
  at("ambulance", -11, -4, 0);
  at("ambulance", 11, -4, 0);
  for (const [dx, dz, m, t] of [
    [0, -6, "jersey", 0],
    [-9, -33, "jersey", 1],
    [9, -33, "jersey", 1],
    [-12, -55, "bush-tall", 0],
    [12, -55, "bush-tall", 0],
    [0, -30, "stretcher", 0],
    [3, -30, "stretcher", 0],
    [-3, -12, "picnic-table", 0],
    [5, -12, "oxygen-tank", 0],
  ] as const)
    at(m, dx, dz, t as Placement["turn"]);
  hospitalQuarter(poi, out, ctx);
}

/**
 * The hospital quarter (owner, 2026-12-05: "Central Hospital … Expansion", the hospital in the
 * middle and the new buildings on all four sides; "the expended nighberhoods should be fun to
 * play around not generic and flat"): 29 buildings modelled in Blender (towns/designs_hospital.py)
 * outside a ring road round the campus, on the plots art/br/hospital_quarter.py graded for them
 * (hospital-quarter.json: the lots, streets and plazas, POI-relative). Then what makes the
 * streets a place to fight through: lamps along both pavements, the high street's benches, bins,
 * shelters and café tables, the ambulance bay's ambulances and barriers, a car park, the hill's
 * front gardens, the service yards' skips and pallets, and in each gap between two buildings a
 * piece of cover across it (cars, barriers, hedges, skips), so no alley is a bare run.
 */
export const HOSPITAL_QUARTER = hospitalQuarterPlan as {
  poi: string;
  lots: Array<{ design: string; x: number; z: number; turn: Placement["turn"] }>;
  roads: Array<{ name: string; width: number; points: Array<[number, number]> }>;
  plazas: Array<{ name: string; rect: [number, number, number, number] }>;
};

function hospitalQuarter(poi: Poi, out: Placement[], ctx: Context) {
  const Q = HOSPITAL_QUARTER;
  const W = (dx: number, dz: number) => [poi.x + dx, poi.z + dz] as const;
  // The buildings first, each on its plot (level at its street's height, which on the hill and
  // the north-east rise is not the campus pad's: groundPlacer would sink a plot 0.3–1.5 m over
  // the pad to the pad, its doors under the pavement), at the plot's low point; the hospital's
  // own where that is the pad's, else on the terrain as the countryside's. Everything else then
  // keeps clear of them and their doors.
  const pad = poi.padHeight ?? 0;
  for (const lot of Q.lots) {
    const [x, z] = W(lot.x, lot.z);
    const [w, d] = footAt(lot.design, lot.turn);
    let low = Infinity;
    for (const [px, pz] of [
      [x, z],
      [x - w / 2, z - d / 2],
      [x + w / 2, z - d / 2],
      [x - w / 2, z + d / 2],
      [x + w / 2, z + d / 2],
    ] as const)
      low = Math.min(low, ctx.heightAt(px, pz));
    out.push({
      model: lot.design,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn: lot.turn,
      poi: Math.abs(low - pad) < 1.4 ? poi.id : "countryside",
    });
  }
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 470);
  const try_ = (model: string, dx: number, dz: number, turn: Placement["turn"], margin = 0.4) => {
    const [x, z] = W(dx, dz);
    return put(model, x, z, turn, { margin, flat: 0.8 });
  };
  /** Small dressing whose footprint the placers do not know (a hedge, a tree, a stretcher):
   * set on the ground where it is put, in spots chosen clear of the doors and the streets. */
  const set = (model: string, dx: number, dz: number, turn: Placement["turn"] = 0, up = 0) => {
    const [x, z] = W(dx, dz);
    const y = ctx.heightAt(x, z);
    out.push({
      model,
      x: +x.toFixed(2),
      y: +(y + up).toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi: Math.abs(y - pad) < 1.4 ? poi.id : "countryside",
    });
  };
  // The ring's four sides (the JSON's first four roads), and the side of each the buildings
  // stand on (+1: the larger coordinate).
  const ring = Q.roads.slice(0, 4).map((r) => {
    const [[x0, z0], [x1, z1]] = [r.points[0]!, r.points[r.points.length - 1]!];
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const at = alongX ? z0 : x0;
    const lots = Q.lots.filter((l) => Math.abs((alongX ? l.z : l.x) - at) < 40);
    const outward = Math.sign(lots.reduce((s, l) => s + (alongX ? l.z : l.x) - at, 0)) || 1;
    return {
      alongX,
      at,
      outward,
      lots,
      a0: alongX ? Math.min(x0, x1) : Math.min(z0, z1),
      a1: alongX ? Math.max(x0, x1) : Math.max(z0, z1),
    };
  });
  // Lamps along both pavements (5.6 m off the centre line), staggered every 17 m.
  for (const side of ring)
    for (let a = side.a0 + 16, k = 0; a <= side.a1 - 16; a += 17, k++) {
      const off = (k % 2 ? 1 : -1) * 5.6;
      const facing: Placement["turn"] = side.alongX ? (off > 0 ? 2 : 0) : off > 0 ? 3 : 1;
      if (side.alongX) try_("street-lamp", a, side.at + off, facing, 0.2);
      else try_("street-lamp", side.at + off, a, facing, 0.2);
    }
  // Traffic signals at the ring's corners and where Ambulance Road meets it.
  for (const [dx, dz, t] of [
    [-166, -211, 1],
    [211, -211, 3],
    [211, 141, 3],
    [-166, 141, 1],
    [57, 141, 3],
  ] as const)
    try_("traffic-signal", dx, dz, t as Placement["turn"], 0.2);
  // The high street (Market Street, facing the emergency department): shelters, benches, bins
  // and bike stands on the shops' side, café tables, planters and trees on Market Square.
  for (const [m, dx, dz, t] of [
    ["tram-shelter", -100, 147.5, 2],
    ["tram-shelter", 104, 147.5, 2],
    ["bench-modern", -64, 141.8, 2],
    ["bench-modern", -30, 141.8, 2],
    ["bench-modern", 34, 141.8, 2],
    ["bench-modern", 136, 141.8, 2],
    ["city-bin", -70, 140.8, 0],
    ["city-bin", 30, 140.8, 0],
    ["city-bin", 130, 140.8, 0],
    ["bay-bike-stand", -134, 142, 0],
    ["bay-bike-stand", 72, 142, 0],
    ["kiosk", 2, 166, 2],
    ["picnic-table", -2, 150, 1],
    ["picnic-table", 7, 152, 1],
    ["bay-planter", -3, 158, 0],
    ["bay-planter", 8, 160, 0],
    ["phone-booth", -138, 147, 2],
  ] as const)
    try_(m, dx, dz, t as Placement["turn"]);
  set("tree-birch", -3.5, 168.5);
  set("tree-birch", 8.5, 168.5);
  // The ambulance bay by the emergency department: its bays' lines, three ambulances backed in,
  // stretchers, the sign and the barriers that close it to the street.
  const [b0, b1, b2, b3] = Q.plazas.find((p) => p.name === "Ambulance bay")!.rect;
  const bx = (b0 + b2) / 2,
    bz = (b1 + b3) / 2;
  try_("lot-lines", bx, bz, 0, 0.05);
  for (const ax of [bx - 12, bx, bx + 12]) set("civ-ambulance", ax, bz - 1, 2);
  set("hosp-stretcher", bx - 6, b1 + 1.5, 1);
  set("hosp-stretcher", bx + 6, b1 + 1.5, 1);
  set("hosp-sign", b2 + 2.5, b1 + 1.5, 3);
  for (const ax of [b0 + 4, b0 + 15, b0 + 28]) try_("jersey", ax, b3 + 1.4, 0, 0.2);
  // The car park off Hospital Avenue: a row of bays down each side of its aisle, cars in most.
  const [c0, c1, c2, c3] = Q.plazas.find((p) => p.name === "Hospital car park")!.rect;
  const cx = (c0 + c2) / 2,
    cz = (c1 + c3) / 2;
  try_("lot-lines", cx, cz, 1, 0.05);
  for (let k = 0; k < 6; k++) {
    const z = c1 + 4 + k * 6;
    if (k !== 2) set(k % 2 ? "car-sedan" : "car-pickup", c0 + 3.2, z, 1);
    if (k !== 4) set(k % 3 ? "car-sedan" : "car-cruiser", c2 - 3.2, z, 3);
  }
  set("dumpsters", cx, c1 - 1.5, 0);
  // Cover across every gap between two neighbours on a side, in turn: a parked car behind a
  // barrier, skips with pallets and crates, a hedge pair with a bench, bins behind a low wall.
  // [model, along, out from the pavement's edge, quarter turn from facing the street, set]
  const covers: Array<Array<[string, number, number, number, boolean]>> = [
    [
      ["car-sedan", 0, 3.5, 1, true],
      ["jersey", 0, 8.5, 0, false],
    ],
    [
      ["dumpsters", -1.5, 4, 0, false],
      ["pallets", 2.5, 7, 0, false],
      ["crates-barrels", -1, 10, 0, false],
    ],
    [
      ["bush-tall", -2, 4, 0, true],
      ["bush-tall", 2, 7, 0, true],
      ["bench-park", 0, 10.5, 2, false],
    ],
    [
      ["lot-wall-concrete", 0, 5, 0, true],
      ["wheelie-bins", 0, 9, 0, false],
    ],
  ];
  let salt = 0;
  for (const side of ring) {
    const spans = side.lots
      .map((l) => {
        const [w, d] = footAt(l.design, l.turn);
        const a = side.alongX ? l.x : l.z;
        const half = (side.alongX ? w : d) / 2;
        return [a - half, a + half] as const;
      })
      .sort((p, q) => p[0] - q[0]);
    for (let i = 0; i + 1 < spans.length; i++) {
      const g0 = spans[i]![1],
        g1 = spans[i + 1]![0];
      if (g1 - g0 < 7) continue;
      const mid = (g0 + g1) / 2;
      // (Not across a link road or the car park.)
      const [mx, mz] = side.alongX
        ? [mid, side.at + side.outward * 12]
        : [side.at + side.outward * 12, mid];
      const [wx, wz] = W(mx, mz);
      if (roadDistance(ctx.meta, wx, wz) < 10) continue;
      if (
        Q.plazas.some(
          ({ rect: [p0, p1, p2, p3] }) => mx > p0 - 4 && mx < p2 + 4 && mz > p1 - 4 && mz < p3 + 4,
        )
      )
        continue;
      const base: Placement["turn"] = side.alongX
        ? side.outward > 0
          ? 0
          : 2
        : side.outward > 0
          ? 1
          : 3;
      for (const [m, da, dout, t, small] of covers[salt++ % covers.length]!) {
        const a = mid + da,
          o = side.at + side.outward * (6.5 + dout);
        const turn = ((base + t) % 4) as Placement["turn"];
        const [dx, dz] = side.alongX ? [a, o] : [o, a];
        if (small) set(m, dx, dz, turn);
        else try_(m, dx, dz, turn, 0.3);
      }
    }
  }
  // Hill Road's houses: hedges along their front gardens.
  for (const lot of Q.lots.filter((l) => l.x > 200)) {
    const [, d] = footAt(lot.design, lot.turn);
    set("bush-round", lot.x - 7, lot.z - d / 2 - 1.5);
    set("bush-round", lot.x - 7, lot.z + d / 2 + 1.5);
  }
  // Clinic Street's service yards: a barrier at the works' gate, skips, pallets, a blast wall.
  for (const [m, dx, dz, t] of [
    ["road-barrier", -172, -158, 1],
    ["pallets", -190, -160, 0],
    ["dumpsters", -190, -122, 1],
    ["crates-barrels", -190, -90, 0],
    ["elec-cabinet", -172, -96, 1],
  ] as const)
    try_(m, dx, dz, t as Placement["turn"]);
  set("hesco", -180, -126, 0);
}

/** The mega hospital's blocks (centre, POI-relative) and sky bridges (centre, floor height,
 * along z or x): build_hospital.mjs builds each block at turn 0 for these places. */
export const HOSPITAL_CAMPUS = {
  blocks: {
    "hosp-west": [-40, -15],
    "hosp-east": [40, -15],
    "hosp-main": [0, -74],
    "hosp-er": [0, 44],
  } as Record<string, [number, number]>,
  bridges: [
    // West wing's north end to the main block (first floor), east wing's (second floor).
    ["hosp-bridge-14", -40, -57, 4, 1],
    ["hosp-bridge-14", 40, -57, 8, 1],
    // The wings' south ends to the emergency department: first floor west, its roof east.
    ["hosp-bridge-14", -40, 27, 4, 1],
    ["hosp-bridge-14", 40, 27, 8, 1],
    // Over the courtyard between the wings (second floor).
    ["hosp-bridge-60", 0, -11.5, 8, 0],
  ] as Array<[string, number, number, number, Placement["turn"]]>,
};

type PlanRoom = {
  floor: number;
  side: number;
  bay: number;
  u: number[];
  v: number[];
  hall: boolean;
  kind: string;
};
type PlanBlock = {
  long: string;
  L: number;
  D: number;
  floors: number;
  corridor: number;
  rooms: PlanRoom[];
};

/**
 * The mega hospital (owner, 2026-11-13: "re design the hospital … make each have 2-3 floors and a
 * bridge over to other buildings, so its a mega hospital"; "full interior so its fun to be in
 * this area"): the four blocks and the five sky bridges, then every room furnished by its kind
 * with the owner's downloads (CC BY): ward beds with drips and monitors, examination rooms and
 * imaging, labs, operating theatres and scrub rooms, intensive care bays behind curtains, the
 * emergency department's trauma and treatment bays and its waiting hall, the morgue's cold
 * chambers and dissection table, offices and stores; signs, extinguishers, defibrillators and
 * the odd abandoned stretcher in the corridors (the outbreak's aftermath, our touch).
 */
function hospitalCampus(poi: Poi, out: Placement[]) {
  const y0 = poi.padHeight ?? 0;
  const push = (model: string, x: number, y: number, z: number, turn: Placement["turn"]) =>
    out.push({
      model,
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      z: +z.toFixed(2),
      turn: (((turn % 4) + 4) % 4) as Placement["turn"],
      poi: poi.id,
    });
  for (const [id, [dx, dz]] of Object.entries(HOSPITAL_CAMPUS.blocks))
    push(id, poi.x + dx, y0, poi.z + dz, 0);
  for (const [id, dx, dz, h, turn] of HOSPITAL_CAMPUS.bridges)
    push(id, poi.x + dx, y0 + h, poi.z + dz, turn);
  const blocks = hospitalPlan.blocks as unknown as Record<string, PlanBlock>;
  /** The quarter turn that points a model's +z (its front) along world (fx, fz). */
  const facing = (fx: number, fz: number): Placement["turn"] =>
    Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : fz > 0 ? 0 : 2;
  for (const [id, b] of Object.entries(blocks)) {
    const [bx, bz] = HOSPITAL_CAMPUS.blocks[id]!;
    const cx = poi.x + bx,
      cz = poi.z + bz;
    // Block-local (u along it, v across) to world, and its axes in the world.
    const along = b.long === "x" ? [1, 0] : [0, 1];
    const across = b.long === "x" ? [0, 1] : [1, 0];
    const world = (u: number, v: number) =>
      [cx + along[0]! * u + across[0]! * v, cz + along[1]! * u + across[1]! * v] as const;
    let salt = 0;
    for (const r of b.rooms) {
      const s = r.side;
      const [u0, u1] = r.u as [number, number];
      const vIn = Math.abs(r.v[0]!),
        vOut = Math.abs(r.v[1]!);
      const len = u1 - u0,
        depth = vOut - vIn;
      const fy = y0 + r.floor * 4;
      // In the room: `a` m along it from its start, `d` m in from the corridor wall, `h` up;
      // `face`: where the model's front looks ("in" to the corridor, "out" to the windows,
      // "along" down the room); `rot` adds quarter turns.
      const put = (model: string, a: number, d: number, face: string, h = 0, rot = 0) => {
        const [x, z] = world(u0 + a, s * (vIn + d));
        const f =
          face === "in"
            ? [-s * across[0]!, -s * across[1]!]
            : face === "out"
              ? [s * across[0]!, s * across[1]!]
              : [along[0]!, along[1]!];
        push(model, x, fy + h, z, (facing(f[0]!, f[1]!) + rot) as Placement["turn"]);
      };
      const pick = (k: number) => hash(9_870 + salt * 13 + k, r.bay + r.floor * 31 + s);
      salt++;
      // Beds and tables whose length runs along their model's x (hosp-bed, hosp-stretcher):
      // `rot` 1 lays it along the room's depth.
      switch (r.kind) {
        case "ward":
          // Four beds, two along each side wall (heads to the wall), drips, monitors, a
          // screen between; papers on the floor.
          for (const [k, [ba, bd]] of [
            [1.15, 2.0],
            [len - 1.15, 2.0],
            [1.15, depth - 1.5],
            [len - 1.15, depth - 1.5],
          ].entries()) {
            if (pick(10 + k) < 0.55) put("hosp-bed", ba!, bd!, "in");
            else put("hosp-bed-old", ba!, bd!, "along");
            if (k % 2 === 0) put("iv-drip", ba! + 1.5, bd! + 0.9, "in");
            else put("vitals-monitor", ba! - 1.5, bd! + 0.9, "in");
          }
          put("curtain-screen", len / 2, depth / 2, "along");
          // On the room's end wall between the beds (owner, 2026-11-26: "items that stands in
          // the air": on the windows' wall at the middle it hung in the window's opening).
          put("med-cupboard", 0.16, depth / 2, "along", 1.4);
          if (pick(2) < 0.6) put("paper-debris", len / 2 + 0.6, 1.2, "along");
          break;
        case "icu":
          // Two beds behind their curtains, heads to the windows' wall, monitors and drips.
          for (const a of [1.9, len - 1.9]) {
            put("hosp-bed", a, depth - 1.6, "in", 0, 1);
            put("bed-curtain", a, depth - 1.7, "in");
            put("vitals-monitor", a - 1.3, depth - 0.6, "in");
            put("iv-drip", a + 1.2, depth - 0.6, "in");
          }
          put("med-cart", len / 2, 1.4, "along");
          if (pick(2) < 0.5) put("blood-bag", len / 2, 1.4, "along", 0.95);
          break;
        case "exam":
          put("hosp-bed-old", len / 2, depth - 2.0, "in");
          put("curtain-screen", len / 2 - 1.6, depth - 3.6, "in");
          put("med-cabinet", 0.7, depth - 0.6, "in");
          put("med-cupboard", len - 0.35, 1.0, "along", 1.4, 2);
          put("vitals-monitor", len - 1.0, depth - 0.6, "in");
          break;
        case "imaging":
          put("hosp-stretcher", len / 2, depth / 2, "in", 0, 1);
          put("xray-viewer", 0.12, 2.0, "along", 1.3);
          put("med-partition", len - 1.0, depth - 2.5, "along");
          put("lab-cabinet", len - 1.0, depth - 0.6, "in");
          break;
        case "lab":
          for (const a of [1.0, 2.6, len - 2.6, len - 1.0])
            put("lab-cabinet", a, depth - 0.6, "in");
          for (const a of [1.6, len - 1.6]) {
            put("med-cart", a, depth / 2, "along");
            put("microscope", a, depth / 2, "in", 0.95);
          }
          put("rusty-cart", len - 1.1, 1.6, "along");
          put("first-aid-box", len / 2, depth / 2 + 1.0, "along");
          break;
        case "surgery":
          put("or-table", len / 2, depth / 2 + 0.5, "in");
          put("med-cart", len / 2 + 2.0, depth / 2 + 1.2, "along", 0, 1);
          put("iv-drip", len / 2 - 1.6, depth / 2 + 1.5, "in");
          put("vitals-monitor", len / 2 - 1.4, depth / 2 - 0.6, "in");
          put("med-cabinet", 0.7, depth - 0.6, "in");
          if (pick(3) < 0.5) put("blood-bag", len / 2 + 2.0, depth / 2 + 1.2, "along", 0.95);
          break;
        case "scrub":
          put("med-partition", len / 2, depth / 2, "along");
          put("lab-cabinet", 1.0, depth - 0.6, "in");
          put("curtain-screen", len - 1.2, depth - 1.5, "in");
          break;
        case "nurse":
          put("med-cabinet", 0.7, depth - 0.6, "in");
          put("med-cabinet", 1.8, depth - 0.6, "in");
          put("med-cart", len - 1.2, depth - 1.2, "along");
          put("waiting-chairs", len - 0.6, depth / 2 - 1.0, "along", 0, 3);
          put("first-aid-box", 1.4, 2.0, "along");
          break;
        case "morgue":
          // The cold chambers along the outside wall, the table, a covered body on a stretcher.
          put("morgue-fridge", len / 2, depth - 1.2, "in", 0, 1);
          put("autopsy-table", len / 2, depth / 2 - 0.8, "along", 0, 1);
          put("hosp-stretcher", 1.5, 2.2, "in", 0, 1);
          put("rusty-cart", len - 1.0, 1.4, "along");
          break;
        case "office":
          put("med-cabinet", 0.7, depth - 0.6, "in");
          put("lab-cabinet", 2.2, depth - 0.6, "in");
          put("lab-cabinet", len - 1.0, depth - 0.6, "in");
          put("waiting-chairs", 0.4, depth / 2 - 0.5, "along");
          put("rusty-cart", len - 1.0, 2.0, "along");
          put("paper-debris", len / 2, depth / 2, "along");
          if (pick(4) < 0.6) put("paper-debris", len / 2 + 1, depth / 2 - 1.5, "in");
          if (pick(6) < 0.4) put("first-aid-box", len / 2 - 1.2, depth / 2 + 1.0, "along");
          break;
        case "storage":
          put("lab-cabinet", 1.0, depth - 0.6, "in");
          put("lab-cabinet", 2.6, depth - 0.6, "in");
          put("med-cabinet", len - 0.8, depth - 0.6, "in");
          put("rusty-cart", len - 1.0, 1.6, "along");
          put("first-aid-box", 1.5, 2.0, "along");
          break;
        case "trauma":
          put("hosp-stretcher", len / 2, depth - 2.2, "in", 0, 1);
          put("bed-curtain", len / 2, depth - 2.3, "in");
          put("vitals-monitor", len / 2 - 1.6, depth - 0.7, "in");
          put("med-cart", len - 1.0, 1.6, "along");
          if (pick(5) < 0.6) put("blood-bag", len / 2, depth - 2.2, "in", 0.9);
          break;
        case "treatment":
          for (const [k, a] of [1.8, len - 1.8].entries()) {
            put("hosp-bed-old", a, depth - 1.8, "in");
            put("curtain-screen", a + (k ? -1.3 : 1.3), depth - 3.4, "in");
            put("iv-drip", a + (k ? -1.0 : 1.0), depth - 0.6, "in");
          }
          put("aed-box", 0.12, 1.2, "along", 1.2);
          put("med-cart", len / 2, 1.3, "along");
          break;
        case "entry":
          // A way in (an outside door or a bridge opens into it): chairs along the side walls,
          // a sign, the way through kept clear.
          put("waiting-chairs", 0.4, depth / 2, "along");
          put("waiting-chairs", len - 0.4, depth / 2, "along", 0, 2);
          put("hosp-dir-sign", 0.08, 2.0, "along", 1.5);
          break;
        case "lobby":
        case "waiting":
          // A hall of merged rooms: the reception counter in its first room, chair rows after.
          if (
            r.bay ===
            Math.min(
              ...b.rooms
                .filter((q) => q.hall && q.floor === r.floor && q.side === s)
                .map((q) => q.bay),
            )
          )
            put("reception-desk", len, depth / 2 + 0.6, "in");
          else {
            // Rows of chairs facing the counter, a sign over the way through.
            for (const a of [1.2, 2.6, len - 2.6, len - 1.2])
              for (const d of [depth / 2 - 1.2, depth / 2 + 1.6])
                put("waiting-chairs", a, d, "along", 0, 1);
            put("hosp-sign", len / 2, 1.0, "along", 2.9, 1);
          }
          break;
      }
    }
    // Corridors: hanging signs, an exit sign over each end, extinguishers and defibrillators by
    // the cores, the odd abandoned stretcher and wheelchair, papers.
    const L = b.L;
    for (let f = 0; f < b.floors; f++) {
      const fy = y0 + f * 4;
      const corr = (u: number, v: number) => world(u, v);
      const along0 = facing(along[0]!, along[1]!);
      for (let u = -L / 2 + 10; u < L / 2 - 6; u += 14) {
        const [x, z] = corr(u, 0);
        push("hosp-sign", x, fy + 2.85, z, (along0 + 1) as Placement["turn"]);
      }
      for (const e of [-1, 1]) {
        const [x, z] = corr(e * (L / 2 - 0.45), 0);
        push("exit-sign", x, fy + 2.75, z, facing(-e * along[0]!, -e * along[1]!));
      }
      for (const [k, u] of [-L / 2 + 5, L / 2 - 9].entries()) {
        const side = k ? -1 : 1;
        const [x, z] = corr(u, side * (b.corridor - 0.12));
        push("fire-ext", x, fy, z, facing(-side * across[0]!, -side * across[1]!));
        const [ax, az] = corr(u + 1.2, side * (b.corridor - 0.12));
        push("aed-box", ax, fy + 1.2, az, facing(-side * across[0]!, -side * across[1]!));
      }
      const r = hash(9_990 + f, L);
      const [sx, sz] = corr(-L / 4 + r * 6, -0.8);
      push(r < 0.5 ? "hosp-stretcher" : "wheelchair", sx, fy, sz, along0);
      const [px, pz] = corr(L / 5, 0.6);
      push("paper-debris", px, fy, pz, along0);
    }
  }
}

/**
 * The hospital's outer ring fitted out (owner, 2026-11-13: "the old buildings beside are they
 * still empty? can be made to something"). Each shell gets the job a big hospital keeps round it,
 * placed in the building's own frame (x across, z along, as its model stands at turn 0), with the
 * way in from every door kept clear:
 *  - east hall (ind-building-1, 110, −30): the medical supply depot, rows of pallet racking,
 *    pallets of boxes and medicine in the aisles, forklifts;
 *  - south-west hall (−80, −112): the energy centre, boilers, standby generators, storage tanks,
 *    air handling, switch cabinets and a control corner of server racks;
 *  - south hall (50, −152): the laundry (washers along both walls, folding tables, baskets) and the
 *    kitchen (ranges, dishwashers, prep tables);
 *  - the west warehouse (−110, −30): the pharmacy store, shelving and a dispensing counter;
 *  - the fire station (−110, 62): a fire engine in its bay, hose reels, a work bench;
 *  - the brick shop (−40, −142): the staff canteen;
 *  - the helipads: an air ambulance and a medevac helicopter on their decks.
 */
/** The helideck's deck over its pad (art/blender/br/build_helideck.mjs). */
export const HELIDECK_TOP = 2.7;

export const HOSPITAL_RING = {
  depot: [110, -30, 0],
  energy: [-80, -112, 1],
  laundry: [50, -152, 1],
  pharmacy: [-110, -30, 0],
  fireStation: [-110, 62, 0],
  canteen: [-40, -142, 0],
} satisfies Record<string, [number, number, Placement["turn"]]>;

function hospitalRing(poi: Poi, out: Placement[]) {
  const y0 = poi.padHeight ?? 0;
  /** A placer in the frame of the building at (bx, bz, bt), on its floor `dy` up. */
  const inside =
    ([bx, bz, bt]: [number, number, Placement["turn"]], dy = 0) =>
    (model: string, lx: number, lz: number, t = 0, up = 0) => {
      const [wx, wz] = [
        [lx, lz],
        [lz, -lx],
        [-lx, -lz],
        [-lz, lx],
      ][bt]!;
      out.push({
        model,
        x: +(poi.x + bx + wx!).toFixed(2),
        y: +(y0 + dy + up).toFixed(2),
        z: +(poi.z + bz + wz!).toFixed(2),
        turn: ((bt + t) % 4) as Placement["turn"],
        poi: poi.id,
      });
    };
  // ind-building-1: 27 × 48 m, its hall x ±12.5, z −22 … 21.5; doors mid-side (x ±13.1, z 0), so
  // the cross aisle z −2.5 … 2.5 stays clear in all three.
  const rackBays = [5.6, 9.8, 14, 18.2, -5.6, -9.8, -14, -18.2];

  // The medical supply depot.
  const depot = inside(HOSPITAL_RING.depot);
  for (const x of [-11, -1.12, 1.12, 11])
    for (const z of rackBays) depot("ss-pallet-rack", x, z, 1);
  for (const [x, z] of [
    [-6, -14],
    [-6.2, 12.5],
    [6, -8.5],
    [6.2, 16],
  ] as const) {
    // The pallet set (2.4 × 3.7 m: a stack, loose pallets, one leant on the stack) with its
    // cartons and medicine on the floor beside it, toward the racks (owner, 2026-11-13: "items
    // stand in the air" — they were set 0.96 m up, on top of a stack the set does not have
    // there).
    const side = x < 0 ? -2.3 : 2.3;
    depot("pallets", x, z, 0);
    depot("boxes", x + side, z - 0.8, 0);
    depot("medicine-box", x + side, z + 0.9, 0);
    depot("medicine-box", x + side - Math.sign(side) * 0.55, z + 1.0, 1);
  }
  depot("forklift", -6.5, 6, 0);
  depot("forklift", 6.5, -18, 2);
  depot("pallet-truck", 6.5, 9, 1);
  depot("boxes", -6.5, -20, 1);
  depot("boxes", 6.4, 4.8, 0);
  for (const [x, z] of [
    [-7.4, -5],
    [-7, -4.4],
    [5.4, 11.2],
    [7.6, -13.6],
    [-5.2, 18.8],
  ] as const)
    depot("medicine-box", x, z, 0);
  depot("ss-desk", 7.4, -4.6, 0);
  depot("ss-office-chair", 6.4, -4.6, 1);
  depot("first-aid-box", 8.6, -5.4, 0);

  // The energy centre.
  const energy = inside(HOSPITAL_RING.energy);
  for (const x of [-8, -4, 0, 4, 8]) energy("boiler", x, 20.8, 2);
  energy("liquid-tanks", -11.2, 12.5, 1);
  energy("liquid-tanks", -11.2, -12.5, 1);
  for (const x of [-3.8, 3.8]) for (const z of [-8, -12.5, -17]) energy("gen-diesel", x, z, 0);
  for (const z of [6.5, 10.5, 14.5]) energy("hvac-unit", 0, z, 0);
  for (let i = 0; i < 6; i++) energy("elec-cabinet", 12.1, 5 + i * 1.6, 3);
  energy("breaker-panel", 10.8, 15.4, 3);
  energy("breaker-panel", -11.8, 5.2, 1);
  for (let i = 0; i < 5; i++) energy("server-rack", 12, -5 - i * 0.7, 3);
  energy("ss-desk", 9.6, -6.4, 3);
  energy("ss-office-chair", 8.7, -6.4, 1);
  energy("workbench", 11.9, -14.5, 0);
  energy("workbench", -11.9, -4.8, 0);
  energy("elec-cabinet", 11.6, -20.8, 0);
  energy("elec-cabinet", 9.9, -20.8, 0);

  // The laundry (north half) and the kitchen (south half).
  const laundry = inside(HOSPITAL_RING.laundry);
  for (let i = 0; i < 11; i++) {
    laundry("laundry-machine", -11.8, 4.6 + i * 1.5, 1);
    laundry("laundry-machine", 11.8, 4.6 + i * 1.5, 3);
  }
  for (const z of [6.5, 10, 13.5, 17]) {
    laundry("steel-table", -0.5, z, 0);
    laundry("steel-table", 0.5, z, 0);
  }
  for (const [x, z] of [
    [-9.8, 5.5],
    [-9.6, 12],
    [-9.9, 18.4],
    [9.7, 8],
    [9.8, 15.6],
    [-2, 9],
    [2.1, 14.8],
    [1.6, 19.6],
  ] as const)
    laundry("laundry-basket", x, z, 0);
  for (const x of [-9, -7, -5, -3, 3, 5, 7, 9]) laundry("old-oven", x, -21.2, 0);
  for (let i = 0; i < 4; i++) laundry("dishwasher", -12, -6 - i * 1.1, 1);
  for (const z of [-9, -12.5, -16]) for (const x of [-0.5, 0.5]) laundry("steel-table", x, z, 0);
  for (const z of [-7, -11, -15]) laundry("steel-table", 11.9, z, 0);
  laundry("rusty-cart", 4, -6.5, 1);
  laundry("med-cart", -4.4, -14.5, 0);

  // The pharmacy store (warehouse: hall x ±7.3, z −22.4 … 22.1 on a 0.3 m slab; doors in both
  // ends at x 0, so the middle aisle stays clear).
  const pharmacy = inside(HOSPITAL_RING.pharmacy, 0.3);
  for (let z = -19.5; z <= 12; z += 2.3) {
    pharmacy("ss-wire-shelf", -6.6, z, 1);
    pharmacy("ss-wire-shelf", 6.6, z, 3);
    if (Math.abs(z - -3.4) > 1.5) {
      pharmacy("ss-wire-shelf", -3.3, z, 1);
      pharmacy("ss-wire-shelf", 3.3, z, 3);
    }
  }
  pharmacy("reception-desk", 5, 18.4, 0);
  for (const z of [15.2, 16.4, 17.6]) pharmacy("med-cupboard", -6.8, z, 1);
  for (const z of [19.2, 20.4]) pharmacy("med-cabinet", -6.8, z, 1);
  pharmacy("lab-cabinet", -6.8, 13.6, 1);
  for (const [x, z] of [
    [-5, -21],
    [-4.6, -20.4],
    [5, -21.2],
    [-1.9, 5],
    [1.9, -10],
    [-5, 14.5],
  ] as const)
    pharmacy("medicine-box", x, z, 0);
  pharmacy("med-cart", -1.9, 8, 0);
  pharmacy("first-aid-box", 4.2, 14.4, 0);

  // The fire station (hall x −13 … 14.5, z −11 … 9.5; its door at x −9.8 in the front).
  const station = inside(HOSPITAL_RING.fireStation, 0.06);
  station("fire-truck", 4, -0.5, 1);
  for (const x of [-4, -1.8, 9.8, 12]) station("hose-reel", x, -10.4, 0);
  station("workbench", 13.9, 2, 0);
  station("tires", 12.6, 6.4, 0);
  station("cone", 8.6, 7.6, 0);
  station("cone", 9.3, 7.9, 0);

  // The staff canteen (brick shop: its room x −11.5 … 8.5, z −3 … 1.8; the door at x 8.75).
  const canteen = inside(HOSPITAL_RING.canteen, 0.06);
  for (const x of [-9, -4.8, -0.6]) canteen("cafe-table", x, -1.6, 0);
  canteen("vending-machine", 3.4, 1.4, 2);
  canteen("vending-machine", 4.7, 1.4, 2);

  // The helidecks' decks (HELIDECK_TOP up, round about (1, −1) in the deck's frame).
  inside([110, 50, 0], HELIDECK_TOP)("heli-ambulance", 1, -1, 0);
  inside([160, 50, 0], HELIDECK_TOP)("uh1-medevac", 1, -1, 1);
}

/** Riverwood (H5–I6): the riverside lumber town: timber lodges, log houses and chalets in their
 * gardens on its grid, the mercantile and the boathouse along the main road
 * (TOWN_HOUSES.riverwood). */
function riverwood(poi: Poi, out: Placement[], ctx: Context) {
  const T = TOWN_HOUSES.riverwood;
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [...T.core],
      homes: [...T.homes],
      edge: [...T.edge],
      infill: {
        designs: [
          "rw-a-frame",
          "rw-black-barnhouse",
          "rw-river-inn",
          "rw-fisher-house",
          "rw-sawyer-flats",
          "rw-glass-cabin",
        ],
        count: 10,
      },
      more: {
        designs: [
          "rw-porch-farmhouse",
          "rw-ranger-station",
          "rw-sunroom-cottage",
          "rw-timber-rows",
          "rw-tannery-loft",
          "rw-boat-builders",
        ],
        count: 20,
        rows: 12,
      },
    },
    607,
    [],
    [
      { near: [-350, 150], build: trailerPark },
      { near: [100, -50], build: policeBlock },
      { near: [-100, 120], build: park },
      { near: [300, 200], build: gasStation },
    ],
  );
}

/**
 * Blackwater Prison (E6), the island's flagship (owner, 2026-11-14: "upgrade the entire black
 * water prison area … larger prison area … the prison should be enterable, different
 * floors/levels/rooms … this should be the flagship of the map … the place everyone wants to
 * go"; "a nice prison tower? enterable, high, great design"). A level yard in a ring of
 * mountains (build_world.py PRISON_RIM, PRISON_RIDGE), walled all round (walls.ts):
 *
 *  - the keep (bw-keep, build_blackwater.mjs) in its moat, two bridges to its gates, the quay;
 *    its rooms furnished from blackwater-plan.json (blackwaterKeep);
 *  - the watchtower (bw-tower), 46 m, east of the keep;
 *  - the three brick cell houses (prison.py) along the north wall, the exercise yard between
 *    them and the moat;
 *  - the sally port inside the south gate: intake (the police station), the transport (the
 *    armoured trucks, the prison bus), barriers; the gatehouse towers;
 *  - west: the guards' barracks, the motor pool, the water tower, the power yard, kennels;
 *  - east: the helipad and its helicopter, the commissary and laundry, the workshops;
 *  - south-west: the chapel and the prisoners' cemetery;
 *  - towers and searchlights at the wall's corners, razor wire along its top.
 */
const BW_KEEP: [number, number] = [-45, -5];
const BW_TOWER: [number, number] = [52, 34];
/** blackwater-plan.json's numbers the layout needs (build_blackwater.mjs). */
const BW = {
  HL: 27.5,
  RO: 27.5,
  RW: 26.1,
  RP: 19.1,
  RA: 16.3,
  RC: 15.5,
  moat: 16,
  roof: 18.4,
};

function blackwater(poi: Poi, out: Placement[], ctx: Context) {
  const { at, row } = builder(poi, out);
  const y0 = poi.padHeight ?? 0;
  const moat = (model: string, dx: number, dz: number, turn: Placement["turn"], up = 0) =>
    out.push({
      model,
      x: +(poi.x + dx).toFixed(2),
      y: +(y0 + up).toFixed(2),
      z: +(poi.z + dz).toFixed(2),
      turn,
      poi: "blackwater-moat",
    });
  const [kx, kz] = BW_KEEP;
  // The keep in its moat, the quay round it, a bridge to each gate.
  moat("bw-keep", kx, kz, 0);
  moat("bw-quay", kx, kz, 0);
  moat("bw-bridge", kx, kz + BW.RO + BW.moat / 2, 0);
  moat("bw-bridge", kx, kz - BW.RO - BW.moat / 2, 0);
  // The watchtower, its door to the south.
  at("bw-tower", BW_TOWER[0], BW_TOWER[1], 0);

  // The cell houses along the north wall, fronts to the yard.
  at("prison-block", -150, -112, 0);
  at("prison-block", -62, -120, 0);
  at("prison-block", 34, -120, 0);
  // The exercise yard between them and the moat: courts, bleachers, shelters, the gym, a
  // fence round it with gaps to the cell houses' doors and the keep's north bridge.
  for (const x of [-10, 30]) {
    at("basketball-hoop", x, -96, 0);
    at("basketball-hoop", x, -74, 2);
  }
  at("bleacher", 52, -86, 3);
  at("bleacher", -136, -98, 0);
  at("yard-shelter", -80, -64, 1);
  // A football pitch at the west end of the yard (goals, the line between them for kick-off).
  at("goal", -172, -84, 1);
  at("goal", -112, -84, 3);
  at("gym-rig", -128, -72, 0);
  at("weight-set", -122, -66, 1);
  at("weight-set", -116, -66, 1);
  for (const x of [-142, -134]) at("picnic-table", x, -66, 0);
  for (const x of [-30, 12, 60]) at("bw-bench", x, -64, 0);
  row("chainlink", -170, -102, -96, -102, 2.9, 1, [
    [-150, -102],
    [-62, -102],
  ]);
  row("chainlink", -28, -102, 76, -102, 2.9, 1, [
    [0, -102],
    [34, -102],
  ]);
  for (const [x, z] of [
    [-170, -62],
    [70, -62],
  ])
    at("floodlight", x!, z!, 0);

  // The sally port inside the south gate (the gate at (0, 162)): the intake block, the
  // transport, barriers, a checkpoint, and the gatehouse's two towers.
  at("police-station", 52, 118, 2);
  at("bw-armored", -26, 124, 0);
  at("bw-armored", -36, 124, 0);
  at("school-bus", -50, 118, 0);
  at("car-cruiser", 22, 104, 1);
  at("car-cruiser", 22, 96, 1);
  at("checkpoint", 28, 140, 2);
  at("jersey", -9, 132, 1);
  at("jersey", 9, 132, 1);
  at("sandbags", -26, 146, 0);
  for (const x of [-15, 15]) at("bw-post", x, 150, 2);
  at("street-lamp", -8, 110, 0);
  at("street-lamp", 8, 80, 0);

  // West: the guards' barracks, the motor pool, the water tower, the power yard, kennels.
  for (let i = 0; i < 3; i++) at("barracks", -226, -40 + i * 30, 1);
  at("ind-watertower", -196, 64, 0);
  at("gen-diesel", -170, 40, 0);
  at("gen-diesel", -170, 52, 0);
  at("transformer", -182, 46, 0);
  at("field-hangar", -186, 0, 1);
  at("bw-armored", -186, -6, 1);
  at("mil-jeep", -186, 6, 1);
  for (let i = 0; i < 4; i++) at("dog-house", -140 + i * 4, 70, 0);
  row("bw-fence", -142, 64, -126, 64, 3.9, 1);

  // East: the helipad and the prison's helicopter, the commissary and the laundry, workshops.
  at("helideck", 128, -36, 0);
  at("bw-police-heli", 128, -36, 0, 1.5);
  at("brick-shop", 118, 20, 3);
  at("ind-warehouse-1", 120, 76, 1);
  at("container-20", 96, 98, 0);
  at("container-20", 96, 104, 0);
  at("pallets", 130, 96, 0);

  // South-west: the chapel and the prisoners' cemetery behind it.
  at("chapel", -112, 100, 2);
  for (let i = 0; i < 4; i++) at("grave-row", -180 + i * 6, 44, 0);
  for (let i = 0; i < 3; i++) at("grave-row", -180 + i * 6, 52, 0);

  // Searchlights: on the keep's battlements at both rounded ends and over each gate, on the
  // watchtower's roof; old cannons on the ends' battlements, pointing out. Each cannon sits in
  // the middle crenel of the end wall's segment beside the tip (15° off the axis), its muzzle
  // short of the parapet (owner, 2026-11-16: "the cannon on the top of the prison stands in the
  // wall, move it abit"; at ±50° it pointed 45° into the wall and the barrel went through).
  const roofY = BW.roof;
  for (const e of [-1, 1]) {
    const tip = kx + e * (BW.HL + BW.RO - 3.2);
    moat("bw-searchlight", tip, kz, e > 0 ? 1 : 3, roofY);
    for (const a of [-15, 15]) {
      const r = BW.RO - 3.75;
      const ax = kx + e * (BW.HL + r * Math.cos((a * Math.PI) / 180)),
        az = kz + r * Math.sin((a * Math.PI) / 180);
      moat(
        "bw-cannon",
        +ax.toFixed(2),
        +az.toFixed(2),
        (e > 0 ? 1 : 3) as Placement["turn"],
        roofY,
      );
    }
  }
  for (const s of [-1, 1])
    moat("bw-searchlight", kx + 8, kz + s * (BW.RO - 2.2), s > 0 ? 0 : 2, roofY);
  for (const [x, z] of [
    [-4.6, -4.6],
    [4.6, 4.6],
  ])
    at("bw-searchlight", BW_TOWER[0] + x!, BW_TOWER[1] + z!, x! > 0 ? 1 : 3, 33.25);

  // The wall: a guard tower at every corner (searchlight on top), razor wire along its top.
  const walls = islandWalls(ctx.meta);
  const corners = PRISON_WALL.ring.map(([b, r]) => {
    const a = (b * Math.PI) / 180;
    return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
  });
  corners.forEach(([x, z], i) => {
    // (Not in the gates: their own towers stand beside them.)
    if (PRISON_WALL.gates[i]) return;
    // A step in from the corner, so the tower stands inside the wall.
    const len = Math.hypot(x, z);
    // Facing in (the door towards the yard), a searchlight on the roof.
    const tx = +(x * (1 - 6 / len)).toFixed(2),
      tz = +(z * (1 - 6 / len)).toFixed(2);
    const turn = (Math.abs(x) > Math.abs(z) ? (x > 0 ? 3 : 1) : z > 0 ? 2 : 0) as Placement["turn"];
    at("bw-post", tx, tz, turn);
    at("bw-searchlight", tx, tz, turn, 9.2);
  });
  for (const w of walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const n = Math.floor(len / 2.7);
    const along = Math.abs(w.b[0] - w.a[0]) > Math.abs(w.b[1] - w.a[1]);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push({
        model: "bw-razor",
        x: +(w.a[0] + (w.b[0] - w.a[0]) * t).toFixed(2),
        y: +w.top.toFixed(2),
        z: +(w.a[1] + (w.b[1] - w.a[1]) * t).toFixed(2),
        turn: along ? 1 : 0,
        poi: "blackwater-wall",
      });
    }
  }
  // Cover across the open yard (a fight between the keep and the wall is never in the open):
  // the transport pen's containers (stacked), the riot's wreckage east of the keep, the
  // prison farm's machinery and hay north-west.
  at("container-40", -96, 76, 1);
  at("container-40", -88, 76, 1);
  at("container-20", -78, 92, 0);
  at("military-crate", -84, 98, 0);
  at("military-crate", -100, 98, 1);
  at("burned-police-b", 84, -20, 1);
  at("burned-car-b", 96, -46, 0);
  at("wood-barricade", 70, -8, 1);
  at("sandbags", 78, -60, 1);
  at("sandbags", 102, -2, 0);
  at("tires", 90, 10, 0);
  at("traffic-drum", 74, -34, 0);
  at("jersey", 60, 60, 0);
  at("jersey", 66, 66, 1);
  at("field-tractor", -190, -112, 1);
  at("hay-bales", -182, -100, 0);
  at("hay-bales", -168, -96, 1);
  at("wheat-patch", -210, -96, 0);
  // The rest of the yard (owner, 2026-11-14: "alot of dead space in the prison area"): every
  // part of it is somewhere, with cover to move between.
  // South-east: the staff and visitors' car park, the fuel point, the motor pool's shed.
  at("lot-lines", 92, 130, 0);
  for (let k = 0; k < 6; k++)
    if (hash(9_300 + k, 1) < 0.7)
      at(
        hash(9_300 + k, 2) < 0.5 ? "car-sedan" : "car-pickup",
        78 + k * 5.6,
        130 + (k % 2 ? 2.6 : -2.6),
        1,
      );
  at("fuel-tank", 62, 140, 1);
  at("gas-pump", 70, 140, 0);
  at("field-hangar", 92, 46, 0);
  at("mil-truck", 86, 46, 1);
  at("bw-armored", 98, 46, 1);
  // North-east: the container yard (the transport's stores), stacked two high, a maze of cover
  // round the wreck of a prison bus.
  for (const [x, z, turn, up] of [
    [86, -96, 0, 0],
    [86, -96, 0, 4.2],
    [100, -84, 1, 0],
    [74, -78, 1, 0],
    [112, -104, 0, 0],
    [112, -104, 0, 4.2],
    [96, -116, 0, 0],
  ] as const)
    at("container-40", x, z, turn, up);
  at("rust-container", 128, -84, 1);
  at("wreck-bus", 100, -68, 0);
  at("crashed-truck", 66, -100, 2);
  at("junk-pile", 120, -64, 0);
  at("scrap-pile", 84, -64, 1);
  at("oil-drums", 92, -78, 0);
  // West: the guards' post by the barracks: tents, a ring of barriers, trucks; workshops and
  // offices (portacabins), the motor pool's forklift and stores.
  at("army-tent", -200, -64, 0);
  at("army-tent", -200, -78, 0);
  at("medical-tent", -186, -70, 1);
  for (let k = 0; k < 8; k++) at("hesco", -210 + k * 1.4, -88, 0);
  at("humvee", -170, -4, 1);
  at("mil-truck", -170, 10, 1);
  at("ind-office-trailer", -150, -20, 1);
  at("ind-office-trailer", -150, 6, 1);
  for (let k = 0; k < 3; k++) at("porta-potty", -138, -30 + k * 1.3, 3);
  at("dumpsters", -138, 20, 1);
  at("forklift", -160, 28, 0);
  at("pallets", -154, 34, 0);
  at("pipe-stack", -146, 36, 0);
  at("cable-reel", -140, 30, 0);
  // Round the keep's quay: lamps and benches along the walk, sandbagged posts at the bridges.
  for (const [x, z] of [
    [-117, -50],
    [27, -50],
    [-117, 40],
    [27, 40],
    [-130, -5],
    [40, -5],
  ] as const)
    at("city-lamp", kx + x + 45, kz + z + 5, 0);
  for (const s of [-1, 1]) {
    at("sandbags", kx - 8, kz + s * 58, s > 0 ? 0 : 2);
    at("sandbags", kx + 8, kz + s * 58, s > 0 ? 0 : 2);
  }
  // The watchtower's foot: a sandbag ring and barriers.
  at("sandbags", BW_TOWER[0] - 16, BW_TOWER[1], 1);
  at("jersey", BW_TOWER[0], BW_TOWER[1] + 14, 0);
  at("jersey", BW_TOWER[0] + 12, BW_TOWER[1] + 6, 1);
  // The inner checkpoint on the way from the gate to the keep.
  at("checkpoint", 14, 62, 3);
  at("jersey", -10, 70, 0);
  at("jersey", 8, 50, 0);
  at("sandbags", -16, 52, 1);
  // The owner's yard downloads (2026-11-14): pillboxes inside the north and south gates, a
  // firing tower at the guards' post, the prisoners' garden (a polytunnel in a fenced plot
  // behind the chapel), a fenced dog run, scaffold towers along the wall and the cell houses.
  at("bw-bunker", -32, 136, 0);
  at("bw-bunker", -24, -138, 2);
  at("bw-firing-tower", -196, -46, 0);
  at("bw-greenhouse", -100, 112, 0);
  row("bw-fence", -110, 106, -110, 118, 3.9, 0);
  row("bw-fence", -110, 106, -90, 106, 3.9, 1, [[-100, 106]]);
  for (const [x, z, turn] of [
    [56, -108, 1],
    [-30, -110, 1],
    [150, 4, 0],
    [-252, -20, 0],
    [70, 108, 1],
  ] as const)
    at("bw-scaffold", x, z, turn);
  // Gravel heaps (the yard's works): low cover on the open ground.
  at("gravel-mound", -20, 80, 1);
  at("gravel-mound", -150, -40, 0);
  at("gravel-mound", 140, -10, 0);
  // Floodlight masts across the yard.
  for (const [x, z] of [
    [-110, 40],
    [20, 50],
    [90, -80],
    [-200, -80],
    [140, 56],
    [-60, 118],
  ])
    at("floodlight", x!, z!, 0);
}

/**
 * The keep's rooms (blackwater-plan.json): cells with a bunk, a toilet and a sink (their doors
 * swung open: the riot), the ground floor's intake, guard rooms, visits, kitchen, stores and
 * workshop, the third floor's offices, control room and solitary; the rounded ends' halls (the
 * mess, the laundry and showers, the infirmary, the chapel, the gym, the library, the armoury,
 * the warden's office). Lamps along the galleries, the courtyard's riot aftermath. And the
 * watchtower's rooms.
 */
/**
 * The keep's rounded ends (build_blackwater.mjs): half circles of six straight walls each, so
 * a wall's face is nearest the centre at the middle of its segment (where the window is).
 * OUT: the outer wall's room face; GAL: the gallery wall's room face, both as distances from
 * the end's centre along a segment's normal. Hall-local (u outward, v across).
 */
const SEG_HALF = (15 * Math.PI) / 180;
const COS_HALF = Math.cos(SEG_HALF),
  SIN_HALF = Math.sin(SEG_HALF);
const OUT = ((27.5 + BW.RW) / 2) * COS_HALF - (27.5 - BW.RW) / 2;
const GAL = ((BW.RP + 18.7) / 2) * COS_HALF + (BW.RP - 18.7) / 2;
const SEG_NORMALS = [-75, -45, -15, 15, 45, 75].map((d) => (d * Math.PI) / 180);
/** How far past the outer wall's room face (u, v) is (negative: inside the hall). */
const endOut = (u: number, v: number) =>
  Math.max(...SEG_NORMALS.map((a) => u * Math.cos(a) + v * Math.sin(a))) - OUT;
/** How far clear of the gallery wall (u, v) is, on its segment (positive: in the hall). */
const endIn = (u: number, v: number) => {
  const a = Math.atan2(v, u);
  const n = SEG_NORMALS.reduce((b, x) => (Math.abs(x - a) < Math.abs(b - a) ? x : b));
  return u * Math.cos(n) + v * Math.sin(n) - GAL;
};
/** The end halls' furniture footprints (models.json sizes: x, z at turn 0). */
const END_FOOT: Record<string, [number, number]> = {
  bookcase: [2.3, 1.12],
  "laundry-machine": [1.04, 1.09],
  "laundry-basket": [0.53, 0.56],
  "bw-wash-sink": [0.29, 0.56],
  "bw-mirror": [0.29, 0.36],
  "hosp-bed": [2.15, 1.41],
  "iv-drip": [0.52, 0.54],
  "med-cabinet": [0.93, 1.07],
  "bw-pew": [0.65, 3],
  "weight-set": [2, 1.37],
  "gym-rig": [1.5, 1.88],
  treadmill: [2, 1.09],
  "cafe-table": [3.82, 1.35],
  "bw-vault": [3.99, 0.92],
  "bw-gun-wall": [3, 0.09],
  "bw-riot-shield": [0.25, 0.55],
  "military-crate": [0.87, 1.6],
  "desk-set": [2, 1.69],
  "sofa-luxury": [2.6, 0.8],
  rug: [2.6, 2.26],
};
/** Half extents [u, v] of a model at a quarter turn (end-hall furniture). */
const endHalf = (model: string, turn: number): [number, number] => {
  const [w, d] = END_FOOT[model] ?? [1, 1];
  return ((turn % 4) + 4) % 2 ? [d / 2, w / 2] : [w / 2, d / 2];
};

function blackwaterKeep(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "blackwater-prison");
  if (!poi || poi.padHeight === undefined) return;
  const y0 = poi.padHeight;
  const KX = poi.x + BW_KEEP[0],
    KZ = poi.z + BW_KEEP[1];
  const put = (model: string, x: number, y: number, z: number, turn: number) =>
    out.push({
      model,
      x: +(KX + x).toFixed(2),
      y: +(y0 + y).toFixed(2),
      z: +(KZ + z).toFixed(2),
      turn: (((turn % 4) + 4) % 4) as Placement["turn"],
      poi: "blackwater-moat",
    });
  const plan = blackwaterPlan.keep;
  const floors = plan.floors;
  const ceil = (f: number) => floors[f + 1]! - 0.35;
  let salt = 0;
  for (const r of plan.rooms) {
    salt++;
    const y = r.y;
    if (r.rect) {
      const [x0, z0, x1, z1] = r.rect as [number, number, number, number];
      const s = r.side as number;
      // Room-local: `a` along the room (x), `d` in from the outer wall (towards the gallery).
      const zo = s > 0 ? z1 : z0; // the outer wall's face
      const zAt = (d: number) => zo - s * d;
      const back = s > 0 ? 2 : 0; // a model's front towards the gallery
      const cx = (x0 + x1) / 2;
      const w = x1 - x0;
      switch (r.kind) {
        case "cell": {
          put("bw-bunk", cx, y, zAt(0.65), 0);
          put("bw-toilet", x1 - 0.32, y, zAt(2.0), 3);
          put("bw-sink", x1 - 0.22, y + 0.75, zAt(2.8), 3);
          if (hash(salt, 1) < 0.4) put("bw-mattress", x0 + 0.7, y + 0.02, zAt(3.4), 1);
          // The door, swung open into the cell along its side wall.
          put("bw-cell-door", cx - 0.6 - 0.14, y, zAt(6.2), 1);
          put("bw-tube-light", cx, ceil(r.floor) - 0.1, zAt(3), 0);
          break;
        }
        case "solitary": {
          put("bw-mattress", cx, y + 0.02, zAt(1.2), 0);
          put("bw-toilet", x1 - 0.32, y, zAt(3.0), 3);
          put("bw-solitary-door", cx - 0.6 - 0.14, y, zAt(6.2), 1);
          break;
        }
        case "office": {
          put("desk-set", cx, y, zAt(1.6), back);
          put("bw-int-chair", cx + 0.6, y, zAt(3.0), back + 2);
          put("ss-filing", x0 + 0.5, y, zAt(0.5), back);
          put("bw-hall-door", cx - 0.6 - 0.1, y, zAt(6.2), 1);
          put("bw-tube-light", cx, ceil(r.floor) - 0.1, zAt(3), 0);
          break;
        }
        case "control": {
          put("computer-desk", cx - 0.8, y, zAt(0.9), back);
          put("computer-desk", cx + 0.8, y, zAt(0.9), back);
          put("office-chair", cx, y, zAt(2.2), back + 2);
          put("bw-cam-b", x0 + 0.3, y + 2.6, zAt(5.5), back);
          if (w > 5) put("server-rack", x1 - 0.6, y, zAt(4.5), 3);
          break;
        }
        case "intake":
          put("reception-desk", cx, y, zAt(3.2), back + 2);
          put("metal-detector", cx, y, zAt(5.6), 0);
          put("waiting-chairs", x0 + 0.8, y, zAt(1.0), back);
          break;
        case "guards":
          put("desk-set", cx - 1, y, zAt(1.5), back);
          put("office-chair", cx - 1, y, zAt(2.6), back + 2);
          put("locker-bank", x1 - 0.45, y, zAt(1.8), 3);
          put("bw-cam-a", x0 + 0.3, y + 2.8, zAt(5.6), 1);
          break;
        case "visits":
          put("bw-table-round", cx, y, zAt(2.5), 0);
          put("bw-bench", x0 + 0.6, y, zAt(4.6), 1);
          put("payphone", x1 - 0.3, y, zAt(0.8), 3);
          break;
        case "kitchen":
          put("kitchen-run", cx, y, zAt(0.45), back);
          put("steel-table", cx, y, zAt(3.2), 0);
          put("fridge-steel", x1 - 0.5, y, zAt(1.2), 3);
          break;
        case "stores":
          put("warehouse-rack", cx, y, zAt(1.0), back);
          put("boxes", x0 + 1.2, y, zAt(3.5), 0);
          put("ss-roll-cage", x1 - 0.8, y, zAt(4.2), 0);
          break;
        case "workshop":
          put("workbench", cx, y, zAt(0.7), back);
          put("oil-drums", x1 - 0.8, y, zAt(3.0), 0);
          put("bw-bucket", x0 + 0.5, y, zAt(4.0), 0);
          break;
      }
      continue;
    }
    // The rounded ends' halls: a quarter ring each, from r0 to r1 round (e·HL, 0).
    const end = r.end as {
      e: number;
      half: number;
      r0: number;
      r1: number;
      a0: number;
      a1: number;
    };
    const polar = (rad: number, deg: number) =>
      [
        end.e * (BW.HL + rad * Math.cos((deg * Math.PI) / 180)),
        rad * Math.sin((deg * Math.PI) / 180),
      ] as const;
    /** The quarter turn whose front faces the end's centre from (deg). */
    const inward = (deg: number) => {
      const fx = -end.e * Math.cos((deg * Math.PI) / 180),
        fz = -Math.sin((deg * Math.PI) / 180);
      return Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : fz > 0 ? 0 : 2;
    };
    const span = (n: number, from = 12, to = 78) =>
      Array.from(
        { length: n },
        (_, i) => end.half * (from + ((to - from) * i) / Math.max(1, n - 1)),
      );
    /** Hall-local corners (u outward from the end's centre, v across) of a model at u, v. */
    const corners = (model: string, turn: number, u: number, v: number) => {
      const [hx, hz] = endHalf(model, turn);
      return [
        [u - hx, v - hz],
        [u + hx, v - hz],
        [u - hx, v + hz],
        [u + hx, v + hz],
      ] as Array<[number, number]>;
    };
    /**
     * Free-standing furniture, its footprint kept inside the hall (owner, 2026-11-25: a
     * bookcase stood in the library's window). The ends are polygons of straight walls
     * (build_blackwater.mjs SEG), so a model at a fixed radius ran through the outer wall at
     * every window, the middle of a segment, and a quarter turn left it skewed to the wall.
     * The radius is pulled in (or out) until every corner clears the walls.
     */
    const along = (model: string, rad: number, n: number, up = 0, turnFix = 0) => {
      for (const deg of span(n)) {
        const turn = inward(deg) + turnFix;
        let r = rad;
        for (let i = 0; i < 80; i++) {
          const a = (deg * Math.PI) / 180;
          const cs = corners(model, turn, r * Math.cos(a), r * Math.sin(a));
          if (cs.some(([u, v]) => endOut(u, v) > -0.06)) r -= 0.05;
          else if (cs.some(([u, v]) => endIn(u, v) < 0.1)) r += 0.05;
          else break;
        }
        const [x, z] = polar(r, deg);
        put(model, x, y + up, z, turn);
      }
    };
    /**
     * Furniture backed onto the straight wall across the end (θ = 0), in a row from the
     * gallery wall outwards: the hall's only wall square to the quarter turns, and with no
     * window. `turnFix` as above for models whose front is not +z.
     */
    const wallRun = (items: Array<[model: string, up?: number, turnFix?: number]>) => {
      const turnOf = (fix = 0) => (end.half > 0 ? 0 : 2) + fix;
      const width = items.map(([m, , f]) => 2 * endHalf(m, turnOf(f))[0]);
      const depth = (m: string, f = 0) => endHalf(m, turnOf(f))[1];
      const maxD = Math.max(...items.map(([m, , f]) => depth(m, f)));
      // The row's span at the deepest item's front: inside the gallery and outer walls.
      const vMax = 0.15 + 2 * maxD + 0.03;
      const u0 = (GAL + 0.15 + vMax * SIN_HALF) / COS_HALF,
        u1 = (OUT - 0.08 - vMax * SIN_HALF) / COS_HALF;
      const total = width.reduce((a, b) => a + b, 0);
      const gap = Math.max(0.02, (u1 - u0 - total) / (items.length + 1));
      let u = u0 + gap;
      items.forEach(([m, up = 0, fix = 0], i) => {
        const v = end.half * (0.15 + depth(m, fix) + 0.03);
        const cu = u + width[i]! / 2;
        if (u + width[i]! <= u1 + 1e-6) put(m, end.e * (BW.HL + cu), y + up, v, turnOf(fix));
        u += width[i]! + gap;
      });
    };
    switch (r.kind) {
      case "mess":
        for (const [rad, n] of [
          [21.2, 5],
          [24.0, 6],
        ] as const)
          for (const deg of span(n)) {
            const [x, z] = polar(rad, deg);
            const tipped = hash(salt + Math.round(deg), 3) < 0.18;
            put(tipped ? "bw-table-tipped" : "bw-table-round", x, y, z, 0);
            if (!tipped) put("bw-tray", x + 0.2, y + 0.98, z - 0.1, 0);
          }
        break;
      case "laundry":
        wallRun(Array.from({ length: 6 }, () => ["laundry-machine"] as [string]));
        along("laundry-basket", 21.0, 3);
        break;
      case "showers":
        wallRun(Array.from({ length: 6 }, () => ["bw-wash-sink"] as [string]));
        wallRun(Array.from({ length: 6 }, () => ["bw-mirror", 1.35] as [string, number]));
        along("bw-bucket", 20.5, 2);
        break;
      case "infirmary":
        wallRun([["med-cabinet", 0, 2], ["med-cabinet", 0, 2], ["hosp-bed"]]);
        along("hosp-bed", 23.2, 4);
        along("iv-drip", 21.2, 3);
        break;
      case "chapel":
        along("bw-pew", 22.5, 4, 0, 1);
        break;
      case "gym":
        along("weight-set", 23.6, 3);
        along("gym-rig", 21.0, 2);
        wallRun([["treadmill"], ["treadmill"], ["treadmill"]]);
        break;
      case "library":
        wallRun([["bookcase"], ["bookcase"]]);
        // Free-standing cases between the windows (the segments' joints, 30° and 60°).
        for (const [deg, n] of [
          [30, 1],
          [60, 1],
        ] as const)
          for (let i = 0; i < n; i++) {
            const turn = inward(end.half * deg);
            let r = 23.3;
            const a = (end.half * deg * Math.PI) / 180;
            while (
              corners("bookcase", turn, r * Math.cos(a), r * Math.sin(a)).some(
                ([u, v]) => endOut(u, v) > -0.25,
              )
            )
              r -= 0.05;
            const [x, z] = polar(r, end.half * deg);
            put("bookcase", x, y, z, turn);
          }
        along("cafe-table", 20.9, 3);
        break;
      case "armoury":
        wallRun([
          ["bw-gun-wall", 0.3],
          ["bw-gun-wall", 0.3],
        ]);
        along("bw-vault", 23.4, 1);
        along("bw-riot-shield", 21.0, 5, 0, 2);
        along("military-crate", 22.4, 3);
        break;
      case "warden":
        wallRun([["bookcase"], ["bookcase"]]);
        along("desk-set", 22.8, 1);
        along("sofa-luxury", 21.0, 1, 0, 2);
        along("rug", 23.0, 1);
        break;
    }
  }
  // The galleries: a hanging lamp in every bay, cameras at the stair towers.
  for (const f of floors.slice(0, 4).map((_, i) => i)) {
    const top = ceil(f);
    for (const s of [-1, 1])
      for (let i = 0; i < 9; i++) {
        const x = -BW.HL + (i + 0.5) * ((2 * BW.HL) / 9);
        put("bw-ceiling-lamp", x, top - 0.5, s * ((BW.RP - 0.4 + BW.RA) / 2), 0);
      }
  }
  // The courtyard: a guard post, benches, a burned-out police car and the riot's barricades.
  put("security-booth", 0, 0, 0, 0);
  put("burned-police-a", -14, 0, 5, 1);
  put("wood-barricade", 12, 0, -8, 0);
  // (Off the line between the gate halls: the way through the courtyard stays open.)
  put("sandbags", 9, 0, 10, 0);
  put("sandbags", -9, 0, -11, 2);
  for (const x of [-30, 30]) put("bw-bench", x, 0, -10, 0);
  for (const x of [-22, 22]) put("picnic-table", x, 0, 8, 0);
  put("bw-mattress", 18, 0.05, -10, 1);
  put("bw-riot-shield", 9, 0, 9, 1);

  // The watchtower's rooms (the stair's floors), the cab.
  const TX = poi.x + BW_TOWER[0],
    TZ = poi.z + BW_TOWER[1];
  const tput = (model: string, x: number, y: number, z: number, turn: number) =>
    out.push({
      model,
      x: +(TX + x).toFixed(2),
      y: +(y0 + y).toFixed(2),
      z: +(TZ + z).toFixed(2),
      turn: (((turn % 4) + 4) % 4) as Placement["turn"],
      poi: poi.id,
    });
  for (const r of blackwaterPlan.tower.rooms) {
    const y = r.y;
    switch (r.kind) {
      // (Along the east wall: the way from the door to the stair's doorway stays clear.)
      case "guard":
        tput("desk-set", 3.45, y, 0.5, 1);
        tput("locker-bank", 3.95, y, -2.2, 3);
        break;
      case "armoury":
        tput("bw-gun-wall", 4.25, y + 0.3, 1.2, 3);
        tput("military-crate", 3.8, y, -2.5, 0);
        tput("bw-riot-shield", 4.0, y, -0.6, 3);
        break;
      case "radio":
        tput("server-rack", 3.85, y, 1.5, 3);
        tput("computer-desk", 3.45, y, -1.0, 1);
        break;
      case "bunks":
        tput("bw-bunk", 3.65, y, 1.0, 1);
        tput("bw-bunk", 3.65, y, -1.6, 1);
        break;
    }
  }
  const cab = blackwaterPlan.tower.cab;
  tput("computer-desk", 2.5, cab.y, 4.6, 2);
  tput("computer-desk", -2.5, cab.y, 4.6, 2);
  tput("office-chair", 2.5, cab.y, 3.4, 0);
}

/**
 * The mountains round the yard: cliff rocks set into the inner faces (the rock the ring is
 * made of, up close), rock faces along the yard's apron; on bearings every 3°, not across the
 * gates' road or the goat paths.
 */
function blackwaterRocks(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "blackwater-prison");
  if (!poi || poi.padHeight === undefined) return;
  const top = poi.padHeight;
  const cliffs = ["bw-cliff-18", "bw-cliff-7", "bw-cliff-23", "rock-big-2"];
  // (Never two rocks in each other: their footprints are kept, a rock that would touch one
  // already placed is left out.)
  const taken: Array<[number, number, number, number]> = [];
  for (let k = 0; k < 120; k++) {
    const deg = -180 + k * 3;
    // The south gate's gorge and the goat paths stay open.
    if ([90, -140, -72, 128].some((b) => Math.abs(((deg - b + 540) % 360) - 180) < 6)) continue;
    const a = (deg * Math.PI) / 180;
    const ux = Math.cos(a),
      uz = Math.sin(a);
    // Walk out to the yard's edge (the first ground 1 m over the pad).
    let r = 150;
    while (r < 330 && ctx.heightAt(poi.x + ux * r, poi.z + uz * r) < top + 1) r += 2;
    if (r >= 330) continue;
    const salt = 9_100 + k;
    // An apron rock face at the edge on every other bearing, a cliff rock up the face.
    for (const [dr, list] of [
      [4 + hash(salt, 1) * 4, ["bw-rockface-a", "bw-rockface-b"]],
      [18 + hash(salt, 2) * 22, cliffs],
    ] as const) {
      if (list.length === 2 && k % 2) continue;
      const d = r + dr;
      const x = poi.x + ux * d,
        z = poi.z + uz * d;
      const model = list[Math.floor(hash(salt, 3 + dr) * list.length)]!;
      // Turned to lie along the face (its long side across the bearing; owner, 2026-11-15:
      // "fix the mountains design around the black water prison, looks sloopy built at some
      // parts": turned at random, a slab of rock stood out of the face edge-on, like a flake).
      const [w0, d0] = footAt(model, 0);
      const alongZ = Math.abs(uz) >= Math.abs(ux); // the bearing runs mostly along z
      const flip = hash(salt, 9) < 0.5 ? 0 : 2;
      const turn = ((w0 >= d0 === alongZ ? 0 : 1) + flip) as Placement["turn"];
      const ground = ctx.heightAt(x, z);
      // Sunk into the face (its lowest corner's ground), never floating over the yard.
      const [w, dd] = footAt(model, turn);
      const hs = [-w / 2, w / 2].flatMap((ox) =>
        [-dd / 2, dd / 2].map((oz) => ctx.heightAt(x + ox, z + oz)),
      );
      const low = Math.min(...hs, ground);
      // (A face sunk more than 16 m on its low side would stand off the slope: left out.)
      if (Math.max(...hs) - low > 16) continue;
      const box: [number, number, number, number] = [x - w / 2, z - dd / 2, x + w / 2, z + dd / 2];
      if (taken.some(([a, b, c, e]) => box[0] < c && box[2] > a && box[1] < e && box[3] > b))
        continue;
      taken.push(box);
      out.push({
        model,
        x: +x.toFixed(2),
        y: +(low - 0.4).toFixed(2),
        z: +z.toFixed(2),
        turn,
        poi: "relief",
      });
    }
  }
}

/**
 * East Works (J7), rebuilt as the location's card draws it (owner, 2026-11-17: "poolish east
 * works. build new enterble buildings with levels, new colors and floor … there are some tower
 * buildings, should look like the attached image", "skorstenar should be enterble maybe with
 * stairs"): a power station. Across the middle three red-brick boiler towers (7 storeys, a
 * chimney stack on each roof) with an enterable chimney either side (a stair to a lookout 36 m
 * up) and three round smoke stacks behind; a pipe rack before them; the turbine hall, the
 * control house and the cooling cells to the south; the domed tanks, the tank farm and the
 * workshop to the north (build_works.mjs, and the owner's downloads). The yards between are
 * floored: concrete in bays, painted lanes, an asphalt avenue. The outer ring (sheds, lots,
 * the loading yard) is eastWorksUpgrade's.
 */
function eastWorks(poi: Poi, out: Placement[], ctx: Context) {
  const kit = siteKit(ctx, out);
  const y = poi.padHeight!;
  /** On the pad at (dx, dz) (exactly: the pad is level here), clear of what stands and of roads. */
  const at = (model: string, dx: number, dz: number, turn: Placement["turn"] = 0, gap = 2) => {
    if (!kit.put(model, poi.x + dx, poi.z + dz, turn, { poi: poi.id, y, gap, rough: 0.6 }))
      return null;
    const p = out[out.length - 1]!;
    reserveDoors(kit, p);
    return p;
  };
  /** Inside (or on) a building: model-local (lx, ly, lz), turned with it. */
  const inPlace = (
    model: string,
    base: Placement | null,
    lx: number,
    ly: number,
    lz: number,
    turn = 0,
  ) => {
    if (!base) return;
    const [dx, dz] = turnXZ(lx, lz, base.turn);
    out.push({
      model,
      x: +(base.x + dx).toFixed(2),
      y: +(base.y + ly).toFixed(2),
      z: +(base.z + dz).toFixed(2),
      turn: ((base.turn + turn) & 3) as Placement["turn"],
      poi: poi.id,
    });
  };
  // ---- The power station's spine: the boiler towers, the chimneys, the smoke stacks.
  const towers = [-40, 0, 40].map((dx) => at("ew-boiler-tower", dx, -40, 0, 1));
  for (const t of towers) {
    // Boilers on the ground floor, control cabinets on the floors up the stair.
    inPlace("ew-boiler", t, 3.3, 0.2, -4.3);
    inPlace("ew-boiler", t, -0.8, 0.2, -4.3);
    inPlace("ew-control-cabinet", t, -6.25, 0.2, 3.6, 1);
    inPlace("ew-control-cabinet", t, -6.25, 8.2, -3.6, 1);
    inPlace("ew-control-cabinet", t, -6.25, 16.2, 3.6, 1);
    inPlace("ew-warning-light", t, -3, 3.1, 6.06);
  }
  const chimneys = [-68, 66].map((dx) => at("ew-chimney", dx, -42, 0, 1));
  for (const c of chimneys) inPlace("ew-warning-light", c, -1.6, 2.9, 4.06);
  at("ew-smoke-stacks", 0, -72, 1, 1);
  for (const dx of [-20, 20]) at("ew-pipe-rack", dx, -24, 0, 0.5);
  // ---- South: the turbine hall, the control house, the cooling cells.
  const hall = at("ew-turbine-hall", 0, 24, 0, 2);
  inPlace("ew-machine", hall, -19, 0.15, 8);
  inPlace("ew-machine", hall, 19, 0.15, 8);
  inPlace("ew-control-cabinet", hall, -2, 5.0, -9.6);
  inPlace("ew-control-cabinet", hall, 2, 5.0, -9.6);
  for (const lx of [-16, 0, 16]) inPlace("ew-warning-light", hall, lx, 6.2, 11.06);
  const control = at("ew-control-house", -56, 26, 1, 2);
  for (const [lx, ly, lz] of [
    [10.5, 0.15, -4.5],
    [3, 3.55, -5.2],
    [-9, 3.55, -5.2],
    [3, 6.95, -5.2],
  ] as const)
    inPlace("ew-control-cabinet", control, lx, ly, lz);
  for (const dx of [36, 51]) at("ew-cooling-tower", dx, 50, 0, 1);
  // ---- North: the domed tanks, the tank farm, the workshop.
  const tanks = [
    at("ew-tank-white", 22, -102, 0),
    at("ew-tank-white", 50, -102, 0),
    at("ew-tank-grey", 36, -128, 2),
  ];
  for (const t of tanks) inPlace("ew-valve", t, -3, 0, -9.2, 2);
  at("ew-tank-farm", -40, -118, 0, 3);
  for (const dz of [-92, -84]) at("ew-horizontal-tank", -78, dz, 0, 1);
  const shop = at("ew-workshop", -72, -66, 1, 2);
  inPlace("ew-machine", shop, -6, 0.15, -1.5, 1);
  inPlace("ew-roller", shop, -6, 0.15, 2.8);
  // Pipes coming up out of the ground by the tanks, valves on them.
  at("ew-pipe-bend", 4, -118, 1, 1);
  at("ew-pipe-run", 66, -122, 0, 1);
  at("ew-pipe-run", -8, -96, 1, 1);
  // Yard kit: rollers and conveyors, electrical boxes, boilers by the walls.
  for (const [m, dx, dz, t] of [
    ["ew-conveyor", -26, 54, 0],
    ["ew-roller", -14, 54, 0],
    ["ew-roller", -10, 54, 0],
    ["ew-electrical-box", -26, -30, 0],
    ["ew-electrical-box", 14, -30, 0],
    ["ew-electrical-box", -60, 8, 1],
    ["ew-boiler", 62, -76, 0],
    ["ew-boiler", 66, -76, 0],
    ["ew-horizontal-tank", 70, 20, 1],
  ] as const)
    at(m, dx, dz, t as Placement["turn"], 1);
  // (The yards' floor is laid last, over the whole works: eastWorksFloor.)
}

/**
 * East Works' floor (owner, 2026-11-17: "new colors and floor"): 20 m squares of yard concrete
 * over the pad (drawn only, 5 cm proud: the pad under them is the walk), wherever no road runs
 * and nothing big stands on the square's middle; an asphalt avenue across the works between the
 * boiler towers and the turbine hall, painted lanes and bays before the hall and the tanks and
 * here and there in the outer yards. Laid after everything else on the pad (the siteKit would
 * take every square for an obstacle).
 */
function eastWorksFloor(out: Placement[], ctx: Context, poi: Poi) {
  const y = poi.padHeight!;
  const grid = placementGrid(out, 60);
  for (let gx = -240; gx <= 240; gx += 20)
    for (let gz = -240; gz <= 240; gz += 20) {
      if (Math.hypot(gx, gz) > 250) continue;
      const x = poi.x + gx,
        z = poi.z + gz;
      // Off the roads (and their verges), on the level pad.
      if (roadDistance(ctx.meta, x, z, 30) < 15) continue;
      if (Math.abs(ctx.heightAt(x, z) - y) > 0.25) continue;
      if (
        grid.some(x, z, x, z, (p) => {
          const [w, d] = footAt(p.model, p.turn);
          return Math.max(w, d) > 6 && Math.abs(p.x - x) < w / 2 && Math.abs(p.z - z) < d / 2;
        })
      )
        continue;
      const model =
        gz === 0 && gx >= -100 && gx <= 90
          ? "ew-road"
          : ((gz === 60 || gz === -80) && Math.abs(gx) <= 100) || hash(gx * 31 + gz, 12_900) < 0.15
            ? "ew-yard-lines"
            : "ew-yard";
      out.push({ model, x: +x.toFixed(2), y, z: +z.toFixed(2), turn: 0, poi: poi.id });
    }
}

/** Put one model on the terrain where it is buildable (the low point of its footprint). */
function onGround(
  out: Placement[],
  ctx: Context,
  poi: string,
  model: string,
  x: number,
  z: number,
  turn: Placement["turn"],
  flat = 1.4,
) {
  const [w, d] = footAt(model, turn);
  if (out.some((p) => Math.abs(p.x - x) < w / 2 + 6 && Math.abs(p.z - z) < d / 2 + 6)) return false;
  const low = buildable(ctx, x, z, Math.max(w, d) / 2, flat);
  if (low === null) return false;
  out.push({ model, x: +x.toFixed(2), y: +low.toFixed(2), z: +z.toFixed(2), turn, poi });
  return true;
}

/**
 * Murder Cabins (C7), as the concept map draws it (owner, 2026-11-04: "upgrade it like the
 * map"): a holiday camp gone wrong in the woods. The camp in the middle (the lodge, the chapel,
 * the barn, a fire pit and abandoned cars), cabins scattered down the slope round it, more
 * along the forest tracks south, a lookout over the trees.
 */
function murderCabins(poi: Poi, out: Placement[], ctx: Context) {
  const camp: Array<[string, number, number, Placement["turn"]]> = [
    ["rural-wood-4", -200, 380, 0],
    ["church", -60, 270, 2],
    ["rural-wood-1", -150, 460, 1],
    ["barn", 40, 420, 0],
    ["campsite", -110, 360, 0],
    ["lookout", 60, 300, 0],
    ["wreck-car", -60, 410, 1],
    ["wreck-car", -30, 340, 3],
    ["picnic-table", -90, 330, 0],
    ["picnic-table", -80, 336, 1],
  ];
  for (const [m, dx, dz, t] of camp) onGround(out, ctx, poi.id, m, poi.x + dx, poi.z + dz, t, 2);
  hamlet(poi, out, ctx, {
    radius: 420,
    at: [-60, 420],
    palette: ["cabin", "shed", "cabin", "rural-mobile-home", "cabin", "bungalow", "rural-house"],
    count: 34,
    salt: 609,
  });
  hamlet(poi, out, ctx, {
    radius: 260,
    at: [-150, 900],
    palette: ["cabin", "shed", "rural-trailer", "cabin"],
    count: 10,
    salt: 613,
  });
}

/** Sea piers: from a point offshore, head towards land; the pier where the water ends. */
function seaPier(
  out: Placement[],
  ctx: Context,
  sx: number,
  sz: number,
  wx: number,
  wz: number,
  turn: Placement["turn"],
) {
  for (let t = 0; t < 400; t += 2) {
    const x = sx + wx * t,
      z = sz + wz * t;
    if (ctx.heightAt(x, z) < 0.3) continue;
    // Shore found: 3 m of deck on land, the rest over the sea (deep enough at the far end).
    const px = x - wx * 9,
      pz = z - wz * 9;
    if (ctx.heightAt(x + wx * 3, z + wz * 3) > 2.2) return null;
    if (ctx.heightAt(x - wx * 18, z - wz * 18) > -0.8) return null;
    out.push({
      model: "pier",
      x: +px.toFixed(2),
      y: +(0.7 - PIER_DECK).toFixed(2),
      z: +pz.toFixed(2),
      turn,
      poi: "shore",
    });
    const bx = px - wz * 5,
      bz = pz + wx * 5;
    if (ctx.heightAt(bx, bz) < -0.4)
      out.push({
        model: "rowboat",
        x: +bx.toFixed(2),
        y: -0.25,
        z: +bz.toFixed(2),
        turn,
        poi: "shore",
      });
    return [x, z] as [number, number];
  }
  return null;
}

/** An enterable building's doors a step at most above the ground outside them (its floor at y). */
const doorsLevelAt =
  (ctx: Context) => (model: string, x: number, z: number, t: Placement["turn"], y: number) =>
    (ENTRANCE_APRONS[model] ?? []).every(([ax, az]) => {
      const [dx, dz] = turnXZ(ax, az, t);
      const rise = y - ctx.heightAt(x + dx, z + dz);
      return rise <= 0.2 && rise >= -0.3;
    });
/**
 * Fisher's Cove (B8/C8, owner 2026-11-04: "at the coast"; rebuilt 2026-11-17: "upgraded to a
 * similar look and layout as the image", a colourful fishing harbour village): on the quay
 * (build_world.py HARBORS, x −3850 to −3550, z 3245–3325) a terrace of painted harbour houses
 * along the back, lanes up to the village between them; in front the fish hall, market stalls,
 * the chandlery, net racks, lobster pots, crates and barrels, benches and lamps; bollards and
 * cleats along the edge, boats pulled up on the shingle. Piers out into the bay with fishing
 * boats moored beside them, channel buoys, the lighthouse on its rock, and more painted houses
 * up the slope, looking out to sea.
 */
const COVE_TERRACE = [
  "cove-house-red",
  "cove-house-yellow",
  "cove-house-blue",
  "cove-house-salmon",
  "cove-house-orange",
  "cove-house-white",
  "cove-house-yellow",
  "cove-house-blue",
  "cove-house-red",
  "cove-house-orange",
  "cove-house-white",
  "cove-house-salmon",
];
function fishersCove(poi: Poi, out: Placement[], ctx: Context) {
  const doorsLevel = doorsLevelAt(ctx);
  const grid = placementGrid(out, 60);
  // (Against the placements near by only: a scan of the whole island's list per candidate
  // took the town's layout step to 2 s.)
  const busy = (model: string, x: number, z: number, t: Placement["turn"], gap: number) => {
    const [w, d] = footAt(model, t);
    return grid.some(x - w / 2, z - d / 2, x + w / 2, z + d / 2, (p) => {
      const [pw, pd] = footAt(p.model, p.turn);
      return Math.abs(p.x - x) < (w + pw) / 2 + gap && Math.abs(p.z - z) < (d + pd) / 2 + gap;
    });
  };
  /** On the ground at (x, z), level within `flat` and dry, clear of what stands there. */
  const at = (
    model: string,
    x: number,
    z: number,
    t: Placement["turn"],
    o: { gap?: number; flat?: number; y?: number; lift?: number } = {},
  ) => {
    const [w, d] = footAt(model, t);
    if (o.lift === undefined && busy(model, x, z, t, o.gap ?? 0.3)) return false;
    let y = o.y;
    if (y === undefined) {
      const hs = (
        [
          [-w / 2, -d / 2],
          [w / 2, -d / 2],
          [-w / 2, d / 2],
          [w / 2, d / 2],
          [0, 0],
        ] as const
      ).map(([u, v]) => ctx.heightAt(x + u, z + v));
      const lo = Math.min(...hs);
      if (Math.max(...hs) - lo > (o.flat ?? 0.8) || lo < 0.4 || !doorsLevel(model, x, z, t, lo))
        return false;
      y = lo + (o.lift ?? 0);
    }
    out.push({ model, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), turn: t, poi: poi.id });
    return true;
  };
  // ---- The quay's terrace: painted houses shoulder to shoulder along its back, fronts to the
  // sea (+z), a lane every four houses (and wherever a road comes down to the quay).
  const Q = { x0: -3846, x1: -3574, z0: 3247 };
  let x = Q.x0,
    n = 0;
  while (x < Q.x1) {
    const model = COVE_TERRACE[n % COVE_TERRACE.length]!;
    const [w, d] = footAt(model, 0);
    if (x + w > Q.x1) break;
    const cx = x + w / 2,
      cz = Q.z0 + d / 2;
    if (
      roadDistance(ctx.meta, cx, cz) > w / 2 + 2.5 &&
      // Its door a step at most above the quay in front.
      Math.abs(ctx.heightAt(cx - w / 4, cz + d / 2 + 1.2) - ctx.heightAt(cx, cz)) < 0.25 &&
      at(model, cx, cz, 0, { gap: 0.2, flat: 0.5 })
    ) {
      n++;
      x += w + 0.4 + (n % 4 === 0 ? 7 : 0);
    } else x += 2;
  }
  // ---- The quay in front of them: the fish hall in the middle, market stalls and the
  // chandlery's awning either side, then the working edge.
  at("fish-market", -3700, 3278, 0, { gap: 1, flat: 0.6 });
  for (const [m, mx, mz] of [
    ["market-props", -3768, 3271],
    ["market-props", -3628, 3271],
    ["awning", -3812, 3272],
    ["awning", -3592, 3272],
  ] as const)
    at(m, mx, mz, 0, { gap: 0.6, flat: 0.8 });
  // Lamps along the lane in front of the houses and along the edge; benches facing the boats.
  for (let lx = Q.x0 + 6; lx < Q.x1; lx += 22) {
    at("cove-street-light", lx, 3262.5, 0, { gap: 0.4, flat: 1 });
    at("cove-street-light", lx + 11, 3296, 0, { gap: 0.4, flat: 1.2 });
    at("cove-bench", lx + 5, 3294.5, 0, { gap: 0.4, flat: 1 });
  }
  // The edge: bollards every 14 m with a cleat between, lifebuoys on their stands.
  for (let ex = Q.x0 + 3; ex < Q.x1; ex += 14) {
    at("mooring-bollard", ex, 3302, 0, { gap: 0.3, flat: 1.2 });
    at("cove-dock-cleat", ex + 7, 3302, 0, { gap: 0.2, flat: 1.2 });
    if (Math.round(ex) % 3 === 0) at("cove-lifebuoy", ex + 3.5, 3300.5, 0, { gap: 0.2, flat: 1.2 });
  }
  // Net racks drying on the quay, gear in heaps by them: lobster pots stacked, fish crates,
  // barrels, crates under a tarp, coiled rope, bait buckets, tackle boxes, landing nets.
  for (const [k, gx] of [-3826, -3742, -3660, -3590].entries()) {
    at("cove-fishing-net", gx, 3285, 1, { gap: 0.4, flat: 1 });
    const g = (dx: number, dz: number) => [gx + dx, 3287 + dz] as const;
    const [px, pz] = g(-4, -3);
    if (at("cove-lobster-pot", px, pz, 0, { gap: 0.1, flat: 0.6 })) {
      const base = out[out.length - 1]!;
      at("cove-lobster-pot", px, pz, 0, { y: base.y + 0.45, lift: 0 });
      if (k % 2 === 0) at("cove-lobster-pot", px, pz, 0, { y: base.y + 0.9, lift: 0 });
    }
    at("cove-lobster-pot", px + 1.1, pz, 1, { gap: 0.1, flat: 0.6 });
    for (const [m, dx, dz, t] of [
      ["cove-fish-crate", 3, -2, 0],
      ["cove-fish-crate", 3.7, -2, 0],
      ["cove-barrel", 4.5, 2.5, 0],
      ["cove-barrel", 5.3, 2.8, 0],
      ["cove-tarp-crates", -6.5, 3, k % 2],
      ["cove-rope-coil", 2, 3, 0],
      ["cove-bucket", 1.2, -3.2, 0],
      ["cove-tackle-box", 0.4, -3.4, 1],
      ["cove-hand-net", -1.6, -3.6, 0],
    ] as const) {
      const [gx2, gz2] = g(dx, dz);
      at(m, gx2, gz2, t as Placement["turn"], { gap: 0.1, flat: 0.8 });
    }
    // A stack of fish crates on a pallet's height.
    const [cx3, cz3] = g(3, -2);
    if (busy("cove-fish-crate", cx3, cz3, 0, -0.05))
      at("cove-fish-crate", cx3 + 0.3, cz3, 0, { y: ctx.heightAt(cx3, cz3) + 0.41, lift: 0 });
  }
  // Boats pulled up on the shingle below the quay's edge, bows to the sea.
  for (const [k, bx] of [-3836, -3806, -3772, -3748, -3628, -3604, -3584].entries()) {
    const m = ["cove-old-rowboat", "cove-fishing-boat", "cove-victorian-rowboat"][k % 3]!;
    for (const bz of [3312, 3316, 3308]) if (at(m, bx, bz, 0, { gap: 0.6, flat: 1.4 })) break;
  }
  // ---- Piers out into the bay (heading north from offshore), fishing boats moored beside
  // them where the water is deep enough for their keels, rods at the pier heads.
  const piers: Array<[number, number, number, number, Placement["turn"]]> = [
    [-120, 420, 0, -1, 0],
    [-30, 420, 0, -1, 0],
    [70, 420, 0, -1, 0],
    [-500, -60, 1, 0, 1],
  ];
  const moored: Array<[string, number, number]> = [
    ["cove-fisher-boat", 1.0, 2.6],
    ["trawler", 1.6, 2.4],
    ["cove-fisher-boat", 1.0, 2.6],
    ["cove-fishing-boat", 0.35, 1.2],
  ];
  piers.forEach(([dx, dz, wx, wz, turn], i) => {
    const shore = seaPier(out, ctx, poi.x + dx, poi.z + dz, wx, wz, turn);
    if (!shore) return;
    let k = out.length - 1;
    while (out[k]!.model !== "pier") k--;
    const pier = out[k]!;
    const [model, draft, need] = moored[i]!;
    const [bw, bd] = footAt(model, turn);
    // Alongside, on the side away from the pier's rowboat (which lies 5 m off one side).
    for (const side of [-1, 1]) {
      const bx = pier.x + (wz ? side * (4.1 + bw / 2 + 0.6) : 0),
        bz = pier.z + (wx ? side * (4.1 + bd / 2 + 0.6) : 0);
      const deep = [-1, 1].every((a) =>
        [-1, 1].every((b) => ctx.heightAt(bx + (a * bw) / 2, bz + (b * bd) / 2) < -need),
      );
      if (!deep || busy(model, bx, bz, turn, 0.4)) continue;
      out.push({ model, x: +bx.toFixed(2), y: -draft, z: +bz.toFixed(2), turn, poi: "shore" });
      break;
    }
    // A rod and a coiled rope on the deck at the pier head (deck 0.7 m above the sea).
    const hx = pier.x - wx * 9,
      hz = pier.z - wz * 9;
    out.push({
      model: "cove-fishing-rod",
      x: +(hx + 1.5).toFixed(2),
      y: 0.7,
      z: +hz.toFixed(2),
      turn,
      poi: "shore",
    });
    out.push({
      model: "cove-rope-coil",
      x: +(hx - 1.6).toFixed(2),
      y: 0.7,
      z: +(hz + 1).toFixed(2),
      turn: 0,
      poi: "shore",
    });
  });
  // Channel buoys at the harbour mouth.
  for (const [bx, bz] of [
    [-3860, 3470],
    [-3560, 3470],
    [-3700, 3540],
  ] as const)
    if (ctx.heightAt(bx, bz) < -2.5)
      out.push({ model: "cove-harbour-buoy", x: bx, y: -0.7, z: bz, turn: 0, poi: "shore" });
  onGround(out, ctx, poi.id, "water-tower", poi.x + 120, poi.z + 160, 0, 1.8);
  // The lighthouse on its rock at the cove's western point, its foot in the surf.
  for (let z = poi.z - 100; z < poi.z + 300; z += 20) {
    let lx = poi.x - 200;
    while (lx > poi.x - 700 && ctx.heightAt(lx, z) > 0) lx -= 4;
    if (lx <= poi.x - 700 || ctx.heightAt(lx - 25, z) > -2) continue;
    if (out.some((p) => Math.abs(p.x - lx) < 30 && Math.abs(p.z - z) < 30)) continue;
    out.push({
      model: "lighthouse",
      x: +lx.toFixed(2),
      // Its floor just above the sea (it stood 0.4 m below it: the keeper's house was flooded,
      // anyone inside was swimming, and the audit found it could not be entered).
      y: 0.1,
      z: +z.toFixed(2),
      // The keeper's house and its stair (art/br/fitout/halls.py) on the model's +x side: to
      // the land, east (turned the other way, the stair came down into 6 m of sea).
      turn: 0,
      poi: "shore",
    });
    break;
  }
  // A timber boardwalk at the quay's east end, over the beach.
  for (const [wx2, wz2] of [
    [-3548, 3306],
    [-3536, 3296],
  ] as const)
    if (at("cove-walkway", wx2, wz2, 0, { gap: 0.5, flat: 1.6 })) break;
  // ---- The village up the slope behind the quay: more painted houses, looking out to sea
  // (south). (Its circle ends at the terrace: none of them on the quay's market.)
  hamlet(poi, out, ctx, {
    radius: 210,
    at: [0, -45],
    palette: [
      "cove-house-white",
      "cove-house-red",
      "cove-house-blue",
      "shed",
      "cove-house-orange",
      "cove-house-salmon",
      "cove-house-yellow",
      "cove-house-green",
    ],
    count: 26,
    salt: 614,
    flat: 1.6,
    face: 0,
  });
}
function pineRidge(poi: Poi, out: Placement[], ctx: Context) {
  hamlet(poi, out, ctx, {
    radius: 220,
    palette: ["cabin", "shed", "rural-wood-4", "cabin"],
    count: 8,
    salt: 610,
  });
}

/** Bayview (B4, final audit 2026-11-04; rebuilt 2026-11-17 as a Mediterranean marina town,
 * owner: "upgraded to a similar look and layout as the image"): white and pastel villas, town
 * houses and blocks of flats with roof terraces on its grid, a strip mall, the park with the
 * church, the police station, palms along every street; on the bluff over the sea a promenade
 * (lamps, palms, benches, pergolas), seafront villas and the beach club; below it the marina's
 * pontoons with yachts, cruisers, sailing boats and speedboats, more yachts at anchor. */
function bayview(poi: Poi, out: Placement[], ctx: Context) {
  const doorsLevel = doorsLevelAt(ctx);
  const grid = placementGrid(out, 60);
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [
        "bay-apartments",
        "bay-townhouse-pink",
        "strip-mall",
        "bay-townhouse-yellow",
        "bay-apartments",
        "bay-villa-white",
      ],
      homes: [
        "bay-villa-white",
        "bay-villa-cream",
        "bay-townhouse-pink",
        "bay-villa-white",
        "bungalow",
        "bay-villa-cream",
        "bay-townhouse-yellow",
      ],
      edge: ["bay-villa-cream", "bay-villa-white", "bungalow", "shed"],
    },
    611,
    [["sniper-mast", -215, -170, 0]],
    [
      { near: [0, 0], build: park },
      { near: [120, -80], build: apartments },
      { near: [-90, 60], build: policeBlock },
    ],
  );
  // The seafront stands on the bluff, off the town's pad (its own poi: on the terrain).
  const SEAFRONT = "bayview-seafront";
  /** A palm's crown (up to 7.5 m across) clear of buildings and of the other palms. */
  const palmFree = (x: number, z: number) =>
    // (Over level ground: off the pad, a crown over the bluff's edge stands over a drop.)
    [-3.8, 3.8].every((u) =>
      [-3.8, 3.8].every((v) => ctx.heightAt(x + u, z + v) > ctx.heightAt(x, z) - 0.45),
    ) &&
    !grid.some(x - 4, z - 4, x + 4, z + 4, (p) => {
      const [pw, pd] = footAt(p.model, p.turn);
      const m = Math.max(pw, pd) > 6 || p.model.includes("palm") ? 3.9 : 1.0;
      return Math.abs(p.x - x) < pw / 2 + m && Math.abs(p.z - z) < pd / 2 + m;
    });
  // (Against the placements near by only: a scan of the whole island's list per candidate
  // took the town's layout step to 2 s.)
  const busy = (model: string, x: number, z: number, t: Placement["turn"], gap: number) => {
    const [w, d] = footAt(model, t);
    return grid.some(x - w / 2, z - d / 2, x + w / 2, z + d / 2, (p) => {
      const [pw, pd] = footAt(p.model, p.turn);
      return Math.abs(p.x - x) < (w + pw) / 2 + gap && Math.abs(p.z - z) < (d + pd) / 2 + gap;
    });
  };
  const at = (
    model: string,
    x: number,
    z: number,
    t: Placement["turn"],
    o: { gap?: number; flat?: number; road?: number } = {},
  ) => {
    const [w, d] = footAt(model, t);
    if (busy(model, x, z, t, o.gap ?? 0.4)) return false;
    if (o.road !== undefined && roadDistance(ctx.meta, x, z) < Math.max(w, d) / 2 + o.road)
      return false;
    const hs = (
      [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [-w / 2, d / 2],
        [w / 2, d / 2],
        [0, 0],
      ] as const
    ).map(([u, v]) => ctx.heightAt(x + u, z + v));
    const lo = Math.min(...hs);
    if (Math.max(...hs) - lo > (o.flat ?? 0.8) || lo < 0.4 || !doorsLevel(model, x, z, t, lo))
      return false;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +lo.toFixed(2),
      z: +z.toFixed(2),
      turn: t,
      poi: SEAFRONT,
    });
    return true;
  };
  const palm = (k: number) => (["bay-palm", "bay-palm-2", "bay-coconut-palm"] as const)[k % 3]!;
  // ---- Palms along every street, at the kerb (clear of the junctions and of what stands there).
  const t = poi.town;
  if (t) {
    const y = poi.padHeight ?? 0;
    const kerb = t.street / 2 + 1.4;
    const nearJunction = (v: number, lines: number[]) => lines.some((l) => Math.abs(v - l) < 12);
    let k = 0;
    const palmAt = (px: number, pz: number) => {
      if (Math.abs(ctx.heightAt(px, pz) - y) > 0.4 || !palmFree(px, pz)) return;
      out.push({
        model: palm(k++),
        x: +px.toFixed(2),
        y,
        z: +pz.toFixed(2),
        turn: (k % 4) as Placement["turn"],
        poi: poi.id,
      });
    };
    for (const zl of t.zs)
      for (let px = t.xs[0]! + 14; px < t.xs[t.xs.length - 1]! - 14; px += 26)
        if (!nearJunction(px, t.xs)) for (const s of [-1, 1]) palmAt(px, zl + s * kerb);
    for (const xl of t.xs)
      for (let pz = t.zs[0]! + 14; pz < t.zs[t.zs.length - 1]! - 14; pz += 26)
        if (!nearJunction(pz, t.zs)) for (const s of [-1, 1]) palmAt(xl + s * kerb, pz);
  }
  // ---- The seafront, along the bluff over the sea north-west of the town. For each line
  // running north from the town: the bluff's edge (where the ground falls 4 m in the next
  // 25 m) and the waterline below it.
  const front: Array<{ x: number; edge: number; water: number }> = [];
  for (let fx = -4590; fx <= -3990; fx += 12) {
    let edge = NaN,
      water = NaN;
    for (let fz = poi.z - 180; fz > poi.z - 700; fz -= 2) {
      const h = ctx.heightAt(fx, fz);
      if (Number.isNaN(edge) && h > 3 && ctx.heightAt(fx, fz - 25) < h - 4) edge = fz;
      if (h < 0) {
        water = fz;
        break;
      }
    }
    if (!Number.isNaN(edge) && !Number.isNaN(water) && edge - water < 90)
      front.push({ x: fx, edge, water });
  }
  // The promenade 6 m in from the edge: lamps, palms between them, benches looking out to sea,
  // pergolas, planters, bike stands and bins.
  front.forEach((f, i) => {
    const z = f.edge + 6;
    if (i % 2 === 0) at("bay-street-lamp", f.x, z, 0, { gap: 0.3, flat: 1, road: 1 });
    else if (palmFree(f.x, z + 1.5)) at(palm(i), f.x, z + 1.5, 0, { gap: 0.6, flat: 1.2, road: 1 });
    if (i % 4 === 1) at("bench-modern", f.x + 2.5, z - 1.5, 2, { gap: 0.3, flat: 0.8, road: 1 });
    if (i % 9 === 4) at("bay-pergola", f.x, z + 6, 0, { gap: 0.6, flat: 1, road: 2 });
    if (i % 7 === 2) at("bay-planter", f.x + 1.2, z + 3.5, 0, { gap: 0.2, flat: 0.6, road: 1 });
    if (i % 11 === 6) at("bay-bike-stand", f.x, z + 4, 0, { gap: 0.3, flat: 0.6, road: 1 });
    if (i % 13 === 8) at("bay-trash-can", f.x - 1.5, z + 3.5, 0, { gap: 0.3, flat: 0.6, road: 1 });
  });
  // The beach club on the edge in the middle (its glass front and terrace to the sea, -z), its
  // sunbeds and parasols on the lawn either side; seafront villas and flats behind the
  // promenade, fronts to the sea.
  // (The front's middle first, then out along it; nearest the edge first.)
  const order = front
    .map((f, i) => ({ f, d: Math.abs(i - front.length / 2) }))
    .sort((a, b) => a.d - b.d)
    .map((e) => e.f);
  club: for (const f of order)
    for (const back of [14, 18, 24, 30]) {
      if (!at("bay-beach-club", f.x, f.edge + back, 2, { gap: 1, flat: 0.8, road: 3 })) continue;
      const cz = f.edge + back - 4.5;
      for (const s2 of [-1, 1])
        for (let r = 0; r < 3; r++) {
          const lx = f.x + s2 * (10 + r * 2.6),
            lz = cz - 1;
          if (at("bay-parasol", lx, lz, 0, { gap: 0.3, flat: 0.8 })) {
            at("bay-sunbed", lx - 0.2, lz + 1.4, 0, { gap: 0.1, flat: 0.8 });
            at("bay-lounge-chair", lx + 1.1, lz - 0.9, 2, { gap: 0.1, flat: 0.8 });
          }
        }
      at("bay-lounge-sofa", f.x - 3, cz - 4, 2, { gap: 0.2, flat: 0.8 });
      at("bay-lounge-table", f.x - 3, cz - 2.7, 0, { gap: 0.2, flat: 0.8 });
      at("bay-beach-table", f.x + 4, cz - 3.5, 0, { gap: 0.3, flat: 0.8 });
      break club;
    }
  const seafront = [
    "bay-villa-white",
    "bay-apartments",
    "bay-villa-cream",
    "bay-townhouse-pink",
    "bay-villa-white",
    "bay-townhouse-yellow",
  ];
  // Three rows down to the town (the grid stands 170 m back from the bluff), the second and
  // third staggered, palms between the houses.
  let s = 0;
  for (const [row, back] of [22, 50, 78].entries())
    for (let i = 1 + row * 2; i < front.length; i += 4) {
      const f = front[i]!;
      const model = seafront[s % seafront.length]!;
      const [, d] = footAt(model, 2);
      if (at(model, f.x, f.edge + back + d / 2, 2, { gap: 3, flat: 0.6, road: 3 })) {
        s++;
        if (palmFree(f.x + 13, f.edge + back + 2))
          at(palm(s), f.x + 13, f.edge + back + 2, 0, { gap: 1, flat: 1.2, road: 1 });
      }
    }
  // A volleyball court on the lawn, the lifeguards' chair and flags at the top of the beach.
  for (const f of front.slice(3))
    if (at("bay-volley-net", f.x, f.edge + 30, 0, { gap: 6, flat: 0.8, road: 4 })) break;
  for (const f of front.slice(Math.floor(front.length / 3)))
    if (at("bay-lifeguard-chair", f.x, f.edge + 2, 2, { gap: 0.5, flat: 1 })) {
      at("bay-beach-flag", f.x + 2, f.edge + 2, 0, { gap: 0.2, flat: 1.2 });
      at("bay-surfboard", f.x - 2, f.edge + 3, 0, { gap: 0.2, flat: 1.2 });
      break;
    }
  // ---- The marina: pontoons out from the waterline where the water is deep at once, boats
  // moored either side, jet skis on a trailer and kayaks above the water.
  const boats: Array<[string, number]> = [
    ["bay-sailboat", 1.1],
    ["bay-cruiser", 0.8],
    ["bay-speedboat", 0.45],
    ["bay-sailboat", 1.1],
    ["bay-cruiser", 0.8],
  ];
  let b = 0;
  for (const f of front.filter((_, i) => i % 8 === 3)) {
    const pz = f.water - 9;
    if (ctx.heightAt(f.x, f.water - 18) > -0.8 || busy("pier", f.x, pz, 0, 2)) continue;
    out.push({
      model: "pier",
      x: f.x,
      y: +(0.7 - PIER_DECK).toFixed(2),
      z: +pz.toFixed(2),
      turn: 0,
      poi: "shore",
    });
    for (const side of [-1, 1])
      for (const oz of [-6, 6]) {
        const [model, draft] = boats[b++ % boats.length]!;
        const [bw, bd] = footAt(model, 0);
        const bx = f.x + side * (4.1 + bw / 2 + 0.8),
          bz = pz + oz;
        const deep = [-1, 1].every((u) =>
          [-1, 1].every((v) => ctx.heightAt(bx + (u * bw) / 2, bz + (v * bd) / 2) < -draft - 0.6),
        );
        if (deep && !busy(model, bx, bz, 0, 0.5))
          out.push({
            model,
            x: +bx.toFixed(2),
            y: -draft,
            z: +bz.toFixed(2),
            turn: 0,
            poi: "shore",
          });
      }
  }
  // Motor yachts at anchor off the marina.
  for (const f of front.filter((_, i) => i % 12 === 7)) {
    const yz = f.water - 70;
    const [w, d] = footAt("bay-yacht", 0);
    const deep = [-1, 1].every((u) =>
      [-1, 1].every((v) => ctx.heightAt(f.x + (u * w) / 2, yz + (v * d) / 2) < -3),
    );
    if (deep && !busy("bay-yacht", f.x, yz, 0, 4))
      out.push({ model: "bay-yacht", x: f.x, y: -1.4, z: +yz.toFixed(2), turn: 0, poi: "shore" });
  }
  // Jet skis on their trailers and kayaks on the lawn above the pontoons.
  for (const [i, f] of front.filter((_, i) => i % 8 === 3).entries()) {
    if (at("bay-jetski-trailer", f.x + 9, f.edge + 9, 0, { gap: 0.5, flat: 0.8, road: 1 })) {
      const tr = out[out.length - 1]!;
      out.push({ ...tr, model: "bay-jetski", y: +(tr.y + 0.55).toFixed(2) });
    }
    at("bay-kayak", f.x - 8, f.edge + 9, i % 2 ? 1 : 0, { gap: 0.3, flat: 0.8, road: 1 });
  }
}

/**
 * Eastport (J4, owner 2026-11-11: "a city to the right side of the hospital at the sea that needs
 * an upgrade"): the concept's harbour town north of the river mouth on the east coast. Shops,
 * townhouses and flats on its streets, houses inland; on the waterfront (build_world.py HARBORS:
 * a quay at x 4772-4868, z -1700 to -1410) the fish market, net sheds and containers, piers out
 * into the sea with boats, the old pier and the wharf, and a lighthouse on the north point.
 */
function eastport(poi: Poi, out: Placement[], ctx: Context) {
  gridTown(
    poi,
    out,
    ctx,
    {
      core: ["brick-shop", "townhouse", "rural-diner", "townhouse", "rural-store-5", "apartment"],
      homes: ["house", "bungalow", "townhouse", "rural-house", "garage", "house", "bungalow"],
      edge: ["bungalow", "rural-house", "shed", "rural-store-1"],
    },
    613,
    [],
    [
      { near: [-110, 40], build: park },
      { near: [-60, -120], build: policeBlock },
    ],
  );
  const Q = { x0: 4772, x1: 4868, z0: -1700, z1: -1410 };
  // Piers out from the quay (sought from the sea, heading west to the shore).
  for (const z of [-1672, -1610, -1548, -1486, -1452]) seaPier(out, ctx, 4995, z, -1, 0, 1);
  // The old pier and the wharf at the south end of the quay, decks level with it.
  for (const [model, z, deck] of [
    ["old-pier", -1385, 6.6],
    ["wharf", -1720, 3.0],
  ] as const) {
    let x = 4990;
    while (x > 4700 && ctx.heightAt(x, z) < 0.3) x -= 3;
    if (x <= 4700) continue;
    const reach = model === "old-pier" ? 17 : 13;
    const land = ctx.heightAt(x - 2, z);
    out.push({
      model,
      x: +(x + reach).toFixed(2),
      y: +(Math.max(0.9, Math.min(2.6, land)) - deck).toFixed(2),
      z,
      turn: 1,
      poi: "shore",
    });
  }
  // Fishing boats along the piers (the owner's 2026-11-15 downloads), afloat where it is
  // deep enough for their keels.
  for (const [model, x, z, t, draft] of [
    ["trawler", 4895, -1662, 0, 1.6],
    ["fishing-ship", 4906, -1590, 1, 2.2],
    ["trawler-big", 4902, -1538, 1, 2.0],
    ["trawler", 4895, -1476, 0, 1.6],
  ] as const) {
    const [w, d] = footAt(model, t);
    const deep = [-1, 1].every((i) =>
      [-1, 1].every((j) => ctx.heightAt(x + (i * w) / 2, z + (j * d) / 2) < -draft - 0.6),
    );
    if (
      deep &&
      !out.some(
        (p) =>
          Math.abs(p.x - x) < (w + footAt(p.model, p.turn)[0]) / 2 &&
          Math.abs(p.z - z) < (d + footAt(p.model, p.turn)[1]) / 2,
      )
    )
      out.push({ model, x, y: -draft, z, turn: t, poi: "shore" });
  }
  // Moored boats off the quay.
  for (const [model, x, z] of [
    ["motorboat", 4925, -1640],
    ["motorboat", 4930, -1580],
    ["rowboat", 4915, -1517],
    ["motorboat", 4935, -1455],
    ["boat-wreck", 4960, -1700],
  ] as const)
    if (ctx.heightAt(x, z) < -0.6)
      out.push({ model, x, y: model === "boat-wreck" ? -0.6 : -0.2, z, turn: 1, poi: "shore" });
  // Boats pulled up and moored (the owner's 2026-11-11 downloads).
  for (const [model, x, z, t, y] of [
    ["small-motorboat", 4940, -1612, 0, -0.25],
    ["small-motorboat", 4945, -1485, 0, -0.25],
    ["oselvar-boat", 4918, -1545, 1, -0.3],
    ["oselvar-boat", 4912, -1660, 1, -0.3],
  ] as const)
    if (ctx.heightAt(x, z) < -0.6) out.push({ model, x, y, z, turn: t, poi: "shore" });
  for (const [x, z] of [
    [4990, -1600],
    [4995, -1500],
    [4985, -1420],
  ] as const)
    if (ctx.heightAt(x, z) < -1.5)
      out.push({ model: "buoy", x, y: -0.3, z, turn: 0, poi: "shore" });
  // On the quay: the fish market, net sheds, containers, crates, lamps, benches.
  // (Locations upgrade 2026-11-15, owner: "east port should be like a real harbor port": the
  // fish market hall, the customs house and a transit shed on the fishing quay, the container
  // terminal north of it: eastportTerminal.)
  const quay: Array<[string, number, number, Placement["turn"]]> = [
    ["fish-market", 4812, -1650, 1],
    ["customs-house", 4800, -1600, 3],
    ["fishing-hut", 4840, -1606, 0],
    ["container-20", 4826, -1575, 0],
    ["fishing-hut", 4812, -1530, 1],
    ["fishing-hut", 4844, -1490, 0],
    ["river-shack", 4818, -1478, 1],
    ["container-20", 4830, -1462, 1],
    ["rural-diner", 4800, -1440, 1],
    ["military-crate", 4840, -1626, 0],
    ["military-crate", 4842, -1560, 1],
  ];
  // (On the quay itself: the town's street and its lamps run along it, so not onGround's
  // distance from roads; only clear of what already stands there, dry and level enough.)
  const quayPut = (model: string, x: number, z: number, t: Placement["turn"], flat = 1.6) => {
    const [w, d] = footAt(model, t);
    const busy = out.some((p) => {
      const [pw, pd] = footAt(p.model, p.turn);
      return Math.abs(p.x - x) < (w + pw) / 2 + 1.5 && Math.abs(p.z - z) < (d + pd) / 2 + 1.5;
    });
    if (busy) return false;
    const hs = [-w / 2, 0, w / 2].flatMap((ox) =>
      [-d / 2, 0, d / 2].map((oz) => ctx.heightAt(x + ox, z + oz)),
    );
    const low = Math.min(...hs);
    if (low < 0.4 || Math.max(...hs) - low > flat) return false;
    // (poi "quay": on the terrain below the town's pad, not level with it.)
    out.push({
      model,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn: t,
      poi: "quay",
    });
    return true;
  };
  for (const [m, x, z, t] of quay) {
    if (z < Q.z0 || z > Q.z1 || x < Q.x0 || x > Q.x1) continue;
    // (The enterable halls want level ground under their doors: tried along the quay too.)
    const hall = m in locationBuildings;
    const tries = hall
      ? [0, 8, -8, 16, -16].flatMap((dz) => [0, -6, 6, 12].map((dx) => [dx, dz]))
      : [0, -6, 6, -12, 12].map((dx) => [dx, 0]);
    for (const [dx, dz] of tries) if (quayPut(m, x + dx!, z + dz!, t, hall ? 0.5 : 1.6)) break;
  }
  for (let z = Q.z0 + 30; z < Q.z1; z += 58) {
    quayPut("street-lamp", 4826, z, 1, 1);
    quayPut("bench", 4828, z + 12, 1, 1);
  }
  // The lighthouse on the town's north point, its foot in the surf.
  for (let z = Q.z0 - 60; z > Q.z0 - 420; z -= 20) {
    let x = 4700;
    while (x < 4995 && ctx.heightAt(x, z) > 0) x += 4;
    if (x >= 4995 || ctx.heightAt(x + 25, z) > -2) continue;
    if (out.some((p) => Math.abs(p.x - x) < 30 && Math.abs(p.z - z) < 30)) continue;
    // (Its keeper's house and stair on the model's +x side; turned half round, they face the
    // land, west.)
    out.push({
      model: "lighthouse",
      x: +x.toFixed(2),
      y: 0.1,
      z: +z.toFixed(2),
      turn: 2,
      poi: "shore",
    });
    break;
  }
}

/** Northfield (G3, final audit 2026-11-04): a commuter estate in the fields between the hospital
 * and the quarry: townhouse rows and flats in the middle, houses round them, a park. */
function northfield(poi: Poi, out: Placement[], ctx: Context) {
  gridTown(
    poi,
    out,
    ctx,
    {
      core: ["townhouse", "townhouse", "apartment", "strip-mall", "townhouse", "bauhaus-block"],
      homes: ["house", "bungalow", "bungalow", "rural-house", "garage", "house", "rural-wood-1"],
      edge: ["bungalow", "barn", "rural-house", "shed"],
      infill: {
        designs: [
          "nf-split-level",
          "nf-garage-duplex",
          "nf-modern-box",
          "nf-gallery-flats",
          "nf-colonial-revival",
          "nf-corner-cafe",
        ],
        count: 12,
      },
      more: {
        designs: [
          "nf-cape-cod",
          "nf-tudor-house",
          "nf-prairie-house",
          "nf-court-condos",
          "nf-mid-century",
          "nf-corner-pharmacy",
        ],
        count: 14,
      },
    },
    612,
    [],
    [
      { near: [0, -40], build: apartments },
      { near: [-120, 60], build: park },
      { near: [130, 60], build: policeBlock },
      { near: [150, -100], build: constructionSite },
    ],
  );
}

/** A city plaza: a fountain, benches, birches and lamps round it, kiosks and food carts. */
const cityPlaza: Feature["build"] = (b, put) => {
  put("fountain", b.cx, b.cz, 0, 1);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    put(
      k % 2 ? "bench-park" : "bench-modern",
      b.cx + Math.cos(a) * 9,
      b.cz + Math.sin(a) * 9,
      (k % 4) as Placement["turn"],
      0.2,
    );
    put("tree-birch", b.cx + Math.cos(a + 0.4) * 17, b.cz + Math.sin(a + 0.4) * 17, 0, 0.3);
    put("city-lamp", b.cx + Math.cos(a + 0.2) * 22, b.cz + Math.sin(a + 0.2) * 22, 0, 0.2);
  }
  put("city-bin", b.cx + 12, b.cz - 4, 0, 0.2);
  put("city-bin", b.cx - 12, b.cz + 4, 0, 0.2);
  // Kiosks on the corners, food carts and a phone booth on the square.
  put("kiosk", b.x0 + 5, b.z0 + 5, 1, 0.5);
  put("kiosk-rusty", b.x1 - 5, b.z1 - 5, 3, 0.5);
  put("hotdog-cart", b.x0 + 4, b.cz, 1, 0.4);
  put("coffee-cart", b.x1 - 4, b.cz, 3, 0.4);
  put("phone-booth-2", b.x1 - 4, b.z0 + 4, 3, 0.3);
  put("news-box", b.x0 + 4, b.z1 - 5, 1, 0.2);
};

/**
 * A city block: buildings shoulder to shoulder along all four streets (apartments, the
 * Bauhaus block, shops, townhouses), a car park in the courtyard. Seeded per block.
 */
const CITY_PALETTE = [
  "apartment",
  "brick-shop",
  "bauhaus-block",
  "townhouse",
  "brick-shop",
  "apartment",
];
const cityBlock =
  (seed: number): Feature["build"] =>
  (b, put) => {
    let n = 0;
    const pick = () => CITY_PALETTE[Math.floor(hash(seed, n++) * CITY_PALETTE.length)]!;
    // North and south fronts run the block's full width; west and east between them.
    for (const [turn, along, fixed, inward] of [
      [2, "x", b.z0, 1],
      [0, "x", b.z1, -1],
      [3, "z", b.x0, 1],
      [1, "z", b.x1, -1],
    ] as const) {
      const lo = along === "x" ? b.x0 + 0.5 : b.z0 + 14,
        hi = along === "x" ? b.x1 - 0.5 : b.z1 - 14;
      let at = lo;
      for (let tries = 0; tries < 12 && at < hi - 6; tries++) {
        const model = pick();
        const [w, d] = footAt(model, turn);
        const front = along === "x" ? w : d,
          depth = along === "x" ? d : w;
        if (at + front > hi) continue;
        const across = fixed + inward * (depth / 2 + 0.6);
        const ok =
          along === "x"
            ? put(model, at + front / 2, across, turn, 0.6)
            : put(model, across, at + front / 2, turn, 0.6);
        at += ok ? front + 1.5 : 3;
      }
    }
    for (let k = 0; k < 4; k++)
      if (hash(seed + 5, k) < 0.6)
        put(k % 2 ? "car-sedan" : "taxi", b.cx - 6 + k * 4, b.cz, 0, 0.5);
  };

/**
 * Downtown (G6, owner 2026-11-13: "spots that feel empty … more buildings, sky skrapers"): the
 * island's city core on 70 m blocks. Six high-rises round a central plaza (the 18-storey tower
 * the island's tallest building), apartment and shop frontages on every other block, the police
 * station, a building site with its crane, parked cars along the streets.
 */
function downtown(poi: Poi, out: Placement[], ctx: Context) {
  const y0 = poi.padHeight ?? 0;
  const tower =
    (
      floors: number,
      roof: "condo-roof-a" | "condo-roof-b",
      style: "condo" | "office" | "brick" = "condo",
    ): Feature["build"] =>
    (b, put) => {
      // Reserve the lobby's footprint (with room round it), then stack the tower.
      if (!put("condo-lobby", b.cx, b.cz, 0, 4)) return;
      out.pop();
      condoTower(poi.id, out, b.cx, y0, b.cz, floors, roof, style);
      // The forecourt: lamps at the corners, a bench either side of the entrance, trees.
      for (const [dx, dz] of [
        [-17, -17],
        [17, -17],
        [-17, 17],
        [17, 17],
      ] as const)
        put("city-lamp", b.cx + dx, b.cz + dz, 0, 0.2);
      put("bench-modern", b.cx - 6, b.cz + 18, 0, 0.3);
      put("bench-modern", b.cx + 6, b.cz + 18, 0, 0.3);
      put("city-bin", b.cx, b.cz + 18.5, 0, 0.2);
      put("atm-2", b.cx + 15, b.cz + 15.5, 0, 0.2);
      put("tree-birch", b.cx - 20, b.cz + 4, 0, 0.3);
      put("tree-birch", b.cx + 20, b.cz + 4, 0, 0.3);
      // Shops along the block's north street (the tower stands back behind them).
      put("brick-shop", b.x0 + 13, b.z0 + 4.2, 2, 0.8);
      put("brick-shop", b.x1 - 13, b.z0 + 4.2, 2, 0.8);
      // A taxi waiting at the door of every other tower.
      if (floors % 2 === 0) put("taxi", b.cx + 21, b.cz - 6, 0, 0.6);
    };
  /** The bus station: buses at the shelters, a kiosk, bins, barriers, waiting taxis. */
  const busStation: Feature["build"] = (b, put) => {
    put("tram-shelter", b.cx - 12, b.z0 + 6, 2, 0.5);
    put("tram-shelter", b.cx + 12, b.z0 + 6, 2, 0.5);
    put("town-bus", b.cx - 10, b.z0 + 14, 0, 0.8);
    put("wreck-bus", b.cx + 12, b.z0 + 15, 0, 0.8);
    put("kiosk", b.x1 - 6, b.cz, 3, 0.5);
    for (let k = 0; k < 4; k++) put("taxi", b.x0 + 8 + k * 3.2, b.cz + 10, 1, 0.4);
    for (let k = -4; k <= 4; k++) put("jersey-scan", b.cx + k * 3.1, b.cz + 2, 0, 0.1);
    put("wheelie-bins", b.x1 - 6, b.z1 - 6, 1, 0.3);
    put("city-lamp", b.cx, b.z0 + 4, 0, 0.2);
  };
  let blockSeed = 0;
  const downtownBlock: Feature["build"] = (b, put) => cityBlock(900 + blockSeed++ * 17)(b, put);
  /** A billboard lot on the city's edge: two big boards over a car park, the sign gantry. */
  const billboardLot: Feature["build"] = (b, put) => {
    put("billboard-tall", b.cx - 14, b.cz - 10, 0, 1);
    put("billboard-tall", b.cx + 14, b.cz + 10, 2, 1);
    for (let k = 0; k < 6; k++)
      put(k % 3 ? "car-sedan" : "taxi", b.x0 + 8 + k * 6, b.z1 - 10, 0, 0.6);
    put("wheelie-bins", b.x0 + 6, b.z0 + 6, 0, 0.3);
    put("sign-gantry", b.cx, b.z0 + 2, 0, 0.3);
  };
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [
        "apartment",
        "brick-shop",
        "bauhaus-block",
        "brick-shop",
        "strip-mall",
        "apartment",
        "townhouse",
        "rural-diner",
        "brick-shop",
        "bauhaus-block",
      ],
      homes: ["townhouse", "brick-shop", "apartment", "house"],
      edge: ["townhouse", "house", "garage"],
    },
    733,
    [],
    [
      { near: [0, 0], build: cityPlaza },
      // The high-rises: a ring round the plaza, the tallest (18 storeys) on its north-west.
      { near: [-70, -70], build: tower(18, "condo-roof-a") },
      { near: [70, -70], build: tower(12, "condo-roof-b") },
      { near: [-70, 70], build: tower(14, "condo-roof-b") },
      { near: [70, 70], build: tower(9, "condo-roof-a") },
      { near: [-70, 0], build: tower(16, "condo-roof-a") },
      { near: [0, -70], build: tower(11, "condo-roof-b") },
      // The 2026-11-14 expansion (owner: "downtown needs to be expanded … diffrent designs and
      // heights"): ten more towers in the outer rings, glass office towers and brick ones, 6 to
      // 22 storeys; the 22-storey office tower north of the plaza is the island's tallest.
      { near: [0, -211], build: tower(22, "condo-roof-a", "office") },
      { near: [211, -211], build: tower(17, "condo-roof-a", "office") },
      { near: [-211, -211], build: tower(7, "condo-roof-b", "brick") },
      { near: [-211, 0], build: tower(13, "condo-roof-b", "office") },
      { near: [211, 70], build: tower(9, "condo-roof-a", "brick") },
      { near: [-70, 211], build: tower(6, "condo-roof-b", "brick") },
      { near: [140, -140], build: tower(15, "condo-roof-b", "office") },
      { near: [-140, -140], build: tower(11, "condo-roof-a", "brick") },
      { near: [70, 211], build: tower(8, "condo-roof-b", "office") },
      { near: [-211, 140], build: tower(12, "condo-roof-a", "brick") },
      { near: [140, 140], build: busStation },
      { near: [-140, 140], build: billboardLot },
      { near: [140, 0], build: policeBlock },
      { near: [0, 140], build: constructionSite },
      // The outer ring steps down (owner, 2026-11-14: "make the neighborhood areas melt in"):
      // a gas station on the west approach, then row houses with gardens, small apartment
      // blocks, car parks and pocket parks, so the skyline falls to the park, Southgate's
      // gardens and East Yards instead of ending in a wall (downtownEdge).
      { near: [-281, -140], build: gasStation },
      ...DOWNTOWN_RING.map(([dx, dz], k) => ({
        near: [dx, dz] as [number, number],
        build: downtownEdge(k),
      })),
      // Every other block: a full city block.
      ...[-211, -140, -70, 0, 70, 140, 211].flatMap((dx) =>
        [-211, -140, -70, 0, 70, 140, 211].map((dz) => ({
          near: [dx, dz] as [number, number],
          build: downtownBlock,
        })),
      ),
    ],
  );
  westGateway(out, ctx);
}

/** Downtown's outer ring of blocks (the 9 x 9 grid's edge), in a fixed order. */
const DOWNTOWN_RING: Array<[number, number]> = [-281, -211, -140, -70, 0, 70, 140, 211, 281]
  .flatMap((d) => [
    [d, -281] as [number, number],
    [d, 281] as [number, number],
    [-281, d] as [number, number],
    [281, d] as [number, number],
  ])
  .filter(([x, z], i, all) => all.findIndex(([a, b]) => a === x && b === z) === i)
  .filter(([x, z]) => !(x === -281 && z === -140));

/**
 * A block of Downtown's outer ring: low-rise, a step between the towers and the country round
 * the city. Mostly row houses (townhouses along the street fronts, gardens behind, a few trees),
 * then small apartment blocks, car parks and pocket parks, chosen per block.
 */
const downtownEdge =
  (k: number): Feature["build"] =>
  (b, put) => {
    const r = hash(4411, k);
    if (r < 0.18) {
      apartments(b, put);
      return;
    }
    if (r < 0.32) {
      // A surface car park: marked rows, lot lights, parked cars, a kiosk at the gate.
      for (let z = b.z0 + 12; z < b.z1 - 10; z += 16) {
        put("lot-lines", b.cx, z, 0, 0, 0.03);
        for (let x = b.x0 + 8; x < b.x1 - 6; x += 3.2)
          if (hash(4412 + k, Math.round(x * 7 + z)) < 0.45)
            put(hash(4413, Math.round(x + z)) < 0.2 ? "taxi" : "car-sedan", x, z, 0, 0.2);
      }
      for (const [dx, dz] of [
        [-22, -22],
        [22, 22],
        [-22, 22],
        [22, -22],
      ] as const)
        put("lot-light", b.cx + dx, b.cz + dz, 0, 0.2);
      put("kiosk", b.x0 + 5, b.z0 + 5, 1, 0.5);
      return;
    }
    if (r < 0.44) {
      // A pocket park: a playground, benches round a lawn, trees, a bin.
      put("playground", b.cx - 8, b.cz - 6, 0, 1);
      put("swings", b.cx + 12, b.cz - 10, 0, 0.6);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(
          "bench-park",
          b.cx + Math.cos(a) * 18,
          b.cz + Math.sin(a) * 16,
          (i % 4) as Placement["turn"],
          0.3,
        );
        put("tree-oak", b.cx + Math.cos(a + 0.5) * 24, b.cz + Math.sin(a + 0.5) * 22, 0, 0.5);
      }
      put("trash-can", b.cx, b.cz + 14, 0, 0.3);
      return;
    }
    // Row houses: townhouses shoulder to shoulder along the street fronts, gardens behind.
    for (const [turn, along, fixed, inward] of [
      [2, "x", b.z0, 1],
      [0, "x", b.z1, -1],
    ] as const) {
      let at = b.x0 + 2;
      for (let tries = 0; tries < 10 && at < b.x1 - 8; tries++) {
        const model = hash(4414 + k, tries + (turn === 2 ? 0 : 50)) < 0.75 ? "townhouse" : "house";
        const [w, d] = footAt(model, turn);
        if (at + w > b.x1 - 1) break;
        const ok = put(model, at + w / 2, fixed + inward * (d / 2 + 2.5), turn, 0.8);
        if (ok && MAILBOX.has(model))
          put("mailbox", at + w / 2 + w / 2 - 1, fixed + inward * 1.2, turn, 0);
        at += ok ? w + 1.2 : 3;
        void along;
      }
    }
    for (let i = 0; i < 3; i++) put("tree-oak", b.x0 + 12 + i * 20, b.cz, 0, 0.6);
    if (hash(4415, k) < 0.5) put("car-sedan", b.x1 - 8, b.cz + 4, 1, 0.5);
  };

/**
 * Stand models on the terrain outside a street grid (the metro's park and roadsides): at the
 * lowest of nine points under the footprint, refused on rough or wet ground, on a road, or
 * over something placed by the same call site.
 */
function terrainPut(ctx: Context, out: Placement[], poi: string) {
  const taken: Array<[number, number, number, number]> = [];
  return (
    model: string,
    x: number,
    z: number,
    turn: Placement["turn"],
    { rough = 1.5, gap = 1.5, road = 3, lift = 0 } = {},
  ) => {
    const [w, d] = footAt(model, turn);
    const x0 = x - w / 2 - gap,
      x1 = x + w / 2 + gap,
      z0 = z - d / 2 - gap,
      z1 = z + d / 2 + gap;
    if (taken.some(([a, b, c, e]) => x0 < c && x1 > a && z0 < e && z1 > b)) return false;
    if (
      road >= 0 &&
      roadDistance(ctx.meta, x, z, Math.max(w, d) / 2 + road + 10) < Math.max(w, d) / 2 + road
    )
      return false;
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i <= 2; i++)
      for (let j = 0; j <= 2; j++) {
        const px = x - w / 2 + (w * i) / 2,
          pz = z - d / 2 + (d * j) / 2;
        const h = ctx.heightAt(px, pz);
        if (underwater(ctx.meta, px, pz, h)) return false;
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    if (high - low > rough) return false;
    taken.push([x0, z0, x1, z1]);
    out.push({ model, x: +x.toFixed(2), y: +(low + lift).toFixed(2), z: +z.toFixed(2), turn, poi });
    return true;
  };
}

/**
 * Downtown's west gateway (2026-11-14): the north-south road past the city's west side is its
 * approach from the prison and the north, so it gets what an approach road has: a motel with
 * its sign, a diner, a car dealer's showroom and lot, billboards facing the traffic, highway
 * lamps; on the flat side toward the city (the ground climbs to the west). (The road west of
 * the grid only: Downtown's own west street runs parallel 70 m east.)
 */
function westGateway(out: Placement[], ctx: Context) {
  const put = terrainPut(ctx, out, "downtown-gateway");
  // The road's points between the river and the south (the north-south road west of the grid).
  const pts: Array<[number, number]> = [];
  for (const road of ctx.meta.roads)
    for (const [x, z] of road.points) if (x > 780 && x < 935 && z > 60 && z < 900) pts.push([x, z]);
  pts.sort((a, b) => a[1] - b[1]);
  if (pts.length < 4) return;
  /** The road's x at z (nearest point), and its heading there. */
  const at = (z: number) => {
    let best = pts[0]!;
    for (const p of pts) if (Math.abs(p[1] - z) < Math.abs(best[1] - z)) best = p;
    return best;
  };
  const lots: Array<{ z: number; build: (x: number, z: number, side: 1 | -1) => void }> = [
    {
      z: 160,
      build: (x, z, s) => {
        put("billboard-tall", x + s * 16, z, s > 0 ? 3 : 1, { rough: 1.4 });
      },
    },
    {
      z: 330,
      build: (x, z, s) => {
        // A motel: the block, its sign by the road, cars at the doors.
        if (put("roadside-motel", x + s * 30, z, s > 0 ? 3 : 1, { rough: 2 })) {
          put("motel-sign", x + s * 11, z - 18, s > 0 ? 3 : 1, { rough: 2 });
          for (let i = 0; i < 3; i++)
            put("car-sedan", x + s * 16, z - 8 + i * 6, 0, { rough: 1.5 });
        }
      },
    },
    {
      z: 470,
      build: (x, z, s) => {
        put("rural-diner", x + s * 22, z, s > 0 ? 3 : 1, { rough: 1.5 });
        put("car-pickup", x + s * 12, z + 12, 0, { rough: 1.5 });
        put("car-sedan", x + s * 12, z - 12, 0, { rough: 1.5 });
      },
    },
    {
      z: 600,
      build: (x, z, s) => {
        // A car dealer's lot: rows of cars for sale under lot lights, the showroom behind.
        put("car-showroom", x + s * 44, z, s > 0 ? 3 : 1, { rough: 1.2 });
        for (let r = 0; r < 3; r++)
          for (let i = 0; i < 5; i++) {
            const m = ["car-sedan", "sports-car", "car-pickup", "car-sedan", "cadillac"][
              (r + i) % 5
            ]!;
            put(m, x + s * (14 + r * 7), z - 16 + i * 6.5, 1, { rough: 1.2, gap: 0.6 });
          }
        put("lot-light", x + s * 12, z - 24, 0, { rough: 2 });
        put("lot-light", x + s * 12, z + 24, 0, { rough: 2 });
      },
    },
    {
      z: 760,
      build: (x, z, s) => {
        put("billboard-tall", x + s * 16, z, s > 0 ? 3 : 1, { rough: 1.4 });
        put("billboard", x - s * 14, z + 30, s > 0 ? 1 : 3, { rough: 1.4 });
      },
    },
  ];
  for (const lot of lots) {
    const [x, z] = at(lot.z);
    // The side toward the city (east) where it is flat, else the other.
    const east = Math.abs(ctx.heightAt(x + 30, z) - ctx.heightAt(x, z)) < 3;
    lot.build(x, z, east ? 1 : -1);
  }
  // Highway lamps along the approach.
  for (let z = 120; z < 860; z += 55) {
    const [x] = at(z);
    // (Never on a road crossing the approach: one stood in a side road's carriageway, its foot
    // a metre under the asphalt, 2026-11-18 road audit.)
    put("highway-lamp", x + 7.5, z, 3, { rough: 3, road: 0, gap: 0.5 });
  }
}

/**
 * La Shopping (G7; Southgate, 2026-11-14, rebuilt 2026-11-29; owner: "remove big white emty
 * building and the sketch 3D houses and build a big shopping center instead with multible floors
 * and roof-top, garage and some other buildings outside and rename south-gate to La shopping"):
 * Downtown's shopping district on the flat ground south of the core, its streets continuing
 * Downtown's across the green belt. The mall on the middle block, its main front to the plaza on
 * the block toward Downtown; its garage on the block west of it, where the school stood; city
 * buildings round them (art/blender/br/towns/designs_lashopping.py) in place of the sketch
 * houses, strip malls and sheds; the park, the playing field, the courts, the gas station and the
 * car wash as they were.
 */
function southgate(poi: Poi, out: Placement[], ctx: Context) {
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [
        "ls-shops-red",
        "ls-office",
        "ls-shops-teal",
        "ls-boutique-hotel",
        "ls-corner-cafe",
        "ls-residences",
      ],
      homes: [
        "ls-townhouses",
        "ls-residences",
        "ls-clinic",
        "ls-shops-teal",
        "ls-townhouses",
        "ls-shops-red",
      ],
      edge: ["ls-townhouses", "ls-corner-cafe", "ls-clinic"],
      city: true,
    },
    877,
    [],
    [
      { near: [0, -4], build: laShoppingMall },
      { near: [-140, -4], build: laShoppingGarage },
      { near: [0, -92], build: laShoppingPlaza },
      { near: [140, -4], build: laShoppingPark },
      { near: [0, 86], build: playingField },
      { near: [-280, -94], build: laShoppingGas },
      { near: [140, 86], build: courtsAndSkatepark },
      { near: [-281, 0], build: carWashLot },
    ],
  );
}

/**
 * The park east of the mall: the town park's playground, picnic tables and trees, benches and
 * lamps, without its downloaded western church (owner, 2026-11-29: the sketch buildings round
 * the shopping centre replaced).
 */
const laShoppingPark: Feature["build"] = (b, put) => {
  put("playground", b.cx + 14, b.cz - 4, 0, 1);
  put("gazebo", b.cx - 14, b.cz + 14, 0, 1);
  for (const [dx, dz] of [
    [6, 16],
    [12, 20],
    [-4, 24],
    [22, 12],
  ] as const)
    put("picnic-table", b.cx + dx, b.cz + dz, 0, 0.6);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    put("orchard-tree", b.cx + Math.cos(a) * 30, b.cz + Math.sin(a) * 24, 0, 0.5);
  }
  for (const [dx, dz, t] of [
    [-18, -14, 0],
    [-8, -14, 0],
    [2, -20, 0],
  ] as const)
    put("bench-modern", b.cx + dx, b.cz + dz, t, 0.4);
  for (const [dx, dz] of [
    [-22, -20],
    [24, -20],
  ] as const)
    put("city-lamp", b.cx + dx, b.cz + dz, 0, 0.3);
  put("trash-can", b.cx + 2, b.cz + 10, 0, 0.3);
  put("trash-can", b.cx - 24, b.cz + 6, 0, 0.3);
};

/** La Shopping's filling station: the forecourt, and a corner café as its shop (in place of the
 * downloaded rural store). */
const laShoppingGas: Feature["build"] = (b, put) => {
  put("gas-forecourt", b.x0 + 16, b.z0 + 14, 0, 1);
  put("ls-corner-cafe", b.x0 + 16, b.z0 + 36, 2, 1);
  put("car-pickup", b.x0 + 10, b.z0 + 12, 1, 0.3);
  put("car-sedan", b.x0 + 22, b.z0 + 16, 1, 0.3);
  put("transformer-kiosk", b.x0 + 34, b.z0 + 40, 0, 0.5);
};

/** La Shopping's mall (art/blender/br/towns/mall.py), its main front (−z) to the plaza. */
const laShoppingMall: Feature["build"] = (b, put) => {
  put("la-shopping-mall", b.cx, b.cz, 2, 0);
  // A lamp at each corner of the block (the mall fills the rest of it).
  for (const [x, z] of [
    [b.x0 + 1.5, b.z0 + 1.5],
    [b.x1 - 1.5, b.z0 + 1.5],
    [b.x0 + 1.5, b.z1 - 1.5],
    [b.x1 - 1.5, b.z1 - 1.5],
  ] as const)
    put("city-lamp", x, z, 0, 0.1);
};

/** La Shopping's garage on the block west of the mall, city buildings on the rest of it. */
const laShoppingGarage: Feature["build"] = (b, put) => {
  const gx = b.x1 - 32;
  if (!put("la-shopping-garage", gx, b.cz, 2, 1)) return;
  // Cars in about three bays in five on every level: the row of 3 m bays along the garage's
  // −z wall (its x −22 … 22, z −19.35 … −14.35, mall.py; turned half round with it), nose in
  // or tail in, on the ground (0.3 m) and the three decks (3.2 m apart).
  const cars = [
    "pc-sedan-white",
    "pc-hatchback-red",
    "pc-suv",
    "pc-wagon-silver",
    "pc-compact-beige",
    "pc-sedan-navy",
    "pc-minivan",
    "pc-coupe-black",
    "pc-hatchback-grey",
    "pc-sedan-maroon",
    "pc-pickup-white",
  ];
  let car = 0;
  for (let level = 0; level < 4; level++)
    for (let i = 0; i < 15; i++) {
      if ((i * 7 + level * 3) % 5 < 2) continue;
      const lx = -20.5 + 3 * i;
      put(cars[car++ % cars.length]!, gx - lx, b.cz + 16.85, car % 2 ? 1 : 3, 0, 0.3 + 3.2 * level);
    }
  // Jersey barriers with their fences either side of the ramps' foot (the garage's west end).
  for (const dz of [-14, -10, 10, 14]) put("ls-jersey-fence", gx - 33.5, b.cz + dz, 1, 0.2);
  put("ls-billboard", gx - 36, b.z0 + 4, 0, 0.5);
  // The rest of the block: offices, flats and a café facing the streets.
  const west: Array<[string, number, number, Placement["turn"]]> = [
    ["ls-office", b.x0 + 10, b.z0 + 9, 2],
    ["ls-residences", b.x0 + 10, b.z1 - 9, 0],
    ["ls-corner-cafe", b.x0 + 28, b.z0 + 8, 2],
    ["ls-shops-teal", b.x0 + 29, b.z1 - 8, 0],
    ["ls-clinic", b.x0 + 9, b.cz, 3],
  ];
  for (const [m, x, z, t] of west) put(m, x, z, t, 1);
};

/**
 * La Shopping's plaza across the street from the mall's main doors (the burger joint's block):
 * a palm court round a bandstand in the middle with benches, planters and a drinking fountain;
 * food trucks along the far street with crowd barriers for their queues, market carts and
 * stalls along the west, café tables under parasols on the east, lamps and oaks, billboards on
 * two corners, concrete blocks and bollards keeping cars off it (the owner's downloads: the food
 * truck, the street shop's cart, the billboard, the concrete block, the bollard, the crowd
 * barrier). The spots are laid out by hand, clear of each other (block 125 × 76 m): the models
 * this block shares with other towns are set down as placed (a lift of a millimetre, past the
 * clear-space test, which counts a model it has no footprint for as 10 × 10 m).
 */
const laShoppingPlaza: Feature["build"] = (b, put) => {
  const { cx, cz } = b;
  const at = (model: string, x: number, z: number, turn: Placement["turn"] = 0) =>
    put(model, cx + x, cz + z, turn, 0, 0.001);
  // The palm court: a bandstand, four palms, four benches facing in, planters, a fountain.
  at("gazebo", 0, 0);
  for (const [x, z] of [
    [-7, -7],
    [7, -7],
    [-7, 7],
    [7, 7],
  ] as const)
    at("bay-palm-2", x, z);
  for (const [x, z, t] of [
    [-12, 0, 1],
    [12, 0, 3],
    [0, -12, 2],
    [0, 12, 0],
  ] as const) {
    at("bench-modern", x, z, t);
    at("bay-planter", x * 1.5, z * 1.5);
  }
  at("fountain", -4, 16);
  at("city-bin", -5, 9);
  at("city-bin", 5, -9);
  // Food trucks along the far street, facing in, a pair of crowd barriers before each.
  for (const x of [-30, -12, 12, 30]) {
    put("ls-food-truck", cx + x, b.z0 + 6, 0, 1);
    put("ls-crowd-barrier", cx + x - 2.6, b.z0 + 12.5, 0, 0.1);
    put("ls-crowd-barrier", cx + x + 2.6, b.z0 + 12.5, 0, 0.1);
  }
  // Market carts and stalls along the west.
  for (const z of [-18, -6, 6, 18]) put("ls-street-shop", b.x0 + 8, cz + z, 1, 0.8);
  for (const z of [-12, 0, 12]) at(z ? "market-stall" : "market-stall-b", b.x0 + 16 - cx, z, 1);
  // Café tables under parasols on the east side.
  for (const x of [0, 6, 12])
    for (const z of [-12, -4, 4, 12]) {
      at("bistro-table", b.x1 - 30 + x - cx, z);
      at("parasol", b.x1 - 30 + x - cx, z);
    }
  for (const [x, z] of [
    [-20, -14],
    [20, -14],
    [-20, 14],
    [20, 14],
  ] as const) {
    at("city-lamp", x, z);
    at("tree-oak", x * 1.4, z * 1.3);
  }
  // Billboards on the plaza's street corners, concrete blocks and bollards along its streets.
  put("ls-billboard", b.x0 + 4, b.z0 + 4, 0, 0.5);
  put("ls-billboard", b.x1 - 4, b.z1 - 4, 2, 0.5);
  for (let x = b.x0 + 12; x < b.x1 - 10; x += 3.5) put("ls-bollard", x, b.z1 - 0.8, 0, 0.1);
  for (const x of [b.x0 + 2, b.x0 + 4.2, b.x1 - 2, b.x1 - 4.2])
    put("ls-concrete-block", x, b.z0 + 1.2, 0, 0.1);
  put("bay-bike-stand", cx - 8, b.z1 - 3, 0, 0.3);
};

/** A car wash and its cafe on a suburban corner, cars queueing at its gate (the lot's +z side). */
const carWashLot: Feature["build"] = (b, put) => {
  if (!put("car-wash", b.cx, b.cz - 6, 0, 1)) return;
  put("car-sedan", b.cx + 0.5, b.cz + 22, 0, 0.3);
  put("car-pickup", b.cx + 0.5, b.cz + 29, 0, 0.3);
  put("lot-light", b.cx - 6, b.cz + 22, 0, 0.3);
};

/** A suburb's sports block: a skatepark (ramps, wedges, rails) and two tennis courts. */
const courtsAndSkatepark: Feature["build"] = (b, put) => {
  const sx = b.cx - 26;
  put("skate-ramp", sx - 13, b.cz, 1, 0.5);
  put("skate-ramp", sx + 13, b.cz, 3, 0.5);
  put("skate-wedge", sx, b.cz - 13, 0, 0.5);
  put("skate-wedge", sx, b.cz + 13, 2, 0.5);
  put("skate-rail", sx - 4, b.cz - 3, 0, 0.3);
  put("skate-rail", sx + 4, b.cz + 3, 0, 0.3);
  put("bench-park", sx - 6, b.cz + 22, 0, 0.3);
  put("bench-park", sx + 6, b.cz + 22, 0, 0.3);
  put("city-lamp", sx - 12, b.cz + 20, 0, 0.3);
  put("city-lamp", sx + 12, b.cz - 20, 0, 0.3);
  put("tennis-court", b.cx + 18, b.cz, 0, 0.5);
  put("tennis-court", b.cx + 45, b.cz, 0, 0.5);
};

/** A town playing field: a pitch with its lines and goals, bleachers along one side, a hut. */
const playingField: Feature["build"] = (b, put) => {
  put("pitch-lines", b.cx, b.cz, 0, 0, 0.045);
  put("goal", b.cx - 52.5 - 1.3, b.cz, 1, 0);
  put("goal", b.cx + 52.5 + 1.3, b.cz, 3, 0);
  // Bleachers behind each goal and the score hut beside one, clear of the pitch.
  put("bleacher", b.cx - 60, b.cz - 9, 1, 0.3);
  put("bleacher", b.cx + 60, b.cz + 9, 3, 0.3);
  put("score-hut", b.cx + 60, b.cz - 10, 1, 0.3);
};

/**
 * East Yards (H6, 2026-11-14): the city's light industry on the east road, cut into the foot
 * of the hill: warehouses, a container yard, works, and the substation the power line from the
 * Old Dam feeds (countryside LINES), with the water tower over it.
 */
function eastYards(poi: Poi, out: Placement[], ctx: Context) {
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [
        "ind-warehouse-1",
        "ind-warehouse-3",
        "ind-loadbay",
        "ind-warehouse-4",
        "factory-hall",
      ],
      homes: ["ind-warehouse-5", "ind-loadbay", "ind-office-trailer", "ind-warehouse-1"],
      edge: ["ind-office-trailer", "rural-quonset", "shed"],
    },
    931,
    [],
    [
      { near: [57, 70], build: utilities },
      { near: [-63, 70], build: containerYard },
      { near: [57, -70], build: worksYard },
      { near: [-63, -70], build: truckStop },
    ],
  );
}

/** A city substation and its water tower: transformers in rows behind a fence, kiosks. */
const utilities: Feature["build"] = (b, put) => {
  put("ind-substation", b.cx - 20, b.cz - 14, 0, 1);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++) put("transformer", b.cx + i * 9, b.cz - 20 + j * 9, 0, 0.5);
  put("transformer-kiosk", b.cx + 30, b.cz - 6, 0, 0.5);
  put("water-tower", b.cx - 24, b.cz + 22, 0, 1);
  for (let k = -5; k <= 5; k++) put("chainlink", b.cx + 10 + k * 4.2, b.z1 - 4, 0, 0);
  put("box-truck", b.cx + 24, b.cz + 22, 1, 0.5);
};

/**
 * Riverside Park (2026-11-14): Downtown's park between the riverside drive and the river. A
 * promenade along the bank (lamps, benches), a pier with rowboats, courts, a playground, a
 * pavilion, picnic tables, a car park by the drive; trees come with the lawn (land cover).
 */
function riversidePark(poi: Poi, out: Placement[], ctx: Context) {
  const put = terrainPut(ctx, out, poi.id);
  // The bank: for each x, walking north from the drive, the last dry ground.
  for (let x = 950; x <= 1450; x += 30) {
    let z = -60;
    while (z > -260 && ctx.heightAt(x, z - 4) > 1.2) z -= 4;
    if (z <= -260) continue;
    const k = Math.round(x / 30);
    put("city-lamp", x, z + 5, 0, { rough: 2, gap: 0.3 });
    if (k % 2 === 0) put("bench-park", x + 6, z + 7, 0, { rough: 1, gap: 0.3 });
    if (k % 5 === 0) put("trash-can", x - 6, z + 7, 0, { rough: 1, gap: 0.3 });
  }
  // The pier (the river is at sea level): out from the bank into the channel, a rowboat by it.
  for (const px of [1250, 1220, 1280]) {
    let wz = -60;
    while (wz > -420 && ctx.heightAt(px, wz) >= 0.3) wz -= 2;
    if (wz > -420 && seaPier(out, ctx, px, wz - 14, 0, 1, 0)) break;
  }
  // Courts, playground, pavilion and the glasshouse on the flatter lawn below the drive.
  put("conservatory", 1135, -100, 0, { rough: 1.0 });
  put("playground", 1080, -90, 0, { rough: 1.5 });
  put("swings", 1100, -100, 0, { rough: 1.5 });
  put("gazebo", 1180, -95, 0, { rough: 1.5 });
  for (const [x, z] of [
    [1160, -80],
    [1200, -80],
    [1170, -112],
    [1205, -110],
  ] as const)
    put("picnic-table", x, z, 0, { rough: 1.2, gap: 0.5 });
  for (const [x, t] of [
    [1320, 1],
    [1340, 3],
  ] as const)
    put("basketball-hoop", x, -95, t, { rough: 1.2, gap: 0.5 });
  put("tennis-court", 1381, -98, 0, { rough: 1.2 });
  put("tennis-court", 1409, -98, 0, { rough: 1.2 });
  put("porta-potty", 1260, -80, 0, { rough: 1.5 });
  put("porta-potty", 1262, -80, 0, { rough: 1.5 });
  put("coffee-cart", 1290, -70, 0, { rough: 1.5 });
  // The car park by the drive.
  for (let i = 0; i < 6; i++)
    put(i % 3 ? "car-sedan" : "car-pickup", 1010 + i * 3.4, -68, 0, { rough: 1.2, gap: 0.3 });
  put("lot-light", 1000, -64, 0, { rough: 2 });
}

/**
 * The Arena District (D8, owner 2026-11-14: "re build it to a big arena with floors/levels …
 * like a verdansk stadium area but better", "build city around the arena", "ensure, enterble
 * buildings/levels/stairs"). On the coastal plain's street grid (build_world.py TOWNS
 * "stadium"): the arena (art/blender/br/build_arena.mjs: two bowls, concourses on three levels,
 * the rooms, corner stair towers, the roof catwalk) on the middle block, furnished from its plan
 * (arena-plan.json) with the owner's downloads; its forecourt (gates, queues, ticket offices,
 * food carts, the police line); city blocks round it, two residential towers, a parking block,
 * a plaza and the bus station; the railway station across the coast road (RAILWAYS line C).
 */
function arenaDistrict(poi: Poi, out: Placement[], ctx: Context) {
  const y0 = poi.padHeight ?? 0;
  arenaStation(out, ctx);
  const arena: Feature["build"] = (b, put) => {
    if (!put("arena", b.cx, b.cz, 0, 0)) return;
    const cx = b.cx,
      cz = b.cz;
    /** Inside the arena (model space, turn 0 = world axes), no overlap test. */
    const at = (model: string, mx: number, my: number, mz: number, turn: Placement["turn"] = 0) =>
      out.push({
        model,
        x: +(cx + mx).toFixed(2),
        y: +(y0 + my).toFixed(2),
        z: +(cz + mz).toFixed(2),
        turn,
        poi: poi.id,
      });
    furnishArena(at);
    // The forecourt round it: the gates' queues and checks, ticket offices, carts, lamps.
    const [fx, fz] = arenaPlan.facade as [number, number];
    for (const [side, dir] of [
      ["+z", 1],
      ["-z", -1],
    ] as const) {
      const z = cz + dir * (fz + 7);
      put("ticket-office", cx - 14, z, dir > 0 ? 0 : 2, 0.5);
      put("ticket-office", cx + 14, z, dir > 0 ? 0 : 2, 0.5);
      for (let k = -2; k <= 2; k++) put("crowd-barrier", cx + k * 3.7, z + dir * 6, 0, 0.1);
      put("police-barrier", cx - 11, z + dir * 11, 0, 0.1);
      put("police-barrier", cx + 11, z + dir * 11, 0, 0.1);
      put(
        side === "+z" ? "hotdog-cart" : "coffee-cart",
        cx - 30,
        z + dir * 4,
        dir > 0 ? 0 : 2,
        0.4,
      );
      put(
        side === "+z" ? "coffee-cart" : "hotdog-cart",
        cx + 30,
        z + dir * 4,
        dir > 0 ? 0 : 2,
        0.4,
      );
    }
    for (const [side, dir] of [
      ["+x", 1],
      ["-x", -1],
    ] as const) {
      const x = cx + dir * (fx + 7);
      put("ticket-office", x, cz - 14, dir > 0 ? 1 : 3, 0.5);
      put("ticket-office", x, cz + 14, dir > 0 ? 1 : 3, 0.5);
      for (let k = -2; k <= 2; k++) put("crowd-barrier", x + dir * 6, cz + k * 3.7, 1, 0.1);
      put(side === "+x" ? "tram-shelter" : "kiosk", x + dir * 10, cz + 26, dir > 0 ? 1 : 3, 0.4);
    }
    // Lamps and bins round the forecourt, birches at the corners.
    for (let k = 0; k < 12; k++) {
      const t = (k + 0.5) / 12;
      const x = -fx - 9 + t * 2 * (fx + 9);
      put("city-lamp", cx + x, cz - fz - 14, 0, 0.2);
      put("city-lamp", cx + x, cz + fz + 14, 0, 0.2);
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        put("tree-birch", cx + sx * (fx + 10), cz + sz * (fz + 10), 0, 0.3);
        put("city-bin", cx + sx * (fx + 6), cz + sz * (fz + 16), 0, 0.2);
        put("bench-modern", cx + sx * (fx - 20), cz + sz * (fz + 17), 0, 0.3);
      }
  };
  /** A block of parking: two covered decks, cars, the lot's lights. */
  const parking: Feature["build"] = (b, put) => {
    put("parking-deck", b.cx - 14, b.cz, 0, 1);
    put("parking-deck", b.cx + 14, b.cz, 0, 1);
    for (let k = 0; k < 6; k++)
      put(k % 2 ? "car-sedan" : "taxi", b.x0 + 6 + k * 5, b.z1 - 6, 0, 0.5);
    put("lot-light", b.cx, b.z0 + 4, 0, 0.3);
  };
  const tower =
    (floors: number, roof: "condo-roof-a" | "condo-roof-b"): Feature["build"] =>
    (b, put) => {
      if (!put("condo-lobby", b.cx, b.cz, 0, 4)) return;
      out.pop();
      condoTower(poi.id, out, b.cx, y0, b.cz, floors, roof);
      for (const [dx, dz] of [
        [-17, -17],
        [17, -17],
        [-17, 17],
        [17, 17],
      ] as const)
        put("city-lamp", b.cx + dx, b.cz + dz, 0, 0.2);
      put("bench-modern", b.cx - 6, b.cz + 18, 0, 0.3);
      put("city-bin", b.cx, b.cz + 18.5, 0, 0.2);
    };
  gridTown(
    poi,
    out,
    ctx,
    {
      core: [
        "apartment",
        "brick-shop",
        "bauhaus-block",
        "brick-shop",
        "strip-mall",
        "townhouse",
        "rural-diner",
        "apartment",
      ],
      homes: ["townhouse", "brick-shop", "apartment", "house"],
      edge: ["townhouse", "house", "garage"],
    },
    811,
    [],
    [
      { near: [0, 0], build: arena },
      // Two residential towers on the north side (over the coast road: the district's skyline),
      // the plaza between them, the parking block and the police block on the south side.
      { near: [-240, -145], build: tower(13, "condo-roof-a") },
      { near: [250, -145], build: tower(10, "condo-roof-b") },
      { near: [-160, -145], build: cityPlaza },
      { near: [165, 137], build: parking },
      { near: [-240, 137], build: policeBlock },
      // The rest: full city blocks.
      ...[-325, -240, -160, 165, 250].flatMap((dx) =>
        [-145, 0, 137].map((dz) => ({
          near: [dx, dz] as [number, number],
          build: cityBlock(2400 + dx * 7 + dz),
        })),
      ),
    ],
  );
}

/**
 * The Arena District's station (build_station.mjs) at the west end of railway line C, across the
 * coast road from the district, on its level strip (build_world.py STATION_RECT): the platform
 * along the track's south side, the station building behind it facing the road, four coaches
 * and a locomotive at the platform, the signal box, benches, the taxi rank and the bus stop.
 */
const ARENA_STATION = { x: -1820, trackZ: 2335 } as const;
function arenaStation(out: Placement[], ctx: Context) {
  const { x, trackZ } = ARENA_STATION;
  const ground = ctx.heightAt(x, trackZ + 6);
  const push = (model: string, px: number, py: number, pz: number, turn: Placement["turn"]) =>
    out.push({
      model,
      x: +px.toFixed(2),
      y: +py.toFixed(2),
      z: +pz.toFixed(2),
      turn,
      // (On the railway bed, not the district's pad: its own level strip.)
      poi: "rail",
    });
  const platformZ = trackZ + 1.8 + 3.1;
  push("station-platform", x, ground, platformZ, 0);
  push("rail-station", x, ground, platformZ + 3.1 + 7, 0);
  // The train at the platform: coaches end to end, the locomotive at the east end.
  const rail = ctx.heightAt(x, trackZ) - 0.12 + RAIL_TOP;
  for (const [model, cx] of [
    ["passenger-car", x - 45],
    ["passenger-car", x - 24],
    ["passenger-car", x - 3],
    ["passenger-car", x + 18],
    ["diesel-loco", x + 37],
  ] as const)
    push(model, cx, rail, trackZ, 1);
  // Benches on the platform (facing the track), lamps along its back.
  for (let bx = x - 50; bx <= x + 50; bx += 12.5)
    push("platform-bench", bx, ground + 0.8, platformZ + 1.2, 2);
  // The signal box north of the line at the platform's east end; the forecourt on the road side.
  push("signal-box", x + 80, ctx.heightAt(x + 80, trackZ - 14), trackZ - 14, 2);
  const front = platformZ + 3.1 + 14 + 3;
  push("tram-shelter", x - 18, ctx.heightAt(x - 18, front + 3), front + 3, 0);
  for (let k = 0; k < 4; k++)
    push("taxi", x + 6 + k * 3.4, ctx.heightAt(x + 6 + k * 3.4, front + 2), front + 2, 1);
  for (const lx of [-24, -8, 8, 24])
    push("city-lamp", x + lx, ctx.heightAt(x + lx, front), front, 0);
}

/** Props in the arena's rooms, escalators, pitch and catwalk (arena-plan.json). */
function furnishArena(
  at: (model: string, mx: number, my: number, mz: number, turn?: Placement["turn"]) => void,
) {
  const plan = arenaPlan as unknown as {
    rooms: Array<{
      kind: string;
      side: "+z" | "-z" | "+x" | "-x";
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      y: number;
    }>;
    escalators: Array<{ x: number; z: number; up: number }>;
    pitch: [number, number];
    catwalk: [number, number, number];
    floors: number[];
  };
  for (const r of plan.rooms) {
    const alongX = r.side === "+z" || r.side === "-z";
    const out = r.side[0] === "+" ? 1 : -1;
    // `u` along the room's front, `v` from the front (corridor side) to the back (facade).
    const u0 = alongX ? r.x0 : r.z0,
      u1 = alongX ? r.x1 : r.z1;
    const vFront = alongX ? (out > 0 ? r.z0 : r.z1) : out > 0 ? r.x0 : r.x1;
    const depth = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    const P = (u: number, v: number): [number, number] =>
      alongX ? [u, vFront + out * v] : [vFront + out * v, u];
    // Facing the room's front (into the corridor) from the back wall: turn per side.
    const faceFront: Placement["turn"] =
      r.side === "+z" ? 2 : r.side === "-z" ? 0 : r.side === "+x" ? 3 : 1;
    const faceBack = ((faceFront + 2) % 4) as Placement["turn"];
    const along: Placement["turn"] = alongX ? 1 : 0;
    const put = (model: string, u: number, v: number, turn: Placement["turn"]) => {
      const [x, z] = P(u, v);
      at(model, x, r.y, z, turn);
    };
    const row = (
      model: string,
      v: number,
      step: number,
      turn: Placement["turn"],
      pad = 1.2,
      max = 8,
    ) => {
      let n = 0;
      for (let u = u0 + pad; u <= u1 - pad && n < max; u += step, n++) put(model, u, v, turn);
    };
    const back = depth - 0.7;
    switch (r.kind) {
      case "lockers-home":
      case "lockers-away":
        row("locker-bank", back, 1.6, faceFront, 1.4);
        row("changing-bench", depth / 2, 3, along, 2.5);
        put("projector-screen", u0 + 1.2, depth / 2, faceFront);
        put("soccer-ball", (u0 + u1) / 2 + 1, depth / 2 + 1.2, 0);
        break;
      case "showers":
        row("toilet-stall", back - 0.6, 2.6, faceFront, 1.6);
        row("wash-basin", 1.0, 1.4, faceBack, 3);
        break;
      case "toilets":
        row("toilet-stall", back - 0.6, 2.6, faceFront, 1.6, 4);
        row("urinal", depth / 2 - 1, 1.1, faceBack, 2.4, 5);
        put("wash-basin", u0 + 1, 1.2, along);
        put("hand-dryer", u1 - 1, 1.2, along);
        break;
      case "gym":
        row("gym-rig", back - 0.6, 3.2, faceFront, 2);
        put("weight-set", (u0 + u1) / 2, depth / 2, faceFront);
        put("treadmill", u0 + 2, depth / 2 - 1, along);
        break;
      case "tactics":
        put("projector-screen", (u0 + u1) / 2, back, faceFront);
        row("bistro-table", depth / 2, 3, 0, 2.5);
        row("bistro-chair", depth / 2 - 1, 3, faceBack, 2.5);
        break;
      case "kiosk":
      case "bar":
        row("drinks-fridge", back, 1.0, faceFront, 1.5, r.kind === "bar" ? 5 : 3);
        put("popcorn-machine", u0 + 1.5, back - 1.2, faceFront);
        if (r.kind === "bar") put("pub-counter", (u0 + u1) / 2, depth / 2, faceFront);
        break;
      case "first-aid":
        put("hosp-bed", u0 + 2, back - 1, faceFront);
        put("hosp-bed", u1 - 2, back - 1, faceFront);
        put("med-cabinet", (u0 + u1) / 2, back, faceFront);
        break;
      case "security":
      case "ticket":
      case "office":
        put("computer-desk", (u0 + u1) / 2, depth / 2, faceFront);
        put("metal-cabinet", u0 + 1, back, faceFront);
        put("office-chair", (u0 + u1) / 2, depth / 2 + 1, faceFront);
        break;
      case "store":
      case "staff":
        row("locker-tall", back, 1.0, faceFront, 1.2);
        put("pallets", (u0 + u1) / 2, depth / 2, 0);
        break;
      case "shop":
        row("ss-clothes-rack", depth / 2, 3, along, 2);
        put("ss-shelf", u0 + 2, back, faceFront);
        break;
      case "lounge":
        row("sofa-modern", back - 0.6, 4.5, faceFront, 2.5);
        row("bistro-table", depth / 2, 4, 0, 3);
        put("lux-tv", (u0 + u1) / 2, back, faceFront);
        break;
      case "press":
        row("desk-set", depth / 2, 3, faceBack, 2);
        put("projector-screen", (u0 + u1) / 2, back, faceFront);
        break;
      case "studio":
        put("computer-desk", (u0 + u1) / 2, depth / 2, faceFront);
        put("pa-speaker", u0 + 1.5, back, faceFront);
        put("lux-tv", u1 - 1.5, back, faceFront);
        break;
    }
  }
  // Escalators (the arena model's invisible steps under them): rising toward +x is turn 3.
  for (const e of plan.escalators) at("escalator", e.x, 0, e.z, e.up > 0 ? 3 : 1);
  // The pitch: its lines, the goals, a ball on the spot.
  at("pitch-lines", 0, 0.045, 0);
  at("goal", -52.5 - 1.3, 0, 0, 1);
  at("goal", 52.5 + 1.3, 0, 0, 3);
  at("soccer-ball", 0, 0.045, 0);
}

/**
 * Forgotten Ruins (owner, 2026-11-17: "big neighborhood location … that have alot of
 * deadspace/gras area … forgotten ruins … tropical forest … look like the prefered image",
 * "a very realistic jungle/maya location with fun buildings/tunnels", "amazon enviroment",
 * "nästan lika stor som downtown"): a Maya city lost in the rainforest
 * (art/br/forgotten_ruins.py shaped its ground, art/blender/br/build_ruins.mjs built its
 * buildings). Round the paved plaza: the great pyramid to the north facing it, the palace and
 * its tower to the west, a temple to the east, the ball court and the acropolis (its tunnels)
 * to the south before the escarpment and the cenote; an arch where the west causeway comes in.
 * Out in the jungle: fallen temples, a scanned pyramid, broken walls, an expedition's camp, the
 * giant kapok; everywhere the undergrowth (the owner's downloads): palms, monstera, ferns,
 * bamboo, vines on the ruins, fallen trunks and mossy rocks.
 */
function forgottenRuins(poi: Poi, out: Placement[], ctx: Context) {
  const R = poi.radius;
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, R + 40);
  const at = (lx: number, lz: number) => [poi.x + lx, poi.z + lz] as [number, number];
  /** The first spot near (lx, lz) (within `reach` m) where the model fits. */
  const near = (
    model: string,
    lx: number,
    lz: number,
    turn: Placement["turn"],
    reach = 12,
    opts: { margin?: number; flat?: number; sink?: number } = { margin: 2, flat: 3 },
  ) => {
    const [cx, cz] = at(lx, lz);
    return firstSpot(
      put,
      model,
      turn,
      spotsIn(cx - reach, cz - reach, cx + reach, cz + reach, 2, [cx, cz]),
      opts,
    );
  };
  // The plaza's monuments (the ground is flat there: placed exactly).
  near("ruin-pyramid", 0, -72, 0, 6);
  near("ruin-palace", -78, -8, 1, 8);
  near("ruin-tower", -84, 38, 1, 8);
  near("ruin-temple-a", 80, -14, 3, 8);
  near("ruin-ballcourt", 18, 70, 1, 8);
  near("ruin-acropolis", -62, 118, 2, 14, { margin: 2, flat: 4 });
  near("ruin-arch", -128, -30, 1, 10, { margin: 1, flat: 3 });
  // The great temple (owner, 2026-11-17: "one major big temple with various levels and fun to
  // be inside and explore"): north of the pyramid, its south gate to the plaza.
  near("ruin-great-temple", 0, -205, 0, 6, { margin: 2, flat: 2 });
  // The plaza's paving: 20 m squares wherever no building stands (statues and stelae stand on
  // it, so it is set down directly, under the placer's overlap test).
  const big = out.filter((p) => p.poi === poi.id && p.model.startsWith("ruin-"));
  for (let i = -5; i < 5; i++)
    for (let j = -5; j < 5; j++) {
      const lx = i * 20 + 10,
        lz = j * 20 + 10;
      if (Math.hypot(lx, lz) > 96) continue;
      const [x, z] = at(lx, lz);
      if (
        big.some((p) => {
          const [w, d] = footAt(p.model, p.turn);
          return Math.abs(p.x - x) < w / 2 + 10 && Math.abs(p.z - z) < d / 2 + 10;
        })
      )
        continue;
      if (Math.abs(ctx.heightAt(x, z) - poi.padHeight!) > 0.3) continue;
      out.push({ model: "ruin-paving", x, y: poi.padHeight!, z, turn: 0, poi: poi.id });
    }
  // The centre: an altar, the god, stelae in a row before the pyramid's stair.
  near("calendar-stone", 0, 4, 2, 4);
  near("aztec-god", 0, -38, 0, 4);
  // Statues round the plaza (the owner's downloads), facing its middle.
  for (const [m, lx, lz, turn] of [
    ["stone-statue", -52, -34, 1],
    ["maya-head", 54, 44, 3],
    ["maize-god", -30, -48, 0],
    ["jaguar-statue", 30, -48, 0],
    ["croc-statue", 58, -40, 3],
    ["jaguar-statue", -58, 46, 1],
    ["honduran-statue", -24, 60, 2],
    ["stone-statue", 24, 60, 2],
    ["maya-statue-big", 70, 22, 3],
    ["stela-copan", -66, -50, 1],
    ["stela-tikal", 92, -50, 3],
    ["stela-tikal", -46, 70, 2],
    ["aztec-effigy", 46, 70, 2],
    ["tribal-pillar", -96, -52, 1],
    ["tribal-pillar", 100, 46, 3],
    ["column-torch", -8, -40, 0],
    ["column-torch", 8, -40, 0],
    ["brazier", 70, -30, 3],
    ["brazier", 70, 2, 3],
  ] as const)
    near(m, lx, lz, turn as Placement["turn"], 5, { margin: 0.8, flat: 1.5 });
  // Standing pillars by the palace.
  for (const lz of [-40, 24]) near("pillar-ruin", -58, lz, 1, 4, { margin: 0.5, flat: 1.5 });
  for (const [lx, lz] of [
    [-22, -30],
    [22, -30],
    [-40, 18],
    [40, 18],
    [-14, 34],
    [14, 34],
  ] as Array<[number, number]>)
    near("ruin-stela", lx, lz, lz < 0 ? 0 : 2, 3);
  // Out in the jungle: fallen temples, the scanned pyramid, another temple.
  near("ruin-temple-b", 205, -150, 3, 20);
  near("ruin-temple-b", -235, 150, 1, 20);
  near("ruin-temple-a", -215, -175, 1, 20);
  near("kukulcan", 250, 120, 3, 40, { margin: 3, flat: 3.5 });
  near("ruin-temple-b", 150, 285, 2, 25);
  near("stone-foundation", -120, -230, 0, 20, { margin: 2, flat: 3 });
  near("stone-foundation", 230, 300, 1, 20, { margin: 2, flat: 3 });
  near("stone-foundation", -320, 230, 2, 20, { margin: 2, flat: 3 });
  // Giant tree roots on rock, east and west.
  near("root-rock", 160, 40, 1, 14, { margin: 1, flat: 4 });
  near("root-rock", -150, 90, 2, 14, { margin: 1, flat: 4 });
  // Mossy boulders fallen from the escarpment (south, along the cliff's foot).
  for (const [k, lx] of [-140, -90, -40, 60, 110, 160].entries())
    near(k % 2 ? "mossy-rock-b" : "mossy-rock-c", lx, 186, (k & 3) as Placement["turn"], 10, {
      margin: 1,
      flat: 3,
    });
  // The expedition's camp by the east causeway: tents, crates, a generator, lights.
  const camp = at(150, -70);
  for (const [m, lx, lz, turn] of [
    ["jungle-tent", 0, 0, 1],
    ["tent-canvas", 0, 9, 1],
    ["army-tent", 13, -7, 0],
    ["gen-diesel", 12, 10, 0],
    ["crates-barrels", 7, 15, 0],
    ["wooden-boxes", -6, -8, 1],
    ["military-crate", 4, 18, 1],
    ["wooden-crate", 9, 18, 0],
    ["wooden-crate", 10, 17.2, 1],
    ["banana-plant", -8, -2, 0],
    ["oil-lantern", 3, 4, 0],
    ["campfire", 6, 3, 0],
    ["old-chest", -3, 5, 1],
    ["willys-jeep", -10, 14, 2],
  ] as const)
    firstSpot(
      put,
      m,
      turn as Placement["turn"],
      spotsIn(camp[0] + lx - 5, camp[1] + lz - 5, camp[0] + lx + 5, camp[1] + lz + 5, 1.5, [
        camp[0] + lx,
        camp[1] + lz,
      ]),
      { margin: 0.6, flat: 1.2 },
    );
  // Stilt houses with rusted roofs (the owner's pick, 2026-11-17), enterable (rusty_house.mjs).
  // Owner, 2026-11-18: "this house needs better placement in the ruins": they stood out past the
  // town in the open jungle, three of them outside the location, one on a 1.9 m slope. Now each
  // belongs to something: the expedition's quarters behind its camp, a house on the cenote's bank
  // looking over the water, and two on the town's edge facing the great temple and the palace.
  // Turn 3 fronts the porch west, 1 east; the stairs are on the house's right.
  for (const [lx, lz, t] of [
    [176, -92, 3],
    [50, 160, 3],
    [128, -205, 3],
    [-200, 30, 1],
  ] as const)
    near("rusty-house", lx, lz, t as Placement["turn"], 32, { margin: 2.5, flat: 0.4, sink: 0.1 });
  // Inside: skulls by the pyramid's sarcophagus and in the great temple's crypt, vases in its
  // courts; red banners on the great temple's gates.
  const inPlace = (
    model: string,
    base: Placement,
    lx: number,
    ly: number,
    lz: number,
    turn = 0,
  ) => {
    const [dx, dz] = turnXZ(lx, lz, base.turn);
    out.push({
      model,
      x: +(base.x + dx).toFixed(2),
      y: +(base.y + ly).toFixed(2),
      z: +(base.z + dz).toFixed(2),
      turn: ((base.turn + turn) & 3) as Placement["turn"],
      poi: poi.id,
    });
  };
  const pyramid = out.find((p) => p.model === "ruin-pyramid" && p.poi === poi.id);
  if (pyramid) {
    inPlace("skull-pile", pyramid, 2.4, 0.04, 2.4);
    inPlace("treasure-chest", pyramid, 1.8, 6.44, -11.5);
    // Vines down the lowest tier's sides.
    for (const [lx, lz, t] of [
      [18.4, -8, 1],
      [-18.4, 6, 3],
      [10, -18.4, 2],
    ] as const)
      inPlace(
        lx > 0 && t === 1 ? "vines-hanging" : t === 3 ? "vine-branch" : "vine-branch-b",
        pyramid,
        lx,
        -0.4,
        lz,
        t,
      );
  }
  const great = out.find((p) => p.model === "ruin-great-temple" && p.poi === poi.id);
  if (great) {
    inPlace("skull-pile", great, 2.4, 2.44, -2.4);
    inPlace("skull-pile", great, -2.6, 2.44, 2.2, 1);
    for (const [lx, ly, lz] of [
      [-28, 0.03, 26],
      [27, 0.03, -27],
      [-12, 2.4, 13],
    ] as const)
      inPlace("ancient-vase", great, lx, ly, lz);
    // A rope bridge over the outer gallery's fallen roof (its ends on the roof either side).
    inPlace("rope-bridge", great, 34, 5.0 - 0.26, -16);
    // A chest in the tower's lookout room.
    inPlace("treasure-chest", great, -1.6, 13.24, -1.8);
    // Vines down the outer walls, two on each side (hung from the wall's top).
    for (let s = 0; s < 4; s++)
      for (const [k2, u] of [-14, 18].entries()) {
        const [lx, lz] =
          s === 0 ? [u, 36.7] : s === 1 ? [36.7, -u] : s === 2 ? [-u, -36.7] : [-36.7, u];
        inPlace(
          ["vines-hanging", "vine-branch", "vine-branch-b"][(s + k2) % 3]!,
          great,
          lx,
          1.0,
          lz,
          s,
        );
      }
    // Big ferns in its courts.
    for (const [lx, lz, ly] of [
      [-26, 30, 0.03],
      [26, 28, 0.03],
      [-28, -29, 0.03],
      [29, -24, 0.03],
      [-10, -14, 2.4],
      [13, -12, 2.4],
    ] as const)
      inPlace("fern-big", great, lx, ly, lz);
    // Banners: two on the outer face of each gate tower, 4 m up.
    for (let s = 0; s < 4; s++)
      for (const u of [-4.2, 4.2]) {
        const [lx, lz] =
          s === 0 ? [u, 39.1] : s === 1 ? [39.1, -u] : s === 2 ? [-u, -39.1] : [-39.1, u];
        inPlace("red-banner", great, lx, 4.2, lz, s === 0 ? 0 : s === 1 ? 1 : s === 2 ? 2 : 3);
      }
  }
  // Burning torches (owner, 2026-11-17: "faklor … på dom olika templen", "som sitter på walls
  // inne i templet"): the owner's wall torches (their wall at −z, `back` behind their middle)
  // on the walls of every tunnel, chamber, gallery and room, the head ~2 m up (lower in the
  // tunnels, under their vaults); torch columns at the gates, braziers on the tops. The fire is
  // drawn by torch-flames.ts.
  const BACK: Record<string, number> = {
    "torch-medieval": 0.182,
    "torch-holder": 0.175,
    "torch-rusty": 0.149,
  };
  let torchModel = "torch-medieval";
  /** A torch on the wall at (lx, ly, lz) facing `turn` (its room side): its head ~0.4 m over ly. */
  const torch = (base: Placement, lx: number, ly: number, lz: number, turn: number) => {
    const [fx, fz] = turnXZ(0, BACK[torchModel]!, turn);
    inPlace(torchModel, base, lx + fx, ly - 0.25, lz + fz, turn);
  };
  if (pyramid) {
    // The tunnel through the base, the burial chamber, the upper room, the temple on top.
    for (const [lx, lz, t] of [
      [-12, -0.9, 0],
      [12, -0.9, 0],
      [-8, 0.9, 2],
      [8, 0.9, 2],
    ] as const)
      torch(pyramid, lx, 1.4, lz, t);
    for (const lx of [-2.5, 2.5]) {
      torch(pyramid, lx, 1.5, -4, 0);
      torch(pyramid, lx, 1.5, 4, 2);
      torch(pyramid, lx * 0.96, 19.2 + 1.5, -3.8, 0);
      inPlace("brazier", pyramid, lx * 2.08, 19.2, 4.8);
    }
    torch(pyramid, -3, 6.44 + 1.4, -12.5, 1);
    torch(pyramid, 3, 6.44 + 1.4, -12.5, 3);
  }
  if (great) {
    // Side frames as build_ruins.mjs's `side()`: u along the side, w outward.
    const sideAt = (u: number, w: number, s: number) => turnXZ(u, w, s);
    for (let s = 0; s < 4; s++) {
      const inward = (s + 2) & 3,
        alongU = (s + 1) & 3,
        backU = (s + 3) & 3;
      // The outer gallery (between its windows; not where its roof has fallen, side 1, u 8–24).
      for (const u of [-27, -15, 15, 27]) {
        if (s === 1 && u >= 8 && u <= 24) continue;
        const [lx, lz] = sideAt(u, 35.4, s);
        torch(great, lx, 1.45, lz, inward);
      }
      // The inner gallery on its terrace.
      for (const u of [-12.5, 12.5]) {
        const [lx, lz] = sideAt(u, 20.4, s);
        torch(great, lx, 2.4 + 1.45, lz, inward);
      }
      // The outer gate tower's side rooms, on their end walls.
      const [ax, az] = sideAt(-6.2, 36.8, s);
      torch(great, ax, 1.45, az, alongU);
      const [bx, bz] = sideAt(6.2, 36.8, s);
      torch(great, bx, 1.45, bz, backU);
      // Torch columns either side of the outer gate.
      for (const u of [-3.6, 3.6]) {
        const [lx, lz] = sideAt(u, 40.6, s);
        inPlace("column-torch", great, lx, 0, lz, s);
      }
    }
    // The crypt and the tunnels in to it.
    for (const lx of [-2.5, 2.5]) {
      torch(great, lx, 2.4 + 1.45, -4, 0);
      torch(great, lx, 2.4 + 1.45, 4, 2);
    }
    torch(great, 8, 2.4 + 1.2, -0.8, 0);
    torch(great, -8, 2.4 + 1.2, 0.8, 2);
    // The tower's chamber and its lookout room.
    const CY = 7.2;
    for (const [lx, lz, t] of [
      [3.5, 2.2, 3],
      [3.5, -2.2, 3],
      [2.3, -3.5, 0],
      [-1.5, -3.5, 0],
    ] as const)
      torch(great, lx, CY + 1.5, lz, t);
    torch(great, 2.9, CY + 6 + 1.1, -1.6, 3);
    torch(great, -2.9, CY + 6 + 1.1, -1.6, 1);
    // Braziers on the platform's top, either side of its stairs north and south.
    for (const s of [0, 2])
      for (const u of [-3.2, 3.2]) {
        const [lx, lz] = sideAt(u, 6.2, s);
        inPlace("brazier", great, lx, CY, lz);
      }
  }
  const palace = out.find((p) => p.model === "ruin-palace" && p.poi === poi.id);
  if (palace) {
    torchModel = "torch-holder";
    // Its five rooms (on their back walls), the gallery's back wall between the doors, the
    // upper gallery; torch columns at the foot of its stair.
    const rw = (2 * (24 - 0.8) - 4 * 0.9) / 5;
    for (let i = 0; i < 5; i++) {
      const x0 = -24 + 0.8 + i * (rw + 0.9);
      torch(palace, x0 + rw / 2, 2.4 + 1.45, -8.2, 0);
      if (i > 0) torch(palace, x0 - 0.45, 2.4 + 1.45, 1.4, 0);
    }
    for (const lx of [-6, 2, 10]) torch(palace, lx, 7.7 + 1.4, -8.2, 0);
    for (const lx of [-9.2, 9.2]) inPlace("column-torch", palace, lx, 0, 13.6);
  }
  const tower = out.find((p) => p.model === "ruin-tower" && p.poi === poi.id);
  if (tower)
    // A torch a storey, on the wall opposite its stair.
    for (let s = 0; s < 4; s++)
      torch(tower, s % 2 ? -3.5 : 3.5, s * 3.3 + 1.45, s % 2 ? 2.4 : -2.4, s % 2 ? 1 : 3);
  const acropolis = out.find((p) => p.model === "ruin-acropolis" && p.poi === poi.id);
  torchModel = "torch-rusty";
  if (acropolis)
    // Its tunnels, the chambers where they meet, the tomb gallery.
    for (const [lx, ly, lz, t] of [
      [-18, 1.4, -0.9, 0],
      [5, 1.4, -0.9, 0],
      [-5, 1.4, 0.9, 2],
      [18, 1.4, 0.9, 2],
      [-15, 1.5, 2, 1],
      [-15, 1.5, -2, 1],
      [15, 1.5, 2, 3],
      [-12.9, 1.4, 10, 1],
      [-11.1, 1.4, -10, 3],
      [11.1, 1.4, -7, 1],
      [18, 1.3, -13.5, 3],
    ] as const)
      torch(acropolis, lx, ly, lz, t);
  // The last of the owner's downloads (2026-11-17): Chac Mool on the pyramid's top before the
  // temple's door and on the great temple's platform before the tower; skeletons in the burial
  // chamber, the crypt, the tunnels and the tomb gallery; standing torches down the north avenue
  // to the great temple; the ladders at the dig by the camp; a canoe drawn up by the cenote.
  if (pyramid) {
    inPlace("chac-mool", pyramid, 0, 19.2, 4.7);
    inPlace("skeleton", pyramid, -2.6, 0.04, 0);
    inPlace("skeleton", pyramid, 14, 0.04, 0.2, 1);
  }
  if (great) {
    inPlace("chac-mool", great, 0, 7.2, -6.3, 2);
    inPlace("skeleton", great, 0.4, 2.44, -2.3, 1);
  }
  if (acropolis) inPlace("skeleton", acropolis, 15.4, 0.04, -13.5, 1);
  for (let lz = -98; lz >= -174; lz -= 19)
    for (const lx of [-5.5, 5.5]) near("torch-stake", lx, lz, 0, 2, { margin: 0.2, flat: 1 });
  for (const [m, lx, lz] of [
    ["torch-stake", -3, -3],
    ["torch-stake", 9, 7],
    ["old-ladder", -4, -14],
  ] as const)
    firstSpot(
      put,
      m,
      0,
      spotsIn(camp[0] + lx - 4, camp[1] + lz - 4, camp[0] + lx + 4, camp[1] + lz + 4, 1, [
        camp[0] + lx,
        camp[1] + lz,
      ]),
      { margin: 0.3, flat: 1.2 },
    );
  // The cenote's lilies (on the water, at its level).
  const cenote = ctx.meta.waterBodies.find((w) => w.id === "ruins-cenote");
  if (cenote) {
    const cx = (cenote.bounds[0] + cenote.bounds[2]) / 2,
      cz = (cenote.bounds[1] + cenote.bounds[3]) / 2;
    for (const [m, dx, dz, t] of [
      ["lotus", -5, 2, 0],
      ["lotus", 6, -4, 1],
      ["lotus", -3, -5, 0],
      ["lotus", 4, 5, 2],
      ["lotus", 1, 7, 3],
      ["lotus", -7, -2, 1],
      ["lily-pad", -2, 3, 0],
      ["lily-pad", 5, 1, 1],
      ["lily-pad", -6, -6, 2],
      ["lily-pad", 2, -7, 3],
      ["lily-pad", 8, 5, 0],
    ] as const)
      out.push({
        model: m,
        x: cx + dx,
        y: cenote.level,
        z: cz + dz,
        turn: t as Placement["turn"],
        poi: "shore",
      });
    // A canoe drawn up on its bank (the first dry, level spot out from the water).
    firstSpot(put, "canoe", 1, spotsIn(cx - 18, cz - 18, cx + 18, cz + 18, 1.5, [cx, cz]), {
      margin: 0.5,
      flat: 0.8,
    });
  }
  // The temple town (owner, 2026-11-17: "should be like a ruins temple town not just 1-3 small
  // single temples"): a square street round the plaza's monuments, houses either side facing
  // it (arcaded houses, stone houses, shrines), and shrines along the causeways.
  const Q = 166;
  const TOWN = [
    "ruin-arcade-a",
    "ruin-house-a",
    "ruin-shrine",
    "ruin-arcade-c",
    "ruin-house-b",
    "ruin-arcade-b",
    "ruin-house-a",
    "ruin-arcade-c",
    "ruin-house-b",
  ];
  let n = 0;
  for (const [row, off] of [
    [0, -19],
    [1, 19],
  ] as const)
    for (let side = 0; side < 4; side++)
      for (let a = -Q + 12; a <= Q - 12; a += 26) {
        const m = TOWN[(n++ * 7 + row * 3 + side) % TOWN.length]!;
        // Avenues kept open: north to the great temple's gate, and where the causeways come in.
        if (side === 2 ? Math.abs(a) < 50 : Math.abs(a) < 14) continue;
        const d = Q + off;
        // Side 0 south (+z), 1 east (+x), 2 north (−z), 3 west (−x); the inner row faces out to
        // the street, the outer row in.
        const [lx, lz] =
          side === 0 ? [a, d] : side === 1 ? [d, -a] : side === 2 ? [-a, -d] : [-d, a];
        const out_ = (side === 0 ? 0 : side === 1 ? 1 : side === 2 ? 2 : 3) as Placement["turn"];
        const turn = (row === 0 ? out_ : (out_ + 2) & 3) as Placement["turn"];
        near(m, lx, lz, turn, 6, { margin: 2, flat: 2 });
      }
  for (const [lx, lz, t] of [
    [-60, -255, 1],
    [60, -255, 3],
    [-215, -70, 1],
    [215, -40, 3],
    [-40, 250, 0],
    [200, 140, 3],
  ] as const)
    near("ruin-shrine", lx, lz, t as Placement["turn"], 10, { margin: 2, flat: 2 });
  // Trees of their own among the town and the plaza's clearing (the vegetation leaves it
  // open): tall palms and broadleaves, fan and coconut palms, banana groves by the houses; the
  // cypresses by the cenote; shrines with offerings, carved pillars down the avenue north.
  const TREES = ["palm-tall", "tall-tree", "coconut-palm", "palm-fan", "banana-grove", "palm-tall"];
  for (let k = 0; k < 70; k++) {
    const a = hash(k, 7401) * Math.PI * 2,
      d = 60 + hash(k, 7402) * 170;
    const [x, z] = at(Math.cos(a) * d, Math.sin(a) * d);
    put(TREES[k % TREES.length]!, x, z, (k & 3) as Placement["turn"], { margin: 1, flat: 1.2 });
  }
  for (const [lx, lz] of [
    [-12, 150],
    [32, 152],
    [-30, 186],
    [48, 182],
  ] as Array<[number, number]>)
    near("bald-cypress", lx, lz, 0, 8, { margin: 1, flat: 2 });
  for (const [lx, lz, t] of [
    [-170, -150, 1],
    [175, 220, 2],
    [-240, 40, 1],
  ] as const)
    near("aztec-shrine", lx, lz, t as Placement["turn"], 15, { margin: 1.5, flat: 2 });
  for (const lz of [-110, -126, -142, -158])
    for (const lx of [-9, 9]) near("aztec-pillar", lx, lz, 0, 3, { margin: 0.4, flat: 1.5 });
  // Heavier plants, a few each: short palms, palm clumps, tropical plants, banana plants.
  for (let k = 0; k < 60; k++) {
    const a = hash(k, 7501) * Math.PI * 2,
      d = 130 + hash(k, 7502) * (R - 140);
    const [x, z] = at(Math.cos(a) * d, Math.sin(a) * d);
    put(
      ["palm-short", "palm-clump", "tropical-plant", "banana-plant"][k % 4]!,
      x,
      z,
      (k & 3) as Placement["turn"],
      {
        margin: 0.5,
        flat: 0.8,
      },
    );
  }
  // Broken walls: round the plaza and out through the jungle.
  const walls = ["ruin-wall-long", "ruin-wall-short", "ruin-wall-corner"];
  for (let k = 0; k < 46; k++) {
    const a = hash(k, 7101) * Math.PI * 2,
      d = 118 + hash(k, 7102) * (R - 130);
    const [x, z] = at(Math.cos(a) * d, Math.sin(a) * d);
    put(walls[k % 3]!, x, z, ((k * 3) & 3) as Placement["turn"], { margin: 1.5, flat: 1.4 });
  }
  // Rocks, roots, logs and stumps on the forest floor.
  const floor = [
    "mossy-rock-b",
    "mossy-rock-c",
    "mossy-stones",
    "rainforest-log",
    "rainforest-log-b",
    "dead-trunk",
    "jungle-stump",
    "mangrove-roots",
    "ruined-temple-prop",
    "rubble-pile",
    "rubble-pile",
    "jungle-rock-a",
    "jungle-rock-b",
    "mossy-stones-b",
    "mossy-stones-c",
  ];
  for (let k = 0; k < 150; k++) {
    const a = hash(k, 7201) * Math.PI * 2,
      d = 105 + hash(k, 7202) * (R - 100);
    const [x, z] = at(Math.cos(a) * d, Math.sin(a) * d);
    put(floor[k % floor.length]!, x, z, ((k * 7) & 3) as Placement["turn"], {
      margin: 1,
      flat: 1.6,
    });
  }
  // The undergrowth: a jittered 6 m grid over the jungle (thinner in the plaza's clearing, none
  // on its paving or the causeways), each spot a plant picked by the noise of where it is so
  // they grow in patches: palms and bamboo, monstera and elephant ears, ferns and grass. Several
  // thousand plants: tested against a grid of what stands here (the placer's list is linear).
  const PATCHES: string[][] = [
    ["monstera-a", "alocasia", "alocasia", "fern-sword", "jungle-fan-plant"],
    ["elephant-ear", "jungle-tall-plant", "fern-cluster", "pink-plant", "monstera-a"],
    ["palm-small", "fern-tall", "palm-small", "jungle-bulb-plant", "elephant-ear"],
    ["bamboo-clump", "bamboo-clump", "fern-beech", "jungle-thistle", "jungle-fern"],
    ["palm-small", "grass-tall", "fern-sword", "jungle-fern", "fern-cluster"],
    ["fern-grass", "big-bush", "palm-young-a", "fern-small", "bush-round"],
    ["palm-young-b", "bounce-cap", "fern-grass", "monstera-a", "big-bush"],
  ];
  const CELL = 16;
  const cellKey = (x: number, z: number) =>
    (Math.floor(x / CELL) + 1024) * 4096 + Math.floor(z / CELL) + 1024;
  const standing = new Map<number, Array<[number, number, number, number]>>();
  for (const p of out) {
    if (Math.abs(p.x - poi.x) > R + 120 || Math.abs(p.z - poi.z) > R + 120) continue;
    const [w, d] = footAt(p.model, p.turn);
    const b: [number, number, number, number] = [
      p.x - w / 2,
      p.z - d / 2,
      p.x + w / 2,
      p.z + d / 2,
    ];
    for (let x = Math.floor(b[0] / CELL); x <= Math.floor(b[2] / CELL); x++)
      for (let z = Math.floor(b[1] / CELL); z <= Math.floor(b[3] / CELL); z++) {
        const k = (x + 1024) * 4096 + z + 1024;
        let list = standing.get(k);
        if (!list) standing.set(k, (list = []));
        list.push(b);
      }
  }
  const step = 6;
  for (let gx = -R - 60; gx <= R + 60; gx += step)
    for (let gz = -R - 60; gz <= R + 60; gz += step) {
      const lx = gx + (hash(gx, gz + 7301) - 0.5) * step,
        lz = gz + (hash(gx + 7302, gz) - 0.5) * step;
      const dist = Math.hypot(lx, lz);
      if (dist > R + 40) continue;
      const [x, z] = at(lx, lz);
      const jungle = ctx.coverAt(x, z) === 4;
      if (!jungle && hash(gx + 7303, gz) > (dist < 140 ? 0.12 : 0.3)) continue;
      if (jungle && hash(gx + 7304, gz) > 0.6) continue;
      const patch =
        PATCHES[
          Math.floor(hash(Math.floor(lx / 40), Math.floor(lz / 40) + 7305) * PATCHES.length)
        ]!;
      const m = patch[Math.floor(hash(gx + 7306, gz) * patch.length)]!;
      const turn = (Math.floor(hash(gx, gz + 7307) * 4) & 3) as Placement["turn"];
      const [w, d] = footAt(m, turn);
      const r = Math.max(w, d) / 2 + 0.2;
      if (
        (standing.get(cellKey(x, z)) ?? []).some(
          (b) => x + r > b[0] && x - r < b[2] && z + r > b[1] && z - r < b[3],
        )
      )
        continue;
      // It grows from the ground where it stands (the lowest point under it), on gentle ground,
      // off the water, the roads and the runway.
      const hs = [
        [0, 0],
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => ctx.heightAt(x + (sx! * w) / 2, z + (sz! * d) / 2));
      const low = Math.min(...hs);
      if (Math.max(...hs) - low > 0.8 || underwater(ctx.meta, x, z, low)) continue;
      if (roadDistance(ctx.meta, x, z) < 4.6 + r || onRunway(ctx.meta, x, z, r + 60)) continue;
      out.push({
        model: m,
        x: +x.toFixed(2),
        y: +low.toFixed(2),
        z: +z.toFixed(2),
        turn,
        poi: "countryside",
      });
    }
}

/**
 * The Old Fortress (owner, 2026-11-17: "An old stone fortress with towers, battlements,
 * underground chambers, and a central courtyard. Multiple ways to breach the walls", "Build this
 * complex fortress, large one. mutlible floors,tunnels,secret paths"): its buildings where
 * fortress-plan.ts puts them, on the ledge old_fortress.py levelled at the POI's pad height, then
 * the owner's downloads through them (the keep's throne room, hall, library and armoury, the
 * great hall, the barracks, the guard rooms, the dungeon, the vault and the cellars, the smithy
 * and stables, cannons and ballistae on the roofs, flags) and burning torches along every tunnel,
 * vault, cellar and room (torch-flames.ts draws the fire). Outside: the siege the walls held off
 * (siege towers, a catapult, a ballista, a battering ram) on the ledge, the outer gate tower and
 * carts at the bridgehead.
 */
function oldFortress(poi: Poi, out: Placement[], _ctx: Context) {
  type Frame = readonly [x: number, y: number, z: number, turn: number];
  const P = poi.padHeight!;
  /** A model at fortress coordinates (x east, z south, y up from the ledge). */
  const at = (model: string, x: number, y: number, z: number, turn = 0) =>
    out.push({
      model,
      x: +(poi.x + x).toFixed(2),
      y: +(P + y).toFixed(2),
      z: +(poi.z + z).toFixed(2),
      turn: (turn & 3) as Placement["turn"],
      poi: poi.id,
    });
  for (const [model, x, y, z, turn] of FORTRESS) at(model, x, y, z, turn);
  /** A model at (lx, ly, lz) in a building's own frame, turned `turn` in it. */
  const rel = (f: Frame, model: string, lx: number, ly: number, lz: number, turn = 0) => {
    const [dx, dz] = turnXZ(lx, lz, f[3]);
    at(model, f[0] + dx, f[1] + ly, f[2] + dz, f[3] + turn);
  };
  const frames = (model: string): Frame[] =>
    FORTRESS.filter((p) => p[0] === model).map(([, x, y, z, t]) => [x, y, z, t] as const);
  const BASE: Frame = [0, 0, 0, 0];
  const [KEEP] = frames("fort-keep"),
    [HALL] = frames("fort-hall"),
    [BARRACKS] = frames("fort-barracks"),
    [CHAPEL] = frames("fort-chapel"),
    [GATE] = frames("fort-gatehouse"),
    [SALLY] = frames("fort-tower-sally");
  /** Burning wall torches: (lx, ly, lz) on the wall's face, facing `turn` (into the room), the
   *  torch's head ~0.4 m over ly. Their wall is at −z, `back` behind their middle. */
  const BACK = 0.182;
  const torch = (f: Frame, lx: number, ly: number, lz: number, turn: number) => {
    const [fx, fz] = turnXZ(0, BACK, turn);
    rel(f, "torch-medieval", lx + fx, ly - 0.25, lz + fz, turn);
  };
  /** World turn → the turn in a frame. */
  const facing = (f: Frame, world: number) => (world - f[3]) & 3;

  // ---- The towers.
  for (const [i, f] of frames("fort-tower-round").entries()) {
    const north = f[2] < 0;
    torch(f, -6.8, 11.5, 0, 1);
    rel(f, "cove-barrel", -3.5, 10, 3.5);
    rel(f, "old-chest-b", 2, 16, 4, 2);
    rel(f, i % 2 ? "cannon" : "mortar", -2.5, 28, 2, facing(f, north ? 2 : 0));
    rel(f, i % 2 ? "castle-flag-blue" : "castle-flag-red", 2.5, 28, 2.5);
  }
  for (const f of frames("fort-tower-square")) {
    torch(f, -4.5, 11.5, 0, 1);
    rel(f, "cove-barrel", -3.6, 10, 3.6);
    rel(f, "cove-barrel", -2.7, 10, 3.8);
    // Outward: the tower's own +z (it stands astride the wall, its door to the courtyard).
    rel(f, "ballista", 0, 28, -3, 0);
  }
  torch(SALLY!, -4.5, 11.5, 0, 1);
  rel(SALLY!, "cannon", 0, 28, -3, 0);

  // ---- The gatehouse (its front, +z, to the north).
  const G = GATE!;
  rel(G, "tavern-table", 6.5, 10, -7, 1);
  rel(G, "tavern-stool", 5.6, 10, -7.6);
  rel(G, "tavern-stool", 7.4, 10, -6.4);
  rel(G, "weapon-rack-b", 4.23, 10, -10, 1);
  torch(G, 3.6, 11.5, -4, 1);
  rel(G, "cauldron", -2, 16, -6);
  rel(G, "cove-barrel", -11.5, 16, -11.5);
  rel(G, "cove-barrel", -10.6, 16, -11.6);
  torch(G, -6, 17.5, -12.5, 0);
  torch(G, 4, 17.5, -12.5, 0);
  rel(G, "old-chest-b", -10, 22, -11.9);
  rel(G, "spear-rack", -6, 22, -12.2);
  torch(G, 0, 23.5, -12.5, 0);
  rel(G, "cannon-b", 0, 28, 3.2, 1);
  rel(G, "mortar", -8, 28, -6);
  rel(G, "cannonballs", -11, 28, -6);
  rel(G, "castle-flag-red", -10, 28, -10);
  for (const x of [-2.42, 2.42]) rel(G, "gargoyle", x, 29.8, 6.0);
  // Banners on its courtyard face, over the guard room's door.
  for (const x of [-6, 6]) rel(G, "red-banner", x, 15.6, -14.09, 2);

  // ---- The keep (34 × 28 m, storeys at 0, 6, 12, 18, the roof at 24).
  const K = KEEP!;
  // Ground floor: the throne room.
  rel(K, "kings-throne", -10, 0, 0, 1);
  for (const z of [-6, 6]) rel(K, "chandelier-ring", 0, 3.63, z);
  for (const z of [-4.5, 4.5]) torch(K, -15, 1.5, z, 1);
  for (const z of [-8, 9]) torch(K, 15, 1.5, z, 3);
  for (const x of [-8, 8]) {
    torch(K, x, 1.5, -12, 0);
    torch(K, x, 1.5, 12, 2);
  }
  for (const x of [-4.2, 4.2]) rel(K, "knight-statue", x, 0, -15, 2);
  rel(K, "hanging-banner", 0, 4.7, -14.12, 2);
  // The hall: tables and benches, the hearth's cauldron, shields.
  for (const x of [-3, 3])
    for (const z of [-5, 5]) {
      rel(K, "tavern-table", x, 6, z);
      rel(K, "tavern-bench", x, 6, z - 1);
      rel(K, "tavern-bench", x, 6, z + 1);
    }
  rel(K, "cauldron", -12.4, 6, 0);
  rel(K, "chandelier-ring", 0, 9.63, 0);
  for (const x of [-7.5, 0, 7.5]) rel(K, "crusader-shield", x, 7.6, 11.84, 2);
  for (const x of [-7.5, 0]) rel(K, "heater-shield", x, 7.6, -11.84);
  torch(K, 15, 7.5, -8, 3);
  for (const z of [-4.5, 4.5]) torch(K, -15, 7.5, z, 1);
  // The chambers: the library (west), a study (east).
  for (const z of [-9.8, 9.8]) rel(K, "bookshelves", -14.63, 12, z, 1);
  for (const x of [-7.5, -2.5]) rel(K, "bookshelf", x, 12, -11.67);
  rel(K, "tavern-table", -7, 12, 2, 1);
  rel(K, "tavern-stool", -6.2, 12, 1.2);
  rel(K, "tavern-stool", -7.8, 12, 2.8);
  rel(K, "lantern-iron", -7, 12.92, 2);
  rel(K, "old-chest-b", 6, 12, -11.1);
  rel(K, "medieval-chest-b", 9, 12, -11.4);
  rel(K, "tavern-table", 6, 12, 6);
  rel(K, "tavern-stool", 5, 12, 5.1);
  rel(K, "tavern-stool", 7, 12, 6.9);
  for (const z of [-3.5, 3.5]) torch(K, -15, 13.5, z, 1);
  torch(K, 15, 13.5, -8, 3);
  // The top storey: the armoury.
  rel(K, "weapon-rack", -9, 18, -11.5);
  rel(K, "weapon-rack-b", -4, 18, -11.3);
  for (const x of [-9, -4]) rel(K, "spear-rack", x, 18, 11.68, 2);
  for (const z of [-4, 4]) rel(K, "heater-shield", -14.84, 19.6, z, 1);
  rel(K, "old-chest-b", -13.5, 18, 0, 1);
  rel(K, "cove-barrel", 5, 18, -11);
  rel(K, "cove-barrel", 6.2, 18, -11.2);
  rel(K, "cannonballs", 8, 18, 10);
  torch(K, 15, 19.5, -8, 3);
  for (const z of [-3.5, 3.5]) torch(K, -15, 19.5, z, 1);
  // The roof.
  rel(K, "cannon-b", -6, 24, -10, 1);
  rel(K, "cannon", -6, 24, 10);
  rel(K, "ballista", 6, 24, -10, 2);
  rel(K, "cannonballs", -9, 24, -11.5);
  rel(K, "castle-flag-red", -12, 24, -9.5);
  rel(K, "castle-flag-blue", 12, 24, 9.5);

  // ---- The great hall (against the west wall; its doors and windows to +x, the courtyard).
  const H = HALL!;
  rel(H, "throne", 1.5, 0.3, 21.6, 2);
  for (const x of [-2, 1.5])
    for (const z of [-15, -9, -3]) {
      rel(H, "tavern-table", x, 0, z, 1);
      rel(H, "tavern-bench", x - 0.9, 0, z, 1);
      rel(H, "tavern-bench", x + 0.9, 0, z, 1);
    }
  rel(H, "cauldron", 0, 0, -20.9);
  for (const z of [-12, 0, 12]) rel(H, "chandelier-ring", 0, 6, z);
  for (const z of [-15, 0]) rel(H, "crusader-shield", 6.89, 1.8, z, 3);
  rel(H, "heater-shield", 6.89, 1.8, 15, 3);
  for (const z of [-14, 0, 9]) torch(H, -7.05, 1.5, z, 1);
  for (const z of [-6, 6]) torch(H, -7.05, 6, z, 1);
  for (const z of [-6.5, 6.5]) torch(H, 7.05, 1.5, z, 3);

  // ---- The barracks (against the east wall; doors to −x).
  const R = BARRACKS!;
  rel(R, "tavern-table", 3, 0, -13, 1);
  rel(R, "tavern-stool", 2.2, 0, -13.5);
  rel(R, "tavern-stool", 3.8, 0, -12.5);
  rel(R, "weapon-rack-b", 6.62, 0, -15.5, 3);
  rel(R, "weapon-rack", 6.81, 0, -4.5, 3);
  rel(R, "spear-rack", 6.95, 0, -0.5, 3);
  rel(R, "tavern-table", 3, 0, 7, 1);
  rel(R, "tavern-stool", 2.2, 0, 6.4);
  rel(R, "tavern-stool", 3.8, 0, 7.6);
  rel(R, "cove-barrel", 6.5, 0, 16.3);
  rel(R, "cove-barrel", 5.6, 0, 16.4);
  rel(R, "old-chest-b", 3, 0, 16.4, 2);
  for (const z of [-7, 8]) torch(R, 7.25, 1.5, z, 3);
  torch(R, 0, 1.5, -17, 0);
  rel(R, "tavern-table", 2, 5, -13, 1);
  for (const z of [-5, 6]) rel(R, "heater-shield", 7.09, 6.6, z, 3);
  for (const z of [-12, 12]) torch(R, 7.25, 6.5, z, 3);
  rel(R, "ballista", 2, 10, 0, 1);
  rel(R, "cannonballs", 4, 10, 3);

  // ---- The chapel and its bell tower.
  const C = CHAPEL!;
  for (const x of [-3.8, 3.8]) rel(C, "knight-statue", x, 0.3, 8.8, 2);
  rel(C, "chandelier-ring", 0, 6.5, -2);
  rel(C, "bell", -10, 21.9, -7);
  for (const z of [-2.5, 2.5]) {
    torch(C, -5, 1.5, z, 1);
    torch(C, 5, 1.5, z, 3);
  }

  // ---- The courtyard (y 10): the well, a market, carts, a catapult, the smithy and stables.
  at("old-well", -24, 10, -32);
  at("market-stall", 32, 10, -16, 3);
  at("market-stall-b", 31.5, 10, -6, 3);
  at("wooden-cart", -34, 10, -46);
  at("barrow", -30, 10, -40);
  at("catapult-b", -46, 10, 6, 2);
  for (const [x, z] of [
    [61, -20],
    [61, -21.1],
    [60, -20.5],
  ] as const)
    at("cove-barrel", x, 10, z);
  at("hay-bale", -70.4, 10, 66.8, 1);
  at("hay-bale", -67.6, 10, 67, 1);
  at("hay-bale", -64.9, 10, 66.6);
  at("anvil", -57.5, 10, 63.5);
  at("anvil-trough", -61, 10, 62.5);
  at("smith-workbench", -54, 10, 68.3, 2);

  // ---- Under the courtyard: the dungeon, the vault, the tunnels (B2, y 0) and the cellars (B1,
  // y 5).
  // The torture room and the guard room.
  at("prison-cage", -16.6, 0, 32);
  at("cauldron", -9, 0, 31.2);
  at("rusted-chandelier", -12, 2.4, 33.5);
  at("skull-pile", -18.6, 0, 35.8);
  torch(BASE, -20, 1.5, 33.5, 1);
  at("tavern-table", 12, 0, 32);
  at("tavern-stool", 11, 0, 31.1);
  at("tavern-stool", 13, 0, 32.9);
  at("weapon-rack-b", 16.87, 0, 34.5, 3);
  torch(BASE, 17.5, 1.5, 31.5, 3);
  // The cells: straw, a chest, a barrel, bones.
  for (const c of [-50, -30, 10, 40]) at("hay-bale", c + 1.8, 0, 48.4, 1);
  for (const c of [-20, 30]) at("old-chest-b", c - 2.4, 0, 48.4, 2);
  at("cove-barrel", 47.5, 0, 48.4);
  // Two cells shut by their grates (the owner's dungeon props).
  for (const c of [-40, 20]) at("cell-grate", c, 0, 42);
  at("skull-pile", -10, 0, 47.5);
  // The corridor: torches along its north wall, arched doors at its ends.
  for (const x of [-45, -35, -25, -17, -5, 5, 15, 25, 35, 45]) torch(BASE, x, 1.5, 38, 0);
  at("arched-door", -55.92, 0, 39.75, 1);
  at("arched-door", 55.92, 0, 39.75, 3);
  // The great vault.
  for (const x of [-15, -5, 5, 15]) torch(BASE, x, 1.5, -34, 0);
  for (const x of [-15, -6, 6, 15]) torch(BASE, x, 1.5, 6, 2);
  for (const z of [-20, -8]) {
    torch(BASE, -22, 1.5, z, 1);
    torch(BASE, 22, 1.5, z, 3);
  }
  for (const z of [-23, -25]) at("old-chest-b", -21.2, 0, z, 1);
  at("medieval-chest-b", -21.4, 0, -18.4, 1);
  // Arched doors on its side walls (to stores never built).
  at("arch-door", -20.99, 0, -14, 1);
  at("arch-door", 20.99, 0, -14, 3);
  for (const [x, z] of [
    [21, -26],
    [21, -24.9],
    [20, -25.5],
    [21, 2],
    [21, 3.1],
  ] as const)
    at("cove-barrel", x, 0, z);
  at("rusted-chandelier", -5.5, 3.5, -19);
  at("rusted-chandelier", 5.5, 3.5, -9);
  at("cannonballs", -20.8, 0, 3.6);
  // The tunnels: the west postern and the sally port (the culvert stays dark).
  for (const x of [-40, -60, -78]) torch(BASE, x, 1.4, -31.5, 0);
  for (const z of [52, 66]) torch(BASE, -1.3, 1.4, z, 1);
  // The keep's undercroft (B1).
  for (const x of [-9, 9]) {
    torch(BASE, x, 6.5, -2, 0);
    torch(BASE, x, 6.5, 18, 2);
  }
  torch(BASE, 15, 6.5, 8, 3);
  at("arched-door", 14.92, 5, 2, 3);
  for (const [x, z] of [
    [13.9, 16.6],
    [12.9, 16.7],
    [13.9, 15.6],
    [13.9, -0.6],
    [12.9, -0.7],
  ] as const)
    at("cove-barrel", x, 5, z);
  // The galleries and the cellars under the hall and the barracks.
  for (const x of [-65, -50, -30, -10, 10, 30, 50, 65]) torch(BASE, x, 6.5, 29.5, 2);
  for (const x of [-60, -35, -10, 15, 40, 60]) torch(BASE, x, 6.5, -44, 0);
  for (const z of [-30, -10, 10]) {
    torch(BASE, -78, 6.5, z, 1);
    torch(BASE, 78, 6.5, z, 3);
  }
  for (const [x, z] of [
    [-77.3, -20],
    [-77.3, -18.9],
    [-76.3, -19.5],
    [-77.3, 0],
    [-77.3, 1.1],
    [77.3, -20],
    [77.3, -18.9],
  ] as const)
    at("cove-barrel", x, 5, z);
  at("cannonballs", 76.8, 5, 20);

  // ---- Outside: the siege on the ledge (y 0), the outer gate tower, carts at the bridgehead.
  at("siege-tower", -100, 0, 30, 1);
  at("siege-tower-b", 40, 0, 90, 2);
  at("battering-ram", 100, 0, 5, 3);
  at("catapult", -50, 0, 90, 2);
  at("ballista-b", -100, 0, -5, 1);
  at("city-gate", -99, 0, -60, 1);
  at("old-well", 100, 0, 50, 3);
  at("old-cart", 14, 10, -120);
  at("wooden-cart", -14, 10, -118, 1);
  // The besiegers' trebuchets (south and west ledges), chevaux de frise at the bridgehead and
  // before the breach, the repairs' crane and barrows by the scaffold.
  at("trebuchet", 60, 0, 92);
  at("trebuchet-b", -98, 0, 55, 1);
  for (const x of [-17, 17]) at("cheval-de-frise", x, 10, -122, 1);
  for (const z of [16, 38]) at("cheval-de-frise", 106, 0, z, 1);
  at("wood-crane", -36, 0, 86);
  at("barrow", -29, 0, 90.5, 1);
}

const LAYOUTS: Record<string, (poi: Poi, out: Placement[], ctx: Context) => void> = {
  "forgotten-ruins": forgottenRuins,
  "old-fortress": oldFortress,
  "fishers-cove": fishersCove,
  bayview,
  eastport,
  northfield,
  "northstar-town": northstar,
  millhaven,
  crossroads,
  "central-hospital": hospital,
  riverwood,
  "blackwater-prison": blackwater,
  "east-works": eastWorks,
  "murder-cabins": murderCabins,
  "pine-ridge": pineRidge,
  "redstone-quarry": quarry,
  "iron-peaks": ironPeaks,
  "old-dam": oldDam,
  "southern-military-base": militaryBase,
  "island-superstore": superstore,
  "island-village": islandVillage,
  "west-point": westPoint,
  "island-airfield": airfield,
  skyline: (poi, out, ctx) => skyline(poi, out, ctx),
  downtown,
  southgate,
  "east-yards": eastYards,
  "riverside-park": riversidePark,
  stadium: arenaDistrict,
};

/** Ground under a footprint of half-size `foot`: its low point, or null if not buildable. */
function buildable(ctx: Context, x: number, z: number, foot: number, flat: number) {
  const hs = [-foot, 0, foot].flatMap((ox) =>
    [-foot, 0, foot].map((oz) => ctx.heightAt(x + ox, z + oz)),
  );
  const low = Math.min(...hs);
  if (Math.max(...hs) - low > flat || underwater(ctx.meta, x, z, low)) return null;
  if (roadDistance(ctx.meta, x, z) < foot + 6) return null;
  if (bridgeDistance(ctx.meta, x, z) < foot + 14) return null;
  if (onRunway(ctx.meta, x, z, foot + 25)) return null;
  return low;
}

/** Site plans in the site's frame: u along the road, v away from it (m); `foot` half-size. */
type SitePart = { model: string; u: number; v: number; foot: number; chance?: number };
const SITES: Record<string, SitePart[]> = {
  farm: [
    { model: "barn", u: 0, v: 22, foot: 10 },
    { model: "rural-house", u: -30, v: 2, foot: 5 },
    { model: "shed", u: 22, v: 4, foot: 4 },
    { model: "hay-bales", u: 16, v: 38, foot: 3 },
    { model: "hay-bales", u: 22, v: 42, foot: 3, chance: 0.6 },
    { model: "rural-quonset", u: -26, v: 30, foot: 7, chance: 0.4 },
  ],
  house: [
    { model: "rural-house", u: 0, v: 0, foot: 5 },
    { model: "garage", u: 14, v: 4, foot: 4, chance: 0.5 },
    { model: "shed", u: -13, v: 10, foot: 4, chance: 0.4 },
  ],
  camp: [
    { model: "campsite", u: 0, v: 4, foot: 6 }, // its 12 m footprint: seated on its lowest corner
    { model: "wreck-car", u: -9, v: -2, foot: 3, chance: 0.5 },
  ],
  shack: [
    { model: "cabin", u: 0, v: 2, foot: 5 },
    { model: "rural-trailer", u: 16, v: 6, foot: 5, chance: 0.5 },
  ],
  mobile: [
    { model: "rural-mobile-home", u: 0, v: 0, foot: 6 },
    { model: "shed", u: 12, v: 8, foot: 4, chance: 0.6 },
  ],
  cabin: [
    { model: "cabin", u: 0, v: 0, foot: 5 },
    { model: "shed", u: 11, v: 9, foot: 4 },
  ],
  // Abandoned compound: a ruin behind a broken barbed fence (rare, worth a detour).
  compound: [
    { model: "rural-wood-4", u: 0, v: 20, foot: 14 },
    { model: "garage", u: 22, v: 6, foot: 4 },
    { model: "rural-trailer", u: -22, v: 6, foot: 5 },
    { model: "barbed-barrier", u: -9, v: 0, foot: 3 },
    { model: "barbed-barrier", u: 9, v: 0, foot: 3, chance: 0.7 },
    { model: "barbed-barrier", u: -9, v: 36, foot: 3, chance: 0.7 },
    { model: "barbed-barrier", u: 9, v: 36, foot: 3 },
  ],
};

/** How far from each POI the countryside stays (m). */
/** Distance (m) to the nearest street grid of Downtown's metro area (0 inside one). */
function metroDistance(meta: WorldMeta, x: number, z: number) {
  let best = Infinity;
  for (const p of meta.pois) {
    if (!p.town || !["downtown", "southgate", "east-yards"].includes(p.id)) continue;
    const { xs, zs } = p.town;
    const dx = Math.max(xs[0]! - x, x - xs[xs.length - 1]!, 0),
      dz = Math.max(zs[0]! - z, z - zs[zs.length - 1]!, 0);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

function poiReach(poi: Poi) {
  if (poi.id === "redstone-quarry") return 950;
  return poi.padRadius ? poi.padRadius + 120 : 380;
}

/**
 * Farms, houses, cabins and abandoned compounds along the map's roads between POIs, so rotations
 * have cover and something to check (RESEARCH.md §3: covered traversal). Deterministic: one
 * candidate every 260–560 m along each road, on a hashed side; the land cover picks the kind
 * (fields: farms; grassland: houses, now and then a compound; forest: cabins).
 */
/**
 * A grid index over a placement list that only grows (pushes anywhere are picked up at the next
 * query): `some(x0, z0, x1, z1, test)` runs `test` on the placements whose centres lie within
 * the box grown by `reach` (m; the largest half-footprint the test can care about). Linear scans
 * of the whole list cost seconds once the towns' yards had added ~20,000 fence sections.
 */
/**
 * The roads' ends that meet no other road: not within 7 m of another road's centreline (two
 * carriageways that overlap meet), nor at a bridge's end (its approach carries on), nor at a
 * runway; as [x, z, ux, uz], the unit heading the road had there.
 */
export function deadRoadEnds(meta: WorldMeta): Array<[number, number, number, number]> {
  const segs: Array<[number, number, number, number, number]> = [];
  meta.roads.forEach((r, ri) => {
    for (let k = 0; k + 1 < r.points.length; k++)
      segs.push([r.points[k]![0], r.points[k]![1], r.points[k + 1]![0], r.points[k + 1]![1], ri]);
  });
  // (The segments by 32 m square of their bounding boxes: an end is tested against those near
  // it only, load-time audit 2026-11-24. Any one within reach decides, so order is free.)
  const C = 32,
    grid = new Map<number, number[]>();
  const cellKey = (i: number, j: number) => (i + 2048) * 4096 + j + 2048;
  segs.forEach(([ax, az, bx, bz], n) => {
    for (let i = Math.floor(Math.min(ax, bx) / C); i <= Math.floor(Math.max(ax, bx) / C); i++)
      for (let j = Math.floor(Math.min(az, bz) / C); j <= Math.floor(Math.max(az, bz) / C); j++) {
        const list = grid.get(cellKey(i, j));
        if (list) list.push(n);
        else grid.set(cellKey(i, j), [n]);
      }
  });
  const nearSegs = (x: number, z: number) => {
    const found = new Set<number>();
    for (let i = Math.floor((x - 7) / C); i <= Math.floor((x + 7) / C); i++)
      for (let j = Math.floor((z - 7) / C); j <= Math.floor((z + 7) / C); j++)
        for (const n of grid.get(cellKey(i, j)) ?? []) found.add(n);
    return [...found].map((n) => segs[n]!);
  };
  const near = (x: number, z: number, own: number) =>
    nearSegs(x, z).some(([ax, az, bx, bz, ri]) => {
      if (ri === own) return false;
      if (Math.min(ax, bx) > x + 7 || Math.max(ax, bx) < x - 7) return false;
      if (Math.min(az, bz) > z + 7 || Math.max(az, bz) < z - 7) return false;
      const dx = bx - ax,
        dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      return Math.hypot(x - ax - dx * t, z - az - dz * t) <= 7;
    });
  const out: Array<[number, number, number, number]> = [];
  meta.roads.forEach((r, ri) => {
    const n = r.points.length;
    if (n < 2) return;
    for (const [e, p] of [
      [r.points[0]!, r.points[1]!],
      [r.points[n - 1]!, r.points[n - 2]!],
    ] as const) {
      const [x, z] = e;
      if (near(x, z, ri)) continue;
      if (meta.bridges.some((b) => [b.a, b.b].some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 20)))
        continue;
      if (onRunway(meta, x, z, 20)) continue;
      const l = Math.hypot(x - p[0], z - p[1]) || 1;
      out.push([x, z, (x - p[0]) / l, (z - p[1]) / l]);
    }
  });
  return out;
}

/** Ground cover, plants, small street furniture and wrecks: not a place a road leads to. */
const NOT_A_PLACE =
  /^(rock|tree|pine|birch|oak|bush|log|stump|mossy|fern|grass|boulder|cliff|crag|palm|reed|flower|hay|fence|guardrail|pole|lamp|street-lamp|sign|power|pylon|reflector|cone|barrier|mailbox|fire-hydrant|parasol|bench|trash|litter|puddle|debris|tyre|tire|drum|barrel|pallet|crate|box|crashed|burned|car-|pc-|civ-|rusty-truck|wreck)/;

/**
 * Every road leads somewhere (owner, 2026-11-22: "a final audit of the roads, no random
 * deadends"). The countryside sets a farm, a cabin or a camp at the map's listed dead ends
 * (meta.roadEnds), but not within a POI's reach or where the ground will not take one, and some
 * spurs run out unlisted: 18 roads ended with nothing within 80 m (the north mountain roads,
 * the quarry's two terraces, spurs off Millhaven, Eastport, the base, East Works, the island).
 * At each end outside the POIs' areas with no building or structure within 90 m: a fire lookout on its legs (a
 * hillside takes one), else a camp, else a hunting stand, else (the quarry's terraces) an
 * excavator or a dump truck, a little past the end, facing back down the road.
 */
/** Within a POI's area (its radius, its pad and 110 m round it): a road ending there leads in. */
export const inPoiArea = (meta: WorldMeta, x: number, z: number) =>
  meta.pois.some(
    (p) => Math.hypot(p.x - x, p.z - z) < Math.max(p.radius, (p.padRadius ?? 0) + 110),
  );

/** A place within 90 m of (x, z): a building, a structure, a camp, a machine (not a wreck). */
export const isPlace = (p: Placement, x: number, z: number) =>
  Math.hypot(p.x - x, p.z - z) < 90 &&
  FOOT[p.model] !== undefined &&
  !NOT_A_PLACE.test(p.model) &&
  FOOT[p.model]![0] * FOOT[p.model]![1] >= 10;

function roadEndSites(out: Placement[], ctx: Context) {
  const grid = placementGrid(out);
  for (const [ex, ez, ux, uz] of deadRoadEnds(ctx.meta)) {
    if (Math.abs(ex) > 4800 || Math.abs(ez) > 4800) continue;
    // (Within a POI's area the road leads into the POI.)
    if (inPoiArea(ctx.meta, ex, ez)) continue;
    if (grid.some(ex - 90, ez - 90, ex + 90, ez + 90, (p) => isPlace(p, ex, ez))) continue;
    const put = groundPlacer(ctx, out, "countryside", ex, ez, 150);
    // Its front (+z) back towards the road's end.
    const turn = (((Math.round(Math.atan2(-ux, -uz) / (Math.PI / 2)) % 4) + 4) %
      4) as Placement["turn"];
    let done = false;
    for (const [model, flat] of [
      ["fire-lookout", 1.6],
      ["campsite", 2.5],
      ["hunting-stand", 5],
      ["excavator", 1.5],
      ["dump-truck", 1.2],
    ] as const)
      for (const off of [10, 14, 20, 28, 36])
        for (const side of [0, 8, -8, 16, -16]) {
          if (done) break;
          done = put(model, ex + ux * off - uz * side, ez + uz * off + ux * side, turn, {
            margin: 1,
            flat,
          });
        }
  }
}

/**
 * Squares (centre x, z and half-size r) and whether a new one would overlap any of them
 * (|dx| < r + r' and |dz| < r + r'), by a grid instead of a scan of the whole list (load-time
 * audit 2026-11-24: farmLife's scan of every placement per candidate). Same answers.
 */
class SquareIndex {
  private readonly cells = new Map<number, Array<readonly [number, number, number]>>();
  private static readonly CELL = 64;
  private static key(i: number, j: number) {
    return (i + 2048) * 4096 + j + 2048;
  }
  push(sq: readonly [number, number, number]) {
    const [x, z, r] = sq,
      C = SquareIndex.CELL;
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++)
      for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) {
        const k = SquareIndex.key(i, j),
          list = this.cells.get(k);
        if (list) list.push(sq);
        else this.cells.set(k, [sq]);
      }
  }
  overlaps(x: number, z: number, r: number) {
    const C = SquareIndex.CELL;
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++)
      for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) {
        const list = this.cells.get(SquareIndex.key(i, j));
        if (list)
          for (const [px, pz, pr] of list)
            if (Math.abs(px - x) < r + pr && Math.abs(pz - z) < r + pr) return true;
      }
    return false;
  }
}

function placementGrid(list: Placement[], reach = 90, cell = 128) {
  const cells = new Map<number, Placement[]>();
  let indexed = 0;
  const key = (i: number, j: number) => i * 4096 + j;
  const sync = () => {
    for (; indexed < list.length; indexed++) {
      const p = list[indexed]!;
      const k = key(Math.floor(p.x / cell), Math.floor(p.z / cell));
      const bucket = cells.get(k);
      if (bucket) bucket.push(p);
      else cells.set(k, [p]);
    }
  };
  return {
    some(x0: number, z0: number, x1: number, z1: number, test: (p: Placement) => boolean) {
      sync();
      for (let i = Math.floor((x0 - reach) / cell); i <= Math.floor((x1 + reach) / cell); i++)
        for (let j = Math.floor((z0 - reach) / cell); j <= Math.floor((z1 + reach) / cell); j++)
          if (cells.get(key(i, j))?.some(test)) return true;
      return false;
    },
  };
}

function countryside(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const sites: Array<[number, number]> = [];
  const placed = placementGrid(out);
  // A country road that runs out in the open leads to a farm or a cabin (owner, 2026-11-08:
  // "some roads end in a weird place"): first, a site just past each dead end, across the road's
  // heading, so the road arrives at its yard.
  let salt = 50_000;
  for (const [ex, ez, ux, uz] of meta.roadEnds ?? []) {
    salt += 7;
    // Straight ahead first, then off to either side and further on; on rock or sand, a shack;
    // where no yard fits (a hillside, a lakeshore), a campsite at the end of the track.
    let done = false;
    for (const off of [30, 42, 56, 72])
      for (const side of [0, 14, -14, 28, -28]) {
        if (done) break;
        done = trySite(
          ex + ux * off - uz * side,
          ez + uz * off + ux * side,
          -uz,
          ux,
          ux,
          uz,
          "end",
        );
      }
    for (const off of [12, 20, 30])
      for (const side of [0, 8, -8]) {
        if (done) break;
        done = trySite(
          ex + ux * off - uz * side,
          ez + uz * off + ux * side,
          -uz,
          ux,
          ux,
          uz,
          "camp",
        );
      }
  }
  salt = 700;
  for (const road of meta.roads) {
    // Each road's own sequence, from where it starts: trimming or adding a road elsewhere
    // (the quarry's rim, 2026-11-09) no longer reshuffles every site after it in the list.
    const [r0x, r0z] = road.points[0]!;
    salt = 700 + ((Math.round(r0x * 7.31 + r0z * 13.7) >>> 0) % 100_000) * 128;
    let next = 120 + hash(salt++, 1) * 300;
    let walked = 0;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      while (len > 0 && walked + len >= next) {
        const t = (next - walked) / len;
        next += 260 + hash(salt++, 2) * 300;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len;
        const first = hash(salt, 3) < 0.5 ? 1 : -1;
        const tx = ax + (bx - ax) * t,
          tz = az + (bz - az) * t;
        salt++;
        // Try both sides of the road at three set-backs; the first that fits is built.
        for (const [side, off] of [
          [first, 34],
          [-first, 34],
          [first, 52],
          [-first, 52],
          [first, 72],
          [-first, 72],
        ] as const) {
          const nx = -dz * side,
            nz = dx * side;
          const cx = tx + nx * off,
            cz = tz + nz * off;
          if (trySite(cx, cz, dx, dz, nx, nz)) break;
        }
      }
      walked += len;
    }
  }

  function trySite(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    nx: number,
    nz: number,
    /** "end": a road's dead end (any dry ground); "camp": a campsite where nothing else fits. */
    mode: "road" | "end" | "camp" = "road",
  ) {
    {
      if (Math.abs(cx) > 4800 || Math.abs(cz) > 4800) return false;
      if (meta.pois.some((p) => Math.hypot(p.x - cx, p.z - cz) < poiReach(p))) return false;
      if (inTown(meta, cx, cz, 120)) return false;
      if (sites.some(([x, z]) => Math.hypot(x - cx, z - cz) < (mode === "camp" ? 120 : 220)))
        return false;
      // A site and its paddock reach ~110 m from its centre: never onto a runway.
      if (onRunway(meta, cx, cz, 120)) return false;
      // Not in a POI's built-up outskirts (the island airfield's cargo district runs past its
      // pad): no building of anyone else's within 70 m of the site.
      if (
        placed.some(
          cx - 70,
          cz - 70,
          cx + 70,
          cz + 70,
          (p) =>
            Math.abs(p.x - cx) < 70 + footAt(p.model, p.turn)[0] / 2 &&
            Math.abs(p.z - cz) < 70 + footAt(p.model, p.turn)[1] / 2,
        )
      )
        return false;
      const cls = ctx.coverAt(cx, cz);
      const r = hash(salt, 5);
      const kind =
        mode === "camp"
          ? cls !== 0 && cls !== 7
            ? "camp"
            : null
          : cls === 3
            ? "farm"
            : cls === 4
              ? "cabin"
              : cls === 2
                ? r < 0.1
                  ? "compound"
                  : r < 0.45
                    ? "house"
                    : r < 0.7
                      ? "shack"
                      : r < 0.85
                        ? "mobile"
                        : "farm"
                : mode === "end" && cls !== 0 && cls !== 7
                  ? "shack"
                  : null;
      if (!kind) return false;
      // Face the road: the quarter turn nearest the road's heading.
      const turn = (((Math.round(Math.atan2(dx, dz) / (Math.PI / 2)) % 4) + 4) %
        4) as Placement["turn"];
      const parts: Placement[] = [];
      let ok = true;
      SITES[kind]!.forEach((part, i) => {
        if (!ok || (part.chance !== undefined && hash(salt + i, 6) > part.chance)) return;
        const x = cx + dx * part.u + nx * part.v,
          z = cz + dz * part.u + nz * part.v;
        // A campsite takes a gentler hillside than a building does.
        let y = buildable(ctx, x, z, part.foot, mode === "camp" ? 3 : 1.6);
        // Its doors at ground level: on a slope the low-point pad would bury the uphill doorway.
        if (
          y !== null &&
          (ENTRANCE_APRONS[part.model] ?? []).some(([ax, az]) => {
            const [ox, oz] = turnXZ(ax, az, turn);
            const rise = y! - ctx.heightAt(x + ox, z + oz);
            return rise > 0.2 || rise < -0.3;
          })
        )
          y = null;
        // Not against a cutting or a rock face: the pad check samples a square of the part's
        // nominal size, and a wreck's real footprint reached a road cutting's 24 m wall.
        if (y !== null) {
          const [fw, fd] = footAt(part.model, turn);
          if (
            [-1, 1].some((sx) =>
              [-1, 1].some((sz) => ctx.heightAt(x + (sx * fw) / 2, z + (sz * fd) / 2) - y! > 3.5),
            )
          )
            y = null;
        }
        if (y === null) {
          if (i === 0) ok = false; // no main building, no site
          return;
        }
        parts.push({
          model: part.model,
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn,
          poi: "countryside",
        });
      });
      if (!ok || !parts.length) return false;
      sites.push([cx, cz]);
      out.push(...parts);
      if (kind === "farm") paddock(out, ctx, cx + nx * 72, cz + nz * 72, nx, nz);
      return true;
    }
  }
}

/** Length of one fence-rail section (m, along its local x). */
const FENCE = 2.17;

/**
 * A rail-fence paddock behind a farm: an axis-aligned 44 × 32 m rectangle of fence sections
 * (quarter turns only), with a 6 m gate in the side facing the farm (direction -nx, -nz).
 * Sections over water, on a road or against a building are left out.
 */
function paddock(out: Placement[], ctx: Context, cx: number, cz: number, nx: number, nz: number) {
  const hw = 22,
    hd = 16;
  // The gate is on the side whose outward normal points back at the farm.
  const gateSide =
    Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? "west" : "east") : nz > 0 ? "north" : "south";
  const sides: Array<[string, number, number, number, number, Placement["turn"]]> = [
    ["north", -hw, -hd, hw, -hd, 0],
    ["south", -hw, hd, hw, hd, 0],
    ["west", -hw, -hd, -hw, hd, 1],
    ["east", hw, -hd, hw, hd, 1],
  ];
  const near = out.slice(-12); // the farm's own buildings were pushed just before
  for (const [name, x0, z0, x1, z1, turn] of sides) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.round(len / FENCE);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = cx + x0 + (x1 - x0) * t,
        z = cz + z0 + (z1 - z0) * t;
      if (name === gateSide && Math.abs(t - 0.5) * len < 3) continue;
      // The lower end of the section (a fence on a slope never floats).
      const half = FENCE / 2;
      const y =
        turn === 0
          ? Math.min(ctx.heightAt(x - half, z), ctx.heightAt(x + half, z))
          : Math.min(ctx.heightAt(x, z - half), ctx.heightAt(x, z + half));
      if (underwater(ctx.meta, x, z, y) || roadDistance(ctx.meta, x, z, 8) < 6) continue;
      if (onRunway(ctx.meta, x, z, 25)) continue;
      if (near.some((p) => Math.hypot(p.x - x, p.z - z) < 12)) continue;
      out.push({
        model: "fence-rail",
        x: +x.toFixed(2),
        y: +y.toFixed(2),
        z: +z.toFixed(2),
        turn,
        poi: "countryside",
      });
    }
  }
}

/**
 * A country road sign (2026-11-09 downloads: speed limit, curve, deer crossing, campground, and
 * the original sign). The new signs' plates face along the road, at the traffic.
 */
function signModel(cover: number, r: number) {
  if (cover === 4 && r < 0.3) return r < 0.12 ? "sign-camping" : "sign-deer";
  if (r < 0.3) return "road-sign";
  if (r < 0.55) return "sign-speed";
  if (r < 0.8) return "sign-curve";
  return "sign-deer";
}

/** Spacing of power-line poles (m) and their set-back from the road centreline (beyond the
 * roadside ditch: shoulder to 5.5 m, ditch to 12.5 m). */
export const POWER_LINE = { spacing: 55, offset: 13.5, maxSpan: 70 } as const;

/**
 * Cover along the country roads (owner, 2026-11-09: "goal is to reduce the flatness and
 * increase the fun of the gameplay, image a fight at a road thats flat"). Besides the ditches
 * (build_world.py) and the power lines, every 550-950 m along each road outside the POIs, one of:
 *  - a dry stone wall, 9-15 sections (21-35 m), beyond the ditch on one side;
 *  - one or two wrecks on the verge (the island's roads have their own, islandWilds);
 *  - an abandoned roadblock: jersey barriers across one lane and a wreck slewed across the other;
 *  - hay bales by a field.
 * Walls and roadblocks only where the road runs within 20° of north-south or east-west (the
 * models turn in quarter turns). Deterministic; off pads, bridges, runways and other placements.
 */
function roadsideCover(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const placed = placementGrid(out, 30);
  const clear = (x: number, z: number, hw: number, hd: number) =>
    !placed.some(x - hw, z - hd, x + hw, z + hd, (p) => {
      const [w, d] =
        p.model === "stone-wall"
          ? p.turn % 2
            ? [0.3, 2.31]
            : [2.31, 0.3]
          : footAt(p.model, p.turn);
      return Math.abs(p.x - x) < hw + w / 2 && Math.abs(p.z - z) < hd + d / 2;
    });
  const offPois = (x: number, z: number) =>
    !meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < (p.padRadius ?? p.radius) + 60);
  const onIsland = (x: number, z: number) => z > 3350 && x > -2600 && x < 4300;
  const ok = (x: number, z: number, y: number, margin: number) =>
    !underwater(meta, x, z, y) && bridgeDistance(meta, x, z) > 40 && !onRunway(meta, x, z, margin);
  const push = (model: string, x: number, y: number, z: number, turn: Placement["turn"]) =>
    out.push({
      model,
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi: "countryside",
    });
  /** The lowest ground under a footprint's corners and centre (a wreck half over the ditch's
   * edge sits on its low side, never floating). */
  const lowAt = (model: string, x: number, z: number, turn: Placement["turn"]) => {
    const r = Math.max(...footAt(model, turn)) / 2;
    return Math.min(
      ctx.heightAt(x, z),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => ctx.heightAt(x + sx * r, z + sz * r))),
    );
  };
  const WRECKS = [
    "wreck-car",
    "burned-car-b",
    "crashed-car",
    "rusty-truck",
    "rust-sedan",
    "wreck-sedan",
  ];
  const wreckTurn = (model: string, alongX: boolean, slew = false): Placement["turn"] => {
    const [w, d] = FOOT[model] ?? [2, 4.5];
    const longZ = d > w;
    return ((alongX === longZ) !== slew ? 1 : 0) as Placement["turn"];
  };
  // One walk over all the roads in turn (most roads are pieces between two junctions, shorter
  // than the spacing): a feature every 550-950 m of road.
  let salt = 997_000;
  let walked = 0,
    next = 250 + hash(salt++, 1) * 400;
  for (const road of meta.roads) {
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      while (walked + len > next) {
        const t = (next - walked) / len;
        const px = ax + (bx - ax) * t,
          pz = az + (bz - az) * t;
        next += 550 + hash(salt++, 2) * 400;
        if (!offPois(px, pz) || !ok(px, pz, ctx.heightAt(px, pz), 40)) continue;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len;
        const alongX = Math.abs(dx) > Math.abs(dz);
        const square = Math.max(Math.abs(dx), Math.abs(dz)) > Math.cos((20 * Math.PI) / 180);
        // The road's own axis (the nearest of x or z) and its normal.
        const [ux, uz] = alongX ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
        const [nx, nz] = [-uz, ux];
        const side = hash(salt, 3) < 0.5 ? -1 : 1;
        const r = hash(salt, 4);
        const cls = ctx.coverAt(px, pz);
        if (square && r < 0.4) {
          // A dry stone wall beyond the ditch, following the road.
          const n = 9 + Math.floor(hash(salt, 5) * 7);
          const wallTurn = (alongX ? 0 : 1) as Placement["turn"];
          for (let c = 0; c < n; c++) {
            const along = (c - n / 2) * 2.3;
            const x = px + dx * along + nx * side * 14.5,
              z = pz + dz * along + nz * side * 14.5;
            const ex = alongX ? 1.15 : 0,
              ez = alongX ? 0 : 1.15;
            const h0 = ctx.heightAt(x - ex, z - ez),
              h1 = ctx.heightAt(x + ex, z + ez);
            const y = Math.min(h0, h1);
            if (Math.abs(h0 - h1) > 0.9 || !ok(x, z, y, 25) || roadDistance(meta, x, z, 16) < 13)
              continue;
            // Not hanging over a cutting's edge (a corner more than half a metre down).
            const cx = alongX ? 0 : 0.25,
              cz = alongX ? 0.25 : 0;
            if (
              [-1, 1].some((a) =>
                [-1, 1].some(
                  (b) => ctx.heightAt(x + a * ex + b * cx, z + a * ez + b * cz) < y - 0.55,
                ),
              )
            )
              continue;
            if (!clear(x, z, alongX ? 1.15 : 0.2, alongX ? 0.2 : 1.15)) continue;
            push("stone-wall", x, y, z, wallTurn);
          }
        } else if (r < 0.7 && !onIsland(px, pz)) {
          // Wrecks on the verge (one, now and then two nose to tail).
          const count = hash(salt, 6) < 0.35 ? 2 : 1;
          for (let c = 0; c < count; c++) {
            const model = WRECKS[Math.floor(hash(salt, 7 + c) * WRECKS.length)]!;
            const x = px + dx * c * 7 + nx * side * (road.width / 2 + 1.2),
              z = pz + dz * c * 7 + nz * side * (road.width / 2 + 1.2);
            const turn = wreckTurn(model, alongX);
            const y = lowAt(model, x, z, turn);
            if (!ok(x, z, y, 20) || !clear(x, z, 2.6, 2.6)) continue;
            // Not in a cutting's wall: the verge of a road cut into a hillside is its rock
            // face, and a wreck seated at its lowest corner there stood 13 m inside it.
            const [fw, fd] = footAt(model, turn);
            if (
              [-1, 0, 1].some((sx) =>
                [-1, 0, 1].some(
                  (sz) => ctx.heightAt(x + (sx * fw) / 2, z + (sz * fd) / 2) - y > 1.5,
                ),
              )
            )
              continue;
            push(model, x, y, z, turn);
          }
        } else if (square && r < 0.85) {
          // An abandoned roadblock: jerseys end to end across one lane (and a third staggered
          // behind), a wreck slewed across the other lane 9 m on.
          if (!clear(px, pz, 8, 8)) continue;
          const jTurn = (alongX ? 0 : 1) as Placement["turn"];
          for (const [u, v] of [
            [0, 1.1],
            [0, 3.3],
          ] as const) {
            const x = px + ux * u + nx * side * v,
              z = pz + uz * u + nz * side * v;
            push("jersey", x, ctx.heightAt(x, z), z, jTurn);
          }
          // A wooden barricade behind the jerseys, roadwork posts leading up to them.
          {
            const x = px - ux * 4 + nx * side * 2.2,
              z = pz - uz * 4 + nz * side * 2.2;
            push("wood-barricade", x, ctx.heightAt(x, z), z, (alongX ? 1 : 0) as Placement["turn"]);
          }
          for (const u of [-14, -10, -6]) {
            const x = px + ux * u + nx * side * (0.4 - u * 0.25),
              z = pz + uz * u + nz * side * (0.4 - u * 0.25);
            push("delineator", x, ctx.heightAt(x, z), z, 0);
          }
          const model = WRECKS[Math.floor(hash(salt, 9) * WRECKS.length)]!;
          const x = px + ux * 9 - nx * side * 1.8,
            z = pz + uz * 9 - nz * side * 1.8;
          const wt = wreckTurn(model, alongX, true);
          push(model, x, lowAt(model, x, z, wt), z, wt);
        } else if (cls === 3 || cls === 2) {
          // Hay bales at a field's edge, beyond the ditch.
          const x = px + nx * side * 16,
            z = pz + nz * side * 16;
          const low = buildable(ctx, x, z, 2.2, 0.8);
          if (low === null || !clear(x, z, 2.5, 2.5)) continue;
          push("hay-bales", x, low, z, (alongX ? 0 : 1) as Placement["turn"]);
        }
      }
      walked += len;
    }
  }
  // Guardrails where a road runs on an embankment (the ground 13 m out 1.8 m or more below
  // the road) on stretches within 10° of north-south or east-west: 10.8 m sections end to end
  // on the shoulder, a run of three or more. Half-height cover along the road's edge.
  const towns = meta.pois.filter((p) => p.town);
  const inTown = (x: number, z: number) =>
    towns.some((p) => {
      const t = p.town!;
      return (
        x > t.xs[0]! - 40 &&
        x < t.xs[t.xs.length - 1]! + 40 &&
        z > t.zs[0]! - 40 &&
        z < t.zs[t.zs.length - 1]! + 40
      );
    });
  const RAIL = 10.8;
  const grade = createRoadGrade(meta, ctx.heightAt);
  for (const road of meta.roads) {
    let run: Array<[number, number, number, Placement["turn"]]> = [];
    const flush = () => {
      if (run.length >= 3) for (const [x, y, z, turn] of run) push("guardrail", x, y, z, turn);
      run = [];
    };
    let carry = 0;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      const dx = (bx - ax) / len,
        dz = (bz - az) / len;
      const alongX = Math.abs(dx) > Math.abs(dz);
      const square = Math.max(Math.abs(dx), Math.abs(dz)) > Math.cos((10 * Math.PI) / 180);
      const [ux, uz] = alongX ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
      const [nx, nz] = [-uz, ux];
      for (let d = carry; d < len; d += RAIL) {
        const px = ax + dx * d,
          pz = az + dz * d;
        const ry = ctx.heightAt(px, pz);
        let placed = false;
        if (square && offPois(px, pz) && !inTown(px, pz) && bridgeDistance(meta, px, pz) > 12)
          for (const side of [-1, 1]) {
            const below = ry - ctx.heightAt(px + nx * side * 13, pz + nz * side * 13);
            if (below < 1.8) continue;
            // On the carriageway's edge at the road's own height (owner, 2026-11-16: a rail
            // 4.9 m out stood on the embankment's slope below the road, its top at the road's
            // level, as if lying beside it).
            const off = road.width / 2 - 0.05;
            const x = px + nx * side * off,
              z = pz + nz * side * off;
            // The lower end of the section (on a grade one end is 0.7 m below the other).
            const at = (sx: number, sz: number) => grade.at(sx, sz, false) ?? ctx.heightAt(sx, sz);
            const ends = [at(x, z), at(x + ux * 5.4, z + uz * 5.4), at(x - ux * 5.4, z - uz * 5.4)];
            const y = Math.min(...ends);
            // (Not where the road climbs out of a cutting: one end was buried 6-15 m in the
            // bank by the higher hills and Eastport's pad, 2026-11-11.)
            if (Math.max(...ends) - y > 2.5) continue;
            if (underwater(meta, x, z, y) || !clear(x, z, alongX ? 5.4 : 0.2, alongX ? 0.2 : 5.4))
              continue;
            run.push([
              x,
              +(y + ROAD_GRADE.lift).toFixed(2),
              z,
              (alongX ? 1 : 0) as Placement["turn"],
            ]);
            placed = true;
            break;
          }
        if (!placed) flush();
      }
      carry = (((carry - len) % RAIL) + RAIL) % RAIL;
    }
    flush();
  }
  /** A lamp's base: the lowest ground under its arms' reach (5.2 m), on ground level to 1.2 m. */
  const lampBase = (x: number, z: number) => {
    const o = [-5.2, -3, 0, 3, 5.2];
    const hs = o.flatMap((ox) => o.map((oz) => ctx.heightAt(x + ox, z + oz)));
    const low = Math.min(...hs);
    return Math.max(...hs) - low > 1.2 ? null : low;
  };
  // Lamps (2026-11-09 downloads): a double-arm lamp at each country junction (a road ending on
  // another, outside the towns and sites), arms along the side road; on the roads into the towns,
  // a lamp every 45 m from 60 to 420 m out, at the shoulder, arms across the road.
  const segs = meta.roads.map((r) => r.points);
  for (const pts of segs)
    for (const end of [0, pts.length - 1]) {
      const [ex, ez] = pts[end]!;
      const [qx, qz] = pts[end === 0 ? 1 : end - 1]!;
      if (!offPois(ex, ez) || inTown(ex, ez) || bridgeDistance(meta, ex, ez) < 30) continue;
      const l = Math.hypot(qx - ex, qz - ez) || 1;
      const dx = (qx - ex) / l,
        dz = (qz - ez) / l;
      // A T or a crossing: the road it ends on runs on through the end, on both sides of it.
      const meets = [-1, 1].every(
        (s_) => roadDistance(meta, ex - dz * s_ * 2.5, ez + dx * s_ * 2.5, 6) < 1.2,
      );
      if (!meets) continue;
      // 14 m back along the side road and 13 m to one side of it: past both roads' ditches.
      const x = ex + dx * 14 - dz * 13,
        z = ez + dz * 14 + dx * 13;
      const y = lampBase(x, z);
      if (
        y === null ||
        !ok(x, z, y, 20) ||
        roadDistance(meta, x, z, 10) < 4.5 ||
        !clear(x, z, 1, 1)
      )
        continue;
      push("highway-lamp", x, y, z, (Math.abs(dx) > Math.abs(dz) ? 1 : 0) as Placement["turn"]);
    }
  for (const road of meta.roads) {
    let walked = 0;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      const dx = (bx - ax) / len,
        dz = (bz - az) / len;
      for (let d = (45 - (walked % 45)) % 45; d < len; d += 45) {
        const px = ax + dx * d,
          pz = az + dz * d;
        const outside = (p: Poi) => {
          const t = p.town!;
          const ox = Math.max(t.xs[0]! - px, 0, px - t.xs[t.xs.length - 1]!),
            oz = Math.max(t.zs[0]! - pz, 0, pz - t.zs[t.zs.length - 1]!);
          return Math.hypot(ox, oz);
        };
        // Approaching a town, and not in or beside another (Downtown's suburbs, 2026-11-14:
        // its approach roads run through Southgate's and East Yards' blocks).
        if (!towns.some((p) => outside(p) > 60 && outside(p) < 420)) continue;
        if (towns.some((p) => outside(p) <= 60)) continue;
        const side =
          hash(Math.round(road.points[0]![0]), Math.round(road.points[0]![1])) < 0.5 ? -1 : 1;
        const x = px - dz * side * 5.6,
          z = pz + dx * side * 5.6;
        const y = lampBase(x, z);
        if (
          y === null ||
          !ok(x, z, y, 20) ||
          roadDistance(meta, x, z, 10) < 5 ||
          !clear(x, z, 0.8, 0.8)
        )
          continue;
        push("road-lamp", x, y, z, (Math.abs(dx) > Math.abs(dz) ? 0 : 1) as Placement["turn"]);
      }
      walked += len;
    }
  }
}

/**
 * Power lines along every road longer than 300 m (spec §4 "power poles"): a pole every 55 m on one
 * side, cross-arm across the road. Poles are pushed in order along each line, so consecutive
 * "power-pole" placements less than POWER_LINE.maxSpan apart are wired (structures-renderer).
 * Gaps where a pole would stand on a pad, a building, a bridge or in water.
 */
/**
 * Points in a 64 m grid, for "is anything within r of here" (a square: |dx| < r and |dz| < r).
 * The same answers as scanning every point, without the scan: with 57,000 placements those
 * scans were a second of the island's build (foundation audit 2026-11-10).
 */
function pointGrid() {
  const SIZE = 64;
  const cells = new Map<number, number[]>();
  const key = (i: number, k: number) => (i + 4096) * 8192 + (k + 4096);
  return {
    add(x: number, z: number) {
      const id = key(Math.floor(x / SIZE), Math.floor(z / SIZE));
      const cell = cells.get(id);
      if (cell) cell.push(x, z);
      else cells.set(id, [x, z]);
    },
    near(x: number, z: number, r: number) {
      const i1 = Math.floor((x + r) / SIZE),
        k1 = Math.floor((z + r) / SIZE);
      for (let i = Math.floor((x - r) / SIZE); i <= i1; i++)
        for (let k = Math.floor((z - r) / SIZE); k <= k1; k++) {
          const cell = cells.get(key(i, k));
          if (!cell) continue;
          for (let n = 0; n < cell.length; n += 2)
            if (Math.abs(cell[n]! - x) < r && Math.abs(cell[n + 1]! - z) < r) return true;
        }
      return false;
    },
  };
}

function powerLines(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const buildings = pointGrid();
  for (const p of out) if (p.poi !== "nature") buildings.add(p.x, p.z);
  // (New-buildings collision audit 2026-11-29: the test above is by a building's middle, so a
  // pole could stand inside a large one whose middle is more than 14 m off: a transformer pole
  // went up through all three storeys of Crossroads' school, 62 × 52 m, and five poles stood
  // in Millhaven's warehouses. A pole is also kept a metre clear of every footprint.)
  const placed = placementGrid(out);
  const inFootprint = (x: number, z: number) =>
    placed.some(x - 1, z - 1, x + 1, z + 1, (p) => {
      if (p.poi === "nature" || p.poi === "power") return false;
      const [w, d] = footAt(p.model, p.turn);
      return Math.abs(p.x - x) < w / 2 + 1 && Math.abs(p.z - z) < d / 2 + 1;
    });
  let salt = 5000;
  for (const road of meta.roads) {
    let length = 0;
    for (let k = 0; k + 1 < road.points.length; k++)
      length += Math.hypot(
        road.points[k + 1]![0] - road.points[k]![0],
        road.points[k + 1]![1] - road.points[k]![1],
      );
    salt++;
    if (length < 300) continue;
    const side = hash(salt, 1) < 0.5 ? 1 : -1;
    let next = POWER_LINE.spacing / 2,
      walked = 0;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      while (len > 0 && walked + len >= next) {
        const t = (next - walked) / len;
        next += POWER_LINE.spacing;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len;
        const x = ax + (bx - ax) * t - dz * side * POWER_LINE.offset,
          z = az + (bz - az) * t + dx * side * POWER_LINE.offset;
        // The lowest ground under the footprint (the shaft is off-centre; never floating).
        const hs = [-2, 2].flatMap((ox) => [-2, 2].map((oz) => ctx.heightAt(x + ox, z + oz)));
        const y = Math.min(...hs);
        // Not on a cutting's steep bank (the road's cut can rise past the pole's set-back).
        if (Math.max(...hs) - y > 3) continue;
        if (underwater(meta, x, z, y) || bridgeDistance(meta, x, z) < 20) continue;
        if (onRunway(meta, x, z, 30)) continue;
        if (roadDistance(meta, x, z, 8) < 5) continue; // where another road crosses
        if (meta.pois.some((p) => p.padRadius && Math.hypot(p.x - x, p.z - z) < p.padRadius + 5))
          continue;
        if (buildings.near(x, z, 14) || inFootprint(x, z)) continue;
        // Cross-arm (local x) across the road.
        const turn = (((Math.round(Math.atan2(dx, dz) / (Math.PI / 2)) % 4) + 4) %
          4) as Placement["turn"];
        out.push({
          // Now and then a pole carrying a transformer (2026-11-09 download), wired the same.
          model: hash(salt, Math.round(next)) < 0.14 ? "pole-transformer" : "power-pole",
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn,
          poi: "power",
        });
      }
      walked += len;
    }
  }
}

/**
 * Life in the empty land (owner, 2026-11-04: "fill out dead spaces like fields etc to live up
 * the map"; CC BY downloads): per 150 m cell, by land cover, a windmill, an abandoned tractor or
 * rusty wreck, a wooden water tower or lookout in the fields and grass, fallen logs and the odd
 * campsite in the forests; billboards and road signs along the roads; farm tools by barns.
 * Deterministic; kept off towns, building pads, roads, bridges, runways and other placements.
 */
function fieldDressing(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const CELL = 150;
  const near = pointGrid();
  for (const p of out) near.add(p.x, p.z);
  const clear = (x: number, z: number, r: number) => !near.near(x, z, r);
  const patch = new Set(["wheat-patch", "soil-patch"]);
  const placed = placementGrid(out);
  const clearOf = (x: number, z: number, r: number) =>
    !placed.some(
      x - r,
      z - r,
      x + r,
      z + r,
      (p) =>
        !patch.has(p.model) &&
        Math.abs(p.x - x) < r + footAt(p.model, p.turn)[0] / 2 &&
        Math.abs(p.z - z) < r + footAt(p.model, p.turn)[1] / 2,
    );
  const free = (x: number, z: number) =>
    !inTown(meta, x, z, 60) &&
    !meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < (p.padRadius ?? p.radius) + 30);
  const put = (
    model: string,
    x: number,
    z: number,
    foot: number,
    flat: number,
    salt: number,
    gap = 12,
  ) => {
    // Close packing (crop patchworks) only next to other patches; 12 m from everything else.
    if (!free(x, z) || !clear(x, z, foot + gap) || (gap < 12 && !clearOf(x, z, foot + 12)))
      return false;
    const low = buildable(ctx, x, z, foot, flat);
    if (low === null) return false;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn: (Math.floor(hash(salt, 77) * 4) % 4) as Placement["turn"],
      poi: "countryside",
    });
    near.add(x, z);
    return true;
  };
  const n = Math.floor(4800 / CELL);
  for (let gz = -n; gz < n; gz++)
    for (let gx = -n; gx < n; gx++) {
      const salt = 950_000 + (gz + n) * 1000 + (gx + n);
      const x = (gx + 0.2 + hash(salt, 1) * 0.6) * CELL,
        z = (gz + 0.2 + hash(salt, 2) * 0.6) * CELL;
      const cls = ctx.coverAt(x, z),
        r = hash(salt, 3);
      if (cls === 3) {
        if (r < 0.05) put("windmill", x, z, 6, 1.5, salt);
        else if (r < 0.15) put("field-tractor", x, z, 3, 1.0, salt);
        else if (r < 0.22) put("wreck-car", x, z, 3, 1.0, salt);
        else if (r < 0.28) put("water-tower", x, z, 3.5, 1.2, salt);
        else if (r < 0.32) put("lookout", x, z, 4.5, 1.5, salt);
        else if (r < 0.56)
          // A crop patchwork (wheat and ploughed soil, 9 m squares) breaks up the flat field.
          for (let k = 0; k < 4; k++)
            put(
              hash(salt, 10 + k) < 0.6 ? "wheat-patch" : "soil-patch",
              x + (k % 2) * 10,
              z + Math.floor(k / 2) * 10,
              4.5,
              0.5,
              salt + k,
              1,
            );
        else if (r < 0.6) put("scarecrow", x, z, 1, 0.8, salt);
      } else if (cls === 2) {
        if (r < 0.03) put("lookout", x, z, 4.5, 1.5, salt);
        else if (r < 0.09) put("wreck-car", x, z, 3, 1.0, salt);
        else if (r < 0.12) put("water-tower", x, z, 3.5, 1.2, salt);
        else if (r < 0.17)
          for (let k = 0; k < 2; k++) put("log", x + k * 5, z + k * 3, 2.5, 0.8, salt + k);
      } else if (cls === 4) {
        if (r < 0.03) put("campsite", x, z, 6.5, 1.8, salt);
        else if (r < 0.13) put("log", x, z, 2.5, 0.8, salt);
      }
    }
  // Along the roads: a billboard every ~700 m (set back, facing the road), a sign every ~450 m.
  let salt = 960_000;
  for (const road of meta.roads) {
    let walked = 0,
      nextBoard = 300 + hash(salt++, 1) * 400,
      nextSign = 150 + hash(salt++, 2) * 300;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      const dx = (bx - ax) / len,
        dz = (bz - az) / len;
      const turn = (((Math.round(Math.atan2(-dz, dx) / (Math.PI / 2)) % 4) + 4) %
        4) as Placement["turn"];
      while (walked + len >= Math.min(nextBoard, nextSign)) {
        const board = nextBoard <= nextSign;
        const at = board ? nextBoard : nextSign;
        const t = (at - walked) / len;
        const side = hash(salt++, 3) < 0.5 ? 1 : -1;
        // (Signs stand beyond the roadside ditch: shoulder to 5.5 m, ditch to 12.5 m.)
        const off = board ? 16 : 13.5;
        const x = ax + (bx - ax) * t - dz * side * off,
          z = az + (bz - az) * t + dx * side * off;
        if (
          free(x, z) &&
          clear(x, z, board ? 10 : 4) &&
          roadDistance(meta, x, z) > off - 1.5 &&
          !onRunway(meta, x, z, board ? 12 : 7)
        ) {
          const low = buildable(ctx, x, z, board ? 3 : 0.3, board ? 1.5 : 1.0);
          // (Signs too: by a graded road the verge can be a cutting's bank.)
          if (low !== null) {
            out.push({
              model: board ? "billboard" : signModel(ctx.coverAt(x, z), hash(salt, 6)),
              x: +x.toFixed(2),
              y: +low.toFixed(2),
              z: +z.toFixed(2),
              turn,
              poi: "countryside",
            });
            near.add(x, z);
          }
        }
        if (board) nextBoard += 600 + hash(salt++, 4) * 300;
        else nextSign += 380 + hash(salt++, 5) * 200;
      }
      walked += len;
    }
  }
  // Farm tools leaning by barns.
  for (const b of out.filter((p) => p.model === "barn")) {
    const x = b.x + (hash(Math.round(b.x), 1) < 0.5 ? 11 : -11),
      z = b.z + 3;
    if (Math.abs(ctx.heightAt(x, z) - b.y) < 0.6 && clear(x, z, 2))
      out.push({
        model: "farm-tools",
        x: +x.toFixed(2),
        y: b.y,
        z: +z.toFixed(2),
        turn: 0,
        poi: b.poi,
      });
  }
}

/**
 * Farms come alive (owner, 2026-11-04 downloads): every countryside farm gets one or two grain
 * silos by its barn, a chicken coop, a scarecrow and crop patches (wheat, ploughed soil, a block
 * of corn that hides a prone player) on its side of the yard, an apple orchard in rows behind it
 * now and then, and a dry stone wall along one field edge (cover); every second barn is the old
 * timber barn. Each piece only where the ground is flat and nothing else stands.
 */
function farmLife(out: Placement[], ctx: Context) {
  const near = new SquareIndex();
  for (const p of out) {
    const [w, d] = footAt(p.model, p.turn);
    near.push([p.x, p.z, Math.max(w, d) / 2]);
  }
  const clear = (x: number, z: number, r: number) => !near.overlaps(x, z, r);
  const put = (model: string, x: number, z: number, turn: Placement["turn"], flat = 0.8) => {
    const [w, d] = footAt(model, turn);
    const r = Math.max(w, d) / 2;
    if (!clear(x, z, r + 1)) return false;
    const low = buildable(ctx, x, z, Math.max(1, r), flat);
    if (low === null) return false;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi: "countryside",
    });
    near.push([x, z, r]);
    return true;
  };
  const barns = out.filter((p) => p.model === "barn" && p.poi === "countryside");
  barns.forEach((b, k) => {
    const h = (n: number) => hash(Math.round(b.x * 3 + b.z), n);
    if (k % 2 === 1) b.model = "old-barn";
    // The yard's axes: u along the barn's front, v away from it.
    const [fu, fv] = (
      [
        [1, 0],
        [0, -1],
        [-1, 0],
        [0, 1],
      ] as Array<[number, number]>
    )[b.turn]!;
    const at = (u: number, v: number): [number, number] => [
      b.x + fu * u - fv * v,
      b.z + fv * u + fu * v,
    ];
    if (h(1) < 0.75) {
      put("grain-silo", ...at(17, 0), 0, 1.2);
      if (h(2) < 0.5) put("grain-silo", ...at(17, 8), 0, 1.2);
    }
    if (h(3) < 0.6) put("chicken-coop", ...at(-16, -10), b.turn);
    // Crops: a 2 × 3 patchwork beside the yard, one patch of corn rows among them.
    const side = h(4) < 0.5 ? 1 : -1;
    const corn = Math.floor(h(5) * 6);
    for (let i = 0; i < 6; i++) {
      const [x, z] = at(side * (34 + (i % 2) * 10), -14 + Math.floor(i / 2) * 10);
      if (i === corn) {
        if (!clear(x, z, 5.5) || buildable(ctx, x, z, 4.5, 0.6) === null) continue;
        for (let r = 0; r < 4; r++)
          for (let c = 0; c < 5; c++) {
            const cx = x - 4 + c * 2,
              cz = z - 3.6 + r * 2.4;
            out.push({
              model: "corn",
              x: +cx.toFixed(2),
              y: +ctx.heightAt(cx, cz).toFixed(2),
              z: +cz.toFixed(2),
              turn: ((r + c) % 4) as Placement["turn"],
              poi: "countryside",
            });
          }
        near.push([x, z, 5]);
      } else
        put(h(6 + i) < 0.6 ? "wheat-patch" : "soil-patch", x, z, (i % 2) as Placement["turn"], 0.5);
    }
    if (h(12) < 0.7) put("scarecrow", ...at(side * 39, 22), b.turn, 0.6);
    // An orchard: 4 × 3 apple trees, 7 m apart, behind the barn.
    if (h(13) < 0.45)
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++)
          put("orchard-tree", ...at(-side * 30 + c * 7, 30 + r * 7), 0, 1.2);
    // A dry stone wall: 14 sections (32 m) along the field edge, the far side of the crops.
    if (h(14) < 0.5) {
      const wallTurn = ((b.turn + 1) % 4) as Placement["turn"];
      for (let c = 0; c < 14; c++) {
        const [x, z] = at(side * 58, -22 + c * 2.3);
        if (!clear(x, z, 1.4)) continue;
        const y = Math.min(ctx.heightAt(x - 1, z - 1), ctx.heightAt(x + 1, z + 1));
        if (underwater(ctx.meta, x, z, y) || roadDistance(ctx.meta, x, z, 8) < 5) continue;
        out.push({
          model: "stone-wall",
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn: wallTurn,
          poi: "countryside",
        });
      }
    }
  });
}

/** Height of the pier's deck above its pivot (collision: the deck boxes top out at 2.7–3.0 m). */
const PIER_DECK = 2.95;

/**
 * Lakes get a pier (owner, 2026-11-04 downloads): on the shore nearest a road, straight out
 * into the water (its shelter at the far end), the deck 0.7 m above the water; a rowboat moored
 * beside it, a picnic table on the bank. Beaches get the odd boat pulled up on the sand.
 */
function shoreLife(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const dirs: Array<[number, number, Placement["turn"]]> = [
    // Water direction, and the turn that points the model's +z (its land end) back to shore.
    [1, 0, 3],
    [-1, 0, 1],
    [0, 1, 2],
    [0, -1, 0],
  ];
  for (const lake of meta.waterBodies) {
    // (Forgotten Ruins' cenote is a sacred pool under a cliff: no pier, no boat.)
    if (lake.id === "ruins-cenote") continue;
    const [x0, z0, x1, z1] = lake.bounds;
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const level = lake.level;
    let best: {
      x: number;
      z: number;
      turn: Placement["turn"];
      d: number;
      wx: number;
      wz: number;
    } | null = null;
    for (const [wx, wz, turn] of dirs)
      for (const lateral of [-0.25, 0, 0.25]) {
        // March outwards from inside the lake to the first dry ground.
        const span = Math.max(x1 - x0, z1 - z0);
        const sx = cx - wz * lateral * (x1 - x0),
          sz = cz + wx * lateral * (z1 - z0);
        if (ctx.heightAt(sx, sz) > level - 0.5) continue;
        let shore: [number, number] | null = null;
        for (let t = 0; t < span; t += 2) {
          const x = sx + wx * t,
            z = sz + wz * t;
          if (ctx.heightAt(x, z) > level + 0.2) {
            shore = [x, z];
            break;
          }
        }
        if (!shore) continue;
        // The pier: 3 m on land, 21 m over water (deep enough under the far half).
        const px = shore[0] - wx * 9,
          pz = shore[1] - wz * 9;
        const land = ctx.heightAt(shore[0] + wx * 3, shore[1] + wz * 3);
        if (land > level + 1.2) continue;
        if (ctx.heightAt(shore[0] - wx * 18, shore[1] - wz * 18) > level - 0.8) continue;
        const d = roadDistance(meta, shore[0], shore[1], 400);
        if (!best || d < best.d) best = { x: px, z: pz, turn, d, wx, wz };
      }
    if (!best) continue;
    // On the Superstore island's ponds, half are the old timber jetty (owner's 2026-11-08
    // download): 19 m, deck at 3.3 m, 3 m on land like the pier.
    const jetty = z0 > 3300 && hash(611, Math.round(cx)) < 0.5;
    out.push({
      model: jetty ? "old-bridge" : "pier",
      x: +(jetty ? best.x + best.wx * 2.5 : best.x).toFixed(2),
      y: +(level + 0.7 - (jetty ? 3.3 : PIER_DECK)).toFixed(2),
      z: +(jetty ? best.z + best.wz * 2.5 : best.z).toFixed(2),
      turn: best.turn,
      poi: "shore",
    });
    // A rowboat alongside (afloat), a picnic table on the bank.
    const sx = -best.wz,
      sz = best.wx;
    const bx = best.x + sx * 5,
      bz = best.z + sz * 5;
    if (ctx.heightAt(bx, bz) < level - 0.4)
      out.push({
        model: "rowboat",
        x: +bx.toFixed(2),
        y: +(level - 0.25).toFixed(2),
        z: +bz.toFixed(2),
        turn: best.turn,
        poi: "shore",
      });
    const tx = best.x + best.wx * -16 + sx * 6,
      tz = best.z + best.wz * -16 + sz * 6;
    const ty = buildable(ctx, tx, tz, 1.2, 0.6);
    if (ty !== null && !underwater(meta, tx, tz, ty))
      out.push({
        model: "picnic-table",
        x: +tx.toFixed(2),
        y: +ty.toFixed(2),
        z: +tz.toFixed(2),
        turn: 0,
        poi: "countryside",
      });
  }
  // Boats pulled up on the beaches: one in ~1 of 12 sandy 150 m cells.
  const CELL = 150,
    n = Math.floor(4800 / CELL);
  for (let gz = -n; gz < n; gz++)
    for (let gx = -n; gx < n; gx++) {
      const salt = 970_000 + (gz + n) * 1000 + (gx + n);
      if (hash(salt, 1) > 0.08) continue;
      const x = (gx + 0.5) * CELL,
        z = (gz + 0.5) * CELL;
      if (ctx.coverAt(x, z) !== 1) continue;
      const y = buildable(ctx, x, z, 2.2, 0.8);
      if (y === null || y < 0.4) continue;
      if (out.some((p) => Math.abs(p.x - x) < 15 && Math.abs(p.z - z) < 15)) continue;
      out.push({
        model: "rowboat",
        x,
        y: +y.toFixed(2),
        z,
        turn: (Math.floor(hash(salt, 2) * 4) % 4) as Placement["turn"],
        poi: "countryside",
      });
    }
}

/**
 * Radio masts on high ground (owner, 2026-11-04 downloads): landmarks you can navigate by. The
 * five highest open hilltops outside the mountains and the POIs, at least 1.2 km apart.
 */
function hillMasts(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const tops: Array<[number, number, number]> = [];
  for (let z = -4600; z <= 4600; z += 100)
    for (let x = -4600; x <= 4600; x += 100) {
      const h = ctx.heightAt(x, z);
      if (h < 40 || h > 170) continue; // not the Iron Peaks massif
      let peak = true;
      for (const [dx, dz] of [
        [100, 0],
        [-100, 0],
        [0, 100],
        [0, -100],
        [70, 70],
        [-70, -70],
        [70, -70],
        [-70, 70],
      ] as Array<[number, number]>)
        if (ctx.heightAt(x + dx, z + dz) > h) peak = false;
      if (peak) tops.push([x, z, h]);
    }
  tops.sort((a, b) => b[2] - a[2]);
  const masts: Array<[number, number]> = [];
  for (const [x, z] of tops) {
    if (masts.length === 6) break;
    if (masts.some(([mx, mz]) => Math.hypot(mx - x, mz - z) < 1200)) continue;
    if (
      meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < poiReach(p)) ||
      inTown(meta, x, z, 100)
    )
      continue;
    // The flattest spot within 30 m of the summit.
    let site: [number, number, number] | null = null;
    for (const [dx, dz] of [
      [0, 0],
      [15, 0],
      [-15, 0],
      [0, 15],
      [0, -15],
      [25, 25],
      [-25, -25],
    ] as Array<[number, number]>) {
      // (Sampled at the footprint's own corners, 3.5 m: at 3 m a mast on a steep summit
      // could hang 0.7 m over the ground at a corner, 2026-11-11.)
      const y = buildable(ctx, x + dx, z + dz, 3.5, 2.5);
      if (
        y !== null &&
        !out.some((p) => Math.abs(p.x - x - dx) < 10 && Math.abs(p.z - z - dz) < 10)
      ) {
        site = [x + dx, z + dz, y];
        break;
      }
    }
    if (!site) continue;
    masts.push([site[0], site[1]]);
    // The three highest are climbable (a stair to a sniper platform), the rest are landmarks.
    out.push({
      model: masts.length <= 3 ? "sniper-mast" : "radio-tower",
      x: site[0],
      y: +site[2].toFixed(2),
      z: site[1],
      turn: 0,
      poi: "countryside",
    });
  }
}

/** Rock clusters and bush clumps per land-cover class: chance per 60 m cell. */
const NATURE: Record<number, { rocks: number; bushes: number; big: number }> = {
  1: { rocks: 0.03, bushes: 0, big: 0.4 }, // sand: a few coastal boulders
  2: { rocks: 0.1, bushes: 0.22, big: 0.15 }, // grass: cover between POIs
  3: { rocks: 0.05, bushes: 0.12, big: 0.05 }, // fields: field-edge stones and thickets
  4: { rocks: 0.05, bushes: 0.18, big: 0.15 }, // forest: boulders and undergrowth
  5: { rocks: 0.45, bushes: 0.03, big: 0.65 }, // rock: mountains, cliffs, quarry walls
};
const NATURE_CELL = 60;

/**
 * Natural cover over all land (spec §2 "natural cover", RESEARCH.md §3 covered traversal):
 * deterministic per 60 m cell, by land cover. Rocks block movement and bullets; bushes only
 * conceal (no collision). Kept off pads, roads, runways, bridges, water and buildings.
 */
function nature(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  // Existing placements, bucketed, to keep cover 15 m clear of buildings.
  const taken = new Map<number, Array<[number, number]>>();
  const key = (x: number, z: number) =>
    Math.floor(z / NATURE_CELL) * 1000 + Math.floor(x / NATURE_CELL);
  for (const p of out) {
    const k = key(p.x, p.z);
    (taken.get(k) ?? taken.set(k, []).get(k)!).push([p.x, p.z]);
  }
  // Footprints too big for the 15 m rule (the wildlands' crags, cliffs and ruins).
  const large = out
    .filter((p) => Math.max(...footAt(p.model, p.turn)) > 24)
    .map((p) => {
      const [w, d] = footAt(p.model, p.turn);
      return [p.x - w / 2 - 6, p.z - d / 2 - 6, p.x + w / 2 + 6, p.z + d / 2 + 6] as const;
    });
  const nearBuilding = (x: number, z: number) => {
    for (const [x0, z0, x1, z1] of large) if (x > x0 && x < x1 && z > z0 && z < z1) return true;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++)
        for (const [px, pz] of taken.get(key(x + dx * NATURE_CELL, z + dz * NATURE_CELL)) ?? [])
          if (Math.hypot(px - x, pz - z) < 15) return true;
    return false;
  };
  // Town gardens (grass inside the blocks) take hedges and bushes, never boulders.
  const garden = (x: number, z: number) => inTown(meta, x, z, 10) && ctx.coverAt(x, z) === 2;
  const blocked = (x: number, z: number, bush = false) =>
    (meta.pois.some((p) => p.padRadius && Math.hypot(p.x - x, p.z - z) < p.padRadius + 10) &&
      !(bush && garden(x, z))) ||
    (inTown(meta, x, z, 10) && !(bush && garden(x, z))) ||
    onRunway(meta, x, z, 30) ||
    roadDistance(meta, x, z, 10) < 9 ||
    bridgeDistance(meta, x, z) < 25 ||
    nearBuilding(x, z);
  // Half-size and the most ground relief under it each kind tolerates (a rock on a slope
  // steeper than that would be buried on its uphill side).
  const FIT: Record<string, [number, number]> = {
    "rock-big-1": [3.5, 3],
    // (3.2 m, 2026-11-11: on the higher Iron Peaks a 3.5 m step plus the sink buried a corner
    // 4 m deep.)
    "rock-big-2": [4.5, 3.2],
    "rock-mid-1": [1.75, 1.6],
    "rock-mid-2": [1.5, 1.4],
    "rock-small": [0.8, 0.7],
    "bush-tall": [1, 1.2],
    "bush-medium": [0.8, 1.2],
    "bush-small": [0.5, 1],
  };
  const place = (model: string, x: number, z: number, sink: number, salt: number) => {
    const [foot, relief] = FIT[model]!;
    const hs = [-foot, foot].flatMap((ox) =>
      [-foot, foot].map((oz) => ctx.heightAt(x + ox, z + oz)),
    );
    const low = Math.min(...hs);
    if (Math.max(...hs) - low > relief || underwater(meta, x, z, low)) return;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +(low - sink).toFixed(2),
      z: +z.toFixed(2),
      turn: (Math.floor(hash(salt, 9) * 4) % 4) as Placement["turn"],
      poi: "nature",
    });
  };
  const n = Math.floor(4800 / NATURE_CELL);
  for (let gz = -n; gz < n; gz++)
    for (let gx = -n; gx < n; gx++) {
      const salt = 900_000 + (gz + n) * 1000 + (gx + n);
      const cx = (gx + hash(salt, 1)) * NATURE_CELL,
        cz = (gz + hash(salt, 2)) * NATURE_CELL;
      const rule = NATURE[ctx.coverAt(cx, cz)];
      if (!rule) continue;
      const roll = hash(salt, 3);
      if (roll < rule.rocks) {
        if (blocked(cx, cz)) continue;
        const big = hash(salt, 4) < rule.big;
        const main = big
          ? hash(salt, 5) < 0.75
            ? "rock-big-1"
            : "rock-big-2"
          : hash(salt, 5) < 0.5
            ? "rock-mid-1"
            : "rock-mid-2";
        // Rocks sit a little into the ground (never floating on a slope).
        place(main, cx, cz, big ? 0.6 : 0.3, salt);
        const smalls = Math.floor(hash(salt, 6) * 3);
        for (let k = 0; k < smalls; k++) {
          const a = hash(salt + k, 7) * Math.PI * 2,
            d = (big ? 7 : 4) + hash(salt + k, 8) * 4;
          const x = cx + Math.cos(a) * d,
            z = cz + Math.sin(a) * d;
          if (!blocked(x, z)) place("rock-small", x, z, 0.15, salt + k * 31);
        }
      } else if (roll < rule.rocks + rule.bushes) {
        // A thicket: 3–5 young conifers within 2.5 m, wide enough to hide a player, plus a tuft.
        const count = 3 + Math.floor(hash(salt, 6) * 3);
        for (let k = 0; k < count; k++) {
          const a = hash(salt + k, 7) * Math.PI * 2,
            d = k === 0 ? 0 : 1.2 + hash(salt + k, 8) * 1.3;
          const x = cx + Math.cos(a) * d,
            z = cz + Math.sin(a) * d;
          if (blocked(x, z, true)) continue;
          const r = hash(salt + k, 10);
          place(
            k === count - 1 ? "bush-small" : r < 0.55 ? "bush-tall" : "bush-medium",
            x,
            z,
            0.05,
            salt + k * 17,
          );
        }
      }
    }
}

/**
 * Every placement on the island, in a stable order: the POIs, then the countryside between them.
 * `heightAt` is the shared heightfield's ground height and `coverAt` the shared land-cover class.
 * Built as steps (foundation audit 2026-11-10), pausing between its phases so a server room can
 * let other rooms in its isolate run while a cold island is built (1.3 s in one piece otherwise).
 * The result is the generator's return value.
 */
/** How far a model is set down from where it was placed (its own feet stand over its origin). */
const FOOT_DROP: Record<string, number> = { "army-tent": 0.08, "medical-tent": 0.08 };

export function* islandLayoutSteps(
  meta: WorldMeta,
  heightAt: (x: number, z: number) => number,
  coverAt: (x: number, z: number) => number,
): Generator<void, Placement[], void> {
  const out: Placement[] = [];
  const ctx: Context = { meta, heightAt, coverAt };
  for (const poi of meta.pois) {
    LAYOUTS[poi.id]?.(poi, out, ctx);
    yield;
  }
  for (const phase of [
    railways,
    landmarks,
    quarryUpgrade,
    damUpgrade,
    eastWorksUpgrade,
    locationPolish,
    locationsAudit,
    locationsUpgrade,
    estates,
    countryside,
    farmLife,
    fieldDressing,
    islandWilds,
    shoreLife,
    hillMasts,
    powerLines,
    roadsideCover,
    bridgeCover,
    straitShores,
    straitRoadside,
    straitRoadPoles,
    highwayStops,
    wildlands,
    nature,
    roadEndSites,
    roadsThroughBuildings,
  ]) {
    phase(out, ctx);
    yield;
  }
  for (const p of out) {
    const site = entranceSiteIndex.get(`${p.model}:${p.x}:${p.z}`);
    if (site) {
      [p.x, p.y, p.z] = site.to as [number, number, number];
      p.turn = site.turn as Placement["turn"];
    }
    // Tents whose canvas, poles and stakes end 8 cm over their origin (the downloads' ground
    // sheet or nothing lay at 0): set down onto them (owner, 2026-11-26, Central Hospital: the
    // tents' stands "do not stand on the ground").
    const foot = FOOT_DROP[p.model];
    if (foot) p.y = +(p.y - foot).toFixed(3);
    // A building stands at the lowest ground under it, so on a slope its uphill side is dug
    // in: a shed whose porch steps face uphill had its door buried (owner, 2026-11-08: "a small
    // house on a farm can't be entered"). Turned half round (the same footprint), the steps
    // face downhill instead.
    const steps = PORCH_STEPS[p.model];
    if (steps) {
      const dug = (turn: number) => {
        const [dx, dz] = turnXZ(steps[0], steps[1], turn);
        return ctx.heightAt(p.x + dx, p.z + dz) - p.y;
      };
      const flipped = ((p.turn + 2) & 3) as Placement["turn"];
      if (dug(p.turn) > 0.25 && dug(flipped) < dug(p.turn)) p.turn = flipped;
      // The ground inside must stay under the floor (0.37 m): where it rose through it, a player
      // standing on it had 1.81 m under the 2.22 m lintel, 1 cm short of the 1.8 m hull, and
      // five sheds could not be entered (map audit 2026-11-10). The shed comes up instead, as
      // far as its lowest corner allows (it never floats more than half a metre).
      let inside = -Infinity,
        corner = Infinity;
      for (const [lx, lz] of SHED_FLOOR_SAMPLES) {
        const [dx, dz] = turnXZ(lx, lz, p.turn);
        inside = Math.max(inside, ctx.heightAt(p.x + dx, p.z + dz) - p.y);
      }
      for (const [lx, lz] of [
        [-3, -2],
        [3, -2],
        [-3, 2.2],
        [3, 2.2],
      ] as const) {
        const [dx, dz] = turnXZ(lx, lz, p.turn);
        corner = Math.min(corner, ctx.heightAt(p.x + dx, p.z + dz) - p.y);
      }
      const lift = Math.min(inside - 0.33, corner + 0.5, 0.6);
      if (lift > 0) p.y = +(p.y + lift).toFixed(2);
    }
    // A bungalow's floor is its door sill. Placed at a pad's level where the ground is not
    // (the edges of Island Village's pad, Murder Cabins' slopes), it stood 0.5–0.9 m into the
    // ground or above it and none of its four doors could be used: it sits on its own ground.
    if (p.model === "bungalow") {
      const [fw, fd] = footAt(p.model, p.turn);
      const hs = [-1, 0, 1].flatMap((sx) =>
        [-1, 0, 1].map((sz) => ctx.heightAt(p.x + (sx * fw) / 2, p.z + (sz * fd) / 2)),
      );
      const lo = Math.min(...hs),
        hi = Math.max(...hs);
      if ((lo - p.y > 0.3 || hi - p.y > 0.6 || p.y - hi > 0.3) && hi - lo < 1.2)
        p.y = +(lo + Math.min(0.3, (hi - lo) / 2)).toFixed(2);
    }
  }
  // The parked cars, taxis, vans and service vehicles (parked-cars.ts, vehicles-v1), then an
  // engine before each fire station and a few garbage trucks on the town streets.
  swapParkedCars(out);
  serviceVehicles(out, ctx);
  standOnRoads(out, ctx);
  return out;
}

/**
 * The fire stations' engines and the towns' garbage trucks (owner, 2026-11-23: "fix the 'not
 * fixed yet'": no fire engine stood at any station but the hospital's, and no garbage truck in
 * a town). An engine stands out on the apron before the station's bays, nose out; a garbage
 * truck takes the place of a parked car along a street in each town (one in about fifty), where
 * it is clear of everything else. Each goes only where the layout's own placer finds it clear.
 */
function serviceVehicles(out: Placement[], ctx: Context) {
  const stations = out.filter((p) => p.model === "fire-station" && p.poi !== "central-hospital");
  for (const st of stations) {
    const put = groundPlacer(ctx, out, st.poi, st.x, st.z, 30);
    // Model +x (the engine's nose) out of the bays, +z: a quarter turn back, then the station's.
    const out_ = ((st.turn + 3) & 3) as Placement["turn"];
    // Before the bays; else along the station's side, nose to the front.
    const spots: Array<[number, number, Placement["turn"]]> = [
      ...[6, 2, 10, -2].flatMap((lx) =>
        [16.3, 17.5].map((lz) => [lx, lz, out_] as [number, number, Placement["turn"]]),
      ),
      ...[2, -2, 6].flatMap((lz) =>
        [17.4, -17.4].map((lx) => [lx, lz, out_] as [number, number, Placement["turn"]]),
      ),
    ];
    for (const [lx, lz, t] of spots) {
      const [dx, dz] = turnXZ(lx, lz, st.turn);
      if (put("civ-firetruck", st.x + dx, st.z + dz, t, { margin: 0.3, flat: 0.8 })) break;
    }
  }
  const towns = new Set(ctx.meta.pois.filter((p) => p.town).map((p) => p.id));
  const cars = out.filter(
    (p) => towns.has(p.poi) && /^pc-(sedan|hatchback|compact|wagon)/.test(p.model),
  );
  let n = 0;
  for (const c of cars) {
    // One in about fifty, chosen from where it stands.
    const r = Math.abs(Math.sin(c.x * 12.9898 + c.z * 78.233) * 43758.5453) % 1;
    if (r > 0.02) continue;
    const [w, d] = footAt("civ-garbage", c.turn);
    const box = [c.x - w / 2 - 0.6, c.z - d / 2 - 0.6, c.x + w / 2 + 0.6, c.z + d / 2 + 0.6];
    const clear = !out.some((q) => {
      if (q === c || Math.abs(q.x - c.x) > 25 || Math.abs(q.z - c.z) > 25) return false;
      const [qw, qd] = footAt(q.model, q.turn);
      return (
        box[0]! < q.x + qw / 2 &&
        box[2]! > q.x - qw / 2 &&
        box[1]! < q.z + qd / 2 &&
        box[3]! > q.z - qd / 2
      );
    });
    if (clear) {
      c.model = "civ-garbage";
      n++;
    }
  }
  return n;
}

/**
 * Whatever stands on a road stands on its surface (owner, 2026-11-16: "items under the road"):
 * the road is drawn on its grade (road-grade.ts, the same function), which on a crest or a cross
 * slope stands above the ground there, and parked cars, wrecks, barriers, posts and lamps set on
 * the ground stood up to 1.3 m into it. A placement whose base falls on a carriageway and lies
 * below its surface (by less than 0.6 m; a car or a wreck 1.5 m) comes up to it.
 */
function standOnRoads(out: Placement[], ctx: Context) {
  const grade = createRoadGrade(ctx.meta, ctx.heightAt);
  for (const p of out) {
    if (OFF_ROAD_SURFACE.has(p.model)) continue;
    // (On the carriageway only: what stands on a verge stands on the verge.)
    const g = grade.at(p.x, p.z, true, 0);
    if (g === null) continue;
    const surface = g + ROAD_GRADE.lift;
    // (A car or a wreck up to 1.5 m: over a crest or along a cut they stood 0.6–1.2 m into the
    // road, 2026-11-18 road audit. A post or a lamp at the edge keeps its foot in the verge.)
    const reach = /car|truck|wreck|sedan|pickup|van|bus|^pc-|^civ-/.test(p.model) ? 1.5 : 0.6;
    if (p.y < surface - 0.01 && p.y > surface - reach) p.y = +surface.toFixed(2);
  }
}

/**
 * The Superstore island's woods and back roads (owner, 2026-11-08: "audit the rest of the island,
 * … forest, polish the entire island"): the forests were trees and bushes only. Per 110 m forest
 * cell: a hunting lookout, fallen logs, a camp, a cabin with its shed or a wreck on a track; along
 * the island's roads outside the POIs, an abandoned or burned-out car on the verge every few
 * hundred metres. Deterministic; off pads, roads, runways and other placements.
 */
function islandWilds(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const onIsland = (x: number, z: number) => z > 3350 && x > -2600 && x < 4300;
  // Everything already on the island, as footprints (a warehouse is 46 m long: its centre
  // alone says nothing about its ends).
  const near: Array<[number, number, number, number]> = out
    .filter((p) => onIsland(p.x, p.z))
    .map((p) => {
      const [w, d] = footAt(p.model, p.turn);
      return [p.x, p.z, w / 2, d / 2];
    });
  const clear = (x: number, z: number, r: number) =>
    !near.some(([px, pz, hw, hd]) => Math.abs(px - x) < r + hw && Math.abs(pz - z) < r + hd);
  const offPois = (x: number, z: number) =>
    !meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < (p.padRadius ?? p.radius) + 40);
  const put = (
    model: string,
    x: number,
    z: number,
    foot: number,
    flat: number,
    salt: number,
    gap = 8,
  ) => {
    if (!onIsland(x, z) || !offPois(x, z) || !clear(x, z, foot + gap)) return false;
    const low = buildable(ctx, x, z, foot, flat);
    if (low === null) return false;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +low.toFixed(2),
      z: +z.toFixed(2),
      turn: (Math.floor(hash(salt, 77) * 4) % 4) as Placement["turn"],
      poi: "countryside",
    });
    const [w, d] = footAt(model, 0);
    near.push([x, z, Math.max(w, d) / 2, Math.max(w, d) / 2]);
    return true;
  };
  const CELL = 110;
  for (let gz = Math.floor(3350 / CELL); gz < Math.ceil(5000 / CELL); gz++)
    for (let gx = Math.floor(-2600 / CELL); gx < Math.ceil(4300 / CELL); gx++) {
      const salt = 980_000 + gz * 1000 + gx;
      const x = (gx + 0.2 + hash(salt, 1) * 0.6) * CELL,
        z = (gz + 0.2 + hash(salt, 2) * 0.6) * CELL;
      if (ctx.coverAt(x, z) !== 4) continue;
      const r = hash(salt, 3);
      if (r < 0.04) put("lookout", x, z, 4.5, 1.5, salt);
      else if (r < 0.09) put("hunting-stand", x, z, 2.5, 1.2, salt);
      else if (r < 0.22) {
        put(hash(salt, 5) < 0.5 ? "mossy-log" : "log", x, z, 2.5, 0.9, salt);
        put("stump", x + 4 + hash(salt, 4) * 3, z + 3, 1.2, 0.8, salt + 1, 0);
      } else if (r < 0.25) {
        if (put("campsite", x, z, 6.5, 1.8, salt)) put("log", x + 9, z + 2, 2.5, 0.9, salt + 2, 0);
      } else if (r < 0.29) {
        // A hunters' camp: two canvas tents round a fire.
        if (put("campfire", x, z, 1.8, 0.8, salt)) {
          put("tent-canvas", x - 6, z + 2, 2.3, 1.0, salt + 4, 0);
          put(
            hash(salt, 9) < 0.5 ? "tent-dome" : "tent-canvas",
            x + 5,
            z - 4,
            2.3,
            1.0,
            salt + 5,
            0,
          );
          put("mossy-log", x + 1, z + 5, 2.2, 0.8, salt + 6, 0);
        }
      } else if (r < 0.31) {
        if (hash(salt, 8) < 0.5) put("shed", x, z, 3.6, 1.2, salt);
        else if (put("cabin", x, z, 5.5, 1.6, salt))
          put("shed", x + 10, z - 4, 3.5, 1.2, salt + 3, 0);
      } else if (r < 0.35)
        put(hash(salt, 6) < 0.5 ? "rusty-truck" : "wreck-car", x, z, 3, 1.0, salt);
    }
  // Wrecked motorboats on the island's beaches (sand), one in ~1 of 8 sandy 110 m cells.
  for (let gz = Math.floor(3350 / CELL); gz < Math.ceil(5000 / CELL); gz++)
    for (let gx = Math.floor(-2600 / CELL); gx < Math.ceil(4300 / CELL); gx++) {
      const salt = 985_000 + gz * 1000 + gx;
      const x = (gx + 0.5) * CELL,
        z = (gz + 0.5) * CELL;
      if (ctx.coverAt(x, z) === 1 && hash(salt, 1) < 0.12) put("boat-wreck", x, z, 2.7, 1.2, salt);
    }
  // Wrecks on the verges of the island's roads.
  let salt = 990_000;
  const WRECKS = ["wreck-car", "burned-car-b", "crashed-car", "rusty-truck", "cadillac"];
  for (const road of meta.roads) {
    let walked = 0,
      next = 200 + hash(salt++, 1) * 300;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      while (walked + len > next) {
        const t = (next - walked) / len;
        const px = ax + (bx - ax) * t,
          pz = az + (bz - az) * t;
        next += 380 + hash(salt++, 2) * 320;
        if (!onIsland(px, pz) || !offPois(px, pz) || !clear(px, pz, 10)) continue;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len,
          side = hash(salt, 3) < 0.5 ? -1 : 1;
        const x = px - dz * side * (road.width / 2 + 0.8),
          z = pz + dx * side * (road.width / 2 + 0.8);
        const model = WRECKS[Math.floor(hash(salt, 4) * WRECKS.length)]!;
        const along = Math.abs(dx) > Math.abs(dz);
        const longZ = LONG_Z.has(model) || model === "wreck-car";
        const turn = (along === longZ ? 1 : 0) as Placement["turn"];
        // On its lowest corner: by a roadside ditch the verge falls away under one side.
        // (Its longer side either way: the footprint tables and the models disagree on axes.)
        const r = Math.max(...footAt(model, turn)) / 2;
        const y = Math.min(
          ctx.heightAt(x, z),
          ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => ctx.heightAt(x + sx * r, z + sz * r))),
        );
        if (underwater(meta, x, z, y) || bridgeDistance(meta, x, z) < 30) continue;
        out.push({
          model,
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn,
          poi: "countryside",
        });
        near.push([x, z, 2.5, 2.5]);
      }
      walked += len;
    }
  }
}

/** Side of the open-country grid (m): at most one story spot per cell. */
const WILD_CELL = 300;
/** Rocks that ring an outcrop or a crag (the new scans and the older boulders). */
const WILD_ROCKS = [
  "rock-tall",
  "rock-grey",
  "rock-cluster",
  "river-rock-a",
  "rock-big-1",
  "rock-mid-1",
];

/**
 * The open country between the POIs (owner, 2026-11-08: "upgrade the dead space areas, like
 * fields, to be more realistic, like mountains, rocks… H1Z1's first map is the goal"). H1Z1's
 * King of the Kill map filled its barren regions with landmarks and small story spots worth a
 * detour (research, 2026-11-08); here, one per 300 m cell where it fits, picked by the ground:
 *
 *  - (no longer: a 68 m crag and a 110 m cliff and boulder field on open grass. Both scans
 *    are shells, a face and the rock's top with nothing under it, and on the island's gentle
 *    ground they hung 10–22 m over the grass behind the face: owner, 2026-11-12, "fix this
 *    broken mountain". Those cells have a boulder outcrop instead; rock-ground.ts sets every
 *    other rock down on the ground);
 *  - rock outcrops: four to eight boulders round a point (cover across the open);
 *  - ruins: an abbey's walls and a broken arcade on a rise;
 *  - a fire lookout on the highest ground of the cell, with its outhouse and log pile;
 *  - in the woods, a hunters' ruined cabin (enterable, door fitted) or a logging camp
 *    (log stacks, an excavator, a container);
 *  - in the fields, an abandoned container cache, stranded tank wagons or a wind pump.
 *
 * Plus three lines of high-voltage pylons across the country (wired by structures-renderer),
 * and wrecked sedans on the verges of the mainland roads. Nothing within reach of a POI, a
 * town, a road, a bridge or a runway; nothing on water; nothing over anything already placed.
 * Deterministic.
 */
function wildlands(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  // Everything already placed, as footprints in a 64 m grid.
  const G = 64;
  const grid = new Map<number, Array<[number, number, number, number]>>();
  const cells = (x0: number, z0: number, x1: number, z1: number, f: (k: number) => void) => {
    for (let cz = Math.floor(z0 / G); cz <= Math.floor(z1 / G); cz++)
      for (let cx = Math.floor(x0 / G); cx <= Math.floor(x1 / G); cx++) f(cz * 4096 + cx);
  };
  const add = (x0: number, z0: number, x1: number, z1: number) =>
    cells(x0, z0, x1, z1, (k) => {
      const list = grid.get(k);
      if (list) list.push([x0, z0, x1, z1]);
      else grid.set(k, [[x0, z0, x1, z1]]);
    });
  const free = (x0: number, z0: number, x1: number, z1: number) => {
    let ok = true;
    cells(x0, z0, x1, z1, (k) => {
      if (ok)
        for (const [a, b, c, d] of grid.get(k) ?? [])
          if (x0 < c && x1 > a && z0 < d && z1 > b) ok = false;
    });
    return ok;
  };
  for (const p of out) {
    const [w, d] = footAt(p.model, p.turn);
    add(p.x - w / 2, p.z - d / 2, p.x + w / 2, p.z + d / 2);
  }
  const away = (x: number, z: number, r: number) =>
    Math.abs(x) + r < 4700 &&
    Math.abs(z) + r < 4700 &&
    !meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < poiReach(p) + r) &&
    !inTown(meta, x, z, 120 + r) &&
    roadDistance(meta, x, z, r + 14) >= r + 12 &&
    bridgeDistance(meta, x, z) > r + 30 &&
    !onRunway(meta, x, z, r + 30);
  /**
   * Stand a model on the ground at (x, z): at the lowest of nine points under its footprint
   * (`top`: the highest), `sink` metres into it. Refused when the ground under it varies by more than `rough`, is
   * wet, or the footprint (plus `gap`) meets anything placed.
   */
  const put = (
    model: string,
    x: number,
    z: number,
    turn: Placement["turn"],
    { sink = 0, rough = 1.5, gap = 2, poi = "countryside", top = false } = {},
  ) => {
    const [w, d] = footAt(model, turn);
    if (!away(x, z, Math.max(w, d) / 2)) return false;
    // (Downtown's metro area is the city's: no camps, caches or wrecks in its meadows.)
    if (poi !== "power" && metroDistance(meta, x, z) < 300 + Math.max(w, d) / 2) return false;
    const x0 = x - w / 2,
      z0 = z - d / 2,
      x1 = x + w / 2,
      z1 = z + d / 2;
    if (!free(x0 - gap, z0 - gap, x1 + gap, z1 + gap)) return false;
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i <= 2; i++)
      for (let j = 0; j <= 2; j++) {
        const px = x0 + (w * i) / 2,
          pz = z0 + (d * j) / 2;
        const h = ctx.heightAt(px, pz);
        if (underwater(meta, px, pz, h)) return false;
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    if (high - low > rough) return false;
    out.push({
      model,
      x: +x.toFixed(2),
      y: +((top ? high : low) - sink).toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi,
    });
    add(x0, z0, x1, z1);
    return true;
  };
  const turnOf = (salt: number) => (Math.floor(hash(salt, 41) * 4) % 4) as Placement["turn"];
  /** `n` boulders round (cx, cz) between `r0` and `r1` metres out. */
  const ring = (cx: number, cz: number, n: number, r0: number, r1: number, salt: number) => {
    let placed = 0;
    for (let k = 0; k < n * 2 && placed < n; k++) {
      const a = hash(salt + k, 51) * Math.PI * 2,
        r = r0 + hash(salt + k, 52) * (r1 - r0);
      const model = WILD_ROCKS[Math.floor(hash(salt + k, 53) * WILD_ROCKS.length)]!;
      if (
        put(model, cx + Math.cos(a) * r, cz + Math.sin(a) * r, turnOf(salt + k), {
          sink: 0.3,
          rough: 2,
          gap: 1,
          poi: "nature",
        })
      )
        placed++;
    }
    return placed;
  };
  /** The highest of 16 hashed points of a cell that is away from everything (or null). */
  const summit = (gx: number, gz: number, r: number, salt: number) => {
    let best: [number, number, number] | null = null;
    for (let k = 0; k < 16; k++) {
      const x = (gx + 0.15 + hash(salt + k, 61) * 0.7) * WILD_CELL,
        z = (gz + 0.15 + hash(salt + k, 62) * 0.7) * WILD_CELL;
      if (!away(x, z, r)) continue;
      const h = ctx.heightAt(x, z);
      if (!best || h > best[2]) best = [x, z, h];
    }
    return best;
  };

  const n = Math.ceil(4800 / WILD_CELL);
  for (let gz = -n; gz < n; gz++)
    for (let gx = -n; gx < n; gx++) {
      const salt = 1_200_000 + (gz + n) * 1000 + (gx + n) * 7;
      const x = (gx + 0.2 + hash(salt, 1) * 0.6) * WILD_CELL,
        z = (gz + 0.2 + hash(salt, 2) * 0.6) * WILD_CELL;
      const cover = ctx.coverAt(x, z);
      if (cover < 2 || cover > 5) continue; // water, sand, urban, roads
      const open = cover === 2 || cover === 3;
      const woods = cover === 4;
      const r = hash(salt, 3);
      const t = turnOf(salt);
      if (r < 0.34) {
        // A boulder outcrop (any ground): cover in the open, a landmark in the woods.
        if (put("rock-tall", x, z, t, { sink: 0.5, rough: 2.5, gap: 1, poi: "nature" }))
          ring(x, z, 4 + Math.floor(hash(salt, 4) * 5), 5, 16, salt);
      } else if (r < 0.42 && !woods) {
        const top = summit(gx, gz, 26, salt);
        if (top && put("abbey-ruins", top[0], top[1], t, { sink: 0.3, rough: 3 })) {
          const a = hash(salt, 5) * Math.PI * 2;
          put("arch-ruins", top[0] + Math.cos(a) * 30, top[1] + Math.sin(a) * 30, t, {
            sink: 0.2,
            rough: 2,
          });
          ring(top[0], top[1], 4, 28, 40, salt);
        }
      } else if (r < 0.47) {
        const top = summit(gx, gz, 8, salt);
        if (top && put("fire-lookout", top[0], top[1], t, { rough: 1.6 })) {
          put("outhouse", top[0] + 9, top[1] + 4, t, { rough: 1, gap: 1 });
          put("log-pile-s", top[0] - 8, top[1] + 6, t, { rough: 1, gap: 1 });
        }
      } else if (r < 0.58 && woods) {
        // A hunters' cabin, fallen in: the way in is its open front and its fitted door.
        // Its floor (0.31 m up its foundation logs) at the highest ground under it, so the
        // terrain never shows through; its yard keeps clear of the two ways in (the side door,
        // +x, and the open end, +z).
        // Its floor is level with the highest ground: from the lowest, at most one step up. On
        // a slope it looks for a level spot a little way off (up to 40 m).
        const spot = [
          [0, 0],
          [25, 0],
          [-25, 0],
          [0, 25],
          [0, -25],
          [40, 40],
          [-40, -40],
        ].find(([ox, oz]) =>
          put("ruined-cabin", x + ox!, z + oz!, t, { sink: 0.31, rough: 0.34, gap: 3, top: true }),
        );
        if (spot) {
          const cx = x + spot[0]!,
            cz = z + spot[1]!;
          const at = (u: number, v: number) => {
            const [dx, dz] = turnXZ(u, v, t);
            return [cx + dx, cz + dz] as const;
          };
          put("outhouse", ...at(-7, 3), t, { rough: 1, gap: 1 });
          put("log-pile-s", ...at(-6, -6), t, { rough: 1, gap: 1 });
          put("campfire", ...at(5, 7), t, { rough: 0.8, gap: 1 });
        }
      } else if (r < 0.63 && (woods || cover === 2)) {
        // A logging camp: stacks to hide behind, the digger, the crew's container.
        if (put("log-stack", x, z, t, { rough: 1.5, gap: 2 })) {
          put("log-stack", x + 12, z + 3, turnOf(salt + 1), { rough: 1.5, gap: 2 });
          put("excavator", x - 10, z + 10, turnOf(salt + 2), { rough: 1.2 });
          put("rust-container", x + 4, z - 16, (t & 1) as Placement["turn"], { rough: 1.2 });
          put("log-pile-s", x - 12, z - 6, t, { rough: 1, gap: 1 });
          put("stump", x + 18, z - 8, t, { rough: 1, gap: 1 });
        }
      } else if (r < 0.67 && open) {
        // A container cache dropped in a field: a walk-in box of loot with a wreck beside it.
        if (put("rust-container", x, z, t, { rough: 1.2, gap: 3 })) {
          put("wreck-sedan", x + 3, z + 10, turnOf(salt + 3), { rough: 1, gap: 1 });
          put("oil-drums", x - 9, z + 2, t, { rough: 1, gap: 1 });
        }
      } else if (r < 0.7 && cover === 3) {
        // Two tank wagons left in a field (a siding long since lifted).
        if (put("rail-tank", x, z, (t & 1) as Placement["turn"], { rough: 1, gap: 2 })) {
          const [dx, dz] = t & 1 ? [13, 0] : [0, 13];
          put("rail-tank", x + dx, z + dz, (t & 1) as Placement["turn"], { rough: 1, gap: 0.3 });
          ring(x, z, 3, 12, 20, salt);
        }
      } else if (r < 0.76 && open) {
        if (put("wind-pump", x, z, t, { rough: 1, gap: 2 })) {
          put("hay-bales", x + 8, z + 5, t, { rough: 1, gap: 1 });
          put("log-pile-s", x - 6, z - 6, t, { rough: 1, gap: 1 });
        }
      }
    }

  // High-voltage lines across the country, from the Old Dam's power house.
  const LINES: Array<Array<[number, number]>> = [
    [
      [-2990, -380],
      [-1600, -800],
      [-200, -1150],
    ],
    [
      [-200, -1450],
      [1000, -1700],
      [1900, -1700],
    ],
    [
      [-2800, 0],
      [-2300, 1150],
      [-800, 1350],
      [700, 1450],
      // On to the city (2026-11-14): south of Southgate's fields, then up the east side to East
      // Yards' substation (layout.ts eastYards utilities).
      [1250, 1330],
      [1760, 1230],
      [1900, 700],
    ],
  ];
  for (const line of LINES)
    for (let k = 0; k + 1 < line.length; k++) {
      const [ax, az] = line[k]!,
        [bx, bz] = line[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      // The arms across the line: the model's arms run along its x.
      const turn = (Math.abs(bx - ax) > Math.abs(bz - az) ? 1 : 0) as Placement["turn"];
      for (let d = k === 0 ? 0 : 300; d <= len; d += 300) {
        // A pylon that cannot stand here (a road, a river, a farm) moves along up to 60 m,
        // then up to 24 m off the line (a span stays within the 420 m the wires are strung over).
        const nx = -(bz - az) / len,
          nz = (bx - ax) / len;
        let placed = false;
        for (const off of [0, 24, -24])
          for (const shift of [0, 20, -20, 40, -40, 60, -60]) {
            const g = (d + shift) / len;
            if (placed || g < 0 || g > 1) continue;
            placed = put(
              "pylon",
              ax + (bx - ax) * g + nx * off,
              az + (bz - az) * g + nz * off,
              turn,
              { rough: 2.5, gap: 2, poi: "power" },
            );
          }
      }
    }

  // Wrecked sedans on the verges of the mainland roads (the island has its own).
  let salt = 1_300_000;
  for (const road of meta.roads) {
    let walked = 0,
      next = 300 + hash(salt++, 1) * 500;
    for (let k = 0; k + 1 < road.points.length; k++) {
      const [ax, az] = road.points[k]!,
        [bx, bz] = road.points[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      while (walked + len > next) {
        const t = (next - walked) / len;
        next += 700 + hash(salt++, 2) * 600;
        const px = ax + (bx - ax) * t,
          pz = az + (bz - az) * t;
        if (pz > 3350) continue;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len,
          side = hash(salt, 3) < 0.5 ? -1 : 1;
        // On the shoulder (graded level 2 m past the edge; the bank starts beyond it).
        const x = px - dz * side * (road.width / 2 + 1.6),
          z = pz + dx * side * (road.width / 2 + 1.6);
        if (meta.pois.some((p) => Math.hypot(p.x - x, p.z - z) < poiReach(p))) continue;
        if (inTown(meta, x, z, 60) || bridgeDistance(meta, x, z) < 30) continue;
        const turn = (Math.abs(dx) > Math.abs(dz) ? 0 : 1) as Placement["turn"];
        const [w, d] = footAt("wreck-sedan", turn);
        if (!free(x - w / 2 - 1, z - d / 2 - 1, x + w / 2 + 1, z + d / 2 + 1)) continue;
        // Seated on the lowest corner: a wheel never hangs in the air on a sloping verge.
        let y = ctx.heightAt(x, z);
        for (const [cx, cz] of [
          [-w / 2, -d / 2],
          [w / 2, -d / 2],
          [-w / 2, d / 2],
          [w / 2, d / 2],
        ] as const)
          y = Math.min(y, ctx.heightAt(x + cx, z + cz));
        if (underwater(meta, x, z, y)) continue;
        out.push({
          model: "wreck-sedan",
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn,
          poi: "countryside",
        });
        add(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
      }
      walked += len;
    }
  }
}

/**
 * Free-ground placement for the landmarks: everything already in `out` as footprints in a 64 m
 * grid; `put` stands a model on the ground (lowest of nine points under it, `sink` into it, or
 * `y` when given) when the ground is dry, varies by no more than `rough` and nothing is within
 * `gap`; `clearOfRoads` keeps it off the road surfaces.
 */
function siteKit(ctx: Context, out: Placement[]) {
  const { meta } = ctx;
  const G = 64;
  const grid = new Map<number, Array<[number, number, number, number]>>();
  const cells = (x0: number, z0: number, x1: number, z1: number, f: (k: number) => void) => {
    for (let cz = Math.floor(z0 / G); cz <= Math.floor(z1 / G); cz++)
      for (let cx = Math.floor(x0 / G); cx <= Math.floor(x1 / G); cx++) f(cz * 4096 + cx);
  };
  const add = (x0: number, z0: number, x1: number, z1: number) =>
    cells(x0, z0, x1, z1, (k) => {
      const list = grid.get(k);
      if (list) list.push([x0, z0, x1, z1]);
      else grid.set(k, [[x0, z0, x1, z1]]);
    });
  const free = (x0: number, z0: number, x1: number, z1: number) => {
    let ok = true;
    cells(x0, z0, x1, z1, (k) => {
      if (ok)
        for (const [a, b, c, d] of grid.get(k) ?? [])
          if (x0 < c && x1 > a && z0 < d && z1 > b) ok = false;
    });
    return ok;
  };
  const mark = (p: Placement) => {
    const [w, d] = footAt(p.model, p.turn);
    add(p.x - w / 2, p.z - d / 2, p.x + w / 2, p.z + d / 2);
  };
  for (const p of out) mark(p);
  const put = (
    model: string,
    x: number,
    z: number,
    turn: Placement["turn"],
    {
      sink = 0,
      rough = 1.5,
      gap = 1.5,
      poi = "countryside",
      y = undefined as number | undefined,
      roads = true,
      // `top`: stand on the highest sampled ground, not the lowest. `apron`: also sample this
      // far round the footprint (a doorstep that must not stand above the floor).
      top = false,
      apron = 0,
      // `shore`: how far above a lake's level the ground must be (a dam's reservoir bench
      // stands 0.3 m above its water). `bridges`: keep off bridges and dam walls (a dam's
      // powerhouse checks its own distance from the wall).
      shore = 0.5,
      bridges = true,
    } = {},
  ) => {
    const [w, d] = footAt(model, turn);
    const x0 = x - w / 2,
      z0 = z - d / 2;
    if (!free(x0 - gap, z0 - gap, x0 + w + gap, z0 + d + gap)) return false;
    let low = Infinity,
      high = -Infinity;
    const n = apron > 0 ? 4 : 2;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const px = x0 - apron + ((w + 2 * apron) * i) / n,
          pz = z0 - apron + ((d + 2 * apron) * j) / n;
        const h = ctx.heightAt(px, pz);
        if (y === undefined && underwater(meta, px, pz, h, shore)) return false;
        if (roads && roadDistance(meta, px, pz, 8) < 5) return false;
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    if (y === undefined && high - low > rough) return false;
    if (roads && roadInRect(meta, x0 - 2, z0 - 2, x0 + w + 2, z0 + d + 2)) return false;
    if (bridges && bridgeDistance(meta, x, z) < Math.max(w, d) / 2 + 12) return false;
    if (onRunway(meta, x, z, Math.max(w, d) / 2 + 10)) return false;
    const p: Placement = {
      model,
      x: +x.toFixed(2),
      y: +(y ?? (top ? high : low) - sink).toFixed(2),
      z: +z.toFixed(2),
      turn,
      poi,
    };
    out.push(p);
    mark(p);
    return true;
  };
  /** The first of `n` hashed points within `r` of (cx, cz) where `fits` returns true. */
  const search = (
    cx: number,
    cz: number,
    r: number,
    salt: number,
    fits: (x: number, z: number) => boolean,
    n = 60,
  ) => {
    for (let k = 0; k < n; k++) {
      const a = hash(salt + k, 3) * Math.PI * 2,
        d = k === 0 ? 0 : r * Math.sqrt(hash(salt + k, 4));
      const x = cx + Math.cos(a) * d,
        z = cz + Math.sin(a) * d;
      if (fits(x, z)) return [x, z] as const;
    }
    return null;
  };
  return { put, free, mark, search, reserve: add };
}

/** Clear `w` × `d` metres of level (within `rough`), dry, road-free ground round (x, z)? */
function openPlot(
  ctx: Context,
  kit: ReturnType<typeof siteKit>,
  x: number,
  z: number,
  w: number,
  d: number,
  rough: number,
) {
  if (!kit.free(x - w / 2, z - d / 2, x + w / 2, z + d / 2)) return false;
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      const px = x - w / 2 + (w * i) / 4,
        pz = z - d / 2 + (d * j) / 4;
      const h = ctx.heightAt(px, pz);
      if (underwater(ctx.meta, px, pz, h) || roadDistance(ctx.meta, px, pz, 10) < 7) return false;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  return high - low <= rough && bridgeDistance(ctx.meta, x, z) > Math.max(w, d) / 2 + 20;
}

/**
 * Railways (owner, 2026-11-08: "audit the map … to look like H1Z1/PUBG/Verdansk": Verdansk's
 * train station, its quarry and lumber-yard lines and stranded carriages; Erangel's lines). Two
 * straight lines over the flattest open runs of the map: every 50 m row and column was scanned
 * for the longest stretch clear of water, rivers, towns, POIs, bridges and buildings
 * (scripts/br/map-audit, 2026-11-08). Line A comes in from the west edge to a freight yard on
 * Crossroads' western outskirts, line B from the military base's south-east out past East Works.
 * Track in 4 m sections on the ground; level-crossing signals where a road crosses; a train
 * stranded on each line; the yard's sidings hold wagons, a locomotive and the depot shed.
 */
const RAILWAYS: Array<{
  z: number;
  from: number;
  to: number;
  yard: "east" | "west";
  stranded: number;
}> = [
  { z: -1350, from: -4598, to: -560, yard: "east", stranded: -2600 },
  { z: 2350, from: 560, to: 4598, yard: "west", stranded: 2900 },
  // Line C (2026-11-14): from the Arena District's station along the coastal plain to the
  // freight yard at the bay (layout.ts arenaStation).
  { z: ARENA_STATION.trackZ, from: -1884, to: -660, yard: "east", stranded: -1250 },
];
/** Height of the rail top above a track section's origin (wheels stand on it). */
const RAIL_TOP = 0.3;
function railways(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  /** Track along z = `z` from x0 to x1; returns the rail-top height per 4 m section start. */
  const lay = (z: number, x0: number, x1: number) => {
    const tops = new Map<number, number>();
    let crossing = false;
    for (let s = x0; s + 4 <= x1; s += 4) {
      const x = s + 2;
      const h = Math.min(ctx.heightAt(s, z), ctx.heightAt(s + 4, z), ctx.heightAt(x, z));
      if (underwater(meta, x, z, h) || bridgeDistance(meta, x, z) < 25) continue;
      const y = h - 0.12;
      out.push({ model: "rail-track", x, y: +y.toFixed(2), z, turn: 0, poi: "rail" });
      tops.set(Math.round(s), y + RAIL_TOP);
      // A road over the line: signals either side, clear of the carriageway.
      const onRoad = roadDistance(meta, x, z, 8) < 4.5;
      if (onRoad && !crossing)
        for (const [dx, dz, turn] of [
          [-7, -4, 2],
          [7, 4, 0],
        ] as const) {
          const px = x + dx,
            pz = z + dz;
          if (roadDistance(meta, px, pz, 8) > 5)
            out.push({
              model: "rail-crossing",
              x: +px.toFixed(2),
              y: +ctx.heightAt(px, pz).toFixed(2),
              z: +pz.toFixed(2),
              turn,
              poi: "rail",
            });
        }
      crossing = onRoad;
    }
    return tops;
  };
  const topAt = (tops: Map<number, number>, x0: number, x: number) =>
    tops.get(x0 + Math.floor((x - x0) / 4) * 4);
  /** Rolling stock on a line: each `model` at x along the track, end to end. */
  const train = (tops: Map<number, number>, x0: number, z: number, x: number, cars: string[]) => {
    const LEN: Record<string, number> = {
      "diesel-loco": 16,
      boxcar: 13,
      "old-wagon": 12,
      "rail-tank": 12,
    };
    for (const model of cars) {
      const len = LEN[model]!;
      const y = Math.max(topAt(tops, x0, x) ?? -99, topAt(tops, x0, x + len - 1) ?? -99);
      if (y > -50)
        out.push({
          model,
          x: +(x + len / 2).toFixed(2),
          y: +y.toFixed(2),
          z,
          turn: 1,
          poi: "rail",
        });
      x += len + 1;
    }
  };
  for (const line of RAILWAYS) {
    const main = lay(line.z, line.from, line.to);
    train(main, line.from, line.z, line.stranded, [
      "diesel-loco",
      "boxcar",
      "boxcar",
      "rail-tank",
      "boxcar",
      "old-wagon",
    ]);
    // The freight yard at the line's end: two sidings beside the main line, wagons and a
    // locomotive on them, the depot shed and the yard's containers and drums.
    const dir = line.yard === "east" ? -1 : 1;
    const end = line.yard === "east" ? line.to : line.from;
    const s0 = line.yard === "east" ? end - 300 : end + 4,
      s1 = line.yard === "east" ? end - 4 : end + 300;
    const sid1 = lay(line.z + 6, s0, s1),
      sid2 = lay(line.z + 12, s0 + 40, s1 - 40);
    train(sid1, s0, line.z + 6, s0 + 30, ["boxcar", "boxcar", "boxcar", "old-wagon", "rail-tank"]);
    train(sid2, s0 + 40, line.z + 12, s0 + 140, ["diesel-loco", "boxcar", "boxcar"]);
    const kit = siteKit(ctx, out);
    const depot = kit.search(
      end + dir * 80,
      line.z + 40,
      120,
      8_000 + line.z,
      (x, z) => kit.put("rail-depot", x, z, 1, { rough: 0.9, gap: 2, poi: "rail" }),
      240,
    );
    const depotX = depot ? depot[0] : end + dir * 60;
    for (let k = 0; k < 4; k++)
      kit.put("container-40", depotX + dir * (40 + k * 4), line.z + 30, 1, {
        rough: 1.2,
        gap: 0.3,
        poi: "rail",
      });
    kit.put("oil-drums", depotX - dir * 16, line.z + 22, 0, { rough: 1, gap: 0.5, poi: "rail" });
    kit.put("pallets", depotX - dir * 20, line.z + 24, 0, { rough: 1, gap: 0.5, poi: "rail" });
    kit.put("ind-office-trailer", depotX + dir * 75, line.z + 30, 0, {
      rough: 1.2,
      gap: 1,
      poi: "rail",
    });
  }
}

/**
 * The map's missing landmarks (2026-11-08 audit against Verdansk, Erangel and H1Z1): a port at
 * Fisher's Cove (dockside cranes, a container yard, a coaster at the quay and a container ship at
 * anchor), the Old Dam's power station (switch house, transformers, smoke stacks: the pylon lines
 * start there), Central Hospital's main block, the military base's motor pool and firing range,
 * a car salvage yard (H1Z1's Coy's Car Salvage) and two graveyards: a chapel's and a ruined
 * church's on a rise (Erangel's Ruins).
 */
/**
 * Location polish (owner, 2026-11-09: "Redstone Quarry … should be like a mountain/sand hole";
 * Iron Peaks, Pine Ridge and Northstar "well designed … a realistic world"):
 *
 * - **Redstone Quarry**: the pit is now sunk 140 m into its own massif (build_world.py), with
 *   two haul roads. Rock faces stand at the toe of the bench walls (cover along each bench), and
 *   the floor gets a working pit's kit as cover: conveyors from the processing hall, excavators,
 *   dump trucks, spoil and gravel mounds, rock piles and containers, so the floor is no longer
 *   an open killing field.
 * - **Iron Peaks**: rock faces on the bare upper slopes (cover on the climb), an old mine
 *   entrance in its outcrop at the tree line, and a mountain hut below the summit ridge.
 * - **Pine Ridge**: a timber village round the cabins: log cabins and old huts, a lumber yard
 *   (log stacks and piles inside a board fence with broken sections), outhouses, a camp.
 */
/**
 * Location audit (owner, 2026-11-09: "audit Millhaven, Crossroads, Central Hospital, Old Dam,
 * ensure nothing is missing, improve so it feels like a complete map"; the hospital "enterable
 * and fun to play inside, like H1Z1/PUBG/Warzone's but our own touch"):
 *  - the hospital's rooms furnished (beds, wheelchairs, oxygen), floor by floor
 *    (art/br/fitout/locations.py builds the floors, stairs and rooms);
 *  - its forecourt a quarantine field hospital: ward and first-aid tents in rows, stretchers and
 *    oxygen between them, inside sandbag and barrier lines with a checkpoint at the gate;
 *  - car parks round the campus (lines, cars, lamps);
 *  - the Old Dam's reservoir a line of buoys upstream of the wall.
 * Millhaven's works and Crossroads' school and truck stop are town features (gridTown).
 */
function locationsAudit(out: Placement[], ctx: Context) {
  const hosp = out.find((p) => p.model === "hosp-er");
  const poi = ctx.meta.pois.find((p) => p.id === "central-hospital");
  if (hosp && poi) {
    // (The rooms are furnished by hospitalCampus since the 2026-11-13 mega hospital.)
    // The quarantine field hospital on the forecourt (in front of the emergency department,
    // beyond its ambulances), then car parks east and west of the campus.
    const put = groundPlacer(ctx, out, poi.id, hosp.x, hosp.z, 260);
    const fx = hosp.x,
      fz = hosp.z + 37;
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < 4; k++) {
        const x = fx - 27 + k * 18,
          z = fz + row * 20;
        if (put(row === 0 ? "army-tent" : "medical-tent", x, z, row === 0 ? 0 : 2, { margin: 1 })) {
          put("stretcher", x + 5, z + 1, 0, { margin: 0.3 });
          put("oxygen-tank", x + 5, z - 2.2, 0, { margin: 0.2 });
        }
      }
    for (const [dx, dz, m, t] of [
      [-40, 8, "sandbags", 1],
      [40, 8, "sandbags", 1],
      [-40, 34, "sandbags", 1],
      [40, 34, "sandbags", 1],
      [-20, 46, "jersey", 0],
      [20, 46, "jersey", 0],
      [0, 50, "checkpoint", 0],
      [-30, 52, "barbed-barrier", 0],
      [30, 52, "barbed-barrier", 0],
      [-8, -6, "container-20", 1],
      [8, -6, "container-20", 1],
      [-44, 22, "street-lamp", 1],
      [44, 22, "street-lamp", 1],
    ] as const)
      put(m, fx + dx, fz + dz, t as Placement["turn"], { margin: 0.5 });
    for (const side of [-1, 1]) {
      const cx = poi.x + side * 76,
        cz = poi.z + 10;
      for (let r = 0; r < 3; r++) {
        const z = cz - 16 + r * 16;
        if (!put("lot-lines", cx, z, 0, { margin: 0.3, onRoad: true })) continue;
        for (let k = 0; k < 6; k++)
          if (hash(9_300 + r * 11 + k, side + 3) < 0.6)
            put(
              hash(9_400 + r * 7 + k, side + 5) < 0.7 ? "car-sedan" : "car-pickup",
              cx - 15 + k * 6,
              z + (k % 2 ? 2.6 : -2.6),
              0,
              { margin: 0.2, onRoad: true },
            );
        put("street-lamp", cx + 20, z, 1, { margin: 0.2, onRoad: true });
      }
    }
  }
  prisonInterior(out, ctx);
  blackwaterKeep(out, ctx);
  blackwaterRocks(out, ctx);
  riverwoodWaterfront(out, ctx);
  baseFlightLine(out, ctx);
  summerCamp(out, ctx);
  // The Old Dam's reservoir: a line of buoys 30 m upstream of the wall (the lake south of it).
  const dam = ctx.meta.bridges.find((b) => b.id === "old-dam");
  const lake =
    dam &&
    ctx.meta.waterBodies.find(
      (w) => w.level > 50 && w.bounds[1] < dam.b[1] + 200 && w.bounds[3] > dam.a[1],
    );
  if (dam && lake) {
    const [ax, az] = dam.a,
      [bx, bz] = dam.b;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    // The reservoir's side of the wall (+z here: the upper lake lies south of it).
    const nx = -uz * Math.sign(lake.bounds[1] + lake.bounds[3] - az - bz || 1),
      nz = ux * Math.sign(lake.bounds[1] + lake.bounds[3] - az - bz || 1);
    for (let t = 30; t < len - 30; t += 12) {
      const x = ax + ux * t + nx * 30,
        z = az + uz * t + nz * 30;
      if (ctx.heightAt(x, z) > lake.level - 1) continue;
      out.push({
        model: "buoy",
        x: +x.toFixed(2),
        y: +(lake.level - 0.35).toFixed(2),
        z: +z.toFixed(2),
        turn: 0,
        poi: "shore",
      });
    }
  }
}

/**
 * Blackwater Prison's cell houses (prison.py, building-access-v10): bars on the barred cells
 * (half of them, alternating along each row and tier), a bunk in every cell. (The knoll's rim
 * rocks gave way to the mountains' in 2026-11-14: blackwaterRocks.)
 */
function prisonInterior(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "blackwater-prison");
  if (!poi || poi.padHeight === undefined) return;
  const F = [0.06, 4.9, 9.82],
    WX0 = 10.5,
    CELL_W = 14.5 / 4;
  for (const b of out.filter((p) => p.model === "prison-block" && p.poi === poi.id)) {
    const put = (model: string, lx: number, ly: number, lz: number, turn: number) => {
      const [dx, dz] = turnXZ(lx, lz, b.turn);
      out.push({
        model,
        x: +(b.x + dx).toFixed(2),
        y: +(b.y + ly).toFixed(2),
        z: +(b.z + dz).toFixed(2),
        turn: ((turn + b.turn) % 4) as Placement["turn"],
        poi: poi.id,
      });
    };
    for (const s of [-1, 1])
      for (let tier = 0; tier < 3; tier++)
        for (let k = 0; k < 4; k++) {
          const lo = s < 0 ? -(WX0 + (k + 1) * CELL_W) : WX0 + k * CELL_W;
          const cx = lo + CELL_W / 2;
          const barred = (k + (tier > 0 ? 1 : 0)) % 2 === 0;
          for (const [front, bunk] of [
            [-2.825, -4.3],
            [2.825, 4.3],
          ] as const) {
            if (barred) put("cell-bars", cx, F[tier]!, front, 0);
            put("prison-bed", lo + 0.65, F[tier]!, bunk, 0);
          }
        }
  }
}

/**
 * Riverwood's waterfront (location audit, 2026-11-09: the river town had nothing on its river):
 * the lumber mill on the north bank between the town and the main river (sawmill sheds, the
 * mill warehouse, log stacks and planks, the log loader, forklifts and trucks), and jetties
 * along the bank below it with motorboats and rowboats, scrap-wood shacks behind them.
 */
function riverwoodWaterfront(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "riverwood");
  if (!poi) return;
  const mx = poi.x - 300,
    mz = poi.z - 335;
  const put = groundPlacer(ctx, out, poi.id, mx, mz, 320);
  const mill: Array<[string, number, number, Placement["turn"]]> = [
    ["sawmill", -40, -10, 0],
    ["sawmill", -22, -10, 0],
    ["rural-quonset", 60, 5, 1],
    ["ind-office-trailer", -70, 30, 0],
    ["excavator", 0, 20, 1],
    ["semi-cab", 20, 40, 1],
    ["box-truck", 40, 40, 0],
    ["forklift", -8, -14, 0],
    ["forklift", 12, -4, 1],
    ["lot-light", -55, -40, 0],
    ["lot-light", 50, 30, 0],
  ];
  for (const [m, dx, dz, t] of mill) put(m, mx + dx, mz + dz, t, { margin: 1, flat: 1.4 });
  // The mill's warehouse: the first clear spot east of the sheds.
  for (const [dx, dz] of [
    [30, -30],
    [45, -45],
    [80, -20],
    [-60, -55],
    [110, 10],
  ])
    if (put("ind-warehouse-1", mx + dx!, mz + dz!, 0, { margin: 1, flat: 1.4 })) break;
  // The log yard: stacks in rows west of the sheds, planks by them.
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++)
      put("log-stack", mx - 95 + i * 9, mz - 30 + j * 14, 0, { margin: 0.6, flat: 1.2 });
  for (let k = 0; k < 6; k++)
    put("plank-stack", mx - 4 + (k % 3) * 4, mz + 8 + Math.floor(k / 3) * 5, 0, { margin: 0.4 });
  for (let k = 0; k < 5; k++) put("log", mx - 50 + k * 7, mz + 45, 1, { margin: 0.4 });
  // Jetties on the main river below the mill (marching south from mid-river to the bank).
  for (const [dx, salt] of [
    [-330, 1],
    [-240, 2],
    [-160, 3],
    [-90, 4],
  ] as const) {
    const end = seaPier(out, ctx, poi.x + dx, poi.z - 560, 0, 1, 0);
    if (!end) continue;
    const [ex, ez] = end;
    if (ctx.heightAt(ex + 6, ez - 14) < -0.4)
      out.push({
        model: "motorboat",
        x: +(ex + 6).toFixed(2),
        y: -0.2,
        z: +(ez - 14).toFixed(2),
        turn: (salt % 2 ? 0 : 2) as Placement["turn"],
        poi: "shore",
      });
    // (The bank is low: up the slope behind the jetty, where it is dry.)
    for (const back of [32, 40, 50])
      if (put("river-shack", ex - 9, ez + back, 0, { margin: 1, flat: 1.6 })) break;
  }
}

/**
 * Southern Military Base's flight line (2026-11-09 audit): between the compound's south gate and
 * the runway, open field hangars over parked trucks, a fuel truck and crates.
 */
function baseFlightLine(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "southern-military-base");
  if (!poi) return;
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z + 300, 160);
  for (const [dx, dz] of [
    [-70, 300],
    [-40, 300],
    [-100, 300],
    [30, 300],
    [60, 300],
  ]) {
    const x = poi.x + dx!,
      z = poi.z + dz!;
    if (!put("field-hangar", x, z, 0, { margin: 2, flat: 1.4 })) continue;
    // Parked under it (on its floor: the shed's own footprint is taken).
    const shed = out[out.length - 1]!;
    for (const [m, ox] of [
      ["mil-truck", -5],
      ["humvee", 4],
    ] as const)
      out.push({
        model: m,
        x: +(x + ox).toFixed(2),
        y: shed.y,
        z: +z.toFixed(2),
        turn: 0,
        poi: shed.poi,
      });
  }
  put("fuel-truck", poi.x - 10, poi.z + 290, 1, { margin: 1, flat: 1.4 });
  for (let k = 0; k < 4; k++)
    put("military-crate", poi.x - 20 + k * 3, poi.z + 315, 0, { margin: 0.3, flat: 1.2 });
}

/**
 * Murder Cabins' summer camp (2026-11-09 audit: sixty cabins scattered with no heart): on the
 * south shore of the lake north of the cabins, an abandoned camp round its campfire: a ring of
 * enterable cabins, the counsellors' cabin, tents, the archery range, the dock with canoes and the
 * boathouse shack; the camper van and a burned-out police car on the camp track (the night it
 * all went wrong).
 */
function summerCamp(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "murder-cabins");
  const lake = ctx.meta.waterBodies.find((w) => w.id === "lake-6");
  if (!poi || !lake) return;
  // The shore: north from the cabins until the lake.
  const sx = poi.x - 8;
  let sz = poi.z;
  while (sz > poi.z - 600 && ctx.coverAt(sx, sz) !== 0) sz -= 2;
  if (sz <= poi.z - 600) return;
  const cx = sx,
    cz = sz + 110;
  const put = groundPlacer(ctx, out, poi.id, cx, cz, 200);
  const at = (m: string, dx: number, dz: number, t: Placement["turn"], flat = 1.4, margin = 1) =>
    put(m, cx + dx, cz + dz, t, { margin, flat });
  // The campfire ring and the cabins round it (doors to the fire).
  at("campfire", 0, 0, 0, 1.2, 0.5);
  for (let k = 0; k < 6; k++)
    at(
      "log",
      Math.cos((k / 6) * Math.PI * 2) * 4.5,
      Math.sin((k / 6) * Math.PI * 2) * 4.5,
      (k % 2) as Placement["turn"],
      1.2,
      0.2,
    );
  for (let k = 0; k < 7; k++) {
    const a = -1.2 + (k / 6) * 2.4; // round the south side of the fire
    const r = 30;
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    const turn: Placement["turn"] = Math.abs(a) < 0.6 ? 2 : a > 0 ? 3 : 1;
    if (!at("camp-cabin", x, z, turn, 1.6, 1.5))
      at("camp-cabin", x * 1.25, z * 1.25, turn, 1.6, 1.5);
  }
  // The counsellors' cabin, tents and the latrines on the camp's west side.
  at("camp-cabin", -48, -12, 1, 1.6, 1.5);
  for (let k = 0; k < 4; k++)
    at("camp-gear", -44 + (k % 2) * 8, 20 + Math.floor(k / 2) * 9, 0, 1.2, 0.8);
  at("outhouse", -60, 35, 1, 1.2, 0.5);
  at("outhouse", -60, 39, 1, 1.2, 0.5);
  for (let k = 0; k < 4; k++)
    at("picnic-table", 12 + (k % 2) * 5, -14 - Math.floor(k / 2) * 5, 0, 1.2, 0.5);
  // The archery range east of the fire: targets in a row, hay bales behind them.
  for (let k = 0; k < 5; k++) {
    at("archery-target", 75, -20 + k * 6, 1, 1.2, 0.3);
    at("hay-bales", 80, -20 + k * 6, 1, 1.2, 0.3);
  }
  // The camp track: the camper van left with its doors open, a burned-out police car.
  at("camper-van", -20, 70, 1, 1.4, 1);
  at("burned-police-a", -8, 78, 0, 1.4, 1);
  at("wreck-car", 10, 72, 1, 1.4, 1);
  // The dock out into the lake (deck ~0.8 m over the water), canoes at it and on the beach,
  // the boathouse shack on the shore.
  out.push({
    model: "camp-dock",
    x: +sx.toFixed(2),
    y: +(lake.level + 0.8 - 4.28).toFixed(2),
    z: +(sz - 9).toFixed(2),
    turn: 0,
    poi: "shore",
  });
  for (const [dx, dz] of [
    [-7, -8],
    [7, -12],
    [9, -5],
  ] as const)
    if (ctx.coverAt(sx + dx, sz + dz) === 0)
      out.push({
        model: "canoe",
        x: +(sx + dx).toFixed(2),
        y: +(lake.level - 0.2).toFixed(2),
        z: +(sz + dz).toFixed(2),
        turn: 0,
        poi: "shore",
      });
  for (let k = 0; k < 3; k++)
    put("canoe", sx - 16 + k * 2.2, sz + 14, 0, { margin: 0.2, flat: 1.2 });
  put("swamp-shack", sx + 18, sz + 14, 0, { margin: 1, flat: 1.6 });
}

/**
 * Roads through buildings (owner, 2026-11-11: "audit the roads again … find issues like this and
 * fix across the map"): a street that runs in at one wall and out at the other (Millhaven's
 * factory stood across a 7 m road, the airfield's hangars across its service roads), or along
 * inside a wall a metre or more into the carriageway (2026-11-22, "asfalt road that can be walk
 * into"). The
 * building moves to the nearest free spot off the road (up to 60 m, turned a quarter if that
 * fits), or stays. A
 * driveway that ends inside a building (at a hangar door) is not a road through it.
 */
function roadsThroughBuildings(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  // Each road's bounding box: most roads are nowhere near a given building.
  const boxes = meta.roads.map((r) => {
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of r.points) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    return [x0, z0, x1, z1] as const;
  });
  // The centreline, and the carriageway a metre inside either edge (2026-11-22: a corner
  // standing 1–3 m into the asphalt, the road running on into the wall): each road's segments
  // at the three offsets, worked out once, and a coarse grid of where they run. A building is
  // tested only against the segments whose cells it touches, in their order along the road,
  // so the sums are the very ones the full scan made (load-time audit 2026-11-24: the scan
  // was 1.4 s of every island build, client and server).
  const OFFSETS = [0, -2.5, 2.5] as const;
  const CELL = 48;
  const lanes = meta.roads.map((r) => {
    const n = Math.max(0, r.points.length - 1);
    const segs = OFFSETS.map(() => new Float64Array(n * 4));
    const cells = new Map<number, number[]>();
    for (let k = 1; k < r.points.length; k++) {
      const [px, pz] = r.points[k - 1]!,
        [qx, qz] = r.points[k]!;
      const l = Math.hypot(qx - px, qz - pz) || 1;
      let sx0 = Infinity,
        sz0 = Infinity,
        sx1 = -Infinity,
        sz1 = -Infinity;
      OFFSETS.forEach((off, o) => {
        const ox = (-(qz - pz) / l) * off,
          oz = ((qx - px) / l) * off;
        const ax = px + ox,
          az = pz + oz,
          bx = qx + ox,
          bz = qz + oz;
        segs[o]!.set([ax, az, bx, bz], (k - 1) * 4);
        sx0 = Math.min(sx0, ax, bx);
        sx1 = Math.max(sx1, ax, bx);
        sz0 = Math.min(sz0, az, bz);
        sz1 = Math.max(sz1, az, bz);
      });
      for (let cx = Math.floor(sx0 / CELL); cx <= Math.floor(sx1 / CELL); cx++)
        for (let cz = Math.floor(sz0 / CELL); cz <= Math.floor(sz1 / CELL); cz++) {
          const key = (cx + 1024) * 2048 + cz + 1024;
          const list = cells.get(key);
          if (list) list.push(k - 1);
          else cells.set(key, [k - 1]);
        }
    }
    return { segs, cells };
  });
  // And which roads come near each 256 m square (by their bounding boxes): a building is
  // tested against those alone. (Any road that qualifies makes the answer, so their order
  // does not matter.)
  const ROAD_CELL = 256;
  const roadCells = new Map<number, number[]>();
  boxes.forEach(([bx0, bz0, bx1, bz1], i) => {
    for (let cx = Math.floor(bx0 / ROAD_CELL); cx <= Math.floor(bx1 / ROAD_CELL); cx++)
      for (let cz = Math.floor(bz0 / ROAD_CELL); cz <= Math.floor(bz1 / ROAD_CELL); cz++) {
        const key = (cx + 1024) * 2048 + cz + 1024;
        const list = roadCells.get(key);
        if (list) list.push(i);
        else roadCells.set(key, [i]);
      }
  });
  const candidates: number[] = [];
  const nearRoads = new Set<number>();
  const through = (x: number, z: number, w: number, d: number) => {
    const x0 = x - w / 2 + 0.5,
      x1 = x + w / 2 - 0.5,
      z0 = z - d / 2 + 0.5,
      z1 = z + d / 2 - 0.5;
    nearRoads.clear();
    for (let cx = Math.floor(x0 / ROAD_CELL); cx <= Math.floor(x1 / ROAD_CELL); cx++)
      for (let cz = Math.floor(z0 / ROAD_CELL); cz <= Math.floor(z1 / ROAD_CELL); cz++) {
        const list = roadCells.get((cx + 1024) * 2048 + cz + 1024);
        if (list) for (const i of list) nearRoads.add(i);
      }
    for (const i of nearRoads) {
      const r = meta.roads[i]!,
        [bx0, bz0, bx1, bz1] = boxes[i]!;
      if (bx1 < x0 || bx0 > x1 || bz1 < z0 || bz0 > z1) continue;
      // The segments near the building (any segment whose box meets the building's is among
      // them), in order along the road.
      const { segs, cells } = lanes[i]!;
      candidates.length = 0;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const list = cells.get((cx + 1024) * 2048 + cz + 1024);
          if (list) for (const k of list) candidates.push(k);
        }
      candidates.sort((a, b) => a - b);
      let inside = 0;
      for (const seg of segs) {
        let along = 0;
        for (let c = 0; c < candidates.length; c++) {
          const k = candidates[c]!;
          if (c > 0 && k === candidates[c - 1]) continue;
          const ax = seg[k * 4]!,
            az = seg[k * 4 + 1]!,
            bx = seg[k * 4 + 2]!,
            bz = seg[k * 4 + 3]!;
          if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1) continue;
          if (Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
          along += clippedLength(ax, az, bx, bz, x0, z0, x1, z1);
        }
        inside = Math.max(inside, along);
      }
      if (inside < 4) continue;
      const ends = [r.points[0]!, r.points[r.points.length - 1]!].some(
        ([ex, ez]) => ex > x0 - 3 && ex < x1 + 3 && ez > z0 - 3 && ez < z1 + 3,
      );
      if (!ends) return true;
    }
    return false;
  };
  const moved: Placement[] = [];
  for (let i = out.length - 1; i >= 0; i--) {
    const p = out[i]!;
    const foot = FOOT[p.model];
    if (!foot || !(ENTRANCE_APRONS[p.model] || foot[0] * foot[1] >= 150)) continue;
    if (entranceSiteIndex.has(`${p.model}:${p.x}:${p.z}`)) continue;
    const [w, d] = footAt(p.model, p.turn);
    // (The road index first: most buildings have no road near them at all.)
    if (!roadInRect(meta, p.x - w / 2, p.z - d / 2, p.x + w / 2, p.z + d / 2)) continue;
    if (!through(p.x, p.z, w, d)) continue;
    out.splice(i, 1);
    moved.push(p);
  }
  if (!moved.length) return;
  const kit = siteKit(ctx, out);
  for (const p of moved) {
    let done = false;
    // Nearest first, out to 60 m, either way round, with 5 m clear round it for the paths to
    // its doors; else it stays where it was (a landmark with a road along its wall is better
    // than none).
    for (let ring = 1; ring <= 30 && !done; ring++)
      for (let k = 0; k < ring * 8 && !done; k++)
        for (const turn of [p.turn, ((p.turn + 1) & 3) as Placement["turn"]]) {
          const [w, d] = footAt(p.model, turn);
          const a = (k / (ring * 8)) * Math.PI * 2;
          const x = p.x + Math.cos(a) * ring * 2,
            z = p.z + Math.sin(a) * ring * 2;
          if (through(x, z, w, d)) continue;
          done = kit.put(p.model, x, z, turn, { poi: p.poi, rough: 0.8, apron: 2, gap: 5 });
          if (done) break;
        }
    if (!done) out.push(p);
  }
}

/**
 * Location upgrades (owner, 2026-11-11: "upgrade the Quarry area, its a big spot with potential,
 * the deadspace needs to be fixed and so the players can somehow leave the hole from more ways.
 * Upgrade the dam area … alot of deadspace. The separate island (East Works) needs to be
 * upgraded as well"). Built from the island's existing, enterable models; the world builder
 * (build_world.py) adds the terrain they stand on: the quarry's access ramps, scree and spoil
 * heaps, the dam's powerhouse yard, East Works' larger pad.
 */
/**
 * Keep the ground in front of a just-placed building's doors clear (a pallet or a parked
 * lorry dropped there blocked the way in): 6 m out from each doorway, 5 m wide.
 */
function reserveDoors(kit: ReturnType<typeof siteKit>, p: Placement | undefined) {
  if (!p) return;
  for (const [lx, lz] of ENTRANCE_APRONS[p.model] ?? []) {
    const [dx, dz] = turnXZ(lx, lz, p.turn);
    const len = Math.hypot(dx, dz) || 1;
    const ox = p.x + dx + (dx / len) * 3,
      oz = p.z + dz + (dz / len) * 3;
    kit.reserve(ox - 3, oz - 3, ox + 3, oz + 3);
  }
}

/** Redstone Quarry's pit (build_world.py): radius, wall share, benches. */
const QUARRY_PIT = { R: 850, WALL: 0.55, BENCHES: 6 } as const;
const quarryWobble = (a: number) =>
  1 + 0.1 * Math.sin(2 * a + 1.1) + 0.06 * Math.sin(3 * a + 2.3) + 0.035 * Math.sin(5 * a + 0.4);
/** The six access ramps' angles (build_world.py: between the haul roads' entries). */
const QUARRY_RAMPS = Array.from(
  { length: 6 },
  (_, k) => Math.atan2(-0.6, 0.8) + ((k + 0.5) * Math.PI) / 3,
);
/** Distance (m) across the nearest access ramp's centre line from (x, z), the quarry at (qx, qz). */
function quarryRampDistance(qx: number, qz: number, x: number, z: number) {
  const a = Math.atan2(z - qz, x - qx),
    r = Math.hypot(x - qx, z - qz);
  let best = Infinity;
  for (const a0 of QUARRY_RAMPS)
    if (Math.cos(a - a0) > 0) best = Math.min(best, Math.abs(Math.sin(a - a0)) * r);
  return best;
}
/** Offsets (m) tried round a wanted spot, nearest first: rings 12 m apart out to 72 m. */
const NEARBY: Array<[number, number]> = [[0, 0]];
for (let ring = 1; ring <= 6; ring++)
  for (let k = 0; k < ring * 6; k++) {
    const a = (k / (ring * 6)) * Math.PI * 2 + ring * 0.4;
    NEARBY.push([Math.cos(a) * ring * 12, Math.sin(a) * ring * 12]);
  }
const turnOfSalt = (salt: number) => (Math.floor(hash(salt, 7) * 4) % 4) as Placement["turn"];
type KitOpts = Parameters<ReturnType<typeof siteKit>["put"]>[4];

function quarryUpgrade(out: Placement[], ctx: Context) {
  const q = ctx.meta.pois.find((p) => p.id === "redstone-quarry");
  if (!q) return;
  const kit = siteKit(ctx, out);
  const { R, WALL, BENCHES } = QUARRY_PIT;
  const floorR = R * (1 - WALL);
  const at = (a: number, r: number) =>
    [q.x + Math.cos(a) * r * quarryWobble(a), q.z + Math.sin(a) * r * quarryWobble(a)] as const;
  /** Off the access ramps (12 m wide) and their shoulders: they are the ways out. */
  const clearOfRamps = (x: number, z: number, half: number) =>
    quarryRampDistance(q.x, q.z, x, z) > half + 12;
  const putXZ = (model: string, x: number, z: number, turn: Placement["turn"], o: KitOpts = {}) => {
    const [w, d] = footAt(model, turn);
    if (!clearOfRamps(x, z, Math.hypot(w, d) / 2)) return false;
    return kit.put(model, x, z, turn, { poi: q.id, rough: 2.5, gap: 2, ...o });
  };
  const put = (model: string, a: number, r: number, turn: Placement["turn"], o: KitOpts = {}) => {
    const [x, z] = at(a, r);
    return putXZ(model, x, z, turn, o);
  };
  /** An enterable building near (a, r): level, its doorsteps at the ground; the nearest fit. */
  const building = (
    model: string,
    a: number,
    r: number,
    turn: Placement["turn"],
    reach = NEARBY.length,
  ) => {
    const [x, z] = at(a, r);
    for (const [dx, dz] of NEARBY.slice(0, reach))
      if (putXZ(model, x + dx, z + dz, turn, { rough: 0.8, apron: 2, gap: 4 })) {
        reserveDoors(kit, out[out.length - 1]);
        return true;
      }
    return false;
  };
  const near = (
    model: string,
    a: number,
    r: number,
    turn: Placement["turn"],
    o: KitOpts = {},
    reach = 19,
  ) => {
    const [x, z] = at(a, r);
    for (const [dx, dz] of NEARBY.slice(0, reach))
      if (putXZ(model, x + dx, z + dz, turn, o)) return true;
    return false;
  };

  // The floor's districts, between the spoil heaps (build_world.py) round the processing hall
  // in the middle (quarry()).
  // The crushing line: screening halls by the hall, conveyors out to the stockpiles.
  building("factory-hall", 0.55, 120, 1);
  building("factory-hall", 2.6, 115, 0);
  for (let i = 0; i < 4; i++) {
    const a = 0.45 + i * 1.57;
    for (let k = 0; k < 3; k++)
      near("conveyor", a, 140 + k * 44, (i % 2) as Placement["turn"], { rough: 4, gap: 0.5 }, 7);
    for (let k = 0; k < 4; k++)
      near(
        "gravel-mound",
        a + (k - 1.5) * 0.07,
        285 + hash(9_900 + i, k) * 25,
        turnOfSalt(9_910 + i * 4 + k),
        {
          sink: 0.2,
          rough: 4,
        },
      );
  }
  // The site office compound (enterable): portable offices, garages, a quonset, a jersey fence.
  for (const [model, a, r, t] of [
    ["ind-office-trailer", 4.35, 200, 1],
    ["ind-office-trailer", 4.45, 200, 1],
    ["ind-office-trailer", 4.4, 225, 0],
    ["garage", 4.25, 240, 0],
    ["garage", 4.3, 240, 0],
    ["rural-quonset", 4.55, 235, 1],
    ["ind-generic-2", 4.5, 260, 0],
  ] as const)
    building(model, a, r, t as Placement["turn"]);
  for (let k = 0; k < 8; k++) near("jersey", 4.25 + k * 0.035, 180, 1, { gap: 0.3 }, 3);
  near("floodlight", 4.2, 190, 0);
  near("floodlight", 4.6, 215, 0);
  near("security-booth", 4.22, 178, 1, { gap: 1 }, 7);
  near("transformer-booth", 4.6, 250, 0, { rough: 1, gap: 2 });
  // The crushers at the conveyors' heads, ore carts by the sheds and the stockpiles.
  for (let i = 0; i < 4; i++)
    near("stone-crusher", 0.45 + i * 1.57 + 0.12, 112, (i % 2) as Placement["turn"], {
      rough: 1.5,
      gap: 3,
    });
  for (let k = 0; k < 12; k++)
    near(
      "mine-cart",
      hash(9_990 + k, 1) * Math.PI * 2,
      130 + hash(9_990 + k, 2) * 200,
      (k % 2) as Placement["turn"],
      { gap: 1.5, rough: 1 },
      7,
    );
  // The workshop and stores (enterable).
  building("ind-smith", 1.75, 230, 0);
  building("ind-warehouse-4", 1.95, 300, 1);
  building("ind-warehouse-3", 5.5, 180, 0);
  building("shed", 1.7, 260, 1);
  building("shed", 5.6, 215, 0);
  // Fuel depot: tanks inside a jersey ring, the bowser, drums.
  for (let k = 0; k < 3; k++) near("fuel-tank", 5.25 + k * 0.06, 300, 0, { gap: 1 });
  near("fuel-truck", 5.35, 330, 1);
  for (let k = 0; k < 5; k++)
    near("oil-drums", 5.2 + k * 0.045, 330 + (k % 2) * 6, turnOfSalt(9_930 + k));
  for (let k = 0; k < 10; k++) near("jersey", 5.15 + k * 0.035, 285, 0, { gap: 0.3 }, 3);
  // The truck park: haul trucks and excavators in rows (cover between them).
  for (let row = 0; row < 3; row++)
    for (let k = 0; k < 5; k++)
      near(
        row === 1 ? "excavator" : "dump-truck",
        0.65 + k * 0.06,
        300 + row * 20,
        row === 1 ? 1 : 0,
        { gap: 1.5 },
        4,
      );
  // Container yard: rows with gaps to run through, some stacked two high.
  for (let row = 0; row < 4; row++)
    for (let k = 0; k < 7; k++) {
      if (hash(9_950 + row, k) < 0.2) continue;
      const model =
        hash(9_960 + row, k) < 0.35 ? "rust-container" : k % 3 ? "container-40" : "container-20";
      const before = out.length;
      if (
        near(model, 3.3 + k * 0.045, 250 + row * 15, 0, { gap: 1.5 }, 2) &&
        hash(9_970 + row, k) < 0.3
      ) {
        const base = out[before]!;
        // (Two high: a 20 ft box on a 20 ft box: CONTAINER_STACK.)
        if (base.model === "container-20")
          out.push({ ...base, y: +(base.y + CONTAINER_STACK).toFixed(2) });
      }
    }
  // Floodlight masts round the floor's edge; machines and cover scattered over it.
  for (let k = 0; k < 18; k++)
    near("floodlight", (k / 18) * Math.PI * 2 + 0.1, floorR - 25, turnOfSalt(9_980 + k));
  const cover: Array<[string, number]> = [
    ["rock-cluster", 40],
    ["rock-big-1", 14],
    ["rock-big-2", 14],
    ["cable-reel", 10],
    ["con-pipe-long", 12],
    ["pipe-stack", 8],
    ["cement-pallet", 10],
    ["tires", 8],
    ["scrap-pile", 8],
    ["excavator", 3],
    ["dump-truck", 4],
  ];
  let salt = 10_000;
  for (const [model, count] of cover)
    for (let placed = 0, tries = 0; placed < count && tries < count * 15; tries++) {
      salt++;
      const a = hash(salt, 1) * Math.PI * 2,
        r = 90 + Math.sqrt(hash(salt, 2)) * (floorR - 120);
      if (put(model, a, r, turnOfSalt(salt), { gap: 3, rough: 3 })) placed++;
    }

  // The rest of the floor in lots ~55 m apart, each a cluster to fight from: machines at
  // work, container stacks, stockpiles, pipe lay-downs, boulders, a hut with its drums.
  for (let gx = -floorR; gx <= floorR; gx += 55)
    for (let gz = -floorR; gz <= floorR; gz += 55) {
      salt++;
      const jx = gx + (hash(salt, 1) - 0.5) * 24,
        jz = gz + (hash(salt, 2) - 0.5) * 24;
      const rr = Math.hypot(jx, jz);
      if (rr < 110 || rr > floorR - 40) continue;
      const x = q.x + jx,
        z = q.z + jz;
      const t = turnOfSalt(salt),
        o = { gap: 2.5, rough: 3 };
      const kind = Math.floor(hash(salt, 3) * 6);
      if (kind === 0) {
        putXZ("excavator", x, z, t, o);
        putXZ("dump-truck", x + 9, z + 4, t, o);
        putXZ("rock-cluster", x - 7, z + 6, turnOfSalt(salt + 1), o);
      } else if (kind === 1) {
        for (let k = 0; k < 3; k++) {
          const m = hash(salt, 10 + k) < 0.4 ? "rust-container" : "container-40";
          putXZ(m, x, z + k * 7.5, 0, { ...o, gap: 1.5 });
        }
      } else if (kind === 2) {
        putXZ("gravel-mound", x, z, t, { ...o, sink: 0.2, rough: 4 });
        putXZ("gravel-mound", x + 10, z - 5, turnOfSalt(salt + 2), { ...o, sink: 0.2, rough: 4 });
        putXZ("cable-reel", x - 8, z + 6, t, o);
      } else if (kind === 3) {
        for (let k = 0; k < 3; k++) putXZ("con-pipe-long", x + k * 3, z, 0, { ...o, gap: 0.5 });
        putXZ("pipe-stack", x + 2, z + 8, 1, o);
        putXZ("cement-pallet", x - 5, z + 6, 0, o);
      } else if (kind === 4) {
        putXZ("rock-big-2", x, z, t, { ...o, rough: 4 });
        putXZ("rock-cluster", x + 9, z + 3, turnOfSalt(salt + 3), o);
        putXZ("rock-big-1", x - 6, z - 8, turnOfSalt(salt + 4), { ...o, rough: 4 });
      } else {
        if (putXZ("shed", x, z, t, { rough: 0.8, apron: 2, gap: 4 })) {
          reserveDoors(kit, out[out.length - 1]);
          putXZ("oil-drums", x + 6, z + 2, t, o);
          putXZ("floodlight", x - 6, z - 4, t, o);
        } else putXZ("scrap-pile", x, z, t, o);
      }
    }

  // The benches: something to fight from every ~60 m round each one (rock outcrops, abandoned
  // machines, a container, sandbag nests at the edge), and a hut now and then.
  for (let k = 0; k < BENCHES; k++) {
    const r = R * (1 - (WALL * (k + 0.62)) / BENCHES); // the middle of bench k's tread
    const n = Math.round((2 * Math.PI * r) / 60);
    for (let i = 0; i < n; i++) {
      salt++;
      const a = ((i + hash(salt, 1) * 0.5) / n) * Math.PI * 2;
      const roll = hash(salt, 2);
      const model =
        roll < 0.3
          ? "rock-cluster"
          : roll < 0.42
            ? "rock-big-1"
            : roll < 0.52
              ? "rock-big-2"
              : roll < 0.64
                ? "sandbags"
                : roll < 0.72
                  ? "excavator"
                  : roll < 0.8
                    ? "dump-truck"
                    : roll < 0.87
                      ? "rust-container"
                      : roll < 0.93
                        ? "shed"
                        : "cable-reel";
      if (model === "shed") building("shed", a, r, turnOfSalt(salt), 7);
      else
        near(model, a, r + (hash(salt, 3) - 0.5) * 16, turnOfSalt(salt), { gap: 3, rough: 3 }, 7);
    }
  }
  // The access ramps: a checkpoint where each leaves the rim (a booth, barriers, a floodlight)
  // and a watchtower over the pit beside it.
  QUARRY_RAMPS.forEach((a0, k) => {
    const [x, z] = at(a0, R + 24);
    const [nx, nz] = [-Math.sin(a0), Math.cos(a0)];
    const o = { poi: q.id, rough: 2.5, gap: 1 };
    for (const s of [1, -1]) {
      for (let j = 0; j < NEARBY.length && j < 7; j++)
        if (
          kit.put(
            s > 0 ? "checkpoint" : k % 2 ? "watchtower" : "guard-tower",
            x + nx * s * 18 + NEARBY[j]![0] / 3,
            z + nz * s * 18 + NEARBY[j]![1] / 3,
            turnOfSalt(10_500 + k),
            o,
          )
        )
          break;
      for (let j = 0; j < 3; j++)
        kit.put("jersey", x + nx * s * (11 + j * 2.4), z + nz * s * (11 + j * 2.4), 0, {
          ...o,
          gap: 0.2,
        });
      kit.put(
        "floodlight",
        x + nx * s * 26 + Math.cos(a0) * 8,
        z + nz * s * 26 + Math.sin(a0) * 8,
        0,
        { ...o, rough: 3 },
      );
    }
  });
}

/** The Old Dam: the powerhouse below its wall, the switchyard and keepers' houses on the bench above. */
function damUpgrade(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const dam = meta.bridges.find((b) => b.id === "old-dam");
  if (!dam) return;
  const kit = siteKit(ctx, out);
  const [ax, az] = dam.a,
    [bx, bz] = dam.b;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len,
    uz = (bz - az) / len;
  const mx = (ax + bx) / 2,
    mz = (az + bz) / 2;
  // The reservoir: the highest lake by the wall (as build_world.py). `d` > 0 is downstream.
  const res = meta.waterBodies
    .filter(
      (w) =>
        w.bounds[0] - 400 < mx &&
        mx < w.bounds[2] + 400 &&
        w.bounds[1] - 400 < mz &&
        mz < w.bounds[3] + 400,
    )
    .sort((p, r) => r.level - p.level)[0];
  if (!res) return;
  // The spillway section in the middle of the wall (bridges.ts DAM): the USACE gravity dam,
  // turned to the axis when processed, its crest on the wall's, its foot under the ground.
  // First, so the site's kit keeps clear of its powerhouse.
  if (dam.solid) {
    const S = DAM.spillway;
    out.push({
      model: S.model,
      x: +((ax + bx) / 2 + uz * S.crest).toFixed(2),
      y: +(dam.deck - S.road).toFixed(2),
      z: +((az + bz) / 2 - ux * S.crest).toFixed(2),
      turn: 0,
      poi: "old-dam",
    });
  }
  let nx = -uz,
    nz = ux;
  const rcx = (res.bounds[0] + res.bounds[2]) / 2 - ax,
    rcz = (res.bounds[1] + res.bounds[3]) / 2 - az;
  if (rcx * nx + rcz * nz > 0) [nx, nz] = [-nx, -nz];
  const P = (t: number, d: number) => [ax + ux * t + nx * d, az + uz * t + nz * d] as const;
  const turnAlong = (Math.abs(ux) > Math.abs(uz) ? 1 : 0) as Placement["turn"];
  const turnAcross = (turnAlong ? 0 : 1) as Placement["turn"];
  // (The reservoir's bench stands 0.3 m above its water: build_world.py.)
  const base = { poi: "countryside", rough: 1.2, gap: 2, shore: 0.2 };
  /** The first fit near (t, d); `wall`: keep the footprint this far below the wall's axis. */
  const near = (
    model: string,
    t: number,
    d: number,
    turn: Placement["turn"],
    o: KitOpts = {},
    reach = 19,
    wall = 0,
  ) => {
    const [x0, z0] = P(t, d);
    const [w, dd] = footAt(model, turn);
    for (const [dx, dz] of NEARBY.slice(0, reach)) {
      const x = x0 + dx,
        z = z0 + dz;
      const across = (x - ax) * nx + (z - az) * nz;
      if (wall && across - Math.abs(turn === turnAlong ? dd : w) / 2 < wall) continue;
      if (kit.put(model, x, z, turn, { ...base, ...(wall ? { bridges: false } : {}), ...o }))
        return true;
    }
    return false;
  };
  const building = (model: string, t: number, d: number, turn: Placement["turn"], wall = 0) => {
    const ok = near(model, t, d, turn, { rough: 0.8, apron: 2, gap: 4 }, NEARBY.length, wall);
    if (ok) reserveDoors(kit, out[out.length - 1]);
    return ok;
  };
  const mid = len / 2;
  // Below the wall (build_world.py: a level yard 12-50 m out, between the wall and the lower
  // lake): the powerhouse along its foot, the turbine hall and transformer house beside it.
  // (The wall is 16 m thick: the yard begins 4 m clear of its face.)
  // (The yard is ~35 m deep: the long halls lie along the wall.)
  // (The powerhouse and its penstocks are the spillway model's since 2026-11-14; the halls
  // stand beyond its ends, clear of the battered face, bridges.ts DAM.)
  const face = 34; // the face's toe on the yard: 8 m + (56 − 32.5) m × DAM.slope
  building("factory-hall", mid + 85, 46, turnAlong, face);
  building("factory-hall", mid - 85, 46, turnAlong, face);
  building("ind-substation", mid - 130, 44, turnAlong, face);
  building("ind-office-trailer", mid + 130, 44, turnAlong, face);
  for (const dt of [-120, -70, 70, 120]) near("floodlight", mid + dt, 38, turnAlong, {}, 7, face);
  for (const [m, dt] of [
    ["box-truck", 55],
    ["car-pickup", 125],
    ["cable-reel", -55],
    ["oil-drums", -90],
    ["pipe-stack", 110],
  ] as const)
    near(m, mid + dt, 44, turnAcross, { gap: 1.5, rough: 2 }, 7, face);
  // Above it, on the reservoir's bench: the switchyard (transformers in rows, kiosks, pylons
  // carrying the lines away), the keepers' houses, the boathouse, gatehouses at both ends.
  // (Clear of the lakeside road, which crosses the bench east of the middle.)
  const yard = 230;
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 3; j++)
      near("transformer", yard + i * 10, -35 - j * 8, turnAlong, { gap: 0.5 }, 1);
  for (let k = 0; k < 3; k++)
    near("transformer-kiosk", yard - 10 + k * 18, -62, turnAlong, { gap: 1 }, 3);
  for (let k = 0; k < 14; k++) near("jersey", yard - 20 + k * 6, -22, turnAlong, { gap: 0.3 }, 1);
  near("pylon", yard - 30, -85, turnAlong, { rough: 3 });
  near("pylon", yard + 100, -90, turnAlong, { rough: 3 });
  near("transformer-booth", yard + 35, -72, turnAlong, { rough: 1, gap: 2 });
  near("transformer-booth", yard - 25, -50, turnAcross, { rough: 1, gap: 2 });
  // The treatment works: settling basins on the bench, by the reservoir it draws on.
  near("treatment-plant", 470, -80, turnAlong, { rough: 1.5, gap: 3 }, NEARBY.length);
  // Chemical tanks by the powerhouse (below the wall).
  near("chemical-tank", mid + 64, 46, turnAlong, { rough: 1.5 }, 7, face);
  near("chemical-tank", mid + 72, 46, turnAlong, { rough: 1.5 }, 7, face);
  near("ind-substation", yard + 70, -40, turnAlong, { rough: 0.8, apron: 2, gap: 4 });
  for (const [m, t, d, turn] of [
    ["rural-house", 660, -62, turnAcross],
    ["house", 708, -66, turnAcross],
    ["garage", 684, -44, turnAcross],
    ["shed", 632, -78, turnAlong],
    ["control-post", 165, -40, turnAlong],
    ["control-post", len - 60, -55, turnAlong],
  ] as const)
    building(m, t, d, turn);
  for (const [t, s] of [
    [95, 1],
    [len - 70, -1],
  ] as const) {
    near("checkpoint", t, -16, turnAlong, { rough: 2 }, 7);
    near("security-booth", t - s * 14, -26, turnAlong, { rough: 1.5, gap: 1 }, 7);
    near("road-barrier", t + s * 8, -14, turnAcross, { rough: 2, gap: 0.5 }, 3);
    near("floodlight", t - s * 10, -20, turnAlong, { rough: 3 }, 7);
  }
  for (let k = 0; k < 4; k++)
    near(k % 2 ? "car-pickup" : "car-sedan", mid - 30 + k * 7, -30, turnAcross, { gap: 1 }, 3);
  // The boathouse at the bench's edge, its dock out on the water.
  for (const t of [mid - 20, mid + 60, mid - 200, mid + 250]) {
    let edge = -60;
    for (; edge > -200; edge -= 4) {
      const [x, z] = P(t, edge);
      if (ctx.heightAt(x, z) < res.level) break;
    }
    if (edge <= -200) continue;
    if (!near("river-shack", t, edge + 12, turnAlong, { rough: 0.8, apron: 1, gap: 3 }, 7))
      continue;
    const [x, z] = P(t, edge - 6);
    // (Its deck 0.8 m above the water, as at the summer camp.)
    kit.put("camp-dock", x, z, turnAcross, {
      ...base,
      poi: "shore",
      y: +(res.level + 0.8 - 4.28).toFixed(2),
      roads: false,
      gap: 1,
    });
    break;
  }
  // Cover over the bench.
  let salt = 11_000;
  for (const [model, count] of [
    ["rock-cluster", 12],
    ["cable-reel", 6],
    ["pipe-stack", 6],
    ["oil-drums", 6],
    ["container-20", 4],
    ["sandbags", 6],
  ] as const)
    for (let placed = 0, tries = 0; placed < count && tries < count * 15; tries++) {
      salt++;
      const t = 120 + hash(salt, 1) * (len - 240),
        d = -20 - hash(salt, 2) * 80;
      if (near(model, t, d, turnOfSalt(salt), { gap: 3, rough: 2 }, 1)) placed++;
    }
}

/** East Works and its island east of the Riverwood channel. */
function eastWorksUpgrade(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const poi = meta.pois.find((p) => p.id === "east-works");
  if (!poi) return;
  const kit = siteKit(ctx, out);
  const opts = { poi: poi.id, rough: 1.2, gap: 3 };
  const near = (
    model: string,
    dx: number,
    dz: number,
    turn: Placement["turn"],
    o: KitOpts = {},
    reach = 19,
  ) => {
    for (const [ox, oz] of NEARBY.slice(0, reach))
      if (kit.put(model, poi.x + dx + ox, poi.z + dz + oz, turn, { ...opts, ...o })) return true;
    return false;
  };
  const building = (model: string, dx: number, dz: number, turn: Placement["turn"]) => {
    // (The approaches level too: a route into the long hall starts 4 m outside its wall.)
    const ok = near(model, dx, dz, turn, { rough: 0.8, apron: 5, gap: 5 }, NEARBY.length);
    if (ok) reserveDoors(kit, out[out.length - 1]);
    return ok;
  };
  // The works' second ring (the pad is 600 m across now, level to 255 m out): the factory and
  // its stacks to the east, a warehouse street to the south, the tank farm to the west, a rail
  // loading yard to the north.
  building("ind-factory", 195, 20, 0);
  near("smoke-stacks", 175, -55, 0, { rough: 2 });
  building("ind-building-10", 140, 130, 1);
  for (const [m, dx, dz, t] of [
    ["ind-warehouse-4", -40, 165, 0],
    ["ind-warehouse-4", 35, 185, 0],
    ["warehouse", -125, 160, 1],
    ["factory-hall", 75, 215, 0],
    ["ind-smith", -15, 220, 0],
    ["ind-warehouse-5", -195, 110, 0],
    ["ind-warehouse-3", -205, -150, 0],
    ["ind-loadbay", -30, -190, 1],
    ["ind-office-trailer", 120, -170, 1],
    ["garage", 135, -175, 0],
  ] as const)
    building(m, dx, dz, t);
  for (const [dx, dz] of [
    [-190, -40],
    [-215, 10],
    [-190, 55],
  ] as const)
    near("ind-tank-2", dx, dz, 0, { rough: 1, gap: 2 });
  for (let k = 0; k < 4; k++) near("fuel-tank", -235 + k * 11, -95, 0, { gap: 1 }, 7);
  building("ind-substation", -150, -125, 0);
  near("transformer-booth", -125, -140, 0, { rough: 1, gap: 2 });
  for (let k = 0; k < 4; k++)
    near("chemical-tank", -160 + k * 5, -90, 0, { gap: 1, rough: 1.5 }, 7);
  near("security-booth", -20, -255, 0, { gap: 1 }, 19);
  for (let k = 0; k < 4; k++) near("mine-cart", -70 + k * 3, -150, 0, { gap: 0.5 }, 7);
  // The loading yard: a gantry over container rows, a tower crane.
  near("gantry-crane", 50, -150, 0, { rough: 2 });
  for (let row = 0; row < 3; row++)
    for (let k = 0; k < 6; k++)
      if (hash(12_000 + row, k) > 0.25)
        near(
          hash(12_010 + row, k) < 0.4 ? "rust-container" : "container-40",
          30 + row * 14,
          -200 + k * 9,
          1,
          { gap: 1 },
          1,
        );
  // The rest of the pad in lots ~65 m apart: a workshop or store (enterable) with its yard,
  // or an open yard (containers, a lorry at the dock, pallets).
  let salt = 12_100;
  const shops = [
    "ind-warehouse-1",
    "ind-warehouse-3",
    "ind-smith",
    "factory-hall",
    "rural-quonset",
    "garage",
    "ind-office-trailer",
    "ind-building-1",
  ] as const;
  for (let gx = -250; gx <= 250; gx += 65)
    for (let gz = -250; gz <= 250; gz += 65) {
      salt++;
      const jx = gx + (hash(salt, 1) - 0.5) * 20,
        jz = gz + (hash(salt, 2) - 0.5) * 20;
      if (Math.hypot(jx, jz) < 90 || Math.hypot(jx, jz) > 245) continue;
      const t = (turnOfSalt(salt) % 2) as Placement["turn"];
      if (hash(salt, 3) < 0.6) {
        const m = shops[Math.floor(hash(salt, 4) * shops.length)]!;
        if (!near(m, jx, jz, t, { rough: 0.8, apron: 2, gap: 5 }, 7)) continue;
        reserveDoors(kit, out[out.length - 1]);
        const [w, d] = footAt(m, t);
        near("pallets", jx + w / 2 + 4, jz, 0, { gap: 1 }, 3);
        near("oil-drums", jx - w / 2 - 4, jz + 3, 0, { gap: 1 }, 3);
        near(
          hash(salt, 5) < 0.5 ? "box-truck" : "car-pickup",
          jx,
          jz + d / 2 + 7,
          ((t + 1) % 2) as Placement["turn"],
          { gap: 1 },
          3,
        );
      } else {
        for (let k = 0; k < 4; k++)
          near(
            hash(salt, 10 + k) < 0.4 ? "rust-container" : "container-40",
            jx,
            jz + k * 7,
            0,
            { gap: 1.5 },
            1,
          );
        near("semi-cab", jx + 16, jz, 1, { gap: 1 }, 3);
        near("reefer-trailer", jx + 16, jz + 12, 0, { gap: 1 }, 3);
        near("forklift", jx - 10, jz + 4, 0, { gap: 1 }, 3);
      }
    }
  // Yard dressing: trucks, forklifts, pallets, floodlights.
  for (const [model, count] of [
    ["semi-cab", 3],
    ["reefer-trailer", 3],
    ["box-truck", 3],
    ["forklift", 6],
    ["pallets", 12],
    ["cable-reel", 6],
    ["floodlight", 10],
    ["oil-drums", 8],
    ["jersey", 14],
    ["pipe-stack", 6],
  ] as const)
    for (let placed = 0, tries = 0; placed < count && tries < count * 20; tries++) {
      salt++;
      const a = hash(salt, 1) * Math.PI * 2,
        d = 40 + Math.sqrt(hash(salt, 2)) * 210;
      if (near(model, Math.cos(a) * d, Math.sin(a) * d, turnOfSalt(salt), { gap: 2 }, 1)) placed++;
    }

  eastWorksFloor(out, ctx, poi);

  // The island round the works: a coastal battery on the east coast (bunkers, sandbag nests and
  // towers behind hesco walls) and a radar station on its highest ground.
  const land = (x: number, z: number) => ctx.heightAt(x, z) > 3;
  let k = 0;
  for (let z = poi.z - 900; z < poi.z + 900; z += 150) {
    // The coast: east from the works until the sea, then back to the first flat ground.
    let x = poi.x + 300;
    while (x < poi.x + 2000 && land(x, z)) x += 6;
    if (x >= poi.x + 2000 || x < poi.x + 320) continue;
    const kind = k++ % 3;
    const model = kind === 0 ? "coastal-bunker" : kind === 1 ? "sandbags" : "guard-tower";
    for (let back = 40; back < 220; back += 10) {
      const bx = x - back;
      // (The bunker is a scan with its own dune round it: it stands in the slope.)
      if (
        !kit.put(model, bx, z, 1, {
          poi: "countryside",
          rough: model === "coastal-bunker" ? 4 : 2.5,
          gap: 2,
        })
      )
        continue;
      for (let j = -2; j <= 2; j++)
        kit.put("hesco", bx + 6, z + j * 1.4, 0, { poi: "countryside", rough: 3, gap: 0 });
      if (kind === 1)
        kit.put("military-crate", bx - 4, z + 3, 0, { poi: "countryside", rough: 2.5, gap: 0.5 });
      break;
    }
  }
  // A fishing harbour on the island's shore nearest the works: the old pier and the wharf out
  // over the water (decks 1.2 m above the sea), the fish shacks and the diner behind.
  const DECK = { "old-pier": 6.6, wharf: 3.0 } as const;
  harbour: for (const [dx, dz] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const)
    for (const off of [0, 120, -120, 240, -240, 360, -360]) {
      const [px, pz] = [-dz, dx];
      let x = poi.x + px * off,
        z = poi.z + pz * off,
        step = 0;
      while (step < 1200 && ctx.heightAt(x, z) > 0.3) {
        x += dx * 4;
        z += dz * 4;
        step += 4;
      }
      if (step < 320 || step >= 1200) continue;
      // Deep water ahead, low land behind, for both decks side by side.
      const ok = (o: number) =>
        ctx.heightAt(x + px * o + dx * 34, z + pz * o + dz * 34) < -2 &&
        ctx.heightAt(x + px * o + dx * 18, z + pz * o + dz * 18) < -1 &&
        ctx.heightAt(x + px * o - dx * 20, z + pz * o - dz * 20) > 0.6 &&
        ctx.heightAt(x + px * o - dx * 20, z + pz * o - dz * 20) < 4;
      if (!ok(0) || !ok(30) || !ok(-25)) continue;
      const turn = (dx !== 0 ? 1 : 0) as Placement["turn"];
      // The deck level with the ground at its landward end (1 m in), so it is walked onto, never
      // climbed (the wharf's shed stood 0.9 m above the beach: no way in), at least 0.9 m up.
      const LONG = { "old-pier": 40, wharf: 30 } as const;
      const at = (model: "old-pier" | "wharf", o: number, ahead: number) => {
        const back = ahead - LONG[model] / 2 + 1;
        const land = ctx.heightAt(x + px * o + dx * back, z + pz * o + dz * back);
        const deck = Math.max(0.9, Math.min(2.5, land));
        return kit.put(model, x + px * o + dx * ahead, z + pz * o + dz * ahead, turn, {
          poi: "shore",
          y: +(deck - DECK[model]).toFixed(2),
          roads: false,
          gap: 1,
        });
      };
      if (!at("old-pier", 0, 17)) continue;
      at("wharf", 32, 10);
      for (const [m, o] of [
        ["river-shack", -14],
        ["river-shack", -6],
        ["shed", 12],
        ["rural-diner", 36],
      ] as const)
        for (let back = 20; back < 70; back += 6)
          if (
            kit.put(
              m,
              x + px * o - dx * back,
              z + pz * o - dz * back,
              ((turn + (dz > 0 || dx > 0 ? 2 : 0)) & 3) as Placement["turn"],
              {
                poi: "countryside",
                rough: 0.8,
                apron: 1.5,
                gap: 2,
              },
            )
          )
            break;
      for (const o of [-8, 8, 24])
        kit.put("motorboat", x + px * o + dx * 30, z + pz * o + dz * 30, turn, {
          poi: "shore",
          y: -0.2,
          roads: false,
          gap: 1,
        });
      break harbour;
    }
  let best: [number, number, number] | null = null;
  for (let x = poi.x - 900; x < poi.x + 1200; x += 25)
    for (let z = poi.z - 900; z < poi.z + 900; z += 25) {
      if (Math.hypot(x - poi.x, z - poi.z) < 400) continue;
      const h = ctx.heightAt(x, z);
      if (!best || h > best[2]) best = [x, z, h];
    }
  if (best) {
    const [x, z] = best;
    const o = { poi: "countryside", rough: 3, gap: 2 };
    const at = (
      model: string,
      dx: number,
      dz: number,
      turn: Placement["turn"],
      more: KitOpts = {},
    ) => {
      for (const [ox, oz] of NEARBY.slice(0, 19))
        if (kit.put(model, x + dx + ox, z + dz + oz, turn, { ...o, ...more })) return true;
      return false;
    };
    at("radio-tower", 0, 0, 0);
    at("radar-truck", 22, 6, 1);
    at("sat-dish", -20, 10, 0);
    at("command-post", 5, -32, 0, { rough: 0.8, apron: 2, gap: 4 });
    for (let j = 0; j < 6; j++) {
      const a = (j / 6) * Math.PI * 2;
      at("sandbags", Math.cos(a) * 45, Math.sin(a) * 45, (j % 2) as Placement["turn"], {
        rough: 2.5,
      });
    }
  }
}

function locationPolish(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const poi = (id: string) => meta.pois.find((p) => p.id === id);
  const turnOf = (salt: number) => (Math.floor(hash(salt, 7) * 4) % 4) as Placement["turn"];
  const quarry = poi("redstone-quarry");
  if (quarry) {
    const kit = siteKit(ctx, out);
    const R = 850, // the pit's radius (build_world.py q_rad) and its walls' share of it
      WALL = 0.55,
      BENCHES = 6;
    const wobble = (a: number) =>
      1 +
      0.1 * Math.sin(2 * a + 1.1) +
      0.06 * Math.sin(3 * a + 2.3) +
      0.035 * Math.sin(5 * a + 0.4);
    const at = (a: number, r: number) =>
      [quarry.x + Math.cos(a) * r * wobble(a), quarry.z + Math.sin(a) * r * wobble(a)] as const;
    const opts = { poi: quarry.id, roads: false, rough: 3, gap: 2 };
    // Rock faces at the toe of each bench wall, every ~70 m round it, sunk 2 m (on the haul
    // roads there is no wall: the ground above is not 12 m higher, so none stands there).
    for (let k = 1; k < BENCHES; k++) {
      const r = R * (1 - (WALL * (k + 0.2)) / BENCHES);
      const n = Math.round((2 * Math.PI * r) / 70);
      for (let i = 0; i < n; i++) {
        const a = ((i + hash(9_100 + k, i) * 0.4) / n) * Math.PI * 2;
        const [x, z] = at(a, r),
          [ux, uz] = at(a, r + 28);
        // (Not on the scree, about 13 m over those 28 m, nor by the access ramps: those are the
        // ways out of the pit, quarryUpgrade.)
        if (ctx.heightAt(ux, uz) - ctx.heightAt(x, z) < 18) continue;
        if (quarryRampDistance(quarry.x, quarry.z, x, z) < 22) continue;
        // "relief": rock sunk into the slope it stands against (br-static-world allows it).
        kit.put("quarry-face", x, z, turnOf(9_200 + k * 97 + i), {
          ...opts,
          poi: "relief",
          sink: 2,
          rough: 6,
        });
      }
    }
    // The floor: conveyors fanning out from the processing hall, machines and spoil.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      kit.put(
        "conveyor",
        quarry.x + Math.cos(a) * 90,
        quarry.z + Math.sin(a) * 90,
        i % 2 ? 1 : 0,
        opts,
      );
    }
    const floorKit: Array<[string, number]> = [
      ["excavator", 6],
      ["dump-truck", 7],
      ["gravel-mound", 10],
      ["rock-cluster", 18],
      ["rock-big-2", 8],
      ["container-40", 4],
      ["con-pipe-long", 4],
      ["cable-reel", 4],
      ["oil-drums", 4],
    ];
    let salt = 9_300;
    for (const [model, count] of floorKit)
      for (let placed = 0, tries = 0; placed < count && tries < count * 12; tries++) {
        salt++;
        const a = hash(salt, 1) * Math.PI * 2,
          r = 60 + hash(salt, 2) * (R * (1 - WALL) - 80);
        const [x, z] = at(a, r);
        if (quarryRampDistance(quarry.x, quarry.z, x, z) < 20) continue;
        if (
          kit.put(model, x, z, turnOf(salt), { ...opts, sink: model === "gravel-mound" ? 0.2 : 0 })
        )
          placed++;
      }
    // Machines on the benches (where the faces are worked) and trucks on the haul roads.
    for (let k = 1; k < BENCHES; k++)
      for (let i = 0; i < 2; i++) {
        salt++;
        const a = hash(salt, 3) * Math.PI * 2;
        const r = R * (1 - (WALL * (k + 0.55)) / BENCHES);
        const [x, z] = at(a, r);
        if (quarryRampDistance(quarry.x, quarry.z, x, z) < 20) continue;
        kit.put(i ? "dump-truck" : "excavator", x, z, turnOf(salt), opts);
      }
  }
  const peaks = poi("iron-peaks");
  if (peaks) {
    const kit = siteKit(ctx, out);
    let placed = 0;
    // (Up to 470 m and 40 faces since the massif grew, 2026-11-11.)
    for (let k = 0; k < 600 && placed < 40; k++) {
      const a = hash(9_500 + k, 1) * Math.PI * 2,
        d = 120 + hash(9_500 + k, 2) * 1300;
      const x = peaks.x + Math.cos(a) * d,
        z = peaks.z + Math.sin(a) * d;
      const h = ctx.heightAt(x, z);
      if (h < 170 || h > 470) continue;
      if (
        kit.put("quarry-face", x, z, turnOf(9_500 + k), {
          poi: "relief",
          sink: 3,
          rough: 9,
          gap: 6,
        })
      )
        placed++;
    }
    // Layered cliffs on the high faces and scree boulders on the slopes below (the owner's
    // 2026-11-11 downloads: a scanned sea cliff, a boulder and a granite rock).
    for (let k = 0, cliffs = 0; k < 900 && cliffs < 16; k++) {
      const a = hash(9_550 + k, 1) * Math.PI * 2,
        d = 150 + hash(9_550 + k, 2) * 1300;
      const x = peaks.x + Math.cos(a) * d,
        z = peaks.z + Math.sin(a) * d;
      const h = ctx.heightAt(x, z);
      if (h < 240 || h > 540) continue;
      if (
        kit.put("sea-cliff", x, z, turnOf(9_550 + k), {
          poi: "relief",
          sink: 4,
          rough: 9,
          gap: 12,
        })
      )
        cliffs++;
    }
    for (let k = 0, rocks = 0; k < 1_200 && rocks < 60; k++) {
      const a = hash(9_600 + k, 1) * Math.PI * 2,
        d = 100 + hash(9_600 + k, 2) * 1400;
      const x = peaks.x + Math.cos(a) * d,
        z = peaks.z + Math.sin(a) * d;
      const h = ctx.heightAt(x, z);
      if (h < 110 || h > 480) continue;
      const model = k % 3 ? "rock-scan-15" : "big-boulder";
      if (kit.put(model, x, z, turnOf(9_600 + k), { poi: "relief", sink: 0.5, rough: 3, gap: 5 }))
        rocks++;
    }
    for (let k = 0, mines = 0; k < 300 && mines < 2; k++) {
      const a = hash(9_700 + k, 1) * Math.PI * 2,
        d = 300 + hash(9_700 + k, 2) * 900;
      const x = peaks.x + Math.cos(a) * d,
        z = peaks.z + Math.sin(a) * d;
      const h = ctx.heightAt(x, z);
      if (h < 120 || h > 200) continue;
      if (
        kit.put("mine-entrance", x, z, turnOf(9_700 + k), {
          poi: "relief",
          sink: 4,
          rough: 10,
          gap: 8,
        })
      )
        mines++;
    }
    for (let k = 0, huts = 0; k < 2_000 && huts < 2; k++) {
      const a = hash(9_800 + k, 1) * Math.PI * 2,
        d = 150 + hash(9_800 + k, 2) * 700;
      const x = peaks.x + Math.cos(a) * d,
        z = peaks.z + Math.sin(a) * d;
      if (ctx.heightAt(x, z) < 110) continue;
      if (
        kit.put("old-hut", x, z, turnOf(9_800 + k), {
          poi: peaks.id,
          rough: 0.6,
          gap: 4,
          top: true,
          sink: 0.06,
          apron: 1.5,
        })
      )
        huts++;
    }
  }
  const ridge = poi("pine-ridge");
  if (ridge) {
    // Pine Ridge's rock band over the creek (build_world.py MORE_RELIEF, 2026-11-11): cliffs
    // and boulders along the ridge's steep south side, as the concept draws grey rock there.
    const rocks = siteKit(ctx, out);
    for (const [bx, bz] of [
      [-1551, -2542],
      [-703, -2542],
      [-1150, -2620],
    ] as const) {
      for (let k = 0, n = 0; k < 400 && n < 6; k++) {
        const a = hash(9_850 + k, Math.round(bx)) * Math.PI * 2,
          d = 60 + hash(9_851 + k, Math.round(bx)) * 380;
        const x = bx + Math.cos(a) * d,
          z = bz + Math.sin(a) * d;
        const s0 = ctx.heightAt(x - 12, z),
          s1 = ctx.heightAt(x + 12, z),
          s2 = ctx.heightAt(x, z - 12),
          s3 = ctx.heightAt(x, z + 12);
        // On the slopes (over 4 m across 24 m), not on the crest or the creek's flats.
        if (Math.max(s0, s1, s2, s3) - Math.min(s0, s1, s2, s3) < 4) continue;
        if (
          rocks.put("sea-cliff", x, z, turnOf(9_850 + k), {
            poi: "relief",
            sink: 4,
            rough: 9,
            gap: 10,
          })
        )
          n++;
      }
      for (let k = 0, n = 0; k < 400 && n < 8; k++) {
        const a = hash(9_870 + k, Math.round(bx)) * Math.PI * 2,
          d = 40 + hash(9_871 + k, Math.round(bx)) * 420;
        const x = bx + Math.cos(a) * d,
          z = bz + Math.sin(a) * d;
        const model = k % 2 ? "big-boulder" : "rock-scan-15";
        if (
          rocks.put(model, x, z, turnOf(9_870 + k), { poi: "relief", sink: 0.5, rough: 3, gap: 5 })
        )
          n++;
      }
    }
    const kit = siteKit(ctx, out);
    const opts = { poi: ridge.id, gap: 2.5 };
    // The lumber yard: a 40 × 30 m level plot, its log stacks and piles inside a board fence
    // with a gate gap and broken boards (ways in), near the hamlet's middle.
    const yard = kit.search(ridge.x, ridge.z, 260, 9_900, (x, z) =>
      openPlot(ctx, kit, x, z, 46, 36, 1.4),
    );
    if (yard) {
      const [cx, cz] = yard;
      const y = Math.min(
        ...[-20, 0, 20].flatMap((dx) => [-15, 0, 15].map((dz) => ctx.heightAt(cx + dx, cz + dz))),
      );
      for (let i = 0; i < 15; i++) {
        const x = cx - 19.04 + i * 2.72;
        for (const [z, side] of [
          [cz - 15, 0],
          [cz + 15, 1],
        ] as const) {
          if (side === 1 && (i === 7 || i === 8)) continue; // the gate
          const model = hash(9_950 + side, i) < 0.15 ? "privacy-fence-broken" : "privacy-fence";
          kit.put(model, x + 1.36, z, 0, { ...opts, gap: 0, y, rough: 9 });
        }
      }
      for (let i = 0; i < 11; i++)
        for (const x of [cx - 20.4, cx + 20.4]) {
          const model =
            hash(9_960, i + (x > cx ? 20 : 0)) < 0.15 ? "privacy-fence-broken" : "privacy-fence";
          kit.put(model, x, cz - 13.64 + i * 2.72, 1, { ...opts, gap: 0, y, rough: 9 });
        }
      for (const [dx, dz, model, turn] of [
        [-12, -7, "log-stack", 1],
        [-12, 6, "log-stack", 1],
        [-2, -7, "log-stack", 1],
        [8, 6, "log-pile-s", 0],
        [12, -6, "log-pile-s", 0],
        [3, 6, "log-pile-s", 1],
        [14, 3, "excavator", 1],
      ] as const)
        kit.put(model, cx + dx, cz + dz, turn as Placement["turn"], {
          ...opts,
          gap: 0.5,
          rough: 1.8,
        });
    }
    // Log cabins and old huts round the hamlet, each with a log pile and an outhouse.
    let homes = 0;
    for (let k = 0; k < 1_200 && homes < 9; k++) {
      const a = hash(10_000 + k, 1) * Math.PI * 2,
        d = 60 + hash(10_000 + k, 2) * 380;
      const x = ridge.x + Math.cos(a) * d,
        z = ridge.z + Math.sin(a) * d;
      const model = homes % 3 === 2 ? "old-hut" : "log-cabin";
      const turn = turnOf(10_000 + k);
      // Set on the highest ground under it, the floor just above it: on lower ground the
      // terrain would come up through the floorboards.
      const floor = model === "log-cabin" ? 0.15 : 0.06;
      if (
        !kit.put(model, x, z, turn, {
          ...opts,
          rough: 0.5,
          gap: 6,
          top: true,
          sink: floor,
          apron: 1.5,
        })
      )
        continue;
      homes++;
      kit.put("log-pile-s", x + 6, z + 2, 1, { ...opts, rough: 1 });
      if (homes % 2) kit.put("outhouse", x - 7, z - 5, turnOf(10_100 + k), { ...opts, rough: 0.8 });
    }
    // A camp at the edge of the trees.
    const camp = kit.search(ridge.x + 200, ridge.z - 120, 160, 10_200, (x, z) =>
      openPlot(ctx, kit, x, z, 18, 18, 1.2),
    );
    if (camp)
      for (const [dx, dz, model, turn] of [
        [0, 0, "campfire", 0],
        [-5, 3, "tent-canvas", 1],
        [5, 4, "tent-canvas", 3],
        [0, -5, "picnic-table", 0],
        [6, -4, "log", 1],
      ] as const)
        kit.put(model, camp[0] + dx, camp[1] + dz, turn as Placement["turn"], {
          ...opts,
          gap: 0.3,
          rough: 1.5,
        });
  }
}

/**
 * The estates and the south-west coast (owner, 2026-11-11: "upgrade the city/beach/some big
 * houses in the zone spread out", the hill mansion and the retail lot east of Central Hospital,
 * the villa in the Old Dam's loop, the compound east of Pine Ridge, and "a super big yacht that
 * the user can enter and find loot"). The concept map draws these; the island had forest and
 * bare sand there. Level sites for the villas come from build_world.py ESTATE_SITES.
 *
 * - Villas (`pool-villa`, enterable on two floors, its own pool on the podium) at Murder
 *   Cabins' two estates, in the Old Dam's loop and on the hill east of the Hospital, each with
 *   a fountain by its steps, cars and parasols by the pool.
 * - Modern houses (`modern-house`, enterable on two floors) round Murder Cabins' estates, on
 *   the slope over Fisher's Cove and behind the west beach, each with a pool and a car.
 * - The west beach: lifeguard towers, parasols, surfboards and a beach bar along the sand.
 * - Fisher's Cove: the super yacht at the end of its own pier in the harbour channel.
 * - East of the Hospital: a retail and logistics park (terminal, warehouses, a strip mall,
 *   car parks). East of Pine Ridge: a lumber lodge (timber halls, a barn, log cabins).
 */
const ESTATE_VILLAS: Array<[number, number, Placement["turn"]]> = [
  [-2230, 1600, 0],
  [-2190, 2210, 2],
  [-2060, -110, 1],
  [3490, -1855, 3],
];
function estates(out: Placement[], ctx: Context) {
  const kit = siteKit(ctx, out);
  const at = (
    model: string,
    bx: number,
    bz: number,
    turn: Placement["turn"],
    dx: number,
    dz: number,
    t: number,
    opts: Parameters<typeof kit.put>[4] = {},
  ) => {
    const [ox, oz] = turnXZ(dx, dz, turn);
    return kit.put(model, bx + ox, bz + oz, ((turn + t) & 3) as Placement["turn"], {
      gap: 0.5,
      rough: 1.5,
      poi: "estate",
      ...opts,
    });
  };
  // ---- Villas.
  ESTATE_VILLAS.forEach(([cx, cz, turn], i) => {
    const site = kit.search(cx, cz, 18, 9_100 + i * 37, (x, z) =>
      kit.put("pool-villa", x, z, turn, { rough: 1.0, gap: 3, poi: "estate" }),
    );
    if (!site) return;
    const v = out[out.length - 1]!;
    // By the west steps (local -20.4..-17.35, z 2.4..3.6): the fountain and the cars.
    at("fountain", v.x, v.z, turn, -23.5, -2.5, 1);
    at(i % 2 ? "cadillac" : "car-cruiser", v.x, v.z, turn, -25.5, 8, 0);
    at("car-sedan", v.x, v.z, turn, -25.5, 13, 0);
    // Parasols on the podium by the pool (lawn 1.57 m up).
    for (const dz of [-5, -1])
      at("parasol", v.x, v.z, turn, -14.5, dz, 0, { y: +(v.y + 1.57).toFixed(2), gap: 0.2 });
  });
  // ---- Modern houses: a pool behind (the glazed south front, +z), a car by the front door.
  const modern = (cx: number, cz: number, r: number, salt: number, n: number) => {
    let placed = 0;
    for (let k = 0; k < n * 4 && placed < n; k++) {
      const turn = (Math.floor(hash(salt + k, 5) * 4) & 3) as Placement["turn"];
      const site = kit.search(cx, cz, r, salt + k * 61, (x, z) =>
        kit.put("modern-house", x, z, turn, { rough: 0.6, gap: 4, poi: "estate" }),
      );
      if (!site) continue;
      placed++;
      const h = out[out.length - 1]!;
      // Clear of the front door's path (x -4.0) and the annex door's (x 16.0).
      at("swimming-pool", h.x, h.z, turn, 4.5, 19.5, 0, { rough: 1.2 });
      at("parasol", h.x, h.z, turn, -9.5, 15, 0);
      at(hash(salt, k) < 0.5 ? "car-pickup" : "car-sedan", h.x, h.z, turn, -11, 12, 1);
    }
  };
  // On their level sites (ESTATE_SITES), then on the slope over Fisher's Cove.
  modern(-2080, 1760, 6, 9_300, 1);
  modern(-2360, 1920, 6, 9_400, 1);
  modern(-2030, 2080, 6, 9_500, 1);
  modern(-2420, 1700, 6, 9_550, 1);
  modern(-3790, 3120, 170, 9_600, 3);
  // ---- The west beach (C6-B8): the sand is a strip at the water's edge; every ~220 m a
  // lifeguard tower, parasols and surfboards; a beach bar midway; beach houses behind.
  let bar = false;
  for (let z = 1000; z <= 2300; z += 55) {
    let x = -5000;
    while (x < -3900 && ctx.heightAt(x, z) < 0.6) x += 2;
    if (x >= -3900) continue;
    const sand = ctx.heightAt(x + 6, z);
    if (sand > 3.5 || roadDistance(ctx.meta, x, z, 20) < 15) continue;
    const k = Math.round((z - 1000) / 55);
    // On the sand at its lowest point under the footprint, where the sand is level enough
    // (it falls steeply into the sea): nothing floats or digs in more than half a metre.
    const level = (model: string, px: number, pz: number, turn: number) => {
      const [w, d] = footAt(model, turn as Placement["turn"]);
      let lo = Infinity,
        hi = -Infinity;
      for (const i of [-0.5, 0, 0.5])
        for (const j of [-0.5, 0, 0.5]) {
          const h = ctx.heightAt(px + i * w, pz + j * d);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      return lo > 0.15 && hi - lo < 0.5 ? lo : null;
    };
    const put = (model: string, px: number, pz: number, turn: Placement["turn"]) => {
      const lo = level(model, px, pz, turn);
      return (
        lo !== null &&
        kit.put(model, px, pz, turn, {
          y: +(lo - 0.05).toFixed(2),
          gap: 0.4,
          poi: "beach",
          roads: false,
        })
      );
    };
    if (k % 4 === 0) put("lifeguard-tower", x + 5, z, 3);
    else if (k % 4 === 2 && !bar) bar = put("rural-diner", x + 14, z, 1);
    for (const [dx, dz] of [
      [3, -9],
      [4.5, -15],
      [3.5, 10],
    ] as const)
      if (hash(k, dx * 10 + dz) < 0.75) put("parasol", x + dx, z + dz, 0);
    if (k % 3 === 1) put("surfboards", x + 6, z + 4, 1);
  }
  modern(-4470, 1680, 6, 9_700, 1);
  modern(-4566, 1658, 6, 9_750, 1);
  // ---- Fisher's Cove: the super yacht stern-to at the end of one of the hamlet's piers (they
  // run south into the bay; the coaster lies in the channel by the quay). Bow to the open sea
  // (+z).
  const piers = out
    .filter((p) => p.model === "pier" && p.turn === 0 && Math.hypot(p.x + 3700, p.z - 3400) < 350)
    .sort((a, b) => Math.abs(a.x + 3700) - Math.abs(b.x + 3700));
  // (Since 2026-11-22 the 40 m motor yacht, cove-yacht, not enterable: the owner found the
  // enterable one "still broke" and chose this download. Its stern 0.3 m off the pier's end,
  // its keel 2.3 m under the water like the marina's yachts at their size.)
  for (const pier of piers) {
    const x = pier.x,
      c = pier.z + 12.3 + 20;
    let deep = true;
    for (const dx of [-3.6, 0, 3.6])
      for (let dz = -19.5; dz <= 19.5; dz += 3)
        if (ctx.heightAt(x + dx, c + dz) > -2.8) deep = false;
    if (!deep || !kit.free(x - 5, c - 20, x + 5, c + 21)) continue;
    out.push({ model: "cove-yacht", x, y: -2.3, z: +c.toFixed(2), turn: 0, poi: "shore" });
    kit.mark(out[out.length - 1]!);
    break;
  }
  // ---- East of the Hospital: a retail and logistics park round its car parks.
  const park: Array<[string, number, number, Placement["turn"], number]> = [
    // Enterable buildings stand on level ground (their doors within a step of it).
    ["ind-terminal", 0, -40, 0, 0.6],
    ["strip-mall", -10, 15, 2, 0.6],
    ["ind-warehouse-1", 55, -30, 1, 0.6],
    ["warehouse", -60, -20, 0, 0.6],
    ["warehouse", 60, 30, 0, 0.6],
    ["lot-lines", -5, -10, 0, 2.0],
    ["lot-lines", -5, -2, 0, 2.0],
    ["lot-lines", 35, -8, 0, 2.0],
  ];
  for (const [m, dx, dz, t, rough] of park)
    kit.search(3195 + dx, -1280 + dz, 24, 9_800 + dx * 7 + dz, (x, z) =>
      // (The bays' paint on its highest ground, on ground level enough for it.)
      m === "lot-lines"
        ? kit.put(m, x, z, t, { rough: 0.25, gap: 1, poi: "estate", top: true })
        : kit.put(m, x, z, t, { rough, gap: 1, poi: "estate", apron: rough < 1 ? 3 : 0 }),
    );
  const cars = ["car-sedan", "car-pickup", "cargo-van", "car-cruiser", "car-sedan", "box-truck"];
  for (let k = 0; k < 14; k++) {
    const x = 3195 - 20 + (k % 7) * 6,
      z = -1280 + (k < 7 ? -12 : -1);
    if (hash(k, 9_850) < 0.7)
      kit.put(cars[k % cars.length]!, x, z, 1, { rough: 2, gap: 0.3, poi: "estate" });
  }
  for (const [dx, dz] of [
    [-25, -6],
    [20, -6],
    [45, -10],
  ] as const)
    kit.put("lot-light", 3195 + dx, -1280 + dz, 0, { rough: 2, gap: 0.3, poi: "estate" });
  for (const [m, dx, dz, t] of [
    ["reefer-trailer", 30, -60, 0],
    ["semi-cab", 30, -70, 0],
    ["box-truck", 40, -58, 0],
    ["pallets", -20, -60, 0],
    ["dumpsters", -30, -58, 0],
  ] as const)
    kit.put(m, 3195 + dx, -1280 + dz, t as Placement["turn"], {
      rough: 2.5,
      gap: 0.5,
      poi: "estate",
    });
  // ---- East of Pine Ridge: a lumber lodge on its level site.
  const lodge: Array<[string, number, number, Placement["turn"]]> = [
    ["rural-wood-4", 0, -12, 0],
    ["rural-wood-1", -24, 8, 1],
    ["old-barn", 22, 10, 0],
    ["log-cabin", -10, 24, 2],
    ["log-cabin", 4, 26, 2],
    ["log-cabin", 18, 28, 2],
    ["sawmill", 26, -16, 1],
    ["log-stack", 8, 6, 0],
    ["log-stack", -6, 6, 1],
    ["plank-stack", 34, -2, 0],
    ["car-pickup", -12, 4, 1],
    ["field-tractor", 30, 2, 0],
    ["picnic-table", -2, 14, 0],
  ];
  const enterable = new Set(["rural-wood-4", "rural-wood-1", "old-barn", "log-cabin"]);
  for (const [m, dx, dz, t] of lodge)
    kit.search(695 + dx, -2720 + dz, 10, 9_900 + dx * 3 + dz, (x, z) =>
      kit.put(m, x, z, t, {
        rough: enterable.has(m) ? 0.6 : 1.6,
        apron: enterable.has(m) ? 3 : 0,
        gap: 0.6,
        poi: "estate",
        // A log cabin stands on its stone footing at the highest ground under it (as at Pine
        // Ridge): lower, the terrain comes up through its floor.
        ...(m === "log-cabin" ? { top: true, sink: 0.15, rough: 0.5, apron: 1.5 } : {}),
      }),
    );
}

function landmarks(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const poi = (id: string) => meta.pois.find((p) => p.id === id);
  // Port: the north shore of Fisher's Cove's bay.
  const cove = poi("fishers-cove");
  if (cove) {
    const kit = siteKit(ctx, out);
    let quay: [number, number] | null = null;
    for (const dx of [0, 60, 140, -100]) {
      for (let t = 0; t < 400; t += 2) {
        const x = cove.x + dx,
          z = cove.z + 420 - t;
        if (ctx.heightAt(x, z) < 0.4) continue;
        if (ctx.heightAt(x, z - 20) > 5 || ctx.heightAt(x, z + 40) > -2) break;
        quay = [x, z];
        break;
      }
      if (
        quay &&
        kit.put("port-crane", quay[0], quay[1] - 14, 0, {
          gap: 2,
          poi: "shore",
          roads: false,
          // On the quay's edge, its legs over the water (the sea margin counts as wet).
          y: Math.max(0.6, ctx.heightAt(quay[0], quay[1] - 14)),
        })
      )
        break;
      quay = null;
    }
    if (quay) {
      const [qx, qz] = quay;
      kit.put("port-crane", qx + 48, qz - 14, 0, {
        gap: 2,
        poi: "shore",
        roads: false,
        y: Math.max(0.6, ctx.heightAt(qx + 48, qz - 14)),
      });
      // The container yard behind the cranes (owner, 2026-11-18: "mostly all items in fisher
      // gove stands in the air … fix the entire yard/crane"): it stacked `container-40`, which
      // is not a shipping container but a pair of military crates, one with its lid up, 4.2 m
      // to the lid's top, so the upper tier stood 2 m over the lower crates. Now 20 ft shipping
      // containers, two end to end in each bay, some two high on the one below.
      for (let r = 0; r < 3; r++)
        for (let k = 0; k < 5; k++) {
          const x = qx - 10 + k * 14,
            z = qz - 44 - r * 6;
          for (const dx of [-3.05, 3.05]) {
            if (!kit.put("container-20", x + dx, z, 0, { rough: 0.6, gap: 0.1, poi: "shore" }))
              continue;
            if (hash(r * 7 + k, 811) < 0.55) {
              const base = out[out.length - 1]!;
              out.push({ ...base, y: +(base.y + CONTAINER_STACK).toFixed(2) });
            }
          }
        }
      // A coaster at the quay (parallel to the shore), a container ship at anchor in the bay.
      for (const [model, off, draft] of [
        ["cargo-ship", 40, 3.5],
        ["container-ship", 380, 7],
      ] as const) {
        const x = qx + (model === "cargo-ship" ? 20 : 120),
          z = qz + off;
        const [w, d] = footAt(model, 1);
        const deep = [-1, 0, 1].every((i) =>
          [-1, 1].every((j) => ctx.heightAt(x + (i * w) / 2, z + (j * d) / 2) < -draft - 0.5),
        );
        if (deep)
          out.push({ model, x: +x.toFixed(2), y: -draft, z: +z.toFixed(2), turn: 1, poi: "shore" });
      }
    }
  }
  // Power station by the Old Dam, where the pylon lines start.
  {
    const kit = siteKit(ctx, out);
    const plot = kit.search(
      -2950,
      -520,
      450,
      8_100,
      (x, z) => openPlot(ctx, kit, x, z, 64, 44, 3),
      400,
    );
    if (plot) {
      const [x, z] = plot;
      // The switch house where the ground is level enough for its door.
      kit.search(x - 24, z, 30, 8_150, (sx, sz) =>
        kit.put("brick-substation", sx, sz, 1, { rough: 0.6, gap: 1, poi: "power" }),
      );
      for (let k = 0; k < 4; k++)
        kit.put("transformer", x - 8 + k * 6, z - 8, 0, { rough: 2.5, gap: 0.5, poi: "power" });
      for (let k = 0; k < 2; k++)
        kit.put("transformer-kiosk", x - 6 + k * 12, z + 9, 0, {
          rough: 2.5,
          gap: 0.5,
          poi: "power",
        });
      kit.put("smoke-stacks", x + 26, z - 2, 1, { rough: 2.5, gap: 1, poi: "power" });
      kit.put("ind-office-trailer", x + 8, z + 18, 0, { rough: 2.5, gap: 1, poi: "power" });
      kit.put("fuel-tank", x + 26, z + 16, 0, { rough: 2.5, gap: 1, poi: "power" });
      // (Location audit 2026-11-09) the station's own gantry crane over its yard, and a
      // second transformer station.
      kit.search(x, z + 34, 30, 8_170, (cx, cz) =>
        kit.put("gantry-crane", cx, cz, 0, { rough: 1.2, gap: 1, poi: "power" }),
      );
      kit.put("ind-substation", x - 8, z - 18, 0, { rough: 1.5, gap: 0.5, poi: "power" });
    }
  }
  // Central Hospital (the mega hospital since 2026-11-13, hospitalCampus): ambulances drawn up
  // under the emergency department's entrance canopy and along its forecourt.
  const hosp = poi("central-hospital");
  if (hosp) {
    const put = groundPlacer(ctx, out, hosp.id, hosp.x, hosp.z, (hosp.padRadius ?? 210) + 40);
    for (const [dx, dz, turn] of [
      [-3.2, 63, 0],
      [3.2, 63, 0],
      [-14, 66, 0],
      [14, 66, 0],
    ] as const)
      put("ambulance", hosp.x + dx, hosp.z + dz, turn, { margin: 0.5 });
  }
  // The military base: a motor pool and a firing range east of the compound, two dishes.
  const base = poi("southern-military-base");
  if (base) {
    const put = groundPlacer(ctx, out, base.id, base.x, base.z, (base.padRadius ?? 280) + 20);
    const rows: Array<[string, number]> = [
      ["tank", 4],
      ["btr", 4],
      ["ifv", 3],
    ];
    let row = 0;
    for (const [model, n] of rows)
      for (let tries = 0; tries < 12; tries++, row++) {
        const dz = -40 + (row % 6) * 14,
          dx = -30 + Math.floor(row / 6) * 60;
        let placed = 0;
        for (let k = 0; k < n; k++)
          if (
            put(
              model,
              base.x + dx + k * (model === "tank" ? 6 : model === "ifv" ? 5.5 : 9.5),
              base.z + dz,
              model === "btr" ? 1 : 0,
              { margin: 0.6 },
            )
          )
            placed++;
        if (placed >= Math.min(3, n)) break;
      }
    for (let k = 0; k < 6; k++)
      put("range-booth", base.x + 200, base.z - 12 + k * 4, 1, { margin: 0.3 });
    for (let k = 0; k < 4; k++)
      put("range-target", base.x + 250 + (k % 2) * 10, base.z - 9 + k * 6, 1, { margin: 0.3 });
    for (const [dx, dz] of [
      [30, 45],
      [-40, 40],
      [60, -60],
    ] as const)
      put("sat-dish", base.x + dx, base.z + dz, 0, { margin: 1 });
  }
  // A car salvage yard between Millhaven and Crossroads: stacked wrecks in rows, scrap, tyres.
  {
    const kit = siteKit(ctx, out);
    const plot = kit.search(-1500, -1560, 260, 8_300, (x, z) =>
      openPlot(ctx, kit, x, z, 84, 60, 2.5),
    );
    if (plot) {
      const [cx, cz] = plot;
      const CARS = [
        "rust-sedan",
        "wreck-sedan",
        "crashed-truck",
        "wreck-car",
        "burned-car-b",
        "rust-sedan",
      ];
      const HIGH: Record<string, number> = {
        "rust-sedan": 1.75,
        "wreck-sedan": 1.6,
        "crashed-truck": 2.3,
        "wreck-car": 1.65,
        "burned-car-b": 1.27,
      };
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 7; k++) {
          const model = CARS[Math.floor(hash(r * 31 + k, 821) * CARS.length)]!;
          const x = cx - 33 + k * 8,
            z = cz - 22 + r * 14;
          if (!kit.put(model, x, z, 0, { rough: 2.5, gap: 0.3 })) continue;
          // Stacked two or three high.
          let y = out[out.length - 1]!.y + HIGH[model]!;
          for (let level = 1; level < 3 && hash(r * 31 + k, 822 + level) < 0.6; level++) {
            const top = CARS[Math.floor(hash(r * 31 + k, 830 + level) * CARS.length)]!;
            out.push({
              model: top,
              x: +x.toFixed(2),
              y: +y.toFixed(2),
              z: +z.toFixed(2),
              turn: hash(r, 840 + k) < 0.5 ? 0 : 2,
              poi: "countryside",
            });
            y += HIGH[top]!;
          }
        }
      kit.put("school-bus", cx + 36, cz + 18, 0, { rough: 2.5, gap: 0.5 });
      kit.put("ind-office-trailer", cx - 30, cz + 32, 0, { rough: 2.5, gap: 0.5 });
      for (let k = 0; k < 6; k++)
        kit.put(k % 2 ? "scrap-pile" : "tires", cx - 36 + k * 12, cz - 33, 0, {
          rough: 2.5,
          gap: 0.3,
        });
      kit.put("junk-pile", cx + 34, cz - 10, 0, { rough: 2.5, gap: 0.3 });
      kit.put("junk-pile", cx - 40, cz + 4, 0, { rough: 2.5, gap: 0.3 });
    }
  }
  // Gravel and spoil mounds by the quarry plant (Verdansk's quarry yards).
  const quarry = poi("redstone-quarry");
  if (quarry) {
    const kit = siteKit(ctx, out);
    let n = 0;
    for (let k = 0; k < 80 && n < 7; k++) {
      const a = hash(k, 851) * Math.PI * 2,
        d = 40 + hash(k, 852) * 180;
      const x = quarry.x + 380 + Math.cos(a) * d,
        z = quarry.z + 60 + Math.sin(a) * d;
      if (
        kit.put("gravel-mound", x, z, (k % 4) as Placement["turn"], { rough: 2, gap: 3, sink: 0.2 })
      )
        n++;
    }
  }
  // Graveyards: a chapel's near Riverwood, a ruined church's on a rise near Pine Ridge.
  for (const [hub, model, salt] of [
    [[2700, 520], "chapel", 8_500],
    [[-700, -2650], "church-ruins", 8_600],
  ] as const) {
    const kit = siteKit(ctx, out);
    const plot = kit.search(
      hub[0],
      hub[1],
      420,
      salt,
      (x, z) => openPlot(ctx, kit, x, z, 50, 44, model === "chapel" ? 1 : 5),
      160,
    );
    if (!plot) continue;
    const [cx, cz] = plot;
    kit.put(model, cx, cz - 14, 0, { rough: model === "chapel" ? 1 : 5, gap: 1, sink: 0.1 });
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 6; k++)
        if (hash(salt + r, k) < 0.85)
          kit.put("grave-row", cx - 15 + k * 6, cz + 2 + r * 5, 0, { rough: 2, gap: 0.6 });
  }
}

/** Model-space point just outside a building's entrance steps (building-access-v3.json). */
const PORCH_STEPS: Record<string, [number, number]> = { shed: [-2.1, 2.4] };
/** Points on the shed's floor and its doorway (model space), where the ground must stay below. */
const SHED_FLOOR_SAMPLES: Array<[number, number]> = [
  [-2.1, 0.2],
  [-2.1, 0.9],
  [-2.4, -1.4],
  [0, -1.4],
  [2.4, -1.4],
  [-1, 0.8],
  [1.2, 0.8],
  [2.4, 1.2],
];

/** A model-space point turned like the placement (three.js rotation.y = turn · π/2). */
/**
 * A 20 ft container (`container-20`, 2.34 m tall as modelled) stacked on another: the height
 * the upper one stands at. (`container-40` is a pair of military crates, one with its lid up:
 * nothing stands on it, owner 2026-11-18.)
 */
const CONTAINER_STACK = 2.34;

function turnXZ(x: number, z: number, turn: number): [number, number] {
  switch (turn & 3) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
}

/**
 * The strait between the mainland and the Superstore island (owner, 2026-11-11: "audit the two
 * bridges and each coast side … proper rocks etc., maybe a house/tower on each side of the
 * bridges … add proper bridges"):
 *
 * - each bridge's two A-pylons (`strait-pylon-w`/`-e`, the downloaded Kyiv pylon narrowed and
 *   turned to the bridge's axis at process time, since placements turn by quarter turns); the
 *   deck runs level between them and their stays land on its edge girders (bridges.ts STRAIT);
 * - at each of the four bridge ends: a guard booth and a lookout beside the approach, tetrapods
 *   at the water line either side of the abutment and a rock revetment along the shore;
 * - along both shores: rocky stretches (shore rocks at the water line, rock bands and cliffs
 *   where the bank rises) between sand beaches with driftwood, and two wrecked boats.
 */
/** The pylon model's deck point (where the deck's centre line meets it), model space. */
const PYLON_DECK: Record<string, [number, number, number]> = {
  // Measured on the processed models (stretch 0.5 across, turned 6.013° / −8.79°): the pylon's
  // axis at the height its stays land, 29.3 m above its foot.
  "strait-pylon-w": [-6.761, 29.3, -64.094],
  "strait-pylon-e": [9.839, 29.3, -63.695],
};
function straitShores(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const { put } = siteKit(ctx, out);
  const strait = meta.bridges.filter((b) => STRAIT_BRIDGES.has(b.id));
  // Pylons and bridgeheads.
  for (const b of strait) {
    const [ax, az] = b.a,
      [bx, bz] = b.b;
    const length = Math.hypot(bx - ax, bz - az);
    const dir = [(bx - ax) / length, (bz - az) / length] as const;
    const side = [-dir[1], dir[0]] as const;
    const ha = ctx.heightAt(ax, az),
      hb = ctx.heightAt(bx, bz);
    const model = b.id === "west-bridge" ? "strait-pylon-w" : "strait-pylon-e";
    const [dx, dy, dz] = PYLON_DECK[model]!;
    for (const [k, t] of STRAIT.pylons.entries()) {
      const px = ax + (bx - ax) * t,
        pz = az + (bz - az) * t;
      // Turn 0 faces the main span towards b; turn 2 (the second pylon) back towards a.
      const sign = k === 0 ? 1 : -1;
      out.push({
        model,
        x: +(px - sign * dx).toFixed(2),
        y: +(deckHeight(b, ha, hb, t) - dy).toFixed(2),
        z: +(pz - sign * dz).toFixed(2),
        turn: k === 0 ? 0 : 2,
        poi: "strait-bridge",
      });
    }
    // The two ends: `on` points from the end onto the bridge.
    for (const [ex, ez, on] of [
      [ax, az, 1],
      [bx, bz, -1],
    ] as const) {
      const ux = dir[0] * on,
        uz = dir[1] * on;
      // Square to the road: the turn whose +z is nearest to "away from the bridge".
      const away: Placement["turn"] =
        Math.abs(uz) > Math.abs(ux) ? (uz > 0 ? 2 : 0) : ux > 0 ? 3 : 1;
      const salt = Math.round(ex * 7 + ez);
      // (Owner, 2026-11-11: "a house/tower on each side of the bridges": a military guard
      // tower with stairs at the mainland ends, a tall watchtower at the island ends, the
      // wooden lookout beside each.)
      for (const [model, back, off] of [
        ["bridge-booth", 16, 9.5],
        [on > 0 ? "bridge-guardtower" : "bridge-watchtower", 26, -13],
        ["bridge-lookout", 38, 12],
      ] as const)
        // Beside the approach road, a little further back (or across the road) when taken.
        search: for (const flip of [1, -1])
          for (let tries = 0; tries < 8; tries++) {
            const x = ex - ux * (back + tries * 4) + side[0] * off * flip,
              z = ez - uz * (back + tries * 4) + side[1] * off * flip;
            if (put(model, x, z, away, { poi: "strait", gap: 0.5, rough: 2.5, bridges: false }))
              break search;
          }
      // Shore line under the bridge: the first point out along the deck where the ground is
      // under water.
      let shore = 0;
      for (let d = 0; d < 200; d += 2)
        if (ctx.heightAt(ex + ux * d, ez + uz * d) < 0) {
          shore = d;
          break;
        }
      // Tetrapods at the water line either side of the abutment (the beach ends in a drop to
      // the channel floor a few metres out: they pile along its edge).
      for (let i = 0; i < 40; i++) {
        const along = shore - 5 + hash(salt, i) * 8,
          across = (i % 2 ? 1 : -1) * (8 + hash(salt + 1, i) * 24);
        const x = ex + ux * along + side[0] * across,
          z = ez + uz * along + side[1] * across;
        const h = ctx.heightAt(x, z);
        if (h < -2.5 || h > 1.4) continue;
        put("tetrapod", x, z, (i & 3) as Placement["turn"], {
          poi: "strait",
          gap: 0.15,
          y: h - 0.5,
          bridges: false,
          roads: false,
        });
      }
      // A rock revetment along the shore either side (the strait's shores run along x), a
      // little further along when something already stands there.
      for (const s of [1, -1])
        revetment: for (const reach of [62, 100, 140])
          for (let d = -24; d <= 24; d += 1) {
            const cx = ex + ux * (shore - 4) + side[0] * s * reach,
              cz = ez + uz * (shore - 4) + side[1] * s * reach + d * Math.sign(uz || 1);
            const h = ctx.heightAt(cx, cz);
            // Its middle just above the water.
            if (h > 0.4 && h < 1.6) {
              if (
                put("shore-breakwater", cx, cz, 0, {
                  poi: "strait",
                  gap: 0.5,
                  y: h - 0.9,
                  roads: false,
                })
              )
                break revetment;
              break;
            }
          }
    }
  }
  // Both shores, west to east.
  // At the water line (big flat and long rocks, now and then a stack standing in the surf), a
  // little inland (boulders), and on a rising bank (rock faces and cliffs).
  // (Not the shore ledge: a 2 m thick shelf of rock that hung 3–4 m over the water and the
  // sand; rock-ground.ts would take most of them out.)
  // (Not the "shore-ridge" scan either: a hollow shell open underneath, it read as a flat grey
  // slab with a hole in it lying in the water (owner, 2026-11-18, beside the bridge to the
  // Superstore: "some broken ux at the water beside the bridge").)
  const WATERLINE = [
    "shore-slab",
    "rock-big-2",
    "shore-slab",
    "shore-slab",
    "rock-big-2",
    "big-boulder",
    "shore-cliff-b",
  ] as const;
  const SECOND = ["shore-slab", "big-boulder", "big-boulder", "rock-tall", "rock-big-2"] as const;
  const INLAND = ["rock-cluster", "rock-mid-1", "rock-big-1", "shore-slab", "rock-grey"] as const;
  const BANK = [
    "shore-cliff-a",
    "shore-cliff-b",
    "sea-cliff",
    "shore-cliff-a",
    "quarry-face",
  ] as const;
  const pick = <T>(list: readonly T[], r: number) => list[Math.floor(r * list.length)]!;
  let wrecks = 0,
    lastWreck = -1e9;
  for (let x = -2800; x <= 4400; x += 36) {
    // The strait's deepest point at this x, then out to each shore.
    let mid = NaN,
      low = 1e9;
    for (let z = 2200; z <= 3400; z += 10) {
      const h = ctx.heightAt(x, z);
      if (h < low) {
        low = h;
        mid = z;
      }
    }
    if (low > -3) continue;
    for (const dz of [-1, 1]) {
      let z = mid;
      while (Math.abs(z - mid) < 900 && ctx.heightAt(x, z) < 0) z += dz * 2;
      if (Math.abs(z - mid) >= 900) continue;
      const salt = Math.round(x) * 3 + dz;
      const jx = x + (hash(salt, 1) - 0.5) * 20;
      const turn = (Math.floor(hash(salt, 4) * 4) & 3) as Placement["turn"];
      // Rocky or sandy: stretches about 250 m long, three in four rocky.
      const rocky = hash(Math.floor((x + 5000) / 250), dz + 9) < 0.75;
      if (rocky) {
        const wz = z + dz * (hash(salt, 3) * 5 - 2);
        put(pick(WATERLINE, hash(salt, 2)), jx, wz, turn, {
          poi: "strait",
          gap: 0.5,
          y: ctx.heightAt(jx, wz) - 0.8,
        });
        // A second rock along the water line, and now and then a crag standing in the surf.
        const sx = jx + (hash(salt, 16) < 0.5 ? -1 : 1) * (11 + hash(salt, 17) * 6);
        let sz = z;
        while (Math.abs(sz - z) < 30 && ctx.heightAt(sx, sz) < 0) sz += dz;
        sz += dz * (hash(salt, 20) * 4 - 1.5);
        put(
          hash(salt, 18) < 0.12 ? "sea-cliff" : pick(SECOND, hash(salt, 19)),
          sx,
          sz,
          ((turn + 1) & 3) as Placement["turn"],
          { poi: "strait", gap: 0.5, y: ctx.heightAt(sx, sz) - 1 },
        );
        const iz = z + dz * (10 + hash(salt, 6) * 12);
        const ix = jx + (hash(salt, 7) - 0.5) * 18;
        put(pick(INLAND, hash(salt, 8)), ix, iz, turn, {
          poi: "strait",
          gap: 0.5,
          y: ctx.heightAt(ix, iz) - 0.4,
        });
        // How high the bank rises behind the shore.
        if (ctx.heightAt(jx, z + dz * 50) > 4.5 && hash(salt, 15) < 0.7) {
          const cz = z + dz * (26 + hash(salt, 9) * 16);
          // Facing the water (its +z away from it).
          put(pick(BANK, hash(salt, 10)), jx, cz, dz > 0 ? 0 : 2, {
            poi: "strait",
            gap: 1,
            y: ctx.heightAt(jx, cz) - 2.5,
          });
        }
      } else if (hash(salt, 11) < 0.35) {
        const wz = z + dz * (6 + hash(salt, 12) * 8);
        put("driftwood", jx, wz, (Math.floor(hash(salt, 13) * 4) & 3) as Placement["turn"], {
          poi: "strait",
          gap: 1,
          y: ctx.heightAt(jx, wz) - 0.15,
          roads: false,
        });
      } else if (wrecks < 2 && x - lastWreck > 2500 && hash(salt, 14) < 0.3) {
        const wz = z + dz * 5;
        if (
          put("beach-wreck", jx, wz, dz > 0 ? 1 : 3, {
            poi: "strait",
            gap: 3,
            y: ctx.heightAt(jx, wz) - 0.5,
          })
        ) {
          wrecks++;
          lastWreck = x;
        }
      }
    }
  }
}

/** The nearest road centreline point within `limit` and the road's direction there. */
function roadNearest(meta: WorldMeta, x: number, z: number, limit = 40) {
  const index = roadSegments(meta);
  let best = { d: limit, px: x, pz: z, ux: 1, uz: 0 };
  for (
    let cz = Math.floor((z - limit) / ROAD_CELL);
    cz <= Math.floor((z + limit) / ROAD_CELL);
    cz++
  )
    for (
      let cx = Math.floor((x - limit) / ROAD_CELL);
      cx <= Math.floor((x + limit) / ROAD_CELL);
      cx++
    ) {
      const list = index.get(cz * 4096 + cx);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 4) {
        const ax = list[k]!,
          az = list[k + 1]!,
          vx = list[k + 2]! - ax,
          vz = list[k + 3]! - az,
          len = Math.hypot(vx, vz) || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (len * len)));
        const px = ax + vx * u,
          pz = az + vz * u,
          d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { d, px, pz, ux: vx / len, uz: vz / len };
      }
    }
  return best;
}

/** The quarter turn whose model +z (a building's front) points nearest to (dx, dz). */
function facing(dx: number, dz: number): Placement["turn"] {
  return Math.abs(dz) >= Math.abs(dx) ? (dz > 0 ? 0 : 2) : dx > 0 ? 1 : 3;
}

/**
 * Stops along the strait's roads (owner, 2026-11-11: "see what 3D objects we can add around the
 * roads here to make it like a real world", with the downloads): a roadside motel with its pole
 * sign, a payphone and cars in its lot on the coast road between Murder Cabins and the west
 * bridge; a rest stop (picnic shelter, payphone) on the island's north coast road
 * and a picnic shelter with a payphone on the mainland coast road's east stretch, both looking
 * out over the strait. The roads already carry their verges' guardrails, reflector posts, power
 * line and billboards (roadsideCover, powerLines). Each spot is searched for along its road on
 * flat ground clear of the road; the motel (art/br/fitout/roadside.py) stands on the highest
 * ground under it and its doorsteps, so no room's floor is dug in.
 */
/**
 * A car on a paved lot stands on its asphalt (pavedLots): under each wheel the lot's surface
 * there (its cell's corners' heights, lotHeight, interpolated across the cell as it is drawn).
 */
function seatOnLot(ctx: Context, car: Placement, lot: Placement) {
  const cells = pavedLots([lot], ctx.meta);
  const [w, d] = footAt(car.model, car.turn);
  let y = -Infinity;
  for (const [i, j] of [
    [-0.4, -0.4],
    [0.4, -0.4],
    [-0.4, 0.4],
    [0.4, 0.4],
    [0, 0],
  ] as const) {
    const x = car.x + i * w,
      z = car.z + j * d;
    for (const c of cells) {
      // Cells are axis-aligned in the world (quarter turns): interpolate over x and z between
      // the heights at the cell's x and z extremes.
      const x0 = Math.min(c[0]!, c[2]!, c[4]!, c[6]!),
        x1 = Math.max(c[0]!, c[2]!, c[4]!, c[6]!),
        z0 = Math.min(c[1]!, c[3]!, c[5]!, c[7]!),
        z1 = Math.max(c[1]!, c[3]!, c[5]!, c[7]!);
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      const u = (x - x0) / (x1 - x0 || 1),
        v = (z - z0) / (z1 - z0 || 1);
      const h = (px: number, pz: number) => lotHeight(ctx.heightAt, px, pz);
      const top = h(x0, z0) * (1 - u) + h(x1, z0) * u,
        bottom = h(x0, z1) * (1 - u) + h(x1, z1) * u;
      y = Math.max(y, top * (1 - v) + bottom * v);
    }
  }
  if (y > -Infinity) car.y = +y.toFixed(2);
}

/**
 * Cars parked on a stop's lot, in front of its building, along its front: each at the first
 * spot (nearest the building, then out along the front from the middle) whose ground is level
 * to 0.35 m under the car (the lot follows the ground, and a car does not tilt: by the road's
 * edge, where the lot rides down the embankment, one stood up to a metre clear of the ground).
 */
const LOT_CARS: Record<string, { cars: string[]; front: number; half: number }> = {
  "roadside-motel": { cars: ["car-sedan", "car-pickup", "car-sedan"], front: 8.55, half: 17 },
  "modular-motel": { cars: ["car-pickup", "car-sedan"], front: 5.47, half: 11 },
  "roadside-gas": { cars: ["car-pickup"], front: 8.7, half: 7 },
};
function parkOnLot(
  ctx: Context,
  put: ReturnType<typeof siteKit>["put"],
  out: Placement[],
  lot: Placement,
) {
  const spec = LOT_CARS[lot.model];
  if (!spec) return;
  const flip = hash(Math.round(lot.x), Math.round(lot.z)) < 0.5;
  for (const model of spec.cars) {
    const car = lot.model === "roadside-gas" && flip ? "car-sedan" : model;
    const [w, d] = footAt(car, lot.turn);
    let parked = false;
    for (let lz = spec.front + 2.6; lz <= spec.front + 9 && !parked; lz += 1.6)
      for (let k = 0; k <= 2 * Math.floor(spec.half / 3) && !parked; k++) {
        const lx = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3 * (flip ? -1 : 1);
        const [dx, dz] = turnXZ(lx, lz, lot.turn);
        const x = lot.x + dx,
          z = lot.z + dz;
        const hs = [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => ctx.heightAt(x + (sx * w) / 2, z + (sz * d) / 2)),
        );
        if (Math.max(...hs) - Math.min(...hs) > 0.35) continue;
        if (!put(car, x, z, lot.turn, { poi: lot.poi, gap: 0.6, rough: 0.35 })) continue;
        seatOnLot(ctx, out[out.length - 1]!, lot);
        parked = true;
      }
  }
}

function straitRoadside(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const MOTEL_ROAD: Array<[number, number]> = [
    [-2350, 2200],
    [-1900, 2380],
    [-1450, 2420],
    [-1150, 2405],
  ];
  // The motel outranks the countryside's roadside billboards: one walked along the roads (its
  // spacing shifts with any road elsewhere on the island) can land on the motel's lot, which
  // pushed the motel to a shallow lot where its sign has no room. Billboards inland of this
  // stretch of the coast road go.
  for (let i = out.length - 1; i >= 0; i--) {
    const p = out[i]!;
    if (p.model !== "billboard" || p.poi !== "countryside") continue;
    for (let k = 0; k + 1 < MOTEL_ROAD.length; k++) {
      const [ax, az] = MOTEL_ROAD[k]!,
        [bx, bz] = MOTEL_ROAD[k + 1]!;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2),
        ),
      );
      if (Math.hypot(p.x - ax - (bx - ax) * t, p.z - az - (bz - az) * t) < 45) {
        out.splice(i, 1);
        break;
      }
    }
  }
  const { put } = siteKit(ctx, out);
  const poi = "strait-roadside";
  // Walks a stretch of road by its control points (build_world.py STRAIT_ROADS), offering each
  // spot `off` m off the road on the side whose normal's z has the sign of `side`.
  function* along(points: Array<[number, number]>, step: number, off: number, side: 1 | -1) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az] = points[i]!,
        [bx, bz] = points[i + 1]!;
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 0; k < n; k++) {
        const r = roadNearest(meta, ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 40);
        if (r.d >= 40) continue;
        let nx = -r.uz,
          nz = r.ux;
        if (Math.sign(nz) !== side) [nx, nz] = [-nx, -nz];
        yield { r, nx, nz, x: r.px + nx * off, z: r.pz + nz * off };
      }
    }
  }
  // The motel, inland (north) of the coast road, its front to the road over a lot. It stands on
  // the lowest ground under it and its doorsteps: on ground within 0.25 m its pad (a kerb, 0.28
  // m) is never dug in and every side steps up onto it.
  motel: for (const lot of [26, 22, 18.1])
    for (const { r, nx, nz, x, z } of along(MOTEL_ROAD, 15, lot, -1)) {
      const turn = facing(-nx, -nz);
      if (!put("roadside-motel", x, z, turn, { poi, rough: 0.25, apron: 2.5, gap: 2 })) continue;
      const motel = out[out.length - 1]!;
      // Its pole sign at the lot's road edge (its boards square to the road), a payphone by
      // the office, cars parked on the lot.
      const [ax, az] = [r.ux, r.uz];
      const at = (off: number, s: number) =>
        [r.px + nx * off + ax * s, r.pz + nz * off + az * s] as const;
      put("motel-sign", ...at(9.5, 14), facing(nx, nz), { poi, gap: 0.3, rough: 3 });
      put("payphone-booth", ...at(lot - 10.4, 16.2), turn, { poi, gap: 0.2, rough: 2 });
      parkOnLot(ctx, put, out, motel);
      break motel;
    }
  // The motor court (art/br/fitout/motorcourt.py), inland (north) of the mainland coast road's
  // east stretch, across the road from the rest stop: its reception and carport canopy (the pump
  // island under it, two fuel dispensers on the island) and its cabin block face the road over
  // a forecourt. It stands on its lowest ground, which may rise 0.15 m under it: its floors are
  // 0.1 m up and its ceilings 2.04 m, so a 1.8 m player stands upright on any of it.
  // (From x 1700: the stretch west of it, where the power line's transformer pole used to stand
  // until the 2026-11-13 places moved the line, has ground the court's doorsteps do not meet.)
  const COURT_ROAD: Array<[number, number]> = [
    [1700, 2327],
    [1780, 2328],
    [1950, 2337],
  ];
  court: for (const lot of [18.5, 21, 24])
    for (const { nx, nz, x, z } of along(COURT_ROAD, 10, lot, -1)) {
      const turn = facing(-nx, -nz);
      if (!put("modular-motel", x, z, turn, { poi, rough: 0.15, apron: 1.5, gap: 2 })) continue;
      const court = out[out.length - 1]!;
      for (const lx of [-10.35, -8.85]) {
        const [dx, dz] = turnXZ(lx, 2.1, turn);
        out.push({
          model: "fuel-dispenser",
          x: +(court.x + dx).toFixed(2),
          y: +(court.y + 0.18).toFixed(2),
          z: +(court.z + dz).toFixed(2),
          turn,
          poi,
        });
      }
      // A payphone by the cabin block's end, cars parked on the forecourt.
      const [px, pz] = turnXZ(13.6, 1.2, turn);
      put("payphone-booth", court.x + px, court.z + pz, turn, { poi, gap: 0.2, rough: 2 });
      parkOnLot(ctx, put, out, court);
      break court;
    }
  // Rest stops facing the strait.
  const stops: Array<{ road: Array<[number, number]>; side: 1 | -1 }> = [
    // The island's north coast road (the strait to the north).
    {
      road: [
        [-200, 3228],
        [200, 3200],
        [700, 3220],
        [1200, 3240],
      ],
      side: -1,
    },
    // The mainland coast road's east stretch (the strait to the south).
    {
      road: [
        [1400, 2320],
        [1900, 2330],
        [2200, 2382],
      ],
      side: 1,
    },
  ];
  for (const { road, side } of stops)
    for (const { r, nx, nz, x, z } of along(road, 20, 4.4 + 6, side)) {
      const [ax, az] = [r.ux, r.uz];
      // The shelter's long side (x) along the road.
      const turn = Math.abs(ax) >= Math.abs(az) ? 0 : 1;
      if (!put("rest-shelter", x, z, turn, { poi, rough: 0.8, gap: 1 })) continue;
      put("payphone-booth", x - ax * 8.5 - nx * 2.5, z - az * 8.5 - nz * 2.5, facing(-nx, -nz), {
        poi,
        gap: 0.3,
        rough: 1.5,
      });
      break;
    }
}

/** The strait's roads as drawn (art/br/build_world.py STRAIT_ROADS). */
const STRAIT_LINES: Array<Array<[number, number]>> = [
  [
    [-2950, 1580],
    [-2700, 1900],
    [-2350, 2200],
    [-1900, 2380],
    [-1450, 2420],
    [-1050, 2400],
    [-771.2, 2364.4],
  ],
  [
    [-771.2, 2364.4],
    [-450, 2260],
    [-50, 2140],
    [400, 2170],
    [900, 2280],
    [1400, 2320],
    [1900, 2330],
    [2250, 2390],
    [2474.6, 2474.6],
  ],
  [
    [1000, 2290],
    [1030, 2050],
    [1080, 1840],
  ],
  [
    [2474.6, 2474.6],
    [2560, 2200],
    [2660, 1950],
    [2760, 1760],
    [2840.9, 1644.5],
  ],
  [
    [-686.4, 3169.5],
    [-300, 3230],
    [200, 3200],
    [700, 3220],
    [1200, 3240],
    [1700, 3250],
    [2100, 3300],
    [2347.5, 3296.6],
  ],
  [
    [-686.4, 3169.5],
    [-880, 3450],
    [-1050, 3750],
    [-1120, 4050],
    [-1120, 4300],
    [-1128, 4440],
    [-1150, 4545],
  ],
];

/**
 * Reflector poles along the strait's roads (owner, 2026-11-12, the road safety pole download):
 * on both verges every 50 m, as on a rural highway, and every 16 m on the outside of the
 * tighter bends (radius under about 170 m). 1 m off the 7 m road's edge, square to it; never
 * on a bridge or its approach, in the water, at a junction's mouth (nearer another road than
 * its own) or on anything already placed. No collision: they are markers, not cover.
 */
function straitRoadPoles(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  const placed = placementGrid(out, 30);
  const near = (x: number, z: number, line: Array<[number, number]>) => {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i]!,
        [bx, bz] = line[i + 1]!;
      const dx = bx - ax,
        dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  };
  const strait = (x: number, z: number) => STRAIT_LINES.some((l) => near(x, z, l) < 25);
  const OFF = 3.5 + 1;
  for (const road of meta.roads) {
    const P = road.points;
    if (P.length < 2 || ![0, P.length >> 1, P.length - 1].every((i) => strait(...P[i]!))) continue;
    const cum = [0];
    for (let i = 1; i < P.length; i++)
      cum.push(cum[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
    const total = cum[cum.length - 1]!;
    const at = (s: number) => {
      let i = 0;
      while (i + 2 < P.length && cum[i + 1]! < s) i++;
      const [ax, az] = P[i]!,
        [bx, bz] = P[i + 1]!;
      const len = cum[i + 1]! - cum[i]! || 1;
      const t = Math.max(0, Math.min(1, (s - cum[i]!) / len));
      return {
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        ux: (bx - ax) / len,
        uz: (bz - az) / len,
      };
    };
    let lastBend = -Infinity;
    for (let s = 8; s < total - 8; s += 8) {
      const a = at(Math.max(0, s - 15)),
        b = at(Math.min(total, s + 15)),
        c = at(s);
      // Signed turn over 30 m (left positive) and whether this is a regular 50 m post.
      const turnRad = Math.atan2(a.ux * b.uz - a.uz * b.ux, a.ux * b.ux + a.uz * b.uz);
      const bend = Math.abs(turnRad) / 30 > 0.006;
      const regular = Math.floor(s / 50) !== Math.floor((s - 8) / 50);
      if (!regular && !(bend && s - lastBend >= 16)) continue;
      if (bend) lastBend = s;
      // The normal to the left of travel; the outside of a left bend is the right verge.
      const lx = -c.uz,
        lz = c.ux;
      const sides = regular ? [1, -1] : [turnRad > 0 ? -1 : 1];
      for (const side of sides) {
        const x = c.x + lx * side * OFF,
          z = c.z + lz * side * OFF;
        const y = ctx.heightAt(x, z);
        if (underwater(meta, x, z, y) || bridgeDistance(meta, x, z) < 30) continue;
        if (roadDistance(meta, x, z, 8) < OFF - 0.3) continue;
        if (
          placed.some(x - 0.6, z - 0.6, x + 0.6, z + 0.6, (p) => {
            const [w, d] = footAt(p.model, p.turn);
            return Math.abs(p.x - x) < 0.5 + w / 2 && Math.abs(p.z - z) < 0.5 + d / 2;
          })
        )
          continue;
        out.push({
          model: "road-pole",
          x: +x.toFixed(2),
          y: +y.toFixed(2),
          z: +z.toFixed(2),
          turn: facing(c.ux, c.uz),
          poi: "strait-roadside",
        });
      }
    }
  }
}

/**
 * Highway stops along the mainland's and the island's roads (owner, 2026-11-12: "audit the rest
 * of the map if any gas station / motel can be placed out along the road to look more realistic
 * to fill out the map"). The audit (docs: claude/highway-stops-2026-11-12.md) walked every road
 * outside the towns (200 m clear of a town's streets, 250 m beyond a place's core), off the
 * bridges, on stretches within 25° of a compass axis (the buildings turn by quarter turns and
 * face the road square), and kept the spots beside the road flat enough for each building as
 * its fit-out needs it (the motor court 0.15 m, the motel 0.25 m, the filling station 0.3 m),
 * clear of everything placed and of other roads, 1.4 km or more apart and from the strait's
 * stops. Each stop here is the audit's spot (a point on the road and the side the building
 * stands on); the building is searched for along the road within 150 m of it, as the strait's
 * stops are. A filling station (art/br/fitout/highway.py), a motor court with its pumps
 * (motorcourt.py) or a motel with its pole sign (roadside.py), all enterable, some paired; each
 * with its lot paved out to the road (pavedLots), cars on it and a payphone.
 */
const HIGHWAY_STOPS: Array<{
  at: [number, number];
  /** The side of the road the stop stands on (a direction off it, world x, z). */
  side: [number, number];
  kinds: Array<"gas" | "court" | "motel">;
}> = [
  // Prison road east of the river crossing, towards Riverwood.
  { at: [1143.7, 169.5], side: [0, -1], kinds: ["motel", "gas"] },
  // Between Northfield and the Central Hospital.
  { at: [1658.3, -1730.2], side: [1, 0], kinds: ["court"] },
  // The island's north road towards the airfield.
  { at: [2838.2, 3376.5], side: [0, -1], kinds: ["motel"] },
  // Between the hospital's hills and Eastport.
  { at: [3110.6, -1415.3], side: [0, 1], kinds: ["court", "gas"] },
  // Bayview to Millhaven.
  { at: [-3544.3, -1630.1], side: [0, 1], kinds: ["gas"] },
  // The island's west road (the west bridge's island end towards West Point).
  { at: [-1135.3, 4474.0], side: [1, 0], kinds: ["gas"] },
  // Northstar Town to Iron Peaks.
  { at: [-1533.2, -3384.3], side: [0, -1], kinds: ["gas"] },
  // The island's east road past the Superstore.
  { at: [1399.0, 3760.0], side: [0, -1], kinds: ["gas"] },
  // The quarry's north road.
  { at: [3767.9, -4081.2], side: [0, 1], kinds: ["gas"] },
  // West of the Southern Military Base.
  { at: [135.6, 1474.6], side: [1, 0], kinds: ["gas"] },
];

function highwayStops(out: Placement[], ctx: Context) {
  const { meta } = ctx;
  // The countryside's field walls and fences are laid out before the stops, and where they fall
  // shifts with any road on the island: one ran through the north road motel's lot (2026-11-15,
  // after East Works' bridge was lengthened). The stops come first on their own stretch of road:
  // countryside pieces within 45 m of a stop's spot go.
  for (let i = out.length - 1; i >= 0; i--) {
    const p = out[i]!;
    if (p.poi !== "countryside") continue;
    if (HIGHWAY_STOPS.some((st) => Math.hypot(p.x - st.at[0], p.z - st.at[1]) < 45))
      out.splice(i, 1);
  }
  const { put } = siteKit(ctx, out);
  const poi = "highway-stops";
  // Each kind: its model, how far its centre stands off the road (the lot in front), its
  // tolerance for uneven ground and how far round it that is sampled (fit-outs: floors and
  // sills), and the length of road it takes.
  const KIND = {
    gas: { model: "roadside-gas", offs: [20, 22.5, 25], rough: 0.28, apron: 1.5, span: 13 },
    court: { model: "modular-motel", offs: [18.5, 21, 24], rough: 0.15, apron: 1.5, span: 24.5 },
    motel: { model: "roadside-motel", offs: [22, 24, 26], rough: 0.25, apron: 2.5, span: 37 },
  } as const;
  for (const stop of HIGHWAY_STOPS) {
    const start = roadNearest(meta, stop.at[0], stop.at[1], 40);
    if (start.d >= 40) continue;
    let along = 0;
    for (const kind of stop.kinds) {
      const k = KIND[kind];
      let placed: Placement | null = null;
      // Out from the stop's spot along the road both ways (or, for a stop's second building,
      // on from the first), 10 m at a time.
      const tries =
        along === 0
          ? [
              0, 10, -10, 20, -20, 30, -30, 40, -40, 60, -60, 80, -80, 100, -100, 125, -125, 150,
              -150,
            ]
          : [
              along,
              along + 10,
              along + 20,
              along + 30,
              -along,
              -along - 10,
              -along - 20,
              -along - 30,
            ];
      search: for (const s of tries)
        for (const off of k.offs) {
          const r = roadNearest(meta, start.px + start.ux * s, start.pz + start.uz * s, 40);
          if (r.d >= 40) continue;
          let nx = -r.uz,
            nz = r.ux;
          if (nx * stop.side[0] + nz * stop.side[1] < 0) [nx, nz] = [-nx, -nz];
          const x = r.px + nx * off,
            z = r.pz + nz * off;
          const turn = facing(-nx, -nz);
          // Never in a town's streets or on a place's pad (Downtown, 2026-11-13, grew where the
          // road south of the prison had a stop).
          if (
            meta.pois.some((p) =>
              p.town
                ? x > p.town.xs[0]! - 150 &&
                  x < p.town.xs[p.town.xs.length - 1]! + 150 &&
                  z > p.town.zs[0]! - 150 &&
                  z < p.town.zs[p.town.zs.length - 1]! + 150
                : (p.padRadius ?? 0) > 0 && Math.hypot(x - p.x, z - p.z) < p.padRadius! + 60,
            )
          )
            continue;
          if (!put(k.model, x, z, turn, { poi, rough: k.rough, apron: k.apron, gap: 2 })) continue;
          placed = out[out.length - 1]!;
          along = Math.abs(s) + k.span / 2 + 18;
          const at = (o: number, t: number) =>
            [r.px + nx * o + r.ux * t, r.pz + nz * o + r.uz * t] as const;
          if (kind === "court") {
            for (const lx of [-10.35, -8.85]) {
              const [dx, dz] = turnXZ(lx, 2.1, turn);
              out.push({
                model: "fuel-dispenser",
                x: +(x + dx).toFixed(2),
                y: +(placed.y + 0.18).toFixed(2),
                z: +(z + dz).toFixed(2),
                turn,
                poi,
              });
            }
            const [px, pz] = turnXZ(13.6, 1.2, turn);
            put("payphone-booth", x + px, z + pz, turn, { poi, gap: 0.2, rough: 2 });
          } else if (kind === "motel") {
            put("motel-sign", ...at(9.5, 14), facing(nx, nz), { poi, gap: 0.3, rough: 3 });
            put("payphone-booth", ...at(off - 10.4, 16.2), turn, { poi, gap: 0.2, rough: 2 });
          } else {
            // A payphone by the shop's west side.
            const [px, pz] = turnXZ(-8.2, -2.5, turn);
            put("payphone-booth", x + px, z + pz, turn, { poi, gap: 0.2, rough: 2 });
          }
          parkOnLot(ctx, put, out, placed);
          break search;
        }
      if (!placed) break;
    }
  }
}

/**
 * Locations upgrade (owner, 2026-11-15: "we need to upgrade those locations, to much deadspace
 * … east port should be like a real harbor port … west point and island village, more buildings
 * unique ones … missing alot of things to be a massive military base … island airfield, also
 * alot of deadspace … ensure new buildings can be enterble/door/stairs"): the owner's Sketchfab
 * downloads and the enterable procedural buildings (build_locations.mjs) for Eastport's
 * container terminal, the Southern Military Base, Island Airfield and the two villages.
 */
function locationsUpgrade(out: Placement[], ctx: Context) {
  eastportTerminal(out, ctx);
  militaryUpgrade(out, ctx);
  airfieldUpgrade(out, ctx);
  westPointUpgrade(out, ctx);
}

/** The first of `spots` ([x, z] world) where `put` takes the model. */
function firstSpot(
  put: GroundPut,
  model: string,
  turn: Placement["turn"],
  spots: Array<[number, number]>,
  opts: { margin?: number; flat?: number; onRoad?: boolean; sink?: number } = {},
) {
  return spots.find(([x, z]) => put(model, x, z, turn, opts)) ?? null;
}

/** A grid of candidate spots over [x0, x1] × [z0, z1] every `step` m, nearest `near` first. */
function spotsIn(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  step: number,
  near: [number, number] = [(x0 + x1) / 2, (z0 + z1) / 2],
) {
  const out: Array<[number, number]> = [];
  for (let z = z0; z <= z1 + 1e-6; z += step)
    for (let x = x0; x <= x1 + 1e-6; x += step) out.push([x, z]);
  return out.sort(
    (a, b) =>
      Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]),
  );
}

/**
 * Eastport's container terminal (build_world.py TERMINALS: land at 2.6 m reclaimed from the sea
 * north of the fishing quay, its north face the quay wall, the berth before it dredged to 13 m):
 * a container ship at the berth under three ship-to-shore cranes, the stacks of the container
 * yard behind them with straddle carriers and reach stackers in its lanes, transit sheds and the
 * harbour master's office by the gate, bollards and floodlights, tugs off the berth; the ferry
 * and a marina by the river mouth.
 */
function eastportTerminal(out: Placement[], ctx: Context) {
  const T = { x0: 4740, x1: 4975, z0: -1905, z1: -1770, y: 2.6 };
  // (Only on a heightfield built with the terminal.)
  if (Math.abs(ctx.heightAt(4860, -1840) - T.y) > 0.3) return;
  const push = (
    model: string,
    x: number,
    y: number,
    z: number,
    turn: Placement["turn"],
    poi = "quay",
  ) => out.push({ model, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), turn, poi });
  const put = groundPlacer(ctx, out, "eastport", (T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2, 260);
  // The quay wall: 40 m sections along the north face (fenders to the berth, −z) and the east
  // face (+x), their capping beams level with the quay. The terrain is level to its last grid
  // point inside the face and drops to the sea floor over the next cell: the wall's back stands
  // just outside that point, its face over the drop (already under water).
  const SP = 10000 / 2560;
  const zIn = -5000 + Math.ceil((T.z0 + 5000) / SP) * SP,
    xIn = -5000 + Math.floor((T.x1 + 5000) / SP) * SP;
  for (let x = T.x0 + 20; x < T.x1; x += 40) {
    const wx = Math.min(x, T.x1 - 20);
    // (Only where the sea comes up to it: the west end meets the shore.)
    if (ctx.heightAt(wx - 18, zIn - 5) < 0 || ctx.heightAt(wx + 18, zIn - 5) < 0)
      push("quay-wall", wx, T.y - 16, zIn - 1.0, 0, "shore");
  }
  for (let z = T.z0 + 20; z < T.z1; z += 40)
    push("quay-wall", xIn + 1.0, T.y - 16, Math.min(z, T.z1 - 20), 3, "shore");
  // The south face, where the basin between the terminal and the fishing quay is water.
  const zInS = -5000 + Math.floor((T.z1 + 5000) / SP) * SP;
  for (let x = T.x1 - 20; x > T.x0; x -= 40)
    if (ctx.heightAt(x - 20, zInS + 4) < 0 && ctx.heightAt(x, zInS + 4) < 0)
      push("quay-wall", x, T.y - 16, zInS + 1.0, 2, "shore");
  // The container ship at the berth (its length along x), 2 m off the wall.
  const [sw, sd] = footAt("container-ship", 1);
  const sx = 4895,
    sz = zIn - 1.7 - 2 - sd / 2;
  // (Its bow and stern taper: the corners need less water than its middle.)
  if (
    [-1, 0, 1].every((i) =>
      [-1, 1].every((j) => ctx.heightAt(sx + (i * sw) / 2, sz + (j * sd) / 2) < (i ? -6 : -8)),
    )
  )
    push("container-ship", sx, -7, sz, 1, "shore");
  // The ship-to-shore cranes: their waterside legs 4 m in from the wall, booms out over the
  // ship (turned so the model's +x, the boom, points north).
  for (const x of [4840, 4890, 4940]) push("sts-crane", x, T.y, zIn + 1.5, 1, "shore");
  // Mooring bollards along the face, between the cranes' legs.
  for (let x = 4824; x < T.x1 - 4; x += 16)
    put("mooring-bollard", x, zIn + 0.6, 0, { margin: 0.2, flat: 0.5 });
  // The harbour master's office and two transit sheds by the gate (west end).
  firstSpot(
    put,
    "harbour-office",
    2,
    [
      [4764, -1886],
      [4768, -1878],
      [4772, -1870],
    ],
    { margin: 1, flat: 0.6 },
  );
  for (const x of [4762, 4790])
    firstSpot(
      put,
      "port-warehouse",
      1,
      [
        [x, -1828],
        [x, -1822],
        [x + 4, -1830],
      ],
      { margin: 1.5, flat: 0.6 },
    );
  // The container yard: blocks of two 40 ft boxes end to end, eight rows deep, stacked one to
  // four high in mixed liveries (deterministic), lanes between the blocks.
  const LIVERY = ["iso-40-red", "iso-40-blue", "iso-40-green", "iso-40-grey", "iso-40-orange"];
  let n = 0;
  for (let bx = 0; bx < 5; bx++)
    for (const bz of [-1862, -1832, -1802]) {
      const cx = 4834 + bx * 31.5;
      // (Two pads left open at the yard's south side: the machines' working ground.)
      if ((bx === 1 || bx === 3) && bz === -1802) continue;
      for (let r = 0; r < 8; r++)
        for (const half of [-1, 1]) {
          const x = cx + half * 6.25,
            z = bz + r * 2.75;
          const roll = hash(77_100 + n, bx * 13 + r);
          n++;
          if (roll < 0.12) continue;
          const pick = (t: number) =>
            LIVERY[Math.floor(hash(77_300 + n * 5 + t, r) * LIVERY.length)]!;
          if (!put(pick(0), x, z, 0, { margin: 0.05, flat: 0.6 })) continue;
          const base = out[out.length - 1]!;
          const tiers = roll < 0.35 ? 1 : roll < 0.7 ? 2 : roll < 0.92 ? 3 : 4;
          for (let t = 1; t < tiers; t++)
            out.push({ ...base, model: pick(t), y: +(base.y + 2.6 * t).toFixed(2) });
        }
    }
  // Machines in the lanes and under the cranes.
  for (const [m, x, z, t] of [
    ["straddle-carrier", 4865.5, -1796, 0],
    ["straddle-carrier", 4928.5, -1796, 0],
    ["reach-stacker", 4865.5, -1784, 0],
    ["reach-stacker", 4928.5, -1784, 0],
    ["semi-cab", 4842, -1888, 1],
    ["reefer-trailer", 4842, -1874, 1],
    ["semi-cab", 4892, -1888, 1],
    ["forklift", 4806, -1858, 0],
    ["port-bus", 4770, -1796, 0],
  ] as Array<[string, number, number, Placement["turn"]]>)
    put(m, x, z, t, { margin: 0.4, flat: 0.8 });
  // Floodlights on the lanes.
  for (const x of [4830, 4890, 4950])
    for (const z of [-1846, -1816, -1786]) put("lot-light", x, z, 0, { margin: 0.2, flat: 0.8 });
  // Tugs off the end of the berth.
  for (const [x, z, t] of [
    [4958, -1990, 0],
    [4935, -2000, 0],
  ] as Array<[number, number, Placement["turn"]]>) {
    const [w, d] = footAt("tugboat", t);
    if (
      [-1, 1].every((i) =>
        [-1, 1].every((j) => ctx.heightAt(x + (i * w) / 2, z + (j * d) / 2) < -4),
      )
    )
      push("tugboat", x, -2.6, z, t, "shore");
  }
  // The ferry at the old pier's side and the marina's sailboats off the river mouth.
  for (const [m, x, z, t, y, depth] of [
    ["lct-ferry", 4930, -1352, 1, -1.4, -2.2],
    ["sailboat", 4905, -1402, 0, -0.5, -1.2],
    ["sailboat", 4918, -1392, 0, -0.5, -1.2],
    ["sailboat", 4931, -1402, 0, -0.5, -1.2],
    ["sailboat", 4944, -1392, 0, -0.5, -1.2],
  ] as Array<[string, number, number, Placement["turn"], number, number]>) {
    const [w, d] = footAt(m, t);
    const wet = [-1, 1].every((i) =>
      [-1, 1].every((j) => ctx.heightAt(x + (i * w) / 2, z + (j * d) / 2) < depth),
    );
    const clear = !out.some((p) => {
      const [pw, pd] = footAt(p.model, p.turn);
      return Math.abs(p.x - x) < (w + pw) / 2 + 1 && Math.abs(p.z - z) < (d + pd) / 2 + 1;
    });
    if (wet && clear) push(m, x, y, z, t, "shore");
  }
}

/**
 * The Southern Military Base made a garrison (owner: "missing alot of things to be a massive
 * military base"): two-storey barrack blocks and a mess hall inside the walls; on the flight
 * line between the south gate and the runway, two hangars with jets, ground-attack planes, an
 * early-warning plane and attack helicopters on the apron; a SAM site east of the compound
 * (Patriot and Hawk launchers, a radar, anti-aircraft guns) and an artillery park west of it
 * (self-propelled guns, towed howitzers, rocket and missile launchers).
 */
function militaryUpgrade(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "southern-military-base");
  if (!poi) return;
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 560);
  const L = (dx: number, dz: number): [number, number] => [poi.x + dx, poi.z + dz];
  const area = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    step: number,
    near?: [number, number],
  ) => spotsIn(poi.x + x0, poi.z + z0, poi.x + x1, poi.z + z1, step, near && L(...near));
  // Inside the walls (±165 m): barrack blocks in rows, the mess hall.
  for (let k = 0; k < 6; k++)
    firstSpot(
      put,
      "barracks-2s",
      0,
      area(-150, -150, 150, 150, 6, k < 4 ? [-60, 30 + k * 18] : [90, 60 + (k - 4) * 20]),
      { margin: 3, flat: 0.6 },
    );
  firstSpot(put, "mess-hall", 0, area(-150, -150, 150, 150, 6, [40, -60]), {
    margin: 3,
    flat: 0.6,
  });
  // The flight line: hangars facing the runway, aircraft on the apron in front of them.
  for (const dx of [-160, 65, 125])
    firstSpot(put, "mil-hangar", 0, area(dx - 40, 235, dx + 40, 300, 5, [dx, 248]), {
      margin: 3,
      flat: 1.0,
    });
  // Their ground crews' trucks parked beside them.
  for (const [m, dx, dz] of [
    ["mil-truck", -125, 240],
    ["fuel-truck", -122, 255],
    ["mil-truck", 160, 240],
    ["fuel-truck", 163, 255],
    ["humvee", 95, 268],
  ] as Array<[string, number, number]>)
    firstSpot(put, m, 0, area(dx - 8, dz - 8, dx + 8, dz + 8, 2, [dx, dz]), {
      margin: 0.8,
      flat: 1.2,
    });
  const apron: Array<[string, Placement["turn"], number, number]> = [
    ["f16", 2, -60, 365],
    ["f16", 2, -35, 365],
    ["f16", 2, -10, 365],
    ["a10", 2, 25, 365],
    ["a10", 2, 50, 365],
    ["e7-awacs", 2, 230, 345],
    ["apache", 0, -250, 350],
    ["apache", 0, -225, 350],
    ["mi24", 0, -200, 350],
    ["mi24", 0, 100, 350],
  ];
  for (const [m, t, dx, dz] of apron)
    firstSpot(put, m, t, area(dx - 12, dz - 25, dx + 12, dz + 15, 4, [dx, dz]), {
      margin: 2,
      flat: 1.6,
    });
  // The SAM site east of the compound, the artillery park west of it. (2026-11-23: the Hawk
  // launchers, the M163s and the M109s had been reduced to 5–18 % of their triangles, missiles
  // in shards, road wheels and hatches floating beside them, and their sources are gone: Patriot
  // launchers, Humvees and tanks, which kept their shape, stand in their places. The owner,
  // 2026-11-23: "fix the 'not fixed yet'".)
  const east: Array<[string, Placement["turn"], number, number]> = [
    ["patriot", 0, 215, -120],
    ["patriot", 0, 240, -95],
    ["patriot", 0, 215, -55],
    ["patriot", 0, 245, -50],
    ["radar-truck", 0, 262, -110],
    ["humvee", 1, 205, -20],
    ["humvee", 1, 230, -10],
    ["sandbags", 0, 228, -140],
    ["sandbags", 1, 270, -80],
  ];
  for (const [m, t, dx, dz] of east)
    firstSpot(put, m, t, area(dx - 15, dz - 15, dx + 15, dz + 15, 3, [dx, dz]), {
      margin: 1.2,
      flat: 1.2,
    });
  const west: Array<[string, Placement["turn"], number, number]> = [
    ["tank", 0, -210, -80],
    ["tank", 0, -198, -80],
    ["tank", 0, -186, -80],
    ["d30-howitzer", 0, -210, -45],
    ["d30-howitzer", 0, -196, -45],
    ["d30-howitzer", 0, -182, -45],
    ["maz-uragan", 0, -210, -5],
    ["maz-uragan", 0, -200, -5],
    ["sx2190", 0, -188, -5],
    ["sx2190", 0, -178, -5],
    ["mil-truck", 0, -220, 30],
    ["mil-truck", 0, -208, 30],
  ];
  for (const [m, t, dx, dz] of west)
    firstSpot(put, m, t, area(dx - 15, dz - 15, dx + 15, dz + 15, 3, [dx, dz]), {
      margin: 1.2,
      flat: 1.2,
    });
}

/**
 * Island Airfield's dead space (owner: "island airfield, also alot of deadspace"): the field
 * south of the runway becomes the passenger side (the terminal with its control tower, an
 * airliner and business jets on the apron with stair trucks and buses, the crash and rescue
 * station, two maintenance hangars); light aircraft on the grass by the hangar row north of it.
 * Rows parallel to the runway (it runs south-west to north-east), the models turned square.
 */
function airfieldUpgrade(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "island-airfield");
  const rw = ctx.meta.runways.find((r) => Math.hypot(r.a[0] - 2516.9, r.a[1] - 4245.8) < 50);
  if (!poi || !rw) return;
  const len = Math.hypot(rw.b[0] - rw.a[0], rw.b[1] - rw.a[1]);
  const ux = (rw.b[0] - rw.a[0]) / len,
    uz = (rw.b[1] - rw.a[1]) / len;
  // The normal toward the south side.
  const nx = -uz,
    nz = ux;
  const s0 = (poi.x - rw.a[0]) * ux + (poi.z - rw.a[1]) * uz;
  /** World point `s` m along the runway from the pad's centre, `d` m off its centreline. */
  const R = (s: number, d: number): [number, number] => [
    rw.a[0] + ux * (s0 + s) + nx * d,
    rw.a[1] + uz * (s0 + s) + nz * d,
  ];
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 700);
  const near = (s: number, d: number, r = 14, step = 4) => {
    const [x, z] = R(s, d);
    return spotsIn(x - r, z - r, x + r, z + r, step, [x, z]);
  };
  const half = rw.width / 2;
  // The passenger side, south of the runway: buildings on a line ~105 m off the centreline,
  // fronts to the runway (north: turn 2).
  for (const [m, s, d] of [
    ["air-terminal", 0, half + 95],
    ["control-tower", 45, half + 92],
    ["crash-station", 95, half + 85],
    ["air-hangar", -85, half + 88],
    ["air-hangar", -140, half + 70],
  ] as Array<[string, number, number]>)
    firstSpot(put, m, 2, near(s, d, 18, 4), { margin: 2, flat: 1.0 });
  // The apron between them and the runway.
  for (const [m, t, s, d] of [
    ["a320", 2, -10, half + 45],
    ["gulfstream", 2, 40, half + 42],
    ["private-jet", 2, 75, half + 38],
    ["stair-truck", 0, 12, half + 52],
    ["stair-truck", 0, 58, half + 52],
    ["port-bus", 1, 25, half + 70],
    ["port-bus", 1, 50, half + 70],
    ["fuel-truck", 0, 100, half + 50],
    ["fire-truck", 0, 110, half + 62],
    ["cessna310", 2, -85, half + 50],
    ["cessna310", 2, -105, half + 40],
  ] as Array<[string, Placement["turn"], number, number]>)
    firstSpot(put, m, t, near(s, d, 10, 3), { margin: 1.5, flat: 1.4 });
  // Landside: the car park behind the terminal (rows of bays, cars, lamps), the fuel farm by
  // the crash station, plane shelters with light aircraft under them at the west end.
  for (let r = 0; r < 3; r++) {
    const spot = firstSpot(put, "lot-lines", 0, near(-5, half + 128 + r * 16, 10, 2), {
      margin: 0.3,
      onRoad: true,
    });
    if (!spot) continue;
    for (let k = 0; k < 6; k++)
      if (hash(9_510 + r * 11 + k, 3) < 0.65)
        put(
          hash(9_520 + r * 7 + k, 5) < 0.6 ? "car-sedan" : "car-pickup",
          spot[0] - 15 + k * 6,
          spot[1] + (k % 2 ? 2.6 : -2.6),
          0,
          { margin: 0.2, onRoad: true },
        );
    put("street-lamp", spot[0] + 20, spot[1], 1, { margin: 0.2, onRoad: true });
  }
  for (let k = 0; k < 3; k++)
    firstSpot(put, "fuel-tank", 0, near(150 + k * 14, half + 110, 8, 2), { margin: 1, flat: 1.2 });
  for (let k = 0; k < 3; k++) {
    const spot = firstSpot(put, "plane-shelter", 2, near(-200 - k * 26, half + 62, 8, 2), {
      margin: 1.5,
      flat: 1.0,
    });
    if (spot) out.push({ ...out[out.length - 1]!, model: k === 1 ? "cessna310" : "cessna172" });
  }
  // Light aircraft on the north side, between the hangar row's road and the runway.
  for (const [m, s, d] of [
    ["cessna172", 60, -(half + 32)],
    ["cessna172", 80, -(half + 34)],
    ["cessna172", 100, -(half + 36)],
    ["cessna310", 125, -(half + 38)],
    ["cessna172", 150, -(half + 40)],
  ] as Array<[string, number, number]>)
    firstSpot(put, m, 0, near(s, d, 10, 3), { margin: 1.5, flat: 1.4 });
}

/**
 * West Point (owner: "west point and island village, more buildings unique ones"): the fire
 * station's compound becomes a hamlet on the hill above the bay: the coast guard station with
 * its lookout, the chapel, cottages of stone, timber and white render down the slope; a fishing
 * hut on stilts and a lifeguard hut in the cove below.
 */
function westPointUpgrade(out: Placement[], ctx: Context) {
  const poi = ctx.meta.pois.find((p) => p.id === "west-point");
  if (!poi) return;
  const put = groundPlacer(ctx, out, poi.id, poi.x, poi.z, 260);
  const ring = (r0: number, r1: number, salt: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    for (let r = r0; r <= r1; r += 9)
      for (let a = 0; a < 360; a += 360 / Math.max(8, Math.round((2 * Math.PI * r) / 14))) {
        const t = ((a + hash(salt, r) * 40) * Math.PI) / 180;
        pts.push([poi.x + Math.cos(t) * r, poi.z + Math.sin(t) * r]);
      }
    return pts;
  };
  // Each building turned to face the fire station (the hamlet's yard).
  const facing = (x: number, z: number): Placement["turn"] => {
    const fx = poi.x - x,
      fz = poi.z - z;
    return (Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : fz > 0 ? 0 : 2) as Placement["turn"];
  };
  const place = (m: string, spots: Array<[number, number]>) => {
    for (const [x, z] of spots) {
      if (put(m, x, z, facing(x, z), { margin: 2.5, flat: 1.0 })) return true;
      // Turned half round when the slope buries the door on the facing side.
      if (put(m, x, z, ((facing(x, z) + 2) & 3) as Placement["turn"], { margin: 2.5, flat: 1.0 }))
        return true;
    }
    return false;
  };
  place("coastguard-station", ring(30, 50, 1));
  place("village-chapel", ring(55, 80, 2));
  for (const [k, m] of [
    "cottage-stone",
    "cottage-white",
    "cottage-wood",
    "cottage-stone",
    "cottage-white",
    "cottage-wood",
    "cottage-stone",
    "bakery",
  ].entries())
    place(m, ring(45 + (k % 3) * 12, 130, 10 + k));
  // The cove below (north): a hut on stilts over the water, the lifeguard hut on the shore.
  for (let x = poi.x - 260; x < poi.x - 100; x += 6) {
    const z = poi.z - 375;
    if (ctx.heightAt(x, z) < -4.5 && ctx.heightAt(x + 8, z) < -3 && ctx.heightAt(x - 8, z) < -3) {
      if (!out.some((p) => Math.abs(p.x - x) < 14 && Math.abs(p.z - z) < 14))
        out.push({ model: "pier-hut", x: +x.toFixed(2), y: -4, z, turn: 2, poi: "shore" });
      break;
    }
  }
  for (const [x, z] of spotsIn(poi.x - 230, poi.z - 380, poi.x - 120, poi.z - 330, 4, [
    poi.x - 170,
    poi.z - 360,
  ]))
    if (put("lifeguard-hut", x, z, 2, { margin: 1, flat: 1.6 })) break;
}

/**
 * A paved lot's surface height at a cell corner (pavedLots; the structures renderer lays the
 * cells): the highest of the ground there and half a metre off diagonally, 10 cm up. A function
 * of the position alone, so neighbouring cells share their corners with no seam; it follows the
 * ground (a ditch by the road dips under it rather than being bridged), and no crest within a
 * 2 m cell pokes through.
 */
export function lotHeight(heightAt: (x: number, z: number) => number, x: number, z: number) {
  return (
    Math.max(
      heightAt(x, z),
      heightAt(x - 0.5, z - 0.5),
      heightAt(x + 0.5, z - 0.5),
      heightAt(x - 0.5, z + 0.5),
      heightAt(x + 0.5, z + 0.5),
    ) + 0.1
  );
}

/**
 * The roadside stops' asphalt (owner, 2026-11-12: "add some asphalt road to the houses/gas
 * station so it's not randomly on grass"): each motel's front paved from its front wall (the
 * motor court's canopy keeps its concrete apron) out to its road, the full width of the
 * building, in 2 m cells laid on the ground by the structures renderer with the roads' asphalt.
 * Each cell as its four corners' (x, z), world metres. Render only: the ground under it is the
 * terrain (it rides 10 cm above it, lotHeight).
 */
export function pavedLots(layout: Placement[], meta: WorldMeta): number[][] {
  const LOTS: Record<string, Array<{ x0: number; x1: number; from: number }>> = {
    // From the front sidewalk pad's edge (z 8.51).
    "roadside-motel": [{ x0: -18.5, x1: 18.5, from: 8.6 }],
    // In front of the cabin block and between it and the reception from the walls' line; in
    // front of the canopy from its edge (its apron is concrete).
    "modular-motel": [
      { x0: -5.3, x1: 12.4, from: 2.1 },
      { x0: -12.4, x1: -5.3, from: 5.5 },
    ],
    // The filling station's forecourt from its sidewalk's edge (z 3.65), under its roof round
    // the pump island and out to the road, a car's width either side of the building.
    "roadside-gas": [{ x0: -9.4, x1: 9.4, from: 3.7 }],
  };
  const CELL = 2;
  const cells: number[][] = [];
  for (const p of layout) {
    const lots = LOTS[p.model];
    if (!lots || (p.poi !== "strait-roadside" && p.poi !== "highway-stops")) continue;
    const w = (lx: number, lz: number) => {
      const [dx, dz] = turnXZ(lx, lz, p.turn);
      return [p.x + dx, p.z + dz] as const;
    };
    for (const { x0, x1, from } of lots) {
      const n = Math.round((x1 - x0) / CELL);
      for (let i = 0; i < n; i++) {
        const a = x0 + ((x1 - x0) * i) / n,
          b = x0 + ((x1 - x0) * (i + 1)) / n;
        // Out from the building until the cell reaches the road (its 7 m carriageway).
        for (let z = from; z < from + 40; z += CELL) {
          const [cx, cz] = w((a + b) / 2, z + CELL / 2);
          const d = roadDistance(meta, cx, cz, 12);
          cells.push([...w(a, z), ...w(b, z), ...w(b, z + CELL), ...w(a, z + CELL)]);
          if (d < 3.5 + CELL) break;
        }
      }
    }
  }
  return cells;
}

/**
 * Cover on the long bridges (audit P1: crossing 100+ m of open deck was a shooting gallery): an
 * abandoned car and short jersey-barrier rows on alternating sides, the middle lane kept clear.
 * On the deck's arch (bridges.ts: the same height formula); only on bridges close to an axis, as
 * placements turn by quarter turns and a diagonal car would poke through the rail.
 */
function bridgeCover(out: Placement[], ctx: Context) {
  for (const b of ctx.meta.bridges) {
    const [ax, az] = b.a,
      [bx, bz] = b.b;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 50) continue;
    const dir = [(bx - ax) / length, (bz - az) / length] as const;
    const side = [-dir[1], dir[0]] as const;
    const alongX = Math.abs(dir[0]) > 0.94,
      alongZ = Math.abs(dir[1]) > 0.94;
    const ha = ctx.heightAt(ax, az),
      hb = ctx.heightAt(bx, bz);
    const deckAt = (t: number) => deckHeight(b, ha, hb, t);
    const put = (model: string, t: number, off: number, turn: Placement["turn"]) =>
      out.push({
        model,
        x: +(ax + (bx - ax) * t + side[0] * off).toFixed(2),
        y: +deckAt(t).toFixed(2),
        z: +(az + (bz - az) * t + side[1] * off).toFixed(2),
        turn,
        poi: "bridges",
      });
    const half = b.width / 2;
    const cars = Math.max(1, Math.floor(length / 70));
    for (let k = 0; k < cars; k++) {
      const t = (k + 0.5) / cars;
      const s = k % 2 ? 1 : -1;
      const car = hash(k, Math.round(ax)) < 0.5 ? "car-sedan" : "car-pickup";
      // Its corners inside the rail (0.35 m) on a deck up to 20° off the axis: half its width
      // across, and its skewed length's share.
      const [len, wide] = FOOT[car]!;
      const skew = Math.min(Math.abs(dir[0]), Math.abs(dir[1])),
        straight = Math.max(Math.abs(dir[0]), Math.abs(dir[1]));
      const reach = (wide / 2) * straight + (len / 2) * skew;
      if (alongX || alongZ)
        put(
          car,
          t,
          s * Math.min(half - 1.7, half - 0.35 - reach - 0.15),
          // Lengthwise on the deck (a car's length is along x at turn 0: the turn was the other
          // way round, and every bridge's cars stood across a lane with their ends through
          // the rail, owner 2026-11-11: "a car stuck in the bridge at the dam").
          alongX ? 0 : 1,
        );
      // Jersey rows (each block 2 m long, quarter-turned along the nearer axis).
      const turn: Placement["turn"] = Math.abs(dir[0]) > Math.abs(dir[1]) ? 1 : 0;
      for (let j = 0; j < 3; j++)
        put("jersey", t + (12 + j * 2.1) / length, -s * (half - 1.1), turn);
    }
  }
}
