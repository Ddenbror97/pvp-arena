import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerFirstPersonArms, setFirstPersonSkin } from "../src/lib/fps/first-person-skin";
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

describe("M4 Galaxy Rift", () => {
  it("keeps the suppressor on (owner, 2026-12-02)", () => {
    expect(WEAPON_SKINS.m4_galaxy_rift.hides).toEqual([]);
  });
});
