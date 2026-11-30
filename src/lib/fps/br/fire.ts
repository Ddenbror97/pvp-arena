/**
 * Battle royale fires without three.js: the server burns who stands in them (match.ts
 * stepNades) and the clients draw them (nade-renderer.ts), from the same cells.
 *
 * As in 1v1/5v5 (effects.ts fireCells): the flames flood-fill a grid over the floor from where
 * the incendiary landed, out to the fire's own ragged edge (fireReaches) at spreadSpeed, each
 * cell catching at its own moment (fireDelay); they climb steps but not walls or ledges, never
 * cross a wall (only a little way round its end, and later), never drop to a floor below, and
 * never burn on the sea. They were a flat circle of
 * GRENADES.fire.radius alight all at once (and 14 orange cones on screen).
 */
import { GRENADES } from "../grenades/rules";
import { fireDelay, fireReaches, fireShape } from "../grenades/effects";
import type { StaticWorld } from "./static-world";

const F = GRENADES.fire;
/** Under this the ground is the sea (y = 0): no flame. */
const SEA_Y = 0.05;

/**
 * The cells, flattened [x, y, z, delayMs, …], of an incendiary that hit the floor at (x, y, z)
 * (the grenade's centre at the impact). The same on the server and every client: integer
 * hashing, square roots and the world's own queries only.
 */
export function brFireCells(x: number, y: number, z: number, world: StaticWorld): number[] {
  const c = F.cell;
  const shape = fireShape(x, z);
  // The floor it lies on (or under its centre by its radius where nothing else is found).
  let ground = world.supportAt(x, z, 0.05, y + 0.05);
  if (y - ground > 0.6) ground = y - GRENADES.physics.radius;
  const out: number[] = [];
  const round = (v: number) => Math.round(v * 100) / 100;
  const wet = (gx: number, gy: number, gz: number) =>
    gy < SEA_Y && world.hf.heightAt(gx, gz) < SEA_Y;
  if (wet(x, ground, z)) return out;
  const key = (i: number, k: number) => (i + 512) * 1024 + (k + 512);
  const seen = new Set<number>([key(0, 0)]);
  const queue: Array<[number, number, number, number, number, number]> = [[0, 0, x, ground, z, 0]];
  for (let head = 0; head < queue.length && out.length / 4 < F.maxCells; head++) {
    const [i, k, px, py, pz, path] = queue[head]!;
    const dx = px - x,
      dz = pz - z;
    out.push(
      round(px),
      round(py),
      round(pz),
      fireDelay(shape, i, k, Math.sqrt(dx * dx + dz * dz), path),
    );
    for (const [di, dk] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ni = i + di,
        nk = k + dk;
      const id = key(ni, nk);
      if (seen.has(id)) continue;
      const qx = x + ni * c,
        qz = z + nk * c;
      if (!fireReaches(shape, qx - x, qz - z, path + c)) continue;
      // Floor under the cell within a step of its neighbour's (from above: a floor below is
      // never reached, a ledge above never climbed).
      const qy = world.supportAt(qx, qz, 0.05, py + F.stepUp);
      if (qy < py - F.stepUp || wet(qx, qy, qz)) continue;
      // No wall in the cell, nor between the two (just above the higher floor).
      const lift = Math.max(qy, py) + 0.12;
      if (world.blocked(qx, qy + 0.12, qz, 0.3, 0.05)) continue;
      if (world.blocked((px + qx) / 2, lift, (pz + qz) / 2, 0.3, 0.05)) continue;
      seen.add(id);
      queue.push([ni, nk, qx, qy, qz, path + c]);
    }
  }
  return out;
}

/** Feet at (x, y, z) in a cell alight `ageMs` after the burst (caught, not burnt down). */
export function brInFire(
  cells: readonly number[],
  ageMs: number,
  x: number,
  y: number,
  z: number,
): boolean {
  if (ageMs < 0 || ageMs >= F.durationMs) return false;
  for (let i = 0; i < cells.length; i += 4) {
    const cy = cells[i + 1]!;
    if (
      Math.abs(x - cells[i]!) < F.reach &&
      Math.abs(z - cells[i + 2]!) < F.reach &&
      y > cy - 0.3 &&
      y < cy + 0.6 &&
      ageMs >= cells[i + 3]!
    )
      return true;
  }
  return false;
}
