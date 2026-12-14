import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { newDropBody, stepDrop, type DropBody } from "@/lib/fps/br/drop";
import { doorsOf } from "@/lib/fps/br/doors";
import {
  BR_RULES,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrAct,
  type BrInput,
} from "@/lib/fps/br/match";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { spawnVehicles } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * The countdown's warm-up walks a player on the world their own client predicts them on (owner,
 * 2026-12-14: the sprint "randomly stops" in the warm-up). The client walks on the match's world
 * (br-arena.ts walkSolid: doors, glass, the lots' board fences, cars); the room walked the
 * warm-up on the island as built, where none of those stand, so a run into any of them stopped
 * the player on screen while the room carried them on, and every snapshot put them back past it.
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, island: ReturnType<typeof buildIsland>, world: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  island = buildIsland(hf, cover, meta, collision);
  world = island.solid;
}, 60_000);

describe("the countdown's warm-up", () => {
  it("steps a sprinting player exactly as their client predicts them, doors and fences included", () => {
    const state = createBrMatch(meta, 11, (x, z) => hf.heightAt(x, z), [], {
      vehicles: spawnVehicles(meta, world, 11, island.layout),
    });
    const me = seatHuman(state, "u1", "One", 0);
    let now = 0,
      seq = 0;
    stepBrMatch(state, world, meta, new Map(), (now += TICK_MS), TICK_MS);
    expect(state.phase).toBe("starting");
    // (The runs add up to longer than one countdown: hold the take-off back till they are done.)
    state.phaseAt = Number.MAX_SAFE_INTEGER;
    // Runs from where the warm-up stands its players, sprinting with the view swung now and then.
    const spots = state.seats
      .filter((s) => s.body.phase === "ground")
      .map((s) => ({ x: s.body.x, z: s.body.z }));
    let r = 5;
    const random = () => (r = (r * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    let steps = 0,
      apart = 0,
      blocked = 0;
    for (let run = 0; run < 40; run++) {
      const at = spots[run % spots.length]!;
      const start: DropBody = {
        ...newDropBody(),
        phase: "ground",
        grounded: true,
        x: at.x,
        z: at.z,
        y: world.supportAt(at.x, at.z, 0.35, 1e4),
      };
      state.seats[me]!.body = { ...start };
      const client: DropBody = { ...start };
      let yaw = random() * Math.PI * 2;
      for (let t = 0; t < 450; t++) {
        if (t % 45 === 0) yaw += (random() - 0.5) * 2;
        const input: BrInput = { seq: ++seq, forward: 1, strafe: 0, yaw, sprint: true };
        const was = { x: client.x, z: client.z };
        stepBrMatch(state, world, meta, new Map([[me, input]]), (now += TICK_MS), TICK_MS);
        // (The client's world: the match's own, made at the warm-up's first step.)
        stepDrop(state.solid!, meta, state.route, client, input, 0, TICK_MS);
        if (Math.hypot(client.x - was.x, client.z - was.z) < 0.15) blocked++;
        const body = state.seats[me]!.body;
        steps++;
        if (Math.hypot(body.x - client.x, body.y - client.y, body.z - client.z) > 0.01) {
          apart++;
          Object.assign(client, body);
        }
      }
    }
    expect(state.phase).toBe("starting");
    // (The runs do meet walls, doors and fences: steps that a wall held up.)
    expect(blocked).toBeGreaterThan(20);
    expect(apart).toBe(0);
    expect(steps).toBe(40 * 450);
  }, 120_000);

  it("opens a door on E as the match does, and the player walks through it once it is open", () => {
    const state = createBrMatch(meta, 11, (x, z) => hf.heightAt(x, z), [], {
      vehicles: spawnVehicles(meta, world, 11, island.layout),
    });
    const me = seatHuman(state, "u1", "One", 0);
    let now = 0,
      seq = 0;
    const step = (input?: Omit<BrInput, "seq">, acts: BrAct[] = []) => {
      stepBrMatch(
        state,
        world,
        meta,
        new Map(input ? [[me, { seq: ++seq, ...input }]] : []),
        (now += TICK_MS),
        TICK_MS,
        new Map(acts.length ? [[me, acts]] : []),
      );
      return state.combat.filter((e) => e.type === "act" && e.seat === me);
    };
    step();
    state.phaseAt = Number.MAX_SAFE_INTEGER;
    step();
    expect(state.phase).toBe("starting");
    const [cx, cz] = BR_RULES.warmupCentre;
    const shut = doorsOf(world)!.doors.filter(
      (d) => !state.doorOpen![d.id] && Math.hypot(d.x - cx, d.z - cz) < 300,
    );
    expect(shut.length).toBeGreaterThan(5);
    let walked = 0;
    doors: for (const d of shut)
      for (const side of [1, -1]) {
        // A metre out from the door, facing it, on its floor.
        const nx = d.along === "x" ? 0 : side,
          nz = d.along === "x" ? side : 0;
        const x = d.x + nx,
          z = d.z + nz;
        const y = world.supportAt(x, z, 0.35, d.y0 + 1);
        if (Math.abs(y - d.y0) > 0.3) continue;
        const run = { forward: 1, strafe: 0, yaw: Math.atan2(nx, nz), sprint: true };
        const body = state.seats[me]!.body;
        Object.assign(body, { ...newDropBody(), phase: "ground", grounded: true, x, y, z });
        // Shut: the door holds the run up.
        const out = () => (body.x - d.x) * nx + (body.z - d.z) * nz;
        for (let t = 0; t < 30; t++) step(run);
        if (out() < 0.3) continue; // (not held up there: a way round it)
        // E: answered, opened and logged for the snapshots.
        const logged = state.doorLog.length;
        const answer = step(undefined, [{ act: "door", id: d.id }]);
        expect(answer).toMatchObject([{ act: "door", ok: true }]);
        expect(state.doorOpen![d.id]).toBe(1);
        expect(state.doorLog.slice(logged)).toEqual([d.id * 2 + 1]);
        // Open: the run carries on through the doorway.
        for (let t = 0; t < 15; t++) step(run);
        expect(out()).toBeLessThan(-0.5);
        if (++walked === 3) break doors;
      }
    expect(walked).toBe(3);
  }, 120_000);
});
