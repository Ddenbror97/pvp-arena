import { MINE_PORTALS, MINE_TUNNELS, tunnelLine, type MineTunnel } from "./mine-layout";

/**
 * Iron Peak Mines: the lamps (owner's spec §8: warm industrial lamps, cool daylight near the
 * entrances, occasional red emergency lights, soft light round the machinery, darker cave
 * branches; never so dark that a player needs more brightness). Baked into the rock's vertex
 * light (mine-surface.ts) and drawn as glowing fixtures (mine-renderer.ts): no real-time lights.
 *
 * Deterministic: the same list for the bake and the renderer.
 */

export type MineLampKind = "bulkhead" | "flood" | "fluorescent" | "emergency" | "daylight";

export type MineLamp = {
  x: number;
  y: number;
  z: number;
  /** Linear RGB, intensity folded in. */
  color: [number, number, number];
  /** Reach (m): the light is gone by here. */
  range: number;
  kind: MineLampKind;
  /** Which wall it hangs on (the inward facing, plan unit vector); 0, 0 for a hanging lamp. */
  face: [number, number];
  /** A hanging lamp's hanger: up to the roof this far over it (m; mine-surface.ts seatLamps). */
  hang?: number;
};

const WARM: [number, number, number] = [1, 0.7, 0.42];
const COOL: [number, number, number] = [0.78, 0.9, 1];
const RED: [number, number, number] = [1, 0.12, 0.06];
const DAY: [number, number, number] = [0.82, 0.88, 1];

const scale = (c: [number, number, number], k: number): [number, number, number] => [
  c[0] * k,
  c[1] * k,
  c[2] * k,
];

/** Spacing (m) and strength along each kind of tunnel; caves are left darker. */
const ALONG: Record<MineTunnel["kind"], { every: number; power: number } | null> = {
  rail: { every: 16, power: 2.4 },
  incline: { every: 18, power: 2 },
  drift: { every: 20, power: 1.7 },
  cave: { every: 34, power: 1.1 },
  chamber: null,
  shaft: null,
};

/** Rooms with their own light (fluorescent tubes, more and cooler). */
const COOL_ROOMS = new Set(["workshop", "personnel", "storage", "ventilation", "rail-station"]);
/** Every n-th lamp along these is a red emergency lamp. */
const EMERGENCY: Record<string, number> = { t8: 3, t10: 4, t11: 3, collapsed: 2, maintenance: 3 };

let built: MineLamp[] | null = null;

/**
 * Every lamp; with `ground` (the terrain), none of the tunnels' own out in a portal's open
 * cutting (no wall to hang on there: less than a metre of rock over the lamp).
 */
export function mineLamps(ground?: (x: number, z: number) => number): MineLamp[] {
  const all = allLamps();
  return ground ? all.filter((l) => l.kind === "daylight" || ground(l.x, l.z) > l.y + 1) : all;
}

function allLamps(): MineLamp[] {
  if (built) return built;
  const out: MineLamp[] = [];
  for (const t of MINE_TUNNELS) {
    const line = tunnelLine(t);
    if (t.kind === "chamber" || t.kind === "shaft") {
      chamberLamps(out, t, line);
      continue;
    }
    // The flooded cave: the pumping station's work lights along its dry side.
    const spec = t.id === "flooded" ? { every: 14, power: 1.9 } : ALONG[t.kind];
    if (!spec) continue;
    // Walk the line, a lamp every `every` m, on alternating walls.
    let next = spec.every / 2,
      run = 0,
      n = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!,
        b = line[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (next <= run + len) {
        const f = (next - run) / len;
        const x = a[0] + (b[0] - a[0]) * f,
          z = a[1] + (b[1] - a[1]) * f,
          floor = a[2] + (b[2] - a[2]) * f,
          w = a[3] + (b[3] - a[3]) * f,
          k = a[5] + (b[5] - a[5]) * f;
        const ux = (b[0] - a[0]) / len,
          uz = (b[1] - a[1]) / len;
        const side = n % 2 ? 1 : -1;
        // The wall's inward facing on that side.
        const nx = uz * side,
          nz = -ux * side;
        const red = EMERGENCY[t.id] && n % EMERGENCY[t.id]! === EMERGENCY[t.id]! - 1;
        // A crawl under the collapse gets none (its lamps are under the fall).
        if (k > 1.6)
          out.push({
            x: x - nx * (w - 0.3),
            y: floor + Math.min(k - 0.3, 3.1),
            z: z - nz * (w - 0.3),
            color: red ? scale(RED, 1.2) : scale(WARM, spec.power),
            range: red ? 14 : 22,
            kind: red ? "emergency" : "bulkhead",
            face: [nx, nz],
          });
        n++;
        next += spec.every;
      }
      run += len;
    }
  }
  // Daylight at each portal, a little outside the mouth and up: the sky seen through it.
  for (const p of MINE_PORTALS) {
    const [dx, dz] = p.dir;
    if (p.id === "C")
      out.push({
        x: p.x,
        y: p.floor + p.height - 2,
        z: p.z,
        color: scale(DAY, 3.2),
        range: 30,
        kind: "daylight",
        face: [0, 0],
      });
    else
      out.push({
        x: p.x - dx * 5,
        y: p.floor + p.height * 0.8,
        z: p.z - dz * 5,
        color: scale(DAY, 6),
        range: 46,
        kind: "daylight",
        face: [dx, dz],
      });
  }
  built = out;
  return out;
}

/** A chamber's lamps: along both long walls, and floodlights for the big ones. */
function chamberLamps(out: MineLamp[], t: MineTunnel, line: ReturnType<typeof tunnelLine>) {
  const a = line[0]!,
    b = line[line.length - 1]!;
  const [ax, az, floor, w, h, k] = a;
  const len = Math.hypot(b[0] - ax, b[1] - az);
  const ux = len > 0 ? (b[0] - ax) / len : 1,
    uz = len > 0 ? (b[1] - az) / len : 0;
  const cool = COOL_ROOMS.has(t.id);
  if (t.kind === "shaft") {
    // A lamp every 8 m up the shaft's wall.
    for (let y = floor + 3; y < floor + h - 2; y += 8)
      out.push({
        x: ax + w - 0.3,
        y,
        z: az,
        color: scale(WARM, 1.4),
        range: 14,
        kind: "bulkhead",
        face: [-1, 0],
      });
    return;
  }
  // Lamps along both side walls, over the whole length and round the ends.
  const total = len + 2 * w;
  const every = cool ? 7 : 11;
  const count = Math.max(1, Math.round(total / every));
  for (let i = 0; i < count; i++) {
    const s = -w + ((i + 0.5) / count) * total;
    for (const side of [-1, 1]) {
      const nx = uz * side,
        nz = -ux * side;
      const along = Math.max(0, Math.min(len, s));
      out.push({
        x: ax + ux * along - nx * (w - 0.35),
        y: floor + Math.min(k - 0.5, cool ? 3 : 4.2),
        z: az + uz * along - nz * (w - 0.35),
        color: cool ? scale(COOL, 1.9) : scale(WARM, 2.6),
        range: cool ? 16 : 26,
        kind: cool ? "fluorescent" : "bulkhead",
        face: [nx, nz],
      });
    }
  }
  // The big rooms: floodlights hung high over the floor.
  if (w >= 7.5)
    for (const f of [0.2, 0.8]) {
      const along = len * f;
      out.push({
        x: ax + ux * along,
        y: floor + Math.min(h - 3, 16),
        z: az + uz * along,
        color: scale(cool ? COOL : WARM, h > 20 ? 7 : 3.2),
        range: h > 20 ? 48 : 26,
        kind: "flood",
        face: [0, 0],
      });
    }
}
