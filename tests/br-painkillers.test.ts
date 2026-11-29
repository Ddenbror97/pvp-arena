import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { validateBrAct, type BrAct } from "@/lib/fps/br/actions";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { canHeal, finishHeal, newLoadout, pickUp } from "@/lib/fps/br/inventory";
import { ITEMS, ITEM_IDS, type HealDef } from "@/lib/fps/br/items";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  brFrameRow,
  brViewFrame,
  checkpointBrMatch,
  createBrMatch,
  kitView,
  restoreBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import { keepsOnHit, regenActive, regenLeftMs, startRegen, stepRegen } from "@/lib/fps/br/regen";
import { PAINKILLER_CUES, painkillerHold, painkillerView } from "@/lib/fps/br/painkiller-anim";
import { painkillerSamples } from "@/lib/fps/br/painkiller-audio";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * Painkillers (owner's spec, 2026-11-29): 5 s to take, then exactly 30 ticks of up to 2 HP, one
 * a second, on the server's clock; one dose at a time; the item gone only when the use
 * completes; sprint, jump, the water, a shot or a switch stop the use, a hit does not.
 */
const PK = ITEMS.painkillers as HealDef;

describe("the Painkillers item", () => {
  it("is the configured rare heal: 5 s, 2 HP a second for 30 s, appended", () => {
    expect(PK.category).toBe("heal");
    expect(PK.rarity).toBe("rare");
    expect(PK.useMs).toBe(5000);
    expect(PK.regen).toEqual({ perTick: 2, ticks: 30, everyMs: 1000 });
    expect(PK.heal).toBe(0);
    expect(ITEM_IDS[ITEM_IDS.length - 1]).toBe("painkillers");
    expect(keepsOnHit("painkillers")).toBe(true);
    expect(keepsOnHit("bandage")).toBe(false);
    expect(keepsOnHit("medkit")).toBe(false);
  });
});

describe("a dose (regen.ts)", () => {
  const dose = (hp: number) => {
    const l = { hp, regen: null as ReturnType<typeof newLoadout>["regen"] };
    startRegen(l, "painkillers", 10_000);
    return l;
  };
  it("gives nothing before its first second, then 2 HP each second, 30 times", () => {
    const l = dose(20);
    expect(stepRegen(l, 10_999)).toBe(0);
    expect(l.hp).toBe(20);
    expect(stepRegen(l, 11_000)).toBe(2);
    expect(l.hp).toBe(22);
    for (let s = 2; s <= 30; s++) stepRegen(l, 10_000 + s * 1000);
    // The spec's examples: 20 → 80 after 30 s.
    expect(l.hp).toBe(80);
    expect(l.regen).toBeNull();
    expect(stepRegen(l, 99_000)).toBe(0);
  });
  it("40 → 100 in 30 s; 80 → 100 in 10 s and still working after (nothing saved up)", () => {
    const a = dose(40);
    stepRegen(a, 40_000);
    expect(a.hp).toBe(100);
    const b = dose(80);
    stepRegen(b, 20_000);
    expect(b.hp).toBe(100);
    expect(regenActive(b.regen)).toBe(true);
    // At full health the ticks pass unused; hurt again, the ticks still to come heal.
    stepRegen(b, 30_000);
    expect(b.regen!.done).toBe(20);
    b.hp = 50;
    stepRegen(b, 35_000);
    expect(b.hp).toBe(60);
    stepRegen(b, 40_000);
    expect(b.hp).toBe(70);
    expect(b.regen).toBeNull();
  });
  it("gives each tick once, in order, whatever the step timing (late or repeated steps)", () => {
    const l = dose(10);
    // A step 7.5 s late gives the 7 due ticks, not more; asking again gives nothing.
    expect(stepRegen(l, 17_500)).toBe(14);
    expect(stepRegen(l, 17_500)).toBe(0);
    expect(stepRegen(l, 17_999)).toBe(0);
    expect(stepRegen(l, 18_000)).toBe(2);
    // A clock going backwards (it never should) gives nothing either.
    expect(stepRegen(l, 12_000)).toBe(0);
    let total = 0;
    for (let ms = 18_000; ms <= 60_000; ms += 17) total += stepRegen(l, ms);
    expect(10 + 14 + 2 + total).toBe(70);
    expect(l.hp).toBe(70);
  });
  it("ends with the player: no healing once down", () => {
    const l = dose(30);
    stepRegen(l, 12_000);
    expect(l.hp).toBe(34);
    expect(stepRegen(l, 20_000, true)).toBe(0);
    expect(l.regen).toBeNull();
    const zero = dose(0);
    expect(stepRegen(zero, 20_000)).toBe(0);
    expect(zero.hp).toBe(0);
  });
  it("reports what is left of it", () => {
    const l = dose(50);
    expect(regenLeftMs(l.regen, 10_000)).toBe(30_000);
    expect(regenLeftMs(l.regen, 25_000)).toBe(15_000);
    expect(regenLeftMs(null, 25_000)).toBe(0);
  });
});

describe("Painkillers in the inventory rules", () => {
  it("is used up only as the use completes, and starts the dose then", () => {
    const l = newLoadout();
    l.hp = 40;
    pickUp(l, { item: "painkillers", qty: 2 });
    expect(canHeal(l, "painkillers")).toBeNull();
    expect(finishHeal(l, "painkillers", 5_000)).toBe(true);
    expect(l.hp).toBe(40);
    expect(l.bag.find((s) => s.item === "painkillers")!.qty).toBe(1);
    expect(l.regen).toEqual({ item: "painkillers", from: 5_000, done: 0 });
  });
  it("one dose at a time; not at full health; not without one; not when down", () => {
    const l = newLoadout();
    l.hp = 40;
    expect(canHeal(l, "painkillers")).toMatch(/No painkillers/);
    pickUp(l, { item: "painkillers", qty: 2 });
    finishHeal(l, "painkillers", 0);
    expect(canHeal(l, "painkillers")).toMatch(/already working/);
    expect(finishHeal(l, "painkillers", 100)).toBe(false);
    expect(l.bag.find((s) => s.item === "painkillers")!.qty).toBe(1);
    // A bandage or a medkit still works beside a dose.
    pickUp(l, { item: "bandage", qty: 1 });
    expect(canHeal(l, "bandage")).toBeNull();
    l.regen = null;
    l.hp = 100;
    expect(canHeal(l, "painkillers")).toBe("Health full");
    l.hp = 0;
    expect(canHeal(l, "painkillers")).toBe("You are down");
  });
  it("is a strict heal act: no client-chosen times, amounts or other fields", () => {
    expect(validateBrAct({ v: 1, type: "br-act", act: "heal", item: "painkillers" })).toEqual({
      act: "heal",
      item: "painkillers",
    });
    for (const extra of [{ until: 0 }, { qty: 3 }, { at: 1 }, { hp: 100 }])
      expect(
        validateBrAct({ v: 1, type: "br-act", act: "heal", item: "painkillers", ...extra }),
      ).toBeNull();
    expect(validateBrAct({ v: 1, type: "br-act", act: "heal", item: "morphine" })).toBeNull();
  });
});

describe("the use's timeline (painkiller-anim.ts)", () => {
  it("draws, opens, lifts to the mouth, tips, lowers, closes and puts away, in order", () => {
    const at = (u: number) => painkillerView(u, 5000, 0.8);
    expect(at(0.05).view.kind).toBe("equip");
    expect(at(0.2).view.kind).toBe("hold");
    expect(at(0.5).mouth).toBe(1);
    expect(at(0.5).tip).toBeGreaterThan(0.9);
    expect(at(0.66).mouth).toBeLessThan(1);
    expect(at(0.8).view.kind).toBe("hold");
    expect(at(0.95).view.kind).toBe("equip");
    // The cap's pull never reaches the throw's wind-up.
    for (let u = 0; u < 1; u += 0.01) {
      const v = at(u).view;
      if (v.kind === "hold") expect(v.t).toBeLessThan(0.8);
    }
    // Others' bottle: at the mouth mid-use, the cap off then, home before and after.
    expect(painkillerHold(0.5).hand[1]).toBeGreaterThan(1.4);
    expect(painkillerHold(0.5).capOff).toBe(true);
    expect(painkillerHold(0.05).capOff).toBe(false);
    expect(painkillerHold(0.95).capOff).toBe(false);
  });
  it("has its sounds in order, inside the use", () => {
    const times = PAINKILLER_CUES.map(([t]) => t);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(times[0]).toBeGreaterThan(0);
    expect(times[times.length - 1]).toBeLessThan(1);
    const s = painkillerSamples(48000);
    for (const [cue, data] of Object.entries(s)) {
      expect(data.length, cue).toBeGreaterThan(2000);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      expect(peak, cue).toBeGreaterThan(0.3);
      expect(peak, cue).toBeLessThanOrEqual(0.6 + 1e-6);
    }
    // The same take every time (a fixed seed).
    expect(painkillerSamples(48000).cap).toEqual(s.cap);
  });
});

// The match: two players on the runway (as tests/br-combat.test.ts).
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v5.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v6.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v5.lc"));
  world = buildIsland(hf, cover, meta, collision).solid;
}, 60_000);

function duel() {
  const state = createBrMatch(meta, 7, (x, z) => hf.heightAt(x, z));
  seatHuman(state, "u1", "One");
  seatHuman(state, "u2", "Two");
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
  for (const s of state.seats) put(s.seat, 300 + s.seat * 6, 25);
  put(0, 400);
  put(1, 420);
  // Nobody else in the way; the circle at its start (no gas on the runway during the test).
  for (const s of state.seats.slice(2)) s.dead = true;
  state.planeAt = t;
  const me = state.seats[0]!;
  me.kit.hp = 30;
  pickUp(me.kit, { item: "painkillers", qty: 3 });
  pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
  return { state, me, yaw: Math.atan2(-ux, -uz) };
}
let t = 1_000_000;
function tick(state: BrMatchState, inp: Partial<BrInput> | null, acts: BrAct[] = []) {
  t += TICK_MS;
  const inputs = new Map<number, BrInput>();
  if (inp) inputs.set(0, { seq: t, forward: 0, strafe: 0, yaw: 0, ...inp });
  stepBrMatch(state, world, meta, inputs, t, TICK_MS, new Map([[0, acts]]));
  return state.combat;
}
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const take: BrAct = { act: "heal", item: "painkillers" };
const count = (s: BrMatchState) =>
  s.seats[0]!.kit.bag.find((b) => b.item === "painkillers")?.qty ?? 0;

describe("Painkillers in a match (server-authoritative)", () => {
  it("takes 5 s, heals nothing during it, then 2 HP a second for 30 s (60 in all)", () => {
    const { state, me } = duel();
    tick(state, {}, [take]);
    const start = t;
    expect(me.hands.heal?.item).toBe("painkillers");
    // A second request while taking them: refused, nothing used.
    const again = tick(state, {}, [take]).find((e) => e.type === "act");
    expect(again && again.type === "act" && again.ok).toBe(false);
    while (t < start + 5000 - TICK_MS) tick(state, {});
    expect(me.kit.hp).toBe(30);
    expect(count(state)).toBe(3);
    tick(state, {});
    tick(state, {});
    expect(me.hands.heal).toBeNull();
    expect(count(state)).toBe(2);
    expect(me.kit.regen).not.toBeNull();
    expect(me.kit.hp).toBe(30);
    for (let i = 0; i < ticks(1000); i++) tick(state, {});
    expect(me.kit.hp).toBe(32);
    for (let i = 0; i < ticks(31_000); i++) tick(state, {});
    expect(me.kit.hp).toBe(90);
    expect(me.kit.regen).toBeNull();
    // One more dose now that the first has ended.
    expect(canHeal(me.kit, "painkillers")).toBeNull();
  });

  it("a second dose is refused while the first works", () => {
    const { state, me } = duel();
    tick(state, {}, [take]);
    for (let i = 0; i < ticks(5200); i++) tick(state, {});
    expect(me.kit.regen).not.toBeNull();
    const r = tick(state, {}, [take]).find((e) => e.type === "act");
    expect(r && r.type === "act" && r.ok).toBe(false);
    expect(me.hands.heal).toBeNull();
    expect(count(state)).toBe(2);
  });

  it.each([
    ["sprinting", { forward: 1, sprint: true }],
    ["jumping", { jump: true }],
    ["firing", { fire: true }],
    ["switching weapons", { slot: 2 as const }],
  ])("stops (and keeps the item) when %s", (_, input) => {
    const { state, me, yaw } = duel();
    tick(state, { yaw }, [take]);
    for (let i = 0; i < ticks(1500); i++) tick(state, { yaw });
    expect(me.hands.heal?.item).toBe("painkillers");
    tick(state, { yaw, ...input });
    expect(me.hands.heal).toBeNull();
    for (let i = 0; i < ticks(6000); i++) tick(state, { yaw });
    expect(count(state)).toBe(3);
    expect(me.kit.regen ?? null).toBeNull();
  });

  it("walking slowly and turning keep it going; X stops it", () => {
    const { state, me, yaw } = duel();
    tick(state, { yaw }, [take]);
    for (let i = 0; i < ticks(2000); i++) tick(state, { yaw: yaw + i * 0.01, forward: 1 });
    expect(me.hands.heal?.item).toBe("painkillers");
    tick(state, { yaw }, [{ act: "cancel" }]);
    expect(me.hands.heal).toBeNull();
    expect(count(state)).toBe(3);
  });

  it("is not stopped by a hit (a bandage is), and a lethal hit still kills", () => {
    const shootAt = (state: BrMatchState, times: number) => {
      const me = state.seats[0]!,
        other = state.seats[1]!;
      if (!other.kit.guns[0]) pickUp(other.kit, { item: "ak47", qty: 1, mag: 30 });
      pickUp(other.kit, { item: "ammo-rifle", qty: 90 });
      const dx = me.body.x - other.body.x,
        dz = me.body.z - other.body.z;
      const yaw = Math.atan2(-dx, -dz);
      const pitch = Math.atan2(me.body.y + 1.2 - (other.body.y + 1.6), Math.hypot(dx, dz));
      const inputs = (fire: boolean) =>
        new Map<number, BrInput>([
          [0, { seq: t, forward: 0, strafe: 0, yaw: 0 }],
          [1, { seq: t, forward: 0, strafe: 0, yaw, pitch, aim: true, fire }],
        ]);
      for (let i = 0; i < 12; i++) {
        t += TICK_MS;
        stepBrMatch(state, world, meta, inputs(false), t, TICK_MS);
      }
      let hits = 0;
      for (let i = 0; i < 13 * times + 10 && hits < times; i++) {
        t += TICK_MS;
        stepBrMatch(state, world, meta, inputs(i % 13 === 0), t, TICK_MS);
        hits += state.combat.filter((e) => e.type === "hit" && e.victim === 0).length;
      }
      return hits;
    };
    const { state, me } = duel();
    me.kit.hp = 100;
    me.kit.hp = 90;
    tick(state, {}, [take]);
    expect(shootAt(state, 1)).toBe(1);
    expect(me.kit.hp).toBeLessThan(90);
    expect(me.hands.heal?.item).toBe("painkillers");
    // The same hit stops a bandage.
    const b = duel();
    b.me.kit.hp = 60;
    pickUp(b.me.kit, { item: "bandage", qty: 5 });
    tick(b.state, {}, [{ act: "heal", item: "bandage" }]);
    expect(b.me.hands.heal?.item).toBe("bandage");
    expect(shootAt(b.state, 1)).toBe(1);
    expect(b.me.hands.heal).toBeNull();
    // Lethal: a dose working never saves a player from a killing hit, and ends with them.
    const c = duel();
    startRegen(c.me.kit, "painkillers", t);
    c.me.kit.hp = 2;
    shootAt(c.state, 1);
    expect(c.me.dead).toBe(true);
    tick(c.state, {});
    expect(c.me.kit.regen ?? null).toBeNull();
  });

  it("shows the bottle to others while taking them (row gear bit 14) and the dose to its owner", () => {
    const { state, me } = duel();
    const gear = () => brFrameRow(state, brViewFrame(state), 0)[11]!;
    expect(gear() & 16384).toBe(0);
    tick(state, {}, [take]);
    expect(kitView(me).heal?.item).toBe("painkillers");
    expect(gear() & 16384).toBe(16384);
    // The worn gear and the laser bits are untouched by it.
    expect(gear() & 63).toBe(0);
    for (let i = 0; i < ticks(5200); i++) tick(state, {});
    expect(gear() & 16384).toBe(0);
    const after = kitView(me);
    expect(after.heal).toBeNull();
    expect(after.regen).toEqual({ item: "painkillers", from: expect.any(Number), done: 0 });
  });

  it("survives a checkpoint and restore (reconnect, server recovery) without replaying ticks", () => {
    const { state, me } = duel();
    tick(state, {}, [take]);
    for (let i = 0; i < ticks(5200 + 10_000); i++) tick(state, {});
    const hpBefore = me.kit.hp;
    const done = me.kit.regen!.done;
    expect(done).toBe(10);
    const restored = restoreBrMatch(
      meta,
      (x, z) => hf.heightAt(x, z),
      JSON.parse(JSON.stringify(checkpointBrMatch(state))),
    );
    const r = restored.seats[0]!;
    expect(r.kit.regen).toEqual(me.kit.regen);
    expect(r.kit.hp).toBe(hpBefore);
    // The same step on both: the same health (no tick given twice or lost).
    t += TICK_MS;
    for (const s of [state, restored])
      stepBrMatch(s, world, meta, new Map(), t, TICK_MS, new Map());
    expect(r.kit.hp).toBe(me.kit.hp);
    expect(r.kit.regen!.done).toBe(me.kit.regen!.done);
  });
});
