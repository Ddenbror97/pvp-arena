import { describe, expect, it } from "vitest";
import type { Heightfield } from "@/lib/fps/br/heightfield";
import { SLANT } from "@/lib/fps/br/slants";
import type { Placement } from "@/lib/fps/br/layout";
import { StaticWorld } from "@/lib/fps/br/static-world";

/**
 * The collision queries' visit stamps (static-world.ts `scratch`): a byte per box and per
 * slanted wall since 2026-12-09 (16 bits before), so they wrap every 255 stamped queries and
 * each wrap clears them. A stamp left from before a wrap that a later query happened to reuse
 * would make that query skip the box: a wall a body walks through, a shot or a look that passes
 * it. These run the queries across many wraps, at every alignment, against their answers from
 * a fresh world.
 */
const flat = { heightAt: () => 0, raycast: () => null } as unknown as Heightfield;

/** textured-kit.mjs `slab`'s staircase for a wall (slants.ts `staircase`): its boxes, rounded. */
function staircase(ax: number, az: number, bx: number, bz: number, half: number, n: number) {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const dx = bx - ax,
    dz = bz - az,
    e = half * 0.75;
  const out: number[][] = [];
  for (let k = 0; k < n; k++) {
    const xa = ax + (dx * k) / n,
      za = az + (dz * k) / n,
      xb = ax + (dx * (k + 1)) / n,
      zb = az + (dz * (k + 1)) / n;
    out.push(
      [
        Math.min(xa, xb) - e,
        0,
        Math.min(za, zb) - e,
        Math.max(xa, xb) + e,
        3,
        Math.max(za, zb) + e,
      ].map(r3),
    );
  }
  return out;
}

/** A fixed sequence in [0, 1). */
function sequence(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Walls at an angle, crates across the 4 m cells' edges, and a long wall: all in 60 × 60 m. */
function world() {
  const wall = staircase(-6, -1.6, 6, 1.6, 0.25, 16);
  const placements: Placement[] = [
    { model: "wall", x: 0, y: 0, z: 0, turn: 0, poi: "" },
    { model: "wall", x: 18, y: 0, z: 14, turn: 1, poi: "" },
    { model: "wall", x: -16, y: 0, z: 20, turn: 2, poi: "" },
  ];
  const next = sequence(5);
  const crates: number[][] = [];
  for (let i = 0; i < 160; i++) {
    const x = (next() - 0.5) * 56,
      z = (next() - 0.5) * 56,
      w = 0.5 + next() * 5,
      d = 0.5 + next() * 5,
      y = next() * 4;
    crates.push([x, y, z, x + w, y + 0.5 + next() * 3, z + d]);
  }
  crates.push([-30, 0, -29, 30, 4, -28]);
  const solid = new StaticWorld(flat, placements, { voxel: 0.3, models: { wall } }, null, crates);
  expect(solid.slantCount).toBeGreaterThan(0);
  return solid;
}

const scratchOf = (w: StaticWorld) =>
  (w as unknown as { scratch: { seen: ArrayLike<number>; stamp: number } }).scratch;

/** A stamped query that meets nothing (several empty cells): moves the stamp on by one. */
const filler = (w: StaticWorld) => w.forEachBox(1000, 1000, 1010, 1010, () => {});

type Answer = unknown;
/** The queries that take a stamp (more than one cell), each giving a comparable answer. */
function queries(w: StaticWorld): Array<() => Answer> {
  const next = sequence(17);
  const out: Array<() => Answer> = [];
  const faces = new Float64Array(12);
  for (let i = 0; i < 60; i++) {
    const x = (next() - 0.5) * 50,
      z = (next() - 0.5) * 50,
      s = 2 + next() * 14;
    out.push(() => {
      const visited: number[] = [];
      w.forEachBox(x, z, x + s, z + s, (b) => visited.push(b));
      return visited;
    });
    out.push(() => {
      const visited: number[] = [];
      w.forEachSlant(x, z, x + s, z + s, (o) => visited.push(o / SLANT));
      return visited;
    });
    const a = next() * Math.PI * 2,
      y = 0.2 + next() * 3;
    out.push(() => w.raycast(x, y, z, Math.cos(a), -0.05, Math.sin(a), 40));
    out.push(() => w.raycast(x, y, z, Math.cos(a), 0, Math.sin(a), 80, true));
    out.push(() => {
      const n = w.slantFaces(x, 0.1, z, 1.8, 0.6, faces);
      return [n, ...faces.slice(0, n * 3)];
    });
    out.push(() => [w.blocked(x, y, z, 1.8, 0.6), w.supportAt(x, z, 0.6, 8)]);
  }
  return out;
}

describe("collision query stamps (a byte each, cleared when they wrap)", () => {
  it("answer every query as a fresh world does, at every stamp across many wraps", () => {
    const reference = queries(world()).map((q) => q());
    // The comparison is not of nothing: boxes, walls and hits are found.
    const flatten = reference.flat(2) as unknown[];
    expect(flatten.filter((v) => typeof v === "number").length).toBeGreaterThan(1_000);
    expect(
      reference.filter((r) => r && (r as { kind?: string }).kind === "box").length,
    ).toBeGreaterThan(20);
    for (const r of reference)
      if (Array.isArray(r) && r.every((v) => Number.isInteger(v)))
        expect(new Set(r).size).toBe(r.length);
    const w = world(),
      list = queries(w);
    let stamped = 0;
    // 600 rounds, each query preceded by a different number of fillers (0 to 300): every query
    // meets every stamp value, the last before a wrap and the first after one included.
    for (let round = 0; round < 12; round++)
      list.forEach((q, i) => {
        const fill = (round * 151 + i * 37) % 301;
        for (let k = 0; k < fill; k++) filler(w);
        stamped += fill;
        expect(q(), `round ${round}, query ${i}`).toEqual(reference[i]);
      });
    expect(stamped).toBeGreaterThan(255 * 100);
  });

  it("visit a box again that no query met for exactly one cycle of stamps", () => {
    // Box b is met at stamp s, then 254 queries elsewhere: the next stamp is s again. A wrap
    // that did not clear the stamps would skip b (its stamp says this query already met it).
    const w = world();
    const box = () => {
      const visited: number[] = [];
      w.forEachBox(-3, -3, 3, 3, (b) => visited.push(b));
      return visited;
    };
    const wall = () => {
      const visited: number[] = [];
      w.forEachSlant(-3, -3, 3, 3, (o) => visited.push(o));
      return visited;
    };
    const ray = () => w.raycast(-20, 1.5, 0, 1, 0, 0, 40);
    const boxes = box(),
      walls = wall(),
      hit = ray();
    expect(boxes.length).toBeGreaterThan(3);
    expect(walls.length).toBeGreaterThan(0);
    expect(hit).not.toBeNull();
    for (const [name, query, answer] of [
      ["boxes", box, boxes],
      ["walls", wall, walls],
      ["ray", ray, hit],
    ] as const)
      for (let offset = 0; offset < 258; offset++) {
        for (let k = 0; k < offset; k++) filler(w);
        expect(query()).toEqual(answer);
        for (let k = 0; k < 254; k++) filler(w);
        expect(query(), `${name}, offset ${offset}`).toEqual(answer);
      }
  });

  it("hold a byte a box: half the 16-bit stamps' memory", () => {
    const w = world();
    const s = scratchOf(w);
    expect(s.seen).toBeInstanceOf(Uint8Array);
    expect((s.seen as Uint8Array).length).toBe(w.boxCount);
    // The counter wraps at 255 and never stores a stamp a byte cannot hold.
    for (let k = 0; k < 1_000; k++) {
      filler(w);
      expect(s.stamp).toBeGreaterThanOrEqual(1);
      expect(s.stamp).toBeLessThanOrEqual(255);
    }
  });
});
