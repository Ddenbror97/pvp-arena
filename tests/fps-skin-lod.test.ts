import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { OutfitLod, measuredBody, outfitLods } from "@/lib/fps/character-skin-mesh";

/** A skinned mesh on a one-bone skeleton, named and with extras as GLTFLoader leaves them. */
function skinned(name: string, extras: Record<string, unknown> = {}) {
  const bone = new THREE.Bone();
  bone.name = "Hips";
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const m = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  m.add(bone);
  m.bind(new THREE.Skeleton([bone]));
  m.name = name;
  Object.assign(m.userData, extras);
  return m;
}

function camera(distance: number, fov = 70) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 1000);
  c.position.set(0, 0, distance);
  c.updateMatrixWorld();
  return c;
}

describe("skin outfit levels of detail (character-skin-mesh.ts)", () => {
  it("finds a rig's levels nearest first, and drops one that is not further out", () => {
    const scene = new THREE.Group();
    const rig = new THREE.Group();
    rig.name = "police-rig";
    scene.add(rig);
    rig.add(
      skinned("police-outfit"),
      skinned("police-lod2-outfit", { lodDistance: 24 }),
      skinned("police-lod1-outfit", { lodDistance: 8 }),
      skinned("police-lod3-outfit", { lodDistance: 20 }), // nearer than level 2: never seen
    );
    const other = new THREE.Group();
    other.name = "terrorist-rig";
    other.add(skinned("terrorist-lod1-outfit", { lodDistance: 9 }));
    scene.add(other);
    const levels = outfitLods(scene, "police");
    expect(levels.map((l) => [l.mesh.name, l.distance])).toEqual([
      ["police-lod1-outfit", 8],
      ["police-lod2-outfit", 24],
    ]);
    expect(outfitLods(scene, "terrorist").map((l) => l.distance)).toEqual([9]);
    // A skin without levels: none, and the outfit binds alone as before.
    const plain = new THREE.Group();
    const r = new THREE.Group();
    r.name = "police-rig";
    r.add(skinned("police-outfit"));
    plain.add(r);
    expect(outfitLods(plain, "police")).toEqual([]);
  });

  it("shows one level at a time by distance, held a little on the way back in", () => {
    const lod = new OutfitLod();
    const levels = [new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D()];
    lod.addLevel(levels[0]!, 0);
    lod.addLevel(levels[1]!, 8, 0.1);
    lod.addLevel(levels[2]!, 24, 0.1);
    lod.updateMatrixWorld();
    const shown = () => levels.map((l) => l.visible);
    lod.update(camera(3));
    expect(shown()).toEqual([true, false, false]);
    lod.update(camera(10));
    expect(shown()).toEqual([false, true, false]);
    expect(lod.getCurrentLevel()).toBe(1);
    lod.update(camera(30));
    expect(shown()).toEqual([false, false, true]);
    // Coming back: level 2 holds until 10 % inside its distance (21.6 m).
    lod.update(camera(23));
    expect(shown()).toEqual([false, false, true]);
    lod.update(camera(21));
    expect(shown()).toEqual([false, true, false]);
  });

  it("chooses by the size on screen: a scope's narrow view gets the detailed level", () => {
    const lod = new OutfitLod();
    const levels = [new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D()];
    lod.addLevel(levels[0]!, 0);
    lod.addLevel(levels[1]!, 8, 0.1);
    lod.addLevel(levels[2]!, 24, 0.1);
    lod.updateMatrixWorld();
    // 60 m away through a 4x scope (the view narrowed as br-arena.ts narrows it): drawn as at
    // 15 m without one, so level 1, not the far level.
    const scoped = (2 * Math.atan(Math.tan((70 * Math.PI) / 360) / 4) * 180) / Math.PI;
    lod.update(camera(60, scoped));
    expect(lod.getCurrentLevel()).toBe(1);
    lod.update(camera(60));
    expect(lod.getCurrentLevel()).toBe(2);
  });

  it("measures a character by its full outfit, whichever level the distance shows", () => {
    const full = skinned("skin-outfit", { skinLod: 0, skinOutfit: true });
    const far = skinned("skin-outfit-lod2", { skinLod: 2, skinOutfit: true });
    full.visible = false; // hidden by the LOD at this moment
    far.visible = true;
    expect(measuredBody(full)).toBe(true);
    expect(measuredBody(far)).toBe(false);
    // Any other skinned mesh as before: by its own visibility.
    const base = skinned("Object_8");
    expect(measuredBody(base)).toBe(true);
    base.visible = false;
    expect(measuredBody(base)).toBe(false);
    expect(measuredBody(new THREE.Mesh())).toBe(false);
  });
});
