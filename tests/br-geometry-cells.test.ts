import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { batchCells, cutIntoCells } from "@/lib/fps/br/geometry-cells";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { pavedLots } from "@/lib/fps/br/layout";
import { createStructures, ROAD_CELL, ROAD_LIFT } from "@/lib/fps/br/structures-renderer";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

/**
 * The roads and the bridges cut into ground cells (Intel UHD breakdown, 2026-11-28: as two
 * meshes spanning the island, all 789,748 triangles of them were drawn every frame from
 * anywhere, 1.6–2.2 ms of 17–21 ms GPU time). The cut must change nothing that is drawn, only
 * leave out what is out of view.
 */
const buffer = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
/** Every triangle of a geometry as text (its corners' attributes, in order), sorted. */
function triangles(g: THREE.BufferGeometry) {
  const names = Object.keys(g.attributes).sort();
  const n = g.index ? g.index.count : g.getAttribute("position").count;
  const out: string[] = [];
  for (let t = 0; t < n; t += 3) {
    let s = "";
    for (let k = 0; k < 3; k++) {
      const v = g.index ? g.index.getX(t + k) : t + k;
      for (const name of names) {
        const a = g.getAttribute(name);
        for (let c = 0; c < a.itemSize; c++) s += `${a.array[v * a.itemSize + c]},`;
      }
      s += "|";
    }
    out.push(s);
  }
  return out.sort();
}
/** A strip of quads across the ground with a second attribute, indexed or not. */
function strip(indexed: boolean) {
  const pos: number[] = [],
    mark: number[] = [],
    index: number[] = [];
  for (let i = 0; i < 400; i++) {
    const x = i * 13 - 2600,
      z = Math.sin(i * 0.05) * 900;
    const y = 10 + Math.cos(i * 0.1) * 4;
    const base = pos.length / 3;
    pos.push(x, y, z, x + 13, y, z, x + 13, y, z + 6, x, y, z + 6);
    mark.push(i, i + 0.25, i + 0.5, i + 0.75);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("mark", new THREE.Float32BufferAttribute(mark, 1));
  g.setIndex(index);
  return indexed ? g : g.toNonIndexed();
}

describe("a mesh cut into ground cells", () => {
  for (const indexed of [true, false])
    it(`keeps every triangle as it was, each in one cell (${indexed ? "indexed" : "not indexed"})`, () => {
      const whole = strip(indexed);
      const cells = cutIntoCells(whole, 512);
      expect(cells.length).toBeGreaterThan(8);
      expect(cells.flatMap(triangles).sort()).toEqual(triangles(whole));
      for (const c of cells) {
        expect(!!c.index).toBe(indexed);
        // Its own vertices only, and bounds that hold them: a cell and a triangle's reach.
        const p = c.getAttribute("position");
        if (indexed) expect(p.count).toBeLessThanOrEqual(c.index!.count);
        expect(c.boundingSphere!.radius).toBeLessThan(512);
        for (let v = 0; v < p.count; v++)
          expect(
            c.boundingSphere!.center.distanceTo(new THREE.Vector3(p.getX(v), p.getY(v), p.getZ(v))),
          ).toBeLessThanOrEqual(c.boundingSphere!.radius + 1e-3);
      }
      // The same cut every time.
      expect(cutIntoCells(whole, 512).map((c) => c.getAttribute("position").count)).toEqual(
        cells.map((c) => c.getAttribute("position").count),
      );
    });

  it("widens the cells' bounds by what the shader may move a vertex", () => {
    const whole = strip(true);
    const tight = cutIntoCells(whole, 512),
      padded = cutIntoCells(whole, 512, 8);
    padded.forEach((c, i) => {
      expect(c.boundingSphere!.radius).toBeCloseTo(tight[i]!.boundingSphere!.radius + 8, 4);
      expect(c.boundingBox!.max.y).toBeCloseTo(tight[i]!.boundingBox!.max.y + 8, 4);
    });
  });

  it("is one object and one draw call, the cells left out one by one", () => {
    const whole = strip(true);
    const cells = cutIntoCells(whole, 512);
    const count = cells.length;
    const batch = batchCells(cells, new THREE.MeshBasicMaterial(), "strip");
    expect(batch.isBatchedMesh).toBe(true);
    expect(batch.name).toBe("strip");
    expect(batch.perObjectFrustumCulled).toBe(true);
    // (Its own bounds are everything's: never the reason it is left out.)
    expect(batch.frustumCulled).toBe(false);
    expect(batch.sortObjects).toBe(false);
    expect(batch.instanceCount).toBe(count);
    // The batch's geometry is the mesh that was, its triangles regrouped.
    expect(triangles(batch.geometry)).toEqual(triangles(whole));
  });
});

describe("the island's roads and bridges", () => {
  let hf: Heightfield;
  let structures: ReturnType<typeof createStructures>;
  beforeAll(async () => {
    const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8"));
    const collision = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"));
    hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
    const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
    const island = buildIsland(hf, cover, meta, collision);
    structures = createStructures(meta, hf, pavedLots(island.layout, meta));
  }, 120_000);

  it("are two draws, as before, with nothing left out of them", () => {
    expect(structures.root.children.map((c) => c.name)).toEqual(["br-bridges", "br-runways"]);
    const roads = structures.root.getObjectByName("br-runways") as THREE.BatchedMesh,
      bridges = structures.root.getObjectByName("br-bridges") as THREE.BatchedMesh;
    expect(roads.isBatchedMesh && bridges.isBatchedMesh).toBe(true);
    // (The counts of the meshes before the cut, 2026-11-28; the hospital quarter's seven streets
    // round the campus, 2026-12-05, 3,432 more.)
    expect(roads.geometry.index!.count / 3).toBe(708_578);
    expect(bridges.geometry.getAttribute("position").count / 3).toBe(84_602);
    // One material each, as it was (the roads' shader, the bridges' own).
    expect(roads.material).not.toBe(bridges.material);
  });

  it("draw well under half of their triangles from the ground, over a full turn", () => {
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 14000);
    const frustum = new THREE.Frustum(),
      matrix = new THREE.Matrix4(),
      sphere = new THREE.Sphere();
    const batches = ["br-runways", "br-bridges"].map(
      (name) => structures.root.getObjectByName(name) as THREE.BatchedMesh,
    );
    const total = 705_146 + 84_602;
    // (Forest, Downtown, Forgotten Ruins, Northstar, the military base, the field.)
    for (const [x, z] of [
      [-1125, 125],
      [1300, 420],
      [2420, 1790],
      [-3229, -3568],
      [1119, 1602],
      [1700, -2700],
    ] as const) {
      const eye = hf.heightAt(x, z) + 1.6;
      let sum = 0;
      const turns = 36;
      for (let k = 0; k < turns; k++) {
        const a = (k / turns) * Math.PI * 2;
        camera.position.set(x, eye, z);
        camera.lookAt(x + Math.sin(a) * 10, eye - 0.4, z + Math.cos(a) * 10);
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
          matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        let drawn = 0;
        for (const batch of batches)
          for (let i = 0; i < batch.instanceCount; i++) {
            // (One instance a cell, added in the cells' order: instance i is geometry i.)
            if (!frustum.intersectsSphere(batch.getBoundingSphereAt(i, sphere)!)) continue;
            const range = batch.getGeometryRangeAt(i)!;
            drawn += (range.indexCount > 0 ? range.indexCount : range.vertexCount) / 3;
          }
        sum += drawn;
      }
      // Over a full turn. (One heading can still take in nearly all of it: from Northstar's
      // corner, looking across the island, 97 %.)
      expect(sum / turns / total, `${x}, ${z}`).toBeLessThan(0.45);
    }
  });

  it("allow in the roads' cells for the rise their shader gives a far road", () => {
    const roads = structures.root.getObjectByName("br-runways") as THREE.BatchedMesh;
    const position = roads.geometry.getAttribute("position");
    const sphere = new THREE.Sphere(),
      v = new THREE.Vector3();
    let cells = 0;
    for (let i = 0; i < roads.instanceCount; i++) {
      roads.getBoundingSphereAt(i, sphere);
      const range = roads.getGeometryRangeAt(i)!;
      cells++;
      // A cell and the reach of the triangles whose centres are in it, and the rise.
      expect(sphere.radius).toBeLessThan(ROAD_CELL * 1.2);
      for (let k = range.vertexStart; k < range.vertexStart + range.vertexCount; k += 37) {
        v.set(position.getX(k), position.getY(k) + ROAD_LIFT.max, position.getZ(k));
        expect(sphere.center.distanceTo(v)).toBeLessThanOrEqual(sphere.radius + 1e-2);
      }
    }
    expect(cells).toBeGreaterThan(40);
    expect(cells).toBeLessThan(160);
  });
});
