import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { botThink } from "@/lib/fps/br/bots";
import { routeMs } from "@/lib/fps/br/drop";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BR_RULES,
  BrSight,
  BrSeatSync,
  brViewFor,
  checkpointBrMatch,
  createBrMatch,
  releaseSeat,
  restoreBrMatch,
  seatHuman,
  stepBrMatch,
  validateBrInput,
  type BrInput,
  type BrMatchState,
  type BrCheckpoint,
} from "@/lib/fps/br/match";
import { zoneAt } from "@/lib/fps/br/zone";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  world = buildIsland(hf, cover, meta, collision).solid;
});
const heightAt = (x: number, z: number) => hf.heightAt(x, z);
const input = (seq: number, extra: Partial<BrInput> = {}): BrInput => ({
  seq,
  forward: 0,
  strafe: 0,
  yaw: 0,
  ...extra,
});

/** Runs the match until `done` or `maxMs`; returns per-tick ms. */
function run(
  state: BrMatchState,
  done: (s: BrMatchState) => boolean,
  inputsAt: (now: number) => Map<number, BrInput> = () => new Map(),
  maxMs = 400_000,
  start = 0,
) {
  const ticks: number[] = [];
  for (let now = start; now < start + maxMs && !done(state); now += TICK_MS) {
    const a = performance.now();
    stepBrMatch(state, world, meta, inputsAt(now), now, TICK_MS);
    ticks.push(performance.now() - a);
  }
  return ticks;
}

describe("Project Island match (Phase 2 core)", () => {
  it("an unarmed bot collects a weapon on its route and turns toward the next circle", () => {
    const state = createBrMatch(meta, 7, heightAt);
    const seat = state.seats[0]!;
    Object.assign(seat.body, { phase: "ground", x: 500, y: 10, z: 0 });
    const gun = state.loot.add({ item: "ak47", qty: 1, mag: 30 }, 500, 10, 0);
    const zone = { now: { x: 0, z: 0, r: 1000 }, next: { x: 0, z: 0, r: 100 } };
    const mind = state.minds[0]!;
    const decide = (now: number) => botThink(mind, seat, [], state.loot, world, zone, false, now);
    const walking = decide(1000);
    expect(walking.acts).toContainEqual({ act: "pickup", id: gun.id });
    expect(walking.input.forward).toBe(1);
    expect(Math.sin(walking.input.yaw)).toBeGreaterThan(0.9);
    // If it made no progress, its next movement must try a different heading (it looks where
    // it has got to every two seconds: 2026-11-28).
    const direct = walking.input.yaw;
    decide(2100);
    const detour = decide(4200);
    expect(Math.cos(detour.input.yaw - direct)).toBeLessThan(0.1);
    // Still there: the same way again for longer, and after three tries the other way.
    const side = Math.sin(detour.input.yaw - direct);
    const sides: number[] = [];
    for (let t = 4200, n = 2; n <= 4; n++) {
      // Past the detour (1.5 s a try, growing), then two looks without progress.
      t += 1500 * Math.min(4, n - 1) + 2100;
      decide(t);
      t += 2100;
      sides.push(Math.sin(decide(t).input.yaw - direct));
    }
    expect(Math.sign(sides[0]!)).toBe(Math.sign(side));
    expect(Math.sign(sides[2]!)).toBe(-Math.sign(side));
  });

  it("shares only the selected spectator's public profile and equipped gun after elimination", () => {
    const state = createBrMatch(meta, 7, heightAt);
    seatHuman(state, "viewer", "Viewer");
    seatHuman(state, "target", "Target");
    const target = state.seats[1]!;
    target.avatar = "https://api.dicebear.com/9.x/shapes/svg?seed=target";
    target.kit.guns[0] = { item: "ak47", mag: 17, optic: null, muzzle: null };
    target.kit.active = 0;
    target.kit.hp = 74;
    const sight = new BrSight();
    expect(brViewFor(state, world, sight, 0, 1000).watch).toBeUndefined();
    state.seats[0]!.dead = true;
    state.seats[0]!.spectate = 1;
    const watch = brViewFor(state, world, sight, 0, 1001).watch;
    expect(watch).toMatchObject({
      name: "Target",
      avatar: target.avatar,
      hp: 74,
      weapon: "ak47",
      ammo: 17,
    });
    expect(watch).not.toHaveProperty("id");
    expect(watch).not.toHaveProperty("kit");
  });

  it("replicates and restores crouch-jump contraction so prediction cannot apply it twice", () => {
    const state = createBrMatch(meta, 7, heightAt);
    seatHuman(state, "jumper", "Jumper");
    Object.assign(state.seats[0]!.body, {
      phase: "ground",
      grounded: false,
      crouched: true,
      airCrouchOffset: 0.65,
    });
    const snapshot = brViewFor(state, world, new BrSight(), 0, 1000, new BrSeatSync());
    expect(snapshot.you.airCrouchOffset).toBe(0.65);
    const restored = restoreBrMatch(
      meta,
      heightAt,
      JSON.parse(JSON.stringify(checkpointBrMatch(state))),
    );
    expect(restored.seats[0]!.body.airCrouchOffset).toBe(0.65);
  });
  it("reveals the circle globally only at flight end, even for early landings and spectators", () => {
    const state = createBrMatch(meta, 7, heightAt);
    state.phase = "plane";
    state.planeAt = 60_000;
    state.zoneNow = zoneAt(state.zone, 0);
    state.seats[0]!.body.phase = "ground";
    state.seats[1]!.body.phase = "parachute";
    state.seats[2]!.dead = true;
    state.seats[2]!.spectate = 0;
    const sight = new BrSight();
    for (const durationMs of [50_000, 30_000]) {
      state.route.durationMs = durationMs;
      for (const seat of [0, 1, 2, 3]) {
        const sync = new BrSeatSync();
        for (const elapsed of [0, durationMs - 1])
          expect(
            brViewFor(state, world, sight, seat, state.planeAt + elapsed, sync).zone,
          ).toBeUndefined();
        const view = brViewFor(state, world, sight, seat, state.planeAt + durationMs, sync);
        expect(view.route).toBeUndefined();
        // Take-off (60 s) + the first wait (8 min since 2026-11-28; 6 min before).
        expect(view.zone).toMatchObject({ nx: state.zone.circles[1]!.x, until: 540_000 });
      }
    }
  });

  it("persists exact route and zone timing through JSON and changed restore options", () => {
    const state = createBrMatch(meta, 7, heightAt, [], { zoneTimeScale: 0.3 });
    state.phase = "plane";
    state.planeAt = 60_000;
    // Saved geometry and duration must win over regeneration as well as current defaults.
    state.route.a[0] += 10;
    state.route.durationMs = 42_000;
    state.zone.circles[1]!.x += 10;
    const saved = JSON.parse(JSON.stringify(checkpointBrMatch(state)));
    const restored = restoreBrMatch(meta, heightAt, saved, { zoneTimeScale: 2, open: () => false });
    expect(restored.route).toEqual(state.route);
    expect(restored.zone).toEqual(state.zone);
    expect(restored.planeAt).toBe(state.planeAt);
    expect(restored.bots).toEqual(state.bots);
    for (const t of [0, 41_999, 42_000, 360_000, 495_000])
      expect(zoneAt(restored.zone, t)).toEqual(zoneAt(state.zone, t));
  });

  it("restores checkpoints without plans using the legacy 30 s flight and 1,330 s schedule", () => {
    const state = createBrMatch(meta, 7, heightAt);
    const saved: BrCheckpoint = JSON.parse(JSON.stringify(checkpointBrMatch(state)));
    delete saved.zone;
    delete saved.route;
    const restored = restoreBrMatch(meta, heightAt, saved);
    expect(routeMs(restored.route)).toBe(30_000);
    expect(restored.zone.times).toEqual([
      [300_000, 450_000],
      [540_000, 665_000],
      [745_000, 840_000],
      [900_000, 975_000],
      [1_025_000, 1_085_000],
      [1_125_000, 1_175_000],
      [1_205_000, 1_250_000],
      [1_270_000, 1_330_000],
    ]);
    // The legacy table's eight phases (the live table has nine since 2026-11-28): the same
    // whole-island start, then its own circles.
    expect(restored.zone.circles).toHaveLength(9);
    expect(restored.zone.circles[0]).toEqual(state.zone.circles[0]);
    const again = restoreBrMatch(
      meta,
      heightAt,
      JSON.parse(JSON.stringify(checkpointBrMatch(restored))),
    );
    expect(again.route).toEqual(restored.route);
    expect(again.zone).toEqual(restored.zone);
    saved.route = { ...restored.route };
    delete saved.route.durationMs;
    expect(routeMs(restoreBrMatch(meta, heightAt, saved).route)).toBe(30_000);
    const scaled = restoreBrMatch(meta, heightAt, saved, { zoneTimeScale: 0.3 });
    expect(scaled.zone.times.at(-1)![1]).toBe(399_000);
  });

  it("warms up on the airfield before take-off: hits show, nobody is hurt, all reset at take-off", () => {
    const state = createBrMatch(meta, 5, heightAt);
    const me = seatHuman(state, "user-w", "Warm");
    stepBrMatch(state, world, meta, new Map(), 0, TICK_MS);
    expect(state.phase).toBe("starting");
    expect(BR_RULES.countdownMs).toBe(120_000);
    const s = state.seats[me]!;
    expect(s.body.phase).toBe("ground");
    expect(
      Math.hypot(s.body.x - BR_RULES.warmupCentre[0], s.body.z - BR_RULES.warmupCentre[1]),
    ).toBeLessThan(260);
    expect(s.kit.guns[0]).not.toBeNull();
    const warm = state.seats.filter((x) => x.body.phase === "ground");
    expect(warm.length).toBe(1 + BR_RULES.warmupBots);
    // The human fires at a bot 12 m in front (which answers) for 20 s: hits land, nobody
    // loses health or dies.
    const bot = state.seats.find((x) => x.bot && x.body.phase === "ground")!;
    let hits = 0;
    let now = TICK_MS;
    for (; now < 20_000; now += TICK_MS) {
      bot.body.x = s.body.x - Math.sin(s.yaw) * 12;
      bot.body.z = s.body.z - Math.cos(s.yaw) * 12;
      bot.body.y = world.supportAt(bot.body.x, bot.body.z, 0.35, 1e4);
      const pitch = Math.atan2(bot.body.y - s.body.y, 12);
      stepBrMatch(
        state,
        world,
        meta,
        new Map([[me, input(now, { fire: true, yaw: s.yaw, pitch })]]),
        now,
        TICK_MS,
      );
      hits += state.combat.filter((e) => e.type === "hit").length;
      expect(state.combat.some((e) => e.type === "elim")).toBe(false);
    }
    expect(hits).toBeGreaterThan(0);
    expect(state.seats.every((x) => !x.dead && x.kit.hp === 100)).toBe(true);
    // Take-off: everyone on the plane with an empty loadout.
    for (; state.phase === "starting"; now += TICK_MS)
      stepBrMatch(state, world, meta, new Map([[me, input(now)]]), now, TICK_MS);
    expect(state.phase).toBe("plane");
    for (const x of state.seats) {
      expect(x.body.phase).toBe("plane");
      expect(x.kit.guns.every((g) => !g)).toBe(true);
      expect(x.kills).toBe(0);
    }
  }, 60_000);
  it("keeps the warm-up quiet: bots never start shooting, they only answer a human", () => {
    const state = createBrMatch(meta, 6, heightAt);
    const me = seatHuman(state, "user-q", "Quiet");
    let now = 0;
    const botShots = () =>
      state.combat.filter((e) => e.type === "shot" && state.seats[e.seat]?.bot).length;
    let shots = 0;
    for (; now < 20_000; now += TICK_MS) {
      stepBrMatch(state, world, meta, new Map([[me, input(now)]]), now, TICK_MS);
      shots += botShots();
    }
    expect(state.phase).toBe("starting");
    expect(shots).toBe(0);
    // A human shoots a bot standing 15 m in front: that bot answers.
    const s = state.seats[me]!;
    const bot = state.seats.find((x) => x.bot && x.body.phase === "ground")!;
    const fx = -Math.sin(s.yaw),
      fz = -Math.cos(s.yaw);
    bot.body.x = s.body.x + fx * 15;
    bot.body.z = s.body.z + fz * 15;
    bot.body.y = world.supportAt(bot.body.x, bot.body.z, 0.35, 1e4);
    const pitch = Math.atan2(bot.body.y - s.body.y, 15);
    let answered = 0;
    for (const end = now + 3000; now < end; now += TICK_MS) {
      stepBrMatch(
        state,
        world,
        meta,
        new Map([[me, input(now, { fire: true, yaw: s.yaw, pitch })]]),
        now,
        TICK_MS,
      );
      answered += state.combat.filter((e) => e.type === "shot" && e.seat === bot.seat).length;
    }
    expect(answered).toBeGreaterThan(0);
  }, 60_000);

  it("validates inputs strictly", () => {
    const ok = {
      v: 1,
      type: "br-input",
      seq: 3,
      forward: 1,
      strafe: -0.5,
      yaw: 2.1,
      jumpOut: true,
    };
    expect(validateBrInput(ok)).toMatchObject({ seq: 3, forward: 1, jumpOut: true, deploy: false });
    expect(validateBrInput({ ...ok, canopyYaw: -Math.PI })).toMatchObject({ canopyYaw: -Math.PI });
    for (const bad of [
      { ...ok, x: 100 }, // positions are never accepted
      { ...ok, phase: "ground" }, // nor phases
      { ...ok, forward: 2 },
      { ...ok, yaw: NaN },
      { ...ok, canopyYaw: NaN },
      { ...ok, canopyYaw: Infinity },
      { ...ok, canopyYaw: "1" },
      { ...ok, canopyYaw: Math.PI + 0.01 },
      { ...ok, seq: 1.5 },
      { ...ok, deploy: "yes" },
      { ...ok, v: 2 },
      [ok],
      null,
    ])
      expect(validateBrInput(bad)).toBeNull();
  });

  it("seats humans in bot seats before take-off only, gives a returning human their seat back", () => {
    const state = createBrMatch(meta, 42, heightAt);
    const a = seatHuman(state, "user-a", "Jesper");
    expect(a).toBeGreaterThanOrEqual(0);
    expect(seatHuman(state, "user-a", "Jesper")).toBe(a);
    expect(state.seats.filter((s) => !s.bot)).toHaveLength(1);
    run(state, (s) => s.phase === "plane");
    expect(seatHuman(state, "user-b", "Late")).toBe(-1); // no seats once the plane is up
    releaseSeat(state, a);
    expect(state.seats[a]!.bot).toBe(true);
    expect(seatHuman(state, "user-a", "Jesper")).toBe(-1);
  });

  it("holds the plane for a late joiner: back to a minute, never past four, never after take-off", () => {
    // Owner, 2026-12-07: a lone player waits exactly two minutes; while people are arriving the
    // match waits for them, and a late joiner still gets a warm-up.
    expect(BR_RULES.lateJoinMs).toBe(60_000);
    expect(BR_RULES.countdownMaxMs).toBe(240_000);
    const state = createBrMatch(meta, 7, heightAt);
    seatHuman(state, "first", "First", 0);
    stepBrMatch(state, world, meta, new Map(), 0, TICK_MS);
    expect(state.phase).toBe("starting");
    expect(state.phaseAt).toBe(BR_RULES.countdownMs);
    // More than a minute left: a newcomer changes nothing.
    seatHuman(state, "early", "Early", 30_000);
    expect(state.phaseAt).toBe(120_000);
    // 20 s left: back to a minute from now, and the newcomer warms up on the runway.
    const late = seatHuman(state, "late", "Late", 100_000);
    expect(state.phaseAt).toBe(160_000);
    expect(state.seats[late]!.body.phase).toBe("ground");
    // A returning player (their own seat) does not hold it again.
    expect(seatHuman(state, "late", "Late", 150_000)).toBe(late);
    expect(state.phaseAt).toBe(160_000);
    // Later joiners keep it going, never past four minutes from the countdown's start.
    seatHuman(state, "later", "Later", 150_000);
    expect(state.phaseAt).toBe(210_000);
    seatHuman(state, "last", "Last", 200_000);
    expect(state.phaseAt).toBe(240_000);
    seatHuman(state, "close", "Close", 230_000);
    expect(state.phaseAt).toBe(240_000);
    // Without the room's clock (replays, older callers) nothing moves.
    seatHuman(state, "replayed", "Replayed");
    expect(state.phaseAt).toBe(240_000);
    // It takes off then, and nobody joins after.
    stepBrMatch(state, world, meta, new Map(), 240_000 - TICK_MS, TICK_MS);
    expect(state.phase).toBe("starting");
    stepBrMatch(state, world, meta, new Map(), 240_000, TICK_MS);
    expect(state.phase).toBe("plane");
    expect(seatHuman(state, "after", "After", 240_100)).toBe(-1);
    expect(state.seats.filter((s) => !s.bot)).toHaveLength(7);
  });

  it("counts down, flies the plane, drops all 100 (bots and a human), then goes live", () => {
    const state = createBrMatch(meta, 7, heightAt);
    const me = seatHuman(state, "user-a", "Jesper");
    let jumpedAt = -1;
    const ticks = run(
      state,
      (s) => s.phase === "active",
      (now) => {
        // The human tries to leave immediately (refused by the window), then jumps at 30 s.
        const planeMs = now - state.phaseAt;
        const want = state.phase === "plane" && (planeMs < 2000 || planeMs > 30_000);
        if (want && state.seats[me]!.body.phase === "plane" && planeMs > 30_000) jumpedAt = planeMs;
        return new Map([[me, input(now, { jumpOut: want, forward: 1 })]]);
      },
    );
    expect(state.phase).toBe("active");
    expect(state.seats.every((s) => ["ground", "swim"].includes(s.body.phase))).toBe(true);
    expect(jumpedAt).toBeGreaterThan(30_000);
    expect(ticks.length * TICK_MS).toBeGreaterThan(BR_RULES.countdownMs + routeMs(state.route));
    const sorted = [...ticks].sort((x, y) => x - y);
    expect(sorted[Math.floor(sorted.length * 0.99)]!).toBeLessThan(12);
    // (The tick p99 above is the guard. The whole run takes ~18 s since the bots find their
    // ways after landing (2026-12-10), past the 15 s default, like the other full runs here.)
  }, 60_000);

  it("sends nearby and airborne players, never hidden far players", () => {
    const state = createBrMatch(meta, 9, heightAt);
    state.phase = "active";
    const sight = new BrSight();
    const at = (
      seat: number,
      x: number,
      z: number,
      phase: "ground" | "parachute" = "ground",
      up = 0,
    ) => {
      const b = state.seats[seat]!.body;
      Object.assign(b, { x, z, y: hf.heightAt(x, z) + up, phase });
    };
    for (const s of state.seats) at(s.seat, 4000, 4000); // everyone parked far away
    // Me on open ground at Crossroads' north edge (2026-11-27: its rebuilt houses, two to four
    // storeys, now stand between the spots this used, at z -1500).
    at(0, 0, -1700);
    at(1, 150, -1700); // 150 m, in view: sent
    at(2, 0, 500); // 2.2 km: never on the ground
    at(3, 0, 600, "parachute", 200); // 2.3 km but in the air: sent
    const view = brViewFor(state, world, sight, 0, 0);
    const seats = view.players.map((r) => r[0]);
    expect(seats).toContain(1);
    expect(seats).not.toContain(2);
    expect(seats).toContain(3);
    expect(JSON.stringify(view).length).toBeLessThan(4000);
  });

  it("fog of war: inside the near ring a player on foot is sent only who could be in view", () => {
    const state = createBrMatch(meta, 9, heightAt);
    state.phase = "active";
    const put = (seat: number, x: number, z: number, phase: "ground" | "parachute" = "ground") => {
      const b = state.seats[seat]!.body;
      Object.assign(b, { x, z, y: world.supportAt(x, z, 0.35, hf.heightAt(x, z) + 0.5), phase });
    };
    for (const s of state.seats) put(s.seat, -4000, 4000);
    // The viewer south of the Central Hospital's main block (98 × 20 m, three storeys), the
    // others on a grid all round it, 50–260 m away.
    const hospital = meta.pois.find((p) => p.id === "central-hospital")!;
    const [vx, vz] = [hospital.x, hospital.z + 70];
    put(0, vx, vz);
    const spots: Array<[number, number]> = [];
    for (let gx = -240; gx <= 240; gx += 40)
      for (let gz = -260; gz <= 60; gz += 40) {
        const d = Math.hypot(gx, gz);
        if (d > BR_RULES.fogAlwaysM + 5 && d < BR_RULES.alwaysSendM - 5)
          spots.push([vx + gx, vz + gz]);
      }
    spots.slice(0, 98).forEach(([x, z], i) => put(i + 1, x, z));
    const n = Math.min(98, spots.length);
    const sent = new Set(brViewFor(state, world, new BrSight(), 0, 0).players.map((r) => r[0]));
    // The truth: any of eight points of the body in a clear line from the viewer's eye.
    const me = state.seats[0]!.body;
    const inSight = (seat: number) => {
      const b = state.seats[seat]!.body;
      const d = Math.hypot(b.x - me.x, b.z - me.z);
      const px = (-(b.z - me.z) / d) * 0.3,
        pz = ((b.x - me.x) / d) * 0.3;
      return [
        [0, 1.9, 0],
        [0, 1.6, 0],
        [0, 1.2, 0],
        [0, 0.8, 0],
        [0, 0.3, 0],
        [px, 1.4, pz],
        [-px, 1.4, -pz],
        [0, 0.05, 0],
      ].some(([ox, oy, oz]) => {
        const dx = b.x + ox! - me.x,
          dy = b.y + oy! - (me.y + 1.6),
          dz = b.z + oz! - me.z;
        const dist = Math.hypot(dx, dy, dz);
        const ray = world.raycast(me.x, me.y + 1.6, me.z, dx, dy, dz, dist);
        return !ray || ray.distance >= dist - 0.05;
      });
    };
    let hidden = 0;
    for (let seat = 1; seat <= n; seat++) {
      // Nobody in sight is ever left out.
      if (inSight(seat)) expect(sent.has(seat), `seat ${seat} in sight`).toBe(true);
      if (!sent.has(seat)) hidden++;
    }
    // And the hospital, the wings and the buildings round them hide a good share.
    expect(n).toBeGreaterThan(40);
    expect(hidden / n).toBeGreaterThan(0.3);
    // Within earshot of footsteps everyone is sent, whatever stands between.
    put(1, vx + 10, vz - 30);
    expect(
      brViewFor(state, world, new BrSight(), 0, 0)
        .players.map((r) => r[0])
        .includes(1),
    ).toBe(true);
    // From the air the whole ring is in view: nothing is held back.
    state.seats[0]!.body.phase = "parachute";
    state.seats[0]!.body.y += 150;
    const air = brViewFor(state, world, new BrSight(), 0, 0).players.map((r) => r[0]);
    for (let seat = 1; seat <= n; seat++) expect(air).toContain(seat);
    // In a vehicle too (a chase camera), and a driver is sent to everyone in the ring.
    state.seats[0]!.body.phase = "ground";
    state.seats[0]!.body.y -= 150;
    state.seats[0]!.vehicle = 0;
    expect(brViewFor(state, world, new BrSight(), 0, 0).players.length).toBeGreaterThanOrEqual(n);
  });

  it("fog of war: nobody is seen through the mountain over Iron Peak Mines", () => {
    // (Owner's spec §12: an underground player is not sent to one on the surface just for being
    // close on the plan — the always-sent ring for footsteps stops at the rock.)
    const state = createBrMatch(meta, 9, heightAt);
    state.phase = "active";
    const put = (seat: number, x: number, y: number, z: number) =>
      Object.assign(state.seats[seat]!.body, { x, y, z, phase: "ground" });
    for (const s of state.seats) put(s.seat, -4000, hf.heightAt(-4000, 4000), 4000);
    const ground = (x: number, z: number) => hf.heightAt(x, z) + 0.02;
    // Me on the mountain over the main hall; one right under me, one along the hall.
    put(0, 330, ground(330, -3810), -3810);
    put(1, 330, 100, -3810);
    put(2, 345, 100, -3812);
    // Another on the mountain 20 m off: in the ring as before.
    put(3, 340, ground(340, -3826), -3826);
    const seen = (viewer: number) =>
      brViewFor(state, world, new BrSight(), viewer, 0).players.map((r) => r[0]);
    let sent = seen(0);
    expect(sent).not.toContain(1);
    expect(sent).not.toContain(2);
    expect(sent).toContain(3);
    // Down in the hall: the one across it is sent (in the ring, the same level), the one on the
    // mountain over it is not.
    put(0, 318, 100, -3814);
    sent = seen(0);
    expect(sent).toContain(1);
    expect(sent).toContain(2);
    expect(sent).not.toContain(3);
  });

  it("fog of war: a moving pair answered from witnesses agrees with tracing it afresh", () => {
    // Everyone walks round the Central Hospital for 20 s; every snapshot the kept answers (each
    // ray's blocker checked again) against a sight that has forgotten everything.
    const hospital = meta.pois.find((p) => p.id === "central-hospital")!;
    const bodies = Array.from({ length: 24 }, (_, i) => {
      const angle = (i / 24) * Math.PI * 2;
      const r = 60 + (i % 5) * 35;
      return {
        x: hospital.x + Math.cos(angle) * r,
        z: hospital.z + Math.sin(angle) * r,
        y: 0,
        heading: angle + Math.PI / 2,
      };
    });
    const sight = new BrSight();
    let asked = 0,
      hidden = 0,
      shown = 0;
    for (let now = 0; now < 20_000; now += 66) {
      for (const [i, b] of bodies.entries()) {
        b.heading += Math.sin(now / 900 + i) * 0.08;
        b.x += Math.cos(b.heading) * 0.4;
        b.z += Math.sin(b.heading) * 0.4;
        b.y = world.supportAt(b.x, b.z, 0.35, hf.heightAt(b.x, b.z) + 0.5);
      }
      for (let i = 0; i < bodies.length; i++)
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i]!,
            b = bodies[j]!;
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d <= BR_RULES.fogAlwaysM || d > BR_RULES.alwaysSendM) continue;
          const A = a as unknown as Parameters<BrSight["near"]>[1],
            B = b as unknown as Parameters<BrSight["near"]>[2];
          const kept = sight.near(world, A, B, i, j, now);
          const fresh = new BrSight().near(world, A, B, i, j, now);
          asked++;
          if (!kept) hidden++;
          // Hidden by the kept answer but in view traced afresh: never.
          if (!kept && fresh) shown++;
        }
    }
    expect(asked).toBeGreaterThan(5000);
    expect(hidden / asked).toBeGreaterThan(0.2);
    expect(shown).toBe(0);
    // Most rays of a moving hidden pair were settled by their witness, not traced.
    expect(sight.nearWitnessed / sight.nearRays).toBeGreaterThan(0.5);
  });
});

describe("BR fog of war: smoke", () => {
  it("a player behind a smoke cloud is not sent; when it clears, they are", () => {
    // Two players on open ground with a clear line between them, 80 m apart.
    let found: {
      a: { x: number; y: number; z: number };
      b: { x: number; y: number; z: number };
    } | null = null;
    for (let x = -3000; x < 3000 && !found; x += 97)
      for (let z = -3000; z < 3000 && !found; z += 89) {
        const a = { x, y: world.supportAt(x, z, 0.35, hf.heightAt(x, z) + 0.5), z };
        const b = {
          x: x + 80,
          y: world.supportAt(x + 80, z, 0.35, hf.heightAt(x + 80, z) + 0.5),
          z,
        };
        if (Math.abs(a.y - b.y) > 2 || a.y < 2) continue;
        const sight = new BrSight();
        if (sight.near(world, a as never, b as never, 0, 1, 0)) {
          // Clear even of the peeks: every ray is open.
          const dx = b.x - a.x,
            dy = b.y - a.y,
            dz = b.z - a.z;
          const len = Math.hypot(dx, dy, dz);
          if (!world.raycast(a.x, a.y + 1.6, a.z, dx, dy, dz, len)) found = { a, b };
        }
      }
    expect(found).not.toBeNull();
    const { a, b } = found!;
    const mid = { x: (a.x + b.x) / 2, z: a.z };
    const ground = hf.heightAt(mid.x, mid.z);
    const state = {
      nades: [
        {
          id: 1,
          type: "smoke",
          done: false,
          area: { x: mid.x, y: ground + 0.1, z: mid.z, until: 10_000 + 18_000 - 4000 },
        },
      ],
    } as unknown as BrMatchState;
    // Four seconds into the cloud (fully grown).
    const sight = new BrSight();
    sight.smoke(state, world, 10_000);
    expect(sight.near(world, a as never, b as never, 0, 1, 10_000)).toBe(false);
    // Long after it has cleared.
    sight.smoke(state, world, 40_000);
    expect(sight.near(world, a as never, b as never, 0, 1, 40_000)).toBe(true);
  });
});
