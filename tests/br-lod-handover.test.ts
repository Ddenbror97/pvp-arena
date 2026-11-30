import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { islandPanes, paneOwners } from "@/lib/fps/br/panes";
import { createPaneRenderer } from "@/lib/fps/br/pane-renderer";
import {
  applyInteriorStyle,
  INTERIOR_WALLS,
  ROOM_SHADE,
  roomShade,
} from "@/lib/fps/br/interior-style";
import { RINGS } from "@/lib/fps/br/props-renderer";
import { VIEW_RANGE, viewParams } from "@/lib/fps/br/br-settings";
import type { Placement } from "@/lib/fps/br/layout";

/**
 * Owner, 2026-11-30: "player approaches any building and the building quickly change design
 * outside/inside super fast … its like a flash". Two things, both at the moment a building's
 * near LOD takes over from its middle one (scripts/br/explorer/lod-walk.mjs, frame by frame):
 *  - its windows' panes came one to four frames after it, the lit rooms showing white through
 *    every opening meanwhile;
 *  - its rooms, lit as if in full sun, showed through the glass in each house's own paint,
 *    which the one picture its model's middle and far LODs are could not match.
 */
describe("a building's near LOD taking over", () => {
  const places = [
    { model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" },
    { model: "house", x: 40, y: 0, z: 0, turn: 0, poi: "t" },
  ] as Placement[];
  const set = islandPanes(places);
  // (The windows' draw is the first the pane renderer adds to the scene.)
  const windowsOf = (scene: THREE.Scene) =>
    scene.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;

  it("has its windows' glass in the same frame", () => {
    const scene = new THREE.Scene();
    const near = new Set<number>();
    let changes = 0;
    const panes = createPaneRenderer(
      scene,
      set,
      (i) => near.has(i),
      { owner: paneOwners(places), drawn: () => true },
      () => changes,
    );
    const windows = windowsOf(scene);
    const each = set.placement.filter((p) => p === 0).length;
    expect(each).toBeGreaterThan(3);
    panes.update(16);
    panes.follow();
    expect(windows.count).toBe(0);
    // The first house takes its near LOD in this frame's LOD pass: its glass with it, with no
    // frame drawn between.
    near.add(0);
    changes++;
    panes.follow();
    expect(windows.count).toBe(each);
    // And goes with it.
    near.delete(0);
    near.add(1);
    changes++;
    panes.follow();
    expect(windows.count).toBe(set.placement.filter((p) => p === 1).length);
  });

  it("does not rewrite the windows in a frame where no building changed LOD", () => {
    const scene = new THREE.Scene();
    const near = new Set<number>([0]);
    const panes = createPaneRenderer(
      scene,
      set,
      (i) => near.has(i),
      { owner: paneOwners(places), drawn: () => true },
      () => 0,
    );
    const windows = windowsOf(scene);
    panes.update(16);
    for (let f = 0; f < 5; f++) panes.update(16);
    const version = windows.instanceMatrix.version;
    for (let f = 0; f < 20; f++) {
      panes.update(16);
      panes.follow();
    }
    expect(windows.instanceMatrix.version).toBe(version);
  });

  it("finds its rooms in shade already, whatever the view distance", () => {
    // In full shade before the near ring, at every view distance's scale of it.
    expect(ROOM_SHADE.to).toBeLessThan(1);
    expect(ROOM_SHADE.level).toBeLessThan(0.5);
    for (let m = VIEW_RANGE.min; m <= VIEW_RANGE.max; m += VIEW_RANGE.step) {
      const { detail } = viewParams(m);
      const ring = RINGS["dwelling"]![0] * detail;
      const shade = roomShade(22, ring, RINGS["dwelling"]![0]).value;
      expect(shade.y).toBeLessThan(ring);
      // And never inside the house: no wall of it is as far off as where the shade begins.
      expect(shade.x).toBeGreaterThan(ROOM_SHADE.across * RINGS["dwelling"]![0]);
    }
    // A hall, a hangar, the mall: lit to their far end.
    expect(roomShade(110, RINGS["building"]![0]).value.x).toBeGreaterThan(1e8);
  });

  it("shades a room by its distance from the eye, in the rooms' own shader", () => {
    const material = new THREE.MeshStandardMaterial({ name: INTERIOR_WALLS });
    const shade = roomShade(20, 100);
    applyInteriorStyle(material, "home", null, shade);
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: "#include <common>\n#include <project_vertex>",
      fragmentShader: "#include <common>\n#include <color_fragment>",
    };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms["uBrInShade"]).toBe(shade);
    expect(shader.fragmentShader).toMatch(
      /smoothstep\(uBrInShade\.x, uBrInShade\.y, distance\(cameraPosition, vBrInWorld\)\)/,
    );
  });
});
