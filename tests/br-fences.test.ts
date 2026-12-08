import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { createFenceRenderer } from "@/lib/fps/br/fence-renderer";
import {
  fenceMiddle,
  fencesUnder,
  FENCE_BLAST_HITS,
  FENCE_BOXES,
  FENCE_HITS,
  islandFences,
  nearestBreaks,
  withFences,
  type FenceSet,
} from "@/lib/fps/br/fences";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { pickUp } from "@/lib/fps/br/inventory";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brViewFor,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import { shatterAlong, shatterAround } from "@/lib/fps/br/panes";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { spec, type Vehicle } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * Owner, 2026-11-29: "Countryside rail fences. Should they get collision too? no those can be
 * breakable with shots and vichele can drive over there". The farm paddocks' rail fences stop
 * nothing, as before; a section breaks when a shot, a thrown grenade or a knife passes through
 * it, a blast reaches it or a vehicle runs into it, for everyone in the match.
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, island: Island, set: FenceSet;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  island = buildIsland(hf, cover, meta, collision);
  set = island.fences;
}, 120_000);

/** A section along x, away from any other (the paddocks' long sides). */
function lone() {
  for (let id = 0; id < set.count; id++) {
    const b = set.boxes.subarray(id * 6, id * 6 + 6);
    if (b[3]! - b[0]! < 2) continue;
    const [x, , z] = fenceMiddle(set, id);
    if (fencesUnder(set, new Uint8Array(set.count), x, b[1]!, z, 0, 6, 6).length === 3) return id;
  }
  throw new Error("no section along x");
}

describe("the countryside's breakable rail fences", () => {
  it("lists every paddock section, the same ids from the same layout", () => {
    expect(set.count).toBeGreaterThan(800);
    const again = islandFences(island.layout);
    expect(again.count).toBe(set.count);
    expect([...again.boxes]).toEqual([...set.boxes]);
    for (let id = 0; id < set.count; id++) {
      const p = island.layout[set.placement[id]!]!;
      expect(FENCE_BOXES[p.model], p.model).toBeTruthy();
      const b = set.boxes.subarray(id * 6, id * 6 + 6);
      expect(Math.max(b[3]! - b[0]!, b[5]! - b[2]!)).toBeCloseTo(2.17, 1);
      expect(b[4]! - b[1]!).toBeCloseTo(1.2, 2);
    }
    const kit = JSON.parse(readFileSync("art/br/assets/kit.json", "utf8")) as {
      assets: Array<{ id: string; collision: string }>;
    };
    // Still no collision: a 1.2 m fence would trap players who jump 0.9 m.
    expect(kit.assets.find((a) => a.id === "fence-rail")?.collision).toBe("none");
  });

  it("breaks the sections a shot passes through, and none it stops short of or misses", () => {
    const broken = new Uint8Array(set.count);
    const log: number[] = [];
    const w = withFences(island.solid, set, broken, (id) => log.push(id));
    const id = lone();
    const [x, y, z] = fenceMiddle(set, id);
    // Stopped 2 m short of it (a wall or a player hit before it): whole.
    shatterAlong(w, x, y, z - 5, 0, 0, 1, 3);
    expect(broken[id]).toBe(0);
    // Over it: whole.
    shatterAlong(w, x, y + 1.2, z - 5, 0, 0, 1, 10);
    expect(broken[id]).toBe(0);
    // Through it: broken, once.
    shatterAlong(w, x, y, z - 5, 0, 0, 1, 10);
    shatterAlong(w, x, y, z - 5, 0, 0, 1, 10);
    expect(broken[id]).toBe(1);
    expect(log).toEqual([id]);
    // It never stopped anyone, broken or whole.
    expect(w.blocked(x, y - 0.6, z, 1.7, 0.35)).toBe(
      island.solid.blocked(x, y - 0.6, z, 1.7, 0.35),
    );
  });

  it("breaks what a blast reaches", () => {
    const broken = new Uint8Array(set.count);
    const w = withFences(island.solid, set, broken);
    const id = lone();
    const [x, y, z] = fenceMiddle(set, id);
    shatterAround(w, x, y, z + 8, 4);
    expect(broken[id]).toBe(0);
    shatterAround(w, x, y, z + 3, 4);
    expect(broken[id]).toBe(1);
  });

  it("breaks the sections under a vehicle's footprint, not the ones beside it", () => {
    const id = lone();
    const [x, , z] = fenceMiddle(set, id);
    const y = set.boxes[id * 6 + 1]!;
    const none = new Uint8Array(set.count);
    // A car (1.8 × 4.75 m) across the fence, nose north (yaw 0: forward −z).
    expect(fencesUnder(set, none, x, y, z, 0, 1.8, 4.75)).toContain(id);
    // Parked alongside, 3 m off.
    expect(fencesUnder(set, none, x, y, z + 3, Math.PI / 2, 1.8, 4.75)).not.toContain(id);
  });

  it("goes for everyone in the match: a car driven through it, then the views", () => {
    const t = 100_000;
    const id = lone();
    const [x, , z] = fenceMiddle(set, id);
    // A car parked 30 m off, nobody at the wheel.
    const car: Vehicle = {
      id: 0,
      kind: "sedan",
      condition: "good",
      x,
      y: island.solid.supportAt(x, z + 30, 0.2, 1e4),
      z: z + 30,
      yaw: 0,
      speed: 0,
      pitch: 0,
      roll: 0,
      health: spec("sedan").health,
      maxHealth: spec("sedan").health,
      driver: -1,
      destroyed: false,
    };
    const state: BrMatchState = createBrMatch(meta, 7, (px, pz) => hf.heightAt(px, pz), [], {
      vehicles: [car],
    });
    seatHuman(state, "u1", "Driver");
    state.phase = "active";
    state.planeAt = t - 600_000;
    const b = state.seats[0]!.body;
    Object.assign(b, { x: x + 40, z, y: island.solid.supportAt(x + 40, z, 0.35, 1e4) });
    Object.assign(b, { phase: "ground", grounded: true });
    stepBrMatch(state, island.solid, meta, new Map(), t, TICK_MS, new Map() as never);
    expect(state.fenceBroken?.length).toBe(set.count);
    const sync = new BrSeatSync();
    expect(brViewFor(state, island.solid, new BrSight(), 0, t, sync).fences).toBeUndefined();
    // The car rolling across it at 10 m/s (forward −z), nobody at the wheel.
    const v = state.vehicles[0]!;
    Object.assign(v, { z: z + 2, y: island.solid.supportAt(x, z + 2, 0.2, 1e4), speed: 10 });
    stepBrMatch(state, island.solid, meta, new Map(), t + TICK_MS, TICK_MS, new Map() as never);
    expect(state.fenceBroken![id]).toBe(1);
    const view = brViewFor(state, island.solid, new BrSight(), 0, t + TICK_MS, sync);
    expect(view.fences?.broken).toContain(id);
    expect(view.fences?.fresh).toBe(true);
    // Sent once; a player joining later gets every broken one, not as fresh.
    expect(
      brViewFor(state, island.solid, new BrSight(), 0, t + TICK_MS, sync).fences,
    ).toBeUndefined();
    const late = brViewFor(state, island.solid, new BrSight(), 0, t + TICK_MS, new BrSeatSync());
    expect(late.fences?.broken).toContain(id);
    expect(late.fences?.fresh).toBeUndefined();
  });

  it("hides a broken section in the props and throws its planks, which come to rest", () => {
    const scene = new THREE.Scene();
    const gone: number[] = [];
    const fx = createFenceRenderer(scene, set, (p) => gone.push(p));
    const id = lone();
    const heard: Array<[number, number, number]> = [];
    fx.apply([id], true, (at) => heard.push(at));
    fx.apply([id], true, (at) => heard.push(at));
    expect(gone).toEqual([set.placement[id]]);
    expect(heard).toHaveLength(1);
    // A late joiner's list: hidden, no planks, no sound.
    const other = (id + 1) % set.count;
    fx.apply([other], false, (at) => heard.push(at));
    expect(gone).toEqual([set.placement[id], set.placement[other]]);
    expect(heard).toHaveLength(1);
    fx.update(16);
    expect(fx.mesh.count).toBeGreaterThan(10);
    const floor = set.boxes[id * 6 + 1]!;
    const m = new THREE.Matrix4(),
      p = new THREE.Vector3();
    for (let f = 0; f < 120; f++) fx.update(16);
    for (let k = 0; k < fx.mesh.count; k++) {
      fx.mesh.getMatrixAt(k, m);
      p.setFromMatrixPosition(m);
      expect(p.y).toBeGreaterThan(floor - 0.01);
      expect(p.y).toBeLessThan(floor + 0.2);
    }
    // And they sink away.
    for (let f = 0; f < 400; f++) fx.update(16);
    expect(fx.mesh.count).toBe(0);
    fx.dispose();
  });
});

/**
 * A fence line has health (owner, 2026-12-08: "make it easier to break the fence ... keep it
 * simple. like 10 round of bullets break it"): FENCE_HITS hits on a line, through a standing
 * section or the gap an earlier hit left, bring down what is left of it.
 */
describe("a fence line's health", () => {
  const standing = (broken: Uint8Array, line: number) =>
    set.lines[line]!.filter((id) => !broken[id]).length;

  it("puts every section in one line: a straight run of 4 to 20 joined sections", () => {
    expect(set.line.length).toBe(set.count);
    const seen = new Set<number>();
    for (const [k, ids] of set.lines.entries()) {
      expect(ids.length).toBeGreaterThanOrEqual(4);
      expect(ids.length).toBeLessThanOrEqual(20);
      const mids = ids.map((id) => fenceMiddle(set, id));
      // One axis, and end to end: a section's length (2.13 to 2.2 m) from the next.
      const alongX = Math.abs(mids[0]![0] - mids.at(-1)![0]) > 1;
      const along = mids.map((m) => (alongX ? m[0] : m[2])).sort((a, b) => a - b);
      for (const m of mids) expect(Math.abs((alongX ? m[2] : m[0]) - (alongX ? mids[0]![2] : mids[0]![0]))).toBeLessThan(0.3); // prettier-ignore
      for (let i = 1; i < along.length; i++) {
        expect(along[i]! - along[i - 1]!).toBeGreaterThan(2);
        expect(along[i]! - along[i - 1]!).toBeLessThan(2.3);
      }
      for (const id of ids) {
        expect(set.line[id]).toBe(k);
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
    expect(seen.size).toBe(set.count);
    // (The same lines from the same layout: server, client and tests agree.)
    expect(islandFences(island.layout).lines).toEqual(set.lines);
  });

  it("falls at the tenth hit on one spot: the first breaks its section, the rest go through the gap", () => {
    const broken = new Uint8Array(set.count),
      hits = new Uint8Array(set.lines.length);
    const log: number[] = [];
    const id = lone();
    const line = set.line[id]!;
    const [x, y, z] = fenceMiddle(set, id);
    const whole = set.lines[line]!.length;
    for (let shot = 1; shot <= FENCE_HITS; shot++) {
      // (A world a tick, as match.ts makes them.)
      const w = withFences(island.solid, set, broken, (i) => log.push(i), hits);
      shatterAlong(w, x, y, z - 5, 0, 0, 1, 10);
      expect(hits[line]).toBe(shot);
      expect(standing(broken, line)).toBe(shot < FENCE_HITS ? whole - 1 : 0);
    }
    // Each section broke once, the one that was shot first; no other line was touched.
    expect(log[0]).toBe(id);
    expect([...log].sort((a, b) => a - b)).toEqual(set.lines[line]);
    expect(broken.reduce((n, v) => n + v, 0)).toBe(whole);
    expect(hits.reduce((n, v) => n + v, 0)).toBe(FENCE_HITS);
    // A line that is down takes no more.
    shatterAlong(
      withFences(island.solid, set, broken, () => {}, hits),
      x,
      y,
      z - 5,
      0,
      0,
      1,
      10,
    );
    expect(hits[line]).toBe(FENCE_HITS);
  });

  it("counts a shot that stops short of the line, or passes over it, for nothing", () => {
    const broken = new Uint8Array(set.count),
      hits = new Uint8Array(set.lines.length);
    const id = lone();
    const [x, y, z] = fenceMiddle(set, id);
    const w = withFences(island.solid, set, broken, () => {}, hits);
    shatterAlong(w, x, y, z - 5, 0, 0, 1, 3);
    shatterAlong(w, x, y + 1.2, z - 5, 0, 0, 1, 10);
    expect(hits[set.line[id]!]).toBe(0);
    expect(broken[id]).toBe(0);
  });

  it("counts a knife swing once (its rays leave one point), and the next tick's again", () => {
    const broken = new Uint8Array(set.count),
      hits = new Uint8Array(set.lines.length);
    const id = lone();
    const line = set.line[id]!;
    const [x, y, z] = fenceMiddle(set, id);
    const swing = () => {
      const w = withFences(island.solid, set, broken, () => {}, hits);
      for (const turn of [-0.3, -0.15, 0, 0.15, 0.3])
        shatterAlong(w, x, y, z - 1, Math.sin(turn), 0, Math.cos(turn), 2);
    };
    swing();
    expect(hits[line]).toBe(1);
    swing();
    expect(hits[line]).toBe(2);
    // Two bullets from one muzzle in one tick (a shotgun's pellets) are two hits.
    const w = withFences(island.solid, set, broken, () => {}, hits);
    shatterAlong(w, x, y, z - 8, 0, 0, 1, 20);
    shatterAlong(w, x, y, z - 8, 0, 0, 1, 20);
    expect(hits[line]).toBe(4);
  });

  it("takes a blast for five hits: two grenades fell a line", () => {
    const broken = new Uint8Array(set.count),
      hits = new Uint8Array(set.lines.length);
    const id = lone();
    const line = set.line[id]!;
    const [x, y, z] = fenceMiddle(set, id);
    shatterAround(
      withFences(island.solid, set, broken, () => {}, hits),
      x,
      y,
      z,
      1.5,
    );
    expect(hits[line]).toBe(FENCE_BLAST_HITS);
    expect(broken[id]).toBe(1);
    expect(standing(broken, line)).toBeGreaterThan(0);
    shatterAround(
      withFences(island.solid, set, broken, () => {}, hits),
      x,
      y,
      z,
      1.5,
    );
    expect(standing(broken, line)).toBe(0);
  });

  it("falls to ten rounds fired at one spot in a match, and a car still breaks only what it drives into", () => {
    const id = lone();
    const line = set.line[id]!;
    const [x, , z] = fenceMiddle(set, id);
    const base = set.boxes[id * 6 + 1]!;
    const state: BrMatchState = createBrMatch(meta, 7, (px, pz) => hf.heightAt(px, pz));
    seatHuman(state, "u1", "One");
    state.phase = "active";
    let now = 5_000_000;
    state.planeAt = now - 600_000;
    const me = state.seats[0]!;
    const from = 8;
    Object.assign(me.body, { x, z: z + from, y: island.solid.supportAt(x, z + from, 0.35, 1e4) });
    Object.assign(me.body, { phase: "ground", grounded: true, velocityY: 0 });
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    // Aimed 0.4 m up the fence (forward at yaw 0 is −z), one round at a time.
    const pitch = Math.atan2(base + 0.4 - (me.body.y + 1.6), from);
    let shots = 0;
    const tick = (fire: boolean) => {
      now += TICK_MS;
      const input: BrInput = { seq: 0, forward: 0, strafe: 0, yaw: 0, pitch, fire };
      stepBrMatch(state, island.solid, meta, new Map([[0, input]]), now, TICK_MS, new Map());
      shots += state.combat.filter((e) => e.type === "shot").length;
    };
    for (let i = 0; i < 6; i++) tick(false);
    const left = () => standing(state.fenceBroken!, line);
    const whole = set.lines[line]!.length;
    for (let round = 1; round <= FENCE_HITS; round++) {
      const before = shots;
      for (let i = 0; i < 60 && shots === before; i++) tick(true);
      for (let i = 0; i < 20; i++) tick(false);
      expect(shots).toBe(round);
      expect(left()).toBe(round < FENCE_HITS ? whole - 1 : 0);
    }
    expect(state.fenceHits![line]).toBe(FENCE_HITS);
    // Everyone is sent each section once.
    const view = brViewFor(state, island.solid, new BrSight(), 0, now, new BrSeatSync());
    expect([...view.fences!.broken].sort((a, b) => a - b)).toEqual(set.lines[line]);

    // A car through another line: the sections under it, and no hit on the line.
    const other = set.lines.findIndex(
      (ids, k) => k !== line && ids.length >= 9 && fenceMiddle(set, ids[4]!)[0] !== x,
    );
    const mid = set.lines[other]![4]!;
    const [cx, , cz] = fenceMiddle(set, mid);
    const alongX = set.boxes[mid * 6 + 3]! - set.boxes[mid * 6]! > 2;
    const car: Vehicle = {
      id: 0,
      kind: "sedan",
      condition: "good",
      x: cx + (alongX ? 0 : 2),
      y: island.solid.supportAt(cx + (alongX ? 0 : 2), cz + (alongX ? 2 : 0), 0.2, 1e4),
      z: cz + (alongX ? 2 : 0),
      // (Forward is (−sin yaw, −cos yaw): across the line.)
      yaw: alongX ? 0 : Math.PI / 2,
      speed: 10,
      pitch: 0,
      roll: 0,
      health: spec("sedan").health,
      maxHealth: spec("sedan").health,
      driver: -1,
      destroyed: false,
    };
    state.vehicles.push(car);
    now += TICK_MS;
    stepBrMatch(state, island.solid, meta, new Map(), now, TICK_MS, new Map());
    expect(state.fenceBroken![mid]).toBe(1);
    expect(left()).toBe(0);
    expect(standing(state.fenceBroken!, other)).toBeGreaterThan(0);
    expect(standing(state.fenceBroken!, other)).toBeLessThan(set.lines[other]!.length);
    expect(state.fenceHits![other]).toBe(0);
  });

  it("is heard as its three nearest sections when a line falls at once", () => {
    const at = Array.from({ length: 20 }, (_, i) => [i * 2.2, 0.6, 0] as [number, number, number]);
    expect(nearestBreaks(at, 22, 1.6, 3).map((p) => p[0])).toEqual([22, 2.2 * 9, 2.2 * 11]);
    // Up to three break as they always did.
    expect(nearestBreaks(at.slice(0, 3), 0, 0, 0)).toEqual(at.slice(0, 3));
    expect(nearestBreaks([], 0, 0, 0)).toEqual([]);
  });
});
