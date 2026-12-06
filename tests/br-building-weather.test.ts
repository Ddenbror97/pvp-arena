import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createBuildingWeather,
  districtAt,
  districtOf,
  districtPixels,
  DISTRICT_IDS,
  DISTRICTS,
  maskPixels,
  ORIGIN,
  palettePixels,
  WEATHER,
  weathers,
} from "@/lib/fps/br/building-weather";
import { floorLevels, INTERIOR_FLOORS } from "@/lib/fps/br/interior-style";
import meta from "../public/fps/br/world.v7.json";

const world = meta as unknown as Parameters<typeof districtPixels>[0];

describe("building weather", () => {
  it("gives every named place a district that exists", () => {
    for (const poi of world.pois) expect(DISTRICTS[districtOf(poi)]).toBeDefined();
    const used = new Set(world.pois.map(districtOf));
    // Each kind of place reads as its own: nothing left on one treatment for the whole island.
    expect(used.size).toBeGreaterThanOrEqual(8);
  });

  it("puts a place's middle in its own district and the open sea in the country's", () => {
    for (const poi of world.pois) {
      const nearer = world.pois.some(
        (o) => o !== poi && Math.hypot(o.x - poi.x, o.z - poi.z) / o.radius < 0.02,
      );
      if (!nearer) expect(districtAt(world, poi.x, poi.z)).toBe(districtOf(poi));
    }
    expect(districtAt(world, 4990, 4990)).toBe("rural");
  });

  it("keeps every paint muted: nothing saturated, nothing near black or pure white", () => {
    for (const [id, d] of Object.entries(DISTRICTS))
      for (const p of d.paints) {
        const hi = Math.max(...p),
          lo = Math.min(...p);
        expect((hi - lo) / hi, `${id} ${p}`).toBeLessThan(0.67);
        expect(hi, `${id} ${p}`).toBeLessThanOrEqual(0.9);
        expect(hi, `${id} ${p}`).toBeGreaterThan(0.36);
      }
  });

  it("packs the district map and the palette as the shader reads them", () => {
    const map = districtPixels(world);
    expect(map.length).toBe(WEATHER.map * WEATHER.map * 4);
    for (let i = 0; i < map.length; i += 4) {
      const row = Math.floor(map[i + 1]! / 8);
      expect(row).toBeLessThan(DISTRICT_IDS.length);
      const d = DISTRICTS[DISTRICT_IDS[row]!]!;
      expect(map[i]).toBe(Math.round(d.age * 255));
      expect(Math.floor((map[i + 1]! % 8) / 4)).toBe(d.brick);
      expect(map[i + 1]! % 4).toBe(d.peel);
    }
    expect(palettePixels().length).toBe(WEATHER.colours * DISTRICT_IDS.length * 4);
  });

  it("makes the same mask every time, each pattern over the whole range about its middle", () => {
    const a = maskPixels(),
      b = maskPixels();
    expect(a).toEqual(b);
    for (let c = 0; c < 4; c++) {
      let lo = 255,
        hi = 0,
        sum = 0;
      for (let i = c; i < a.length; i += 4) {
        lo = Math.min(lo, a[i]!);
        hi = Math.max(hi, a[i]!);
        sum += a[i]!;
      }
      expect(lo).toBe(0);
      expect(hi).toBe(255);
      const mean = sum / (a.length / 4);
      expect(mean).toBeGreaterThan(100);
      expect(mean).toBeLessThan(156);
    }
    // Tileable: the last column continues into the first without a step.
    const n = WEATHER.mask;
    let step = 0;
    for (let y = 0; y < n; y++) step += Math.abs(a[(y * n + n - 1) * 4]! - a[y * n * 4]!);
    expect(step / n).toBeLessThan(12);
  });

  it("weathers buildings and leaves rock, ships, poles and paint on the ground alone", () => {
    for (const id of ["ns-colonial", "house", "factory-hall", "mb-wall", "barracks", "brick-shop"])
      expect(weathers(id, "building"), id).toBe(true);
    for (const id of [
      "quarry-face",
      "cargo-ship",
      "power-pole",
      "ew-yard-lines",
      "pitch-lines",
      "a320",
      "condo-floor",
      "office-roof-a",
      "brick-lobby",
      "sky-spire-floor",
      "sky-terrace-lobby",
      "sky-basalt-roof",
    ])
      expect(weathers(id, "structure"), id).toBe(false);
    expect(weathers("ns-colonial", "prop")).toBe(false);
  });

  it("carries a placement's origin on a mesh that sits anywhere in its model", () => {
    const weather = createBuildingWeather(world);
    const geometry = new THREE.BufferGeometry();
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(4, 2, -6),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
      new THREE.Vector3(0.01, 0.01, 0.01),
    );
    weather.place(geometry, local);
    const o = geometry.getAttribute(ORIGIN);
    // The mesh's matrix takes it back to the model's origin.
    const back = new THREE.Vector3(o.getX(0), o.getY(0), o.getZ(0)).applyMatrix4(local);
    expect(back.length()).toBeLessThan(1e-4);
    // One value for all instances.
    expect((o as THREE.InstancedBufferAttribute).meshPerAttribute).toBeGreaterThan(1e6);
    weather.dispose();
  });

  it("leaves glass, glowing and interior materials to their own shaders", () => {
    const weather = createBuildingWeather(world);
    const wall = new THREE.MeshStandardMaterial({ name: "ns-colonial-siding" });
    expect(weather.suits(wall)).toBe(true);
    for (const name of ["cottage-white-glass", INTERIOR_FLOORS, "Interior walls and ceiling"])
      expect(weather.suits(new THREE.MeshStandardMaterial({ name }))).toBe(false);
    expect(weather.suits(new THREE.MeshStandardMaterial({ transparent: true }))).toBe(false);
    expect(weather.suits(new THREE.MeshStandardMaterial({ emissive: 0xffffff }))).toBe(false);
    expect(weather.suits(new THREE.MeshBasicMaterial())).toBe(false);
    weather.dispose();
  });

  it("finds a model's floors from its floor surfaces, wherever its meshes sit", () => {
    const floor = (y: number, size: number) => {
      const g = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: INTERIOR_FLOORS }));
      // (Stored small and scaled up by its node, as the compressed models are.)
      g.scale(0.01, 0.01, 0.01);
      m.scale.setScalar(100);
      m.position.y = y;
      return m;
    };
    const model = new THREE.Group();
    // A step (too small to be a floor) and a wall are not floors.
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 3),
      new THREE.MeshStandardMaterial({ name: INTERIOR_FLOORS }),
    );
    model.add(floor(0.2, 6), floor(3.1, 6), floor(1.6, 1), wall);
    model.updateMatrixWorld(true);
    expect(floorLevels(model)).toEqual([0.2, 3.1]);
  });
});
