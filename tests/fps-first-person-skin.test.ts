import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerFirstPersonArms, setFirstPersonSkin } from "../src/lib/fps/first-person-skin";
import { CHARACTER_SKINS } from "../src/lib/fps/character-skins";
import { WEAPON_SKINS } from "../src/lib/fps/weapon-skins";

const arms = (forearms: boolean) => {
  const gloves = new THREE.MeshStandardMaterial({ color: 0x334455 });
  const sleeve = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  const forearm = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  forearm.visible = false;
  const off = registerFirstPersonArms(gloves, [sleeve], forearms ? [forearm] : []);
  return { gloves, sleeve, forearm, off };
};

describe("first-person character skin", () => {
  afterEach(() => setFirstPersonSkin("default"));

  it("dresses arms registered after the skin was chosen (the reload hands)", () => {
    setFirstPersonSkin("shadow_operator");
    const late = arms(true);
    expect((late.sleeve.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(
      "25282c",
    );
    late.off();
    expect((late.sleeve.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(
      "ffffff",
    );
  });

  it("bare-arm skins keep the sleeve where no forearm can be drawn (knife, grenades, C4)", () => {
    // The bare forearm's photo (no image loading under node).
    vi.spyOn(THREE.TextureLoader.prototype, "load").mockReturnValue(new THREE.Texture());
    const rifle = arms(true),
      knife = arms(false);
    setFirstPersonSkin("the_enforcer");
    expect(rifle.sleeve.visible).toBe(false);
    expect(rifle.forearm.visible).toBe(true);
    expect(knife.sleeve.visible).toBe(true);
    rifle.off();
    knife.off();
  });
});

describe("first-person fingerless gloves (Whiskey Rose)", () => {
  afterEach(() => {
    setFirstPersonSkin("default");
    vi.restoreAllMocks();
  });

  it("swaps in the maps painted for this glove texture, drawn as painted; restores the glove after", () => {
    vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((url: string) => {
      const t = new THREE.Texture();
      t.name = url;
      return t;
    });
    const glove = (key: string) => {
      const map = new THREE.Texture(),
        normalMap = new THREE.Texture();
      map.userData["sharedKey"] = key;
      map.flipY = false;
      const gloves = new THREE.MeshStandardMaterial({ map, normalMap });
      const charcoal = { value: 1 };
      gloves.userData["gloveCharcoal"] = charcoal;
      return { gloves, map, normalMap, charcoal };
    };
    const maps = CHARACTER_SKINS.whiskey_rose.firstPerson!.gloveMaps!;
    const [key] = Object.keys(maps);
    const rifle = glove(key!),
      other = glove("shared-unknown");
    const offs = [rifle, other].map((g) => registerFirstPersonArms(g.gloves, [], []));
    setFirstPersonSkin("whiskey_rose");
    expect(rifle.gloves.map?.name).toBe(maps[key!]!.map);
    expect(rifle.gloves.map?.flipY).toBe(false); // sampled as the glTF texture it replaces
    expect(rifle.gloves.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(rifle.gloves.normalMap?.name).toBe(maps[key!]!.normalMap);
    expect(rifle.gloves.normalMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(rifle.charcoal.value).toBe(0);
    // A glove texture it was not painted for: the brown recolour (none under node: the base),
    // with the charcoal tuning on and the base normals.
    expect(other.gloves.normalMap).toBe(other.normalMap);
    expect(other.charcoal.value).toBe(1);
    setFirstPersonSkin("default");
    expect(rifle.gloves.map).toBe(rifle.map);
    expect(rifle.gloves.normalMap).toBe(rifle.normalMap);
    expect(rifle.charcoal.value).toBe(1);
    for (const off of offs) off();
  });
});

describe("first-person watch", () => {
  afterEach(() => setFirstPersonSkin("default"));

  it("is the default outfit's: no skin wears it on any gun (owner, 2026-12-03, Azrael)", () => {
    vi.spyOn(THREE.TextureLoader.prototype, "load").mockReturnValue(new THREE.Texture());
    const watch = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    const off = registerFirstPersonArms(new THREE.MeshStandardMaterial(), [], [], [watch]);
    expect(watch.visible).toBe(true);
    for (const skin of Object.keys(CHARACTER_SKINS).filter((id) => id !== "default")) {
      setFirstPersonSkin(skin);
      expect(watch.visible, skin).toBe(false);
    }
    setFirstPersonSkin("default");
    expect(watch.visible).toBe(true);
    off();
  });
});

describe("M4 Galaxy Rift", () => {
  it("keeps the suppressor on (owner, 2026-12-02)", () => {
    expect(WEAPON_SKINS.m4_galaxy_rift.hides).toEqual([]);
  });
});

describe("5v5 cosmetics through the rounds", () => {
  it("keeps the character and weapon skins (and the picture) on a new round", async () => {
    const { createBombMatch, startBombMatch, stepBombMatch } =
      await import("../src/lib/fps/bomb/match");
    const slots = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      bot: i !== 0,
    }));
    let now = 1_000_000;
    const state = createBombMatch(slots, now, 7, "sandgate");
    startBombMatch(state, now);
    const me = state.players[0]!;
    me.skin = "shadow_operator";
    me.wskins = { ak47: "ak47_rainbow_overdrive", awp: "awp_crimson_cosmos" };
    me.avatar = "https://example.com/a.png";
    const round = state.round;
    // The round ends (you died) and the next one starts.
    state.phase = "round-end";
    state.phaseEndsAt = now;
    now += 100;
    stepBombMatch(state, {}, now);
    expect(state.round).toBe(round + 1);
    const next = state.players[0]!;
    expect(next).not.toBe(me);
    expect(next.skin).toBe("shadow_operator");
    expect(next.wskins).toEqual({ ak47: "ak47_rainbow_overdrive", awp: "awp_crimson_cosmos" });
    expect(next.avatar).toBe("https://example.com/a.png");
  });
});
