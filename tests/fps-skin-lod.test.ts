import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { OutfitLod, bindOutfit, measuredBody, outfitLods } from "@/lib/fps/character-skin-mesh";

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

  it("draws each level without its own vest where the vest is left out (the battle royale)", () => {
    // A character (one skinned base mesh) and an outfit of four triangles, the last its vest
    // (vestStart 9); its levels each with their own vest range, as skin_lods.mjs writes them.
    const outfit = (name: string, triangles: number, extras: Record<string, unknown>) => {
      const m = skinned(name, extras);
      m.geometry.setIndex(Array.from({ length: triangles * 3 }, (_, i) => i % 3));
      // (On the one bone: bindOutfit works out the outfit's bounds by skinning it once.)
      m.geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
      m.geometry.setAttribute(
        "skinWeight",
        new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
      );
      return m;
    };
    const character = () => {
      const root = new THREE.Group();
      root.add(skinned("Object_8"));
      return root;
    };
    const source = outfit("police-outfit", 4, { vestStart: 9 });
    const levels = [
      { mesh: outfit("police-lod1-outfit", 3, { lodDistance: 8, vestStart: 6 }), distance: 8 },
      { mesh: outfit("police-lod2-outfit", 2, { lodDistance: 24, vestStart: 3 }), distance: 24 },
    ];
    const drawn = (root: THREE.Object3D) => {
      const out: [string, number][] = [];
      root.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (m.userData["skinOutfit"])
          out.push([m.name, Math.min(m.geometry.drawRange.count, m.geometry.index!.count)]);
      });
      return out.sort();
    };
    // Without the vest: every level, each cut at its own vest.
    const br = character();
    expect(bindOutfit(source, br, { noVest: true }, levels)).not.toBeNull();
    expect(br.getObjectByName("skin-outfit-lod")).toBeInstanceOf(OutfitLod);
    expect(drawn(br)).toEqual([
      ["skin-outfit", 9],
      ["skin-outfit-lod1", 6],
      ["skin-outfit-lod2", 3],
    ]);
    // With it: the levels whole.
    const arena = character();
    bindOutfit(source, arena, { noVest: false }, levels);
    expect(drawn(arena)).toEqual([
      ["skin-outfit", 12],
      ["skin-outfit-lod1", 9],
      ["skin-outfit-lod2", 6],
    ]);
    // A level without a vest range of its own (a file made before the levels kept the vest
    // apart) would show the vest: the outfit is drawn whole, without levels.
    const old = character();
    const unmarked = [{ mesh: outfit("police-lod1-outfit", 3, { lodDistance: 8 }), distance: 8 }];
    bindOutfit(source, old, { noVest: true }, unmarked);
    expect(old.getObjectByName("skin-outfit-lod")).toBeUndefined();
    expect(drawn(old)).toEqual([["skin-outfit", 9]]);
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
