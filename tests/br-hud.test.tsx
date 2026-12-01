import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrCentre, BrGear, BrInventory, BrStatus } from "../src/components/fps/BrHud";
import type { BrKitView } from "../src/lib/fps/br/match";
import type { BrHud } from "../src/lib/fps/br/br-arena";
import { DEFAULT_STRIKE_SETTINGS } from "../src/lib/fps/settings";
const crosshair = DEFAULT_STRIKE_SETTINGS;
const hud = {
  scope: false,
  onFoot: true,
  aim: 0,
  reload: { progress: 0.5, left: 1.4 },
  heal: null,
  prompt: null,
} as unknown as BrHud;
describe("BR action feedback", () => {
  it("keeps the crosshair without adding a reload countdown", () => {
    const html = renderToStaticMarkup(<BrCentre hud={hud} hit={null} crosshair={crosshair} />);
    expect(html).toContain("duel-crosshair crosshair-0");
    expect(html).not.toContain("br-progress");
    expect(html).not.toContain("Reloading");
    expect(html).not.toContain("1.4");
  });
  it("retains healing progress while the player is using a medkit", () => {
    const html = renderToStaticMarkup(
      <BrCentre
        hud={{ ...hud, heal: { item: "medkit", progress: 0.4, left: 4.2 } }}
        hit={null}
        crosshair={crosshair}
      />,
    );
    expect(html).toContain("br-progress");
    expect(html).toContain("medkit");
    expect(html).toContain("4.2");
  });
});

describe("BR crosshair", () => {
  // The Settings → Crosshair choice (style and colour) was ignored in the battle royale: it
  // drew its own white dot. It now draws the player's crosshair, as 1v1 and 5v5 do.
  it("draws the chosen style and colour", () => {
    for (let style = 0; style < 5; style++) {
      const html = renderToStaticMarkup(
        <BrCentre
          hud={hud}
          hit={null}
          crosshair={{ ...crosshair, crosshair: style, color: "#ff3355" }}
        />,
      );
      expect(html).toContain(`duel-crosshair crosshair-${style}`);
      expect(html).toContain("--crosshair-color:#ff3355");
      expect(html).not.toContain("br-cross");
    }
  });
  it("hides it while scoped or aiming down sights", () => {
    expect(
      renderToStaticMarkup(<BrCentre hud={{ ...hud, aim: 1 }} hit={null} crosshair={crosshair} />),
    ).not.toContain("duel-crosshair");
    expect(
      renderToStaticMarkup(
        <BrCentre
          hud={{ ...hud, scope: { zoom: 4, reticle: "awp" } } as BrHud}
          hit={null}
          crosshair={crosshair}
        />,
      ),
    ).not.toContain("duel-crosshair");
  });
});

describe("BR inventory: Extended Magazine slot", () => {
  const kit = {
    hp: 100,
    active: 0,
    guns: [
      { item: "ak47", mag: 40, optic: "sight-red", muzzle: null, extMag: "mag-ext" },
      { item: "mp5", mag: 30, optic: null, muzzle: null },
      { item: "deagle", mag: 7, optic: null, muzzle: null },
    ],
    helmet: null,
    vest: null,
    plates: [null, null, null],
    backpack: null,
    capacity: 6,
    bag: [
      { item: "ammo-rifle", qty: 60 },
      { item: "mag-ext", qty: 1 },
    ],
    heal: null,
    reloadUntil: 0,
    drawUntil: 0,
    kills: 0,
    dead: false,
    tablet: null,
  } as unknown as BrKitView;
  it("shows a magazine tile on every gun card, filled where one is fitted", () => {
    const html = renderToStaticMarkup(
      <BrInventory kit={kit} nearby={[]} act={() => {}} close={() => {}} />,
    );
    // Three gun cards, each with a magazine tile (AK filled, MP5 and Deagle empty ghosts).
    expect(html.match(/icons\/mag-ext\.webp/g)?.length).toBe(4); // 3 tiles + 1 in the bag
    expect(html.match(/br-inv-icon ghost" src="\/fps\/br\/icons\/mag-ext/g)?.length).toBe(2);
  });
});

describe("BR bottom HUD: gear and weapons in the bottom centre", () => {
  // Owner, 2026-11-30: "a UX to see how much space the current inventory have and plate armor
  // health … an icon of a backpack, helm, plates", the health kept bottom left, and less room
  // for the 1–8 keys.
  const kit = {
    hp: 64,
    active: 1,
    guns: [
      { item: "m4", mag: 24, optic: null, muzzle: null },
      { item: "awp", mag: 4, optic: null, muzzle: null },
      null,
    ],
    helmet: { item: "helmet-2", durability: 30 },
    vest: { item: "vest-3", durability: 200 },
    plates: [{ item: "plate", durability: 25 }, { item: "plate", durability: 5 }, null],
    backpack: "backpack-2",
    capacity: 14,
    bag: [
      { item: "ammo-rifle", qty: 60 },
      { item: "ammo-sniper", qty: 10 },
      { item: "medkit", qty: 2 },
    ],
    heal: null,
    kills: 0,
    dead: false,
    tablet: null,
    perks: null,
    laserOff: false,
    regen: null,
  } as unknown as BrKitView;
  const status = (k: BrKitView, extra: Partial<BrHud> = {}) =>
    renderToStaticMarkup(
      <BrStatus hud={{ ...hud, reload: null, kit: k, mag: null, nade: null, ...extra }} />,
    );

  it("shows the bag's slots in use out of the backpack's, with a meter", () => {
    const html = renderToStaticMarkup(<BrGear kit={kit} />);
    expect(html).toContain("Backpack level 2: 3 of 14 slots used");
    // (The owner's mockup, 2026-11-30: the figures beside the backpack, a meter under it.)
    expect(html).toMatch(/<b>3<span>\/14<\/span><\/b>/);
    expect(html).toMatch(/is-bag[^>]*>.*br-meter "[^>]*><i style="width:21%"/);
    const bare = renderToStaticMarkup(
      <BrGear kit={{ ...kit, backpack: null, capacity: 6, bag: kit.bag.concat(kit.bag) }} />,
    );
    expect(bare).toContain("No backpack: 6 of 6 slots used");
    expect(bare).toMatch(/br-meter is-warn"[^>]*><i style="width:100%"/);
  });
  it("meters the helmet and vest and fills each plate by what is left of them", () => {
    const html = renderToStaticMarkup(<BrGear kit={kit} />);
    // helmet-2: 30 of 150 left (a fifth: red), vest-3 whole, plate 1 whole, plate 2 a fifth.
    expect(html).toContain("Helmet level 2, 20% left");
    expect(html).toContain("Vest level 3, 100% left");
    expect(html).toContain("Plate 1, 100% left");
    expect(html).toContain("Plate 2, 20% left");
    expect(html).toContain("Plate 3: empty");
    expect(html).toMatch(/Helmet level 2, 20% left".*br-meter is-warn"[^>]*><i style="width:20%"/);
    expect(html).toMatch(/Vest level 3, 100% left".*br-meter "[^>]*><i style="width:100%"/);
    expect(html).toMatch(/br-plate {2}is-warn" style="--fill:0.2"/);
    const none = renderToStaticMarkup(
      <BrGear kit={{ ...kit, helmet: null, vest: null, plates: [null, null, null] }} />,
    );
    expect(none).toContain("No helmet");
    expect(none).toContain("No vest");
    expect(none).not.toContain("br-plate-fill");
  });
  it("gives every key a tile: the guns with magazine and reserve, the drawn one lit", () => {
    const html = status(kit);
    expect(html).toContain('aria-label="1: M4, 24 in the magazine, 60 more"');
    expect(html).toMatch(/is-drawn[^"]*" aria-label="2: AWP, /);
    // An empty pistol slot keeps its tile (the row never shifts).
    expect(html).toContain('aria-label="3: no pistol"');
    // The AWP's magazine of 4 and its 10 sniper rounds; our own pictures.
    expect(html).toMatch(/<b>4<span>\/10<\/span><\/b>/);
    expect(html).toContain('src="/fps/br/icons/awp.webp"');
    for (const k of ["4: Karambit", "6: Medkit, 2", "7: Bandage, 0", "8: Painkillers, 0"])
      expect(html).toContain(`aria-label="${k}"`);
    expect(html).toContain('src="/fps/br/icons/medkit.webp"');
    // No names under the keys, and the gear in the centre.
    expect(html).not.toContain("<small>MEDKIT</small>");
    expect(html).toContain('aria-label="Backpack and armour"');
    expect(html).not.toContain("HELMET 2");
    // No separate ammunition tile (owner, 2026-12-01: "remove the amo window … since we already
    // show current ammo at window 1 and 2, so duplicated and cleaner ux"): the drawn gun's tile
    // says it, red when low, with the reload over it.
    expect(html).not.toContain("is-ammo");
    expect(html).not.toContain("Ammunition:");
    expect(html).toContain('aria-label="2: AWP, 4 in the magazine, 10 more"');
    expect(status({ ...kit, active: 0 }, { mag: 3 })).toMatch(
      /is-drawn br-low[^"]*" aria-label="1: M4, 3 in/,
    );
    expect(html).not.toContain("RELOADING");
    expect(status(kit, { reload: { progress: 0.5, left: 1 } })).toMatch(
      /aria-label="2: AWP[^>]*>.*<em>RELOADING<\/em><\/span>/,
    );
  });
});
