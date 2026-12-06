import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { validateBrAct, type BrAct } from "@/lib/fps/br/actions";
import { nadePitch } from "@/lib/fps/br/bots";
import { beamLength, evenly, fromHand, NADE_PREVIEW, nadePath } from "@/lib/fps/br/nade-preview";
import {
  BR_NADE_GRAVITY,
  BR_NADE_TIMES,
  BR_THROW_RANGE,
  brHeDue,
  brNadeAdvance,
  brNadeStart,
  brThrowStart,
  nadeSteps,
} from "@/lib/fps/br/grenades";
import { GRENADES } from "@/lib/fps/grenades/rules";
import { PERK_EFFECT } from "@/lib/fps/br/perks";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { pickUp } from "@/lib/fps/br/inventory";
import { ITEMS } from "@/lib/fps/br/items";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { Placement } from "@/lib/fps/br/layout";
import { lootInSight } from "@/lib/fps/br/loot-reach";
import { modelSpots, turnPoint } from "@/lib/fps/br/loot-spots";
import { itemFromCode } from "@/lib/fps/br/loot-world";
import {
  BrSeatSync,
  BrSight,
  brViewFor,
  createBrMatch,
  checkpointBrMatch,
  restoreBrMatch,
  seatHuman,
  stepBrMatch,
  validateBrInput,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";
import { BrProjectiles, PoseHistory, fire } from "@/lib/fps/br/combat";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld, layout: Placement[];
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  const island = buildIsland(hf, cover, meta, collision);
  world = island.solid;
  layout = island.layout;
}, 60_000);

/** Two players standing on the main runway, 20 m apart; seat 0 is the human. */
function duel() {
  const state = createBrMatch(meta, 7, (x, z) => hf.heightAt(x, z));
  seatHuman(state, "u1", "One");
  seatHuman(state, "u2", "Two"); // seat 1: a human with no input stands still
  state.phase = "active";
  const [ax, az] = meta.runways[0]!.a,
    [bx, bz] = meta.runways[0]!.b;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len,
    uz = (bz - az) / len;
  const put = (seat: number, t: number, side = 0) => {
    const b = state.seats[seat]!.body;
    b.x = ax + ux * t - uz * side;
    b.z = az + uz * t + ux * side;
    b.y = world.supportAt(b.x, b.z, 0.35, 1e4);
    b.phase = "ground";
    b.grounded = true;
    b.velocityY = 0;
  };
  // Everyone else well off the line of fire.
  for (const s of state.seats) put(s.seat, 300 + s.seat * 6, 25);
  put(0, 400);
  put(1, 420);
  // Facing seat 1: direction (−sin yaw, −cos yaw).
  const yaw = Math.atan2(-ux, -uz);
  const pitch = Math.atan2(1.17 - 1.6, 20);
  return { state, yaw, pitch };
}

let t = 0;
function tick(
  state: BrMatchState,
  inp: Partial<BrInput> | null,
  acts: BrAct[] = [],
  seq = { n: 0 },
) {
  t += TICK_MS;
  const inputs = new Map<number, BrInput>();
  if (inp) inputs.set(0, { seq: seq.n++, forward: 0, strafe: 0, yaw: 0, ...inp });
  stepBrMatch(state, world, meta, inputs, t, TICK_MS, new Map([[0, acts]]));
  return state.combat;
}

describe("battle royale combat", () => {
  it.each([
    ["ak47", null],
    ["ak47", "sight-red"],
    ["m4", null],
    ["m4", "sight-red"],
  ] as const)("settled %s/%s chest taps hit at 50 m with real island collision", (item, optic) => {
    const { state, yaw } = duel(),
      me = state.seats[0]!,
      target = state.seats[1]!;
    target.body.x = me.body.x - Math.sin(yaw) * 50;
    target.body.z = me.body.z - Math.cos(yaw) * 50;
    target.body.y = world.supportAt(target.body.x, target.body.z, 0.35, 1e4);
    target.kit.hp = 10000;
    // Nobody else crosses the 50 m line during the ten taps (43 s): the bots run for the
    // circle, whose side of the runway depends on the zone plan (2026-11-28: a bot walked
    // through the line once the first circle grew).
    for (const s of state.seats.slice(2)) s.dead = true;
    pickUp(me.kit, { item, qty: 1, mag: 30, optic });
    const pitch = Math.atan2(target.body.y - me.body.y - 0.43, 50);
    for (let i = 0; i < 8; i++) tick(state, { yaw, pitch, aim: true });
    let hits = 0,
      shots = 0;
    for (let tap = 0; tap < 10; tap++)
      for (let i = 0; i < 13; i++)
        for (const e of tick(state, { yaw, pitch, aim: true, fire: i === 0 })) {
          if (e.type === "shot" && e.seat === 0) shots++;
          if (e.type === "hit" && e.victim === 1) {
            hits++;
            expect(e.zone).toBe("chest");
          }
        }
    expect(shots).toBe(10);
    expect(hits).toBe(10);
    const view = brViewFor(state, world, new BrSight(), 0, t, new BrSeatSync());
    expect(view.you.recoil.shots).toBe(10);
    expect(view.you.recoil.pitch).toBeCloseTo(me.hands.recoilPitch, 8);
  });

  it("clears pending projectiles at take-off, match end and checkpoint restore", () => {
    for (const phase of ["starting", "ending", "completed"] as const) {
      const { state, yaw, pitch } = duel();
      pickUp(state.seats[0]!.kit, { item: "ak47", qty: 1, mag: 30 });
      tick(state, { yaw, pitch, fire: true });
      expect(state.projectiles.size).toBe(1);
      const c = checkpointBrMatch(state);
      const restored = restoreBrMatch(meta, (x, z) => hf.heightAt(x, z), c);
      expect(restored.projectiles.size).toBe(0);
      state.phase = phase;
      state.phaseAt = t;
      tick(state, null);
      expect(state.projectiles.size).toBe(0);
    }
  });
  it("emits the first shot immediately and resolves its damage on the following server tick", () => {
    const { state, yaw, pitch } = duel();
    pickUp(state.seats[0]!.kit, { item: "ak47", qty: 1, mag: 30 });
    const events = tick(state, { yaw, pitch, fire: true });
    expect(events.some((e) => e.type === "shot")).toBe(true);
    expect(events.some((e) => e.type === "hit")).toBe(false);
    expect(state.projectiles.size).toBe(1);
    const later = tick(state, { yaw, pitch });
    expect(later.some((e) => e.type === "hit")).toBe(true);
  });

  it("fires nothing on the run: the trigger stops the sprint, the shot comes a tick later", () => {
    // Owner, 2026-11-30: "Sprinting and shooting should not work, looks really strange".
    const { state, yaw, pitch } = duel();
    const me = state.seats[0]!;
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    for (let i = 0; i < 20; i++) tick(state, { yaw, pitch, forward: 1, sprint: true });
    expect(me.sprinting).toBe(true);
    const shots = () => state.combat.filter((e) => e.type === "shot" && e.seat === 0).length;
    // Sprint and trigger together: the sprint stops, and this tick nothing is fired.
    tick(state, { yaw, pitch, forward: 1, sprint: true, fire: true });
    expect(me.sprinting).toBe(false);
    expect(shots()).toBe(0);
    // The next tick, the gun is up: it fires.
    tick(state, { yaw, pitch, forward: 1, sprint: true, fire: true });
    expect(shots()).toBe(1);
    expect(me.sprinting).toBe(false);
  });

  it("keeps the projectile hot path below 12 ms p99 with 100 sustained rifle shooters (serial)", () => {
    const { state } = duel();
    const fighters = state.seats;
    const pool = new BrProjectiles(),
      history = new PoseHistory();
    fighters.forEach((s, i) => {
      s.body.x = -3500 + i * 30;
      s.body.y = 1500;
      s.body.z = 0;
      pickUp(s.kit, { item: "ak47", qty: 1, mag: 30 });
    });
    const costs: number[] = [];
    let peak = 0;
    for (let frame = 0; frame < 240; frame++) {
      const now = 1000 + frame * (1000 / 30);
      for (const f of fighters) {
        f.kit.guns[0]!.mag = 30;
        f.hands.recoilPitch = 0;
        f.hands.recoilYaw = 0;
      }
      const start = performance.now();
      history.record(now, fighters);
      for (const f of fighters)
        fire(
          f,
          { yaw: 0, pitch: 0.02, forward: 0, strafe: 0 },
          fighters,
          world,
          history,
          now,
          frame,
          () => {},
          undefined,
          pool,
        );
      pool.advance(fighters, world, history, now, () => {});
      peak = Math.max(peak, pool.size);
      if (frame >= 60) costs.push(performance.now() - start);
    }
    costs.sort((a, b) => a - b);
    const p99 = costs[Math.floor(costs.length * 0.99)]!;
    console.info(`BR projectile 100-shooter serial: p99=${p99.toFixed(2)}ms, peak=${peak}`);
    expect(peak).toBeGreaterThanOrEqual(400);
    expect(p99).toBeLessThan(12);
  });

  describe("the Karambit (no gun drawn)", () => {
    /** Seat 1 an arm's length in front of seat 0, both on the runway; nobody armed. */
    const close = (behind = false) => {
      const { state, yaw } = duel(),
        me = state.seats[0]!,
        target = state.seats[1]!;
      target.body.x = me.body.x - Math.sin(yaw) * 1.0;
      target.body.z = me.body.z - Math.cos(yaw) * 1.0;
      target.body.y = me.body.y;
      // Facing us, or (behind) facing away: we stand at its back.
      target.yaw = behind ? yaw : yaw + Math.PI;
      for (let i = 0; i < 4; i++) tick(state, { yaw, pitch: -0.35 });
      return { state, yaw, me, target };
    };
    it("is in the hand with no gun: a slash is a 40-damage hit, heard as a swing", () => {
      const { state, yaw, me, target } = close();
      expect(me.kit.active).toBe(-1);
      const events = tick(state, { yaw, pitch: -0.35, fire: true });
      expect(events.find((e) => e.type === "melee")).toMatchObject({ seat: 0, attack: "slash" });
      const hit = events.find((e) => e.type === "hit");
      expect(hit).toMatchObject({ seat: 0, victim: 1, damage: 40 });
      expect(target.kit.hp).toBe(60);
    });
    it("stabs with the right button (65), backstabs from behind (90 / 180)", () => {
      const a = close();
      tick(a.state, { yaw: a.yaw, pitch: -0.35, aim: true });
      expect(a.target.kit.hp).toBe(35);
      const b = close(true);
      tick(b.state, { yaw: b.yaw, pitch: -0.35, fire: true });
      expect(b.target.kit.hp).toBe(10);
      const c = close(true);
      const events = tick(c.state, { yaw: c.yaw, pitch: -0.35, aim: true });
      expect(events.find((e) => e.type === "elim")).toMatchObject({ seat: 1, by: 0, gun: "knife" });
      expect(c.target.dead).toBe(true);
    });
    it("keeps the 1v1 cooldowns: a held button swings again only after 420 ms", () => {
      const { state, yaw, target } = close();
      let swings = 0;
      for (let i = 0; i < 12; i++)
        swings += tick(state, { yaw, pitch: -0.35, fire: true }).filter(
          (e) => e.type === "melee",
        ).length;
      // 12 ticks of 33 ms: at 0, 420 and (after) 840 ms.
      expect(swings).toBe(1 + Math.floor((11 * TICK_MS) / 420));
      target.kit.hp = 100;
    });
    it("goes through armour like any other hit", () => {
      const { state, yaw, target } = close();
      pickUp(target.kit, {
        item: "vest-2",
        qty: 1,
        durability: (ITEMS["vest-2"] as { durability: number }).durability,
      });
      tick(state, { yaw, pitch: -0.35, fire: true });
      expect(target.kit.hp).toBeGreaterThan(60);
      expect(target.kit.hp).toBeLessThan(100);
    });
    it("misses beyond its reach", () => {
      const { state, yaw, me, target } = close();
      target.body.x = me.body.x - Math.sin(yaw) * 2.4;
      target.body.z = me.body.z - Math.cos(yaw) * 2.4;
      for (let i = 0; i < 4; i++) tick(state, { yaw, pitch: -0.2 });
      const events = tick(state, { yaw, pitch: -0.2, fire: true });
      expect(events.some((e) => e.type === "melee")).toBe(true);
      expect(events.some((e) => e.type === "hit")).toBe(false);
      expect(target.kit.hp).toBe(100);
    });
    it("key 3 puts the gun away for the knife (drawn after 450 ms); 1 brings the gun back", () => {
      const { state, yaw, me, target } = close();
      pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
      expect(me.kit.active).toBe(0);
      tick(state, { yaw, pitch: -0.35, slot: 2 });
      expect(me.kit.active).toBe(-1);
      // Still drawing: no swing yet.
      expect(tick(state, { yaw, pitch: -0.35, fire: true }).some((e) => e.type === "melee")).toBe(
        false,
      );
      for (let i = 0; i < 14; i++) tick(state, { yaw, pitch: -0.35 });
      expect(tick(state, { yaw, pitch: -0.35, fire: true }).some((e) => e.type === "hit")).toBe(
        true,
      );
      expect(target.kit.hp).toBe(60);
      tick(state, { yaw, pitch: -0.35, slot: 0 });
      expect(me.kit.active).toBe(0);
    });
  });

  it("validates the new input fields and actions strictly", () => {
    const ok = { v: 1, type: "br-input", seq: 1, forward: 0, strafe: 0, yaw: 0 };
    expect(validateBrInput({ ...ok, fire: true, pitch: 0.2, slot: 1 })).toMatchObject({
      fire: true,
      slot: 1,
    });
    expect(validateBrInput({ ...ok, slot: 2 })).toMatchObject({ slot: 2 });
    // 3: the pistol slot (2 stays the Karambit on the wire).
    expect(validateBrInput({ ...ok, slot: 3 })).toMatchObject({ slot: 3 });
    expect(validateBrInput({ ...ok, slot: 4 })).toBeNull();
    expect(validateBrInput({ ...ok, pitch: 3 })).toBeNull();
    expect(validateBrAct({ v: 1, type: "br-act", act: "pickup", id: 4 })).toEqual({
      act: "pickup",
      id: 4,
    });
    expect(validateBrAct({ v: 1, type: "br-act", act: "pickup", id: 4, extra: 1 })).toBeNull();
    expect(validateBrAct({ v: 1, type: "br-act", act: "unequip", slot: "hat" })).toBeNull();
    expect(validateBrAct({ v: 1, type: "br-act", act: "heal", item: "medkit" })).toEqual({
      act: "heal",
      item: "medkit",
    });
  });

  it("shoots with the AK-47's own rules, through armour, to an elimination that drops the gear", () => {
    const { state, yaw, pitch } = duel();
    const me = state.seats[0]!,
      them = state.seats[1]!;
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    pickUp(them.kit, { item: "vest-1", qty: 1, durability: 100 });
    pickUp(them.kit, { item: "bandage", qty: 5 });
    const hits: number[] = [];
    // This verifies armour, not hipfire randomness: settle the iron sights first.
    for (let i = 0; i < 8; i++) tick(state, { yaw, pitch, aim: true });
    let shots = 0,
      elim = false,
      distance: number | undefined;
    for (let i = 0; i < 400 && !elim; i++) {
      const tap = i % 12 === 0;
      for (const e of tick(state, { yaw, pitch, aim: true, fire: tap })) {
        if (e.type === "shot") shots++;
        if (e.type === "hit") hits.push(e.damage);
        if (e.type === "elim") {
          elim = true;
          distance = e.m;
        }
      }
    }
    expect(elim).toBe(true);
    // The kill confirmation's distance is the server's, stamped on the elimination itself.
    expect(distance).toBe(
      Math.round(
        Math.hypot(me.body.x - them.body.x, me.body.y - them.body.y, me.body.z - them.body.z),
      ),
    );
    expect(distance).toBeGreaterThan(0);
    // Chest 40 less the level-1 vest's 20 % = 32 per hit: 4 hits for 100 health.
    expect(hits[0]).toBe(32);
    expect(hits.length).toBe(4);
    expect(shots).toBe(4);
    expect(me.kit.guns[0]!.mag).toBe(26);
    expect(me.kills).toBe(1);
    expect(them.dead).toBe(true);
    const dropped = [...state.loot.items.values()].filter(
      (i) => Math.hypot(i.x - them.body.x, i.z - them.body.z) < 2,
    );
    expect(dropped.map((i) => i.item).sort()).toEqual(["bandage", "vest-1"]);
    // Dead players no longer collect shots.
    const before = state.combat.length;
    tick(state, { yaw, pitch, fire: true });
    expect(state.combat.filter((e) => e.type === "hit").length).toBe(0);
    expect(before).toBeGreaterThanOrEqual(0);
  });

  it("picks up within reach and sight only, one item per press", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    const near = state.loot.add({ item: "medkit", qty: 1 }, me.body.x + 1, me.body.y, me.body.z);
    const far = state.loot.add(
      { item: "helmet-2", qty: 1, durability: 150 },
      me.body.x + 6,
      me.body.y,
      me.body.z,
    );
    let r = tick(state, { yaw }, [{ act: "pickup", id: far.id }]);
    expect(r[0]).toMatchObject({ type: "act", ok: false, reason: "Too far" });
    r = tick(state, { yaw }, [{ act: "pickup", id: near.id }]);
    expect(r[0]).toMatchObject({ type: "act", ok: true, item: "medkit", qty: 1 });
    expect(state.loot.items.has(near.id)).toBe(false);
    r = tick(state, { yaw }, [{ act: "pickup", id: near.id }]);
    expect(r[0]).toMatchObject({ ok: false, reason: "Gone" });
  });

  it("does not give loot through the floor it lies on (a 10 cm deck is thinner than the sight allowance)", () => {
    // The fire station's upper deck is a 10 cm slab: before 2026-11-28 a player on the ground
    // floor was offered what lay on it and the room gave it. Every upstairs loot spot of every
    // such station on the island, from the storey under it.
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    let under = 0;
    for (const p of layout.filter((q) => q.model === "fire-station")) {
      for (const s of modelSpots(collision, p.model, "indoor", 2.5, 99)) {
        if (s.y < 2) continue;
        const [dx, dz] = turnPoint(s.x, s.z, p.turn);
        const x = p.x + dx,
          z = p.z + dz;
        const top = world.supportAt(x, z, 0.15, p.y + s.y + 0.4);
        const below = world.supportAt(x, z, 0.35, top - 0.4);
        if (top - below < 2 || top - below > 4 || world.blocked(x, below + 0.05, z, 1.8, 0.35))
          continue;
        const item = state.loot.add({ item: "medkit", qty: 1 }, x, top, z);
        // From under it: in reach by distance, refused by sight.
        expect(top + 0.15 - (below + 1.6)).toBeLessThan(2.6);
        expect(lootInSight(world, x, below + 1.6, z, item)).toBe(false);
        Object.assign(me.body, { x, y: below, z, phase: "ground", grounded: true });
        const r = tick(state, { yaw }, [{ act: "pickup", id: item.id }]);
        expect(r[0]).toMatchObject({ type: "act", ok: false, reason: "Out of reach" });
        // From its own floor, a step away: taken.
        for (const [ox, oz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const f = world.supportAt(x + ox!, z + oz!, 0.35, top + 0.4);
          if (Math.abs(f - top) > 0.2 || world.blocked(x + ox!, f + 0.05, z + oz!, 1.8, 0.35))
            continue;
          expect(lootInSight(world, x + ox!, f + 1.6, z + oz!, item)).toBe(true);
          break;
        }
        state.loot.remove(item.id);
        under++;
      }
    }
    expect(under).toBeGreaterThan(5);
    // An item on the ground a step away, seen from a crouch: nothing over the eye, taken as ever.
    const me2 = duel().state.seats[0]!;
    expect(
      lootInSight(world, me2.body.x, me2.body.y + 0.95, me2.body.z, {
        x: me2.body.x + 1,
        y: me2.body.y,
        z: me2.body.z,
      }),
    ).toBe(true);
  });

  it("heals over the item's use time, walking, and firing cancels without using it up", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    pickUp(me.kit, { item: "bandage", qty: 2 });
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    me.kit.hp = 40;
    tick(state, { yaw }, [{ act: "heal", item: "bandage" }]);
    expect(me.hands.heal?.item).toBe("bandage");
    const ticks = Math.ceil(ITEMS.bandage.useMs / TICK_MS);
    for (let i = 0; i < ticks - 2; i++) tick(state, { yaw });
    expect(me.kit.hp).toBe(40);
    for (let i = 0; i < 4; i++) tick(state, { yaw });
    expect(me.kit.hp).toBe(55);
    tick(state, { yaw }, [{ act: "heal", item: "bandage" }]);
    tick(state, { yaw, fire: true, pitch: 0.5 });
    expect(me.hands.heal).toBeNull();
    expect(me.kit.bag.find((b) => b.item === "bandage")?.qty).toBe(1);
  });

  it("reloads from the bag after the reload time", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    pickUp(me.kit, { item: "m4", qty: 1, mag: 2 });
    pickUp(me.kit, { item: "ammo-rifle", qty: 30 });
    tick(state, { yaw, reload: true });
    for (let i = 0; i < Math.ceil(ITEMS.m4.reloadMs / TICK_MS) + 1; i++) tick(state, { yaw });
    expect(me.kit.guns[0]!.mag).toBe(30);
    expect(me.kit.bag.find((b) => b.item === "ammo-rifle")?.qty).toBe(2);
  });

  it("sends nearby loot once, removals when taken, and the loadout only when it changes", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    me.kit.armour.vest = { item: "vest-1", durability: 100 }; // plates fit into a vest
    const item = state.loot.add(
      { item: "plate", qty: 1, durability: 25 },
      me.body.x + 1,
      me.body.y,
      me.body.z,
    );
    state.loot.add(
      { item: "plate", qty: 1, durability: 20 },
      me.body.x + 500,
      me.body.y,
      me.body.z,
    );
    const sync = new BrSeatSync(),
      sight = new BrSight();
    const v1 = brViewFor(state, world, sight, 0, t, sync);
    expect(v1.loot!.add.map((r) => itemFromCode((r as number[])[1]!))).toEqual(["plate"]);
    expect(v1.kit).toBeDefined();
    const v2 = brViewFor(state, world, sight, 0, t, sync);
    expect(v2.loot).toBeUndefined();
    expect(v2.kit).toBeUndefined();
    tick(state, { yaw }, [{ act: "pickup", id: item.id }]);
    const v3 = brViewFor(state, world, sight, 0, t, sync);
    expect(v3.loot!.del).toEqual([item.id]);
    expect(v3.kit!.plates[0]).toEqual({ item: "plate", durability: 25 });
    expect(v3.combat.some((e) => e.type === "act" && e.ok)).toBe(true);
  });

  it("shows other players' gun and attachments in their row", () => {
    const { state } = duel();
    const them = state.seats[1]!;
    pickUp(them.kit, { item: "ak47", qty: 1, mag: 30, optic: "scope-4x", muzzle: "silencer" });
    const row = brViewFor(state, world, new BrSight(), 0, t).players.find((r) => r[0] === 1)!;
    expect([6, 9, 10].map((i) => itemFromCode(row[i]!))).toEqual(["ak47", "scope-4x", "silencer"]);
    pickUp(them.kit, { item: "awp", qty: 1, mag: 5, optic: null, muzzle: null });
    them.kit.active = 1;
    const bare = brViewFor(state, world, new BrSight(), 0, t).players.find((r) => r[0] === 1)!;
    expect(itemFromCode(bare[6]!)).toBe("awp");
    expect([bare[9], bare[10]]).toEqual([-1, -1]);
  });
});

describe("grenades on the island", () => {
  it("throws from the bag, flies the same path every time, and the HE hurts through armour", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!,
      them = state.seats[1]!;
    pickUp(me.kit, { item: "grenade-he", qty: 1 });
    pickUp(them.kit, { item: "vest-3", qty: 1, durability: 200 });
    // Lob it toward seat 1 (20 m away): look up a little.
    let events = tick(state, { yaw, pitch: 0.35 }, [{ act: "throw", nade: "he", kind: "over" }]);
    expect(events.find((e) => e.type === "act")).toMatchObject({ ok: true });
    expect(me.kit.bag.length).toBe(0);
    const nade = events.find((e) => e.type === "nade");
    expect(nade).toBeDefined();
    // A second throw without a grenade is refused.
    events = tick(state, { yaw }, [{ act: "throw", nade: "he", kind: "over" }]);
    expect(events.find((e) => e.type === "act")).toMatchObject({ ok: false });
    const boom = (() => {
      for (let i = 0; i < 80; i++) {
        const b = tick(state, { yaw }).find((e) => e.type === "boom");
        if (b) return b;
      }
      return null;
    })();
    expect(boom).not.toBeNull();
    // Replaying the same start lands on the same spot (the client draws exactly this flight).
    if (nade?.type !== "nade" || boom?.type !== "boom") throw new Error("events");
    const sim = brNadeStart(
      { x: nade.o[0], y: nade.o[1], z: nade.o[2] },
      { x: nade.v[0], y: nade.v[1], z: nade.v[2] },
    );
    // To the step the server burst it on (its 30 Hz tick, so not exactly the fuse's): its 1.5 s,
    // or just after it landed (a lob this high lands after the 1.5 s, grenades.ts brHeDue).
    const flown = state.nades.find((n) => n.id === nade.id)!;
    expect(flown.landed).toBeDefined();
    const due = brHeDue(flown.landed!) / 1000;
    expect(due).toBeGreaterThan(1.5);
    expect(flown.sim.n * (1 / 128)).toBeGreaterThanOrEqual(due);
    expect(flown.sim.n * (1 / 128)).toBeLessThan(due + 0.034 + 1 / 128);
    brNadeAdvance(sim, world, flown.sim.n);
    expect(Math.hypot(sim.x - boom.x, sim.y - boom.y, sim.z - boom.z)).toBeLessThan(1e-6);
  });

  it("throws grenades twice as far as the arenas (owner, 2026-11-29)", () => {
    const [ax, az] = meta.runways[0]!.a,
      [bx, bz] = meta.runways[0]!.b;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    const yaw = Math.atan2(-ux, -uz);
    const x0 = ax + ux * 300,
      z0 = az + uz * 300;
    const eye = { x: x0, y: world.supportAt(x0, z0, 0.35, 1e4) + 1.6, z: z0 };
    // The whole flight is twice the arenas' (twice the speed under twice the gravity), so the
    // timers keep their reach: measured over the pitches on the runway with the arenas' flight
    // the overhand lob first landed at 35.6 m, an HE burst at most 21.6 m out, an incendiary lit
    // at most 28.4 m out (landing within its 2 s in the air).
    expect(BR_THROW_RANGE).toBe(2);
    expect(BR_NADE_GRAVITY).toBeCloseTo(GRENADES.physics.gravity * 2, 9);
    let land = 0,
      burst = 0,
      fire = 0,
      medium = 0;
    for (let pitch = -0.3; pitch <= 1.2; pitch += 0.02)
      for (const kind of ["over", "medium"] as const) {
        const s = brThrowStart(eye, yaw, pitch, kind, world);
        const sim = brNadeStart(s.origin, s.velocity);
        let first: { d: number; t: number } | null = null;
        const watch = (i: { floor: boolean; x: number; z: number; t: number }) => {
          if (i.floor && !first) first = { d: Math.hypot(i.x - eye.x, i.z - eye.z), t: i.t };
        };
        // (An HE bursts at its fuse or just after it lands, grenades.ts brHeDue: flown on
        // until then, step by step.)
        const due = () => brHeDue(first ? (first as { t: number }).t * 1000 : null);
        while (sim.n * GRENADES.physics.step * 1000 < due()) brNadeAdvance(sim, world, 1, watch);
        if (kind === "over") burst = Math.max(burst, Math.hypot(sim.x - eye.x, sim.z - eye.z));
        brNadeAdvance(sim, world, 128 * 8 - sim.n, watch);
        const f = first as { d: number; t: number } | null;
        if (!f) continue;
        if (kind === "medium") medium = Math.max(medium, f.d);
        else {
          land = Math.max(land, f.d);
          if (f.t * 1000 <= BR_NADE_TIMES.fireAirMs) fire = Math.max(fire, f.d);
        }
      }
    expect(land / 35.6).toBeGreaterThan(1.9);
    expect(burst / 21.6).toBeGreaterThan(1.9);
    expect(fire / 28.4).toBeGreaterThan(1.9);
    expect(medium / 16.2).toBeGreaterThan(1.8);
    // Explosive Expert still adds its 15 % on top (range with the square of the speed).
    const a = brThrowStart(eye, yaw, 0.4, "over", world),
      b = brThrowStart(eye, yaw, 0.4, "over", world, PERK_EFFECT.throwRange);
    const speed = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z);
    expect((speed(b.velocity) / speed(a.velocity)) ** 2).toBeCloseTo(PERK_EFFECT.throwRange, 2);
    expect(b.origin).toEqual(a.origin);
  }, 60_000);

  it("draws the held throw's arc to where the room's flight first comes down", () => {
    // Owner, 2026-11-30: "Add a granade aim so its easier to throw granades to see where they
    // will land" (nade-preview.ts): the same start and flight as the room's.
    const [ax, az] = meta.runways[0]!.a;
    const eye = { x: ax + 30, y: world.supportAt(ax + 30, az, 0.35, 1e4) + 1.6, z: az };
    for (const [pitch, kind] of [
      [0.3, "over"],
      [0.1, "medium"],
      [-0.2, "under"],
    ] as const) {
      const { points, landing } = nadePath(world, eye, 0.7, pitch, kind);
      const s = brThrowStart(eye, 0.7, pitch, kind, world);
      const sim = brNadeStart(s.origin, s.velocity);
      let first: { x: number; y: number; z: number } | null = null;
      brNadeAdvance(sim, world, 128 * 5, (i) => {
        if (i.floor && !first) first = { x: i.x, y: i.y, z: i.z };
      });
      expect(landing).toEqual(first);
      expect(points.slice(0, 3)).toEqual([s.origin.x, s.origin.y, s.origin.z]);
      expect(points.slice(-3)).toEqual([landing!.x, landing!.y, landing!.z]);
    }
  });

  it("draws the arc through points a fixed step apart, from the hand onto its path", () => {
    // Owner, 2026-11-30: "looks abit old design the white line. make it more mordern and slim".
    const [ax, az] = meta.runways[0]!.a;
    const eye = { x: ax + 30, y: world.supportAt(ax + 30, az, 0.35, 1e4) + 1.6, z: az };
    const { points } = nadePath(world, eye, 0.7, 0.3, "over");
    const dots = evenly(points, NADE_PREVIEW.spacing);
    expect(dots.slice(0, 3)).toEqual(points.slice(0, 3));
    let along = 0;
    for (let k = 3; k + 2 < points.length; k += 3)
      along += Math.hypot(
        points[k]! - points[k - 3]!,
        points[k + 1]! - points[k - 2]!,
        points[k + 2]! - points[k - 1]!,
      );
    expect(dots.length / 3).toBe(Math.floor(along / NADE_PREVIEW.spacing) + 1);
    for (let k = 3; k + 2 < dots.length; k += 3) {
      const gap = Math.hypot(
        dots[k]! - dots[k - 3]!,
        dots[k + 1]! - dots[k - 2]!,
        dots[k + 2]! - dots[k - 1]!,
      );
      // (A chord of the arc: a hair under the step where it bends.)
      expect(gap).toBeLessThanOrEqual(NADE_PREVIEW.spacing + 1e-9);
      expect(gap).toBeGreaterThan(NADE_PREVIEW.spacing * 0.95);
    }
    // Drawn from the hand, right of and below the eye, and exactly the path from `over` m on
    // (seen from the eye the throw's own arc stands edge on: one upright stroke).
    const drawn = fromHand(dots, 0.7);
    const { right, down, over } = NADE_PREVIEW.hand;
    expect(drawn[0]! - dots[0]!).toBeCloseTo(Math.cos(0.7) * right, 9);
    expect(drawn[1]! - dots[1]!).toBeCloseTo(-down, 9);
    expect(drawn[2]! - dots[2]!).toBeCloseTo(-Math.sin(0.7) * right, 9);
    const from = Math.ceil(over / NADE_PREVIEW.spacing) * 3;
    expect(drawn.slice(from)).toEqual(dots.slice(from));
    expect(drawn.length).toBe(dots.length);
  });

  it("the aim beam is half the arc (owner: harder to aim), never a stub, never past the arc", () => {
    const { reach, least } = NADE_PREVIEW;
    expect(reach).toBe(0.5);
    expect(beamLength(40)).toBeCloseTo(40 * reach, 9);
    expect(beamLength(12)).toBe(Math.max(least, 12 * reach));
    expect(beamLength(3)).toBe(3);
    expect(beamLength(0)).toBe(0);
    for (const len of [1, 4, 9, 25, 60]) {
      expect(beamLength(len)).toBeLessThanOrEqual(len);
      expect(beamLength(len)).toBeGreaterThanOrEqual(Math.min(len, least));
    }
    // No landing marker with the half beam: where it comes down is the thrower's to judge.
    expect(NADE_PREVIEW.marker).toBe(false);
  });

  it("bots aim their throws where they mean: HE bursts and fire lights near the target", () => {
    const [ax, az] = meta.runways[0]!.a,
      [bx, bz] = meta.runways[0]!.b;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    const yaw = Math.atan2(-ux, -uz);
    const x0 = ax + ux * 400,
      z0 = az + uz * 400;
    const eye = { x: x0, y: world.supportAt(x0, z0, 0.35, 1e4) + 1.6, z: z0 };
    for (const [d, lands] of [
      [10, false],
      [18, false],
      [28, false],
      [40, false],
      [10, true],
      [20, true],
      [28, true],
      [45, true],
      [55, true],
    ] as const) {
      const start = brThrowStart(eye, yaw, nadePitch(d, -1.6, lands), "over", world);
      const sim = brNadeStart(start.origin, start.velocity);
      // An incendiary lights where it first touches the floor (match.ts stepNades), within its
      // time in the air; an HE bursts where its fuse runs out.
      let lit: { x: number; z: number; t: number } | null = null;
      const seen = (i: { floor: boolean; x: number; z: number; t: number }) => {
        if (i.floor && !lit) lit = { x: i.x, z: i.z, t: i.t };
      };
      if (lands) brNadeAdvance(sim, world, 128 * 6, seen);
      else
        while (
          sim.n * GRENADES.physics.step * 1000 <
          brHeDue(lit ? (lit as { t: number }).t * 1000 : null)
        )
          brNadeAdvance(sim, world, 1, seen);
      const at = lit as { x: number; z: number; t: number } | null;
      if (lands) expect(at && at.t * 1000).toBeLessThanOrEqual(BR_NADE_TIMES.fireAirMs);
      const got =
        lands && at
          ? Math.hypot(at.x - eye.x, at.z - eye.z)
          : Math.hypot(sim.x - eye.x, sim.z - eye.z);
      expect(
        Math.abs(got - d),
        `${lands ? "fire" : "HE"} at ${d} m: ${got.toFixed(1)}`,
      ).toBeLessThan(2.5);
    }
  });

  it("burns whoever stands in the flames, ramping up, and smoke makes a lasting cloud", () => {
    const { state, yaw } = duel();
    const me = state.seats[0]!;
    pickUp(me.kit, { item: "grenade-fire", qty: 1 });
    pickUp(me.kit, { item: "grenade-smoke", qty: 1 });
    // Straight down at the feet.
    tick(state, { yaw, pitch: -1.5 }, [{ act: "throw", nade: "fire", kind: "under" }]);
    let hurt = 0;
    for (let i = 0; i < 60; i++)
      for (const e of tick(state, { yaw, pitch: -1.5 })) if (e.type === "hurt") hurt += e.damage;
    expect(hurt).toBeGreaterThan(10);
    expect(me.kit.hp).toBeLessThan(100);
    // Smoke: after the recovery time.
    for (let i = 0; i < 40; i++) tick(state, { yaw, pitch: -1.5 });
    tick(state, { yaw, pitch: -1.5 }, [{ act: "throw", nade: "smoke", kind: "under" }]);
    let area = null;
    for (let i = 0; i < 160 && !area; i++)
      area = tick(state, { yaw }).find((e) => e.type === "area" && e.nade === "smoke") ?? null;
    expect(area).not.toBeNull();
  });

  it("fires the Deagle once per trigger pull and switches to it on slot 3", () => {
    const { state, yaw, pitch } = duel(),
      me = state.seats[0]!;
    state.seats[1]!.kit.hp = 10000;
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    pickUp(me.kit, { item: "deagle", qty: 1, mag: 7 });
    expect(me.kit.active).toBe(0);
    tick(state, { yaw, pitch, slot: 3 });
    expect(me.kit.active).toBe(2);
    for (let i = 0; i < 20; i++) tick(state, { yaw, pitch }); // the draw
    const shots = (inputs: boolean[]) => {
      let n = 0;
      for (const fire of inputs)
        for (const e of tick(state, { yaw, pitch, fire }))
          if (e.type === "shot" && e.seat === 0) {
            n++;
            expect(e.gun).toBe("deagle");
          }
      return n;
    };
    // Held for a second: one shot.
    expect(shots(Array.from({ length: 30 }, () => true))).toBe(1);
    // Released and pulled again past its 225 ms cycle: a shot per pull.
    expect(shots([false, ...Array.from({ length: 10 }, () => false), true, false])).toBe(1);
    // Slot 2 is still the Karambit.
    tick(state, { yaw, pitch, slot: 2 });
    expect(me.kit.active).toBe(-1);
  });
});
