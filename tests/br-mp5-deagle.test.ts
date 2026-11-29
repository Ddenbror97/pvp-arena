import { describe, expect, it } from "vitest";
import {
  advanceCombatRecoil,
  recoverCombatRecoil,
  recoveryProfile,
  sprayOffset,
} from "@/lib/fps/combat";
import { BrProjectiles, PoseHistory, fire, newHands, type Fighter } from "@/lib/fps/br/combat";
import { newDropBody } from "@/lib/fps/br/drop";
import {
  dropEquipped,
  equipFromBag,
  newLoadout,
  pickUp,
  selectGun,
  type Loadout,
} from "@/lib/fps/br/inventory";
import { fitsGun, ITEMS, type WeaponDef } from "@/lib/fps/br/items";
import { Heightfield } from "@/lib/fps/br/heightfield";
import { StaticWorld } from "@/lib/fps/br/static-world";
import { validateBrAct } from "@/lib/fps/br/actions";
import type { Player } from "@/lib/fps/protocol";

const W = (id: "ak47" | "m4" | "mp5" | "deagle") => ITEMS[id] as WeaponDef;
const gun = (item: "ak47" | "m4" | "awp" | "mp5" | "deagle", extra = {}) => ({
  item,
  qty: 1,
  mag: (ITEMS[item] as WeaponDef).magazine,
  ...extra,
});

describe("MP5 and Desert Eagle: balance", () => {
  it("scales body damage from the AK by PUBG's ratios, the Deagle last (tiers, 2026-11-25)", () => {
    const rifle = W("ak47").damage.chest;
    // PUBG MP5K 33 / AKM 47 ≈ 0.70 (here 29 / 40).
    expect(W("mp5").damage.chest / rifle).toBeGreaterThan(0.68);
    expect(W("mp5").damage.chest / rifle).toBeLessThan(0.75);
    // The Deagle is the lowest tier: less per hit than the AK, slower, no armour piercing.
    expect(W("deagle").damage.chest).toBeLessThan(rifle);
    expect(W("deagle").armorPierce).toBe(0);
    // A headshot without a helmet leaves a full-health player close to death with any of them.
    for (const id of ["ak47", "m4", "mp5", "deagle"] as const) {
      expect(W(id).damage.head).toBeGreaterThanOrEqual(65);
      expect(W(id).damage.head).toBeLessThan(100);
    }
  });
  it("kills in four MP5 hits (rifles three) a little slower, the Deagle in three, slowest", () => {
    const toKill = (id: "ak47" | "mp5" | "deagle") => Math.ceil(100 / W(id).damage.chest);
    expect(toKill("ak47")).toBe(3);
    expect(toKill("mp5")).toBe(4);
    expect(toKill("deagle")).toBe(3);
    const ttk = (id: "ak47" | "mp5" | "deagle") => (toKill(id) - 1) * W(id).intervalMs;
    // MP5 750 rpm: 240 ms against the rifle's 200 ms; Deagle 267 rpm: 450 ms.
    expect(ttk("mp5")).toBe(240);
    expect(ttk("ak47")).toBe(200);
    expect(ttk("deagle")).toBe(450);
    // The MP5's edge is its hip fire.
    expect(W("mp5").hipSpreadDeg).toBeLessThan(W("ak47").hipSpreadDeg);
    expect(W("deagle").semiAuto).toBe(true);
    expect(W("mp5").semiAuto).toBe(false);
    expect([W("mp5").magazine, W("deagle").magazine]).toEqual([30, 7]);
  });
});

describe("MP5 and Desert Eagle: spray patterns (CS:GO recoil magnitude AK 30, MP5-SD 16, Deagle 48.2)", () => {
  it("climbs the MP5 at 16/30 of the rifle and kicks the Deagle hardest per shot", () => {
    const rifle = sprayOffset("rifle", 10).pitch,
      mp5 = sprayOffset("mp5", 10).pitch;
    expect(mp5 / rifle).toBeCloseTo(16 / 30, 6);
    const kick = (p: "rifle" | "mp5" | "deagle") =>
      sprayOffset(p, 2).pitch - sprayOffset(p, 1).pitch;
    expect(kick("deagle")).toBeGreaterThan(kick("rifle") * 1.4);
    expect(kick("mp5")).toBeLessThan(kick("rifle"));
  });
  it("recovers the Deagle about twice as slowly, so fast taps stack", () => {
    expect(recoveryProfile(1, "deagle").rate).toBeLessThan(recoveryProfile(1, "rifle").rate * 0.5);
    expect(recoveryProfile(1, "deagle").resetMs).toBeGreaterThan(recoveryProfile(1).resetMs * 2);
    const climb = (pattern: "rifle" | "deagle", gapMs: number) => {
      const p = { weapon: "rifle", recoilPattern: pattern, lastShotAt: -1e9 } as Player & {
        recoilPattern: "rifle" | "deagle";
      };
      for (let i = 0; i < 3; i++) {
        recoverCombatRecoil(p, i * gapMs);
        advanceCombatRecoil(p);
        p.lastShotAt = i * gapMs;
      }
      recoverCombatRecoil(p, 3 * gapMs);
      return p.recoilPitch!;
    };
    // Three taps 225 ms apart (its cycle): the Deagle has climbed, a rifle tapped as slowly
    // would have settled.
    expect(climb("deagle", 225)).toBeGreaterThan(0.01);
    expect(climb("rifle", 300)).toBe(0);
  });
});

describe("MP5 and Desert Eagle: the pistol slot", () => {
  it("puts a pistol in its own slot and main guns in slots 1–2", () => {
    const l = newLoadout();
    expect(l.guns).toEqual([null, null, null]);
    expect(pickUp(l, gun("deagle")).ok).toBe(true);
    expect(l.guns[2]?.item).toBe("deagle");
    expect(l.active).toBe(2); // drawn: it was the only gun
    pickUp(l, gun("mp5"));
    pickUp(l, gun("ak47"));
    expect(l.guns.map((g) => g?.item ?? null)).toEqual(["mp5", "ak47", "deagle"]);
    // A third main gun replaces the drawn one; with the pistol drawn, the first main gun.
    const drop = pickUp(l, gun("m4"));
    expect(drop.drops.map((d) => d.item)).toEqual(["mp5"]);
    expect(l.guns.map((g) => g?.item ?? null)).toEqual(["m4", "ak47", "deagle"]);
    // A second pistol swaps for the carried one, which drops with its magazine.
    l.guns[2]!.mag = 3;
    const swap = pickUp(l, gun("deagle"));
    expect(swap.drops).toMatchObject([{ item: "deagle", mag: 3 }]);
    expect(l.guns[2]!.mag).toBe(7);
    expect(selectGun(l, 0)).toBe(true);
    expect(selectGun(l, 2)).toBe(true);
    expect(l.active).toBe(2);
    // Dropping the drawn pistol draws a main gun.
    expect(dropEquipped(l, "gun2").drops).toMatchObject([{ item: "deagle" }]);
    expect(l.active).toBe(0);
    expect(validateBrAct({ v: 1, type: "br-act", act: "dropEquip", slot: "gun2" })).toEqual({
      act: "dropEquip",
      slot: "gun2",
    });
    expect(validateBrAct({ v: 1, type: "br-act", act: "equip", index: 0, target: 2 })).toEqual({
      act: "equip",
      index: 0,
      target: 2,
    });
  });
});

describe("MP5 and Desert Eagle: attachments", () => {
  it("fits the MP5 optics and muzzle devices, and only the red dot and silencer on the Deagle", () => {
    for (const a of ["sight-red", "scope-4x", "scope-6x", "silencer"] as const)
      expect(fitsGun("mp5", a)).toBe(true);
    expect(fitsGun("mp5", "scope-15x")).toBe(false);
    expect(fitsGun("deagle", "sight-red")).toBe(true);
    expect(fitsGun("deagle", "silencer")).toBe(true);
    for (const a of ["scope-4x", "scope-6x", "scope-15x"] as const)
      expect(fitsGun("deagle", a)).toBe(false);
    for (const a of ["compensator", "flash-hider"] as const)
      expect(fitsGun("deagle", a)).toBe(false);
  });
  it("routes a picked-up silencer to the Deagle and leaves incompatible optics in the bag", () => {
    const l: Loadout = newLoadout();
    pickUp(l, gun("deagle"));
    pickUp(l, { item: "silencer", qty: 1 });
    expect(l.guns[2]!.muzzle).toBe("silencer");
    expect(l.bag).toEqual([]);
    // A 4× scope neither.
    pickUp(l, { item: "scope-4x", qty: 1 });
    expect(l.guns[2]!.optic).toBeNull();
    // The red dot does.
    pickUp(l, { item: "sight-red", qty: 1 });
    expect(l.guns[2]!.optic).toBe("sight-red");
    // An MP5 picked up later takes the 4× from the bag; its own silencer can still be fitted.
    pickUp(l, gun("mp5"));
    expect(equipFromBag(l, 0, 2)).toMatchObject({ ok: false });
    expect(equipFromBag(l, 0, 0).ok).toBe(true);
    expect(l.guns[0]!.optic).toBe("scope-4x");
    // A looted Deagle keeps its silencer, but an incompatible optic is stripped.
    const m = newLoadout();
    pickUp(m, gun("deagle", { muzzle: "silencer", optic: "scope-4x" }));
    expect(m.guns[2]).toMatchObject({ optic: null, muzzle: "silencer" });
  });
});

describe("MP5 and Desert Eagle: firing", () => {
  const world = () =>
    new StaticWorld(
      new Heightfield(2, 2, 10000, new Float32Array(4)),
      [],
      { voxel: 1, models: {} },
      null,
      [],
    );
  function shooter(item: "mp5" | "deagle"): Fighter {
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
    pickUp(f.kit, gun(item));
    return f;
  }
  it("sends the Desert Eagle's silenced shot and reduced hearing range", () => {
    const f = shooter("deagle");
    f.kit.guns[2]!.muzzle = "silencer";
    const events = fire(
      f,
      { yaw: 0, pitch: 0, forward: 0, strafe: 0 },
      [f],
      world(),
      new PoseHistory(),
      1000,
      1000,
      () => {},
      undefined,
      new BrProjectiles(),
    );
    expect(events[0]).toMatchObject({ type: "shot", gun: "deagle", silenced: true, hearM: 59 });
  });
  it("fires the MP5 every 80 ms with its own sound key, recoil and slow, draggy round", () => {
    const f = shooter("mp5"),
      pool = new BrProjectiles(),
      history = new PoseHistory();
    let shots = 0;
    for (let now = 1000; now < 1400; now += 20) {
      const e = fire(
        f,
        { yaw: 0, pitch: 0, forward: 0, strafe: 0 },
        [f],
        world(),
        history,
        now,
        now,
        () => {},
        undefined,
        pool,
      );
      if (e.length) {
        shots++;
        expect(e[0]).toMatchObject({ type: "shot", gun: "mp5", hearM: 110 });
      }
    }
    expect(shots).toBe(5); // 1000, 1080, … 1320
    expect(f.hands.recoilPattern).toBe("mp5");
    expect(f.hands.recoilPitch).toBeGreaterThan(0);
  });
});
