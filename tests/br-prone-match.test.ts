import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { pickUp } from "@/lib/fps/br/inventory";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brFrameRow,
  brViewFor,
  brViewFrame,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import { PRONE, PRONE_BODY } from "@/lib/fps/br/prone";
import { BR_PRONE } from "@/lib/fps/br/remote-visibility";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { spec, type Vehicle } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * Prone in a real match (prone.ts; owner, 2026-11-29), on the island as the room runs it: what
 * the others are sent, what the player's own client is sent (a reconnect resumes from it), the
 * shots a lying body takes, and everything that ends it.
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  world = buildIsland(hf, cover, meta, collision).solid;
}, 60_000);

const DOWN = Math.ceil(PRONE.downMs / TICK_MS) + 1;

/** Two players on the main runway: seat 1 at `along` m facing along it, seat 0 12 m to its side. */
function scene(vehicles: Vehicle[] = []) {
  const [ax, az] = meta.runways[0]!.a,
    [bx, bz] = meta.runways[0]!.b;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len,
    uz = (bz - az) / len;
  const state = createBrMatch(meta, 7, (x, z) => hf.heightAt(x, z), [], { vehicles });
  seatHuman(state, "u1", "One");
  seatHuman(state, "u2", "Two");
  state.phase = "active";
  const put = (seat: number, along: number, side: number) => {
    const b = state.seats[seat]!.body;
    b.x = ax + ux * along - uz * side;
    b.z = az + uz * along + ux * side;
    b.y = world.supportAt(b.x, b.z, 0.35, 1e4);
    Object.assign(b, { phase: "ground", grounded: true, velocityY: 0 });
  };
  for (const s of state.seats) put(s.seat, 100 + s.seat * 6, 40);
  put(1, 300, 0);
  put(0, 300, 12);
  // Facing along the runway: forward is (−sin yaw, −cos yaw).
  const yaw = Math.atan2(-ux, -uz);
  let t = 0,
    seq = 0;
  const step = (
    mine: Partial<BrInput> | null,
    theirs: Partial<BrInput> | null,
    acts: Map<number, never[]> = new Map(),
  ) => {
    t += TICK_MS;
    const inputs = new Map<number, BrInput>();
    if (mine) inputs.set(0, { seq: seq++, forward: 0, strafe: 0, yaw: 0, ...mine });
    if (theirs) inputs.set(1, { seq: seq++, forward: 0, strafe: 0, yaw, ...theirs });
    stepBrMatch(state, world, meta, inputs, t, TICK_MS, acts);
    return state.combat;
  };
  return { state, step, yaw, ux, uz, ax, az, now: () => t };
}
const flags = (state: BrMatchState, seat: number) =>
  brFrameRow(state, brViewFrame(state), seat)[7] ?? 0;

describe("prone in a match", () => {
  it("is one bit of the row the others are sent, and the player's own state in theirs", () => {
    const { state, step, now } = scene();
    step(null, {});
    expect(flags(state, 1) & BR_PRONE).toBe(0);
    const before = brFrameRow(state, brViewFrame(state), 1).length;
    step(null, { prone: true });
    // From the first step of the way down (the others draw the way at the room's pace).
    expect(flags(state, 1) & BR_PRONE).toBe(BR_PRONE);
    expect(brFrameRow(state, brViewFrame(state), 1)).toHaveLength(before);
    for (let i = 0; i < DOWN; i++) step(null, { prone: true });
    const own = brViewFor(state, world, new BrSight(), 1, now(), new BrSeatSync()).you;
    expect(own.prone).toBe(true);
    expect(own.proneT).toBe(1);
    // The other player 12 m off in the open is sent the row, with the bit.
    const seen = brViewFor(state, world, new BrSight(), 0, now(), new BrSeatSync());
    const row = seen.players.find((r) => r[0] === 1)!;
    expect((row[7] ?? 0) & BR_PRONE).toBe(BR_PRONE);
    // Up again: the bit goes with the first step of the way up; nothing is left when up.
    step(null, {});
    expect(flags(state, 1) & BR_PRONE).toBe(0);
    for (let i = 0; i < Math.ceil(PRONE.upMs / TICK_MS) + 1; i++) step(null, {});
    const up = brViewFor(state, world, new BrSight(), 1, now(), new BrSeatSync()).you;
    expect(up.prone).toBeUndefined();
    expect(up.proneT).toBeUndefined();
  });

  it("a shot hits the lying body where it lies, and passes where it would have stood", () => {
    const shots = (aimAt: "chest" | "standing" | "legs") => {
      const { state, step, yaw } = scene();
      const me = state.seats[0]!,
        target = state.seats[1]!;
      target.kit.hp = 1e6;
      pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
      for (let i = 0; i < DOWN + 2; i++) step({}, { prone: true });
      // The body lies behind its point along its heading (forward is (−sin yaw, −cos yaw)).
      const back = (m: number) => ({
        x: target.body.x - Math.sin(yaw) * m,
        z: target.body.z - Math.cos(yaw) * m,
      });
      const [c0, c1] = PRONE_BODY.chest.span,
        [l0, l1] = PRONE_BODY.legs.span;
      const at =
        aimAt === "chest"
          ? { ...back((c0 + c1) / 2), y: target.body.y + PRONE_BODY.chest.height / 2 }
          : aimAt === "legs"
            ? { ...back((l0 + l1) / 2), y: target.body.y + PRONE_BODY.legs.height / 2 }
            : { ...back(0), y: target.body.y + 1.2 };
      const dx = at.x - me.body.x,
        dz = at.z - me.body.z;
      const aim = {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(at.y - (me.body.y + 1.6), Math.hypot(dx, dz)),
        aim: true,
      };
      // (The sights up and settled first.)
      for (let i = 0; i < 20; i++) step(aim, { prone: true });
      let fired = 0;
      const zones: string[] = [];
      for (let i = 0; i < 40; i++) {
        const events = step({ ...aim, fire: i === 0 }, { prone: true });
        for (const e of events) {
          if (e.type === "shot" && e.seat === 0) fired++;
          if (e.type === "hit" && e.victim === 1) zones.push(e.zone);
        }
      }
      return { fired, zones };
    };
    const chest = shots("chest");
    expect(chest.fired).toBe(1);
    expect(chest.zones).toEqual(["chest"]);
    expect(shots("legs").zones).toEqual(["legs"]);
    // Where the chest of a standing body would be: over the lying one.
    const over = shots("standing");
    expect(over.fired).toBe(1);
    expect(over.zones).toEqual([]);
  });

  it("ends when the body leaves the ground: the air, the water, a seat", () => {
    for (const phase of ["freefall", "parachute", "swim"] as const) {
      const { state, step } = scene();
      const b = state.seats[1]!.body;
      for (let i = 0; i < DOWN; i++) step(null, { prone: true });
      expect(b.proneT).toBe(1);
      b.phase = phase;
      if (phase !== "swim") {
        b.y += 60;
        b.grounded = false;
      }
      step(null, { prone: true });
      expect(b.prone, phase).toBeUndefined();
      expect(b.proneT, phase).toBeUndefined();
      expect(flags(state, 1) & BR_PRONE, phase).toBe(0);
    }
    // Into a car from where it lies: seated, not lying.
    const [ax, az] = meta.runways[0]!.a,
      [bx, bz] = meta.runways[0]!.b;
    const len = Math.hypot(bx - ax, bz - az),
      ux = (bx - ax) / len,
      uz = (bz - az) / len;
    const x = ax + ux * 300 - uz * 2.2,
      z = az + uz * 300 + ux * 2.2;
    const car: Vehicle = {
      id: 0,
      kind: "sedan",
      condition: "good",
      x,
      y: world.supportAt(x, z, 0.2, 1e4),
      z,
      yaw: Math.atan2(-ux, -uz),
      speed: 0,
      pitch: 0,
      roll: 0,
      health: spec("sedan").health,
      maxHealth: spec("sedan").health,
      driver: -1,
      destroyed: false,
    };
    const { state, step } = scene([car]);
    const s = state.seats[1]!;
    for (let i = 0; i < DOWN; i++) step(null, { prone: true });
    expect(s.body.proneT).toBe(1);
    step(null, { prone: true }, new Map([[1, [{ act: "enter", id: 0 }] as never[]]]));
    expect(s.vehicle).toBe(0);
    expect(s.body.prone).toBeUndefined();
    expect(s.body.proneT).toBeUndefined();
  });

  it("a body killed lying stays as it lay for those who see it", () => {
    const { state, step } = scene();
    const target = state.seats[1]!;
    for (let i = 0; i < DOWN; i++) step(null, { prone: true });
    target.dead = true;
    step(null, null);
    step(null, null);
    expect(flags(state, 1) & BR_PRONE).toBe(BR_PRONE);
  });

  it("nothing in the air or in a seat lies down, whatever the client asks", () => {
    const { state, step } = scene();
    const b = state.seats[1]!.body;
    b.phase = "parachute";
    b.y += 80;
    b.grounded = false;
    for (let i = 0; i < 10; i++) step(null, { prone: true });
    expect(b.prone).toBeUndefined();
    expect(flags(state, 1) & BR_PRONE).toBe(0);
  });
});
