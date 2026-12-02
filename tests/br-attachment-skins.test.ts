import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { ITEMS } from "../src/lib/fps/br/items";
import { ATTACHMENT_SKIN_PARTS } from "../src/lib/fps/weapon-skin-material";
import { WEAPON_SKINS } from "../src/lib/fps/weapon-skins";

/** Owner, 2026-12-02: a skinned gun's Silencer and 4x / 6x / 15x scope wear its design. */
describe("battle royale attachment skins", () => {
  const dir = "public/fps/models/weapon-skins";
  it("ships an atlas for every part", () => {
    for (const part of ATTACHMENT_SKIN_PARTS)
      expect(fs.existsSync(`${dir}/att-${part}.skinuv.bin`), part).toBe(true);
  });
  it("ships the textures for every part each skinned gun can take", () => {
    for (const skin of Object.values(WEAPON_SKINS)) {
      // (The Karambit takes no attachments.)
      if (skin.gun === "karambit") continue;
      const fits = (
        ITEMS[skin.gun as keyof typeof ITEMS] as { fits?: { optics: unknown; muzzle: unknown } }
      ).fits!;
      for (const part of ATTACHMENT_SKIN_PARTS) {
        const takes =
          part === "silencer"
            ? // the M4's Silencer is its own suppressor, painted with the gun
              skin.gun !== "m4" &&
              (fits.muzzle === true || (Array.isArray(fits.muzzle) && fits.muzzle.includes(part)))
            : fits.optics === "all" || (fits.optics as string[]).includes(part);
        if (!takes) continue;
        for (const tier of ["high", "low"])
          for (const map of ["color", "nrm", "mask"])
            expect(
              fs.existsSync(`${dir}/${skin.textures}-att-${part}-${tier}-${map}.webp`),
              `${skin.id} ${part} ${tier} ${map}`,
            ).toBe(true);
      }
    }
  });
});
