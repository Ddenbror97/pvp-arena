import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { islandPanes, paneOwners } from "@/lib/fps/br/panes";
import { createPaneRenderer } from "@/lib/fps/br/pane-renderer";
import type { Placement } from "@/lib/fps/br/layout";

/**
 * Owner, 2026-11-23: "the glass in the windows we built to buildings is spinning and not
 * sitting correctly". The shards of a broken pane and the whole panes shared one scratch
 * rotation and size: after a break every window drawn took the last shard's spin.
 */
describe("window glass after a pane breaks", () => {
  const places = [
    { model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" },
    { model: "condo-floor", x: 60, y: 0, z: 0, turn: 1, poi: "t" },
    { model: "bauhaus-block", x: -60, y: 2, z: 30, turn: 3, poi: "t" },
  ] as Placement[];
  const set = islandPanes(places);

  it("keeps every pane square and in its opening while the shards fly", () => {
    expect(set.count).toBeGreaterThan(30);
    const scene = new THREE.Scene();
    const panes = createPaneRenderer(scene, set, () => true, {
      owner: paneOwners(places),
      drawn: () => true,
    });
    const meshes = scene.children.filter(
      (o) => (o as THREE.InstancedMesh).isInstancedMesh,
    ) as THREE.InstancedMesh[];
    // A window of the house and a planned pane of the storey, with shards.
    const window = set.placement.findIndex((p) => p === 0);
    const planned = set.placement.findIndex((p, i) => p < 0 && paneOwners(places)[i] === 1);
    expect(window).toBeGreaterThanOrEqual(0);
    expect(planned).toBeGreaterThanOrEqual(0);
    panes.update(16);
    panes.apply([window, planned], true);
    const m = new THREE.Matrix4(),
      pos = new THREE.Vector3(),
      size = new THREE.Vector3();
    let checked = 0,
      shards = 0;
    // Half a second of shards in flight, the windows rewritten every few frames.
    for (let f = 0; f < 30; f++) {
      panes.update(16);
      for (const mesh of meshes) {
        if (mesh.geometry.type === "PlaneGeometry") {
          shards = Math.max(shards, mesh.count);
          continue;
        }
        for (let k = 0; k < mesh.count; k++) {
          mesh.getMatrixAt(k, m);
          // (Only whole panes are in the buffers: a broken one is not drawn at all.)
          expect(m.determinant(), `frame ${f}`).toBeGreaterThan(0);
          // No spin: the sheet lies along the world's axes (each of its own along one of
          // them), so what it covers is a box in the world: its centre and its extent.
          const e = m.elements;
          size.set(0, 0, 0);
          for (let c = 0; c < 3; c++) {
            const along = [e[c * 4]!, e[c * 4 + 1]!, e[c * 4 + 2]!].map(Math.abs);
            expect(along.filter((x) => x > 1e-9).length, `frame ${f}`).toBe(1);
            size.x += along[0]!;
            size.y += along[1]!;
            size.z += along[2]!;
          }
          pos.setFromMatrixPosition(m);
          // Somewhere a pane is: its box' centre and extent.
          let match = false;
          for (let id = 0; id < set.count && !match; id++) {
            const b = set.boxes.subarray(id * 6, id * 6 + 6);
            if (
              Math.abs((b[0]! + b[3]!) / 2 - pos.x) < 1e-3 &&
              Math.abs((b[1]! + b[4]!) / 2 - pos.y) < 1e-3 &&
              Math.abs((b[2]! + b[5]!) / 2 - pos.z) < 1e-3
            ) {
              match =
                Math.abs(b[4]! - b[1]! - size.y) < 1e-3 &&
                size.x <= b[3]! - b[0]! + 1e-3 &&
                size.z <= b[5]! - b[2]! + 1e-3 &&
                Math.max(size.x, size.z) > 0.2;
            }
          }
          expect(match, `frame ${f}: a pane that is not where any pane is`).toBe(true);
          checked++;
        }
      }
    }
    expect(shards).toBeGreaterThan(20);
    expect(checked).toBeGreaterThan(set.count * 20);
    panes.dispose();
  });
});

/**
 * On a route at speed through Downtown the buildings' windows were laid out again and sent to
 * the GPU whole at every LOD change anywhere (2.9 MB in two frames of three: 4.2 GB in 43 s
 * on the owner's Intel UHD, where the frames waited on it). Now only when a building's windows
 * come or go, or one breaks; and then the same windows as before, in the same order.
 */
describe("window glass and LOD changes", () => {
  const places = [
    { model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" },
    { model: "bauhaus-block", x: -60, y: 2, z: 30, turn: 3, poi: "t" },
    { model: "house", x: 80, y: 0, z: -40, turn: 2, poi: "t" },
  ] as Placement[];
  const set = islandPanes(places);

  it("sends the windows again only when a building's windows come or go, or one breaks", () => {
    const near = [true, true, false];
    let changes = 0;
    const scene = new THREE.Scene();
    const panes = createPaneRenderer(
      scene,
      set,
      (p) => near[p]!,
      null,
      () => changes,
    );
    const windows = scene.getObjectByName("br-panes-windows") as THREE.InstancedMesh;
    const per = (p: number) => [...set.placement].filter((x) => x === p).length;
    expect(per(0)).toBeGreaterThan(3);
    expect(per(2)).toBeGreaterThan(3);
    panes.update(16);
    panes.follow();
    const laidOut = () => {
      const m = new THREE.Matrix4(),
        out: number[][] = [];
      for (let k = 0; k < windows.count; k++) {
        windows.getMatrixAt(k, m);
        out.push([...m.elements]);
      }
      return out;
    };
    expect(windows.count).toBe(per(0) + per(1));
    const sent = () => windows.instanceMatrix.version;
    const first = laidOut(),
      v0 = sent();
    // Sixty frames, a LOD change somewhere in every one of them (trees, props, other
    // buildings): nothing is sent.
    for (let f = 0; f < 60; f++) {
      changes++;
      panes.follow();
      panes.update(16);
    }
    expect(sent()).toBe(v0);
    // A building's windows come: sent once, the others as they were, the newcomer's after.
    near[2] = true;
    changes++;
    panes.follow();
    expect(sent()).toBe(v0 + 1);
    expect(windows.count).toBe(per(0) + per(1) + per(2));
    expect(laidOut().slice(0, first.length)).toEqual(first);
    // One of them breaks: sent once more, and it is gone.
    const id = [...set.placement].findIndex((p) => p === 1);
    panes.apply([id], false);
    panes.update(16);
    expect(sent()).toBe(v0 + 2);
    expect(windows.count).toBe(per(0) + per(1) + per(2) - 1);
    panes.dispose();
  });
});
