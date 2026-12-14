import { describe, expect, it } from "vitest";
import { carriedFits, carriedRow, carriedSkins } from "../src/lib/fps/br/match";
import { newLoadout, pickUp } from "../src/lib/fps/br/inventory";
import { itemCode, itemFromCode } from "../src/lib/fps/br/loot-world";

/** What the client reads back (br-arena carriedFor): [right of the pack, left of it]. */
const worn = (code: number) =>
  [code & 255, (code >> 8) & 255].map((c) => (c > 0 ? itemFromCode(c - 1) : null));

describe("guns worn on the back (player row index 12)", () => {
  it("carries the main gun not in hand, on its own slot's side", () => {
    const kit = newLoadout();
    pickUp(kit, { item: "awp", qty: 1, mag: 5 });
    pickUp(kit, { item: "spas12", qty: 1, mag: 8 });
    expect(kit.guns[0]?.item).toBe("awp");
    expect(kit.guns[1]?.item).toBe("spas12");
    kit.active = 0;
    expect(worn(carriedRow(kit))).toEqual([null, "spas12"]);
    kit.active = 1;
    expect(worn(carriedRow(kit))).toEqual(["awp", null]);
  });

  it("wears both with the knife or the pistol out, and none with empty slots", () => {
    const kit = newLoadout();
    expect(carriedRow(kit)).toBe(0);
    pickUp(kit, { item: "ak47", qty: 1, mag: 30 });
    pickUp(kit, { item: "mp5", qty: 1, mag: 30 });
    kit.active = -1;
    expect(worn(carriedRow(kit))).toEqual(["ak47", "mp5"]);
    pickUp(kit, { item: "deagle", qty: 1, mag: 7 });
    kit.active = 2;
    expect(worn(carriedRow(kit))).toEqual(["ak47", "mp5"]);
  });

  it("round-trips every item code it can hold", () => {
    const kit = newLoadout();
    pickUp(kit, { item: "hunting", qty: 1, mag: 10 });
    pickUp(kit, { item: "m4", qty: 1, mag: 30 });
    kit.active = -1;
    const code = carriedRow(kit);
    expect(code % 256).toBe(itemCode("hunting") + 1);
    expect(Math.floor(code / 256)).toBe(itemCode("m4") + 1);
  });

  it("carries each back gun's weapon skin, never the one in hand's (owner, 2026-12-02)", () => {
    const kit = newLoadout();
    pickUp(kit, { item: "ak47", qty: 1, mag: 30 });
    pickUp(kit, { item: "awp", qty: 1, mag: 5 });
    kit.guns[0]!.skin = 1;
    kit.guns[1]!.skin = 4;
    kit.active = -1;
    expect(worn(carriedRow(kit))).toEqual(["ak47", "awp"]);
    expect(carriedSkins(carriedRow(kit))).toEqual([1, 4]);
    kit.active = 0;
    expect(carriedSkins(carriedRow(kit))).toEqual([0, 4]);
    expect(carriedSkins(0)).toEqual([0, 0]);
  });

  it("carries each back gun's attachments too (owner, 2026-12-14: the AWP's scope on a bike)", () => {
    const kit = newLoadout();
    pickUp(kit, { item: "m4", qty: 1, mag: 30 });
    pickUp(kit, { item: "awp", qty: 1, mag: 5 });
    kit.guns[0]!.optic = "sight-red";
    kit.guns[0]!.muzzle = "flash-hider";
    kit.guns[0]!.laser = "laser";
    kit.guns[0]!.skin = 7;
    kit.guns[1]!.optic = "scope-15x";
    kit.guns[1]!.skin = 3;
    kit.active = -1;
    const code = carriedRow(kit);
    expect(worn(code)).toEqual(["m4", "awp"]);
    expect(carriedSkins(code)).toEqual([7, 3]);
    expect(carriedFits(code)).toEqual([
      { optic: "sight-red", muzzle: "flash-hider", laser: "laser" },
      { optic: "scope-15x", muzzle: null, laser: null },
    ]);
    // The gun in hand's attachments travel in its own fields, not here.
    kit.active = 1;
    expect(carriedFits(carriedRow(kit))[1]).toEqual({ optic: null, muzzle: null, laser: null });
    expect(carriedFits(0)).toEqual([
      { optic: null, muzzle: null, laser: null },
      { optic: null, muzzle: null, laser: null },
    ]);
  });
});
