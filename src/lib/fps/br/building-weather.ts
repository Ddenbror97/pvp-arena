import * as THREE from "three";
import type { WorldMeta } from "./world";
import { districtAt, DISTRICT_IDS, DISTRICTS } from "./districts";

export { districtAt, districtOf, DISTRICT_IDS, DISTRICTS } from "./districts";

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
 * beyond, a building keeps its paint and the wear's mean tone (WEAR_MEAN) and costs no read.
 * `lite` (the low hardware tier) leaves the second read out: the same look with softer edges.
 *
 * (The mean tone is from 2026-11-30. Until then a building beyond 400 m was its fresh paint, and
 * the wear came on over it between 400 and 240 m: under the parachute a town's roofs went
 * green and its walls' feet dark as it came near, and the ruins' paving turned from bare stone
 * to moss (owner: buildings "become painted, or progressively load as the player approaches";
 * the ruins "paint when player fly over the forest"). The wear's patterns still come into
 * focus over those metres, as any texture does, but about the tone the building had all along:
 * each stain, drift and patch of moss is spread over the surface beforehand in the share the
 * mask gives it.)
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
  /** Colours a district has to choose from. */
  colours: 8,
} as const;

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
 * Skyline Residences' three towers (sky-*: the same stacked storeys) likewise (owner, 2026-12-05:
 * "i want all those LOD optimizations the rest of the world have to the new buildings").
 */
const NOT_BUILT =
  /^((condo|office|brick)-(floor|lobby|roof-[ab])|sky-(spire|terrace|basalt)-(floor|lobby|roof)|quarry-face|.*-ship|.*yacht|.*-wreck|tugboat|trawler.*|lct-ferry|oil-tanker|ew-yard.*|ew-road|pitch-lines|tennis-court|ruin-paving|power-pole|pole-transformer|pylon|radio-mast|sniper-mast|traffic-signal|city-lamp|billboard.*|sign-gantry|rail-crossing|swimming-pool|campsite|.*tent.*|awning|a320|field-tractor|wreck-car|semi-cab|radar-truck|rope-bridge|catapult.*|trebuchet.*|siege-tower.*|strait-pylon-.*|iso-40-.*|rust-container)$/;
/** Classes whose models weather (props-renderer.ts RINGS). */
export const WEATHER_CLASSES = new Set([
  "dwelling",
  "building",
  "shop",
  "outbuilding",
  "hero",
  "structure",
]);

/**
 * The house lots' garden walls (build_lot_walls.mjs): aged like the buildings, but in their own
 * paint and alike from section to section (a run of wall is 2.4 m sections, each a placement).
 */
const LOT_WALL = /^lot-wall-/;

/** Whether a model weathers. */
export function weathers(id: string, cls: string): boolean {
  return (WEATHER_CLASSES.has(cls) && !NOT_BUILT.test(id)) || LOT_WALL.test(id);
}

/** Whether a weathering model takes its district's paint and its own age (not the lot walls). */
export function repaints(id: string): boolean {
  return !LOT_WALL.test(id);
}

/** The attribute a geometry carries for the patch: its placement's origin in its own space. */
export const ORIGIN = "brOrigin";

/**
 * What the wear comes to over a whole wall or roof: the means, over the mask (maskPixels), of
 * the weights the shader works out from it pixel by pixel. With these a surface too far to
 * read the mask for takes the tone the wear averages to (`meanWear`).
 * tests/br-one-look.test.ts works them out again from the mask, and checks the tone they give
 * against the wear itself; `node scripts/br/map-audit/run.mjs wear-mean` prints them as they
 * should stand, for when the mask or the wear changes.
 */
export const WEAR_MEAN = {
  /** The patches' mask about its middle (R − 0.5). */
  blotch: -0.0313,
  /** Sun-bleached share (the drifts' low end), the drifts, and the streaks with their drifts. */
  bleach: 0.1955,
  drift: 0.3777,
  streak: 0.1054,
  /**
   * The share of a coat that has peeled, and of the shadow line round the patches, by how far
   * gone it is (0 … 1): `gone * (a + gone * (b + gone * c))` and `a + gone * (b + gone * c)`.
   */
  peel: [0.0164, -0.0034, 0.071],
  rim: [0.0034, 0.0027, 0.0416],
  /** What shows under the paint, in the grain it has there. */
  under: 1.026,
  /** The dirt line by height above the base (m): 1 − smoothstep(lo, hi, h). */
  dirt: [-0.02, 0.88],
  /** The mossed share by damp: `a + damp * (b + damp * c)`; and the moss's tone: `a + b * damp`. */
  moss: [0.0471, 0.2767, 0.239],
  mossTone: [1.1912, -0.0934],
} as const;

/**
 * GLSL: the vec3 `c` (a surface in its paint) in the wear's mean tone. In scope: `lum` (c's),
 * `sat` and `plain` (PLAIN_WALL), `wall` and `roof` (how upright; how much it faces the sky),
 * `h` (m above the building's base), `age`, `damp`, and the building's `vBrWxPar`,
 * `vBrWxSeed` (BuildingWeather.siteOf). The steps are the wear's own (createBuildingWeather),
 * each with the mask's mean in the mask's place.
 */
export function meanWear(c: string): string {
  const k = WEAR_MEAN,
    n = (x: number) => x.toFixed(4);
  // (Each step multiplied out: a mix of a colour with a multiple of itself is one multiply,
  // a mix with a mix one mix. Every far wall of every building runs this.)
  return `{
                // Blotched; sun-bleached in drifts (paler, with less colour).
                ${c} *= 1.0 + ${n(k.blotch * 0.26)} * (0.35 + age);
                float mwBleach = ${n(k.bleach * 0.42)} * age * wall;
                ${c} = ${c} * (1.0 - ${n(1 - 0.45 * 1.18)} * mwBleach) + mwBleach * (${n(0.55 * 1.18)} * lum + 0.012);
                // Stained in drifts, and in streaks down the walls.
                ${c} *= 1.0 - min(1.0, age * 1.2) * (${n(0.2 * k.drift)} + ${n(0.6 * k.streak)} * wall) * vec3(0.44, 0.5, 0.56);
                // Peeled to what is under the paint, a shadow line round each patch.
                float mwCoat = wall * smoothstep(0.02, 0.08, lum);
                float mwGone = clamp(age * vBrWxSeed.z, 0.0, 1.0);
                vec3 mwUnder = mix(vec3(0.46, 0.41, 0.33), vec3(0.2, 0.19, 0.17), smoothstep(0.22, 0.5, lum) * (1.0 - smoothstep(0.2, 0.45, sat)));
                mwUnder = mix(mwUnder, vec3(0.27, 0.13, 0.09), vBrWxPar.w * plain) * ${n(k.under)};
                ${c} = mix(
                  ${c} * (1.0 - mwCoat * (${n(0.22 * k.rim[0])} + mwGone * (${n(0.22 * k.rim[1])} + mwGone * ${n(0.22 * k.rim[2])}))),
                  mwUnder,
                  mwCoat * mwGone * (${n(k.peel[0])} + mwGone * (${n(k.peel[1])} + mwGone * ${n(k.peel[2])})));
                // Dirt splashed up from the ground; moss on the roofs and at the walls' feet.
                ${c} = mix(${c}, vec3(0.1, 0.085, 0.065), (0.6 - 0.6 * smoothstep(${n(k.dirt[0])}, ${n(k.dirt[1])}, h)) * wall * (0.3 + 0.55 * age));
                float mwMoss = (${n(k.moss[0])} + damp * (${n(k.moss[1])} + damp * ${n(k.moss[2])})) * damp * age * max(roof, wall * (1.0 - smoothstep(0.2, 2.2, h)));
                ${c} = mix(${c}, vec3(0.085, 0.13, 0.05) * (${n(k.mossTone[0])} + ${n(k.mossTone[1])} * damp), mwMoss * 0.75);
              }`;
}

/** GLSL: the uniforms the paint reads (`BuildingWeather.lend` supplies them). */
export const PAINT_UNIFORMS = `uniform sampler2D uBrWxDistricts;
            uniform sampler2D uBrWxPalette;`;
/**
 * GLSL: of a surface's colour `c` (a vec3) with `wall` (how upright it is, 0 to 1), how much
 * is light and plain: plaster, siding, concrete. Brick, stone and wood keep theirs. Declares
 * `lum`, `sat`, `plain`.
 */
export const PLAIN_WALL = `float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
              float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
              float sat = (hi - lo) / max(hi, 0.001);
              // Light and plain: plaster, siding, concrete. Brick, stone and wood keep theirs.
              float plain = smoothstep(0.1, 0.26, lum) * (1.0 - smoothstep(0.2, 0.42, sat)) * wall;`;
/**
 * GLSL: `c` in its paint (`vBrWxPaint`), with the surface's own light and dark kept (half of
 * it: a dark wall painted a dark colour was black).
 */
export const PAINT_WALL = `c = mix(c, vBrWxPaint.rgb * clamp(0.55 + 0.45 * lum / 0.5, 0.7, 1.25), plain * vBrWxPaint.a);`;

export type BuildingWeather = {
  /** Whether a material can weather: opaque, not glowing, not glass or bare metal. */
  suits: (material: THREE.Material) => boolean;
  /**
   * Patch a material's shader (once; before its first use). `wear`: the peeling, stains, dirt
   * and moss as well as the paint (the near and middle LODs); without it, the paint alone (the
   * far LOD, where the wear is under a pixel).
   */
  apply: (
    material: THREE.MeshStandardMaterial,
    options?: {
      wear?: boolean;
      /** Its district's paint, and an age and wear pattern its own (repaints()). */
      own?: boolean;
    },
  ) => void;
  /** Give a geometry its placement's origin (`local`: the mesh's matrix in its model). */
  place: (geometry: THREE.BufferGeometry, local: THREE.Matrix4) => void;
  /**
   * For a material that stands in for buildings without being one (the far proxies,
   * far-buildings.ts): the paint's textures on its shader, and the GLSL (fragment shader, in
   * a block) that works out the building standing at `at` (its origin in the world, a GLSL
   * expression with .xz and .y) exactly as its own materials do: `vBrWxPaint` (its paint's
   * colour, and in the alpha whether it is painted), `vBrWxPar` (its base's height, its age,
   * its district's damp, brick under the paint) and `vBrWxSeed`.
   */
  lend: (shader: { uniforms: Record<string, unknown> }) => void;
  siteOf: (at: string) => string;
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
  /**
   * The building standing at `at`. Independent picks from where it stands (to the half metre).
   * Off the half-metre grid by a quarter: the layout places on a 1 cm grid, often on a whole or
   * half metre, where floor() flips with the last bit of the interpolation and the paint and
   * the wear speckled from pixel to pixel (a wall's frame-to-frame flicker 0.19 → 46 per mille
   * while turning, 2026-11-29). At + 0.25 every 1 cm grid point is 0.01 or more from a step.
   * Declares `s` and `s5` (the picks), `brD` (its district: age, palette row with brick and
   * peel in the low bits `brLow`, share repainted, damp), `vBrWxPaint`, `vBrWxPar` and
   * `vBrWxSeed`.
   */
  const siteOf = (at: string) => `vec2 brC = floor(${at}.xz * 2.0 + 0.25);
              float s0 = fract(sin(dot(brC, vec2(12.9898, 78.233))) * 43758.5453);
              vec4 s = fract(s0 * vec4(1.0, 57.31, 113.7, 271.9) + vec4(0.0, 0.37, 0.71, 0.13) * (s0 + 1.0));
              float s5 = fract(s.x * 17.31 + s.w * 5.17);
              vec4 brD = texture2D(uBrWxDistricts, ${at}.xz / ${f(size)} + 0.5);
              float brLow = mod(floor(brD.g * 255.0 + 0.5), 8.0);
              float brRow = floor(brD.g * 255.0 / 8.0 + 0.01);
              // Its paint (each a little its own: sun-faded more or less, never fresh from the tin).
              vec3 brPaint = texture2D(uBrWxPalette, vec2((floor(s.x * ${WEATHER.colours}.0) + 0.5) / ${WEATHER.colours}.0, (brRow + 0.5) / ${DISTRICT_IDS.length}.0)).rgb;
              brPaint = mix(brPaint, vec3(dot(brPaint, vec3(0.2126, 0.7152, 0.0722))), 0.18) * (1.05 + 0.3 * s.y);
              vec4 vBrWxPaint = vec4(brPaint, step(s.z, brD.b));
              // Its base, its age about its district's, its district's damp, brick or plaster.
              vec4 vBrWxPar = vec4(${at}.y, clamp(brD.r * (0.45 + 1.1 * s.w), 0.0, 1.0), brD.a, step(3.5, brLow));
              vec3 vBrWxSeed = vec3(s.y * 7.0, s5 * 5.0, mod(brLow, 4.0) / 3.0 * (0.5 + s5));`;
  return {
    mask: uMask,
    siteOf,
    lend(shader) {
      shader.uniforms["uBrWxDistricts"] = uDistricts;
      shader.uniforms["uBrWxPalette"] = uPalette;
    },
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
    apply(material, { wear = true, own = true } = {}) {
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
            ${PAINT_UNIFORMS}
            varying vec3 vBrWxAt;`,
          )
          // After the surface's own colour is whole (its texture, its vertex colours, and the
          // patches that paint those).
          .replace(
            "#include <alphamap_fragment>",
            `{
              // The point in the world, from the view position the material carries.
              vec3 vBrWxPos = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
              ${siteOf("vBrWxAt")}
              ${
                own
                  ? ""
                  : `// A run of sections alike: the district's age, one pattern in world space.
              vBrWxPar.y = brD.r * 0.9;
              vBrWxSeed = vec3(0.0, 0.0, mod(brLow, 4.0) / 3.0 * 0.75);`
              }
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
              float chips = 0.5, fineR = 0.5, peelAA = 0.0;
              ${
                wear
                  ? `// (Read at the top level, outside any branch: the GPU works out its mip level
              // from neighbouring pixels by itself, the cheapest read there is.)
              m = texture2D(uBrWxMask, uv / ${f(WEATHER.coarse)} + vBrWxSeed.xy);
              chips = m.b;
              fineR = m.a;
              // How much the patches' mask changes across a pixel: their edge is spread over at
              // least that, so it does not crawl from pixel to pixel as you move.
              peelAA = fwidth(m.r) * 0.8;`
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
              // (Their size on screen from the courses' continuous coordinates: the half-brick
              // offset jumps at every course, and fwidth(bt) there was a whole brick wide, so a
              // line of pixels along every mortar row lost the bricks and blinked as you moved;
              // owner, 2026-11-29: "texture flicker here".)
              vec2 bw = fwidth(vec2(uv.x / 0.24, uv.y / 0.075));`
              }
              vec3 c = diffuseColor.rgb;
              ${PLAIN_WALL}
              // Its paint.
              ${own ? "" : "//"} ${PAINT_WALL}
              lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
              // The tone the wear comes to over the whole surface: what it is drawn in where
              // the wear is too far to read, and what the wear's patterns come in about.
              vec3 brMean = c;
              if (worn < 1.0) ${meanWear("brMean")}
              // The wear, where it shows: beyond, the wall keeps that tone and pays no more.
              ${wear ? "" : "/*"}
              if (worn > 0.0) {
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
                float peel = smoothstep(edge - peelAA, edge + 0.03 + peelAA, pm) * coat;
                float rim = smoothstep(edge - 0.04 - peelAA, edge, pm) * coat - peel;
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
              }
              ${wear ? "" : "*/"}
              diffuseColor.rgb = mix(brMean, c, worn);
            }
            #include <alphamap_fragment>`,
          );
      };
      const key = material.customProgramCacheKey;
      material.customProgramCacheKey = () =>
        `${key.call(material)}|br-weather-v9-${lite ? "l" : "f"}${wear ? "w" : "p"}${own ? "" : "o"}`;
      material.needsUpdate = true;
    },
    dispose() {
      mask.dispose();
      districts.dispose();
      palette.dispose();
    },
  };
}
