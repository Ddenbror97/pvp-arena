import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COSMETIC_BUDGET,
  OVERSIZED_TEXTURES,
  SKINS_WITHOUT_LEVELS,
} from "@/lib/fps/cosmetic-budget";
import { CHARACTER_SKIN_IDS } from "@/lib/fps/character-skins";
import { cosmeticAudit } from "../scripts/fps/cosmetic-audit.mjs";

type Part = { name: string; triangles: number; lodDistance?: number };
type Model = {
  file: string;
  triangles: number;
  draws: number;
  bones: number;
  influenceMost: number;
  textureMB: number;
  pictures: string[];
  parts: Part[];
};
type WeaponSkin = {
  skin: string;
  tiers: Record<string, { textures: number; MB: number; largest: number }>;
};
type Audit = {
  characters: Model[];
  characterSkins: Model[];
  firstPersonGuns: Model[];
  worldGuns: Model[];
  gear: Model[];
  canopies: Model[];
  weaponSkins: WeaponSkin[];
};

const name = (m: Model) => path.basename(m.file);
const id = (m: Model) => name(m).replace(/\.glb$/, "");
/** The longest side of a model's largest picture (px). */
const largest = (m: Model) =>
  Math.max(0, ...m.pictures.map((p) => Math.max(...p.split(" ")[0]!.split("×").map(Number))));
const RIGS = ["police", "terrorist"] as const;

/**
 * Every cosmetic stays inside COSMETIC_BUDGET (cosmetic-budget.ts): a new skin, gun or canopy
 * that is heavier than what was measured fails here, with the number it broke, before it
 * reaches a match.
 */
describe("the cosmetics' performance budget", () => {
  let audit: Audit;
  beforeAll(async () => {
    audit = (await cosmeticAudit()) as Audit;
  });

  it("reads every skin the game sells or grants", () => {
    const files = audit.characterSkins.map(id).sort();
    // (The default look has no outfit file.)
    const skins = CHARACTER_SKIN_IDS.filter((s) => s !== "default").sort();
    expect(files).toEqual(skins);
  });

  it("a skin's outfit: triangles, bones and textures", () => {
    const b = COSMETIC_BUDGET.characterSkin;
    for (const skin of audit.characterSkins) {
      const plain = (SKINS_WITHOUT_LEVELS as readonly string[]).includes(id(skin));
      for (const rig of RIGS) {
        const full = skin.parts.find((p) => p.name === `${rig}-outfit`);
        expect(full, `${name(skin)}: ${rig}-outfit`).toBeDefined();
        expect(full!.triangles, `${name(skin)} ${rig}: full model`).toBeLessThanOrEqual(
          plain ? b.plainTriangles : b.fullTriangles,
        );
      }
      expect(skin.bones, `${name(skin)}: bones`).toBeLessThanOrEqual(b.bones);
      expect(skin.influenceMost, `${name(skin)}: bones a vertex`).toBeLessThanOrEqual(b.influences);
      expect(skin.textureMB, `${name(skin)}: textures (MB)`).toBeLessThanOrEqual(b.textureMB);
      expect(largest(skin), `${name(skin)}: largest picture`).toBeLessThanOrEqual(b.largestTexture);
    }
  });

  it("a skin's levels of detail: each distance drawn with its level's triangles", () => {
    const b = COSMETIC_BUDGET.characterSkin;
    const without: string[] = [];
    for (const skin of audit.characterSkins) {
      const levels = (rig: string) =>
        skin.parts
          .filter((p) => new RegExp(`^${rig}-lod\\d-outfit$`).test(p.name))
          .sort((x, y) => (x.lodDistance ?? 0) - (y.lodDistance ?? 0));
      if (RIGS.every((rig) => levels(rig).length === 0)) {
        without.push(id(skin));
        continue;
      }
      for (const rig of RIGS) {
        const list = levels(rig);
        expect(list.length, `${name(skin)} ${rig}: levels`).toBeGreaterThanOrEqual(b.levels.length);
        for (const { by, triangles } of b.levels) {
          // The level a player `by` metres away is drawn with: the last that has taken over.
          const drawn = list.filter((p) => (p.lodDistance ?? Infinity) <= by).pop();
          expect(drawn, `${name(skin)} ${rig}: a level by ${by} m`).toBeDefined();
          expect(drawn!.triangles, `${name(skin)} ${rig}: by ${by} m`).toBeLessThanOrEqual(
            triangles,
          );
        }
        // Each level lighter than the one before it.
        for (let k = 1; k < list.length; k++)
          expect(list[k]!.triangles).toBeLessThan(list[k - 1]!.triangles);
      }
    }
    // Only the skins made before the levels are without them; the list never grows.
    expect(without.sort()).toEqual([...SKINS_WITHOUT_LEVELS].sort());
  });

  it("the operators' own bodies", () => {
    const b = COSMETIC_BUDGET.character;
    expect(audit.characters.length).toBe(2);
    for (const m of audit.characters) {
      expect(m.triangles, name(m)).toBeLessThanOrEqual(b.triangles);
      expect(m.draws, name(m)).toBeLessThanOrEqual(b.draws);
      expect(m.bones, name(m)).toBeLessThanOrEqual(b.bones);
      expect(m.textureMB, name(m)).toBeLessThanOrEqual(b.textureMB);
      expect(largest(m), name(m)).toBeLessThanOrEqual(b.largestTexture);
    }
  });

  it("guns in your hands, and in everyone else's", () => {
    const oversized: Array<[string, number]> = [];
    const fp = COSMETIC_BUDGET.firstPersonGun;
    for (const m of audit.firstPersonGuns) {
      expect(m.triangles, name(m)).toBeLessThanOrEqual(fp.triangles);
      expect(m.draws, name(m)).toBeLessThanOrEqual(fp.draws);
      expect(m.bones, name(m)).toBeLessThanOrEqual(fp.bones);
      if (largest(m) > fp.largestTexture) oversized.push([name(m), largest(m)]);
    }
    const world = COSMETIC_BUDGET.worldGun;
    expect(audit.worldGuns.length).toBeGreaterThanOrEqual(7);
    for (const m of audit.worldGuns) {
      expect(m.triangles, name(m)).toBeLessThanOrEqual(world.triangles);
      expect(m.draws, name(m)).toBeLessThanOrEqual(world.draws);
      expect(m.bones, `${name(m)}: a gun in the world has no skeleton`).toBe(0);
      expect(largest(m), name(m)).toBeLessThanOrEqual(world.largestTexture);
    }
    // Known, and to be made smaller: nothing new joins them.
    expect(oversized).toEqual(OVERSIZED_TEXTURES.map(([f, s]) => [f, s]));
  });

  it("canopies and worn gear", () => {
    const c = COSMETIC_BUDGET.canopy;
    for (const m of audit.canopies) {
      expect(m.triangles, name(m)).toBeLessThanOrEqual(c.triangles);
      expect(m.draws, name(m)).toBeLessThanOrEqual(c.draws);
      expect(largest(m), name(m)).toBeLessThanOrEqual(c.largestTexture);
    }
    const g = COSMETIC_BUDGET.gear;
    for (const m of audit.gear) {
      expect(m.triangles, name(m)).toBeLessThanOrEqual(g.triangles);
      expect(m.draws, name(m)).toBeLessThanOrEqual(g.draws);
      expect(largest(m), name(m)).toBeLessThanOrEqual(g.largestTexture);
    }
  });

  it("a weapon skin's textures, tier by tier", () => {
    const b = COSMETIC_BUDGET.weaponSkin;
    expect(audit.weaponSkins.length).toBeGreaterThanOrEqual(10);
    for (const s of audit.weaponSkins) {
      for (const [tier, side] of Object.entries(b.largest)) {
        const t = s.tiers[tier];
        expect(t, `${s.skin}: ${tier} tier`).toBeDefined();
        expect(t!.textures, `${s.skin} ${tier}: colour, mask, normal`).toBe(b.textures);
        expect(t!.largest, `${s.skin} ${tier}: largest side`).toBeLessThanOrEqual(side);
      }
      for (const [tier, side] of Object.entries(b.attachments)) {
        const t = s.tiers[`att:${tier}`];
        // (A knife has no attachments.)
        if (t) expect(t.largest, `${s.skin} attachments ${tier}`).toBeLessThanOrEqual(side);
      }
      // Nothing outside the tiers the game asks for.
      for (const tier of Object.keys(s.tiers))
        expect(["high", "medium", "low", "world", "att:high", "att:low"], s.skin).toContain(tier);
    }
  });
});
