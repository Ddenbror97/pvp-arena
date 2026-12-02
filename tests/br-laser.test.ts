import { describe, expect, it } from "vitest";
import { applyBrAct, validateBrAct } from "@/lib/fps/br/actions";
import {
  brSpread,
  BrProjectiles,
  fire,
  newHands,
  PoseHistory,
  type Fighter,
} from "@/lib/fps/br/combat";
import { newDropBody } from "@/lib/fps/br/drop";
import { Heightfield } from "@/lib/fps/br/heightfield";
import {
  dropAll,
  dropEquipped,
  equipFromBag,
  moveEquipped,
  newLoadout,
  pickUp,
  pickUpOnto,
  unequip,
  EQUIP_SLOTS,
} from "@/lib/fps/br/inventory";
import { dropAction, equipTarget, isAttachment } from "@/lib/fps/br/inventory-drop";
import {
  fitsGun,
  ITEMS,
  ITEM_IDS,
  laserHipScale,
  type LaserDef,
  type WeaponDef,
  type WeaponId,
} from "@/lib/fps/br/items";
import { LOOT } from "@/lib/fps/br/loot";
import { LootWorld, lootRow } from "@/lib/fps/br/loot-world";
import { kitView, laserPitch, laserRow } from "@/lib/fps/br/match";
import { BR_ACTIONS } from "@/lib/fps/br/br-settings";
import { StaticWorld } from "@/lib/fps/br/static-world";

/**
 * The Laser Sight (owner, 2026-11-29): an item for every gun, a narrower hip-fire cone on the
 * server while it is switched on, its switch (L), its state in the player row, and the loot.
 */
const GUNS = ITEM_IDS.filter((id) => ITEMS[id].category === "weapon") as WeaponId[];
const LASER = ITEMS.laser as LaserDef;
const emptyWorld = () =>
  new StaticWorld(
    new Heightfield(2, 2, 10000, new Float32Array(4)),
    [],
    { voxel: 1, models: {} },
    null,
    [],
  );
function fighter(gun: WeaponId = "ak47", laser = true): Fighter {
  const f: Fighter = {
    seat: 0,
    body: { ...newDropBody(), x: 0, y: 10, z: 0, grounded: true, phase: "ground" },
    kit: newLoadout(),
    hands: newHands(),
    dead: false,
    kills: 0,
    damage: 0,
    kitVersion: 0,
  };
  pickUp(f.kit, { item: gun, qty: 1, mag: 30, ...(laser ? { laser: "laser" as const } : {}) });
  return f;
}

describe("the Laser Sight item", () => {
  it("is a rare attachment that fits every gun, appended after the earlier items", () => {
    expect(LASER.category).toBe("laser");
    expect(LASER.rarity).toBe("rare");
    // (Painkillers after it, 2026-11-29.)
    expect(ITEM_IDS.indexOf("laser")).toBe(ITEM_IDS.indexOf("scope-15x") + 1);
    for (const g of GUNS) expect(fitsGun(g, "laser"), g).toBe(true);
    expect(isAttachment("laser")).toBe(true);
  });

  it("narrows the hip-fire cone by gun: rifles, MP5, Deagle 25 %, bolt actions 20 %, SPAS 15 %", () => {
    expect(laserHipScale({ item: "ak47", laser: "laser" }, false)).toBe(0.75);
    expect(laserHipScale({ item: "m4", laser: "laser" }, false)).toBe(0.75);
    expect(laserHipScale({ item: "mp5", laser: "laser" }, false)).toBe(0.75);
    expect(laserHipScale({ item: "deagle", laser: "laser" }, false)).toBe(0.75);
    expect(laserHipScale({ item: "awp", laser: "laser" }, false)).toBe(0.8);
    expect(laserHipScale({ item: "hunting", laser: "laser" }, false)).toBe(0.8);
    expect(laserHipScale({ item: "spas12", laser: "laser" }, false)).toBe(0.85);
    // Switched off, or none fitted: nothing.
    expect(laserHipScale({ item: "ak47", laser: "laser" }, true)).toBe(1);
    expect(laserHipScale({ item: "ak47", laser: null }, false)).toBe(1);
    expect(laserHipScale({ item: "ak47" }, false)).toBe(1);
    // Never a wider cone, never more than one bonus (one slot).
    for (const g of GUNS) {
      const k = laserHipScale({ item: g, laser: "laser" }, false);
      expect(k).toBeGreaterThan(0.5);
      expect(k).toBeLessThan(1);
    }
  });
});

describe("the Laser Sight in the inventory", () => {
  it("goes onto the drawn gun, then the next gun without one, then the bag", () => {
    const l = newLoadout();
    pickUp(l, { item: "ak47", qty: 1, mag: 30 });
    pickUp(l, { item: "deagle", qty: 1, mag: 7 });
    expect(pickUp(l, { item: "laser", qty: 1 }).ok).toBe(true);
    expect(l.guns[0]!.laser).toBe("laser");
    pickUp(l, { item: "laser", qty: 1 });
    expect(l.guns[2]!.laser).toBe("laser");
    pickUp(l, { item: "laser", qty: 1 });
    expect(l.bag.map((s) => s.item)).toEqual(["laser"]);
  });

  it("equips from the bag, moves between guns, unequips and drops", () => {
    const l = newLoadout();
    pickUp(l, { item: "ak47", qty: 1, mag: 30 });
    pickUp(l, { item: "m4", qty: 1, mag: 30 });
    l.bag.push({ item: "laser", qty: 1 });
    expect(equipFromBag(l, 0, 1).ok).toBe(true);
    expect(l.guns[1]!.laser).toBe("laser");
    expect(l.bag).toEqual([]);
    expect(EQUIP_SLOTS).toContain("laser0");
    expect(moveEquipped(l, "laser1", "laser0").ok).toBe(true);
    expect([l.guns[0]!.laser, l.guns[1]!.laser ?? null]).toEqual(["laser", null]);
    // Only between laser slots.
    expect(moveEquipped(l, "laser0", "muzzle1").ok).toBe(false);
    expect(unequip(l, "laser0").ok).toBe(true);
    expect(l.guns[0]!.laser).toBeNull();
    expect(l.bag.map((s) => s.item)).toEqual(["laser"]);
    equipFromBag(l, 0, 0);
    const out = dropEquipped(l, "laser0");
    expect(out.drops).toEqual([{ item: "laser", qty: 1 }]);
    expect(dropEquipped(l, "laser0").ok).toBe(false);
  });

  it("stays on a gun dropped and picked up again, and comes off a dead player's", () => {
    const l = newLoadout();
    pickUp(l, { item: "awp", qty: 1, mag: 5, laser: "laser" });
    expect(l.guns[0]!.laser).toBe("laser");
    const drop = dropEquipped(l, "gun0").drops[0]!;
    expect(drop.laser).toBe("laser");
    const m = newLoadout();
    pickUp(m, drop);
    expect(m.guns[0]!.laser).toBe("laser");
    // Killed, the laser comes off and lies by itself beside the bare AWP.
    const dead = dropAll(m);
    expect(dead.find((d) => d.item === "awp")!.laser).toBeFalsy();
    expect(dead.filter((d) => d.item === "laser")).toEqual([{ item: "laser", qty: 1 }]);
  });

  it("drags onto a gun card's laser tile, or anywhere on its card", () => {
    const l = newLoadout();
    pickUp(l, { item: "ak47", qty: 1, mag: 30 });
    l.bag.push({ item: "laser", qty: 1 });
    const kit = { ...kitViewOf(l) };
    expect(equipTarget(kit, "laser", "laser0")).toBe(0);
    expect(equipTarget(kit, "laser", "gun0")).toBe(0);
    expect(equipTarget(kit, "laser", "helmet")).toBeNull();
    expect(dropAction(kit, [], { kind: "bag", index: 0 }, "laser0")).toEqual({
      act: "equip",
      index: 0,
      target: 0,
    });
    expect(pickUpOnto(l, { item: "laser", qty: 1 }, 0).ok).toBe(true);
    expect(l.guns[0]!.laser).toBe("laser");
  });

  it("travels in the loot row's twelfth field", () => {
    const w = new LootWorld();
    const i = w.add(
      { item: "m4", qty: 1, mag: 30, optic: null, muzzle: null, laser: "laser" },
      1,
      2,
      3,
    );
    const row = lootRow(i);
    // (a thirteenth field, the weapon skin code, follows: weapon-skins.ts)
    expect(row.length).toBe(13);
    expect(row[12]).toBe(0);
    expect(ITEM_IDS[row[11]]).toBe("laser");
    expect(lootRow(w.add({ item: "laser", qty: 1 }, 0, 0, 0))[11]).toBe(-1);
  });
});

/** The owner's kit view from a bare loadout (the parts the drag rules read). */
function kitViewOf(l: ReturnType<typeof newLoadout>) {
  const f = fighter();
  f.kit = l;
  return kitView({
    ...f,
    kills: 0,
    dead: false,
  } as unknown as Parameters<typeof kitView>[0]);
}

describe("the Laser Sight on the server's aim", () => {
  it("narrows the hip-fire cone only; aimed fire, moving, jumping and spraying as before", () => {
    const d = ITEMS.ak47 as WeaponDef;
    const f = fighter("ak47");
    const input = { yaw: 0, pitch: 0, forward: 0, strafe: 0 };
    const deg = (r: number) => (r * 180) / Math.PI;
    const k = laserHipScale(f.kit.guns[0]!, false);
    f.hands.aimSince = 0;
    expect(deg(brSpread(d, f.hands, f.body, input, 1000, k))).toBeCloseTo(0.9, 6);
    expect(deg(brSpread(d, f.hands, f.body, input, 1000))).toBeCloseTo(1.2, 6);
    // Aimed and settled: the gun's own ADS cone, laser or not.
    f.hands.aimSince = 1000;
    expect(brSpread(d, f.hands, f.body, input, 1000 + d.adsSettleMs, k)).toBeCloseTo(
      brSpread(d, f.hands, f.body, input, 1000 + d.adsSettleMs),
      9,
    );
    // Moving still widens it by the same factor.
    f.hands.aimSince = 0;
    const still = brSpread(d, f.hands, f.body, input, 1000, k);
    const run = brSpread(d, f.hands, f.body, { ...input, forward: 1 }, 1000, k);
    expect(run / still).toBeCloseTo(2.5, 6);
  });

  /**
   * The controlled shooting test (claude/laser-sight-2026-11-29.md): 600 first shots from the
   * hip, standing, for each gun, with and without the laser, through the server's own fire();
   * the angle between each shot and the aim. Recoil, damage and the bullet's speed are the
   * gun's own either way.
   */
  it.each(["ak47", "mp5", "deagle", "awp", "spas12"] as const)(
    "measured on %s: the hip-fire error drops by the configured share, nothing else changes",
    (gun) => {
      const errors = (laser: boolean, off = false) => {
        const f = fighter(gun, laser);
        f.kit.laserOff = off;
        const pool = new BrProjectiles();
        const out: number[] = [];
        const shots: Array<{ speed: number; hear: number }> = [];
        for (let i = 0; i < 600; i++) {
          f.hands = newHands();
          f.kit.guns[f.kit.active]!.mag = 5;
          const ev = fire(
            f,
            { yaw: 0, pitch: 0, forward: 0, strafe: 0 },
            [f],
            emptyWorld(),
            new PoseHistory(),
            10_000 + i * 997,
            i + 1,
            () => {},
            undefined,
            pool,
          );
          pool.clear();
          const shot = ev.find((e) => e.type === "shot");
          if (!shot || shot.type !== "shot") throw new Error("no shot");
          const [x, y, z] = shot.dir;
          out.push(Math.acos(Math.max(-1, Math.min(1, -z / Math.hypot(x, y, z)))));
          shots.push({ speed: 0, hear: shot.hearM });
        }
        const mean = out.reduce((a, b) => a + b, 0) / out.length;
        return { mean, max: Math.max(...out), hear: shots[0]!.hear };
      };
      const bare = errors(false),
        on = errors(true),
        off = errors(true, true);
      const k = laserHipScale({ item: gun, laser: "laser" }, false);
      const deg = (r: number) => +((r * 180) / Math.PI).toFixed(3);
      console.log(
        `laser ${gun}: hip error mean ${deg(bare.mean)}° → ${deg(on.mean)}° (max ${deg(bare.max)}° → ${deg(on.max)}°), scale ${k}`,
      );
      // The shots' directions come from the same hash: the error scales by k (rounding aside).
      expect(on.mean / bare.mean).toBeGreaterThan(k - 0.03);
      expect(on.mean / bare.mean).toBeLessThan(k + 0.03);
      expect(on.max).toBeLessThan(bare.max);
      // Switched off: no bonus at all.
      expect(off.mean).toBeCloseTo(bare.mean, 9);
      // Heard as far as before (no stealth or noise change).
      expect(on.hear).toBe(bare.hear);
    },
  );
});

describe("switching the Laser Sight (L)", () => {
  const act = (f: Fighter, raw: unknown) => {
    const a = validateBrAct(raw);
    if (!a) return null;
    return applyBrAct(f, a, new LootWorld(), emptyWorld(), 1000);
  };
  it("is a strict act with no fields", () => {
    expect(validateBrAct({ v: 1, type: "br-act", act: "laser" })).toEqual({ act: "laser" });
    expect(validateBrAct({ v: 1, type: "br-act", act: "laser", on: true })).toBeNull();
    expect(validateBrAct({ v: 1, type: "br-act", act: "laser", item: "laser" })).toBeNull();
  });
  it("flips one switch for every laser carried, and only with one fitted", () => {
    const f = fighter("ak47");
    expect(act(f, { v: 1, type: "br-act", act: "laser" })?.ok).toBe(true);
    expect(f.kit.laserOff).toBe(true);
    expect(laserHipScale(f.kit.guns[0]!, !!f.kit.laserOff)).toBe(1);
    act(f, { v: 1, type: "br-act", act: "laser" });
    expect(f.kit.laserOff).toBe(false);
    const bare = fighter("ak47", false);
    const r = act(bare, { v: 1, type: "br-act", act: "laser" });
    expect(r?.ok).toBe(false);
    expect(bare.kit.laserOff).toBeUndefined();
    bare.dead = true;
    expect(act(bare, { v: 1, type: "br-act", act: "laser" })?.ok).toBe(false);
  });
  it("is unbound from nothing else: L, its own action", () => {
    expect(BR_ACTIONS.laser.key).toBe("KeyL");
    const keys = Object.values(BR_ACTIONS).map((a) => a.key);
    expect(keys.filter((k) => k === "KeyL")).toHaveLength(1);
  });
  it("loses the bonus with the laser taken off", () => {
    const f = fighter("ak47");
    expect(laserHipScale(f.kit.guns[0]!, false)).toBe(0.75);
    unequip(f.kit, "laser0");
    expect(laserHipScale(f.kit.guns[0]!, false)).toBe(1);
  });
});

describe("the Laser Sight in the player row", () => {
  const seat = (patch: Partial<Fighter> & { pitch?: number; vehicle?: number | null } = {}) => {
    const f = fighter("ak47");
    return { ...f, pitch: 0, vehicle: null, ...patch } as Fighter & {
      pitch: number;
      vehicle: number | null;
    };
  };
  it("is 0 without a laser, 1 with its beam off, 2 + the pitch with it on", () => {
    expect(laserRow({ ...seat(), kit: fighter("ak47", false).kit })).toBe(0);
    const s = seat({ pitch: 0.3 });
    const code = laserRow(s);
    expect(code).toBeGreaterThanOrEqual(2);
    expect(laserPitch(code)).toBeCloseTo(0.3, 1);
    expect(Math.abs(laserPitch(code)! - 0.3)).toBeLessThan(0.013);
    expect(laserPitch(1)).toBeNull();
    // Fits the gear field above its six bits (row codes stay small integers).
    expect(laserRow(seat({ pitch: 9 }))).toBe(2 + 126);
    expect(laserRow(seat({ pitch: -9 }))).toBe(2);
  });
  it("turns the beam off with the switch, healing, a vehicle, a rope or the water", () => {
    const off = seat();
    off.kit.laserOff = true;
    expect(laserRow(off)).toBe(1);
    const healing = seat();
    healing.hands.heal = { item: "bandage", until: 9e9 } as unknown as Fighter["hands"]["heal"];
    expect(laserRow(healing)).toBe(1);
    expect(laserRow(seat({ vehicle: 3 }))).toBe(1);
    for (const phase of ["swim", "rappel", "zip", "ladder", "parachute"] as const) {
      const s = seat();
      s.body.phase = phase;
      expect(laserRow(s), phase).toBe(1);
    }
    const dead = seat();
    dead.dead = true;
    expect(laserRow(dead)).toBe(0);
  });
});

describe("the Laser Sight in the loot", () => {
  it("has its own category, weighted like a rare find, more in military sites", () => {
    for (const c of Object.values(LOOT.categories)) expect(c.laser).toBeGreaterThan(0);
    expect(LOOT.categories.military.laser).toBeGreaterThan(LOOT.categories.residential.laser);
    // Rarer than the uncommon Extended Magazine's category, in every kind of place.
    for (const c of Object.values(LOOT.categories)) expect(c.laser).toBeLessThan(c.magazine);
  });
});
