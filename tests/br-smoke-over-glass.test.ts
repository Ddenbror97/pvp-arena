import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { islandPanes, paneOwners } from "@/lib/fps/br/panes";
import { createPaneRenderer } from "@/lib/fps/br/pane-renderer";
import { makeSprites, softMaterial } from "@/lib/fps/grenades/grenade-world-view";
import type { Placement } from "@/lib/fps/br/layout";

/**
 * Owner, 2026-11-30: "i see windows thro the smoke". See-through things draw in the order they
 * are given before their distance: the window glass (order 1) drew after the smoke cloud's
 * puffs (order 0), so every window of a building behind the cloud showed through it, a line of
 * light squares across the smoke (and, with it, where the building was). The puffs now draw
 * after every other see-through thing of the world.
 */
describe("a smoke cloud in front of a building", () => {
  it("draws after the window glass, the laser and the impacts", () => {
    const places = [{ model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" }] as Placement[];
    const scene = new THREE.Scene();
    createPaneRenderer(scene, islandPanes(places), () => true, {
      owner: paneOwners(places),
      drawn: () => true,
    });
    const glass = scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh);
    expect(glass.length).toBeGreaterThan(0);
    const puffs = makeSprites(8, softMaterial({ uTime: { value: 0 } })).mesh;
    expect(puffs.material.transparent).toBe(true);
    for (const pane of glass) expect(puffs.renderOrder).toBeGreaterThan(pane.renderOrder);
    // (The laser's beam and the bullet impacts' sparks, rings and puffs: orders 1 to 3.)
    expect(puffs.renderOrder).toBeGreaterThan(3);
  });
});
