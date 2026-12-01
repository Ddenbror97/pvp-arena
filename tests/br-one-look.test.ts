import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  createBuildingWeather,
  maskPixels,
  meanWear,
  WEAR_MEAN,
  weathers,
} from "../src/lib/fps/br/building-weather";
import {
  drawGlassApart,
  FACADE_GLASS,
  FACADE_LIGHT,
  glassOfAlpha,
} from "../src/lib/fps/br/facade-glass";
import { createFarBuildings, proxyShape } from "../src/lib/fps/br/far-buildings";
import { INTERIOR_FLOORS, INTERIOR_WALLS } from "../src/lib/fps/br/interior-style";
import type { Placement } from "../src/lib/fps/br/layout";
import { createProps, GROUND, RINGS, type ModelManifest } from "../src/lib/fps/br/props-renderer";
import { WORLD_ASSETS } from "../src/lib/fps/br/world";
import meta from "../public/fps/br/world.v6.json";

/**
 * One look at every distance (2026-11-30, owner: "Buildings … are visibly rendered or painted
 * only when the player gets close to them"; "buildings should already be fully rendered,
 * textured, and visually complete before they become visible to the player"; "remember
 * buildings have diffrent colors inside/outside"; at the ruins "ligher green threes that
 * flimmer/change form and buildings that paint when player fly over the forest").
 *
 * Nothing loaded late. A building was three pictures of itself (near, middle and far LOD) that
 * did not agree, a fourth beyond the far ring (its proxy), and its wear came on over the last
 * 400 m. Here: what makes them one.
 */
const pub = (f: string) => path.join(process.cwd(), "public", f);
type Lod = {
  file: string;
  tris: number;
  textureMB: number;
  facade?: boolean;
  farFacade?: boolean;
};
type Entry = { class: string; ring?: string; air?: string; size: number[]; lods: Lod[] };
const manifest = JSON.parse(fs.readFileSync(pub(WORLD_ASSETS.models), "utf8")) as {
  facades: { atlas: string; width: number; height: number };
  farFacades: { atlas: string; width: number; height: number };
  models: Record<string, Entry>;
};
const layoutOf = (revision: string) =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), `art/br/${revision}.json`), "utf8")) as {
    models: Record<string, { rects: number[][]; glass: number[]; means: number[][] }>;
  };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** A GLB without its textures (there is no image decoder here): its meshes as they are. */
function untextured(glb: Buffer): ArrayBuffer {
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length).toString("utf8")) as {
    images?: unknown;
    textures?: unknown;
    samplers?: unknown;
    materials?: Array<Record<string, unknown>>;
  };
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    for (const k of ["normalTexture", "occlusionTexture", "emissiveTexture"]) delete m[k];
    const pbr = m["pbrMetallicRoughness"] as Record<string, unknown> | undefined;
    if (pbr) for (const k of ["baseColorTexture", "metallicRoughnessTexture"]) delete pbr[k];
  }
  let text = Buffer.from(JSON.stringify(json), "utf8");
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + length);
  const out = Buffer.alloc(20 + text.length + rest.length);
  glb.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(text.length, 12);
  glb.copy(out, 16, 16, 20);
  text.copy(out, 20);
  rest.copy(out, 20 + text.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
async function meshes(file: string) {
  const gltf = await loader.parseAsync(untextured(fs.readFileSync(pub(file))), "");
  gltf.scene.updateMatrixWorld(true);
  const out: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}
const BUILDINGS = ["building", "dwelling", "shop", "outbuilding", "hero"];
const world = meta as unknown as Parameters<typeof createBuildingWeather>[0];
/** A shader with the chunks the patches hook, compiled by a material's patches. */
const compiled = (material: THREE.Material) => {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: "#include <common>\n#include <begin_vertex>\n#include <project_vertex>",
    fragmentShader: [
      "#include <common>",
      "#include <map_fragment>",
      "#include <color_fragment>",
      "#include <alphamap_fragment>",
      "#include <alphatest_fragment>",
      "#include <emissivemap_fragment>",
    ].join("\n"),
  };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
};

describe("the glass in a building's pictures", () => {
  it("is each atlas texel's alpha: none of it at 255, all of it at 128, never less", async () => {
    // (A picture held with its alpha multiplied in keeps its colours down to a half.)
    expect(FACADE_GLASS).toEqual({ none: 255, all: 128 });
    const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
    const glass = (byte: number) =>
      new Function("clamp", `return ${glassOfAlpha(String(byte / 255))};`)(clamp) as number;
    expect(glass(255)).toBe(0);
    expect(glass(128)).toBe(1);
    expect(glass(0)).toBe(1);
    expect(glass(191.5)).toBeCloseTo(0.5, 5);
    // (A tower's storey is a quarter glass on its long sides; a house a twentieth.)
    for (const [atlas, revision, id, least] of [
      [manifest.farFacades, "far-facades-v9", "condo-floor", 0.1],
      [manifest.facades, "facades-v4", "house", 0.03],
    ] as const) {
      const { data, info } = await sharp(pub(atlas.atlas))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([atlas.width, atlas.height]);
      let low = 255;
      for (let i = 3; i < data.length; i += 4) if (data[i]! < low) low = data[i]!;
      expect(low, revision).toBeGreaterThanOrEqual(FACADE_GLASS.all - 1);
      // A side with windows is part glass; the roof has none.
      const model = layoutOf(revision).models[id]!;
      const share = ([x, y, w, h]: number[]) => {
        let glassy = 0;
        for (let v = y!; v < y! + h!; v++)
          for (let u = x!; u < x! + w!; u++)
            glassy += (255 - data[(v * info.width + u) * 4 + 3]!) / 127;
        return glassy / (w! * h!);
      };
      const sides = model.rects.slice(0, 4).map(share);
      expect(Math.max(...sides), revision).toBeGreaterThan(least);
      expect(Math.max(...sides), revision).toBeLessThan(0.7);
      expect(share(model.rects[4]!), revision).toBeLessThan(0.02);
      // (The layout's figure for a view is the share of the building in it: no glass on top.)
      expect(model.glass[4], revision).toBe(0);
      expect(Math.max(...model.glass), revision).toBeGreaterThan(least);
    }
  }, 30_000);

  it("is the alpha of a middle LOD's colours where its faces were matched to the near LOD", async () => {
    // Every building's middle LOD is a picture of the near one: on the middle atlas, or its
    // own faces in the picture's colours (looks-v2: looks-v1 with the rooms in the shade a
    // room is seen in from far off, interior-style.ts ROOM_SHADE), or textured as the near LOD is.
    let matched = 0,
      atlas = 0;
    for (const [id, m] of Object.entries(manifest.models)) {
      if (!BUILDINGS.includes(m.ring ?? m.class) || m.lods.length < 3) continue;
      const mid = m.lods[1]!;
      if (mid.facade) atlas++;
      else if (/\.looks-v2\.lod1\.glb$/.test(mid.file)) matched++;
      // (The rest: textured as the near LOD is, or the near LOD itself.)
      else expect(mid.textureMB > 0 || mid.file === m.lods[0]!.file, id).toBe(true);
    }
    expect(atlas).toBeGreaterThanOrEqual(10);
    expect(matched).toBeGreaterThanOrEqual(240);
    // A house of the town kit: its windows are glass in the colours' alpha, its walls not.
    for (const id of ["ns-colonial", "condo-floor"]) {
      const mid = manifest.models[id]!.lods[1]!;
      expect(mid.file, id).toMatch(/\.looks-v2\.lod1\.glb$/);
      let glassy = 0,
        plain = 0;
      for (const mesh of await meshes(mid.file)) {
        const col = mesh.geometry.getAttribute("color");
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (!col || material.map || material.transparent) continue;
        expect(col.itemSize, id).toBe(4);
        for (let i = 0; i < col.count; i++) {
          if (col.getW(i) < 0.6) glassy++;
          else plain++;
        }
      }
      expect(plain, id).toBeGreaterThan(glassy);
      if (id === "ns-colonial") expect(glassy, id).toBeGreaterThan(20);
    }
  });

  it("has La Shopping's mall look the same at its middle LOD: no black entrances, a light skylight", async () => {
    // Owner, 2026-11-30: "houses around la shopping change design on the roofs/door" (from the
    // plane about 300 m up). Its middle LOD's entrances were black slabs and the floor under its
    // skylight dark concrete, where near and far show the lit hall (art/blender/br/la_mall_mid.mjs).
    const mall = manifest.models["la-shopping-mall"]!;
    let black = 0,
      under = 0;
    for (const mesh of await meshes(mall.lods[1]!.file)) {
      const col = mesh.geometry.getAttribute("color");
      const pos = mesh.geometry.getAttribute("position");
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (!col || material.transparent) continue;
      const index = mesh.geometry.getIndex()!;
      const p = [0, 1, 2].map(() => new THREE.Vector3());
      for (let k = 0; k < index.count; k += 3) {
        for (let j = 0; j < 3; j++)
          p[j]!.fromBufferAttribute(pos, index.getX(k + j)).applyMatrix4(mesh.matrixWorld);
        const i = index.getX(k);
        const max = Math.max(col.getX(i), col.getY(i), col.getZ(i));
        const n = new THREE.Vector3()
          .subVectors(p[1]!, p[0]!)
          .cross(new THREE.Vector3().subVectors(p[2]!, p[0]!));
        if (n.length() < 1e-6) continue;
        n.normalize();
        if (!material.map && Math.abs(n.y) < 0.1 && max < 0.04) black++;
        // The ground floor under the skylight (86 by 10 m over the middle of the hall): the
        // faces straight under its middle.
        if (n.y > 0.9 && p[0]!.y < 1) {
          const [a, b, c] = p as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
          const side = (u: THREE.Vector3, v: THREE.Vector3) =>
            (v.x - u.x) * -u.z - (v.z - u.z) * -u.x;
          const s1 = side(a, b),
            s2 = side(b, c),
            s3 = side(c, a);
          if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) {
            under++;
            expect(max).toBeGreaterThan(0.5);
          }
        }
      }
    }
    expect(black).toBe(0);
    expect(under).toBeGreaterThan(0);
    // The car park beside it keeps its middle LOD as far as the mall does.
    expect(manifest.models["la-shopping-garage"]!.ring).toBe("building");
  });

  it("keeps the ruins' jungle plants whole at their middle and far LODs", async () => {
    // Owner, 2026-11-30: "some plants grass on the ground at forgotten ruins that load in
    // late". Their middle and far LODs had lost whole leaves (an alocasia was its stems, an
    // elephant ear nothing): made again from the near LOD (art/blender/br/jungle_plant_lods.mjs).
    const area = async (file: string) => {
      let sum = 0;
      const a = new THREE.Vector3(),
        b = new THREE.Vector3(),
        c = new THREE.Vector3();
      for (const mesh of await meshes(file)) {
        const pos = mesh.geometry.getAttribute("position");
        const index = mesh.geometry.getIndex();
        const n = index ? index.count : pos.count;
        const at = (k: number) => (index ? index.getX(k) : k);
        for (let k = 0; k < n; k += 3) {
          a.fromBufferAttribute(pos, at(k)).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(pos, at(k + 1)).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(pos, at(k + 2)).applyMatrix4(mesh.matrixWorld);
          sum += b.sub(a).cross(c.sub(a)).length() / 2;
        }
      }
      return sum;
    };
    for (const id of [
      "alocasia",
      "jungle-fan-plant",
      "monstera-a",
      "elephant-ear",
      "jungle-thistle",
      "fern-tall",
    ]) {
      const lods = manifest.models[id]!.lods;
      const near = await area(lods[0]!.file);
      for (const level of [1, 2]) {
        expect(await area(lods[level]!.file), `${id} LOD${level}`).toBeGreaterThan(0.75 * near);
        // (And no more triangles than the near LOD.)
        expect(lods[level]!.tris, `${id} LOD${level}`).toBeLessThanOrEqual(lods[0]!.tris);
      }
    }
    // Blades of one triangle each: thinned a step later, the near LOD to 100 m.
    const grass = manifest.models["grass-tall"]!.lods;
    expect(grass[1]!.file).toBe(grass[0]!.file);
    expect(grass[2]!.tris).toBeGreaterThan(grass[0]!.tris / 3);
  });

  it("has the Arena's older buildings' ceilings in their rooms' shade: their room faces marked", async () => {
    // Owner, 2026-12-01: "arena nighberhood buildinds have this issue with the inside lights up
    // when running close to the propertys". The older procedural buildings (dress-v1) have
    // their rooms' ceilings and some walls in the facade's paint, render and concrete, which
    // the rooms' shade (interior-style.ts ROOM_SHADE) did not reach: a lit beige ceiling over
    // every dark storey. room_surfaces.mjs marks those faces (`_room` 1), on every primitive of
    // the model (a missing attribute would read whatever the last draw left there).
    // (m² of downward faces marked, three quarters of what it marked on 2026-12-01: 899, 80,
    // 414, 704 and 193.)
    const CEILINGS: Record<string, number> = {
      apartment: 650,
      bungalow: 60,
      "police-station": 300,
      "strip-mall": 500,
      townhouse: 140,
    };
    for (const [id, least] of Object.entries(CEILINGS)) {
      const near = manifest.models[id]!.lods[0]!;
      expect(near.file, id).toMatch(/\.rooms-v2\.lod0\.glb$/);
      const all = await meshes(near.file);
      const rooms = new THREE.Box3();
      for (const mesh of all) {
        const name = (mesh.material as THREE.Material).name;
        if (name === INTERIOR_WALLS || name === INTERIOR_FLOORS) rooms.expandByObject(mesh);
      }
      rooms.expandByScalar(0.3);
      let down = 0,
        marked = 0;
      for (const mesh of all) {
        const room = mesh.geometry.getAttribute("_room");
        expect(room, `${id} ${(mesh.material as THREE.Material).name}`).toBeTruthy();
        const name = (mesh.material as THREE.Material).name;
        const pos = mesh.geometry.getAttribute("position");
        const index = mesh.geometry.getIndex()!;
        const p = [0, 1, 2].map(() => new THREE.Vector3());
        for (let k = 0; k < index.count; k += 3) {
          if (room.getX(index.getX(k)) < 0.5) continue;
          // The rooms' own materials are shaded by their own patch: none of theirs marked.
          expect(name, id).not.toBe(INTERIOR_WALLS);
          expect(name, id).not.toBe(INTERIOR_FLOORS);
          for (let j = 0; j < 3; j++)
            p[j]!.fromBufferAttribute(pos, index.getX(k + j)).applyMatrix4(mesh.matrixWorld);
          const n = new THREE.Vector3()
            .subVectors(p[1]!, p[0]!)
            .cross(new THREE.Vector3().subVectors(p[2]!, p[0]!));
          const area = n.length() / 2;
          marked += area;
          // In the rooms, not on the outside of the building.
          const mid = new THREE.Vector3().add(p[0]!).add(p[1]!).add(p[2]!).divideScalar(3);
          expect(rooms.containsPoint(mid), `${id} ${name}`).toBe(true);
          if (area > 0 && n.y / (2 * area) < -0.9) down += area;
        }
      }
      expect(down, id).toBeGreaterThan(least);
      expect(marked, id).toBeGreaterThanOrEqual(down);
    }
  });

  it("is drawn apart from the wall: the wall painted and lit, the glass as photographed", () => {
    expect(FACADE_LIGHT).toBe(0.5);
    for (const from of ["atlas", "vertex"] as const) {
      const material = new THREE.MeshStandardMaterial({ vertexColors: from === "vertex" });
      drawGlassApart(material, from);
      expect(material.customProgramCacheKey().endsWith(`|br-glass-apart-${from}`)).toBe(true);
      const { fragmentShader } = compiled(material);
      // The wall's own colour goes on to the weather's patch (alphamap_fragment) ...
      expect(fragmentShader).toContain("diffuseColor.rgb *= brWall;");
      const wall = fragmentShader.indexOf("diffuseColor.rgb *= brWall;"),
        weather = fragmentShader.indexOf("#include <alphamap_fragment>"),
        share = fragmentShader.indexOf("diffuseColor.rgb *= 1.0 - brGlass;"),
        glass = fragmentShader.indexOf("totalEmissiveRadiance += brGlassOut");
      expect(wall).toBeGreaterThan(-1);
      // ... and only then gives the glass its share of the pixel, unlit.
      expect(weather).toBeGreaterThan(wall);
      expect(share).toBeGreaterThan(weather);
      expect(glass).toBeGreaterThan(share);
      expect(fragmentShader).toContain(
        from === "atlas" ? "sampledDiffuseColor.a * 255.0" : "1.0 - vColor.a",
      );
    }
  });
});

describe("the wear's tone beyond the distance its patterns are read at", () => {
  const px = maskPixels();
  const N = px.length / 4;
  type V = [number, number, number];
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const mix = (a: V, b: V, t: number): V => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
  const lumOf = (c: V) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const E = (f: (r: number, g: number, b: number, a: number) => number) => {
    let s = 0;
    for (let i = 0; i < N; i++)
      s += f(px[i * 4]! / 255, px[i * 4 + 1]! / 255, px[i * 4 + 2]! / 255, px[i * 4 + 3]! / 255);
    return s / N;
  };
  type Surface = {
    c: V;
    sat: number;
    plain: number;
    wall: number;
    roof: number;
    h: number;
    age: number;
    damp: number;
    seedZ: number;
    brick: number;
  };
  /** The wear on one pixel, as the shader works it out past its fine scale (building-weather.ts). */
  const worn = (p: Surface, r: number, g: number, b: number, a: number): V => {
    let c = p.c;
    const lum = lumOf(c);
    c = mul(c, 1 + (r - 0.5) * 0.26 * (0.35 + p.age));
    const drift = ss(0.45, 0.8, a);
    const bleach = ss(0.5, 0.2, a) * p.age * 0.42 * p.wall;
    c = mix(c, mix(c, [lum, lum, lum], 0.55).map((v) => v * 1.18 + 0.012) as V, bleach);
    const streak = ss(0.5, 0.82, g) * p.wall;
    c = mix(
      c,
      [c[0] * 0.56, c[1] * 0.5, c[2] * 0.44],
      Math.min(1, p.age * 1.2) * (0.2 * drift + 0.6 * streak * (0.4 + 0.6 * drift)),
    );
    const coat = p.wall * ss(0.02, 0.08, lum);
    const edge = 0.86 - 0.2 * Math.min(1, Math.max(0, p.age * p.seedZ));
    if (coat > 0 && r * 0.8 + 0.2 > edge - 0.04) {
      const pm = r * 0.8 + b * 0.2;
      const peel = ss(edge, edge + 0.03, pm) * coat;
      const rim = ss(edge - 0.04, edge, pm) * coat - peel;
      const plaster = mix(
        [0.46, 0.41, 0.33],
        [0.2, 0.19, 0.17],
        ss(0.22, 0.5, lum) * (1 - ss(0.2, 0.45, p.sat)),
      );
      const under = mul(mix(plaster, [0.27, 0.13, 0.09], p.brick * p.plain), 0.82 + 0.36 * a);
      c = mix(mul(c, 1 - 0.22 * rim), under, peel);
    }
    const dirt = (1 - ss(0.04, 0.3 + a, p.h)) * p.wall;
    c = mix(c, mix(c, [0.1, 0.085, 0.065], 0.6), dirt * (0.3 + 0.55 * p.age));
    const moss =
      ss(0.62 - 0.25 * p.damp, 0.9 - 0.25 * p.damp, a * 0.6 + b * 0.4) *
      p.damp *
      p.age *
      Math.max(p.roof, p.wall * (1 - ss(0.2, 2.2, p.h)));
    return mix(c, mul([0.085, 0.13, 0.05], 0.7 + 0.6 * a), moss * 0.75);
  };
  /** The mean tone the shader draws instead (meanWear), from WEAR_MEAN. */
  const mean = (p: Surface): V => {
    const k = WEAR_MEAN;
    let c = p.c;
    const lum = lumOf(c);
    c = mul(c, 1 + k.blotch * 0.26 * (0.35 + p.age));
    c = mix(
      c,
      mix(c, [lum, lum, lum], 0.55).map((v) => v * 1.18 + 0.012) as V,
      k.bleach * 0.42 * p.age * p.wall,
    );
    c = mix(
      c,
      [c[0] * 0.56, c[1] * 0.5, c[2] * 0.44],
      Math.min(1, p.age * 1.2) * (0.2 * k.drift + 0.6 * k.streak * p.wall),
    );
    const coat = p.wall * ss(0.02, 0.08, lum);
    const gone = Math.min(1, Math.max(0, p.age * p.seedZ));
    const plaster = mix(
      [0.46, 0.41, 0.33],
      [0.2, 0.19, 0.17],
      ss(0.22, 0.5, lum) * (1 - ss(0.2, 0.45, p.sat)),
    );
    const under = mul(mix(plaster, [0.27, 0.13, 0.09], p.brick * p.plain), k.under);
    c = mix(
      mul(c, 1 - 0.22 * coat * (k.rim[0] + gone * (k.rim[1] + gone * k.rim[2]))),
      under,
      coat * gone * (k.peel[0] + gone * (k.peel[1] + gone * k.peel[2])),
    );
    c = mix(
      c,
      mix(c, [0.1, 0.085, 0.065], 0.6),
      (1 - ss(k.dirt[0], k.dirt[1], p.h)) * p.wall * (0.3 + 0.55 * p.age),
    );
    const moss =
      (k.moss[0] + p.damp * (k.moss[1] + p.damp * k.moss[2])) *
      p.damp *
      p.age *
      Math.max(p.roof, p.wall * (1 - ss(0.2, 2.2, p.h)));
    return mix(c, mul([0.085, 0.13, 0.05], k.mossTone[0] + k.mossTone[1] * p.damp), moss * 0.75);
  };
  const srgb = (x: number) =>
    255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

  it("has the mask's own means for its weights", () => {
    expect(E((r) => r) - 0.5).toBeCloseTo(WEAR_MEAN.blotch, 3);
    expect(E((_r, _g, _b, a) => ss(0.5, 0.2, a))).toBeCloseTo(WEAR_MEAN.bleach, 3);
    expect(E((_r, _g, _b, a) => ss(0.45, 0.8, a))).toBeCloseTo(WEAR_MEAN.drift, 3);
    expect(E((_r, g, _b, a) => ss(0.5, 0.82, g) * (0.4 + 0.6 * ss(0.45, 0.8, a)))).toBeCloseTo(
      WEAR_MEAN.streak,
      3,
    );
    // The curves: the peeled share by how far gone, the dirt by height, the moss by damp.
    const { peel, rim, dirt, moss } = WEAR_MEAN;
    for (const gone of [0, 0.25, 0.5, 0.75, 1]) {
      const edge = 0.86 - 0.2 * gone;
      const at = (lo: number, hi: number) => E((r, _g, b) => ss(lo, hi, r * 0.8 + b * 0.2));
      expect(
        Math.abs(gone * (peel[0] + gone * (peel[1] + gone * peel[2])) - at(edge, edge + 0.03)),
      ).toBeLessThan(0.002);
      expect(
        Math.abs(
          rim[0] +
            gone * (rim[1] + gone * rim[2]) -
            (at(edge - 0.04, edge) - at(edge, edge + 0.03)),
        ),
      ).toBeLessThan(0.003);
    }
    for (const h of [0, 0.1, 0.3, 0.6, 1, 1.5])
      expect(
        Math.abs(1 - ss(dirt[0], dirt[1], h) - E((_r, _g, _b, a) => 1 - ss(0.04, 0.3 + a, h))),
      ).toBeLessThan(0.05);
    for (const damp of [0.1, 0.4, 0.7, 0.85, 1])
      expect(
        Math.abs(
          moss[0] +
            damp * (moss[1] + damp * moss[2]) -
            E((_r, _g, b, a) => ss(0.62 - 0.25 * damp, 0.9 - 0.25 * damp, a * 0.6 + b * 0.4)),
        ),
      ).toBeLessThan(0.012);
  });

  it("is the tone the wear itself averages to, on walls and roofs of every district", () => {
    const colours: Array<[V, number, number]> = [
      [[0.5, 0.48, 0.42], 0.16, 1], // stone
      [[0.78, 0.77, 0.72], 0.08, 1], // white siding
      [[0.33, 0.13, 0.09], 0.73, 0], // brick
      [[0.07, 0.07, 0.08], 0.1, 0], // a dark roof
      [[0.17, 0.26, 0.4], 0.57, 1], // painted blue
    ];
    let worst = 0,
      sum = 0,
      count = 0,
      moved = 0;
    for (const [c, sat, plain] of colours)
      for (const [wall, roof] of [
        [1, 0],
        [0, 1],
      ] as const)
        for (const h of [0.05, 0.3, 0.8, 3, 8])
          for (const [age, damp, seedZ, brick] of [
            [0.9, 0.85, 0, 0], // the ruins
            [0.7, 0.8, 1, 0], // Northstar
            [0.75, 0.4, 1.5, 0], // the country
            [0.5, 0.3, 0.6, 1], // a town of brick
            [0.3, 0.2, 0.4, 0],
            [1, 0.85, 1, 1],
          ] as const) {
            const p = { c, sat, plain: plain * wall, wall, roof, h, age, damp, seedZ, brick };
            const acc: V = [0, 0, 0];
            let n = 0;
            for (let i = 0; i < N; i += 5, n++) {
              const w = worn(
                p,
                px[i * 4]! / 255,
                px[i * 4 + 1]! / 255,
                px[i * 4 + 2]! / 255,
                px[i * 4 + 3]! / 255,
              );
              acc[0] += w[0];
              acc[1] += w[1];
              acc[2] += w[2];
            }
            const m = mean(p);
            const off = Math.max(
              ...[0, 1, 2].map((k) => Math.abs(srgb(acc[k]! / n) - srgb(m[k]!))),
            );
            worst = Math.max(worst, off);
            sum += off;
            count++;
            moved = Math.max(
              moved,
              ...[0, 1, 2].map((k) => Math.abs(srgb(acc[k]! / n) - srgb(c[k]!))),
            );
          }
    // Within a level or so of 255 of the wear's own mean, and never 5 off; where the fresh
    // paint it used to be drawn in out there was up to a third of the range away.
    expect(sum / count).toBeLessThan(1);
    expect(worst).toBeLessThan(5);
    expect(moved).toBeGreaterThan(60);
  });

  it("is what every weathered surface is drawn in where the wear is not read", () => {
    const weather = createBuildingWeather(world);
    const sources = [true, false].map((wear) => {
      const material = new THREE.MeshStandardMaterial({ name: "siding" });
      weather.apply(material, { wear });
      expect(material.customProgramCacheKey()).toContain("br-weather-v9");
      return compiled(material).fragmentShader;
    });
    for (const fragment of sources) {
      // The tone first (only where the wear is not whole), then the wear about it.
      expect(fragment).toContain("vec3 brMean = c;");
      expect(fragment).toContain("if (worn < 1.0) {");
      expect(fragment).toContain("diffuseColor.rgb = mix(brMean, c, worn);");
      expect(fragment).toContain(meanWear("brMean"));
      expect(fragment).not.toContain("vec3 fresh");
    }
    // A far LOD (no wear): no mask read, and all of it the tone.
    expect(sources[1]).toContain("float worn = 0.0;");
    expect(sources[1]).not.toContain("m = texture2D(uBrWxMask");
    expect(sources[0]).toContain("m = texture2D(uBrWxMask");
    weather.dispose();
  });
});

describe("a building beyond its far ring: its proxy", () => {
  const farLod = (glass: number) => {
    const g = new THREE.BoxGeometry(12, 6, 8).toNonIndexed();
    g.translate(0, 3, 0);
    const n = g.getAttribute("position").count;
    const colour = new Float32Array(n * 4);
    const normal = g.getAttribute("normal");
    for (let i = 0; i < n; i++) {
      // Walls 40 % grey and part glass; the roof darker and none.
      const up = Math.abs(normal.getY(i)) > 0.5;
      colour.set(up ? [0.1, 0.1, 0.1, 1] : [0.4, 0.4, 0.4, 1 - glass], i * 4);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colour, 4));
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true })));
    scene.updateMatrixWorld(true);
    return scene;
  };
  const places = [
    { model: "house", x: 100, y: 5, z: -40, turn: 1, poi: "t" },
    { model: "tower", x: 300, y: 2, z: 80, turn: 0, poi: "t" },
  ] as Placement[];

  it("takes its walls' share of glass from the far LOD's colours", () => {
    const shape = proxyShape(farLod(0.3))!;
    expect(shape.wallGlass).toBeCloseTo(0.3, 5);
    expect(shape.roofGlass).toBe(0);
    expect(shape.wall[0]).toBeCloseTo(0.4, 5);
    // (A far LOD without the share, as before 2026-11-30: no glass.)
    const plain = farLod(0);
    const g = (plain.children[0] as THREE.Mesh).geometry;
    const four = g.getAttribute("color");
    g.setAttribute(
      "color",
      new THREE.BufferAttribute(
        Float32Array.from({ length: four.count * 3 }, (_, i) =>
          four.getComponent(Math.floor(i / 3), i % 3),
        ),
        3,
      ),
    );
    expect(proxyShape(plain)!.wallGlass).toBe(0);
  });

  it("is drawn as its far LOD is: the glass apart, in its placement's paint and wear's tone", () => {
    const weather = createBuildingWeather(world);
    const house = { ...proxyShape(farLod(0.3))!, weathered: true },
      tower = proxyShape(farLod(0.5))!;
    const far = createFarBuildings(places, (id) => (id === "house" ? house : tower), weather);
    const tint = far.mesh.geometry.getAttribute("aTint"),
      site = far.mesh.geometry.getAttribute("aSite");
    const seen = new Map<number, Set<number>>();
    for (let i = 0; i < tint.count; i++) {
      // The proxy's number, with half a step where it is weathered (the house, proxy 0).
      const tag = site.getW(i);
      const id = Math.floor(tag + 0.25);
      expect(tag - id).toBe(id === 0 ? 0.5 : 0);
      expect([site.getX(i), site.getY(i), site.getZ(i)]).toEqual(
        id === 0 ? [100, 5, -40] : [300, 2, 80],
      );
      seen.set(id, (seen.get(id) ?? new Set()).add(Math.round((1 - tint.getW(i)) * 100)));
    }
    // What is not glass, per vertex: the roof all of it, the walls the far LOD's share.
    expect([...seen.get(0)!].sort()).toEqual([0, 30]);
    expect([...seen.get(1)!].sort()).toEqual([0, 50]);
    const material = far.mesh.material as THREE.MeshStandardMaterial;
    expect(material.customProgramCacheKey()).toBe("br-far-buildings-shown-v2-weathered");
    const shader = compiled(material);
    expect(shader.uniforms["uBrWxDistricts"]).toBeDefined();
    expect(shader.uniforms["uBrWxPalette"]).toBeDefined();
    const fragment = shader.fragmentShader;
    expect(fragment).toContain("float brGlass = vFarTint.a;");
    expect(fragment).toContain(weather.siteOf("vFarSite"));
    expect(fragment).toContain(meanWear("c"));
    expect(fragment).toContain("if (vFarSite.w > 0.5) {");
    expect(fragment).toContain("totalEmissiveRadiance += brGlassOut");
    // The same proxy is still folded by the same flag.
    expect(shader.vertexShader).toContain("int farId = int(aSite.w + 0.25);");
    far.dispose();
    // Without the weather (a tool's scene): the glass apart, no paint.
    const bare = createFarBuildings(places, (id) => (id === "house" ? house : tower));
    expect(bare.mesh.geometry.getAttribute("aSite").getW(0)).toBe(0);
    const plain = compiled(bare.mesh.material as THREE.Material).fragmentShader;
    expect(plain).toContain("float brGlass = vFarTint.a;");
    expect(plain).not.toContain("uBrWxPalette");
    bare.dispose();
    weather.dispose();
  });
});

describe("far LODs cut from the middle LOD's own surfaces (Forgotten Ruins)", () => {
  const PLANTS = [
    "palm-tall",
    "banana-plant",
    "tall-tree",
    "coconut-palm",
    "bald-cypress",
    "palm-fan",
    "banana-grove",
  ];
  const areaUp = (list: THREE.Mesh[]) => {
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3();
    let area = 0;
    for (const mesh of list) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const pos = g.getAttribute("position");
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(pos, i + 1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(pos, i + 2).applyMatrix4(mesh.matrixWorld);
        const n = b.sub(a).cross(c.sub(a));
        if (Math.abs(n.y) > 0.9 * n.length()) area += n.length() / 2;
      }
    }
    return area;
  };

  it("keeps the paving's gaps: the far LOD covers what the near one covers, not the whole lot", async () => {
    const m = manifest.models["ruin-paving"]!;
    expect(m.lods[2]!.file).toMatch(/\.far-flat-v1\.lod2\.glb$/);
    const [near, far] = await Promise.all([meshes(m.lods[0]!.file), meshes(m.lods[2]!.file)]);
    const lot = m.size[0]! * m.size[2]!;
    expect(areaUp(near)).toBeLessThan(0.9 * lot);
    expect(Math.abs(areaUp(far) - areaUp(near))).toBeLessThan(0.5);
    // One untextured mesh in the stone's colour: drawn with the other far LODs.
    expect(far).toHaveLength(1);
    const material = far[0]!.material as THREE.MeshStandardMaterial;
    expect(material.map).toBeNull();
    expect(material.vertexColors).toBe(true);
  });

  it("gives the tall plants a far LOD of what their leaves show, for no more triangles", async () => {
    // (rails-v1's far LODs: solid blades in the mean of the whole texture.)
    const was: Record<string, number> = {
      "palm-tall": 5246,
      "banana-plant": 4600,
      "tall-tree": 3592,
      "coconut-palm": 598,
      "bald-cypress": 1239,
      "palm-fan": 940,
      "banana-grove": 997,
    };
    let before = 0,
      after = 0;
    // (How many of each the island places: 54 trees.)
    const layout: Record<string, number> = {
      "palm-tall": 14,
      "banana-plant": 15,
      "tall-tree": 8,
      "coconut-palm": 8,
      "bald-cypress": 3,
      "palm-fan": 5,
      "banana-grove": 1,
    };
    for (const id of PLANTS) {
      const m = manifest.models[id]!;
      const far = m.lods[2]!;
      expect(m.ring, id).toBe("jungle-tree");
      expect(far.file, id).toMatch(/\.far-flat-v1\.lod2\.glb$/);
      expect(far.tris, id).toBeLessThanOrEqual(2400);
      before += was[id]! * layout[id]!;
      after += far.tris * layout[id]!;
      const list = await meshes(far.file);
      expect(list, id).toHaveLength(1);
      const mesh = list[0]!;
      const material = mesh.material as THREE.MeshStandardMaterial;
      // Untextured and opaque (one draw call for them all), lit by the middle LOD's normals.
      expect(material.map, id).toBeNull();
      expect(material.alphaTest, id).toBe(0);
      expect(material.flatShading, id).toBe(false);
      expect(mesh.geometry.getAttribute("normal"), id).toBeDefined();
      // Its height is the middle LOD's (to the simplifier's few centimetres).
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
      expect(Math.abs(box.max.y - box.min.y - m.size[1]!), id).toBeLessThan(0.12 * m.size[1]!);
      // Green: the leaves' own colour, not the yellow-grey of the texture's cut-out parts.
      const col = mesh.geometry.getAttribute("color");
      let r = 0,
        g = 0;
      for (let i = 0; i < col.count; i++) {
        r += col.getX(i);
        g += col.getY(i);
      }
      // (Where the old far LOD's blades were yellow-brown: red over green.)
      if (["palm-tall", "tall-tree", "coconut-palm"].includes(id)) expect(g, id).toBeGreaterThan(r);
    }
    // 54 trees: a third fewer triangles among them than before.
    expect(after).toBeLessThan(0.7 * before);
  });
});

describe("ground laid as models", () => {
  it("is the yards' and the paving's slabs, and nothing else", () => {
    const ground = Object.entries(manifest.models)
      .filter(
        ([, m]) =>
          (m.ring ?? m.class) === "structure" &&
          m.size[1]! < GROUND.under &&
          Math.min(m.size[0]!, m.size[2]!) >= GROUND.across,
      )
      .map(([id]) => id)
      .sort();
    expect(ground).toEqual(["ew-road", "ew-yard", "ew-yard-lines", "ruin-paving"]);
    // None of them weathers (they would need the tone's shader for nothing), and each far
    // LOD is a few triangles.
    for (const id of ground) {
      expect(weathers(id, "structure"), id).toBe(false);
      expect(manifest.models[id]!.lods.at(-1)!.tris, id).toBeLessThanOrEqual(100);
    }
  });

  it("is drawn to the horizon, where a structure ends at its ring", async () => {
    expect(RINGS["ground"]![2]).toBeGreaterThanOrEqual(20000);
    expect(RINGS["ground"]!.slice(0, 2)).toEqual(RINGS["structure"]!.slice(0, 2));
    const models = {
      models: {
        yard: { class: "structure", size: [20, 0.1, 20], lods: [0, 1, 2].map(() => ({})) },
        wall: { class: "structure", size: [20, 3, 0.4], lods: [0, 1, 2].map(() => ({})) },
        path: { class: "structure", size: [20, 0.1, 2], lods: [0, 1, 2].map(() => ({})) },
      },
    } as unknown as ModelManifest;
    for (const m of Object.values(models.models))
      m.lods.forEach((l, i) => Object.assign(l, { file: `m.lod${i}`, tris: 2 }));
    const stub = {
      loadAsync: async () => {
        const scene = new THREE.Group();
        scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial()));
        return { scene };
      },
    } as unknown as GLTFLoader;
    const props = createProps(
      ["yard", "wall", "path"].map(
        (model, i) => ({ model, x: i * 30, y: 0, z: 0, turn: 0, poi: "t" }) as Placement,
      ),
      models,
      stub,
      { preload: true },
    );
    await props.ready;
    const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 20000);
    const levels = (distance: number, height = 300) => {
      camera.position.set(0, height, distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);
      props.update(camera, true);
      return [0, 1, 2].map((i) => props.levelOf(i));
    };
    expect(levels(1000)).toEqual([2, 2, 2]);
    expect(levels(6000)).toEqual([2, -1, -1]);
    expect(levels(60, 2)).toEqual([0, 0, 0]);
    props.dispose();
  });
});
