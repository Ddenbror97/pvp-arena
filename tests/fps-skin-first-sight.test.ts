import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { backPoints } from "@/lib/fps/authored-character";
import { fitCharacterGear, measureBody, pointsBox } from "@/lib/fps/br/character-gear";
import {
  bindOutfit,
  drawnCorners,
  measuredBody,
  outfitLods,
  outfitSource,
  skinBindSlot,
} from "@/lib/fps/character-skin-mesh";
import { startSkinPipeline } from "@/lib/fps/skin-pipeline";
import { installSkinWeightNormalizer, weightsSumToOne } from "@/lib/fps/skin-weights";

/**
 * A skin seen for the first time (2026-12-07): what its file, its outfit and its wearer's gear
 * cost on the main thread, taken down without changing what is drawn.
 */
const threeNormalize = THREE.SkinnedMesh.prototype.normalizeSkinWeights;
const SKINS = "public/fps/models/skins";

async function parse(file: string): Promise<GLTF> {
  const b = fs.readFileSync(`${SKINS}/${file}`);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // (The pictures are not wanted here, and Node cannot decode them.)
  loader.register((parser) => {
    (parser as unknown as { loadTextureImage: () => Promise<THREE.Texture> }).loadTextureImage =
      () => Promise.resolve(new THREE.Texture());
    return { name: "no_pictures" };
  });
  return loader.parseAsync(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    "",
  );
}
const skinnedMeshes = (root: THREE.Object3D) => {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && out.push(o as THREE.SkinnedMesh));
  return out;
};
const boneNamed = (root: THREE.Object3D, name: string) => {
  let found: THREE.Bone | undefined;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && o.name.replace(/_\d+$/, "") === name) found = o;
  });
  return found!;
};
/** A mesh to normalize `weights` with (its geometry holds nothing else). */
const holder = (weights: THREE.BufferAttribute) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("skinWeight", weights);
  return new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
};

/** The four passes as they were (character-gear.ts before 2026-12-07), for comparison. */
function oldSkinnedBox(root: THREE.Object3D, bones: Set<THREE.Object3D>, band?: [number, number]) {
  root.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const box = new THREE.Box3(),
    v = new THREE.Vector3();
  const pts: number[][] = [];
  root.traverse((o) => {
    if (!measuredBody(o)) return;
    const g = o.geometry,
      index = g.getIndex(),
      si = g.getAttribute("skinIndex"),
      sw = g.getAttribute("skinWeight");
    if (!si || !sw) return;
    const all = index ? index.count : g.getAttribute("position").count;
    const from = Math.max(0, g.drawRange.start),
      count = Math.min(all, from + g.drawRange.count);
    const seen = new Set<number>();
    for (let k = from; k < count; k++) {
      const i = index ? index.getX(k) : k;
      if (seen.has(i)) continue;
      seen.add(i);
      let best = -1,
        w = 0;
      for (let j = 0; j < 4; j++)
        if (sw.getComponent(i, j) > w) {
          w = sw.getComponent(i, j);
          best = si.getComponent(i, j);
        }
      if (best < 0 || !bones.has(o.skeleton.bones[best]!)) continue;
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld).applyMatrix4(toRoot);
      if (band && (v.y < band[0] || v.y > band[1])) continue;
      if (band) pts.push([v.x, v.y, v.z]);
      else box.expandByPoint(v);
    }
  });
  if (band && pts.length) {
    const pick = (axis: number, q: number) => {
      const a = pts.map((p) => p[axis]!).sort((x, y) => x - y);
      return a[Math.min(a.length - 1, Math.floor(a.length * q))]!;
    };
    box.min.set(pick(0, 0.02), pick(1, 0), pick(2, 0.02));
    box.max.set(pick(0, 0.98), pick(1, 1), pick(2, 0.98));
  }
  return box;
}
const corners = (b: THREE.Box3) => [...b.min.toArray(), ...b.max.toArray()];

describe("skin weights normalized once, where they need it", () => {
  let before: GLTF, after: GLTF;
  beforeAll(async () => {
    // The same file through three's own pass and through the one in its place.
    before = await parse("the_undertaker.glb");
    installSkinWeightNormalizer();
    after = await parse("the_undertaker.glb");
  });

  it("leaves a shipped skin's weights exactly as three's own pass did", () => {
    const a = skinnedMeshes(before.scene),
      b = skinnedMeshes(after.scene);
    expect(b.length).toBe(a.length);
    expect(a.length).toBeGreaterThanOrEqual(8); // two rigs, each the outfit and three levels
    for (const [i, m] of a.entries()) {
      const wa = m.geometry.getAttribute("skinWeight") as THREE.BufferAttribute;
      const wb = b[i]!.geometry.getAttribute("skinWeight") as THREE.BufferAttribute;
      expect(Array.from(wb.array)).toEqual(Array.from(wa.array));
    }
    // Every buffer of them already sums to one (so the pass is a check, and once per buffer).
    const buffers = new Set(b.map((m) => m.geometry.getAttribute("skinWeight")));
    expect(buffers.size).toBe(2);
    for (const w of buffers) expect(weightsSumToOne(w as THREE.BufferAttribute)).toBe(true);
  });

  it("gives what three's pass gives for weights that do not sum to one", () => {
    let seed = 7;
    /** 0 ≤ r < 1. */
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    /** Four bytes that sum to 255. */
    const toOne = (): [number, number, number, number] => {
      const a = Math.floor(rand() * 256),
        b = Math.floor(rand() * (256 - a)),
        c = Math.floor(rand() * (256 - a - b));
      return [a, b, c, 255 - a - b - c];
    };
    const n = 4000;
    const raw = new Uint8Array(n * 4);
    for (let i = 0; i < n * 4; i += 4)
      // Half summing to 255, half anything (and one all zero, last).
      raw.set(i < n * 2 ? toOne() : [0, 0, 0, 0].map(() => Math.floor(rand() * 256)), i);
    raw.set([0, 0, 0, 0], n * 4 - 4);
    const expected = holder(new THREE.BufferAttribute(raw.slice(), 4, true));
    threeNormalize.call(expected);
    const ours = holder(new THREE.BufferAttribute(raw.slice(), 4, true));
    ours.normalizeSkinWeights();
    expect(Array.from(ours.geometry.getAttribute("skinWeight").array)).toEqual(
      Array.from(expected.geometry.getAttribute("skinWeight").array),
    );
    // Three's own pass leaves weights that sum to one as they are: the check is exact.
    const one = new Uint8Array(n * 4);
    for (let i = 0; i < n * 4; i += 4) one.set(toOne(), i);
    const kept = holder(new THREE.BufferAttribute(one.slice(), 4, true));
    expect(weightsSumToOne(kept.geometry.getAttribute("skinWeight") as THREE.BufferAttribute)).toBe(
      true,
    );
    threeNormalize.call(kept);
    expect(Array.from(kept.geometry.getAttribute("skinWeight").array)).toEqual(Array.from(one));
  });

  it("does a shared buffer once, and again once it has changed", () => {
    const w = new THREE.BufferAttribute(new Uint8Array([100, 50, 0, 0, 255, 0, 0, 0]), 4, true);
    const a = holder(w),
      b = holder(w);
    a.normalizeSkinWeights();
    expect(Array.from(w.array)).toEqual([170, 85, 0, 0, 255, 0, 0, 0]);
    // Changed without telling three: the second mesh on the same buffer does not look again.
    w.array[0] = 10;
    b.normalizeSkinWeights();
    expect(w.array[0]).toBe(10);
    // Told (needsUpdate): normalized again.
    w.needsUpdate = true;
    b.normalizeSkinWeights();
    expect(w.array[0] + w.array[1]!).toBe(255);
  });

  it("checks only quantized weights in a buffer of their own", () => {
    const sums = (array: THREE.TypedArray, normalized: boolean) =>
      weightsSumToOne(new THREE.BufferAttribute(array, 4, normalized));
    expect(sums(new Uint8Array([255, 0, 0, 0, 200, 55, 0, 0]), true)).toBe(true);
    expect(sums(new Uint8Array([255, 0, 0, 0, 200, 54, 0, 0]), true)).toBe(false);
    expect(sums(new Uint16Array([65535, 0, 0, 0]), true)).toBe(true);
    expect(sums(new Uint8Array([255, 0, 0, 0]), false)).toBe(false);
    expect(sums(new Float32Array([1, 0, 0, 0]), false)).toBe(false);
    const interleaved = new THREE.InterleavedBufferAttribute(
      new THREE.InterleavedBuffer(new Uint8Array([255, 0, 0, 0]), 4),
      4,
      0,
      true,
    );
    expect(weightsSumToOne(interleaved)).toBe(false);
  });
});

describe("a skin's outfit and its wearer, measured", () => {
  let gltf: GLTF;
  beforeAll(async () => {
    gltf = await parse("the_undertaker.glb");
  });
  /** A rig of the file, posed off its rest, its levels marked as bindOutfit marks them. */
  const posed = (rig: "police" | "terrorist") => {
    const root = clone(gltf.scene.getObjectByName(`${rig}-rig`)!);
    for (const m of skinnedMeshes(root)) {
      const level = /-lod(\d+)-outfit/.exec(m.name);
      m.userData["skinLod"] = level ? Number(level[1]) : 0;
    }
    boneNamed(root, "Spine1").rotation.x += 0.25;
    boneNamed(root, "Spine2").rotation.z -= 0.1;
    boneNamed(root, "Head").rotation.y += 0.4;
    boneNamed(root, "LeftArm").rotation.z += 0.6;
    root.updateMatrixWorld(true);
    return root;
  };

  it("measures the skull and the torso in one pass, to the boxes the four passes gave", () => {
    for (const rig of ["police", "terrorist"] as const) {
      const root = posed(rig);
      const head = new Set<THREE.Object3D>();
      boneNamed(root, "Head").traverse((o) => head.add(o));
      const spine = new Set<THREE.Object3D>(
        ["Spine", "Spine1", "Spine2"].map((n) => boneNamed(root, n)),
      );
      const body = measureBody(root, head, spine);
      expect(body.skull.isEmpty()).toBe(false);
      expect(corners(body.skull)).toEqual(corners(oldSkinnedBox(root, head)));
      const whole = pointsBox(body.spine);
      expect(corners(whole)).toEqual(corners(oldSkinnedBox(root, spine)));
      for (const band of [
        [whole.max.y - 0.36, whole.max.y - 0.12],
        [whole.max.y - 0.16, whole.max.y - 0.06],
        [whole.max.y + 1, whole.max.y + 2], // (nothing in it: an empty box, as before)
      ] as [number, number][])
        expect(corners(pointsBox(body.spine, band))).toEqual(
          corners(oldSkinnedBox(root, spine, band)),
        );
      // Without the skull (a skin's wearer): the same torso.
      expect(measureBody(root, null, spine).spine).toEqual(body.spine);
    }
  });

  it("fits a skin's wearer for a backpack only (it shows no helmet, vest or hat)", () => {
    const fitted = (skin: string) => {
      const root = posed("terrorist");
      root.name = `first-sight-${skin}`;
      root.userData["skin"] = skin;
      // Level 3 of everything: helmet 3 + vest 3 × 4 + backpack 3 × 16.
      fitCharacterGear({ root }, 3 + 3 * 4 + 3 * 16);
      const on = (bone: string) =>
        boneNamed(root, bone).children.filter((c) => !(c instanceof THREE.Bone)).length;
      return { root, head: on("Head"), chest: on("Spine2") };
    };
    const plain = fitted("default");
    expect(plain.head).toBe(1); // the helmet
    expect(plain.chest).toBe(2); // the vest and the pack
    expect(plain.root.userData["helmetFit"]).toBeDefined();
    const skin = fitted("the_undertaker");
    expect(skin.head).toBe(0);
    expect(skin.chest).toBe(1); // the pack
    expect(skin.root.userData["helmetFit"]).toBeUndefined();
    expect(skin.root.userData["torsoFit"]).toEqual(plain.root.userData["torsoFit"]);
  });

  it("measures the back by the same vertices as before, worked out once per geometry", () => {
    // As measureBack chose them at each outfit put on (before 2026-12-07).
    const before = (m: THREE.SkinnedMesh) => {
      const g = m.geometry,
        range = g.drawRange,
        index = g.index;
      const used = index && range.count !== Infinity ? new Set<number>() : null;
      if (used && index)
        for (let k = range.start; k < Math.min(index.count, range.start + range.count); k++)
          used.add(index.getX(k));
      const limb = m.skeleton.bones.map((b) =>
        /(Arm|ForeArm|Hand|Thumb|Index|Middle|Ring|Pinky)/.test(b.name),
      );
      const si = g.attributes["skinIndex"]!,
        sw = g.attributes["skinWeight"]!;
      const out: number[] = [];
      for (let i = 0; i < g.attributes["position"]!.count; i += 2) {
        if (used && !used.has(i)) continue;
        let arm = 0;
        for (let k = 0; k < 4; k++) if (limb[si.getComponent(i, k)]) arm += sw.getComponent(i, k);
        if (arm > 0.5) continue;
        out.push(i);
      }
      return out;
    };
    for (const rig of ["police", "terrorist"] as const) {
      const source = outfitSource(gltf.scene, rig)!;
      const whole = new THREE.SkinnedMesh(source.geometry, source.material);
      whole.bind(source.skeleton, source.bindMatrix);
      // A part of it drawn (as the battle royale draws an outfit without its vest).
      const triangles = source.geometry.index!.count / 3;
      const vestless = new THREE.SkinnedMesh(source.geometry.clone(), source.material);
      vestless.geometry.setDrawRange(0, Math.floor(triangles * 0.8) * 3);
      vestless.bind(source.skeleton, source.bindMatrix);
      for (const m of [whole, vestless]) {
        const points = backPoints(m);
        expect(points.length).toBeGreaterThan(1000);
        expect(Array.from(points)).toEqual(before(m));
        expect(backPoints(m)).toBe(points);
      }
      expect(backPoints(vestless).length).toBeLessThan(backPoints(whole).length);
      // A new range: worked out again.
      vestless.geometry.setDrawRange(0, Math.floor(triangles * 0.5) * 3);
      expect(Array.from(backPoints(vestless))).toEqual(before(vestless));
    }
  });

  it("flags a geometry's drawn corners once per geometry and range", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(3 * 8), 3));
    expect(drawnCorners(g)).toBeNull(); // no index: everything
    g.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
    expect(drawnCorners(g)).toBeNull(); // no range: everything
    g.setDrawRange(0, 6);
    const flags = drawnCorners(g)!;
    expect(Array.from(flags)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(drawnCorners(g)).toBe(flags);
    g.setDrawRange(3, 6);
    expect(Array.from(drawnCorners(g)!)).toEqual([0, 1, 1, 1, 1, 1, 1, 0]);
  });

  it("bounds an outfit by its file's own sphere, skinning none of its vertices", () => {
    const character = clone(gltf.scene.getObjectByName("terrorist-rig")!);
    const source = outfitSource(gltf.scene, "terrorist")!;
    const skinning = vi.spyOn(THREE.SkinnedMesh.prototype, "applyBoneTransform");
    const bound = bindOutfit(
      source,
      character,
      { noVest: true },
      outfitLods(gltf.scene, "terrorist"),
    )!;
    expect(skinning).not.toHaveBeenCalled();
    skinning.mockRestore();
    const sphere = bound.mesh.boundingSphere!;
    expect(sphere).not.toBe(source.geometry.boundingSphere); // (a copy: three may skin into it)
    expect(sphere.equals(source.geometry.boundingSphere!)).toBe(true);
    expect(sphere.radius).toBeGreaterThan(0.3);
    expect(sphere.radius).toBeLessThan(3);
    // The levels share it, and so does the next wearer.
    const levels = skinnedMeshes(character).filter((m) => m.name.startsWith("skin-outfit-lod"));
    expect(levels.length).toBe(3);
    for (const m of levels) expect(m.boundingSphere).toBe(sphere);
    const again = bindOutfit(source, clone(gltf.scene.getObjectByName("terrorist-rig")!), {
      noVest: true,
    })!;
    expect(again.mesh.boundingSphere).toBe(sphere);
  });
});

describe("outfits put on in a match", () => {
  it("one every other frame (the gear is fitted in between), every frame when frames are long", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const renderer = {
      compileAsync: () => Promise.resolve(),
      initTexture: () => {},
    } as unknown as THREE.WebGLRenderer;
    const skins = startSkinPipeline({
      renderer,
      camera: new THREE.PerspectiveCamera(),
      scene: new THREE.Scene(),
    });
    const frames = async (n: number, ms: number) => {
      const on: number[] = [];
      let frame = 0;
      const waiting = Array.from({ length: 3 }, () => skinBindSlot().then(() => on.push(frame)));
      for (; frame < n; frame++) {
        now += ms;
        skins.step();
        await new Promise((r) => setTimeout(r, 0));
      }
      await Promise.all(waiting);
      return on;
    };
    try {
      expect(await frames(6, 16)).toEqual([0, 2, 4]);
      // After a quiet spell the first goes on at once; frames over 100 ms take one each.
      now += 1000;
      expect(await frames(3, 120)).toEqual([0, 1, 2]);
    } finally {
      skins.dispose();
      clock.mockRestore();
    }
  });
});
