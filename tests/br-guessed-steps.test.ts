import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import { BrGuessedSteps } from "../workers/fps/br-guessed-steps";
import {
  brFootOf,
  newDropBody,
  planeRoute,
  stepDrop,
  type DropBody,
  type DropInput,
} from "@/lib/fps/br/drop";
import { decodeHeightfield, Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brFootInput,
  brFootWorld,
  brReplayAfter,
  brViewFor,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
} from "@/lib/fps/br/match";
import { StaticWorld, type CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

const world = new StaticWorld(
  new Heightfield(2, 2, 10000, new Float32Array(4)),
  [],
  { models: {} },
  null,
);
const meta = { waterBodies: [] } as unknown as WorldMeta;
const route = planeRoute(7);
const step = (body: DropBody, input: DropInput) =>
  stepDrop(world, meta, route, body, input, 0, TICK_MS);
const strafe = (s: number): DropInput => ({ forward: 0, strafe: s, yaw: 0 });
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const ground = (): DropBody => ({ ...newDropBody(), phase: "ground", grounded: true, y: 0 });

/** One room tick for one player: `input` taken (bridged or real), `paid` late inputs first. */
function tick(
  log: BrGuessedSteps,
  body: DropBody,
  input: DropInput,
  o: { bridged?: boolean; paid?: DropInput[]; lead: number },
) {
  log.before(body, !!o.bridged, o.paid ?? [], step);
  step(body, input);
  log.after(body, !!o.bridged, { input, to: brFootOf(body) }, o.lead, step);
}

describe("the room's guessed steps (br-guessed-steps.ts)", () => {
  it("re-steps a wrong guess with the late input, and shows the owner only real steps", () => {
    const log = new BrGuessedSteps();
    const body = ground(),
      truth = ground();
    for (const b of [body, truth]) for (let i = 0; i < 10; i++) step(b, strafe(-1));
    // A is held; D's first input is late: the room guesses A.
    tick(log, body, strafe(-1), { bridged: true, lead: 1 });
    expect(log.view).toEqual({ ...truth });
    // The next D arrives alone and is taken; the guess is still owed.
    tick(log, body, strafe(1), { lead: 1 });
    step(truth, strafe(1));
    expect(log.view).toEqual({ ...truth });
    // The late one lands with the one after it: stepped in place of the guess.
    tick(log, body, strafe(1), { paid: [strafe(1)], lead: 0 });
    step(truth, strafe(1));
    step(truth, strafe(1));
    expect(log.view).toBeNull();
    expect({ ...body }).toEqual({ ...truth });
  });

  it("lets go when something else moved the body (a push), and leaves it where it is", () => {
    const log = new BrGuessedSteps();
    const body = ground();
    tick(log, body, strafe(-1), { bridged: true, lead: 1 });
    expect(log.view).not.toBeNull();
    body.x += 2;
    tick(log, body, strafe(1), { paid: [strafe(1)], lead: 0 });
    expect(log.view).toBeNull();
    expect(body.x).toBeGreaterThan(1.5);
  });

  it("lets go when the queue owes ticks it does not hold (or forgot them)", () => {
    const log = new BrGuessedSteps();
    const body = ground();
    tick(log, body, strafe(-1), { bridged: true, lead: 2 });
    expect(log.view).toBeNull();
    tick(log, body, strafe(-1), { bridged: true, lead: 1 });
    expect(log.view).not.toBeNull();
    tick(log, body, strafe(-1), { lead: 0 });
    expect(log.view).toBeNull();
  });

  it("keeps no record off the ground", () => {
    const log = new BrGuessedSteps();
    const body: DropBody = { ...newDropBody(), phase: "freefall", y: 500 };
    log.before(body, true, [], step);
    step(body, strafe(1));
    log.after(body, true, undefined, 1, step);
    expect(log.view).toBeNull();
  });
});

/**
 * On the island as the room runs it (workers/fps/br.ts step): a player strafing A/D (with W, at
 * a sprint) on the runway over a jittery link with late packets, the room's queue, guesses and
 * match step, and the owner's prediction replaying on what `brViewFor` sends them.
 */
describe("strafing in a real match over a jittery link", () => {
  const buffer = (path: string) => {
    const f = readFileSync(path);
    return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
  };
  const islandMeta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  let hf: Heightfield, island: StaticWorld;
  beforeAll(async () => {
    hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
    const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
    island = buildIsland(hf, cover, islandMeta, collision).solid;
  }, 60_000);

  function run(guessed: boolean, warmup = false) {
    const random = rng(7);
    const state = createBrMatch(islandMeta, 7, (x, z) => hf.heightAt(x, z), []);
    seatHuman(state, "u1", "One");
    const me = state.seats[0]!;
    if (warmup) {
      // The countdown: the warm-up on the airfield (match.ts stepWarmup), with its bots.
      stepBrMatch(state, island, islandMeta, new Map(), 0, TICK_MS);
    } else {
      state.phase = "active";
      const [ax, az] = islandMeta.runways[0]!.a;
      for (const s of state.seats) {
        Object.assign(s.body, { phase: "ground", grounded: true, velocityY: 0 });
        s.body.x = ax + 200 + s.seat * 3;
        s.body.z = az + 200;
        s.body.y = island.supportAt(s.body.x, s.body.z, 0.35, 1e4);
      }
      me.body.x = ax;
      me.body.z = az;
      me.body.y = island.supportAt(ax, az, 0.35, 1e4);
    }
    const queue = new BrInputQueue();
    let clock = warmup ? TICK_MS : 0,
      serverT = 11,
      clientT = 0,
      acc = 0,
      seq = 0,
      upArrive = 0,
      downArrive = 0;
    const inbox: Array<{ at: number; input: BrInput }> = [];
    const snaps: Array<{ at: number; you: ReturnType<typeof brViewFor>["you"] }> = [];
    const pending: BrInput[] = [];
    const jumps: number[] = [];
    let client: DropBody | null = null;
    const foot = (body: DropBody, input: DropInput) =>
      stepDrop(brFootWorld(state, island)!, islandMeta, state.route, body, input, 0, TICK_MS);
    while (clientT < 12_000) {
      const frame = 1000 / 60;
      for (; serverT <= clientT + frame; serverT += TICK_MS) {
        while (inbox.length && inbox[0]!.at <= serverT) {
          const got = inbox.shift()!;
          queue.push(got.input, got.at);
        }
        // (br.ts step, for the one human.)
        const input = queue.take(clock, serverT);
        const inputs = new Map<number, BrInput>();
        if (input) {
          inputs.set(0, input);
          if (guessed && brFootWorld(state, island))
            queue.guessed.before(
              me.body,
              queue.bridged,
              queue.paid.map((p) => brFootInput(me, p, false)),
              foot,
            );
        }
        clock += TICK_MS;
        stepBrMatch(state, island, islandMeta, inputs, clock, TICK_MS);
        const moved = me.moved;
        delete me.moved;
        if (guessed)
          queue.guessed.after(me.body, !!input && queue.bridged, moved, queue.lead, foot);
        const own = guessed ? queue.guessed.view : null;
        if (own) me.ownBody = own;
        else delete me.ownBody;
        me.lead = queue.lead || undefined;
        downArrive = Math.max(downArrive, serverT + 40 + (random() - 0.5) * 30);
        const you = brViewFor(state, island, new BrSight(), 0, clock, new BrSeatSync()).you;
        snaps.push({ at: downArrive, you: structuredClone(you) });
      }
      clientT += frame;
      for (acc += frame; acc >= TICK_MS; acc -= TICK_MS) {
        if (!client) continue;
        const strafe = Math.floor(clientT / 330) % 2 ? 1 : -1;
        const input: BrInput = { seq: ++seq, forward: 1, strafe, yaw: 0.3, sprint: true };
        pending.push(input);
        foot(client, input);
        const late = random() < 1 / 8 ? 60 + random() * 60 : 0;
        upArrive = Math.max(upArrive, clientT + 40 + (random() - 0.5) * 30 + late);
        inbox.push({ at: upArrive, input });
      }
      while (snaps.length && snaps[0]!.at <= clientT) {
        const { you } = snaps.shift()!;
        const before = client && { x: client.x, z: client.z };
        client = {
          ...(client ?? me.body),
          x: you.x,
          y: you.y,
          z: you.z,
          velocityY: you.vy,
          vx: you.vx,
          vz: you.vz,
          grounded: you.grounded,
          crouched: you.crouched,
          airCrouchOffset: you.airCrouchOffset,
          phase: you.phase,
        };
        while (pending.length && pending[0]!.seq <= you.seq) pending.shift();
        for (const p of brReplayAfter(
          pending.map((i) => ({ input: i })),
          you.lead,
        ))
          foot(client, p.input);
        if (before && clientT > 1000)
          jumps.push(Math.hypot(client.x - before.x, client.z - before.z));
      }
    }
    return jumps.filter((j) => j > 0.05).length;
  }

  it("pulls the player sideways only without the room's re-stepped guesses", () => {
    // (11 s of strafing: 7 pull-backs before, none now.)
    expect(run(false)).toBeGreaterThan(3);
    expect(run(true)).toBe(0);
  }, 120_000);

  it('and in the countdown\'s warm-up (owner, 2026-12-12: "laggs from the start … click A/D")', () => {
    expect(run(false, true)).toBeGreaterThan(3);
    expect(run(true, true)).toBe(0);
  }, 120_000);
});
