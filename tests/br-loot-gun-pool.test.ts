import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { itemCode } from "@/lib/fps/br/loot-world";
import { createLootRenderer } from "@/lib/fps/br/loot-renderer";
import type { ItemId } from "@/lib/fps/br/items";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * A rifle as the loot renderer needs one: a receiver whose top is not level (a ridge along the
 * middle), the barrel's tip, and for the AK its side rail hanging a centimetre over the cover.
 */
function rifle(rail: boolean) {
  const scene = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial();
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.6), steel);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.005, 0.05), steel);
  ridge.position.y = 0.0425;
  scene.add(receiver, ridge);
  if (rail) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.2), steel);
    strip.name = "OpticRailAdapterGeometry";
    strip.position.y = 0.045 + 0.005 + 0.012;
    scene.add(strip);
  }
  const tip = new THREE.Object3D();
  tip.name = "MuzzleDeviceTip";
  tip.position.z = -0.35;
  scene.add(tip);
  return scene;
}

/** The loot renderer with the two rifles above for its AK and M4 (nothing else loads). */
function lootWithRifles() {
  // (The loot's own pictures, a tablet's screen among them, are drawn on canvases: any call
  // on one answers with another such stand-in.)
  const blank: unknown = new Proxy(function () {}, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : blank),
    set: () => true,
    apply: () => blank,
  });
  vi.stubGlobal("document", { createElement: () => blank });
  const loader = {
    loadAsync: async (url: string) => {
      if (url.includes("ak47-world")) return { scene: rifle(true) };
      if (url.includes("m4a1-world")) return { scene: rifle(false) };
      throw new Error("not in this test");
    },
  } as unknown as GLTFLoader;
  return createLootRenderer(new THREE.Scene(), loader, "https://example.test/");
}

test("a pooled AK takes its seated rail from the model it is cloned from", async () => {
  const rays = vi.spyOn(THREE.Raycaster.prototype, "intersectObjects");
  const loot = lootWithRifles();
  await loot.ready;
  // The rail was measured: once, on the model itself.
  const measured = rays.mock.calls.length;
  expect(measured).toBeGreaterThan(0);

  // (Each with a muzzle device: a gun with nothing fitted is drawn instanced, not pooled.)
  const row = (id: number, item: ItemId, x: number) =>
    [
      id,
      itemCode(item),
      x,
      0,
      (id % 6) * 2,
      1,
      -1,
      -1,
      -1,
      itemCode("compensator"),
      -1,
      -1,
      0,
    ] as never;
  // Two fields of guns half a kilometre apart, each more than the pool holds of one kind.
  loot.apply({
    add: [
      ...Array.from({ length: 30 }, (_, k) => row(1 + k, "ak47", k)),
      ...Array.from({ length: 30 }, (_, k) => row(101 + k, "m4", 500 + k)),
    ],
    del: [],
  });
  const pooled = () => {
    const guns: THREE.Object3D[] = [];
    for (const child of loot.root.children)
      if (child.visible && child.getObjectByName("MuzzleDeviceTip")) guns.push(child);
    return guns;
  };
  const risers = (guns: THREE.Object3D[]) =>
    guns.flatMap((g) => {
      const found: THREE.Mesh[] = [];
      g.traverse((o) => {
        if (o.name === "OpticRailRiser") found.push(o as THREE.Mesh);
      });
      return found;
    });
  // Among the AKs, over to the M4s (every pooled model becomes an M4), and back again.
  loot.update(new THREE.Vector3(0, 1.6, 0));
  const first = pooled();
  expect(first).toHaveLength(24);
  const seat = first.map((g) => g.getObjectByName("OpticRailAdapterGeometry")!.position.y);
  loot.update(new THREE.Vector3(515, 1.6, 0));
  expect(pooled().every((g) => !g.getObjectByName("OpticRailAdapterGeometry"))).toBe(true);
  loot.update(new THREE.Vector3(0, 1.6, 0));
  const again = pooled();
  expect(again).toHaveLength(24);
  expect(again.some((g) => first.includes(g))).toBe(false); // (new clones, all of them)

  // No gun was measured again for any of it.
  expect(rays.mock.calls.length).toBe(measured);
  // Each lies with its rail down on the cover (not a centimetre over it), where the first lay.
  expect(new Set(seat.map((y) => y.toFixed(6))).size).toBe(1);
  expect(seat[0]!).toBeLessThan(0.045 + 0.005 + 0.012 - 0.01);
  expect(again.map((g) => g.getObjectByName("OpticRailAdapterGeometry")!.position.y)).toEqual(seat);
  // And has the one riser under it, every clone's the same geometry (nothing new to free).
  expect(risers(again)).toHaveLength(24);
  expect(new Set(risers([...first, ...again]).map((r) => r.geometry)).size).toBe(1);
  loot.dispose();
});

/**
 * A gun lying as it was found, nothing fitted and no skin (most of the loot), is drawn as an
 * instance of its kind's parts: one draw a part for every such gun of the kind, where a model
 * each drew every part (2026-12-07). Fitted or skinned guns keep their own models (the pool).
 */
test("plain guns are drawn instanced, a draw a material for the kind; fitted ones keep the pool", async () => {
  const loot = lootWithRifles();
  await loot.ready;
  const kinds = () =>
    loot.root.children.filter((c) => c.name.startsWith("ground-gun-")) as THREE.InstancedMesh[];
  const ak = kinds().filter((m) => m.name === "ground-gun-ak47");
  const m4 = kinds().filter((m) => m.name === "ground-gun-m4");
  // One instanced mesh for each material a plain gun shows (made at loading: compiled with the
  // rest), its parts of that material joined (final rendering audit, 2026-12-08): these rifles
  // are one material each.
  expect(ak).toHaveLength(1);
  expect(m4).toHaveLength(1);
  for (const m of kinds()) {
    expect(m.count).toBe(0);
    expect(m.visible).toBe(true);
  }
  const plainRow = (id: number, item: ItemId, x: number) =>
    [id, itemCode(item), x, 0, 1, 1, -1, -1, -1, -1, -1, -1, 0] as never;
  const fitted = (id: number, x: number) =>
    [id, itemCode("ak47"), x, 0, 1, 1, -1, -1, -1, itemCode("compensator"), -1, -1, 0] as never;
  loot.apply({
    add: [
      ...Array.from({ length: 20 }, (_, k) => plainRow(1 + k, "ak47", 2 + k)),
      ...Array.from({ length: 3 }, (_, k) => plainRow(40 + k, "m4", -2 - k)),
      fitted(60, 1),
      fitted(61, -1),
      // Further than the 24 nearest: lies as a bar.
      ...Array.from({ length: 5 }, (_, k) => plainRow(80 + k, "ak47", 100 + k)),
    ],
    del: [],
  });
  loot.update(new THREE.Vector3(0, 1.6, 1));
  // The 24 nearest: 19 plain AKs, 3 plain M4s and the two fitted AKs (the pool's models).
  const pooled = loot.root.children.filter(
    (c) => c.visible && c.getObjectByName("MuzzleDeviceTip"),
  );
  expect(pooled).toHaveLength(2);
  for (const m of ak) expect(m.count).toBe(19);
  for (const m of m4) expect(m.count).toBe(3);
  // Each instance stands where a pooled model of it would: its receiver's middle over the gun.
  const receiver = ak[0]!;
  const xs = Array.from({ length: receiver.count }, (_, i) => {
    const m = new THREE.Matrix4();
    receiver.getMatrixAt(i, m);
    return new THREE.Vector3().setFromMatrixPosition(m);
  });
  const near = new Set(Array.from({ length: 19 }, (_, k) => 2 + k));
  for (const p of xs) {
    expect(near.has(Math.round(p.x))).toBe(true);
    expect(p.z).toBeCloseTo(1, 0);
  }
  // Moving off: the kinds are emptied, nothing left drawn.
  loot.update(new THREE.Vector3(5000, 1.6, 0));
  loot.apply({ add: [], del: Array.from({ length: 100 }, (_, k) => k) });
  loot.update(new THREE.Vector3(0, 1.6, 1));
  for (const m of kinds()) expect(m.count).toBe(0);
  loot.dispose();
});

test("a plain gun's instanced parts stand as the parts of a pooled model of it would", async () => {
  const loot = lootWithRifles();
  await loot.ready;
  // A plain AK, and one with a compensator: the pack holds no parts here, so the pooled one
  // shows the plain gun's parts (nothing fitted, the same parts hidden).
  loot.apply({
    add: [
      [1, itemCode("ak47"), 3, 0, 2, 1, -1, -1, -1, -1, -1, -1, 0] as never,
      [2, itemCode("ak47"), -4, 0, 5, 1, -1, -1, -1, itemCode("compensator"), -1, -1, 0] as never,
    ],
    del: [],
  });
  loot.update(new THREE.Vector3(0, 1.6, 0));
  loot.root.updateMatrixWorld(true);
  const pooled = loot.root.children.find((c) => c.visible && c.getObjectByName("MuzzleDeviceTip"))!;
  const parts = loot.root.children.filter(
    (c) => c.name === "ground-gun-ak47",
  ) as THREE.InstancedMesh[];
  expect(pooled).toBeDefined();
  // The pooled model's drawn meshes, each relative to its gun.
  const own: THREE.Mesh[] = [];
  pooled.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) own.push(o as THREE.Mesh);
  });
  expect(own.length).toBeGreaterThanOrEqual(2);
  // One material: its parts joined into one, with the model's material.
  expect(parts).toHaveLength(1);
  const joined = parts[0]!;
  expect(joined.material).toBe(own[0]!.material);
  const gunInverse = pooled.matrixWorld.clone().invert();
  // Its vertices are each of the model's parts in turn, where that part stands in the gun.
  const pos = joined.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  let k = 0;
  for (const m of own) {
    const inGun = gunInverse.clone().multiply(m.matrixWorld);
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++, k++) {
      v.fromBufferAttribute(p, i).applyMatrix4(inGun);
      expect(pos.getX(k)).toBeCloseTo(v.x, 5);
      expect(pos.getY(k)).toBeCloseTo(v.y, 5);
      expect(pos.getZ(k)).toBeCloseTo(v.z, 5);
    }
  }
  expect(pos.count).toBe(k);
  // The instance's matrix is then the gun's own pose.
  const pose = new THREE.Matrix4();
  joined.getMatrixAt(0, pose);
  // And the pose is a placement: no scale, upright on flat ground, at the gun's x and z.
  const position = new THREE.Vector3(),
    scale = new THREE.Vector3(),
    turn = new THREE.Quaternion();
  pose.decompose(position, turn, scale);
  expect(scale.x).toBeCloseTo(1, 6);
  expect(scale.y).toBeCloseTo(1, 6);
  expect(position.x).toBeCloseTo(3, 4);
  expect(position.z).toBeCloseTo(2, 4);
  loot.dispose();
});
