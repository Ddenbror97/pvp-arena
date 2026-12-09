import * as THREE from "three";
import { dropDuplicateFaces } from "./duplicate-faces";
import { buildBatches, createMaterialShare, plainGlass } from "./props-batch";
import { createViewGuard } from "./view-guard";
import { sharpenMaterials, worldAnisotropy, worldTextureScale } from "./texture-quality";
import { createBuildingDetail, DETAIL_CLASSES } from "./building-detail";
import { ORIGIN, repaints, weathers, type BuildingWeather } from "./building-weather";
import { drawGlassApart, finishGlass, glassOfAlpha, NO_GLASS, splitGlass } from "./facade-glass";
import { applyWindowFrames, isWindowFrames } from "./window-frames";
import {
  applyThinBars,
  BAR_MODELS,
  BAR_A,
  BAR_B,
  barAttributes,
  hasTrim,
  noBars,
  splitFrames,
  dropRims,
  RIM_MATERIAL,
  trackBarView,
} from "./thin-bars";
import { prepareFoliageMaterial } from "./foliage-material";
import { markFoliage } from "./sharpen";
import { applySuperstoreStyle, SUPERSTORE_STYLED } from "./superstore-style";
import {
  createFadeVariants,
  fadeCode,
  fadeTexture,
  LOD_FADE,
  pinFade,
  type FadeClock,
  type FadeVariants,
} from "./lod-fade";
import {
  applyFloorFinish,
  applyInteriorStyle,
  applyRoomShade,
  roomShade,
  type RoomShade,
  floorLevels,
  floorFinishOf,
  INTERIOR_STYLE,
} from "./interior-style";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Placement } from "./layout";
import {
  createFarBuildings,
  FAR_BUILDINGS,
  proxyShape,
  type FarBuildings,
  type ProxyShape,
} from "./far-buildings";
import { uploadFirst } from "./update-range";
import { matrixFromFloats, setInstanceMatrix } from "../matrix-floats";

/**
 * Instanced buildings and props for Project Island. Placement comes from layout.ts (shared with
 * the server's collision): the client decides only which LOD draws each placement, by distance,
 * the same for every player. Nothing that exists is ever hidden inside the gameplay range
 * (fairness invariant): every class is drawn out to at least 1 km.
 *
 *  - One InstancedMesh per model × LOD × material primitive; instance lists are rebuilt only
 *    when the camera has moved RESELECT metres (not every frame).
 *  - LOD files load on demand: the farthest LOD of every placed model at start (small), nearer
 *    LODs the first time an instance comes within their range; until then the next coarser LOD
 *    stands in.
 *  - Preloaded (the game): once every LOD is in, the far LODs that share a material, of the
 *    models placed only a few times (BATCH_MAX_PLACEMENTS), are moved into a few BatchedMeshes
 *    (props-batch.ts), one multi-draw call each.
 */
export type ModelManifest = {
  worldRevision?: string;
  /** The shared atlas of the mid-distance LODs named "facade" (build_facades.mjs). */
  facades?: { atlas: string; width: number; height: number };
  /** The buildings' far LODs' atlas, material "facade-far" (build_facades.mjs --far). */
  farFacades?: { atlas: string; width: number; height: number };
  models: Record<
    string,
    {
      class: string;
      ring?: string;
      /** "far": from the air this model goes to its far LOD early (AIR_FLAT). */
      air?: string;
      size: number[];
      lods: Array<{ file: string; tris: number }>;
    }
  >;
};

/** Distance (m) up to which each LOD is used, per class; beyond the last, not drawn. */
export const RINGS: Record<string, [number, number, number]> = {
  small: [50, 180, 1000],
  // Paint on the ground (the car parks' and aprons' bay lines, 12–16 cm wide). Past ~70 m a line
  // is under a pixel wide, and seen along the ground under a tenth of one: drawn there it broke
  // up and crawled as the camera moved (owner, 2026-11-18: "the white lines of the airfields
  // asfalt … still render/flicker"). Near only.
  marking: [40, 70, 70],
  // Clutter that neither hides nor stops a player (cones, bin bags, trolleys): near only, and
  // never the untextured far LOD (each LOD level drawn costs a draw call per model).
  detail: [25, 150, 150],
  // Knee- to head-high yard props (drums, tyres, reels, pipes, kiosks): textured LODs to 400 m.
  clutter: [25, 400, 400],
  // Store furniture inside a building (the Superstore's fridges, shelving, tills, racking):
  // textured LODs as far as you can see across the store's 150 m hall, never beyond (from
  // outside the walls hide it anyway).
  fitout: [30, 130, 130],
  // Home furniture (the towers' flats and sky lounges, by the thousand in Downtown: armchairs,
  // beds, kitchens, lamps). A room is 10–20 m across, so past 50 m it is only ever seen from
  // outside, through the glass: its untextured far LOD there, nothing past 110 m. (On `fitout`
  // it was the textured middle LOD to 130 m: 1.6 M of Downtown's 4.0 M prop triangles from the
  // street, performance audit 2026-11-14.)
  furniture: [25, 50, 110],
  prop: [70, 250, 1000],
  // Car parks hold dozens of cars within a few metres: full detail only up close.
  vehicle: [35, 160, 1000],
  structure: [140, 500, 2500],
  // Ground laid as models (GROUND: East Works' concrete yard, 254 slabs 20 m square; the
  // ruins' paving, 50): to the horizon. On the structures' ring a district's ground was not
  // there past 2.5 km (1.75 km at the Medium and Low view distance) and came on under its
  // buildings as the plane flew in: ten hectares of grass turning to concrete, the ruins'
  // plaza from grass to stone (owner, 2026-11-30: "buildings that paint when player fly over
  // the forest"). A slab's far LOD is 2 to 100 triangles in the far LODs' one draw call
  // (6,000 for all of them), and it has no proxy to stand in for it (far-buildings.ts: a
  // proxy is a block with a roof and walls).
  ground: [140, 500, 100000],
  building: [220, 800, 4000],
  // Houses and outbuildings placed by the hundred in the towns (Northstar ≈ 700 buildings): full
  // detail only on the street you are in, cheap LODs (≈ 1/4 and 1/14 of LOD0) beyond. The
  // textured middle LOD reaches 600 m (owner, 2026-11-14: from the parachute the towns' houses
  // only "appeared" close up; past 350 m they were the far LOD's bare blocks): a town seen from
  // the canopy reads as houses, for ≈ 0.4 M more triangles over Northstar from 300 m up.
  dwelling: [100, 600, 4000],
  // The shop rows of Downtown and the Arena District (the brick shop, 238 placed shoulder to
  // shoulder): the houses' distances, under its own name so the map keeps drawing its roofs as
  // a building's (tactical-map.ts colours roofs by ring).
  shop: [100, 600, 4000],
  outbuilding: [70, 450, 2500],
  hero: [300, 1100, 6000],
  aircraft: [250, 900, 5000],
  // Natural cover: rocks block bullets, so they draw far (the same for everyone); bushes only
  // conceal and draw to 600 m.
  rock: [60, 250, 1500],
  bush: [40, 160, 600],
  // Forgotten Ruins' undergrowth (ferns, monstera, palms by the thousand under the canopy, owner
  // 2026-11-17): it hides a crouching player; drawn alike for everyone. As far as the bushes
  // (owner, 2026-11-18: "render on longer distance as the rest of the gras"): at 220 m it was
  // gone, so the jungle floor emptied ahead of a player crossing the plaza.
  undergrowth: [30, 100, 600],
  // The few undergrowth models whose far LOD is still thousands of triangles (the vines, the big
  // fern, the palm clump: ≈ 30 placed, up to 12k each): their old distances, about 0.3 M
  // triangles less at the plaza (UNDERGROWTH_HEAVY).
  "undergrowth-heavy": [30, 100, 220],
  // Trees and tree-high plants placed as props (Forgotten Ruins' palms, kapok-like trees and
  // cypresses, its palm clumps and bamboo: manifest ring "jungle-tree"): as far as the island's
  // own trees (VEGETATION_VIEW.viewDistance), every one of them. They stopped at 1,000 m (the
  // trees) and 220 m (the palm clumps), and the 5–6 m palms and bamboo thinned out past 120 m
  // with the ferns, so the ruins' forest grew in ahead of a player while the trees round it had
  // stood since 1.5 km (owner, 2026-11-22: "threes and bushes load in late in forgotten ruins,
  // should be synced how the rest of the worlds threes/gras loads in").
  "jungle-tree": [70, 250, 1500],
  // House-lot fences (by the thousand in the towns): see-through and without collision, so
  // they neither hide nor stop anyone; boards up close, a panel mid-range, gone past 500 m.
  yard: [35, 140, 500],
};
/**
 * The near rings as the game has them, for which buildings' rooms stand in shade from outside
 * (interior-style.ts ROOM_SHADE: a building as wide as a hall is lit to its far end): the tools
 * that photograph a building set RINGS to draw its near LOD from any distance (scripts/br/
 * facades), and its rooms are to be shaded as in the game.
 */
const SHADE_RING: Record<string, number> = Object.fromEntries(
  Object.entries(RINGS).map(([cls, ring]) => [cls, ring[0]]),
);
/** An undergrowth model whose far LOD is over this many triangles keeps the shorter ring. */
const UNDERGROWTH_HEAVY = 1000;
/**
 * A structure this low (m) and at least this far across both ways is ground laid as a model:
 * drawn on the `ground` ring.
 */
export const GROUND = { under: 0.5, across: 15 } as const;
/**
 * Undergrowth thins out with distance, as the grass does: past `from` metres fewer and fewer
 * plants draw, down to `keep` of them at the far ring (the same plants for everyone, by their
 * index). A jungle floor 400 m off reads as plants from a third of them; drawn to 600 m in full it
 * was 0.8 M more triangles at the plaza.
 */
const THIN = { from: 120, keep: 0.25 } as const;
const RESELECT = 8;
/**
 * A placement steps to a coarser LOD only once the camera is this much past the ring it
 * crossed; it steps to a finer one at the ring itself (render audit 2026-11-15). Without the
 * margin a house 100 m away changed between its full and its facade model every time the
 * player crossed that distance, and a player moving along it saw the house flip back and
 * forth. Only between LODs: where a model ends (its far ring) is unchanged, and so is where
 * its proxy takes over (far-buildings.ts).
 */
export const LOD_HYSTERESIS = 1.08;
/**
 * The same at a building's far ring, where it hands over to its far proxy (far-buildings.ts):
 * it comes in at the ring and goes out this much past it. A parachute turning 4 km from a town
 * crosses hundreds of its houses' rings back and forth, each a change of model to proxy and
 * back within a second or two (2026-11-23). Buildings only (the classes with proxies): what
 * hides or stops a player ends exactly at its ring, the same for everyone.
 */
export const FAR_HYSTERESIS = 1.04;
/**
 * The classes whose changes of LOD cross-fade (lod-fade.ts): every one. First the buildings,
 * and what is seen through their windows (furniture, a store's fit-out); since the final map LOD
 * audit (2026-12-06, owner: "i have seen some single items change form/shift depend on
 * distance, example Rocks. none drivable cars, often single objects on fields … i dont want any
 * item randomly shift/change style") the props too: rocks, wrecks, crates, field clutter,
 * fences, the undergrowth. Their coarser LODs are made to look like the near one
 * (art/blender/br/match_prop_lods.mjs: the near LOD's normals and colours, its shape to half a
 * pixel where they take over), and what still differs, a texture's detail against vertex
 * colours, now dissolves over `LOD_FADE.seconds` instead of changing in one frame.
 *
 * A building's change to or from nothing is its far proxy's handover, 1.5 km out at the least
 * (far-buildings.ts), and stays as it was; everything else fades in and out at its far ring too
 * (FADE_EDGES): a rock, a car or a scarecrow on a field no longer pops in. Where each change
 * happens is unchanged: by distance, the same for every player (a rock that stops bullets is
 * drawn whole from its ring on, and its fade is over in under half a second).
 */
export const FADE_CLASSES = new Set(Object.keys(RINGS));
const FADE_EDGES = new Set(
  Object.keys(RINGS).filter((c) => !FAR_BUILDINGS.classes.includes(c as never)),
);
/**
 * The far atlas' mip levels (of the atlas as it was baked) over which a far LOD's wall fades
 * from its texture to its mean colour. The atlas packs a view of one building against views of
 * others with 12 texels of gutter between them (build_facades.mjs), so its mips are a building's
 * own colours down to the third (8 texels a pixel) and a blend of its neighbours' below: a
 * white tower three kilometres off would take the brick of the view packed next to it, more
 * or less of it with every metre flown. By then a window is under a pixel across, and what
 * the wall averages to is all there is to see: the bake writes that into the LOD's vertex
 * colours (scripts/br/facades/bake.mjs), and the far proxy beyond the last ring is cut from the
 * same colours (far-buildings.ts), so texture, mean and proxy hand over without a step.
 */
export const FAR_FACADE_FADE = { from: 3, to: 4 };

/**
 * A far LOD's material on the far atlas: its texture, fading to its vertex colours, its glass
 * drawn apart from its walls (facade-glass.ts: the atlas' alpha is each texel's share of glass,
 * and the vertex colours' alpha what is not glass of the whole view, the fade's other end).
 */
function farFacadeMaterial(
  material: THREE.MeshStandardMaterial,
  atlas: THREE.Texture,
  size: { width: number; height: number } | undefined,
) {
  material.map = atlas;
  material.color.set(0xffffff);
  const image = atlas.image as { width: number; height: number } | undefined;
  // (The atlas as baked: a smaller copy on the low texture tier has the same gutters in UV.)
  const w = size?.width ?? image?.width ?? 4096,
    h = size?.height ?? image?.height ?? 2048;
  const hasColour = material.vertexColors;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      [
        "#ifdef USE_MAP",
        "  vec4 sampledDiffuseColor = texture2D( map, vMapUv );",
        `  float farGlass = ${glassOfAlpha("sampledDiffuseColor.a")};`,
        ...(hasColour
          ? [
              `  vec2 farTexel = vMapUv * vec2( ${w.toFixed(1)}, ${h.toFixed(1)} );`,
              "  vec2 farDx = dFdx( farTexel ), farDy = dFdy( farTexel );",
              "  float farLod = 0.5 * log2( max( dot( farDx, farDx ), dot( farDy, farDy ) ) + 1e-8 );",
              `  float farFade = smoothstep( ${FAR_FACADE_FADE.from.toFixed(2)}, ${FAR_FACADE_FADE.to.toFixed(2)}, farLod );`,
              "  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vColor.rgb, farFade );",
              "  #ifdef USE_COLOR_ALPHA",
              "    farGlass = mix( farGlass, 1.0 - vColor.a, farFade );",
              "  #endif",
            ]
          : []),
        `  ${splitGlass("sampledDiffuseColor.rgb", "farGlass")}`,
        "  diffuseColor.rgb *= brWall;",
        "#else",
        `  ${NO_GLASS}`,
        "#endif",
      ].join("\n"),
    );
    // (The vertex colour is the fade's other end, not a tint.)
    if (hasColour)
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "");
    finishGlass(shader);
  };
  material.customProgramCacheKey = () => `br-far-facade-v2|${w}|${h}|${hasColour}`;
  material.needsUpdate = true;
}

/**
 * A LOD's textures go to the GPU while it is still this many times its distance away (owner,
 * 2026-11-11: "when entering some buildings it can lag, when entering rooms/doors"). Everything
 * is downloaded and its shaders compiled on the loading screen, but a texture is uploaded (and
 * its mipmaps built) the first time something draws with it. The near LOD of a fitted interior
 * or a furnished room first draws as you walk in, so its 1–2k textures were all uploaded in
 * that one frame: a 10–40 ms stall at the door, once per kind of building. Uploading them a few
 * a frame while you approach spreads the same work out. (Not everything up front: the near
 * LODs' textures are about 450 MB of video memory.)
 */
const WARM_AHEAD = 1.7;
/**
 * And from where the camera will be this many seconds on (final render audit, 2026-12-03):
 * WARM_AHEAD is a share of the ring, so its lead in time shrinks with speed. A house's near
 * LOD went up 70 m before its ring: 11 s ahead on foot, 2 s in a car at 33 m/s, 1.2 s in the
 * plane, and a furnished room's pieces half a second ahead of a car, with Downtown's dozens of
 * kinds of them coming at once and 2 ms a frame to upload them in. Measured from where the
 * camera is headed as well, what is ahead goes up as long before it is drawn at any speed;
 * nothing behind or beside the way is uploaded sooner. Presentation only: what is drawn, and
 * where, is unchanged.
 */
const WARM_LEAD = 3;
/**
 * Streamed near LODs (`preload: "far"`, `stream`) go live one at a time, at most one every other
 * frame, each once a frame has come within STREAM_FRAME_MS of the one before it, and none waits
 * longer than STREAM_WAIT_MS
 * (staged-loading audit, 2026-12-08). On the Intel UHD at Low, with the island's files cached,
 * the stream put about 1,000 near LODs in the first 20 s after Ready, several in one frame: 21
 * frames over 50 ms, up to 236 ms, all inside three's render (a new LOD's materials are set up
 * there at first use), against none with every LOD loaded before Ready. In a hidden tab no frame
 * is drawn, so nothing waits.
 */
const STREAM_FRAME_MS = 40;
const STREAM_WAIT_MS = 400;
/**
 * And one that nothing is waiting for goes live no sooner than this after the one before it
 * (ms): the stream's pace where it is not needed yet. Every LOD that goes live costs the frame
 * that first draws it its buffers, its textures and its programs' first use. On a machine that
 * draws every refresh of a 144 Hz screen that is a frame of two refreshes each time, and a LOD
 * every other frame was half the frames: 87 frames a second on the RTX 2050 where the same
 * place draws 125 (2026-12-08). At this pace it is one frame in eight or nine there, and the
 * stream is done in about a minute and not half of one; on integrated graphics, where a frame
 * is 14 to 28 ms, it is one in two to four, as before.
 *
 * A LOD is waited for (STREAM_NEAR) where the camera, or where it will be in WARM_LEAD
 * seconds, is within the model's near ring times `rings` plus `metres` of one of its
 * placements, in all three directions: the town a parachute is coming down on, the street a
 * car is driving into, what the view asks for itself. Those keep the pace above (a LOD every
 * other frame). From the plane nothing is that near, and the island comes in at the calm pace.
 */
const STREAM_CALM_MS = 60;
const STREAM_NEAR = { rings: 2, metres: 60 } as const;
/** How long the scene's lights, found by one walk, stand for the stream's compiles (ms). */
const LIGHTS_MS = 1000;
/**
 * Far LODs are batched only for models placed at most this many times. A BatchedMesh draws
 * with WebGL multi-draw, which Chrome on Windows (ANGLE/D3D11) runs as one real draw call per
 * visible instance inside its GPU process: a win for the 200 models placed a few times each
 * (one entry instead of a whole draw call), a loss for houses, fences and lamps placed by the
 * hundred, which one instanced draw handles (real-GPU benchmark, 2026-11-09: batching
 * everything took a town frame from 2.4 ms to 5.2 ms end to end, unseen from JavaScript).
 */
export const BATCH_MAX_PLACEMENTS = 32;
/** CPU per frame (ms) for a reselect pass before it continues next frame (a model at a time). */
const SLICE_MS = 1;
/** Camera moved this far (m) from a pass's origin: start over and finish at once (teleport). */
const JUMP = 150;
/**
 * Classes that hide or stop players draw the same for everyone at every view distance
 * (fairness, PLAN §10); the view distance scales the rest (buildings, structures, aircraft).
 */
const FIXED_RINGS = new Set([
  "detail",
  "clutter",
  "fitout",
  "furniture",
  "small",
  "marking",
  "prop",
  "vehicle",
  "rock",
  "bush",
  "undergrowth",
  "undergrowth-heavy",
  "jungle-tree",
  "yard",
]);
/**
 * From the air (the plane, free fall, the canopy), houses kept their textured middle LOD up to
 * `reach` times as far: twice, from 2026-11-14 (owner: "houses don't display until like 50
 * metres" under the parachute), because from 400 m up every roof of a town is in view at once
 * and the far LOD's one flat colour read as a pale dot, not a house. The boost grows from `from`
 * metres above the ground (above the tallest roof, so a tower's top floor is still "on foot")
 * to all of it at `full`.
 *
 * `reach` is 1 since 2026-11-23: no boost. A far LOD is the near model's five views on the far
 * atlas now (build_facades.mjs --far), and from the canopy a town reads the same on either, so
 * the boost bought nothing but what it cost: 0.33 M triangles and 20 draw calls over Northstar
 * (1.36 → 1.02 M of props from 380 m up), and a kilometre-wide band of houses drawn as geometry
 * a pixel fine, which is what sparkled there (owner, 2026-11-23: "blinking/flicker buildings on
 * distance … in the airplane/parachute"). The heights still say when the camera is "in the
 * air" for AIR_FLAT below.
 */
export const AIR_VIEW = { from: 100, full: 350, reach: 1 } as const;
const AIR_CLASSES = new Set(["dwelling", "outbuilding", "shop"]);
/**
 * Blocks of storeys do the opposite (owner, 2026-11-22: the apartments with balconies and the
 * towers "flicker in downtown alot in the parchute in higher attitude"). Seen from above, a
 * storey is 3–6 pixels high, and what its middle LOD has proud of the wall (balcony slabs and
 * railings, the slabs' edge lines, the open frame round the panes) is lines thinner than a
 * pixel, sunlit on top and shaded on the face: they come and go as the camera moves. Measured
 * from 300–800 m in a glide, 25–60 of every 1,000 pixels of an apartment's balcony side flashed
 * each frame and 10–30 of a tower's face, against 1–5 for a far LOD with flat walls. Colours do
 * not cure it (the same LOD in one flat colour flashed as much); only the geometry does.
 *
 * So a model whose manifest entry says `air: "far"` (the towers' storeys and lobbies, the
 * apartment and Bauhaus blocks: their far LODs are flat, in the colours the middle LOD averages
 * to) ends its middle LOD at `mid` metres once the camera is `full` metres above the ground,
 * easing in from `from`. Nothing changes on foot or on a roof (the tallest is under `from`):
 * a player on a balcony is drawn, and hidden, from exactly as far as before.
 */
export const AIR_FLAT = { from: 100, full: 160, mid: 300 } as const;
/** Under this height over the ground (m) a flight has landed (the air view's hold ends). */
const AIR_LANDED = 25;
/** How far back an air view must come (of its band) before it turns round (startPass). */
const AIR_TURN = 0.4;
/** Scaled rings never end closer than this (m): beyond the 1 km range players are sent. */
const MIN_FAR = 1500;
const scaleRing = (ring: [number, number, number], k: number): [number, number, number] => [
  ring[0] * k,
  ring[1] * k,
  Math.max(MIN_FAR, ring[2] * Math.min(k, 1.25)),
];

/** Each instanced primitive keeps its node matrix (the dequantisation transform of
 * KHR_mesh_quantization lives on the node), applied after the placement. */
type LodMeshes = {
  meshes: THREE.InstancedMesh[];
  local: THREE.Matrix4[];
  tris: number;
  /** Placements selected at the last reselect: `members`, in the pass's order. */
  count: number;
  /** The placements this LOD was selected for at the last reselect. */
  members: Int32Array;
  /** Which of them the view guard holds (view-guard.ts): those are the instances drawn. */
  inside: Uint8Array;
  /** How many that is. */
  seen: number;
  /** How far the LOD's geometry reaches from a placement's origin (m), for the cull sphere. */
  reach: number;
  /** The drawn placements' bounds (those the guard holds): min x, y, z, max x, y, z. */
  bounds: Float64Array;
  /** Batched (props-batch.ts): this LOD draws as `geometry` in batch `batch`. */
  batched?: { batch: number; geometry: number };
  /** Per member, the fade code its instance carries (lod-fade.ts; 0: drawn whole). */
  codes: Float32Array;
  /** The drawn instances' codes: one attribute, shared by the LOD's meshes (null: no fades). */
  fade: THREE.InstancedBufferAttribute | null;
  /** And their fades' pins (lod-fade.ts pinFade: x, y, z, distance), sent while any fades. */
  fadeAt: THREE.InstancedBufferAttribute | null;
  /** Of the instances drawn, how many fade: their draws use the materials' fading twins. */
  fading: number;
  /** Each mesh's own material (`fading`: its twin is drawn instead). */
  main: THREE.Material[];
  /** Streamed in during the match (stream): not drawn until its shaders are compiled. */
  compiling?: boolean;
};
type ModelState = {
  id: string;
  /** LOD distance class (RINGS). */
  cls: string;
  ring: [number, number, number];
  base: [number, number, number];
  fixed: boolean;
  /** Goes to its far LOD early from the air (AIR_FLAT). */
  airFar: boolean;
  lods: Array<LodMeshes | null | "loading">;
  /** The LOD each placement's distance last chose (-1: none), for LOD_HYSTERESIS. */
  level: Int8Array;
  /** Its changes of LOD cross-fade (FADE_CLASSES), and to and from nothing too (FADE_EDGES). */
  fades: boolean;
  fadeEdges: boolean;
  /**
   * Per placement, the LOD it is fading out of (-1: none, or from nothing) and when the fade
   * began (fade clock, s; -Infinity: none). Both stand until the model is selected again
   * after the fade has ended (`fadeEnd`).
   */
  from: Int8Array;
  since: Float32Array;
  /** Per placement, where its fade's pattern is pinned (lod-fade.ts pinFade: 4 floats each). */
  pin: Float32Array;
  /** Its LODs' bounds, in its own frame: what a pin is the nearest point of. */
  box: THREE.Box3;
  /** When its last fade ends (fade clock; 0: none). */
  fadeEnd: number;
};

export type PropsControls = {
  root: THREE.Object3D;
  /**
   * Resolves when the farthest LOD of every placed model is loaded (`preload`: every LOD;
   * "far": every LOD but the near ones of the models that have more than one).
   */
  ready: Promise<void>;
  /**
   * After `ready` with `preload: "far"`: load the near LODs left, nearest to the camera first,
   * each compiled (and its fading twin) before it is drawn; the next coarser one is drawn until
   * then. Resolves when all are in.
   */
  stream: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ) => Promise<void>;
  /** Reselect LODs (spread over frames; `full`: finish the pass now, e.g. a still capture). */
  update: (camera: THREE.Camera, full?: boolean) => void;
  /** View distance: detail and draw distances of the non-cover classes × `k` (0.7–1.6). */
  setDetailScale: (k: number) => void;
  /**
   * EXPERIMENTAL (early depth test, reversed-Z only): draw the near LODs before the middle and
   * far ones, so what stands in front is drawn first and hides the rest before it is shaded.
   */
  setNearFirst: (on: boolean) => void;
  /**
   * Off: every selected instance is drawn wherever the view is, as before 2026-12-01 (the view
   * guard, view-guard.ts). For telling the two apart (perf lab, explorer); the game leaves it on.
   */
  setViewCut: (on: boolean) => void;
  /**
   * Whether placement `index` (of the placements given to createProps) is drawn at its near LOD
   * this frame: the buildings' breakable panes go with it (pane-renderer.ts).
   */
  nearDrawn: (index: number) => boolean;
  /**
   * A count that moves whenever a placement's drawn LOD changes: what is drawn with a
   * building's LOD and not by this renderer (its windows' panes) follows it in the same frame.
   */
  lodChanges: () => number;
  /** The LOD the last pass chose for placement `index`: 0 near, 1 middle, 2 far, -1 none. */
  levelOf: (index: number) => number;
  /** Whether placement `index` is drawn at its near or middle LOD (or fading out of them). */
  closeDrawn: (index: number) => boolean;
  /** The LOD placement `index` is fading out of, drawn beside `levelOf`'s (-1: none). */
  fadingFrom: (index: number) => number;
  /**
   * The fade code (lod-fade.ts) for what goes with placement `index`'s near LOD (its windows'
   * panes), or with its near and middle ones (`close`: the towers' planned panes): fading in
   * or out with them, or 0.
   */
  paneFade: (index: number, close: boolean) => number;
  /** Where placement `index`'s fade is pinned (lod-fade.ts pinFade), written to `out` at `at`. */
  fadePin: (index: number, out: Float32Array, at: number) => void;
  /** The fade clock (lod-fade.ts), for shaders that fade along with the LODs. */
  fadeClock: FadeClock;
  /**
   * Compile the fading twins of every draw that can fade (lod-fade.ts). Resolves when they are
   * ready, and from then on changes of LOD fade (until then they are at once, as before: so
   * the game can let them compile in the background, the loading screen not waiting for them).
   */
  compileFades: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ) => Promise<void>;
  /** Whether placement `index`'s far proxy is showing (null: it has none, or not built yet). */
  proxyShown: (index: number) => boolean | null;
  /**
   * Placement `index` is gone for the rest of the match (a rail fence section broken:
   * fences.ts): never drawn again, from the next selection of its model (at once, once a pass
   * has run).
   */
  setGone: (index: number) => void;
  /**
   * Upload the textures of the LODs about to come into use, a few a frame within `budgetMs`
   * (see WARM_AHEAD). Call once a frame before rendering.
   */
  warm: (renderer: THREE.WebGLRenderer, budgetMs?: number) => void;
  stats: () => {
    instances: number;
    draws: number;
    triangles: number;
    /** Times the view guard was stood, and LODs whose instances that changed (view-guard.ts). */
    guardStood: number;
    guardCuts: number;
    loadedFiles: number;
    /** The proxies beyond the far rings (far-buildings.ts): buildings and triangles in the mesh. */
    farBuildings: number;
    farTriangles: number;
    /** Instances drawn fading (lod-fade.ts), and the draws on a fading twin for them. */
    fades: number;
    fadeDraws: number;
    /** Largest triangle contributors this frame: "model.lodN" → triangles. */
    top: Record<string, number>;
  };
  dispose: () => void;
};

/** Paint for models stored without texture or vertex colour (sRGB). */
const BARE_COLOUR: Record<string, number> = {
  // Corrugated-steel aircraft shelters: drab olive.
  "field-hangar": 0x5d6652,
  "plane-shelter": 0x5d6652,
  "army-tent": 0x5a5f43,
  // Weathered timber.
  lookout: 0x76603f,
  // Galvanised steel.
  guardrail: 0x9a9fa0,
  // Aircraft paint: off-white, not paper white.
  "cessna-402": 0xcfd0c8,
};

/**
 * Whether a mesh's vertex colours say anything. The airfield's two frame hangars carry a colour
 * attribute that is white at every vertex (their download's flat material baked in): they drew
 * paper white on a white slab (owner, 2026-11-10: "a building that is totally white").
 */
function paintedVertices(geometry: THREE.BufferGeometry) {
  const c = geometry.attributes["color"];
  if (!c) return false;
  const step = Math.max(1, Math.floor(c.count / 400));
  for (let i = 0; i < c.count; i += step)
    if (Math.min(c.getX(i), c.getY(i), c.getZ(i)) < 0.92) return true;
  return false;
}

/**
 * A blended two-sided material (the bushes' leaf cards) as the two passes three draws it in:
 * back faces, then front. three does that itself, by switching the one material's side twice a
 * frame and marking it changed each time, so its shader program was looked up again twice a
 * frame for every such mesh in view: 6 to 12 lookups and about 47 kB of garbage a frame near
 * bushes (cleanup 2026-11-16). Two one-sided materials that never change draw the same two
 * passes in the same order (the back mesh is made first, and the two sort alike otherwise).
 * Any other material is returned as it is.
 */
export function twoPasses(material: THREE.Material | THREE.Material[]) {
  if (
    Array.isArray(material) ||
    !material.transparent ||
    material.side !== THREE.DoubleSide ||
    material.forceSinglePass
  )
    return [material];
  const back = material.clone();
  back.onBeforeCompile = material.onBeforeCompile;
  back.customProgramCacheKey = material.customProgramCacheKey;
  back.side = THREE.BackSide;
  material.side = THREE.FrontSide;
  return [back, material];
}

export function createProps(
  placements: Placement[],
  manifest: ModelManifest,
  loader: GLTFLoader,
  /**
   * Load every LOD before `ready` (2,735 files, 95 MB, as of 2026-11-23) so every shader is
   * compiled up front. "far" (the game, frontend audit H2 2026-12-06): every LOD but the near
   * ones (53 of the 84.5 MB), which `stream` loads after Ready, during the flight, nearest
   * first and compiled before they are drawn. Off, nearer LODs stream in on demand (tools).
   */
  {
    preload = false,
    facades = null,
    farFacades = null,
    detail = worldTextureScale() >= 1,
    weather = null,
    ground = null,
    fades = true,
    pinned = true,
    warmLead = WARM_LEAD,
    thinBars = false,
  }: {
    preload?: boolean | "far";
    /** Close-up surface grain on the buildings' near LOD (building-detail.ts; off: low tier). */
    detail?: boolean;
    /** Each building aged and painted its own way, every LOD alike (building-weather.ts). */
    weather?: BuildingWeather | null;
    /** The facade atlas (manifest.facades), lent to every LOD whose material is "facade". */
    facades?: THREE.Texture | null;
    /** The far atlas (manifest.farFacades), lent to every LOD whose material is "facade-far". */
    farFacades?: THREE.Texture | null;
    /** The terrain's height at a point (m), for the camera's height above it (AIR_VIEW). */
    ground?: ((x: number, z: number) => number) | null;
    /** Buildings and furniture cross-fade from LOD to LOD (lod-fade.ts; off: as before). */
    fades?: boolean;
    /** Their pattern pinned to them (lod-fade.ts pinFade; off: fixed to the screen). */
    pinned?: boolean;
    /** WARM_LEAD (s; 0: textures warmed from where the camera is only, as before). */
    warmLead?: number;
    /**
     * The trim's thin bars never drawn under a pixel wide (thin-bars.ts): for the tiers
     * without MSAA.
     */
    thinBars?: boolean;
  } = {},
): PropsControls {
  const root = new THREE.Group();
  root.name = "br-props";
  const byModel = new Map<string, Placement[]>();
  // Each placement's index in its model's list (nearDrawn), and back (the far proxies).
  const slot = new Int32Array(placements.length);
  const indexOf = new Map<string, number[]>();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]!;
    let list = byModel.get(p.model);
    if (!list) {
      byModel.set(p.model, (list = []));
      indexOf.set(p.model, []);
    }
    slot[i] = list.length;
    list.push(p);
    indexOf.get(p.model)!.push(i);
  }
  const states = new Map<string, ModelState>();
  for (const id of byModel.keys()) {
    const m = manifest.models[id];
    if (!m) throw new Error(`Model ${id} missing from the manifest`);
    // Trees placed as props with the bushes' ring (Bayview's palms, 300 of them) are trees:
    // the ring the other placed trees have, drawn as far as the island's own (owner,
    // 2026-12-04: the palms "shift/flimmer in parachute from above"; on the bushes' ring they
    // changed model at 40 and 160 m and were gone past 600 m).
    const ring0 = m.class === "tree" && m.ring === "bush" ? "jungle-tree" : (m.ring ?? m.class);
    const cls =
      ring0 === "undergrowth" && (m.lods.at(-1)?.tris ?? 0) > UNDERGROWTH_HEAVY
        ? "undergrowth-heavy"
        : ring0 === "structure" &&
            m.size[1]! < GROUND.under &&
            Math.min(m.size[0]!, m.size[2]!) >= GROUND.across
          ? "ground"
          : ring0;
    const ring = RINGS[cls] ?? RINGS["prop"]!;
    states.set(id, {
      id,
      cls,
      ring,
      base: ring,
      fixed: FIXED_RINGS.has(cls),
      airFar: m.air === "far",
      lods: m.lods.map(() => null),
      level: new Int8Array(byModel.get(id)!.length).fill(-1),
      fades: fades && FADE_CLASSES.has(cls),
      fadeEdges: fades && FADE_EDGES.has(cls),
      from: new Int8Array(byModel.get(id)!.length).fill(-1),
      since: new Float32Array(byModel.get(id)!.length).fill(-Infinity),
      pin: new Float32Array(byModel.get(id)!.length * 4),
      box: new THREE.Box3(),
      fadeEnd: 0,
    });
  }
  let loadedFiles = 0;
  let stopped = false;
  const FAR_CLASSES = new Set<string>(FAR_BUILDINGS.classes);
  /**
   * A building made of several placements on one spot (a tower: its lobby, its storeys and its
   * roof, one above the other) changes LOD as one: past the near ring, each part's middle and
   * far LOD and its end go by the distance to the middle of the stack (`anchors`: per model,
   * x, y, z per placement; absent: its own position). By its own distance every storey crossed
   * each ring at its own moment (the top of a 100 m tower is 60 m nearer a parachute than its
   * foot), so a tower stood for seconds as a pile of mismatched slices, dark detailed storeys
   * between flat pale ones and, at the far ring, storeys missing between proxies (owner,
   * 2026-11-23: "see the buildings looks strange").
   */
  const anchors = new Map<string, Float32Array>();
  {
    const stacks = new Map<string, number[]>();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      if (!FAR_CLASSES.has(states.get(p.model)!.cls)) continue;
      const key = `${p.x}:${p.z}`;
      const list = stacks.get(key);
      if (list) list.push(i);
      else stacks.set(key, [i]);
    }
    for (const members of stacks.values()) {
      if (members.length < 2) continue;
      let lo = Infinity,
        hi = -Infinity;
      for (const i of members) {
        lo = Math.min(lo, placements[i]!.y);
        hi = Math.max(hi, placements[i]!.y);
      }
      if (hi - lo < 1) continue;
      for (const i of members) {
        const p = placements[i]!;
        let a = anchors.get(p.model);
        if (!a) {
          const list = byModel.get(p.model)!;
          a = new Float32Array(list.length * 3);
          list.forEach((q, k) => a!.set([q.x, q.y, q.z], k * 3));
          anchors.set(p.model, a);
        }
        a[slot[i]! * 3 + 1] = (lo + hi) / 2;
      }
    }
  }
  const farShapes = new Map<string, ProxyShape | null>();
  let farBuildings: FarBuildings | null = null;
  let nearFirst = false;
  const warmQueue: THREE.Texture[] = [];
  const warmQueued = new WeakSet<object>();
  /** Queue the textures of `lod` (once). */
  const queueWarm = (lod: LodMeshes) => {
    if (warmQueued.has(lod)) return;
    warmQueued.add(lod);
    for (const m of lod.meshes)
      for (const mat of Array.isArray(m.material) ? m.material : [m.material])
        for (const v of Object.values(mat))
          if (v instanceof THREE.Texture && !warmQueued.has(v)) {
            warmQueued.add(v);
            warmQueue.push(v);
          }
  };
  const grain = detail ? createBuildingDetail(Math.min(8, worldAnisotropy())) : null;
  /** The fade clock (s since the props were made) and the materials' fading twins. */
  let fadesLive = false;
  const clockStart = performance.now();
  const fadeClock: FadeClock = { value: 0 };
  const twins: FadeVariants = createFadeVariants(fadeClock);
  /** Free a GLTF's GPU-side objects (a LOD that arrived after dispose, or one being replaced). */
  const freeGltf = (root: THREE.Object3D) => {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const v of Object.values(m))
          if (v instanceof THREE.Texture && v !== facades && v !== farFacades) v.dispose();
        m.dispose();
      }
    });
  };
  const placed = new THREE.Matrix4();
  const extent = new THREE.Box3(),
    ball = new THREE.Sphere();
  const matrix = new THREE.Matrix4(),
    rotation = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    position = new THREE.Vector3(),
    unit = new THREE.Vector3(1, 1, 1);

  /** Moves whenever a placement's drawn LOD does (what follows the LODs reads it: the panes). */
  let lodChanges = 0;
  const materialShare = createMaterialShare([facades, farFacades]);
  /**
   * With `preload: "far"`, what a near LOD is compiled with before it is drawn: given by
   * `stream` (one the view asks for before then waits for it, undrawn).
   */
  type Compiler = { renderer: THREE.WebGLRenderer; camera: THREE.Camera; scene: THREE.Scene };
  let startStream: (c: Compiler) => void = () => {};
  const compiler = new Promise<Compiler>((go) => (startStream = go));
  /**
   * A streamed near LOD's turn to go live (STREAM_FRAME_MS): one at a time, each once a frame
   * has come within STREAM_FRAME_MS of the frame before it (two frames a turn at the least), or
   * after STREAM_WAIT_MS.
   */
  /**
   * A streamed LOD's compile, without three's walk of the scene. `compile` gathers the lights
   * the programs are made for by walking every visible object of the scene, once a call: the
   * island's scene is thousands of objects for its handful of lights, and that walk was two
   * thirds of a compile's script (0.9 of 1.35 ms a call in the sandbox's profile of the
   * stream, 2026-12-08). The lights are found once and kept for LIGHTS_MS; for the call the
   * scene's walk visits those that are shown, as three's would (itself and every ancestor
   * visible). A light added inside that second is seen by the frame that draws with it: three
   * checks the lights' state per material at draw time and makes the program then, as it
   * would have for any light switched on in play.
   */
  let lit: { of: THREE.Scene; at: number; lights: THREE.Object3D[] } | null = null;
  const compileLit = (
    renderer: THREE.WebGLRenderer,
    what: THREE.Object3D,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ) => {
    const now = performance.now();
    if (!lit || lit.of !== scene || now - lit.at > LIGHTS_MS) {
      const lights: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if ((o as THREE.Light).isLight) lights.push(o);
      });
      lit = { of: scene, at: now, lights };
    }
    const { lights } = lit;
    const shown = (o: THREE.Object3D) => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
      return true;
    };
    const own = Object.getOwnPropertyDescriptor(scene, "traverseVisible");
    scene.traverseVisible = (visit) => {
      for (const light of lights) if (shown(light)) visit(light);
    };
    try {
      // (compileAsync calls compile before it returns: the walk is over by then.)
      return renderer.compileAsync(what, camera, scene);
    } finally {
      if (own) Object.defineProperty(scene, "traverseVisible", own);
      else delete (scene as { traverseVisible?: unknown }).traverseVisible;
    }
  };
  let liveQueue: Promise<void> = Promise.resolve();
  /** When the last streamed LOD went live (STREAM_CALM_MS). */
  let liveAt = -Infinity;
  /** `wanted`: whether the view is near enough to need it now (asked again each frame). */
  const liveTurn = (wanted: () => boolean = () => true) =>
    (liveQueue = liveQueue.then(
      () =>
        new Promise<void>((done) => {
          const go = () => {
            liveAt = performance.now();
            done();
          };
          if (typeof requestAnimationFrame !== "function" || document.hidden) return go();
          const t0 = performance.now();
          let last = -Infinity;
          const frame = (now: number) => {
            if (stopped || document.hidden) return go();
            const due = now - liveAt >= STREAM_CALM_MS || wanted();
            if ((due && now - last <= STREAM_FRAME_MS) || now - t0 >= STREAM_WAIT_MS) return go();
            last = now;
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
    ));
  /**
   * Whether the camera, or where it is headed, is near enough to one of the model's placements
   * for its near LOD to be wanted now (STREAM_NEAR).
   */
  const wantedNow = (state: ModelState) => {
    if (!Number.isFinite(last.x)) return true;
    const reach = (state.ring[0] * STREAM_NEAR.rings + STREAM_NEAR.metres) ** 2;
    for (const p of byModel.get(state.id)!) {
      const dx = p.x - last.x,
        dy = p.y - last.y,
        dz = p.z - last.z;
      if (dx * dx + dy * dy + dz * dz <= reach) return true;
      const ax = p.x - ahead.x,
        ay = p.y - ahead.y,
        az = p.z - ahead.z;
      if (ax * ax + ay * ay + az * az <= reach) return true;
    }
    return false;
  };
  const load = async (state: ModelState, level: number) => {
    if (state.lods[level]) return;
    state.lods[level] = "loading";
    const gltf = await loader.loadAsync(manifest.models[state.id]!.lods[level]!.file);
    if (stopped) {
      // The arena was torn down while this LOD was in flight: nothing may reach the GPU.
      freeGltf(gltf.scene);
      state.lods[level] = null;
      return;
    }
    gltf.scene.updateMatrixWorld(true);
    // The model's proxy beyond its far ring, cut from its far LOD (far-buildings.ts).
    if (level === state.lods.length - 1 && FAR_CLASSES.has(state.cls)) {
      const shape = proxyShape(gltf.scene);
      // (Painted and aged as its placement is, where its far LOD is: below.)
      if (shape) shape.weathered = weathers(state.id, state.cls) && repaints(state.id);
      farShapes.set(state.id, shape);
    }
    sharpenMaterials(gltf.scene);
    const meshes: THREE.InstancedMesh[] = [];
    const local: THREE.Matrix4[] = [];
    const capacity = byModel.get(state.id)!.length;
    // The rooms' paint knows how high above its floor a wall is (interior-style.ts).
    const wear =
      weather && level === 0 && INTERIOR_STYLE[state.id]
        ? { floors: floorLevels(gltf.scene), mask: weather.mask, origin: ORIGIN }
        : null;
    let reach = 0;
    let shade: RoomShade | undefined;
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Double-sided surfaces stored twice z-fight (flicker as the camera turns).
      for (const m of Array.isArray(mesh.material) ? [] : [mesh.material])
        dropDuplicateFaces(mesh.geometry, m);
      // Models that arrived with no texture and no vertex colour (their downloads carried
      // none) drew as pure white: the field hangars at the military base were "a building
      // that is totally white" (owner, 2026-11-10). Painted here, every LOD alike.
      const bare = mesh.material as THREE.MeshStandardMaterial;
      if (
        !Array.isArray(mesh.material) &&
        bare.isMeshStandardMaterial &&
        bare.name !== "facade" &&
        bare.name !== "facade-far" &&
        !bare.map &&
        !paintedVertices(mesh.geometry) &&
        bare.color.r > 0.95 &&
        bare.color.g > 0.95 &&
        bare.color.b > 0.95
      ) {
        bare.color.set(BARE_COLOUR[state.id] ?? 0x8c8d85);
        bare.roughness = Math.max(bare.roughness, 0.8);
        bare.metalness = Math.min(bare.metalness, 0.2);
      }
      // A tree's leaves as the island's trees have them (foliage-material.ts): cut out, lit and
      // left out of the sharpening. Bayview's palms came with blended, unlit fronds: unsorted
      // within a crown and across the 300 crowns drawn as one, they swapped order as the view
      // moved and flickered from the canopy.
      if (manifest.models[state.id]!.class === "tree" && !Array.isArray(mesh.material)) {
        const leaf = mesh.material as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
        if (leaf.map && (leaf.transparent || leaf.alphaTest > 0)) {
          if (!leaf.isMeshStandardMaterial) {
            const lit = new THREE.MeshStandardMaterial({
              name: leaf.name,
              map: leaf.map,
              color: leaf.color,
              side: leaf.side,
              vertexColors: leaf.vertexColors,
              transparent: leaf.transparent,
              alphaTest: leaf.alphaTest,
            });
            leaf.dispose();
            mesh.material = lit;
          }
          prepareFoliageMaterial(mesh.material as THREE.MeshStandardMaterial);
          markFoliage(mesh.material as THREE.Material);
        } else if (!leaf.isMeshStandardMaterial && leaf.isMeshBasicMaterial) {
          // The trunk lit too, as the leaves are.
          const lit = new THREE.MeshStandardMaterial({
            name: leaf.name,
            map: leaf.map,
            color: leaf.color,
            side: leaf.side,
            vertexColors: leaf.vertexColors,
            roughness: 0.9,
            metalness: 0,
          });
          leaf.dispose();
          mesh.material = lit;
        }
      }
      // Buildings up close: surface grain on the near LOD (building-detail.ts).
      if (
        grain &&
        level === 0 &&
        DETAIL_CLASSES.has(state.cls) &&
        !Array.isArray(mesh.material) &&
        grain.suits(mesh.material)
      )
        grain.apply(mesh.material as THREE.MeshStandardMaterial);
      // Each placement's rooms painted their own way (interior-style.ts).
      const style = INTERIOR_STYLE[state.id];
      if (
        style &&
        level === 0 &&
        !Array.isArray(mesh.material) &&
        (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial
      ) {
        if (wear) weather!.place(mesh.geometry, mesh.matrixWorld);
        // (Its rooms in shade from outside: interior-style.ts ROOM_SHADE.)
        shade ??= roomShade(gltf.scene, SHADE_RING[state.cls] ?? 0);
        applyInteriorStyle(
          mesh.material as THREE.MeshStandardMaterial,
          style,
          wear,
          shade,
          mesh.matrixWorld.clone().invert(),
        );
      }
      // Floors with a finish (tiles, planks, marble…: floor_finish.mjs), any building.
      if (
        level === 0 &&
        !Array.isArray(mesh.material) &&
        (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial &&
        floorFinishOf(mesh.material)
      )
        applyFloorFinish(mesh.material as THREE.MeshStandardMaterial);
      // The Island Superstore's sales floor, wings and stockroom in their own finishes
      // (superstore-style.ts): tiles, planks and concrete, painted walls, a tiled ceiling.
      if (level === 0 && SUPERSTORE_STYLED.has(state.id) && !Array.isArray(mesh.material))
        applySuperstoreStyle(mesh.material as THREE.MeshStandardMaterial, mesh.matrixWorld);
      // Window frames that fade out with distance (window-frames.ts: dress_generic.mjs's bars).
      if (level === 0 && !Array.isArray(mesh.material) && isWindowFrames(mesh.material))
        applyWindowFrames(mesh.material);
      // The trim's bars (sills, heads, glazing bars, rails and their posts) a pixel wide where
      // they would be thinner, and not drawn under half of one (thin-bars.ts): the near LOD,
      // and the middle one where it keeps them. Not the far LOD: a picture of the building.
      // (Every trim material takes the shader, bars or none: one program for them all, as
      // before. A mesh with no bar carries the two attributes all the same, as nothing.)
      // (And the models that are bars and nothing else, at every LOD: BAR_MODELS.)
      let barred = false;
      const allBars = BAR_MODELS.has(state.id);
      const thin = BAR_MODELS.get(state.id);
      // (And the middle LOD's white window rims, a tenth of a pixel where it is drawn.)
      if (
        thinBars &&
        level > 0 &&
        !Array.isArray(mesh.material) &&
        mesh.material.name === RIM_MATERIAL
      )
        mesh.geometry = dropRims(mesh.geometry);
      if (thinBars && !Array.isArray(mesh.material) && (allBars || hasTrim(mesh.material))) {
        applyThinBars(mesh.material);
        // (A window frame of four bars welded at its corners is cut into its sides first.)
        const near = allBars || level === 0 || level < state.lods.length - 1;
        const split = near ? splitFrames(mesh.geometry, mesh.matrixWorld) : null;
        if (split?.sides) mesh.geometry = split.geometry;
        const found = near
          ? barAttributes(mesh.geometry, mesh.matrixWorld, split?.sides ?? null, thin)
          : null;
        const [a, b] = found ? [found.a, found.b] : noBars();
        mesh.geometry.setAttribute(BAR_A, a);
        mesh.geometry.setAttribute(BAR_B, b);
        barred = !!found;
      }
      // A room's surfaces in the building's other materials, in the rooms' shade from outside
      // (interior-style.ts applyRoomShade: the faces room_surfaces.mjs marked).
      if (
        style &&
        level === 0 &&
        mesh.geometry.getAttribute("_room") &&
        !Array.isArray(mesh.material) &&
        (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial
      ) {
        shade ??= roomShade(gltf.scene, SHADE_RING[state.cls] ?? 0);
        applyRoomShade(
          mesh.material as THREE.MeshStandardMaterial,
          shade,
          mesh.matrixWorld.clone().invert(),
        );
      }
      // Mid-distance LODs mapped onto the shared facade atlas (build_facades.mjs).
      const facade = mesh.material as THREE.MeshStandardMaterial;
      if (!Array.isArray(mesh.material) && facade.name === "facade") {
        if (facades) {
          facade.map = facades;
          drawGlassApart(facade, "atlas");
        }
        // Without the atlas (its download failed): a neutral wall colour, not white.
        else facade.color.set(0x8a8a84);
        facade.needsUpdate = true;
      }
      // A middle LOD's faces recoloured from the near LOD's picture (match_mid_lods.mjs): the
      // share of each that is not glass is in its colour's alpha.
      if (
        level > 0 &&
        !Array.isArray(mesh.material) &&
        facade.isMeshStandardMaterial &&
        facade.name !== "facade" &&
        facade.name !== "facade-far" &&
        facade.vertexColors &&
        !facade.map &&
        !facade.transparent &&
        facade.alphaTest <= 0 &&
        mesh.geometry.getAttribute("color")?.itemSize === 4
      )
        drawGlassApart(facade, "vertex");
      // The buildings' far LODs on theirs. (Without it they draw in their vertex colours:
      // each wall's mean, the look they fade to anyway.)
      if (!Array.isArray(mesh.material) && facade.name === "facade-far" && farFacades)
        farFacadeMaterial(facade, farFacades, manifest.farFacades);
      // Aged and painted per placement, the same at every LOD (building-weather.ts). After
      // the patches above: it works on the colour they leave.
      if (
        weather &&
        weathers(state.id, state.cls) &&
        !Array.isArray(mesh.material) &&
        weather.suits(mesh.material)
      ) {
        weather.place(mesh.geometry, mesh.matrixWorld);
        // (The far LOD its paint and the tone its wear comes to, without the wear's
        // patterns: they would be under a pixel, and are not read. A garden wall's sections
        // are a dozen triangles: worn at every LOD. And a block that goes to its far LOD
        // early from the air (AIR_FLAT: 300 m) is worn there too: the patterns reach 400 m.)
        weather.apply(mesh.material as THREE.MeshStandardMaterial, {
          wear: level < state.lods.length - 1 || !repaints(state.id) || state.airFar,
          own: repaints(state.id),
        });
      }
      mesh.geometry.computeBoundingBox();
      extent
        .copy(mesh.geometry.boundingBox!)
        .applyMatrix4(mesh.matrixWorld)
        .getBoundingSphere(ball);
      state.box.union(extent);
      reach = Math.max(reach, ball.center.length() + ball.radius);
      for (const own of twoPasses(mesh.material)) {
        // The far and middle LODs that draw alike, with one material (props-batch.ts). Not the
        // near LOD: its rooms' paint and shade are worked out per building (its plain glass,
        // which carries neither, is shared too).
        const material =
          level > 0 || plainGlass(own) ? materialShare.share(own, mesh.geometry) : own;
        const im = new THREE.InstancedMesh(mesh.geometry, material, capacity);
        im.name = `${state.id}.lod${level}`;
        im.userData["lod"] = level;
        im.renderOrder = nearFirst ? level : 0;
        im.count = 0;
        // Not in the scene's draw until a selection gives it instances (selectModel). The
        // sphere below is no cull while it has none: three passes a sphere of radius -1 round
        // the origin whenever the island's middle is a metre inside the view, and a streamed
        // LOD waiting for its compile or its turn was then given its buffers and its programs
        // by the frame that happened to look that way, every one that was waiting, at once.
        im.visible = false;
        // Culled against the view by one sphere round the instances it draws now (selectModel).
        im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), -1);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (barred) trackBarView(im);
        root.add(im);
        meshes.push(im);
        local.push(mesh.matrixWorld.clone());
      }
    });
    // (A model that cross-fades: each instance's fade code, one attribute for all its meshes.)
    const fade = state.fades
      ? new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
      : null;
    const fadeAt = state.fades
      ? new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
      : null;
    if (fade && fadeAt) {
      fade.setUsage(THREE.DynamicDrawUsage);
      fadeAt.setUsage(THREE.DynamicDrawUsage);
      for (const m of meshes) {
        m.geometry.setAttribute("_fade", fade);
        m.geometry.setAttribute("_fadeAt", fadeAt);
      }
    }
    state.lods[level] = {
      meshes,
      local,
      tris: manifest.models[state.id]!.lods[level]!.tris,
      count: 0,
      // (In a fade a placement is in two LODs, never twice in one.)
      members: new Int32Array(capacity),
      inside: new Uint8Array(capacity),
      seen: 0,
      reach,
      bounds: new Float64Array(6),
      codes: new Float32Array(capacity),
      fade,
      fadeAt,
      fading: 0,
      main: meshes.map((m) => m.material as THREE.Material),
    };
    const streamed = preload === "far" && level === 0 && state.lods.length > 1;
    if (streamed) {
      // Streamed in mid-match: its programs (and its fading twins') compiled before it is drawn.
      const lod = state.lods[level] as LodMeshes;
      lod.compiling = true;
      const { renderer, camera, scene } = await compiler;
      if (stopped) return;
      // Its meshes in one compile (and their fading twins in a second): three gathers the
      // scene's lights by walking the whole scene once a call, which a call a mesh did up to
      // 5,000 times in the stream's first 25 s (2.2 s of script on the Intel UHD).
      const all = new THREE.Object3D();
      all.traverse = (visit) => lod.meshes.forEach(visit);
      const jobs = [compileLit(renderer, all, camera, scene)];
      if (lod.fade) {
        lod.meshes.forEach((m, k) => (m.material = twins.variant(lod.main[k]!)));
        jobs.push(compileLit(renderer, all, camera, scene));
        lod.meshes.forEach((m, k) => (m.material = lod.main[k]!));
      }
      await Promise.all(jobs).catch(() => {});
      if (stopped) return;
      await liveTurn(() => wantedNow(state));
      if (stopped) return;
      lod.compiling = false;
    }
    loadedFiles++;
    // What waited for this file is drawn at it from here on. A streamed LOD changes its own
    // model and no other: that model is selected again now, where a pass has been made, and
    // the island is not walked for it (`dirty` starts a pass over all 91,000 placements, a
    // slice a frame, and a LOD went live every other frame for the half minute of the stream).
    if (streamed && passed) selectModel(state.id);
    else dirty = true;
    lodChanges++;
  };

  /** Far-LOD batches, and per batch and model the instance id of each placement (-1: none). */
  const batches: THREE.BatchedMesh[] = [];
  /**
   * Per batch, how many of its instances are shown: a batch showing none is not drawn (as the
   * instanced LODs are not, `visible`). It was: a multi-draw of nothing with its own material's
   * set-up, for 8 of the 26 batches Downtown and 23 at Iron Peaks, every frame (remaining-work
   * pass, 2026-12-07).
   */
  const batchShown: number[] = [];
  const showBatched = (k: number, slot: number, on: boolean) => {
    const batch = batches[k]!;
    if (batch.getVisibleAt(slot) === on) return;
    batch.setVisibleAt(slot, on);
    batch.visible = (batchShown[k]! += on ? 1 : -1) > 0;
  };
  const batchIds = new Map<string, Int32Array[]>();
  /**
   * Per batch, its instances' fade codes (lod-fade.ts: a texel each, read by the batch's
   * fading twin), how many of them fade, and its own material.
   */
  const batchFades: Array<{
    ids: { value: THREE.DataTexture };
    fading: number;
    main: THREE.Material;
    /** Whether any model in it cross-fades (FADE_CLASSES): only then has it a twin. */
    fades: boolean;
  }> = [];
  /** A batched instance's fade code, and its pin (`pin` at `from`) when it fades. */
  const setBatchCode = (
    k: number,
    at: number,
    code: number,
    pin: Float32Array | null = null,
    from = 0,
  ) => {
    const f = batchFades[k]!;
    const data = f.ids.value.image.data as Float32Array;
    const old = data[at * 8]!;
    const moved =
      code !== 0 &&
      pin !== null &&
      (data[at * 8 + 4] !== pin[from] ||
        data[at * 8 + 5] !== pin[from + 1] ||
        data[at * 8 + 6] !== pin[from + 2] ||
        data[at * 8 + 7] !== pin[from + 3]);
    if (old === code && !moved) return;
    data[at * 8] = code;
    if (moved) {
      // (Copied in place: no view of the pin made for it.)
      data[at * 8 + 4] = pin![from]!;
      data[at * 8 + 5] = pin![from + 1]!;
      data[at * 8 + 6] = pin![from + 2]!;
      data[at * 8 + 7] = pin![from + 3]!;
    }
    f.ids.value.needsUpdate = true;
    f.fading += (code !== 0 ? 1 : 0) - (old !== 0 ? 1 : 0);
  };
  /** Each batch drawn with its fading twin while any instance in it fades, else its own. */
  const syncBatches = () => {
    for (let k = 0; k < batches.length; k++) {
      const f = batchFades[k]!;
      const want = f.fading > 0 ? twins.variant(f.main, f.ids) : f.main;
      if (batches[k]!.material !== want) batches[k]!.material = want;
    }
  };
  const batchFarLods = () => {
    if (stopped) return;
    const members: Array<{ lod: LodMeshes; state: ModelState }> = [];
    for (const state of states.values())
      state.lods.forEach((lod, level) => {
        if (
          level > 0 &&
          lod &&
          lod !== "loading" &&
          lod.meshes.length === 1 &&
          byModel.get(state.id)!.length <= BATCH_MAX_PLACEMENTS
        )
          members.push({ lod, state });
      });
    const built = buildBatches(
      members.map(({ lod, state }) => ({
        mesh: lod.meshes[0]!,
        local: lod.local[0]!,
        placements: byModel.get(state.id)!.length,
        model: state.id,
      })),
      [facades, farFacades],
    );
    for (const b of built) {
      const k = batches.length;
      batches.push(b.mesh);
      batchShown.push(0);
      b.mesh.visible = false;
      batchFades.push({
        ids: { value: fadeTexture(b.mesh.maxInstanceCount) },
        fading: 0,
        main: b.mesh.material as THREE.Material,
        fades: b.members.some((i) => members[i]!.state.fades),
      });
      root.add(b.mesh);
      for (const i of b.members) {
        const { lod, state } = members[i]!;
        lod.batched = { batch: k, geometry: b.geometry[i]! };
        // (What a pass selected for the instanced copy is not in the batch: the next pass,
        // `dirty` below, selects it again; until then a cut has nothing of this LOD to show.)
        lod.count = lod.seen = 0;
        // The instanced copy is no longer drawn: free it (the batch holds its own copy).
        const im = lod.meshes[0]!;
        root.remove(im);
        im.geometry.dispose();
        materialShare.release(lod.main[0] ?? (im.material as THREE.Material));
        im.dispose();
        lod.meshes = [];
        lod.main = [];
        lod.fade = lod.fadeAt = null;
        let ids = batchIds.get(state.id);
        if (!ids) batchIds.set(state.id, (ids = []));
        if (!ids[k]) ids[k] = new Int32Array(byModel.get(state.id)!.length).fill(-1);
      }
    }
    dirty = true;
  };
  const ready = Promise.all(
    [...states.values()].flatMap((s) =>
      preload === true
        ? s.lods.map((_, level) => load(s, level))
        : preload === "far"
          ? s.lods.flatMap((_, level) => (level > 0 || s.lods.length === 1 ? [load(s, level)] : []))
          : [load(s, s.lods.length - 1)],
    ),
  ).then(() => {
    if (stopped) return;
    // Every building beyond its far ring, as one mesh (the far LODs are all in by now).
    farBuildings = createFarBuildings(placements, (id) => farShapes.get(id), weather);
    // What a pass already draws keeps its proxy folded from the first frame.
    for (let i = 0; i < placements.length; i++)
      farBuildings.setDrawn(i, states.get(placements[i]!.model)!.level[slot[i]!]! >= 0);
    root.add(farBuildings.mesh);
    if (preload) batchFarLods();
    dirty = true;
  });
  const stream: PropsControls["stream"] = async (renderer, camera, scene) => {
    await ready;
    if (stopped) return;
    startStream({ renderer, camera, scene });
    const left = [...states.values()].filter((s) => s.lods.length > 1);
    /** The distance² from the camera (the last pass's) to a model's nearest placement. */
    const nearest = (s: ModelState) => {
      const x = Number.isFinite(last.x) ? last.x : 0,
        z = Number.isFinite(last.z) ? last.z : 0;
      let d = Infinity;
      for (const p of byModel.get(s.id)!) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
      return d;
    };
    let order: ModelState[] = [];
    let sortedAt = -Infinity;
    const next = () => {
      // Re-sorted every 2 s as the plane flies on.
      if (performance.now() - sortedAt > 2000) {
        order = left
          .filter((s) => !s.lods[0])
          .map((s) => [nearest(s), s] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, s]) => s);
        sortedAt = performance.now();
      }
      while (order.length && order[0]!.lods[0]) order.shift();
      return order.shift() ?? null;
    };
    const worker = async () => {
      for (let s = next(); s && !stopped; s = next()) await load(s, 0).catch(() => {});
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    // (A LOD asked for by the view meanwhile is still on its way: wait for those too.)
    while (!stopped && left.some((s) => s.lods[0] === "loading"))
      await new Promise((r) => setTimeout(r, 250));
    dirty = true;
  };
  /** Where the last pass started (the camera then). */
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let dirty = true;
  /** How far the pass in progress is "in the air": 0 on foot to 1 (AIR_VIEW; AIR_FLAT). */
  let air = 0,
    airFlat = 0;
  /** In the air since it last stood on the ground (see `airHold`). */
  let airborne = false;
  /** Which way each air view is going (-1 down, 1 up): AIR_VIEW's, AIR_FLAT's. */
  const airWay = [-1, -1];
  const airTrend = (way: number[], k: number, was: number, now: number) => {
    if (now <= 0 || now >= 1) {
      way[k] = now <= 0 ? 1 : -1;
      return now;
    }
    if ((now - was) * way[k]! >= 0) return now;
    if (Math.abs(now - was) < AIR_TURN) return was;
    way[k] = -way[k]!;
    return now;
  };
  const cam = new THREE.Vector3();
  let instances = 0;
  /**
   * Of what a pass selects, only what can be in view is drawn: the view guard (view-guard.ts).
   * Until it is first stood (the first `update`) it holds everything.
   */
  const guard = createViewGuard();
  /** Each placement's matrix, composed once (placements never move): 16 floats each. */
  const placedMatrices = new Map<string, Float32Array>();
  for (const [id, list] of byModel) {
    const arr = new Float32Array(list.length * 16);
    list.forEach((p, i) => {
      rotation.setFromAxisAngle(up, (p.turn * Math.PI) / 2);
      matrix.compose(position.set(p.x, p.y, p.z), rotation, unit).toArray(arr, i * 16);
    });
    placedMatrices.set(id, arr);
  }
  /**
   * The reselect pass in progress: models in `order` from `cursor` (-1: none), from `pass`.
   * What is seen from furthest goes first (landmarks and buildings, then structures, then
   * props, furniture last): a pass is spread over frames, and while you fall the houses below
   * should catch up before the garden chairs.
   */
  const order = [...states.values()].sort((a, b) => b.base[2] - a.base[2]).map((s) => s.id);
  let cursor = -1,
    passInstances = 0,
    /** The pass in progress changes everything at once (a jump, a capture): no fades. */
    passInstant = true;
  const pass = new THREE.Vector3();
  /** Placements gone for the match (setGone), and whether there are any. */
  const gone = new Uint8Array(placements.length);
  let anyGone = false;
  /** The models with a fade in progress (selected again once it has ended: `update`). */
  const fadingModels = new Set<ModelState>();
  let passed = false;
  /** The camera's velocity between the last two passes (m/s), and where it heads (WARM_LEAD). */
  const velocity = new THREE.Vector3(),
    ahead = new THREE.Vector3();
  let passAt = 0;
  const startPass = (instant = false) => {
    // How fast the camera moves, from pass to pass (a jump is not a motion: none).
    const at = performance.now();
    if (passed && !instant && at > passAt)
      velocity
        .subVectors(cam, pass)
        .divideScalar((at - passAt) / 1000)
        .clampLength(0, 120);
    else velocity.set(0, 0, 0);
    passAt = at;
    ahead.copy(cam).addScaledVector(velocity, warmLead);
    passed = true;
    pass.copy(cam);
    last.copy(cam);
    const up = ground ? cam.y - ground(cam.x, cam.z) : 0;
    const eased = (from: number, full: number) =>
      Math.min(1, Math.max(0, (up - from) / (full - from)));
    // The air view keeps its direction. The height is over the ground straight below, and
    // that ground rolls: gliding over a 40 m hill and the dip behind it moved the houses'
    // middle ring 100 m in and out again, and every house in that band went far, middle, far
    // (flight audit 2026-11-23: 17 such flips in a minute's glide to Northstar). Going down it
    // only falls, going up it only rises; it turns round once the height has come back by
    // `AIR_TURN` of the band (and at both ends it is what the height says).
    air = airTrend(airWay, 0, air, eased(AIR_VIEW.from, AIR_VIEW.full));
    if (up >= AIR_VIEW.from) airborne = true;
    else if (up < AIR_LANDED) airborne = false;
    airFlat = airTrend(airWay, 1, airFlat, eased(AIR_FLAT.from, AIR_FLAT.full));
    dirty = false;
    cursor = 0;
    passInstances = 0;
  };
  /**
   * Select model `id`'s LODs from the pass's origin. `instant`: every change at once, no fade
   * (a jump, a still capture, the first pass).
   */
  /**
   * The model `selectModel` is selecting, for its helpers below (set as it starts; it is never
   * re-entered: a LOD it asks for loads after an await). The helpers are made once, not on every
   * call (memory and garbage collection audit, 2026-12-09: three closures with their context a
   * call, an array of two holds and a view of the pin for each fading instance made this pass
   * the largest source of the client's garbage in flight, 360 kB a frame in the headless
   * profile).
   */
  let selState!: ModelState;
  let selIds: Int32Array[] | undefined;
  let selMats!: Float32Array;
  /** Hide placement i in every batch except `keep` and `also`. */
  const hideBatched = (i: number, keep = -1, also = -1) => {
    const ids = selIds;
    if (!ids) return;
    for (let k = 0; k < ids.length; k++) {
      const slot = ids[k];
      if (k !== keep && k !== also && slot && slot[i]! >= 0) {
        showBatched(k, slot[i]!, false);
        setBatchCode(k, slot[i]!, 0);
      }
    }
  };
  /** The LOD loaded for `level` (the next coarser one meanwhile), or null. */
  const drawable = (level: number) => {
    const state = selState;
    if (level < 0) return null;
    if (!state.lods[level]) void load(state, level);
    while (
      level < state.lods.length &&
      (!state.lods[level] ||
        state.lods[level] === "loading" ||
        (state.lods[level] as LodMeshes).compiling)
    )
      level++;
    const lod = state.lods[level];
    return lod && lod !== "loading" ? lod : null;
  };
  /** Draw placement i in `lod`, its instance carrying fade `code` (0: whole). */
  const put = (lod: LodMeshes, i: number, p: Placement, code: number) => {
    // Drawn if the view guard holds it (view-guard.ts), which `cut` keeps true as the view
    // turns. (Its proxy stays folded and its textures are warmed either way: a placement
    // behind the player is as selected as one ahead.)
    const seen = guard.has(p.x, p.y, p.z, lod.reach);
    lod.inside[lod.count] = seen ? 1 : 0;
    lod.codes[lod.count] = code;
    lod.members[lod.count++] = i;
    passInstances++;
    if (seen) lod.seen++;
    const mats = selMats;
    if (lod.batched) {
      const { batch: k, geometry } = lod.batched;
      const batch = batches[k]!,
        slot = selIds![k]!;
      if (slot[i]! < 0) {
        slot[i] = batch.addInstance(geometry);
        batch.setMatrixAt(slot[i]!, matrixFromFloats(matrix, mats, i * 16));
        // (A new instance is shown.)
        batch.visible = ++batchShown[k]! > 0;
        if (!seen) showBatched(k, slot[i]!, false);
      } else {
        if (batch.getGeometryIdAt(slot[i]!) !== geometry) batch.setGeometryIdAt(slot[i]!, geometry);
        showBatched(k, slot[i]!, seen);
      }
      setBatchCode(k, slot[i]!, code, selState.pin, i * 4);
      return;
    }
    if (!seen) return;
    const b = lod.bounds;
    if (p.x < b[0]!) b[0] = p.x;
    if (p.y < b[1]!) b[1] = p.y;
    if (p.z < b[2]!) b[2] = p.z;
    if (p.x > b[3]!) b[3] = p.x;
    if (p.y > b[4]!) b[4] = p.y;
    if (p.z > b[5]!) b[5] = p.z;
    if (lod.fade && lod.meshes.length) {
      const at = lod.meshes[0]!.count;
      lod.fade.array[at] = code;
      if (code) {
        lod.fading++;
        // (Its pin's four numbers copied in place: no view made for them.)
        const pin = selState.pin,
          to = lod.fadeAt!.array;
        to[at * 4] = pin[i * 4]!;
        to[at * 4 + 1] = pin[i * 4 + 1]!;
        to[at * 4 + 2] = pin[i * 4 + 2]!;
        to[at * 4 + 3] = pin[i * 4 + 3]!;
      }
    }
    // (Typed copies, matrix-floats.ts: three's fromArray and setMatrixAt box every number.)
    matrixFromFloats(matrix, mats, i * 16);
    for (let k = 0; k < lod.meshes.length; k++) {
      const m = lod.meshes[k]!;
      setInstanceMatrix(m, m.count++, placed.multiplyMatrices(matrix, lod.local[k]!));
    }
  };
  const selectModel = (id: string, instant = false) => {
    const state = states.get(id)!;
    for (let l = 0; l < state.lods.length; l++) {
      const lod = state.lods[l];
      if (lod && lod !== "loading") {
        lod.count = lod.seen = lod.fading = 0;
        lod.bounds.fill(Infinity, 0, 3).fill(-Infinity, 3);
        for (let k = 0; k < lod.meshes.length; k++) lod.meshes[k]!.count = 0;
      }
    }
    selState = state;
    selIds = batchIds.get(id);
    const list = byModel.get(id)!;
    selMats = placedMatrices.get(id)!;
    const anchor = anchors.get(id);
    // The placements' numbers, for their proxies (far-buildings.ts): shown exactly while this
    // pass draws no LOD of them.
    const proxied = farBuildings && FAR_CLASSES.has(state.cls) ? indexOf.get(id)! : null;
    const mid = state.airFar
      ? state.ring[1] - airFlat * Math.max(0, state.ring[1] - AIR_FLAT.mid)
      : air && AIR_CLASSES.has(state.cls)
        ? Math.min(state.ring[2], state.ring[1] * (1 + air * (AIR_VIEW.reach - 1)))
        : state.ring[1];
    const r0 = state.ring[0] ** 2,
      r1 = mid ** 2,
      r2 = state.ring[2] ** 2;
    // Past a ring by less than the margin: the nearer LOD it had stays (never past the far ring).
    // (In the air a house keeps the middle LOD it has out to the air view's full reach, however
    // far down the canopy is: only what comes nearer is taken in at the ring as it shrinks with
    // the height. Both by the shrinking ring, a house ahead went middle, far and middle again
    // on the way down, and over rising ground the ring overtook houses it had just taken in:
    // 48 there-and-back changes in two 70 s glides, flight audit 2026-11-23. On the ground, as
    // before: "in the air" from AIR_VIEW.from up until AIR_LANDED over the ground, so a ridge
    // crossed at 80 m does not drop every house beyond 650 m and bring it back behind it.)
    const airHold =
      airborne && AIR_CLASSES.has(state.cls)
        ? Math.min(state.ring[2], state.ring[1] * AIR_VIEW.reach) ** 2
        : r1;
    const hold0 = Math.min(r2, r0 * LOD_HYSTERESIS ** 2),
      hold1 = Math.min(r2, Math.max(r1, airHold) * LOD_HYSTERESIS ** 2);
    const farHold = FAR_CLASSES.has(state.cls) ? r2 * FAR_HYSTERESIS ** 2 : r2;
    const chosen = state.level;
    const { from, since } = state;
    const now = fadeClock.value,
      span = LOD_FADE.seconds;
    let fadeEnd = 0;
    const w0 = (state.ring[0] * WARM_AHEAD) ** 2,
      w1 = (mid * WARM_AHEAD) ** 2;
    const numbers = anyGone ? indexOf.get(id)! : null;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (numbers && gone[numbers[i]!]) {
        if (chosen[i] !== -1) lodChanges++;
        chosen[i] = from[i] = -1;
        since[i] = -Infinity;
        hideBatched(i);
        if (proxied) farBuildings!.setDrawn(proxied[i]!, false);
        continue;
      }
      const dx = p.x - pass.x,
        dy = p.y - pass.y,
        dz = p.z - pass.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      // Past the near ring a stacked building goes by its stack's middle (`anchors`).
      let a2 = d2;
      if (anchor) {
        const ax = anchor[i * 3]! - pass.x,
          ay = anchor[i * 3 + 1]! - pass.y,
          az = anchor[i * 3 + 2]! - pass.z;
        a2 = ax * ax + ay * ay + az * az;
      }
      // In the air the near ring too goes by the stack's middle: by its own distance every
      // storey of a tower took its detailed LOD at its own moment, the top first (60 m nearer a
      // parachute than the foot), so the storeys' detailed colours ran down the tower like a
      // waterfall as the canopy came down (owner, 2026-11-24: "the downtown late color rending
      // is still to late, i tried parachute there and it do still waterfall with painting the
      // apartments color"). On the ground too, since 2026-11-25 (owner, Skyline Residences:
      // "sky line buildings still display the color of the outside and inside to late so when
      // player getting close its like a water-effect falling down and paints"): walking in,
      // the foot crossed the near ring first and the detail climbed the tower storey by storey
      // over seconds. A tower now takes its near LOD whole, by its middle; standing at its foot
      // that middle is within the ring anyway, so the storey you stand by stays detailed.
      const n2 = anchor ? a2 : d2;
      let level = n2 <= r0 ? 0 : a2 <= r1 ? 1 : a2 <= r2 ? 2 : -1;
      if (level === 2 && state.cls === "undergrowth" && d2 > THIN.from ** 2) {
        const f = (Math.sqrt(d2) - THIN.from) / (state.ring[2] - THIN.from);
        if ((i * 0.6180339887) % 1 > 1 - (1 - THIN.keep) * Math.min(1, f)) level = -1;
      }
      const was = chosen[i]!;
      if (was >= 0 && was < 2 && level > was && (was === 0 ? n2 <= hold0 : a2 <= hold1))
        level = was;
      else if (was === 2 && level < 0 && a2 <= farHold) level = 2;
      if (level !== was) {
        lodChanges++;
        // A change cross-fades (lod-fade.ts) from the LOD drawn until now, or from nothing.
        if (!state.fades || !fadesLive || instant || (!state.fadeEdges && (was < 0 || level < 0))) {
          from[i] = -1;
          since[i] = -Infinity;
        } else if (now < since[i]! + span && level === from[i]) {
          // Back to the LOD it was leaving: from where that fade had got to.
          from[i] = was;
          since[i] = now - (span - (now - since[i]!));
        } else {
          from[i] = was;
          since[i] = now;
          // Its pattern pinned where it is nearest the eye now (lod-fade.ts pinFade).
          if (pinned) pinFade(state.pin, i * 4, pass, p, state.box);
        }
      }
      chosen[i] = level;
      // Approaching a nearer LOD: its textures go up ahead of it (from here, and from where
      // the camera is headed: WARM_LEAD).
      if (level !== 0) {
        const hx = (anchor ? anchor[i * 3]! : p.x) - ahead.x,
          hy = (anchor ? anchor[i * 3 + 1]! : p.y) - ahead.y,
          hz = (anchor ? anchor[i * 3 + 2]! : p.z) - ahead.z;
        const h2 = Math.min(n2, hx * hx + hy * hy + hz * hz);
        if (Math.min(d2, h2) <= w1) {
          const near = state.lods[h2 <= w0 ? 0 : 1];
          if (near && near !== "loading") queueWarm(near);
        }
      }
      // A fade over: the old LOD is not drawn again, and the new one is drawn whole.
      if (since[i]! > -Infinity && now >= since[i]! + span) {
        if (from[i]! >= 0) lodChanges++;
        from[i] = -1;
        since[i] = -Infinity;
      }
      // Ask for the right LOD; draw the best one available meanwhile (never nothing).
      const lodIn = drawable(level);
      let lodOut = from[i]! >= 0 ? drawable(from[i]!) : null;
      let code = 0;
      if (since[i]! > -Infinity) {
        // (Nothing to fade from but itself, or the two in one batch with one instance each.)
        if (
          lodOut === lodIn ||
          (lodOut?.batched && lodIn?.batched && lodOut.batched.batch === lodIn.batched.batch)
        )
          lodOut = null;
        else if (lodOut || from[i]! < 0) code = fadeCode(since[i]!, true);
        if (code) fadeEnd = Math.max(fadeEnd, since[i]! + span);
      }
      if (!lodIn && !lodOut) {
        hideBatched(i);
        if (proxied) farBuildings!.setDrawn(proxied[i]!, false);
        continue;
      }
      if (proxied) farBuildings!.setDrawn(proxied[i]!, true);
      hideBatched(i, lodIn?.batched?.batch ?? -1, lodOut?.batched?.batch ?? -1);
      if (lodIn) put(lodIn, i, p, code);
      if (lodOut) put(lodOut, i, p, -code);
    }
    state.fadeEnd = fadeEnd;
    if (fadeEnd) fadingModels.add(state);
    else fadingModels.delete(state);
    for (let l = 0; l < state.lods.length; l++) {
      const lod = state.lods[l];
      if (lod && lod !== "loading") {
        fitSphere(lod);
        for (let k = 0; k < lod.meshes.length; k++) {
          const m = lod.meshes[k]!;
          m.visible = m.count > 0;
          uploadFirst(m.instanceMatrix, m.count * 16);
          // (Its fading twin while any instance it draws fades: lod-fade.ts.)
          m.material = lod.fading ? twins.variant(lod.main[k]!) : lod.main[k]!;
        }
        if (lod.fade && lod.meshes.length) {
          uploadFirst(lod.fade, lod.meshes[0]!.count);
          // (The pins only while something fades: read for a fading instance alone.)
          if (lod.fading && lod.fadeAt) uploadFirst(lod.fadeAt, lod.meshes[0]!.count * 4);
        }
      }
    }
    if (selIds) syncBatches();
  };
  /**
   * One sphere round what a LOD draws now. A model's instances stand in a ring round the
   * camera, and of that ring the view guard holds the part the view can take in; the many
   * models placed in one spot (a fitted-out store, the arena's rooms, a tower's furniture, a
   * yard of wrecks) are skipped whole, draw call and vertices, while that spot is out of view.
   */
  const fitSphere = (lod: LodMeshes) => {
    const b = lod.bounds;
    const radius =
      b[0]! <= b[3]! ? Math.hypot(b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!) / 2 + lod.reach : -1;
    for (const m of lod.meshes) {
      const sphere = m.boundingSphere!;
      sphere.radius = radius;
      if (radius >= 0)
        sphere.center.set((b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2);
    }
  };
  /** LODs whose instances a standing of the guard changed, in all. */
  let cuts = 0;
  /**
   * The view guard was stood again (view-guard.ts): of what the passes selected, each LOD now
   * draws what the new guard holds. Its instances keep the pass's order (what is drawn is what
   * the pass would have written had the guard stood so then), and a LOD whose every member
   * stays on its side of the guard is not touched: nothing written, nothing sent to the GPU.
   */
  const cut = () => {
    for (const state of states.values()) {
      let list: Placement[] | null = null;
      for (const lod of state.lods) {
        if (!lod || lod === "loading" || !lod.count) continue;
        list ??= byModel.get(state.id)!;
        const { members, inside, reach, bounds: b } = lod;
        // The first member that changes sides, and how many are drawn before it.
        let first = -1,
          kept = 0;
        for (let s = 0; s < lod.count; s++) {
          const p = list[members[s]!]!;
          const now = guard.has(p.x, p.y, p.z, reach) ? 1 : 0;
          if (now !== inside[s]) {
            if (first < 0) first = s;
            inside[s] = now;
          } else if (first < 0) kept += now;
        }
        if (first < 0) continue;
        cuts++;
        if (lod.batched) {
          const slot = batchIds.get(state.id)![lod.batched.batch]!;
          let n = kept;
          for (let s = first; s < lod.count; s++) {
            showBatched(lod.batched.batch, slot[members[s]!]!, inside[s] === 1);
            n += inside[s]!;
          }
          lod.seen = n;
          continue;
        }
        const mats = placedMatrices.get(state.id)!;
        const { codes, fade, fadeAt } = lod;
        const pin = state.pin;
        let n = kept;
        for (let s = first; s < lod.count; s++) {
          if (!inside[s]) continue;
          matrixFromFloats(matrix, mats, members[s]! * 16);
          for (let k = 0; k < lod.meshes.length; k++)
            setInstanceMatrix(lod.meshes[k]!, n, placed.multiplyMatrices(matrix, lod.local[k]!));
          if (fade) fade.array[n] = codes[s]!;
          if (fadeAt && codes[s]) {
            // (The pin's four numbers copied in place: no view made for them.)
            const from = members[s]! * 4,
              to = fadeAt.array;
            to[n * 4] = pin[from]!;
            to[n * 4 + 1] = pin[from + 1]!;
            to[n * 4 + 2] = pin[from + 2]!;
            to[n * 4 + 3] = pin[from + 3]!;
          }
          n++;
        }
        lod.seen = n;
        if (fade) {
          lod.fading = 0;
          for (let s = 0; s < lod.count; s++) if (inside[s] && codes[s]) lod.fading++;
          if (n > kept) {
            fade.addUpdateRange(kept, n - kept);
            fade.needsUpdate = true;
            if (lod.fading && fadeAt) {
              fadeAt.addUpdateRange(kept * 4, (n - kept) * 4);
              fadeAt.needsUpdate = true;
            }
          }
          for (let k = 0; k < lod.meshes.length; k++)
            lod.meshes[k]!.material = lod.fading ? twins.variant(lod.main[k]!) : lod.main[k]!;
        }
        b.fill(Infinity, 0, 3).fill(-Infinity, 3);
        for (let s = 0; s < lod.count; s++) {
          if (!inside[s]) continue;
          const p = list[members[s]!]!;
          if (p.x < b[0]!) b[0] = p.x;
          if (p.y < b[1]!) b[1] = p.y;
          if (p.z < b[2]!) b[2] = p.z;
          if (p.x > b[3]!) b[3] = p.x;
          if (p.y > b[4]!) b[4] = p.y;
          if (p.z > b[5]!) b[5] = p.z;
        }
        fitSphere(lod);
        for (const m of lod.meshes) {
          m.count = n;
          m.visible = n > 0;
          if (n <= kept) continue;
          // From the first instance written again. (Added to what is still to be sent: a mesh
          // that was out of view since its reselect has not sent that yet.)
          const attribute = m.instanceMatrix;
          if (attribute.updateRanges.length > 6) {
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, n * 16);
          } else attribute.addUpdateRange(kept * 16, (n - kept) * 16);
          attribute.needsUpdate = true;
        }
      }
    }
  };

  return {
    root,
    ready,
    stream,
    levelOf(index) {
      const p = placements[index];
      const state = p && states.get(p.model);
      return state ? state.level[slot[index]!]! : -1;
    },
    proxyShown(index) {
      return farBuildings ? farBuildings.shown(index) : null;
    },
    setGone(index) {
      const p = placements[index];
      if (!p || gone[index]) return;
      gone[index] = 1;
      anyGone = true;
      if (passed) selectModel(p.model);
      else dirty = true;
    },
    lodChanges: () => lodChanges,
    nearDrawn(index) {
      const p = placements[index];
      const state = p && states.get(p.model);
      if (!state) return false;
      // (Or fading out of it.)
      const k = slot[index]!;
      if (state.level[k] !== 0 && state.from[k] !== 0) return false;
      const near = state.lods[0];
      return !!near && near !== "loading";
    },
    fadingFrom(index) {
      const p = placements[index];
      const state = p && states.get(p.model);
      return state ? state.from[slot[index]!]! : -1;
    },
    closeDrawn(index) {
      const p = placements[index];
      const state = p && states.get(p.model);
      if (!state) return false;
      const k = slot[index]!;
      const level = state.level[k]!,
        from = state.from[k]!;
      return level === 0 || level === 1 || from === 0 || from === 1;
    },
    paneFade(index, close) {
      const p = placements[index];
      const state = p && states.get(p.model);
      if (!state) return 0;
      const k = slot[index]!;
      const since = state.since[k]!,
        level = state.level[k]!,
        from = state.from[k]!;
      if (!(since > -Infinity) || from < 0) return 0;
      const now = close ? level === 0 || level === 1 : level === 0;
      const was = close ? from === 0 || from === 1 : from === 0;
      return now === was ? 0 : fadeCode(since, now);
    },
    fadePin(index, out, at) {
      const p = placements[index];
      const state = p && states.get(p.model);
      if (!state) out.fill(0, at, at + 4);
      else out.set(state.pin.subarray(slot[index]! * 4, slot[index]! * 4 + 4), at);
    },
    fadeClock,
    compileFades(renderer, camera, scene) {
      // Every draw that can fade, on its fading twin for the compile (then back): no shader is
      // compiled mid-match the first time a building fades.
      const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
      for (const state of states.values())
        for (const lod of state.lods) {
          if (!lod || lod === "loading" || !lod.fade) continue;
          lod.meshes.forEach((m, k) => {
            swapped.push([m, m.material]);
            m.material = twins.variant(lod.main[k]!);
          });
        }
      batches.forEach((b, k) => {
        if (!batchFades[k]!.fades) return;
        swapped.push([b, b.material]);
        b.material = twins.variant(batchFades[k]!.main, batchFades[k]!.ids);
        // (Its texture of codes up now too, not the first time one of its instances fades.)
        if (typeof renderer.initTexture === "function")
          renderer.initTexture(batchFades[k]!.ids.value);
      });
      if (!swapped.length) return Promise.resolve();
      const compiled = renderer.compileAsync(root, camera, scene);
      for (const [m, material] of swapped) m.material = material;
      // (Until they are, every change is at once, as it was: a twin first used before it is
      // compiled would stall that frame.)
      return compiled.then(() => {
        if (!stopped) fadesLive = true;
      });
    },
    setViewCut(on) {
      guard.enable(on);
    },
    setNearFirst(on) {
      nearFirst = on;
      for (const c of root.children)
        c.renderOrder = on ? ((c.userData["lod"] as number | undefined) ?? 3) : 0;
    },
    setDetailScale(k) {
      const scale = Math.max(0.5, Math.min(2, k));
      for (const st of states.values()) {
        if (st.fixed) continue;
        st.ring = scaleRing(st.base, scale);
      }
      dirty = true;
    },
    warm(renderer, budgetMs = 2) {
      const t0 = performance.now();
      while (warmQueue.length) {
        const t = warmQueue.shift()!;
        // (A texture whose image has not arrived yet is skipped: it uploads when drawn.)
        if (t.image || (t as THREE.DataTexture).isDataTexture) renderer.initTexture(t);
        if (performance.now() - t0 > budgetMs) break;
      }
    },
    update(camera, full = false) {
      fadeClock.value = (performance.now() - clockStart) / 1000;
      cam.setFromMatrixPosition(camera.matrixWorld);
      // The view has left the guard (a turn past its margin, a step back out of it, a wider
      // view): stood round the view as it is now, and everything selected cut to it, before
      // this frame is drawn.
      if (!guard.holds(camera)) {
        guard.set(camera);
        cut();
      }
      const t0 = performance.now();
      // Distances in all three directions: LODs are chosen by 3D distance, so falling or riding
      // a lift straight up or down changes them as much as walking does. (Until 2026-11-14 only
      // sideways movement counted: after a dive straight down, a town kept the LODs chosen from
      // 1 km up, bare far blocks and no fences or cars, until you drifted 8 m sideways.)
      if (cursor < 0) {
        if (dirty || cam.distanceTo(last) >= RESELECT) {
          // (A jump or a still capture changes everything at once: nothing to fade from.)
          passInstant = full || cam.distanceTo(last) > JUMP;
          startPass(passInstant);
        }
      } else if (full || cam.distanceTo(pass) > JUMP) {
        startPass(true); // a jump: start over from here, all at once
        full = true;
        passInstant = true;
      }
      // A pass walks every placement (33 k): spread over frames a model at a time, about
      // SLICE_MS a frame, so no single frame pays for all of it (2026-11-09: 4 ms median and
      // up to 46 ms in one frame every 8 m of movement before).
      if (cursor >= 0) {
        while (cursor < order.length) {
          selectModel(order[cursor++]!, passInstant);
          if (!full && performance.now() - t0 > SLICE_MS) break;
        }
        if (cursor >= order.length) {
          cursor = -1;
          instances = passInstances;
        }
      }
      // Between passes, the models whose fades have ended are selected again: the LOD faded
      // from is no longer drawn, and the one faded to draws whole, with the model's own
      // materials (lod-fade.ts). In the same slice of the frame.
      if (cursor < 0 && fadingModels.size)
        for (const state of fadingModels) {
          if (state.fadeEnd > fadeClock.value) continue;
          selectModel(state.id);
          if (performance.now() - t0 > SLICE_MS) break;
        }
    },
    stats() {
      let draws = 0,
        triangles = 0,
        fades = 0,
        fadeDraws = 0;
      const per: Array<[string, number]> = [];
      for (const state of states.values())
        state.lods.forEach((lod, level) => {
          if (!lod || lod === "loading") return;
          const n = lod.seen;
          if (n) draws += lod.meshes.length;
          triangles += n * lod.tris;
          if (n) per.push([`${state.id}.lod${level}`, n * lod.tris]);
          fades += lod.fading;
          if (lod.fading) fadeDraws += lod.meshes.length;
        });
      // A batch is one multi-draw call (WebGL multi-draw; three falls back to one per range).
      for (const b of batches) if (b.visible) draws++;
      batchFades.forEach((f) => {
        fades += f.fading;
        if (f.fading) fadeDraws++;
      });
      per.sort((a, b) => b[1] - a[1]);
      return {
        instances,
        draws,
        triangles,
        guardStood: guard.stood(),
        guardCuts: cuts,
        loadedFiles,
        farBuildings: farBuildings?.buildings ?? 0,
        farTriangles: farBuildings?.triangles ?? 0,
        fades,
        fadeDraws,
        top: Object.fromEntries(per.slice(0, 6)),
      };
    },
    dispose() {
      stopped = true;
      grain?.dispose();
      farBuildings?.dispose();
      batches.forEach((b, k) => {
        batchFades[k]!.main.dispose();
        batchFades[k]!.ids.value.dispose();
        b.dispose();
      });
      twins.dispose();
      for (const state of states.values())
        for (const lod of state.lods)
          if (lod && lod !== "loading")
            lod.meshes.forEach((m, k) => {
              m.geometry.dispose();
              // (Its own material, not the fading twin it may be drawing with: twins.dispose.)
              const own = lod.main[k] ?? m.material;
              const mats = Array.isArray(own) ? own : [own];
              for (const mat of mats) {
                // (The facade atlas is the caller's: island-scene.ts disposes it once.)
                for (const v of Object.values(mat))
                  if (v instanceof THREE.Texture && v !== facades && v !== farFacades) v.dispose();
                mat.dispose();
              }
              m.dispose();
            });
    },
  };
}
