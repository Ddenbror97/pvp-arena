import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { S, SEG, voidSector, type MineVoids } from "./mine";
import { mineLamps, type MineLamp } from "./mine-lamps";
import { MINE_PORTALS, MINE_SECTORS, MINE_TUNNELS, tunnelLine } from "./mine-layout";
import { mineSectorGraph } from "./mine-sectors";
import { mineCuttingMeshes, mineParts, type MineFinish, type MinePart } from "./mine-structures";
import {
  mineSigns,
  signArrow,
  SIGN_H,
  SIGN_W,
  type MineSign,
  type MineSignFace,
} from "./mine-signs";
import { mineProps } from "./mine-props";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MINE_WATER, mineField, seatLamps, SURFACE } from "./mine-surface";
import { LAYER_TARGET } from "./ground-style";

/**
 * Iron Peak Mines drawn (owner's spec §14): the rock (chunks baked offline by
 * scripts/br/bake-mine.mjs and streamed in near the camera), the built parts, the lamps and the
 * flooded cave's water, and — per camera — what is drawn at all:
 *
 *  - outside, only the sectors seen into through a portal near the camera;
 *  - inside, the camera's sector and those seen through the openings in view (a walk of the
 *    sector graph, mine-sectors.ts: deterministic, no GPU queries, conservative);
 *  - and whether the outdoor world needs drawing (`outdoor`): not when no way out is in view.
 *    island-scene.ts then neither draws nor updates the terrain, trees, grass, water,
 *    buildings and props, and the arena drops the sky and the sun (br-arena.ts).
 *
 * The rock's light is baked (lamps, daylight, ambient occlusion); only a grenade's flash or
 * fire is added live, from the light the grenade renderer moves (no other lights touch it).
 */

export type MineView = {
  /** The camera is in a void. */
  inside: boolean;
  /** The camera's sector (MINE_SECTORS), or null outside. */
  sector: string | null;
  /** Whether anything outdoors can be in view near enough to matter (draw the island). */
  outdoor: boolean;
  /**
   * A way out is in view, however far (the sky's colour behind the rock: a far portal's
   * opening is daylight without drawing the island for a few pixels of it).
   */
  sky: boolean;
  /** How much of the outdoor light reaches the camera (0 deep inside … 1 outside). */
  daylight: number;
};

export type MineScene = {
  root: THREE.Group;
  update(camera: THREE.PerspectiveCamera): MineView;
  /** The island's ground textures (terrain.ts groundLayer): the rock and the floors' layers. */
  setGround(
    ground: {
      albedo: THREE.Texture;
      rock: number;
      soil: number;
      gravel: number;
      mud: number;
      concrete: number;
    } | null,
  ): void;
  /**
   * Whether the rock round (x, y, z) is in (loading it if not): a spectator's cut there waits
   * for it (island-scene.ts prepareView).
   */
  prepare(x: number, y: number, z: number): boolean;
  /** Every chunk loaded and uploaded (still captures, tests): resolves when they all are. */
  loadAll(): Promise<void>;
  /** The grenades' light (nade-renderer.ts): the rock takes its flash and fire live. */
  setFlashLight(light: THREE.PointLight | null): void;
  stats(): Record<string, number>;
  dispose(): void;
};

type ChunkInfo = {
  id: number;
  tunnel: string;
  sector: string;
  file: string;
  bounds: [number, number, number, number, number, number];
  tris: number;
  verts: number;
};

/** Load chunks within this of the camera (m), and keep them until this far (hysteresis). */
const LOAD_M = 140;
const KEEP_M = 700;
/** Openings followed from the camera's sector, at most this far (m). */
const SEE_M = 320;
/** Outside: a portal's sector is looked into within this (m). */
const PORTAL_SEE_M = 260;
/** Outside: the props past the portals are drawn this near the nearest (m), the parts this. */
const OUTSIDE_PROPS_M = 300,
  OUTSIDE_PARTS_M = 900;
/** Inside: the island is drawn while a way out in view is this near (m). */
const OUTDOOR_M = 110;
/**
 * A way out is in view when a sphere this big round its mouth is in the frustum (the portal's
 * open cutting, the shaft's collar), or the camera is this near it whichever way it looks (m).
 */
const MOUTH_R = 25,
  MOUTH_NEAR_M = 30;

const FINISH: Record<MineFinish, [number, number, number]> = {
  grating: [0.2, 0.2, 0.19],
  steel: [0.26, 0.25, 0.23],
  stair: [0.24, 0.22, 0.2],
  rail: [0.2, 0.19, 0.17],
  post: [0.55, 0.42, 0.06],
  concrete: [0.42, 0.41, 0.38],
  timber: [0.3, 0.21, 0.13],
  set: [0.3, 0.17, 0.09],
  door: [0.2, 0.23, 0.21],
};

/**
 * Out in the open, by the sun (owner, 2026-12-01: "poolish the exits to look proper, add
 * relevent colors to the house"): the concrete a warm weathered grey (and textured, see
 * outdoorMaterial), the portals' and the headhouse door's steel frames the mines' yellow,
 * the roof's steel deck galvanised grey, the door a painted dark green-grey.
 */
const OUTDOOR: Record<MineFinish, [number, number, number]> = {
  ...FINISH,
  concrete: [0.6, 0.58, 0.54],
  set: [0.6, 0.45, 0.1],
  steel: [0.34, 0.35, 0.36],
  rail: [0.3, 0.3, 0.29],
  stair: [0.55, 0.53, 0.5],
  door: [0.2, 0.26, 0.23],
};

const TILT = new THREE.Matrix4();
/** How far round a portal's mouth (m) its entrance textures reach (the rock's own beyond). */
const ENTRANCE_M = 26;
/**
 * The entrance textures' gains: each one's mean (as stored, 1024² WebP) brought to the rock's
 * and floor's palette brightness (LAYER_TARGET), its colour kept. Means: rock wall 0.37, gravel
 * 0.53, concrete 0.51 (luminance).
 */
const ENTRANCE_TEXTURES = { rock: 0.31 / 0.37, gravel: 0.26 / 0.53, concrete: 1 / 0.51 };
/** A part's box (turned about its centre, if it is: MinePart.turn) as a unit cube's matrix. */
function partMatrix(p: MinePart, m: THREE.Matrix4) {
  const [x0, y0, z0, x1, y1, z1] = p.box;
  if (p.turn) m.makeRotationY(p.turn);
  else m.identity();
  if (p.tilt) m.multiply(TILT.makeRotationX(p.tilt));
  m.scale(new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0));
  return m.setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

export function createMineScene(
  mine: MineVoids,
  ground: (x: number, z: number) => number,
  manifestUrl: string,
  download: (path: string) => Promise<ArrayBuffer>,
  /** Loads the props' models (island-scene.ts's, with the meshopt decoder). */
  loader?: GLTFLoader,
  /** A model file's URL by id and LOD (the island's models folder). */
  modelUrl?: (id: string, lod: number) => string,
): MineScene {
  const root = new THREE.Group();
  root.name = "iron-peak-mines";
  const graph = mineSectorGraph(mine);
  // (Seated on the rock as drawn, as the bake lit it: mine-surface.ts seatLamps.)
  const lamps = seatLamps(mineField({ heightAt: ground }), mineLamps(ground));

  // ------------------------------------------------------------------ rock material
  const uniforms = {
    uGroundA: { value: null as THREE.Texture | null },
    uGroundOn: { value: 0 },
    uLayers: { value: new THREE.Vector4(7, 3, 6, 9) },
    uGravel: { value: 8 },
    uFlashPos: { value: new THREE.Vector4(0, -1e5, 0, 1) },
    uFlashColor: { value: new THREE.Vector3() },
    uFog: { value: new THREE.Vector4(0.012, 0.013, 0.016, 0.011) },
    uFlat: {
      value: [LAYER_TARGET.rock, LAYER_TARGET.soil, LAYER_TARGET.mud, LAYER_TARGET.concrete].map(
        (c) => new THREE.Vector3(...c),
      ),
    },
    // The entrances' own textures (owner, 2026-12-01: "new textures that fits a mine … at the
    // entrances"; public/fps/br/mine-textures, CC0 from Poly Haven): rock walls, gravel floors
    // and the concrete of the walls, within ENTRANCE_M of a portal's mouth.
    uEntRock: { value: null as THREE.Texture | null },
    uEntGravel: { value: null as THREE.Texture | null },
    uEntOn: { value: 0 },
    uPortals: {
      value: MINE_PORTALS.map(
        (p) =>
          new THREE.Vector4(
            p.x - p.dir[0] * 4,
            p.floor,
            p.z - p.dir[1] * 4,
            p.id === "C" ? 7 : ENTRANCE_M,
          ),
      ),
    },
  };
  const entranceBase = new URL(manifestUrl, location.href);
  // (Drawn once all three are in: before that, the rock's and the parts' own look.)
  let entranceLoaded = 0;
  const entranceTexture = (name: string) => {
    const t = new THREE.TextureLoader().load(
      new URL(`../mine-textures/${name}`, entranceBase).href,
      () => {
        if (++entranceLoaded === 3) uniforms.uEntOn.value = 1;
      },
    );
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  // (Each brought to the rock's and floor's own brightness, its colour kept: the gain over its
  // mean, ENTRANCE_TEXTURES.)
  uniforms.uEntRock.value = entranceTexture("rock-wall-v1.webp");
  uniforms.uEntGravel.value = entranceTexture("gravel-v1.webp");
  const rock = new THREE.MeshBasicMaterial({ fog: false });
  rock.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aLight;
        attribute vec4 aMat;
        varying vec3 vMineWorld;
        varying vec3 vMineNormal;
        varying vec4 vMineLight;
        varying vec4 vMineMat;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMineWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vMineNormal = normalize(mat3(modelMatrix) * normal);
        vMineLight = aLight;
        vMineMat = aMat;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray uGroundA;
        uniform float uGroundOn;
        uniform vec4 uLayers;
        uniform float uGravel;
        uniform vec4 uFlashPos;
        uniform vec3 uFlashColor;
        uniform vec4 uFog;
        uniform vec3 uFlat[4];
        uniform sampler2D uEntRock;
        uniform sampler2D uEntGravel;
        uniform float uEntOn;
        uniform vec4 uPortals[${MINE_PORTALS.length}];
        varying vec3 vMineWorld;
        varying vec3 vMineNormal;
        varying vec4 vMineLight;
        varying vec4 vMineMat;
        // Triplanar: the layer seen from the three axes, blended by the normal.
        vec3 tri(float layer, vec3 p, vec3 w, float s, int flatIndex) {
          if (uGroundOn < 0.5) return uFlat[flatIndex];
          vec3 x = texture(uGroundA, vec3(p.zy * s, layer)).rgb;
          vec3 y = texture(uGroundA, vec3(p.xz * s, layer)).rgb;
          vec3 z = texture(uGroundA, vec3(p.xy * s, layer)).rgb;
          return x * w.x + y * w.y + z * w.z;
        }
        // A floor's layer seen from above only.
        vec3 top(float layer, vec2 q, float s, int flatIndex) {
          if (uGroundOn < 0.5) return uFlat[flatIndex];
          return texture(uGroundA, vec3(q * s, layer)).rgb;
        }
        vec3 tri2(sampler2D t, vec3 p, vec3 w, float s) {
          return texture(t, p.zy * s).rgb * w.x + texture(t, p.xz * s).rgb * w.y + texture(t, p.xy * s).rgb * w.z;
        }
        // How much of an entrance a point is: 1 at a portal's mouth, none past its reach.
        float entrance(vec3 p) {
          float e = 0.0;
          for (int i = 0; i < ${MINE_PORTALS.length}; i++) {
            vec4 q = uPortals[i];
            e = max(e, 1.0 - smoothstep(q.w * 0.6, q.w, length(p.xz - q.xz)));
          }
          return e * uEntOn;
        }
        float mhash(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        // Smooth value noise (the rock's two layouts blended over the walls).
        float mnoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(mhash(i), mhash(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(mhash(i + vec3(0.0, 1.0, 0.0)), mhash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(mhash(i + vec3(0.0, 0.0, 1.0)), mhash(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(mhash(i + vec3(0.0, 1.0, 1.0)), mhash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
            f.z);
        }
`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 n = normalize(vMineNormal);
          vec3 w = pow(abs(n), vec3(4.0));
          w /= (w.x + w.y + w.z);
          vec3 p = vMineWorld;
          float tone = vMineMat.r, wet = vMineMat.g, iron = vMineMat.b, lined = vMineMat.a;
          // Rock: two scales of the island's rock layer; the strata's tone picks slate, basalt,
          // brown stone or a pale mineral band.
          // The fine scale's 3.2 m repeat was a plain grid on a big room's wall (the main hall):
          // a second layout (turned a quarter about the vertical, another scale) blended in by
          // a slow noise breaks it.
          vec3 r1 = mix(
            tri(uLayers.x, p, w, 0.31, 0),
            tri(uLayers.x, vec3(p.z, p.y, -p.x) * 0.83 + 13.1, w.zyx, 0.31, 0),
            smoothstep(0.32, 0.68, mnoise(p * 0.19)));
          vec3 r2 = tri(uLayers.x, p * 1.0 + 7.3, w, 0.09, 0);
          vec3 base = mix(r1, r1 * r2 * 2.4, 0.45);
          vec3 slate = vec3(0.85, 0.87, 0.9), basalt = vec3(0.55, 0.56, 0.58),
            brown = vec3(1.02, 0.86, 0.7), pale = vec3(1.25, 1.17, 1.02);
          vec3 tint = tone < 0.33 ? mix(basalt, slate, tone / 0.33)
            : tone < 0.66 ? mix(slate, brown, (tone - 0.33) / 0.33)
            : mix(brown, pale, (tone - 0.66) / 0.34);
          vec3 albedo = base * tint;
          // (Every texture fetch here and below is outside any branch: in one, its mip level
          // has no derivatives to go by.)
          float ent = entrance(p);
          vec3 er = tri2(uEntRock, p, w, ${(1 / 2.6).toFixed(4)});
          albedo = mix(albedo, er * ${ENTRANCE_TEXTURES.rock.toFixed(4)}, ent);
          // Iron staining: rust-orange streaks.
          albedo = mix(albedo, albedo * vec3(1.55, 0.95, 0.58), iron);
          // Concrete lining (rooms' lower walls, the portals' first metres).
          vec3 crete = tri(uLayers.w, p, w, 0.25, 3) * vec3(1.02, 1.0, 0.97);
          albedo = mix(albedo, crete, lined);
          // Floors: the mine's own (owner, 2026-12-01: "floors to look unique and match a
          // mine"; the island's soil was a streaky field layer that smeared as you walked):
          // compacted rock dust and grit, black patches of coal and
          // ore dust, pale drifts of rock dust, rust where iron water seeps, mud where wet.
          // Natural tones only, from the rock's own strata.
          float floorW = smoothstep(0.55, 0.8, n.y);
          {
            // Compacted dust: the soil layer, two layouts turned against each other (its
            // streaks then run no one way) and flattened toward its own mean; rock grit from the
            // strata; the gravel layer fine, as grain over both. (Each alone read wrong: the
            // soil streaked as you walked, the gravel was a cobbled street.) Seen from above
            // only: a floor is flat.
            float mixN = smoothstep(0.3, 0.7, mnoise(p * 0.23));
            vec3 s1 = top(uLayers.y, p.xz, 0.9, 1);
            vec3 s2 = top(uLayers.y, vec2(p.z, -p.x) * 0.77 + 5.3, 0.9, 1);
            vec3 soil = mix(s1, s2, 0.5);
            float soilM = dot(soil, vec3(0.333));
            soil = mix(vec3(soilM), soil, 0.55);
            vec3 grain = mix(top(uGravel, p.xz, 2.4, 1), top(uGravel, p.xz * 1.31 + 2.2, 2.4, 1), mixN);
            float grainK = uGroundOn > 0.5 ? clamp(dot(grain, vec3(0.333)) / 0.34, 0.7, 1.3) : 1.0;
            vec3 mud = top(uLayers.z, p.xz, 0.38, 2) * vec3(0.5, 0.48, 0.44);
            vec3 eg = mix(
              texture(uEntGravel, p.xz * 0.85).rgb,
              texture(uEntGravel, vec2(p.z, -p.x) * 0.69 + 0.37).rgb,
              smoothstep(0.3, 0.7, mnoise(p * 0.21)));
            vec3 grit = r1 * tint * 0.72;
            vec3 dirt = mix(soil * vec3(0.62, 0.6, 0.57), grit, 0.5) * mix(1.0, grainK, 0.6);
            float patchN = mnoise(p * vec3(0.31, 0.0, 0.31) + 3.7);
            float driftN = mnoise(p * vec3(0.17, 0.0, 0.17) - 9.1);
            // Coal and ore dust, trodden dark; pale rock dust along the quieter edges.
            dirt = mix(dirt, dirt * vec3(0.4, 0.4, 0.42), smoothstep(0.58, 0.8, patchN) * 0.85);
            dirt = mix(dirt, dirt * vec3(1.3, 1.26, 1.18), smoothstep(0.34, 0.16, driftN) * 0.55);
            // Fine grain over all of it.
            dirt *= 0.9 + 0.2 * mnoise(p * 3.1);
            // Rust where the iron water seeps.
            dirt = mix(dirt, dirt * vec3(1.28, 0.9, 0.62), iron * 0.7);
            // At the entrances, the gravel's own texture.
            // (Over the dust's own dark patches and drifts, so the mouth isn't one even grey.)
            float dustK = dot(dirt, vec3(0.333)) / 0.24;
            dirt = mix(dirt, eg * ${ENTRANCE_TEXTURES.gravel.toFixed(4)} * mix(1.0, clamp(dustK, 0.55, 1.3), 0.6), ent * 0.85);
            albedo = mix(albedo, mix(dirt, mud, clamp(wet * 1.4, 0.0, 1.0)), floorW);
          }
          // Wet: darker, a little greener in the caves.
          albedo *= mix(vec3(1.0), vec3(0.5, 0.56, 0.54), wet);
          // Light: baked (×${SURFACE.lightMax}), a grenade's flash or fire live.
          vec3 light = vMineLight.rgb * ${SURFACE.lightMax.toFixed(1)};
          vec3 tf = uFlashPos.xyz - p;
          float fd = length(tf);
          float fl = max(0.0, dot(n, tf / max(fd, 0.001)) * 0.8 + 0.2);
          float fr = clamp(1.0 - fd / uFlashPos.w, 0.0, 1.0);
          light += uFlashColor * fl * fr * fr / (1.0 + fd * fd * 0.08);
          vec3 col = albedo * light;
          // Wet sheen: the lit rock's highlight toward the eye.
          vec3 v = normalize(cameraPosition - p);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
          col += light * wet * (0.05 + 0.25 * fres) * vec3(0.9, 0.95, 1.0);
          // Depth in the big rooms and down the tunnels: a dark haze.
          float fog = 1.0 - exp(-uFog.w * length(cameraPosition - p));
          diffuseColor.rgb = mix(col, uFog.rgb, fog);
        }`,
      );
  };
  rock.customProgramCacheKey = () => "br-mine-rock-v5";

  // ------------------------------------------------------------------ chunks
  type Chunk = ChunkInfo & {
    mesh: THREE.Mesh | null;
    loading: boolean;
    sectorIndex: number;
    center: THREE.Vector3;
    radius: number;
  };
  let chunks: Chunk[] = [];
  const bySector: Chunk[][] = MINE_SECTORS.map(() => []);
  let disposed = false;
  const base = new URL(manifestUrl, location.href);
  const manifestReady = download(manifestUrl)
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)) as { chunks: ChunkInfo[] })
    .then((m) => {
      if (disposed) return;
      chunks = m.chunks.map((c) => {
        const [x0, y0, z0, x1, y1, z1] = c.bounds;
        const chunk: Chunk = {
          ...c,
          mesh: null,
          loading: false,
          sectorIndex: MINE_SECTORS.indexOf(c.sector as (typeof MINE_SECTORS)[number]),
          center: new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
          radius: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2,
        };
        if (chunk.sectorIndex >= 0) bySector[chunk.sectorIndex]!.push(chunk);
        return chunk;
      });
    })
    .catch(() => {});
  /** Decoded chunks waiting for their upload (one a frame: no upload spike). */
  const ready: Array<{ chunk: Chunk; geometry: THREE.BufferGeometry }> = [];
  let inFlight = 0;
  const load = (c: Chunk) => {
    c.loading = true;
    inFlight++;
    Promise.all([download(new URL(c.file, base).href), MeshoptDecoder.ready])
      .then(([bytes]) => {
        if (disposed) return;
        ready.push({ chunk: c, geometry: decodeChunk(bytes) });
      })
      .catch(() => {
        c.loading = false;
      })
      .finally(() => inFlight--);
  };

  // ------------------------------------------------------------------ built parts and lamps
  const signs = mineSigns();
  // The parts, and the signs' hangers and posts (drawn as parts; nothing collides with them).
  // (A flight's collision ramp is not drawn: its treads are.)
  const parts = [...mineParts(ground).filter((p) => p.use !== "collide"), ...signHardware(signs)];
  const unit = new THREE.BoxGeometry(1, 1, 1);
  // The parts: their light from the lamps at their place (instance colour), shaded by facing
  // (lit from above and the near wall's lamps, darker beneath).
  const flat = new THREE.MeshBasicMaterial({ fog: false });
  flat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPartN;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPartN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPartN;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 pn = normalize(vPartN);
        diffuseColor.rgb *= 0.42 + 0.38 * max(pn.y, 0.0) + 0.2 * (1.0 - abs(pn.y));`,
      );
  };
  flat.customProgramCacheKey = () => "br-mine-parts-v1";
  // Those out in the open (the portals' frames and headwalls, the headhouse, the bollards) are
  // lit by the sun as any building is; those inside by the lamps.
  const outdoors = parts.filter((p) => {
    const [x0, , z0, x1, y1, z1] = p.box;
    return y1 > ground((x0 + x1) / 2, (z0 + z1) / 2) - 0.3;
  });
  // A railing collides as one panel (a body can't fall through) but is drawn as what it is: a
  // top rail, a knee rail and posts (and shots and looks pass between them, mineBoxes).
  const indoors = parts
    .filter((p) => !outdoors.includes(p))
    .flatMap((p) => (p.finish === "rail" ? railBars(p.box).map((box) => ({ ...p, box })) : [p]));
  const partMesh = new THREE.InstancedMesh(unit, flat, indoors.length);
  partMesh.name = "mine-parts";
  const mtx = new THREE.Matrix4(),
    col = new THREE.Color();
  indoors.forEach((p, i) => {
    partMesh.setMatrixAt(i, partMatrix(p, mtx));
    const [x0, , z0, x1, y1, z1] = p.box;
    const [r, g, b] = FINISH[p.finish];
    const l = lightAt(lamps, (x0 + x1) / 2, y1, (z0 + z1) / 2).map((v) => Math.min(1.6, v * 0.7));
    partMesh.setColorAt(i, col.setRGB(r * l[0]!, g * l[1]!, b * l[2]!));
  });
  partMesh.computeBoundingSphere();
  root.add(partMesh);
  // The concrete textured (the island's concrete layer, three ways), weathered: rain streaks
  // down the walls, grime toward the ground; the painted steel a little worn. (They were flat
  // grey boxes: owner, 2026-12-01.)
  const concreteTexture = entranceTexture("concrete-v1.webp");
  const outdoorMaterial = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
  const outdoorBox = unit.clone();
  const creteAttr = new THREE.InstancedBufferAttribute(
    new Float32Array(Math.max(1, outdoors.length)),
    1,
  );
  outdoorBox.setAttribute("aCrete", creteAttr);
  outdoorMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uEntCrete: { value: concreteTexture },
      uEntOn: uniforms.uEntOn,
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float aCrete;\nvarying float vCrete;\nvarying vec3 vOW;\nvarying vec3 vON;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCrete = aCrete;\nvOW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\nvON = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uEntCrete;
        uniform float uEntOn;
        varying float vCrete;
        varying vec3 vOW;
        varying vec3 vON;
        float ohash(vec3 p) { p = mod(floor(p), 289.0); return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float onoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(ohash(i), ohash(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(ohash(i + vec3(0.0, 1.0, 0.0)), ohash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(ohash(i + vec3(0.0, 0.0, 1.0)), ohash(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(ohash(i + vec3(0.0, 1.0, 1.0)), ohash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 n = normalize(vON);
          vec3 w = pow(abs(n), vec3(4.0));
          w /= (w.x + w.y + w.z);
          vec3 p = vOW;
          if (vCrete > 0.5) {
            // The concrete's own texture (Poly Haven's Dirty Concrete, CC0), three ways, at
            // its mean the instance colour.
            float s = 0.4;
            vec3 t = texture(uEntCrete, p.zy * s).rgb * w.x
              + texture(uEntCrete, p.xz * s).rgb * w.y
              + texture(uEntCrete, p.xy * s).rgb * w.z;
            diffuseColor.rgb *= mix(vec3(1.0), t * ${ENTRANCE_TEXTURES.concrete.toFixed(4)}, uEntOn);
            // Rain streaks down the walls; patches of grime and lichen low down.
            float streak = onoise(vec3(p.x * 3.1, p.y * 0.22, p.z * 3.1));
            diffuseColor.rgb *= mix(1.0, 0.8 + 0.2 * streak, 1.0 - abs(n.y));
            float grime = onoise(p * 0.9) * onoise(p * 2.7 + 4.1);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.74, 0.66), grime * 0.6);
          } else {
            // Worn paint and dirt on the steel.
            float wear = onoise(p * 4.3) * onoise(p * 1.1 + 2.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.52, 0.44), smoothstep(0.25, 0.6, wear) * 0.7);
          }
        }`,
      );
  };
  outdoorMaterial.customProgramCacheKey = () => "br-mine-outdoor-v2";
  const outdoorMesh = new THREE.InstancedMesh(outdoorBox, outdoorMaterial, outdoors.length);
  outdoorMesh.name = "mine-portal-parts";
  outdoors.forEach((p, i) => {
    outdoorMesh.setMatrixAt(i, partMatrix(p, mtx));
    const [r, g, b] = OUTDOOR[p.finish];
    outdoorMesh.setColorAt(i, col.setRGB(r, g, b));
    creteAttr.setX(i, p.finish === "concrete" || p.finish === "stair" ? 1 : 0);
  });
  outdoorMesh.computeBoundingSphere();
  root.add(outdoorMesh);
  // The cuttings' retaining walls and aprons: one closed piece each (mine-structures.ts
  // mineCuttingMeshes), textured concrete as the other parts out in the open (one instance of
  // the same material).
  const cutPositions = mineCuttingMeshes(ground);
  const cutGeometry = new THREE.BufferGeometry();
  {
    const all = new Float32Array(cutPositions.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of cutPositions) {
      all.set(a, o);
      o += a.length;
    }
    cutGeometry.setAttribute("position", new THREE.BufferAttribute(all, 3));
    cutGeometry.computeVertexNormals();
    cutGeometry.setAttribute(
      "aCrete",
      new THREE.InstancedBufferAttribute(new Float32Array([1]), 1),
    );
  }
  const cuttingMesh = new THREE.InstancedMesh(cutGeometry, outdoorMaterial, 1);
  cuttingMesh.name = "mine-portal-cuttings";
  cuttingMesh.setMatrixAt(0, new THREE.Matrix4());
  cuttingMesh.setColorAt(0, col.setRGB(...OUTDOOR.concrete));
  cuttingMesh.computeBoundingSphere();
  root.add(cuttingMesh);
  // The lamps' fixtures: small glowing boxes (no light of their own: it is baked).
  const fixtures = lamps.filter((l) => l.kind !== "daylight");
  const fixtureMesh = new THREE.InstancedMesh(
    unit,
    new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }),
    fixtures.length,
  );
  fixtureMesh.name = "mine-lamps";
  fixtures.forEach((l, i) => {
    const big = l.kind === "flood" ? 2.2 : l.kind === "fluorescent" ? 1.6 : 1;
    const [fx, fz] = l.face;
    // Along the wall a fluorescent tube, out of it a bulkhead's cage.
    mtx.makeScale(0.22 * big, 0.16, 0.22 * big);
    if (fx || fz)
      mtx.makeRotationY(Math.atan2(fx, fz)).scale(new THREE.Vector3(0.24 * big, 0.17, 0.14));
    mtx.setPosition(l.x + fx * 0.06, l.y, l.z + fz * 0.06);
    fixtureMesh.setMatrixAt(i, mtx);
    const m = Math.max(...l.color);
    fixtureMesh.setColorAt(
      i,
      col.setRGB((l.color[0] / m) * 2.2, (l.color[1] / m) * 2.2, (l.color[2] / m) * 2.2),
    );
  });
  fixtureMesh.computeBoundingSphere();
  root.add(fixtureMesh);
  // The hanging lamps' hangers: a steel rod from the lamp up to the roof (a floodlight was a
  // glowing box in mid-air: owner, 2026-12-01, "fix the lamp in the air").
  const hung = fixtures.filter((l) => l.hang);
  const hangerMesh = new THREE.InstancedMesh(unit, flat, Math.max(1, hung.length));
  hangerMesh.name = "mine-lamp-hangers";
  hangerMesh.count = hung.length;
  hung.forEach((l, i) => {
    const h = l.hang! + 0.1;
    mtx.makeScale(0.05, h, 0.05).setPosition(l.x, l.y + h / 2, l.z);
    hangerMesh.setMatrixAt(i, mtx);
    const lit = lightAt(lamps, l.x, l.y + 0.5, l.z).map((v) => Math.min(1.2, v * 0.5));
    hangerMesh.setColorAt(i, col.setRGB(0.16 * lit[0]!, 0.16 * lit[1]!, 0.17 * lit[2]!));
  });
  hangerMesh.computeBoundingSphere();
  root.add(hangerMesh);
  const signMesh = createSigns(signs, lamps);
  if (signMesh) root.add(signMesh);

  // ------------------------------------------------------------------ the rail track
  // Narrow gauge (600 mm) along the rail tunnels and inclines: two steel rails and timber
  // sleepers every 0.7 m, one mesh per tunnel (drawn with its sector), lit from the lamps.
  const tracks: Array<{ mesh: THREE.Mesh; sector: number }> = [];
  const trackMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  for (const t of MINE_TUNNELS) {
    if (t.kind !== "rail" && t.kind !== "incline") continue;
    if (t.id === "t1-deadend") continue;
    const geometry = trackGeometry(tunnelLine(t), lamps, ground);
    const mesh = new THREE.Mesh(geometry, trackMaterial);
    mesh.name = `mine-track-${t.id}`;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    tracks.push({ mesh, sector: MINE_SECTORS.indexOf(t.sector as (typeof MINE_SECTORS)[number]) });
  }

  // ------------------------------------------------------------------ the props
  // The owner's downloads (mine-props.ts), one group per sector (drawn with it). Inside, lit by
  // the lamps at their place (no scene light reaches them); out past a portal, by the sun.
  const propGroups = MINE_SECTORS.map((name) => {
    const g = new THREE.Group();
    g.name = `mine-props-${name}`;
    g.visible = false;
    root.add(g);
    return g;
  });
  const propMaterials: THREE.Material[] = [];
  const whiteTexel = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  whiteTexel.needsUpdate = true;
  const outsideProps = new THREE.Group();
  outsideProps.name = "mine-props-outside";
  root.add(outsideProps);
  if (loader && modelUrl) {
    const props = mineProps(ground);
    const models = [...new Set(props.map((p) => p.model))];
    void Promise.all(
      models.map(async (id) => {
        const gltf = await loader.loadAsync(modelUrl(id, 0)).catch(() => null);
        if (!gltf || disposed) return;
        const meshes: THREE.Mesh[] = [];
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
        });
        // One lit-from-the-lamps material per source material (shared by every placement).
        const lit = new Map<THREE.Material, THREE.Material>();
        const litOf = (m: THREE.Material) => {
          let l = lit.get(m);
          if (!l) {
            const src = m as THREE.MeshStandardMaterial;
            // Few shader variants (each one a program to compile as you come in): always a
            // map (a white texel for the plain ones), cut-out alpha instead of blending (no
            // sorting, no overdraw).
            const cut = src.transparent || src.alphaTest > 0;
            const b = new THREE.MeshBasicMaterial({
              map: src.map ?? whiteTexel,
              color: src.color?.clone() ?? new THREE.Color(1, 1, 1),
              vertexColors: src.vertexColors,
              side: src.side,
              alphaTest: cut ? Math.max(0.5, src.alphaTest) : 0,
              fog: false,
            });
            b.onBeforeCompile = (shader) => {
              shader.uniforms["uPropLight"] = { value: new THREE.Color() };
              shader.vertexShader = shader.vertexShader
                .replace("#include <common>", "#include <common>\nvarying vec3 vPropN;")
                .replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\nvPropN = normalize(mat3(modelMatrix) * normal);",
                );
              shader.fragmentShader = shader.fragmentShader
                .replace(
                  "#include <common>",
                  "#include <common>\nvarying vec3 vPropN;\nuniform vec3 uPropLight;",
                )
                .replace(
                  "#include <color_fragment>",
                  `#include <color_fragment>
                  vec3 pn = normalize(vPropN);
                  diffuseColor.rgb *= uPropLight * (0.5 + 0.32 * max(pn.y, 0.0) + 0.18 * (1.0 - abs(pn.y)));`,
                );
              b.userData["shader"] = shader;
            };
            b.customProgramCacheKey = () => "br-mine-prop-v1";
            lit.set(m, b);
            propMaterials.push(b);
            l = b;
          }
          return l;
        };
        for (const p of props.filter((q) => q.model === id)) {
          const outside = p.y > ground(p.x, p.z) - 0.3;
          const holder = new THREE.Group();
          holder.position.set(p.x, p.y, p.z);
          holder.rotation.y = p.yaw;
          holder.updateMatrixWorld(true);
          const light = lightAt(lamps, p.x, p.y + 1, p.z).map((v) => Math.min(1.8, v * 0.75));
          for (const m of meshes) {
            const mat = outside
              ? (m.material as THREE.Material)
              : litOf(m.material as THREE.Material);
            const mesh = new THREE.Mesh(m.geometry, mat);
            mesh.applyMatrix4(m.matrixWorld);
            if (!outside)
              mesh.onBeforeRender = (_r, _s, _c, _g, material) => {
                const sh = (
                  material.userData as { shader?: THREE.WebGLProgramParametersWithUniforms }
                ).shader;
                (sh?.uniforms["uPropLight"]?.value as THREE.Color | undefined)?.setRGB(
                  light[0]!,
                  light[1]!,
                  light[2]!,
                );
                // (A shared material's uniforms go up again for this draw.)
                (material as THREE.ShaderMaterial).uniformsNeedUpdate = true;
              };
            holder.add(mesh);
          }
          holder.updateMatrixWorld(true);
          (outside ? outsideProps : (propGroups[p.sector] ?? outsideProps)).add(holder);
        }
      }),
    );
  }

  // ------------------------------------------------------------------ the flooded cave's water
  const fl = MINE_SECTORS.indexOf("flooded");
  const waterSegs: number[] = [];
  for (let i = 0; i < mine.count; i++) if (mine.segs[i * SEG + S.sector] === fl) waterSegs.push(i);
  let wx0 = Infinity,
    wz0 = Infinity,
    wx1 = -Infinity,
    wz1 = -Infinity;
  for (const i of waterSegs) {
    const o = i * SEG;
    const w = Math.max(mine.segs[o + 6]!, mine.segs[o + 7]!);
    wx0 = Math.min(wx0, mine.segs[o]! - w, mine.segs[o + 2]! - w);
    wx1 = Math.max(wx1, mine.segs[o]! + w, mine.segs[o + 2]! + w);
    wz0 = Math.min(wz0, mine.segs[o + 1]! - w, mine.segs[o + 3]! - w);
    wz1 = Math.max(wz1, mine.segs[o + 1]! + w, mine.segs[o + 3]! + w);
  }
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(wx1 - wx0, wz1 - wz0).rotateX(-Math.PI / 2),
    mineWaterMaterial(),
  );
  water.name = "mine-water";
  water.position.set((wx0 + wx1) / 2, MINE_WATER.level, (wz0 + wz1) / 2);
  water.renderOrder = 2;
  root.add(water);

  // ------------------------------------------------------------------ per frame
  const frustum = new THREE.Frustum(),
    vp = new THREE.Matrix4(),
    sphere = new THREE.Sphere(),
    cam = new THREE.Vector3();
  const visible = new Set<number>();
  const queue: number[] = [];
  let lastView: MineView = {
    inside: false,
    sector: null,
    outdoor: true,
    sky: true,
    daylight: 1,
  };
  let flashLight: THREE.PointLight | null = null;
  const flashAt = new THREE.Vector3();
  let drawn = 0,
    drawnTris = 0;

  function walk(from: number[]) {
    visible.clear();
    queue.length = 0;
    for (const s of from) {
      visible.add(s);
      queue.push(s);
    }
    while (queue.length) {
      const s = queue.shift()!;
      for (const o of graph.bySector[s]!) {
        const t = o.a === s ? o.b : o.a;
        if (visible.has(t)) continue;
        sphere.center.set(o.x, o.y, o.z);
        sphere.radius = o.r;
        if (cam.distanceTo(sphere.center) - o.r > SEE_M) continue;
        // Close openings always (a turn of the head must not empty the next room).
        if (cam.distanceTo(sphere.center) > o.r + 6 && !frustum.intersectsSphere(sphere)) continue;
        visible.add(t);
        queue.push(t);
      }
    }
  }

  return {
    root,
    update(camera) {
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(vp);
      cam.setFromMatrixPosition(camera.matrixWorld);
      const s = voidSector(mine, cam.x, cam.y, cam.z);
      const inside = s >= 0;
      // The nearest way out.
      let mouth = Infinity;
      for (const m of graph.mouths.values())
        mouth = Math.min(mouth, cam.distanceTo(sphere.center.set(m.x, m.y, m.z)));
      if (inside) walk([s]);
      else {
        // Outside: the portals near enough to look into.
        const from: number[] = [];
        for (const [sec, m] of graph.mouths) {
          sphere.center.set(m.x, m.y, m.z);
          sphere.radius = 12;
          if (cam.distanceTo(sphere.center) < PORTAL_SEE_M && frustum.intersectsSphere(sphere))
            from.push(sec);
        }
        walk(from);
        // Not deeper than a sector beyond the portal from out there.
        for (const v of [...visible])
          if (
            !from.includes(v) &&
            !from.some((f) => graph.bySector[f]!.some((o) => o.a === v || o.b === v))
          )
            visible.delete(v);
      }
      // The island is drawn for a way out within OUTDOOR_M (a far one is a few pixels of sky:
      // the background's colour shows through it, br-arena.ts applyMineView).
      let outdoor = !inside,
        sky = !inside;
      // (A way out counts while its mouth is in view, or close: in the camera's own sector
      // too, looking into the mountain away from it, nothing outdoors is in view.)
      if (inside)
        for (const v of visible)
          if (graph.open.has(v)) {
            const m = graph.mouths.get(v)!;
            sphere.center.set(m.x, m.y, m.z);
            sphere.radius = MOUTH_R;
            const d = cam.distanceTo(sphere.center);
            if (d > MOUTH_NEAR_M && !frustum.intersectsSphere(sphere)) continue;
            sky = true;
            if (d < OUTDOOR_M) outdoor = true;
          }
      const daylight = inside ? Math.max(0, Math.min(1, 1 - (mouth - 8) / 70)) : 1;
      // Chunks: draw the visible sectors' (the frustum culls each mesh), load what is near or
      // visible, upload one decoded chunk a frame, drop what is far behind.
      drawn = drawnTris = 0;
      const up = ready.shift();
      if (up && !disposed) {
        const mesh = new THREE.Mesh(up.geometry, rock);
        mesh.name = `mine-chunk-${up.chunk.id}`;
        mesh.matrixAutoUpdate = false;
        root.add(mesh);
        up.chunk.mesh = mesh;
        up.chunk.loading = false;
      }
      for (const c of chunks) {
        const d = cam.distanceTo(c.center) - c.radius;
        const want = visible.has(c.sectorIndex);
        if (!c.mesh && !c.loading && (want || d < LOAD_M) && inFlight < 3) load(c);
        if (c.mesh) {
          c.mesh.visible = want;
          if (want) {
            drawn++;
            drawnTris += c.tris;
          }
          if (d > KEEP_M && !want) {
            c.mesh.removeFromParent();
            c.mesh.geometry.dispose();
            c.mesh = null;
          }
        }
      }
      // A grenade's flash or fire on the rock.
      if (flashLight && flashLight.intensity > 0 && visible.size) {
        flashLight.getWorldPosition(flashAt);
        uniforms.uFlashPos.value.set(flashAt.x, flashAt.y, flashAt.z, flashLight.distance || 18);
        uniforms.uFlashColor.value
          .set(flashLight.color.r, flashLight.color.g, flashLight.color.b)
          .multiplyScalar(flashLight.intensity * 0.06);
      } else uniforms.uFlashColor.value.set(0, 0, 0);
      for (const t of tracks) t.mesh.visible = visible.has(t.sector);
      propGroups.forEach((g, i) => (g.visible = visible.has(i)));
      // Parts, lamps and water with the mine (outside: only near a portal).
      const any = visible.size > 0;
      partMesh.visible = fixtureMesh.visible = hangerMesh.visible = any;
      if (signMesh) signMesh.visible = any;
      water.visible = visible.has(fl);
      // What stands out at the portals (their frames and headwalls, the headhouse, a cart run
      // out of A): within sight of a portal only (a few pixels from across the island, and
      // the models' full detail: no LODs of their own).
      outsideProps.visible = mouth < OUTSIDE_PROPS_M;
      outdoorMesh.visible = cuttingMesh.visible = mouth < OUTSIDE_PARTS_M;
      lastView = { inside, sector: inside ? MINE_SECTORS[s]! : null, outdoor, sky, daylight };
      return lastView;
    },
    prepare(x, y, z) {
      // The chunks round a point and those of the sector it is in (a spectator's cut to someone
      // in the mine: their rock in before the view goes there, as the grass is round someone
      // on the surface). Uploads go on in `update`, one a frame.
      const s = voidSector(mine, x, y + 1, z);
      let done = true;
      for (const c of chunks) {
        const want =
          c.sectorIndex === s ||
          Math.hypot(c.center.x - x, c.center.y - y, c.center.z - z) - c.radius < LOAD_M;
        if (!want || c.mesh) continue;
        done = false;
        if (!c.loading && inFlight < 3) load(c);
      }
      return done;
    },
    async loadAll() {
      await manifestReady;
      const pending = chunks.filter((c) => !c.mesh && !c.loading);
      await Promise.all(
        pending.map(async (c) => {
          c.loading = true;
          const [bytes] = await Promise.all([
            download(new URL(c.file, base).href),
            MeshoptDecoder.ready,
          ]);
          ready.push({ chunk: c, geometry: decodeChunk(bytes) });
        }),
      );
      // Upload them all now.
      for (let up = ready.shift(); up; up = ready.shift()) {
        const mesh = new THREE.Mesh(up.geometry, rock);
        mesh.name = `mine-chunk-${up.chunk.id}`;
        mesh.matrixAutoUpdate = false;
        root.add(mesh);
        up.chunk.mesh = mesh;
        up.chunk.loading = false;
      }
    },
    setFlashLight(light) {
      flashLight = light;
    },
    setGround(g) {
      uniforms.uGroundA.value = g?.albedo ?? null;
      uniforms.uGroundOn.value = g ? 1 : 0;
      if (g) {
        uniforms.uLayers.value.set(g.rock, g.soil, g.mud, g.concrete);
        uniforms.uGravel.value = g.gravel;
      }
      rock.needsUpdate = true;
    },
    stats: () => ({
      mineChunks: chunks.filter((c) => c.mesh).length,
      mineDrawn: drawn,
      mineTris: drawnTris,
      mineInside: lastView.inside ? 1 : 0,
      mineOutdoor: lastView.outdoor ? 1 : 0,
    }),
    dispose() {
      disposed = true;
      void manifestReady;
      for (const c of chunks) c.mesh?.geometry.dispose();
      rock.dispose();
      unit.dispose();
      flat.dispose();
      outdoorMaterial.dispose();
      outdoorBox.dispose();
      cutGeometry.dispose();
      concreteTexture.dispose();
      uniforms.uEntRock.value?.dispose();
      uniforms.uEntGravel.value?.dispose();
      (fixtureMesh.material as THREE.Material).dispose();
      if (signMesh) {
        signMesh.geometry.dispose();
        (signMesh.material as THREE.MeshBasicMaterial).map?.dispose();
        (signMesh.material as THREE.Material).dispose();
      }
      water.geometry.dispose();
      for (const t of tracks) t.mesh.geometry.dispose();
      trackMaterial.dispose();
      for (const m of propMaterials) m.dispose();
      whiteTexel.dispose();
      (water.material as THREE.Material).dispose();
      root.removeFromParent();
    },
  };
}

/** Light at a point from the lamps (no shadows: the parts stand in the open of a room). */
function lightAt(lamps: MineLamp[], x: number, y: number, z: number): [number, number, number] {
  const [ar, ag, ab] = SURFACE.ambient;
  let r = ar * 2,
    g = ag * 2,
    b = ab * 2;
  for (const l of lamps) {
    const d = Math.hypot(l.x - x, l.y - y, l.z - z);
    if (d >= l.range) continue;
    const core = l.kind === "daylight" ? 6 : l.kind === "flood" ? 4 : 1.6;
    const e = (0.6 / (1 + (d / core) ** 2)) * (1 - (d / l.range) ** 4) ** 2;
    r += l.color[0] * e;
    g += l.color[1] * e;
    b += l.color[2] * e;
  }
  return [Math.min(3, r), Math.min(3, g), Math.min(3, b)];
}

/** The signs' hangers (two rods up to the roof) or posts (from the floor), as parts. */
function signHardware(signs: readonly MineSign[]): MinePart[] {
  const out: MinePart[] = [];
  for (const sg of signs) {
    const top = sg.y + SIGN_H / 2;
    if (sg.roof === null) {
      out.push({
        finish: "steel",
        box: [
          sg.x - 0.045,
          sg.floor - 0.05,
          sg.z - 0.045,
          sg.x + 0.045,
          sg.y - SIGN_H / 2,
          sg.z + 0.045,
        ],
      });
      continue;
    }
    const rx = -sg.uz,
      rz = sg.ux;
    for (const k of [-1, 1]) {
      const x = sg.x + rx * k * (SIGN_W / 2 - 0.12),
        z = sg.z + rz * k * (SIGN_W / 2 - 0.12);
      out.push({
        finish: "steel",
        box: [x - 0.02, top, z - 0.02, x + 0.02, sg.roof + 0.3, z + 0.02],
      });
    }
  }
  return out;
}

/** One face of a sign into the atlas (its cell at x, y, w × h px). */
function drawSignFace(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  face: MineSignFace,
  arrow: "up" | "left" | "right" | null,
) {
  const warn = face.tone === "warn";
  g.fillStyle = warn ? "#e2b007" : face.tone === "room" ? "#1d5a3b" : "#173d66";
  g.fillRect(x, y, w, h);
  g.strokeStyle = warn ? "#141414" : "#f2f2ee";
  g.lineWidth = 5;
  g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  const ink = warn ? "#141414" : "#f6f6f2";
  // The arrow's room at its side (ahead: on the left).
  const aw = arrow ? h * 0.72 : 0;
  const left = arrow === "right" ? x + 14 : x + 14 + aw;
  const right = arrow === "right" ? x + w - 14 - aw : x + w - 14;
  const mid = (left + right) / 2;
  g.fillStyle = ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const fit = (text: string, px: number, weight: number) => {
    let size = px;
    g.font = `${weight} ${size}px Inter, system-ui, Arial, sans-serif`;
    while (g.measureText(text).width > right - left && size > 10) {
      size -= 1;
      g.font = `${weight} ${size}px Inter, system-ui, Arial, sans-serif`;
    }
  };
  if (face.sub) {
    fit(face.title, h * 0.33, 800);
    g.fillText(face.title, mid, y + h * 0.38);
    fit(face.sub, h * 0.2, 600);
    g.fillText(face.sub, mid, y + h * 0.71);
  } else {
    fit(face.title, h * 0.38, 800);
    g.fillText(face.title, mid, y + h * 0.53);
  }
  if (!arrow) return;
  // A bold arrow: a shaft and a head, pointing the way.
  const cx = arrow === "right" ? x + w - 14 - aw / 2 : x + 14 + aw / 2,
    cy = y + h / 2,
    s = aw * 0.36;
  g.save();
  g.translate(cx, cy);
  g.rotate(arrow === "up" ? -Math.PI / 2 : arrow === "left" ? Math.PI : 0);
  g.beginPath();
  g.moveTo(-s, -s * 0.28);
  g.lineTo(s * 0.15, -s * 0.28);
  g.lineTo(s * 0.15, -s * 0.75);
  g.lineTo(s, 0);
  g.lineTo(s * 0.15, s * 0.75);
  g.lineTo(s * 0.15, s * 0.28);
  g.lineTo(-s, s * 0.28);
  g.closePath();
  g.fill();
  g.restore();
}

/**
 * The signs' boards: every face from one atlas (drawn once on a canvas), one draw, lit by the
 * lamps where they hang (no darker than legible: they're painted to be read in a lamp's beam).
 */
function createSigns(signs: readonly MineSign[], lamps: MineLamp[]): THREE.Mesh | null {
  if (typeof document === "undefined" || !signs.length) return null;
  const faces: Array<{ sign: MineSign; face: MineSignFace; back: boolean }> = [];
  for (const sg of signs) {
    if (sg.fwd) faces.push({ sign: sg, face: sg.fwd, back: false });
    if (sg.back) faces.push({ sign: sg, face: sg.back, back: true });
  }
  const CW = 384,
    CH = 96,
    COLS = 4;
  const canvas = document.createElement("canvas");
  canvas.width = CW * COLS;
  canvas.height = CH * Math.ceil(faces.length / COLS);
  const g = canvas.getContext("2d");
  if (!g) return null;
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  faces.forEach(({ sign, face, back }, i) => {
    const cx = (i % COLS) * CW,
      cy = Math.floor(i / COLS) * CH;
    const fx = back ? -sign.ux : sign.ux,
      fz = back ? -sign.uz : sign.uz;
    drawSignFace(g, cx, cy, CW, CH, face, signArrow(face, sign.x, sign.z, fx, fz));
    // The quad toward its reader (who looks along f): their right is (−fz, fx).
    const rx = -fz,
      rz = fx;
    const ox = sign.x - fx * 0.012,
      oz = sign.z - fz * 0.012;
    const l = lightAt(lamps, sign.x, sign.y, sign.z).map((v) =>
      Math.min(1.3, Math.max(0.5, v * 0.8)),
    );
    const base = pos.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pos.push(ox + (rx * a * SIGN_W) / 2, sign.y + (b * SIGN_H) / 2, oz + (rz * a * SIGN_W) / 2);
      uv.push(
        (cx + ((a + 1) / 2) * CW) / canvas.width,
        1 - (cy + ((1 - b) / 2) * CH) / canvas.height,
      );
      col.push(l[0]!, l[1]!, l[2]!);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ map, vertexColors: true, fog: false }),
  );
  mesh.name = "mine-signs";
  return mesh;
}

/** A railing's panel (mine-structures.ts) as its bars: top rail, knee rail, posts ≤ 1.2 m apart. */
function railBars(box: readonly number[]): Array<[number, number, number, number, number, number]> {
  const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  const out: Array<[number, number, number, number, number, number]> = [
    [x0, y1 - 0.05, z0, x1, y1, z1],
    [x0, y0 + (y1 - y0) * 0.5 - 0.02, z0, x1, y0 + (y1 - y0) * 0.5 + 0.02, z1],
  ];
  // (A stair's rail is a short one a step: a post at its foot only.)
  const n = len < 0.6 ? 0 : Math.ceil(len / 1.2);
  for (let i = 0; i <= n; i++) {
    const a = n ? i / n : 0;
    const c = (alongX ? x0 : z0) + Math.min(Math.max(a * len, 0.025), len - 0.025);
    out.push(
      alongX ? [c - 0.025, y0, z0, c + 0.025, y1, z1] : [x0, y0, c - 0.025, x1, y1, c + 0.025],
    );
  }
  return out;
}

/** A baked chunk file (scripts/br/mine-bake.ts) as a geometry. */
function decodeChunk(bytes: ArrayBuffer): THREE.BufferGeometry {
  const view = new DataView(bytes);
  const headLen = view.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, headLen))) as {
    origin: [number, number, number];
    scale: number;
    stride: number;
    vertexCount: number;
    indexCount: number;
    indexSize: 2 | 4;
    vertexBytes: number;
    indexBytes: number;
  };
  const start = 4 + headLen + ((4 - ((4 + headLen) % 4)) % 4);
  const n = head.vertexCount,
    stride = head.stride;
  const raw = new Uint8Array(n * stride);
  MeshoptDecoder.decodeVertexBuffer(raw, n, stride, new Uint8Array(bytes, start, head.vertexBytes));
  const index = new Uint8Array(head.indexCount * head.indexSize);
  MeshoptDecoder.decodeIndexBuffer(
    index,
    head.indexCount,
    head.indexSize,
    new Uint8Array(bytes, start + head.vertexBytes, head.indexBytes),
  );
  // De-interleaved: one buffer an attribute (each of its own type).
  const pos = new Int16Array(n * 3),
    nrm = new Int8Array(n * 3),
    light = new Uint8Array(n * 4),
    mat = new Uint8Array(n * 4);
  const i16 = new Int16Array(raw.buffer),
    i8 = new Int8Array(raw.buffer);
  for (let v = 0; v < n; v++) {
    const o = v * stride;
    pos[v * 3] = i16[o / 2]!;
    pos[v * 3 + 1] = i16[o / 2 + 1]!;
    pos[v * 3 + 2] = i16[o / 2 + 2]!;
    nrm[v * 3] = i8[o + 8]!;
    nrm[v * 3 + 1] = i8[o + 9]!;
    nrm[v * 3 + 2] = i8[o + 10]!;
    light.set(raw.subarray(o + 12, o + 16), v * 4);
    mat.set(raw.subarray(o + 16, o + 20), v * 4);
  }
  const g = new THREE.BufferGeometry();
  // Positions in 1/64 m from the chunk's origin: the scale and offset folded into the vertex
  // shader's model matrix would cost a matrix per chunk; three's normalisation can't express
  // it, so the positions are unpacked here to metres (Float32: 12 bytes a vertex).
  const metres = new Float32Array(n * 3);
  for (let v = 0; v < n * 3; v++) metres[v] = pos[v]! * head.scale + head.origin[v % 3]!;
  g.setAttribute("position", new THREE.BufferAttribute(metres, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3, true));
  g.setAttribute("aLight", new THREE.BufferAttribute(light, 4, true));
  g.setAttribute("aMat", new THREE.BufferAttribute(mat, 4, true));
  g.setIndex(
    new THREE.BufferAttribute(
      head.indexSize === 2 ? new Uint16Array(index.buffer) : new Uint32Array(index.buffer),
      1,
    ),
  );
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * The flooded cave's still, dark water: clear at the feet (the floor shows through), a sheen of
 * the lamps' light toward the horizon (fresnel), a slow ripple. No reflections (owner's spec
 * §5D: no new heavyweight water).
 */
function mineWaterMaterial() {
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.02, 0.05, 0.05),
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const time = { value: 0 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms["uTime"] = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWaterW;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvWaterW = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uTime;\nvarying vec3 vWaterW;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 v = normalize(cameraPosition - vWaterW);
        float ripple = sin(vWaterW.x * 1.7 + uTime * 0.6) * sin(vWaterW.z * 1.3 - uTime * 0.45);
        float fres = pow(1.0 - clamp(v.y + ripple * 0.03, 0.0, 1.0), 3.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.12), fres * 0.75);
        diffuseColor.a = mix(0.45, 0.93, fres);`,
      );
  };
  m.customProgramCacheKey = () => "br-mine-water-v1";
  m.onBeforeRender = () => {
    time.value = performance.now() / 1000;
  };
  return m;
}

/** Rails and sleepers along a tunnel's centre line (floor height), vertex-lit from the lamps. */
function trackGeometry(
  line: ReturnType<typeof tunnelLine>,
  lamps: MineLamp[],
  ground: (x: number, z: number) => number,
) {
  const pos: number[] = [],
    colors: number[] = [];
  const quad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    rgb: [number, number, number],
  ) => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(...v);
      colors.push(...rgb);
    }
  };
  const box = (
    cx: number,
    cy: number,
    cz: number,
    ux: number,
    uz: number,
    l: number,
    w: number,
    h: number,
    rgb: [number, number, number],
  ) => {
    // A box l along (ux, uz), w across, h high, its base at cy: top and the two long sides.
    const vx = -uz,
      vz = ux;
    const p = (s: number, t: number, y: number): [number, number, number] => [
      cx + ux * s + vx * t,
      cy + y,
      cz + uz * s + vz * t,
    ];
    const top = rgb,
      side: [number, number, number] = [rgb[0] * 0.6, rgb[1] * 0.6, rgb[2] * 0.6];
    quad(p(-l / 2, -w / 2, h), p(l / 2, -w / 2, h), p(l / 2, w / 2, h), p(-l / 2, w / 2, h), top);
    quad(p(-l / 2, w / 2, 0), p(-l / 2, w / 2, h), p(l / 2, w / 2, h), p(l / 2, w / 2, 0), side);
    quad(
      p(l / 2, -w / 2, 0),
      p(l / 2, -w / 2, h),
      p(-l / 2, -w / 2, h),
      p(-l / 2, -w / 2, 0),
      side,
    );
  };
  let run = 0,
    next = 0.35;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!,
      b = line[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len,
      uz = (b[1] - a[1]) / len;
    const mx = (a[0] + b[0]) / 2,
      mz = (a[1] + b[1]) / 2,
      my = (a[2] + b[2]) / 2;
    // None where the line runs on out past a portal over lower ground: rails and sleepers in
    // the air (owner, 2026-12-01: exit A's line stood over the slope like a ladder; the
    // quarry's "sticking out").
    if (my > ground(mx, mz) + 0.1) {
      while (next <= run + len) next += 0.7;
      run += len;
      continue;
    }
    const l = lightAt(lamps, mx, my + 0.3, mz).map((v) => Math.min(1.4, v * 0.6)) as [
      number,
      number,
      number,
    ];
    const steel: [number, number, number] = [0.32 * l[0], 0.25 * l[1], 0.2 * l[2]];
    const wood: [number, number, number] = [0.2 * l[0], 0.15 * l[1], 0.1 * l[2]];
    // The rails: one box a segment each side (0.3 m off the line).
    for (const side of [-1, 1])
      box(
        mx - uz * side * 0.3,
        my + 0.12,
        mz + ux * side * 0.3,
        ux,
        uz,
        len + 0.02,
        0.06,
        0.09,
        steel,
      );
    // Sleepers.
    while (next <= run + len) {
      const f = (next - run) / len;
      box(
        a[0] + (b[0] - a[0]) * f,
        a[2] + (b[2] - a[2]) * f,
        a[1] + (b[1] - a[1]) * f,
        -uz,
        ux,
        1.0,
        0.2,
        0.12,
        wood,
      );
      next += 0.7;
    }
    run += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeBoundingSphere();
  return g;
}
