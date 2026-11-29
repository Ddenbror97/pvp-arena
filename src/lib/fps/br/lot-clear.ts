import { modelDoors } from "./doors";
import { LOT_BOUNDARIES, type Placement } from "./layout";
import { turnPoint } from "./loot-spots";
import { turnBox, type CollisionData } from "./static-world";

/**
 * The lots' boundaries kept off the buildings' doorways (world polish, 2026-11-29): the plank
 * fences and garden walls collide (the old yard fence did not), so a section standing across
 * the way into a house, a shed or a courtyard (a side or back door the lot's front gate does not
 * serve) is left out: a gap in the fence where the path to the door runs.
 *
 * The way in: from each doorway at the piece's level (within 1.2 m of the door's sill), out
 * 4.5 m on both sides of the door's line (inside is the building's own floor), as wide as the
 * door and 0.8 m more on each side.
 */
export const DOORWAY_CLEAR = { out: 4.5, side: 0.8, level: 1.2 } as const;

export function clearLotDoorways(
  placed: readonly Placement[],
  collision: CollisionData,
): Placement[] {
  const pieces = placed.filter((p) => LOT_BOUNDARIES.has(p.model));
  if (!pieces.length) return [...placed];
  // The pieces by 16 m cell, so each doorway looks at the few round it.
  const CELL = 16;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cz + 4096) * 8192 + (cx + 4096);
  const boxOf = pieces.map((p) => {
    const b = (collision.models[p.model] ?? []).reduce(
      (u, q) => [
        Math.min(u[0]!, q[0]!),
        Math.min(u[1]!, q[1]!),
        Math.min(u[2]!, q[2]!),
        Math.max(u[3]!, q[3]!),
        Math.max(u[4]!, q[4]!),
        Math.max(u[5]!, q[5]!),
      ],
      [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
    );
    const [x0, , z0, x1, , z1] = turnBox(
      b as [number, number, number, number, number, number],
      p.turn,
    );
    return [p.x + x0!, p.z + z0!, p.x + x1!, p.z + z1!] as const;
  });
  for (const [i, b] of boxOf.entries())
    for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++)
      for (let cz = Math.floor(b[1] / CELL); cz <= Math.floor(b[3] / CELL); cz++) {
        const k = key(cx, cz);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  const drop = new Set<number>();
  const { out, side, level } = DOORWAY_CLEAR;
  for (const p of placed) {
    if (LOT_BOUNDARIES.has(p.model)) continue;
    for (const d of modelDoors(collision, p.model)) {
      const [dx, dz] = turnPoint(d.x, d.z, p.turn);
      const x = p.x + dx,
        z = p.z + dz,
        y = p.y + d.y0;
      // The door's panel runs along x (turned): the way in and out runs along z.
      const alongX = (d.along === "x") !== ((p.turn & 1) === 1);
      const half = d.width / 2 + side;
      const zone = alongX
        ? [x - half, z - out, x + half, z + out]
        : [x - out, z - half, x + out, z + half];
      for (let cx = Math.floor(zone[0]! / CELL); cx <= Math.floor(zone[2]! / CELL); cx++)
        for (let cz = Math.floor(zone[1]! / CELL); cz <= Math.floor(zone[3]! / CELL); cz++)
          for (const i of grid.get(key(cx, cz)) ?? []) {
            if (drop.has(i)) continue;
            const b = boxOf[i]!;
            if (Math.abs(pieces[i]!.y - y) > level) continue;
            if (b[0] < zone[2]! && b[2] > zone[0]! && b[1] < zone[3]! && b[3] > zone[1]!)
              drop.add(i);
          }
    }
  }
  if (!drop.size) return [...placed];
  const gone = new Set([...drop].map((i) => pieces[i]!));
  return placed.filter((p) => !gone.has(p));
}
