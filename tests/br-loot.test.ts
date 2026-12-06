import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { inVoid } from "@/lib/fps/br/mine";
import { applyBrDamage, type Armour } from "@/lib/fps/br/armor";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import {
  capacity,
  countOf,
  dropAll,
  dropEquipped,
  equipFromBag,
  finishHeal,
  finishReload,
  newLoadout,
  pickUp,
  canHeal,
} from "@/lib/fps/br/inventory";
import { ITEMS, ITEM_IDS } from "@/lib/fps/br/items";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { Placement } from "@/lib/fps/br/layout";
import {
  LOOT,
  lootClassOf,
  lootSummary,
  rollLoot,
  warmedLootCollision,
  type WorldItem,
} from "@/lib/fps/br/loot";
import { modelSpots } from "@/lib/fps/br/loot-spots";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let world: StaticWorld, layout: Placement[], a: WorldItem[], rollMs: number;
beforeAll(async () => {
  const hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  ({ layout, solid: world } = buildIsland(hf, cover, meta, collision));
  const t = performance.now();
  a = rollLoot(1234, layout, collision, world, meta);
  rollMs = performance.now() - t;
}, 60_000);

describe("loot placement", () => {
  it("rolls identical seeded loot with only the server's warmed room geometry", () => {
    const reduced = warmedLootCollision(layout, collision);
    expect(Object.keys(reduced.models).length).toBeLessThan(Object.keys(collision.models).length);
    expect(rollLoot(1234, layout, reduced, world, meta)).toEqual(a);
  });
  it("keeps the Tactical Tablet rare in the open world", () => {
    expect(LOOT.caps.tablet).toBeLessThanOrEqual(2);
    const counts = [1234, 7, 99, 4242].map(
      (seed) =>
        (seed === 1234 ? a : rollLoot(seed, layout, collision, world, meta)).filter(
          (i) => i.item === "tablet",
        ).length,
    );
    console.log("tablets per match", counts);
    for (const n of counts) expect(n).toBeLessThanOrEqual(LOOT.caps.tablet);
  }, 60_000);
  it("spawns the MP5 and Desert Eagle with their own ammunition across the island", () => {
    const n = (id: string) => a.filter((i) => i.item === id).length;
    const counts = Object.fromEntries(
      ["ak47", "mp5", "deagle", "ammo-rifle", "ammo-9mm", "ammo-50ae"].map((id) => [id, n(id)]),
    );
    console.log("guns and ammo per match", JSON.stringify(counts));
    expect(counts["mp5"]).toBeGreaterThan(20);
    expect(counts["deagle"]).toBeGreaterThan(20);
    // Every gun is laid with its rounds, and the boxes also turn up on their own.
    expect(counts["ammo-9mm"]).toBeGreaterThan(counts["mp5"]!);
    expect(counts["ammo-50ae"]).toBeGreaterThan(counts["deagle"]!);
  }, 60_000);
  it("fills the new locations' buildings (fort, ruins, works, village, quay)", () => {
    // Items within a placement's footprint, by its location (owner, 2026-11-22: "add loot to
    // new locations, like fort, forgotten ruins, all new locations dont have any loot in them").
    const at = (poi: string, models: (m: string) => boolean) => {
      const own = layout.filter((p) => p.poi === poi && models(p.model));
      return a.filter((i) => own.some((p) => Math.hypot(i.x - p.x, i.z - p.z) < 45)).length;
    };
    const counts = {
      fort: at("old-fortress", (m) => m.startsWith("fort-")),
      ruins: at("forgotten-ruins", (m) => m.startsWith("ruin-")),
      works: at("east-works", (m) => m.startsWith("ew-")),
      village: at("island-village", (m) => m.startsWith("cottage-") || m === "village-inn"),
    };
    console.log("new locations' loot", JSON.stringify(counts));
    expect(counts.fort).toBeGreaterThan(80);
    expect(counts.ruins).toBeGreaterThan(120);
    expect(counts.works).toBeGreaterThan(60);
    expect(counts.village).toBeGreaterThan(60);
    for (const m of [
      "fort-keep",
      "fort-tower-round",
      "fort-gatehouse",
      "fort-wall-42",
      "ruin-pyramid",
      "ruin-great-temple",
      "ew-turbine-hall",
      "cottage-stone",
    ])
      expect(lootClassOf(m), m).not.toBeNull();
  }, 60_000);
  it("fills the map with real items and stays within the caps", () => {
    const s = lootSummary(a);
    console.log("loot", JSON.stringify(s), "roll ms", rollMs.toFixed(0));
    expect(s.total).toBeGreaterThan(2500);
    // Iron Peaks' sniper caches add their AWPs on top of the cap (loot.ts perchCaches).
    for (const [id, cap] of Object.entries(LOOT.caps))
      expect(s.byItem[id as keyof typeof s.byItem] ?? 0).toBeLessThanOrEqual(
        cap + (id === "awp" ? LOOT.perchAwps : 0),
      );
    // Rarer tiers are rarer.
    expect(s.byRarity.common).toBeGreaterThan(s.byRarity.rare);
    expect(s.byRarity.rare).toBeGreaterThan(s.byRarity.epic);
    // Everything appears, except the rare Tactical Tablet (some matches have none in the open)
    // and the 15× scope (only in airdrop crates).
    for (const id of ITEM_IDS)
      if (id !== "tablet" && id !== "scope-15x") expect(s.byItem[id] ?? 0, id).toBeGreaterThan(0);
    expect(s.byItem["scope-15x"] ?? 0).toBe(0);
    // The Laser Sight (owner, 2026-11-29: "rare but not super rare"): about as many as 4×
    // scopes, then twice that (2026-12-01: "increase laser sights across the map").
    expect(s.byItem.laser ?? 0).toBeGreaterThan(400);
    expect(s.byItem.laser ?? 0).toBeLessThan(900);
  });

  it("puts a sniper cache on Iron Peaks' summits: three AWPs and scopes or rounds", () => {
    const perches = meta.perches ?? [];
    expect(perches.length).toBeGreaterThanOrEqual(5);
    for (const seed of [1234, 7, 99]) {
      const items = seed === 1234 ? a : rollLoot(seed, layout, collision, world, meta);
      const near = (p: { x: number; z: number }) =>
        items.filter((i) => Math.hypot(i.x - p.x, i.z - p.z) < 9).map((i) => i.item);
      const awps = perches.filter((p) => near(p).includes("awp")).length;
      // The caches' AWPs, plus any a summit tower rolls itself.
      expect(awps).toBeGreaterThanOrEqual(LOOT.perchAwps);
      for (const p of perches)
        expect(near(p).some((i) => /^(awp|scope-|ammo-sniper)/.test(i))).toBe(true);
    }
  });

  it("changes every match but is the same for the same seed", () => {
    const again = rollLoot(1234, layout, collision, world, meta);
    expect(again).toEqual(a);
    const other = rollLoot(99, layout, collision, world, meta);
    const key = (i: WorldItem) => `${i.x},${i.z}:${i.item}`;
    const set = new Set(a.map(key));
    const same = other.filter((i) => set.has(key(i))).length;
    expect(same / other.length).toBeLessThan(0.25);
  });

  it("lies on a floor, never inside walls or under the terrain", () => {
    for (const i of a) {
      // Under the terrain only in Iron Peak Mines (on its floors, mine.ts).
      if (!world.mine || !inVoid(world.mine, i.x, i.y + 0.3, i.z))
        expect(i.y).toBeGreaterThanOrEqual(world.hf.heightAt(i.x, i.z) - 0.05);
      expect(world.blocked(i.x, i.y + 0.05, i.z, 0.4, 0.15)).toBe(false);
      expect(world.supportAt(i.x, i.z, 0.15, i.y + 0.01)).toBeCloseTo(i.y, 1);
      // Its own middle on the floor too, not hanging over an edge (2026-11-28).
      expect(
        i.y - world.supportAt(i.x, i.z, 0.05, i.y + 0.05),
        `${i.item} ${i.x} ${i.z}`,
      ).toBeLessThanOrEqual(0.08);
    }
  });

  it("spreads a tall building's spots over its storeys and finds its walkable roof top", () => {
    // A four-storey flat block of the rebuilt towns: spots on every storey, more than the
    // single-storey cap, and a roof top under open sky reached by its stairs.
    const model = "mh-block-flats";
    const base = modelSpots(collision, model, "indoor", LOOT.spacing, 14);
    const tall = modelSpots(collision, model, "indoor", LOOT.spacing, 14, LOOT.upperPerStorey);
    expect(tall.length).toBeGreaterThan(base.length);
    const storeys = new Set(tall.map((s) => Math.floor((s.y + 0.5) / 2.6)));
    expect(storeys.size).toBeGreaterThanOrEqual(3);
    const roofs = modelSpots(collision, model, "roof", LOOT.spacing, 2);
    expect(roofs.length).toBeGreaterThan(0);
    for (const r of roofs) expect(r.y).toBeGreaterThan(2);
    // Over the island, a real share of the loot on roof tops (open sky over it, 2 m up).
    const roof = a.filter(
      (i) =>
        i.y - world.hf.heightAt(i.x, i.z) > 2 && !world.raycast(i.x, i.y + 0.3, i.z, 0, 1, 0, 30),
    );
    expect(roof.length).toBeGreaterThan(400);
  });

  it("gives the old roadside buildings loot (motels, showroom, gas, car wash)", () => {
    // (The burger joint stood only on La Shopping's plaza block, which took its place,
    // 2026-11-29.)
    const ids = ["roadside-motel", "car-showroom", "roadside-gas", "car-wash"];
    for (const id of ids) {
      expect(lootClassOf(id), id).not.toBeNull();
      const p = layout.find((q) => q.model === id)!;
      // That building alone (Iron Peaks' perch caches, rolled with any layout, stay out).
      const own = rollLoot(1234, [p], collision, world, meta).filter(
        (i) => Math.hypot(i.x - p.x, i.z - p.z) < 40 && Math.abs(i.y - p.y) < 12,
      );
      expect(own.length, id).toBeGreaterThanOrEqual(LOOT.minimumPerBuilding);
    }
  });

  it("puts more loot in towns than in a single house, and better loot at the military base", () => {
    const near = (poi: string) => {
      const ps = layout.filter((p) => p.poi === poi && lootClassOf(p.model));
      return a.filter((i) => ps.some((p) => Math.hypot(p.x - i.x, p.z - i.z) < 40));
    };
    const base = near("southern-military-base"),
      town = near("northstar-town");
    expect(town.length).toBeGreaterThan(40);
    // Globally capped epic items can be exhausted before this location is rolled.
    // Compare the high-tier share, rather than one seed's single rarest capped item.
    const highTier = (xs: WorldItem[]) =>
      xs.filter((i) => ["rare", "epic"].includes(ITEMS[i.item].rarity)).length / xs.length;
    expect(highTier(base)).toBeGreaterThan(highTier(town));
  });

  it("finds indoor floors in houses and the superstore", () => {
    expect(modelSpots(collision, "house", "indoor", LOOT.spacing, 4).length).toBeGreaterThan(0);
    expect(modelSpots(collision, "superstore", "indoor", LOOT.spacing, 26).length).toBeGreaterThan(
      10,
    );
  });
});

describe("armour", () => {
  const ak = ITEMS.ak47,
    awp = ITEMS.awp;
  const naked = (): Armour => ({ helmet: null, vest: null, plates: [null, null, null] });
  it("does nothing when nothing is worn and never covers the legs", () => {
    expect(applyBrDamage(naked(), ak, "chest").damage).toBe(40);
    const full: Armour = {
      helmet: { item: "helmet-3", durability: 230 },
      vest: { item: "vest-3", durability: 200 },
      plates: [{ item: "plate", durability: 25 }, null, null],
    };
    expect(applyBrDamage(full, ak, "legs").damage).toBe(26);
  });
  it("adds 5 % per intact plate under the cap and wears the first plate only", () => {
    const arm: Armour = {
      helmet: null,
      vest: { item: "vest-3", durability: 200 },
      plates: [
        { item: "plate", durability: 25 },
        { item: "plate", durability: 25 },
        { item: "plate", durability: 25 },
      ],
    };
    const r = applyBrDamage(arm, ak, "chest");
    expect(r.damage).toBe(20); // 35 % + 3 × 5 % = the 50 % cap
    expect(arm.plates[0]!.durability).toBeLessThan(25);
    expect(arm.plates[1]!.durability).toBe(25);
    expect(arm.plates[2]!.durability).toBe(25);
    const one: Armour = {
      helmet: null,
      vest: { item: "vest-1", durability: 100 },
      plates: [null, { item: "plate", durability: 25 }, null],
    };
    expect(applyBrDamage(one, ak, "chest").damage).toBe(Math.round(40 * (1 - 0.2 - 0.05)));
  });
  it("uses plates up one by one, so spares from the bag matter", () => {
    const arm: Armour = {
      helmet: null,
      vest: { item: "vest-2", durability: 9999 },
      plates: [
        { item: "plate", durability: 25 },
        { item: "plate", durability: 25 },
        { item: "plate", durability: 25 },
      ],
    };
    const broke: string[] = [];
    let hits = 0;
    while (arm.plates.some(Boolean) && hits < 100) {
      broke.push(...applyBrDamage(arm, ak, "chest").broke);
      hits++;
    }
    expect(broke).toEqual(["plate1", "plate2", "plate3"]);
    // Three fitted plates: the first goes after about five rifle hits.
    expect(hits).toBeGreaterThan(15);
    expect(hits).toBeLessThan(40);
  });
  it("lets plates protect without a vest too (owner, 2026-11-14)", () => {
    const arm: Armour = {
      helmet: null,
      vest: null,
      plates: [{ item: "plate", durability: 25 }, null, null],
    };
    expect(applyBrDamage(arm, ak, "chest").damage).toBeLessThan(40);
    expect(arm.plates[0]!.durability).toBeLessThan(25);
  });
  it("makes each armour level count: AK shots to kill (2026-11-25 balance)", () => {
    const shots = (zone: "chest" | "head", arm: Armour) => {
      let hp = 100,
        n = 0;
      for (; hp > 0; n++) hp -= applyBrDamage(arm, ak, zone).damage;
      return n;
    };
    const w = (item: string, durability: number) => ({ item, durability }) as never;
    const vest = (lv: number, plates: number) => ({
      helmet: null,
      vest: w(`vest-${lv}`, 999),
      plates: [0, 1, 2].map((i) => (i < plates ? w("plate", 999) : null)) as Armour["plates"],
    });
    expect(shots("chest", naked())).toBe(3);
    expect([1, 2, 3].map((lv) => shots("chest", vest(lv, 0)))).toEqual([4, 4, 4]);
    expect([0, 1, 2, 3].map((n) => shots("chest", vest(1, n)))).toEqual([4, 4, 4, 4]);
    expect([0, 1, 2, 3].map((n) => shots("chest", vest(3, n)))).toEqual([4, 5, 5, 5]);
    const helmet = (lv: number) => ({ ...naked(), helmet: w(`helmet-${lv}`, 999) });
    expect([0, 1, 2, 3].map((lv) => shots("head", lv ? helmet(lv) : naked()))).toEqual([
      2, 2, 2, 3,
    ]);
  });
  it("breaks pieces at zero and stops protecting", () => {
    const arm: Armour = {
      helmet: { item: "helmet-1", durability: 5 },
      vest: null,
      plates: [null, null, null],
    };
    const r = applyBrDamage(arm, ak, "head");
    expect(r.broke).toEqual(["helmet"]);
    expect(arm.helmet).toBeNull();
    expect(r.damage).toBe(92 - 5);
    expect(applyBrDamage(arm, ak, "head").damage).toBe(92);
  });
  it("lets the AWP through half the armour", () => {
    const arm: Armour = {
      helmet: null,
      vest: { item: "vest-3", durability: 200 },
      plates: [null, null, null],
    };
    expect(applyBrDamage(arm, awp, "chest").damage).toBe(Math.round(105 - 105 * 0.35 * 0.5));
  });
});

describe("inventory", () => {
  it("picks up weapons into empty slots, then swaps the active one and drops it", () => {
    const l = newLoadout();
    expect(pickUp(l, { item: "ak47", qty: 1, mag: 30 }).ok).toBe(true);
    expect(pickUp(l, { item: "m4", qty: 1, mag: 30 }).ok).toBe(true);
    expect(l.active).toBe(0);
    const r = pickUp(l, { item: "awp", qty: 1, mag: 5 });
    expect(r.drops).toEqual([{ item: "ak47", qty: 1, mag: 30, optic: null, muzzle: null }]);
    expect(l.guns[0]!.item).toBe("awp");
  });
  it("stacks to the backpack's capacity and leaves the rest on the ground", () => {
    const l = newLoadout();
    expect(capacity(l)).toBe(6);
    for (let i = 0; i < 6; i++) pickUp(l, { item: "ammo-rifle", qty: 90 });
    const r = pickUp(l, { item: "ammo-rifle", qty: 30 });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("Inventory full");
    pickUp(l, { item: "backpack-2", qty: 1 });
    expect(capacity(l)).toBe(14);
    expect(pickUp(l, { item: "bandage", qty: 5 }).ok).toBe(true);
    // A smaller backpack is refused; dropping it with a full bag is refused (nothing lost).
    expect(pickUp(l, { item: "backpack-1", qty: 1 }).ok).toBe(false);
    expect(dropEquipped(l, "backpack").ok).toBe(false);
  });
  it("wears better armour and drops the old piece; spares go to the bag", () => {
    const l = newLoadout();
    pickUp(l, { item: "helmet-1", qty: 1, durability: 80 });
    const r = pickUp(l, { item: "helmet-3", qty: 1, durability: 230 });
    expect(r.drops[0]!.item).toBe("helmet-1");
    pickUp(l, { item: "helmet-2", qty: 1, durability: 150 });
    expect(l.bag[0]!.item).toBe("helmet-2");
  });
  it("fits the first three plates looted straight into the slots, vest or not; spares to the bag", () => {
    // Owner, 2026-11-14: "when looting plates the first 3 should automaticly be puted there, rest
    // in bag".
    const l = newLoadout();
    for (let i = 0; i < 4; i++) pickUp(l, { item: "plate", qty: 1, durability: 25 });
    expect(l.armour.vest).toBeNull();
    expect(l.armour.plates.filter(Boolean).length).toBe(3);
    expect(l.bag).toEqual([{ item: "plate", qty: 1, durability: 25 }]);
    // A spare fits from the bag into a slot freed by a broken plate, still without a vest.
    l.armour.plates[1] = null;
    expect(equipFromBag(l, 0, 1).ok).toBe(true);
    expect(l.armour.plates[1]!.item).toBe("plate");
    expect(l.bag).toEqual([]);
  });
  it("holds three plates, keeps spares in the bag and swaps a worn plate for a fresh one", () => {
    const l = newLoadout();
    pickUp(l, { item: "vest-1", qty: 1, durability: 100 });
    for (let i = 0; i < 3; i++) pickUp(l, { item: "plate", qty: 1, durability: 5 });
    pickUp(l, { item: "plate", qty: 1, durability: 25 });
    expect(l.armour.plates.filter(Boolean).length).toBe(3);
    expect(l.bag[0]).toEqual({ item: "plate", qty: 1, durability: 25 });
    expect(equipFromBag(l, 0, 0).ok).toBe(true);
    expect(l.armour.plates[0]).toEqual({ item: "plate", durability: 25 });
    expect(l.bag[0]).toEqual({ item: "plate", qty: 1, durability: 5 });
  });
  it("fits every optic and muzzle on every gun", () => {
    for (const gun of ["ak47", "m4", "awp"] as const)
      for (const att of ITEM_IDS.filter((id) => ["optic", "muzzle"].includes(ITEMS[id].category))) {
        const l = newLoadout();
        pickUp(l, { item: gun, qty: 1, mag: 1 });
        expect(pickUp(l, { item: att, qty: 1 }).ok).toBe(true);
        const g = l.guns[0]!;
        expect(g.optic === att || g.muzzle === att).toBe(true);
      }
  });
  it("reloads from the bag and heals within the limits", () => {
    const l = newLoadout();
    pickUp(l, { item: "ak47", qty: 1, mag: 0 });
    pickUp(l, { item: "ammo-rifle", qty: 12 });
    expect(finishReload(l, l.guns[0]!)).toBe(12);
    expect(countOf(l, "ammo-rifle")).toBe(0);
    pickUp(l, { item: "bandage", qty: 5 });
    expect(canHeal(l, "bandage")).toMatch(/up to 75/);
    l.hp = 70;
    expect(finishHeal(l, "bandage")).toBe(true);
    expect(l.hp).toBe(75);
    expect(countOf(l, "bandage")).toBe(4);
  });
  it("drops everything on elimination, the attachments off the guns as items of their own", () => {
    const l = newLoadout();
    pickUp(l, { item: "m4", qty: 1, mag: 30 });
    pickUp(l, { item: "scope-4x", qty: 1 });
    pickUp(l, { item: "silencer", qty: 1 });
    pickUp(l, { item: "laser", qty: 1 });
    pickUp(l, { item: "vest-2", qty: 1, durability: 99 });
    pickUp(l, { item: "medkit", qty: 1 });
    expect(l.guns[0]).toMatchObject({ optic: "scope-4x", muzzle: "silencer", laser: "laser" });
    const drops = dropAll(l);
    expect(drops).toEqual([
      { item: "scope-4x", qty: 1 },
      { item: "silencer", qty: 1 },
      { item: "laser", qty: 1 },
      { item: "m4", qty: 1, mag: 30, optic: null, muzzle: null },
      { item: "vest-2", qty: 1, durability: 99 },
      { item: "medkit", qty: 1 },
    ]);
  });
});
