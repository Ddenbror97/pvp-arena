import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { airdropContents } from "@/lib/fps/br/airdrops";
import { fitAttachments, type AttachmentMount } from "@/lib/fps/br/attachment-fit";
import { fitsGun, ITEM_IDS, ITEMS, type ItemId } from "@/lib/fps/br/items";
import { CONFIRM_MS } from "@/lib/fps/br/kill-confirm";
import { LOOT, type LootClass } from "@/lib/fps/br/loot";

/**
 * Owner, 2026-11-29: "this should be the only red-dot sight in battle royale, remove the other
 * models and this model take their loot … fix so its more tightly attached on the weapons …
 * build a 15x sniper scope that only can be found in the airdrop box, that will take the 6x
 * scope spot"; and "the Killed pop-up … add 2 seconds to it".
 */
describe("the red dot", () => {
  it("is the one reflex sight: the holographic and reflex sights are gone", () => {
    const optics = ITEM_IDS.filter((id) => ITEMS[id].category === "optic");
    expect(optics.sort()).toEqual(["scope-15x", "scope-4x", "scope-6x", "sight-red"]);
    expect(ITEMS["sight-red"].name).toBe("Red dot sight");
  });

  it("takes the holographic and reflex sights' loot: the same share of the island's optics", () => {
    // Before: red dot common × 0.7, the two others uncommon × 1 each.
    for (const cls of Object.keys(LOOT.rarity) as LootClass[]) {
      const r = LOOT.rarity[cls];
      const before = r.common * 0.7 + 2 * r.uncommon;
      const now =
        r.common * (LOOT.itemWeight["sight-red"] ?? 1) * (LOOT.classItem[cls]?.["sight-red"] ?? 1);
      // (Within 0.01 %: the multipliers are rounded to four places.)
      expect(Math.abs(now / before - 1), cls).toBeLessThan(1e-4);
    }
  });
});

describe("the 15× scope", () => {
  it("is never rolled on the island, and is in every airdrop instead of the 6×", () => {
    expect(LOOT.caps["scope-15x"]).toBe(0);
    for (let id = 0; id < 12; id++) {
      const items = airdropContents(7, id).map((l) => l.item);
      expect(items).toContain("scope-15x");
      expect(items).not.toContain("scope-6x");
    }
    // The 6× is still found on the island.
    expect(LOOT.caps["scope-6x"]).toBeGreaterThan(0);
  });

  it("fits the rifles and the snipers, not the MP5, the Desert Eagle or the SPAS-12", () => {
    for (const gun of ["ak47", "m4", "awp", "hunting"] as const)
      expect(fitsGun(gun, "scope-15x"), gun).toBe(true);
    for (const gun of ["mp5", "deagle", "spas12"] as const)
      expect(fitsGun(gun, "scope-15x"), gun).toBe(false);
    expect(ITEMS["scope-15x"]).toMatchObject({ zoom: 15, reticle: "precision" });
  });

  it("is in the attachment pack (the two sights are not), laid along Z with its base at 0", () => {
    const data = readFileSync("public/fps/br/models/attachments.glb");
    const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()) as {
      nodes: Array<{ name: string; extras?: { size?: number[] } }>;
    };
    const names = gltf.nodes.map((n) => n.name);
    expect(names).toContain("Scope 15x");
    expect(names).not.toContain("Sight 2");
    expect(names).not.toContain("Sight 3");
    const size = gltf.nodes.find((n) => n.name === "Scope 15x")!.extras!.size!;
    // Longest along Z (the barrel), about 31 cm.
    expect(size[2]).toBeGreaterThan(size[0]! * 4);
    expect(size[2]).toBeCloseTo(0.31, 2);
    // (With the Laser Sight since 2026-11-29: 98 kB more.)
    expect(data.byteLength).toBeLessThan(860_000);
  });
});

describe("the KILLED pop-up", () => {
  it("stays 4.6 s (2 s longer), and its CSS animation is as long", () => {
    expect(CONFIRM_MS).toBe(4600);
    const css = readFileSync("src/components/fps/br.css", "utf8");
    expect(css).toMatch(/animation: br-kc 4600ms/);
    expect(css).toMatch(/animation: br-kc-mark 4600ms/);
  });
});

/**
 * Seating (attachment-fit.ts `seatOptic`) on box guns: the fitted optic's underside must bear on
 * the rail, not hover over it. Units are the gun's (2 a metre); the pack's parts are in metres.
 */
describe("optic seating", () => {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, name = "") => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d).translate(x, y, z),
      new THREE.MeshBasicMaterial(),
    );
    m.name = name;
    return m;
  };
  /** A gun (master) with a receiver and `rail` boxes on top, and a mount above the rail. */
  const gun = (rails: THREE.Mesh[]) => {
    const master = new THREE.Group();
    master.add(box(0.12, 0.1, 1.2, 0, 0, 0, "Receiver"));
    for (const r of rails) master.add(r);
    master.updateWorldMatrix(true, true);
    return master;
  };
  /** The pack's part for `id`: an optic of `parts` (metres), base at y 0. */
  const optic = (parts: THREE.Mesh[]) => {
    const g = new THREE.Group();
    for (const p of parts) g.add(p);
    return g;
  };
  const fit = (master: THREE.Object3D, id: ItemId, template: THREE.Object3D, railTop: number) => {
    const mount: AttachmentMount = {
      master,
      rail: new THREE.Vector3(0, railTop + 0.004, 0),
      muzzle: new THREE.Vector3(0, 0, -0.6),
      bareMuzzle: new THREE.Vector3(0, 0, -0.6),
      hide: [],
    };
    const parts = new Map([
      [(ITEMS[id] as { mesh: string }).mesh.replace(/[\s_.]/g, "").toLowerCase(), template],
    ]);
    const t0 = performance.now();
    const { opticMesh } = fitAttachments(mount, "ak47", parts, id, null);
    const ms = performance.now() - t0;
    master.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(opticMesh!);
    return { bottom: b.min.y, ms };
  };

  it("brings a red dot hovering 2 mm over a flat rail down onto it", () => {
    // Rail top at y 0.08 (the receiver's top is 0.05); the mount point 2 mm (0.004) above it.
    const master = gun([box(0.04, 0.03, 0.3, 0, 0.065, 0)]);
    const { bottom, ms } = fit(
      master,
      "sight-red",
      optic([box(0.03, 0.02, 0.04, 0, 0.01, 0)]),
      0.08,
    );
    // On it: within a quarter of a millimetre (0.0005 gun units).
    expect(Math.abs(bottom - 0.08)).toBeLessThanOrEqual(0.0005 + 1e-6);
    expect(ms).toBeLessThan(50);
  });

  it("on a rail with a hump at one end, sits on the rail and lets the hump into its base", () => {
    // The AK's side-mount strip: a 3 mm hump (0.006) under the rear quarter of the base.
    const master = gun([box(0.04, 0.03, 0.3, 0, 0.065, 0), box(0.04, 0.006, 0.02, 0, 0.083, 0.03)]);
    const { bottom } = fit(master, "sight-red", optic([box(0.03, 0.02, 0.04, 0, 0.01, 0)]), 0.086);
    // Down on the rail itself (0.08), not held up on the hump (0.086).
    expect(bottom).toBeLessThan(0.0815);
    expect(bottom).toBeGreaterThan(0.0795);
  });

  it("a clamp straddling a narrow rail bears on the rail's top, not on its jaws", () => {
    // Rail 1 cm wide (0.02) with its top at 0.08; the scope's two rings each have jaws 15 mm
    // either side of centre reaching 5 mm below the underside between them.
    const master = gun([box(0.02, 0.03, 0.4, 0, 0.065, 0)]);
    const ring = (z: number) => [
      box(0.004, 0.005, 0.01, -0.0075, 0.0025, z),
      box(0.004, 0.005, 0.01, 0.0075, 0.0025, z),
      box(0.019, 0.004, 0.01, 0, 0.007, z),
    ];
    const template = optic([...ring(-0.05), ...ring(0.05), box(0.03, 0.03, 0.27, 0, 0.03, 0)]);
    const { bottom } = fit(master, "scope-6x", template, 0.08 + 0.01);
    // The underside between the jaws (0.005 m above their bottom: 0.01 units) on the rail top.
    expect(bottom + 0.01).toBeCloseTo(0.08, 3);
  });
});
