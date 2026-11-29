import * as THREE from "three";
import type { WorldMeta } from "./world";

/**
 * Buildings that look lived in and differ from one to the next (owner, 2026-11-28: "less
 * generic, less repetitive, more realistic, naturally aged"; "too many buildings should not
 * share the same grey concrete appearance"; "peeling paint, cracked plaster, water stains
 * beneath windows, dirt accumulation near ground level").
 *
 * The towns are a few dozen models placed by the hundred, each drawn clean in one fixed set of
 * colours. Here every placement is aged and painted its own way, in the shader, from where it
 * stands:
 *
 *  - paint: its light, plain walls (plaster, siding, concrete) take one of its district's
 *    colours (DISTRICTS), or keep their own;
 *  - wear, by its age: mottling, rain streaks down the walls, dirt splashed up from the ground,
 *    paint peeled to the plaster or the brick under it, and moss where the district is damp.
 *
 * It is one patch for every building material at every LOD, in world space, so a house looks
 * the same on the street, from across town and from the plane, and nothing steps where the LODs
 * hand over. No new models, draw calls or downloads: one 256 px mask made here (four patterns,
 * one per channel), a 128 px map of the island's districts and an 8 × 16 palette, shared by all.
 * The masks are read through their mipmaps, so the wear fades to its mean with distance instead
 * of breaking up; the peeled patches are a threshold on a mask already filtered for the pixel.
 *
 * The mask is read once a pixel within 400 m, and a second time (its fine scale) within 45 m;
 * beyond, a building keeps its paint and its mean tone and costs no read. `lite` (the low
 * hardware tier) leaves the second read out: the same look with softer edges.
 */
export const WEATHER = {
  /** The mask's side (px), and the metres one repeat covers at its two scales. */
  mask: 256,
  coarse: 7.3,
  fine: 1.7,
  /** The wear is gone by `far` m (faded out over the last two fifths), its fine scale by `near`. */
  far: 400,
  near: 45,
  /** The district map's side (cells over the whole island). */
  map: 128,
  /** A district reaches this far past its place's radius (share of the radius). */
  reach: 1.12,
  /** Colours a district has to choose from. */
  colours: 8,
} as const;

export type District = {
  /** Its walls' paints (sRGB). */
  paints: number[][];
  /** Share of the light, plain walls painted (the rest keep the model's own colour). */
  repaint: number;
  /** How worn its buildings are (0 new … 1 derelict), about which each placement varies. */
  age: number;
  /** Moss and damp (0 … 1). */
  damp: number;
  /** What shows where the paint is gone: 0 plaster or bare wood, 1 brick. */
  brick: number;
  /** How much of the paint has gone (0 none … 3 a lot). */
  peel: 0 | 1 | 2 | 3;
};

/**
 * The island's districts. Each named place is one by its kind (KIND) or its id (PLACE); the
 * open country between them is "rural". Muted, sun-faded colours: nothing saturated.
 */
export const DISTRICTS: Record<string, District> = {
  // Farms, cabins and compounds: old wood, faded paint.
  rural: {
    paints: [
      [0.48, 0.2, 0.16], // barn red
      [0.3, 0.4, 0.31], // dark green
      [0.72, 0.6, 0.36], // ochre
      [0.82, 0.8, 0.72], // dirty white
      [0.42, 0.5, 0.55], // grey blue
      [0.42, 0.31, 0.22], // brown
      [0.36, 0.56, 0.54], // weathered turquoise
      [0.8, 0.72, 0.45], // faded yellow
    ],
    repaint: 0.55,
    age: 0.75,
    damp: 0.4,
    brick: 0,
    peel: 3,
  },
  // Northstar: clapboard houses in muted colours.
  residential: {
    paints: [
      [0.45, 0.55, 0.66], // desaturated blue
      [0.56, 0.64, 0.5], // sage
      [0.87, 0.82, 0.68], // cream
      [0.84, 0.76, 0.5], // aged yellow
      [0.6, 0.3, 0.25], // muted brick red
      [0.66, 0.66, 0.62], // dove grey
      [0.42, 0.62, 0.6], // weathered turquoise
      [0.72, 0.47, 0.36], // faded terracotta
    ],
    repaint: 0.62,
    age: 0.5,
    damp: 0.25,
    brick: 0,
    peel: 2,
  },
  // Millhaven, the works, the quarry, the yards: dark greens and blues, rust.
  industrial: {
    paints: [
      [0.27, 0.38, 0.33], // dark green
      [0.3, 0.42, 0.52], // industrial blue
      [0.5, 0.28, 0.18], // rust
      [0.5, 0.5, 0.48], // grey
      [0.66, 0.55, 0.3], // ochre
      [0.3, 0.46, 0.48], // teal
      [0.75, 0.74, 0.68], // off-white
      [0.52, 0.27, 0.2], // brick
    ],
    repaint: 0.58,
    age: 0.8,
    damp: 0.3,
    brick: 1,
    peel: 3,
  },
  // Crossroads: adobe, stucco and tile, dry.
  adobe: {
    paints: [
      [0.74, 0.45, 0.32], // terracotta
      [0.8, 0.68, 0.5], // sandstone
      [0.84, 0.76, 0.62], // beige
      [0.85, 0.72, 0.42], // aged yellow plaster
      [0.78, 0.56, 0.5], // dusty pink
      [0.4, 0.62, 0.6], // turquoise
      [0.88, 0.84, 0.74], // off-white
      [0.62, 0.36, 0.24], // red ochre
    ],
    repaint: 0.62,
    age: 0.55,
    damp: 0.03,
    brick: 0,
    peel: 2,
  },
  // Bayview, the cove, the island villages: whitewash and pastels, kept up.
  coastal: {
    paints: [
      [0.9, 0.89, 0.84], // whitewash
      [0.9, 0.85, 0.7], // cream
      [0.62, 0.74, 0.82], // pale blue
      [0.9, 0.82, 0.55], // pastel yellow
      [0.86, 0.6, 0.5], // salmon
      [0.6, 0.78, 0.7], // seafoam
      [0.82, 0.74, 0.6], // sand
      [0.86, 0.7, 0.68], // pale pink
    ],
    repaint: 0.3,
    age: 0.38,
    damp: 0.18,
    brick: 0,
    peel: 1,
  },
  // Downtown, the stadium quarter, the suburbs: brick and plaster, mixed.
  urban: {
    paints: [
      [0.8, 0.78, 0.72], // dirty off-white
      [0.6, 0.6, 0.58], // concrete grey
      [0.76, 0.68, 0.55], // beige
      [0.58, 0.3, 0.26], // muted red
      [0.46, 0.54, 0.62], // blue grey
      [0.75, 0.63, 0.4], // ochre
      [0.46, 0.5, 0.38], // olive
      [0.7, 0.46, 0.36], // terracotta
    ],
    repaint: 0.5,
    age: 0.58,
    damp: 0.22,
    brick: 1,
    peel: 2,
  },
  // The base and the prison: olive, field grey, concrete.
  military: {
    paints: [
      [0.36, 0.4, 0.26], // olive
      [0.44, 0.5, 0.38], // faded military green
      [0.58, 0.58, 0.54], // concrete
      [0.7, 0.64, 0.48], // sand
      [0.34, 0.38, 0.27], // dark olive
      [0.5, 0.55, 0.5], // grey green
      [0.62, 0.58, 0.42], // khaki
      [0.42, 0.45, 0.42], // field grey
    ],
    repaint: 0.5,
    age: 0.65,
    damp: 0.28,
    brick: 0,
    peel: 2,
  },
  // The hospital, the airfield, the superstore: pale and plain, maintained.
  institutional: {
    paints: [
      [0.85, 0.84, 0.8], // off-white
      [0.68, 0.76, 0.82], // pale blue
      [0.82, 0.76, 0.64], // beige
      [0.7, 0.78, 0.7], // pale green
      [0.7, 0.7, 0.68], // grey
      [0.88, 0.83, 0.7], // cream
      [0.82, 0.72, 0.5], // light ochre
      [0.56, 0.64, 0.7], // blue grey
    ],
    repaint: 0.35,
    age: 0.38,
    damp: 0.14,
    brick: 0,
    peel: 1,
  },
  // Riverwood and the cabins in the trees: brown wood, dark paint, moss.
  forest: {
    paints: [
      [0.4, 0.29, 0.2], // brown
      [0.29, 0.39, 0.3], // dark green
      [0.46, 0.2, 0.16], // barn red
      [0.5, 0.48, 0.44], // grey wood
      [0.66, 0.54, 0.32], // ochre
      [0.36, 0.44, 0.5], // slate blue
      [0.8, 0.76, 0.64], // cream
      [0.38, 0.42, 0.28], // moss green
    ],
    repaint: 0.5,
    age: 0.7,
    damp: 0.8,
    brick: 0,
    peel: 3,
  },
  // The ruins and the fortress: stone as it is, old and green.
  ruins: {
    paints: [[0.6, 0.58, 0.52]],
    repaint: 0,
    age: 0.9,
    damp: 0.85,
    brick: 0,
    peel: 0,
  },
};
export const DISTRICT_IDS = Object.keys(DISTRICTS);

const KIND: Record<string, string> = {
  "town-large": "residential",
  town: "urban",
  "town-industrial": "industrial",
  commercial: "adobe",
  mountain: "forest",
  "forest-compounds": "forest",
  quarry: "industrial",
  hospital: "institutional",
  dam: "industrial",
  cabins: "forest",
  prison: "military",
  military: "military",
  industrial: "industrial",
  superstore: "institutional",
  airfield: "institutional",
  residential: "urban",
  downtown: "urban",
  park: "urban",
  stadium: "urban",
  ruins: "ruins",
  fortress: "ruins",
};
const PLACE: Record<string, string> = {
  bayview: "coastal",
  "fishers-cove": "coastal",
  "island-village": "coastal",
  "west-point": "coastal",
  eastport: "coastal",
  riverwood: "forest",
};

/** The district of a named place. */
export function districtOf(poi: { id: string; kind: string }): string {
  return PLACE[poi.id] ?? KIND[poi.kind] ?? "rural";
}

/** The district at a point: the place it lies deepest inside, or the open country. */
export function districtAt(meta: Pick<WorldMeta, "pois">, x: number, z: number): string {
  let best: number = WEATHER.reach,
    found = "rural";
  for (const p of meta.pois) {
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < best) {
      best = d;
      found = districtOf(p);
    }
  }
  return found;
}

/**
 * The district map's texels (RGBA, WEATHER.map²), row by row from the island's north-west
 * corner: R age, G the district's row in the palette (× 8) with brick (4) and peel (0–3) in its
 * low bits, B share repainted, A damp.
 */
export function districtPixels(meta: Pick<WorldMeta, "pois" | "world">): Uint8Array {
  const n = WEATHER.map,
    size = meta.world.size;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const id = districtAt(meta, ((i + 0.5) / n - 0.5) * size, ((j + 0.5) / n - 0.5) * size);
      const d = DISTRICTS[id]!;
      const k = (j * n + i) * 4;
      data[k] = Math.round(d.age * 255);
      data[k + 1] = DISTRICT_IDS.indexOf(id) * 8 + d.brick * 4 + d.peel;
      data[k + 2] = Math.round(d.repaint * 255);
      data[k + 3] = Math.round(d.damp * 255);
    }
  return data;
}

/** The palette's texels (RGBA, WEATHER.colours × districts, sRGB): a district a row. */
export function palettePixels(): Uint8Array {
  const data = new Uint8Array(WEATHER.colours * DISTRICT_IDS.length * 4);
  DISTRICT_IDS.forEach((id, row) => {
    const paints = DISTRICTS[id]!.paints;
    for (let c = 0; c < WEATHER.colours; c++) {
      const p = paints[c % paints.length]!;
      const k = (row * WEATHER.colours + c) * 4;
      data[k] = Math.round(p[0]! * 255);
      data[k + 1] = Math.round(p[1]! * 255);
      data[k + 2] = Math.round(p[2]! * 255);
      data[k + 3] = 255;
    }
  });
  return data;
}

/** Tileable value noise on a `cu` × `cv` lattice, bilinear with a smooth step. */
function latticeNoise(cu: number, cv: number, seed: number) {
  const lattice = new Float32Array(cu * cv);
  let s = seed >>> 0;
  for (let i = 0; i < lattice.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    lattice[i] = s / 4294967296;
  }
  return (u: number, v: number) => {
    const x = u * cu,
      y = v * cv;
    const x0 = Math.floor(x),
      y0 = Math.floor(y);
    const fx = x - x0,
      fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) =>
      lattice[(((j % cv) + cv) % cv) * cu + (((i % cu) + cu) % cu)]!;
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}

/**
 * The wear mask's texels (RGBA, WEATHER.mask², tileable), each channel spread over the whole
 * 0–255 range about a mean of 128:
 *  R patches: where the paint has gone and the wall is blotched;
 *  G streaks: narrow, running down the wall (v is up);
 *  B chips: fine, ragged, for the patches' edges;
 *  A drifts: wide and soft, for the dirt line's height, the stains and the moss.
 */
export function maskPixels(): Uint8Array {
  const n = WEATHER.mask;
  const layers = [
    [latticeNoise(5, 5, 101), latticeNoise(11, 11, 211), latticeNoise(23, 23, 307)],
    [latticeNoise(72, 3, 401), latticeNoise(144, 7, 503), latticeNoise(9, 4, 601)],
    [latticeNoise(48, 48, 701), latticeNoise(96, 96, 809), latticeNoise(128, 128, 907)],
    [latticeNoise(3, 3, 1009), latticeNoise(6, 6, 1103), latticeNoise(13, 13, 1201)],
  ];
  const weights = [
    [0.55, 0.3, 0.15],
    [0.5, 0.25, 0.25],
    [0.45, 0.35, 0.2],
    [0.6, 0.28, 0.12],
  ];
  const data = new Uint8Array(n * n * 4);
  const field = new Float32Array(n * n);
  for (let c = 0; c < 4; c++) {
    let lo = Infinity,
      hi = -Infinity;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let v = 0;
        for (let o = 0; o < 3; o++) v += weights[c]![o]! * layers[c]![o]!(x / n, y / n);
        field[y * n + x] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    for (let i = 0; i < field.length; i++)
      data[i * 4 + c] = Math.round(((field[i]! - lo) / (hi - lo)) * 255);
  }
  return data;
}

/**
 * Models of the built classes that do not weather: rock, ships, paint on the ground, poles; and
 * the towers' stacked storeys (condo, office, brick: floor, lobby, roof), whose one wall material
 * is their outside and the rooms behind their glass alike. Weathered, the offices inside peeled
 * like a barn, and Downtown, rows of them seen through each other's glass, paid 9 % more GPU
 * time a frame for it on the RTX 2050 (2026-11-29). They keep their own three finishes.
 */
const NOT_BUILT =
  /^((condo|office|brick)-(floor|lobby|roof-[ab])|crag|boulder-field|quarry-face|.*-ship|.*yacht|.*-wreck|tugboat|trawler.*|lct-ferry|oil-tanker|ew-yard.*|ew-road|pitch-lines|tennis-court|ruin-paving|power-pole|pole-transformer|pylon|radio-mast|sniper-mast|traffic-signal|city-lamp|billboard.*|sign-gantry|rail-crossing|swimming-pool|campsite|.*tent.*|awning|a320|field-tractor|wreck-car|semi-cab|radar-truck|rope-bridge|catapult.*|trebuchet.*|siege-tower.*|strait-pylon-.*|iso-40-.*|rust-container)$/;
/** Classes whose models weather (props-renderer.ts RINGS). */
export const WEATHER_CLASSES = new Set([
  "dwelling",
  "building",
  "shop",
  "outbuilding",
  "hero",
  "structure",
]);

/** Whether a model weathers. */
export function weathers(id: string, cls: string): boolean {
  return WEATHER_CLASSES.has(cls) && !NOT_BUILT.test(id);
}

/** The attribute a geometry carries for the patch: its placement's origin in its own space. */
export const ORIGIN = "brOrigin";

export type BuildingWeather = {
  /** Whether a material can weather: opaque, not glowing, not glass or bare metal. */
  suits: (material: THREE.Material) => boolean;
  /**
   * Patch a material's shader (once; before its first use). `wear`: the peeling, stains, dirt
   * and moss as well as the paint (the near and middle LODs); without it, the paint alone (the
   * far LOD, where the wear is under a pixel).
   */
  apply: (material: THREE.MeshStandardMaterial, options?: { wear?: boolean }) => void;
  /** Give a geometry its placement's origin (`local`: the mesh's matrix in its model). */
  place: (geometry: THREE.BufferGeometry, local: THREE.Matrix4) => void;
  /** The mask, for the rooms' paint (interior-style.ts). */
  mask: { value: THREE.Texture };
  dispose: () => void;
};

const dataTexture = (pixels: Uint8Array, w: number, h: number, tiled: boolean) => {
  const t = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = tiled ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.minFilter = tiled ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
  t.magFilter = tiled ? THREE.LinearFilter : THREE.NearestFilter;
  t.generateMipmaps = tiled;
  t.needsUpdate = true;
  return t;
};

export function createBuildingWeather(
  meta: Pick<WorldMeta, "pois" | "world">,
  { lite = false, anisotropy = 4 }: { lite?: boolean; anisotropy?: number } = {},
): BuildingWeather {
  const mask = dataTexture(maskPixels(), WEATHER.mask, WEATHER.mask, true);
  mask.anisotropy = anisotropy;
  const districts = dataTexture(districtPixels(meta), WEATHER.map, WEATHER.map, false);
  const palette = dataTexture(palettePixels(), WEATHER.colours, DISTRICT_IDS.length, false);
  // (sRGB, decoded by the GPU as it is read.)
  palette.colorSpace = THREE.SRGBColorSpace;
  const uMask = { value: mask as THREE.Texture },
    uDistricts = { value: districts },
    uPalette = { value: palette };
  const patched = new WeakSet<THREE.Material>();
  const f = (n: number) => n.toFixed(3);
  const size = meta.world.size;
  const inverse = new THREE.Matrix4(),
    origin = new THREE.Vector3();
  return {
    mask: uMask,
    suits(material) {
      const m = material as THREE.MeshStandardMaterial;
      return (
        m.isMeshStandardMaterial === true &&
        !m.transparent &&
        m.alphaTest <= 0 &&
        m.emissive.getHex() === 0 &&
        !m.emissiveMap &&
        m.metalness < 0.5 &&
        !/glass|Interior walls|Access floor|Floor finish|thresholds/i.test(m.name)
      );
    },
    place(geometry, local) {
      if (geometry.getAttribute(ORIGIN)) return;
      origin.set(0, 0, 0).applyMatrix4(inverse.copy(local).invert());
      // One value for every instance: an instanced attribute that never steps on.
      geometry.setAttribute(
        ORIGIN,
        new THREE.InstancedBufferAttribute(
          new Float32Array([origin.x, origin.y, origin.z]),
          3,
          false,
          1 << 24,
        ),
      );
    },
    apply(material, { wear = true } = {}) {
      if (patched.has(material)) return;
      patched.add(material);
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer);
        shader.uniforms["uBrWxMask"] = uMask;
        shader.uniforms["uBrWxDistricts"] = uDistricts;
        shader.uniforms["uBrWxPalette"] = uPalette;
        // One thing from the vertex shader: where the building stands. Everything else is
        // worked out per pixel from it and the view position the material already carries.
        // (As four varyings, 13 numbers a vertex, the patch cost 4–19 % of a town frame's GPU
        // time on the RTX 2050 with its pixel work switched off: the towns are millions of
        // small far triangles, and each pays for what it hands on. Declared flat, it was half
        // as slow again: Chrome on Windows emulates flat varyings. 2026-11-29.)
        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            `#include <common>
            #ifndef USE_BATCHING
              attribute vec3 ${ORIGIN};
            #endif
            varying vec3 vBrWxAt;`,
          )
          .replace(
            "#include <project_vertex>",
            `#include <project_vertex>
            {
              #ifdef USE_BATCHING
                vec4 brO = batchingMatrix * vec4(0.0, 0.0, 0.0, 1.0);
              #elif defined(USE_INSTANCING)
                vec4 brO = instanceMatrix * vec4(${ORIGIN}, 1.0);
              #else
                vec4 brO = vec4(${ORIGIN}, 1.0);
              #endif
              vBrWxAt = (modelMatrix * brO).xyz;
            }`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
            uniform sampler2D uBrWxMask;
            uniform sampler2D uBrWxDistricts;
            uniform sampler2D uBrWxPalette;
            varying vec3 vBrWxAt;`,
          )
          // After the surface's own colour is whole (its texture, its vertex colours, and the
          // patches that paint those).
          .replace(
            "#include <alphamap_fragment>",
            `{
              // The point in the world, from the view position the material carries.
              vec3 vBrWxPos = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
              // Independent picks from where the building stands (to the half metre). Off the
              // half-metre grid by a quarter: the layout places on a 1 cm grid, often on a
              // whole or half metre, where floor() flips with the last bit of the interpolation
              // and the paint and the wear speckled from pixel to pixel (a wall's frame-to-frame
              // flicker 0.19 → 46 per mille while turning, 2026-11-29). At + 0.25 every 1 cm
              // grid point is 0.01 or more from a step.
              vec2 brC = floor(vBrWxAt.xz * 2.0 + 0.25);
              float s0 = fract(sin(dot(brC, vec2(12.9898, 78.233))) * 43758.5453);
              vec4 s = fract(s0 * vec4(1.0, 57.31, 113.7, 271.9) + vec4(0.0, 0.37, 0.71, 0.13) * (s0 + 1.0));
              float s5 = fract(s.x * 17.31 + s.w * 5.17);
              // Its district: age, palette row with brick and peel in the low bits, share
              // repainted, damp.
              vec4 brD = texture2D(uBrWxDistricts, vBrWxAt.xz / ${f(size)} + 0.5);
              float brLow = mod(floor(brD.g * 255.0 + 0.5), 8.0);
              float brRow = floor(brD.g * 255.0 / 8.0 + 0.01);
              // Its paint (each a little its own: sun-faded more or less, never fresh from the tin).
              vec3 brPaint = texture2D(uBrWxPalette, vec2((floor(s.x * ${WEATHER.colours}.0) + 0.5) / ${WEATHER.colours}.0, (brRow + 0.5) / ${DISTRICT_IDS.length}.0)).rgb;
              brPaint = mix(brPaint, vec3(dot(brPaint, vec3(0.2126, 0.7152, 0.0722))), 0.18) * (1.05 + 0.3 * s.y);
              vec4 vBrWxPaint = vec4(brPaint, step(s.z, brD.b));
              // Its base, its age about its district's, its district's damp, brick or plaster.
              vec4 vBrWxPar = vec4(vBrWxAt.y, clamp(brD.r * (0.45 + 1.1 * s.w), 0.0, 1.0), brD.a, step(3.5, brLow));
              vec3 vBrWxSeed = vec3(s.y * 7.0, s5 * 5.0, mod(brLow, 4.0) / 3.0 * (0.5 + s5));
              // The surface's facing from the surface itself (toward the eye).
              vec3 brN = normalize(cross(dFdx(vBrWxPos), dFdy(vBrWxPos)));
              vec3 brA = abs(brN);
              float wall = 1.0 - smoothstep(0.35, 0.6, brA.y);
              float roof = smoothstep(0.35, 0.6, brN.y);
              float h = vBrWxPos.y - vBrWxPar.x;
              float age = vBrWxPar.y, damp = vBrWxPar.z;
              vec2 uv = wall > 0.5 ? vec2(brA.x > brA.z ? vBrWxPos.z : vBrWxPos.x, vBrWxPos.y) : vBrWxPos.xz;
              // The wear is read only as far as it shows (fading out between 0.6 and 1 of
              // WEATHER.far), and its fine scale only up close (WEATHER.near): most of a town's
              // wall pixels are far ones, and pay for neither read.
              float dist = distance(vBrWxPos, cameraPosition);
              float worn = ${wear ? `smoothstep(${f(WEATHER.far)}, ${f(WEATHER.far * 0.6)}, dist)` : "0.0"};
              vec4 m = vec4(0.5);
              float chips = 0.5, fineR = 0.5;
              ${
                wear
                  ? `// (Read at the top level, outside any branch: the GPU works out its mip level
              // from neighbouring pixels by itself, the cheapest read there is.)
              m = texture2D(uBrWxMask, uv / ${f(WEATHER.coarse)} + vBrWxSeed.xy);
              chips = m.b;
              fineR = m.a;`
                  : ""
              }
              ${
                lite || !wear
                  ? ""
                  : `float close = 1.0 - smoothstep(${f(WEATHER.near * 0.6)}, ${f(WEATHER.near)}, dist);
              // The fine scale's coordinates and their size on screen, worked out here: the
              // read itself is in a branch below, where a pixel's neighbours are not reliable.
              vec2 uvF = uv / ${f(WEATHER.fine)} + vBrWxSeed.yx;
              vec2 fdx = dFdx(uvF), fdy = dFdy(uvF);
              // The brick courses' cells and their size on screen (needed in a branch below,
              // where a pixel's neighbours are not to be relied on).
              vec2 bt = vec2(uv.x / 0.24 + 0.5 * floor(uv.y / 0.075), uv.y / 0.075);
              vec2 bw = fwidth(bt);`
              }
              vec3 c = diffuseColor.rgb;
              float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
              float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
              float sat = (hi - lo) / max(hi, 0.001);
              // Light and plain: plaster, siding, concrete. Brick, stone and wood keep theirs.
              float plain = smoothstep(0.1, 0.26, lum) * (1.0 - smoothstep(0.2, 0.42, sat)) * wall;
              // Its paint, with the surface's own light and dark kept (half of it: a dark wall
              // painted a dark colour was black).
              c = mix(c, vBrWxPaint.rgb * clamp(0.55 + 0.45 * lum / 0.5, 0.7, 1.25), plain * vBrWxPaint.a);
              lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
              // The wear, where it shows: beyond, the wall keeps its paint and pays no more.
              ${wear ? "" : "/*"}
              if (worn > 0.0) {
              vec3 fresh = c;
              // Blotched; sun-bleached in drifts (paler, with less colour).
              c *= 1.0 + (m.r - 0.5) * 0.26 * (0.35 + age);
              float drift = smoothstep(0.45, 0.8, m.a);
              float bleach = smoothstep(0.5, 0.2, m.a) * age * 0.42 * wall;
              c = mix(c, mix(c, vec3(lum), 0.55) * 1.18 + 0.012, bleach);
              // Stains in drifts on every face; on the walls they run down in streaks.
              float streak = smoothstep(0.5, 0.82, m.g) * wall;
              c = mix(c, c * vec3(0.56, 0.5, 0.44), min(1.0, age * 1.2) * (0.2 * drift + 0.6 * streak * (0.4 + 0.6 * drift)));
              // The paint gone in patches, to what is under it; a shadow line round each patch.
              // Anything painted peels (not what is near black: openings, tar, shadowed glass).
              float coat = wall * smoothstep(0.02, 0.08, lum);
              float edge = 0.86 - 0.2 * clamp(age * vBrWxSeed.z, 0.0, 1.0);
              // (Most of a wall is far from any patch: the rest is worked out only near one.)
              if (coat > 0.0 && m.r * 0.8 + 0.2 > edge - 0.04) {
                ${
                  lite
                    ? ""
                    : `// The patches' ragged edges and the plaster's grain, up close.
                if (close > 0.0) {
                  vec4 m2 = textureGrad(uBrWxMask, uvF, fdx, fdy);
                  chips = mix(chips, m2.b, close);
                  fineR = mix(fineR, m2.r, close);
                }`
                }
                float pm = m.r * 0.8 + chips * 0.2;
                float peel = smoothstep(edge, edge + 0.03, pm) * coat;
                float rim = smoothstep(edge - 0.04, edge, pm) * coat - peel;
                // Under it: pale plaster or bare wood where the paint is dark or coloured, grey
                // render where it is pale; brick where the district is brick and the wall plain.
                vec3 plaster = mix(vec3(0.46, 0.41, 0.33), vec3(0.2, 0.19, 0.17), smoothstep(0.22, 0.5, lum) * (1.0 - smoothstep(0.2, 0.45, sat)));
                vec3 brick = vec3(0.27, 0.13, 0.09);
                ${
                  lite
                    ? ""
                    : `// Its courses up close (each brick its own shade, mortar between), fading to
                // the brick's mean where a course is under a pixel or two.
                if (close > 0.0 && peel > 0.0 && vBrWxPar.w * plain > 0.0) {
                  float near = clamp(1.0 - max(bw.x, bw.y) * 1.6, 0.0, 1.0) * close;
                  vec2 bf = abs(fract(bt) - 0.5);
                  float mortar = max(smoothstep(0.5 - 0.035 - bw.x, 0.5 - 0.035, bf.x), smoothstep(0.5 - 0.1 - bw.y, 0.5 - 0.1, bf.y));
                  float shade = fract(sin(dot(floor(bt), vec2(127.1, 311.7))) * 43758.5453);
                  brick = mix(brick, mix(brick * (0.7 + 0.6 * shade), vec3(0.4, 0.37, 0.33), mortar), near);
                }`
                }
                vec3 under = mix(plaster, brick, vBrWxPar.w * plain) * (0.82 + 0.36 * fineR);
                c = mix(c * (1.0 - 0.22 * rim), under, peel);
              }
              // Dirt splashed up from the ground, higher here and lower there.
              float dirt = (1.0 - smoothstep(0.04, 0.3 + 1.0 * m.a, h)) * wall;
              c = mix(c, mix(c, vec3(0.1, 0.085, 0.065), 0.6), dirt * (0.3 + 0.55 * age));
              // Moss: on the roofs in drifts, on the walls near the ground.
              float moss = smoothstep(0.62 - 0.25 * damp, 0.9 - 0.25 * damp, m.a * 0.6 + chips * 0.4) * damp * age;
              moss *= max(roof, wall * (1.0 - smoothstep(0.2, 2.2, h)));
              c = mix(c, vec3(0.085, 0.13, 0.05) * (0.7 + 0.6 * fineR), moss * 0.75);
              c = mix(fresh, c, worn);
              }
              ${wear ? "" : "*/"}
              diffuseColor.rgb = c;
            }
            #include <alphamap_fragment>`,
          );
      };
      const key = material.customProgramCacheKey;
      material.customProgramCacheKey = () =>
        `${key.call(material)}|br-weather-v7-${lite ? "l" : "f"}${wear ? "w" : "p"}`;
      material.needsUpdate = true;
    },
    dispose() {
      mask.dispose();
      districts.dispose();
      palette.dispose();
    },
  };
}
