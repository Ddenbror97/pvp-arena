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

test("a pooled AK takes its seated rail from the model it is cloned from", async () => {
  // (The loot's own pictures, a tablet's screen among them, are drawn on canvases: any call
  // on one answers with another such stand-in.)
  const blank: unknown = new Proxy(function () {}, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : blank),
    set: () => true,
    apply: () => blank,
  });
  vi.stubGlobal("document", { createElement: () => blank });
  const rays = vi.spyOn(THREE.Raycaster.prototype, "intersectObjects");
  const loader = {
    loadAsync: async (url: string) => {
      if (url.includes("ak47-world")) return { scene: rifle(true) };
      if (url.includes("m4a1-world")) return { scene: rifle(false) };
      throw new Error("not in this test");
    },
  } as unknown as GLTFLoader;
  const loot = createLootRenderer(new THREE.Scene(), loader, "https://example.test/");
  await loot.ready;
  // The rail was measured: once, on the model itself.
  const measured = rays.mock.calls.length;
  expect(measured).toBeGreaterThan(0);

  const row = (id: number, item: ItemId, x: number) =>
    [id, itemCode(item), x, 0, (id % 6) * 2, 1, -1, -1, -1, -1, -1, -1, 0] as never;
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
