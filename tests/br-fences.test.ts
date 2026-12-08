import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { FENCE_BREAKS, fenceBreak } from "@/lib/fps/br/br-audio";
import { createFenceRenderer } from "@/lib/fps/br/fence-renderer";
import {
  fenceMiddle,
  fencesUnder,
  FENCE_BOXES,
  islandFences,
  withFences,
  type FenceSet,
} from "@/lib/fps/br/fences";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brViewFor,
  createBrMatch,
  seatHuman,
  stepBrMatch,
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

describe("the fence recording (owner, 2026-12-08)", () => {
  it("holds its two breaks back to back, each from its first crack", () => {
    const wav = readFileSync("public/fps/audio/br-fence-break-v2.wav");
    const rate = wav.readUInt32LE(24),
      samples = wav.readUInt32LE(40) / 2;
    const at = (s: number) => Math.round(s * rate);
    expect(wav.readUInt16LE(22)).toBe(1); // (Mono: the 3D panner's.)
    expect(FENCE_BREAKS[0].offset).toBe(0);
    expect(at(FENCE_BREAKS[1].offset)).toBe(at(FENCE_BREAKS[0].duration));
    expect(at(FENCE_BREAKS[1].offset + FENCE_BREAKS[1].duration)).toBe(samples);
    for (const b of FENCE_BREAKS) {
      // Loud within 15 ms of its start (a section goes the moment it is hit), quiet at its end.
      let early = 0,
        late = 0;
      for (let i = 0; i < at(0.015); i++) {
        early = Math.max(early, Math.abs(wav.readInt16LE(44 + (at(b.offset) + i) * 2)));
        late = Math.max(
          late,
          Math.abs(wav.readInt16LE(44 + (at(b.offset + b.duration) - 1 - i) * 2)),
        );
      }
      expect(early).toBeGreaterThan(0.05 * 32767);
      expect(late).toBeLessThan(0.01 * 32767);
    }
  });
  it("gives a section the same break for everyone, and both breaks along a fence", () => {
    expect(fenceBreak([10.2, 0.6, -3.7])).toBe(fenceBreak([10.9, 1.1, -3.1]));
    const heard = new Set<unknown>();
    for (let k = 0; k < 20; k++) heard.add(fenceBreak([100 + k * 2.2, 0.6, 40]));
    expect(heard.size).toBe(2);
  });
});
