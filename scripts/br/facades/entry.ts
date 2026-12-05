/**
 * Facade atlas bake (scripts/br/facades/bake.mjs drives this): every model in the layout
 * written by art/blender/br/build_facades.mjs, photographed from its five views into its
 * rectangles.
 *
 * A photograph, not a drawing (2026-11-30, owner: buildings "become painted … as the player
 * approaches"). The first bakes drew a building's file with stand-in materials: its glass a
 * flat dark grey, its rooms at a third of their colour, its panes as grey boxes, each number
 * matched by eye to what the game drew at the time. The game went on (rooms painted per house,
 * floors given finishes, dark window glass), the stand-ins did not, and a building's far LOD
 * and its near LOD came to be two different buildings: Downtown's towers dark grey from the
 * air and light with their rooms showing from the street.
 *
 * Here the near LOD is drawn by the game's own code (props-renderer.ts with everything it
 * applies to a near LOD: the rooms' paint, the floor finishes, the window frames; the breakable
 * panes by pane-renderer.ts), seen from far off through each of the five views, and that is
 * the picture. Whatever the near LOD looks like from outside, the picture has; when the near
 * look changes, the bake is run again and nothing needs retuning.
 *
 *  - Light: even, from everywhere (an ambient light of FACADE_LIGHT, taken out again), so the
 *    picture holds surface colour and the game lights the far wall it is put on. What does not
 *    follow the light (the sky in a pane, a room's glow) is in it as it reads beside a wall
 *    lit that much.
 *  - Blending in linear light on a float target, as the game's scene target does: glass over a
 *    room comes out as it does in a match.
 *  - COPIES placements of the model, averaged: a house's rooms are painted from where it
 *    stands, and the picture is every house of that model.
 *  - No weather: the paint and the wear are put on by the game, per placement, on the far LOD
 *    as on the near one.
 *  - Its glass apart: a second photograph in which only what is see-through shows (white, as
 *    see-through as it is, over everything else in black) gives each texel's share of glass,
 *    kept in the picture's alpha. The game draws that share as glass and the rest as wall
 *    (src/lib/fps/br/facade-glass.ts).
 *
 * `window.facades.shots` (art/blender/br/match_mid_lods.mjs): the same photographs with the
 * depth of what they show (the nearest surface, glass or not), for recolouring a middle LOD's
 * faces.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { drawGlassOnce } from "../../../src/lib/fps/blended-once";
import { FACADE_GLASS, FACADE_LIGHT } from "../../../src/lib/fps/br/facade-glass";
import type { Placement } from "../../../src/lib/fps/br/layout";
import { islandPanes } from "../../../src/lib/fps/br/panes";
import { createPaneRenderer } from "../../../src/lib/fps/br/pane-renderer";
import { createProps, RINGS, type ModelManifest } from "../../../src/lib/fps/br/props-renderer";

type View = { id: string; u: [number, number]; v: [number, number]; toward: [number, number] };
type Entry = ModelManifest["models"][string];
type Layout = {
  width: number;
  height: number;
  gutter: number;
  views: View[];
  models: Record<
    string,
    {
      file: string;
      min: number[];
      max: number[];
      rects: number[][];
      /** The far LOD's file (a far atlas' layout). */
      lod?: string;
      /** Written here: each view's mean colour (linear), for the far LOD's vertex colours, */
      means?: number[][];
      /** and its mean share of glass. */
      glass?: number[];
    }
  >;
};

const LIGHT = FACADE_LIGHT;
/**
 * What faces up, in the side views: the island's sun and sky put about this much on a floor, a
 * balcony or a ledge (0.50 from the sun at its 41°, 0.2 to 0.3 from the sky), where an upright
 * wall gets LIGHT or less. A side's picture is laid on an upright wall and lit as one, so what
 * faces up in it is photographed that much lighter than the wall beside it: a light from
 * straight overhead for the difference, which adds nothing to anything upright. (Not in the
 * view from above: a roof's picture is laid on a roof, and the game lights it as one. And not
 * for a middle LOD, whose faces are the building's own.)
 */
const LIGHT_UP = 0.7;
/** Placements of a model photographed and averaged. */
const COPIES = 8;
/** Samples a texel's side (the target is that much larger, and averaged down in linear light). */
const SS = 3;
/** Metres between the copies, and from a copy to the camera (far past every close-up effect). */
const STEP = 500;
const AWAY = 600;
/**
 * The blocks of storeys that go to their far LOD early from the air (manifest `air: "far"`: the
 * towers, the apartment and Bauhaus blocks, props-renderer.ts AIR_FLAT) are photographed from
 * as high as they are then seen: their sides from TILT above level, not head on. A tower is
 * glass from slab to slab, and what shows through it from a canopy is its rooms' floors, not
 * the walls behind them; from the air their near LODs are tan with their planks and carpets
 * where a head-on picture is the pale grey of their partitions. The picture is still laid on
 * the box's face (a point on that face is where it was); what stands behind or in front of the
 * face is where it shows from that height.
 */
const TILT = (25 * Math.PI) / 180;

// Every class draws its near LOD at any distance.
for (const k of Object.keys(RINGS)) RINGS[k] = [1e7, 1e7, 1e7];

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
let target: THREE.WebGLRenderTarget | null = null;
let half = new Uint16Array(0);
const targetFor = (w: number, h: number) => {
  if (!target || target.width < w || target.height < h) {
    target?.dispose();
    target = new THREE.WebGLRenderTarget(
      Math.max(w, target?.width ?? 0),
      Math.max(h, target?.height ?? 0),
      {
        type: THREE.HalfFloatType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
        depthBuffer: true,
      },
    );
  }
  if (half.length < w * h * 4) half = new Uint16Array(w * h * 4);
  return target;
};

const files = new Map<string, Promise<ArrayBuffer>>();
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
// As the island's loader (island-scene.ts), without its texture sharing and its low tier.
loader.loadAsync = async (path: string) => {
  let data = files.get(path);
  if (!data) files.set(path, (data = fetch(path).then((r) => r.arrayBuffer())));
  const gltf = await loader.parseAsync(
    (await data).slice(0),
    THREE.LoaderUtils.extractUrlBase(path),
  );
  drawGlassOnce(gltf.scene);
  return gltf;
};

/**
 * A material that draws white where it is see-through and black where it is not, in place of
 * its colour (its alpha, and so its blending, kept): what comes out is how much of each pixel
 * is glass.
 */
const shown = new WeakSet<THREE.Material>();
const showGlass = (material: THREE.Material) => {
  if (shown.has(material)) return;
  shown.add(material);
  const glass = material.transparent ? "1.0" : "0.0";
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, r) {
    compile.call(this, shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>\n  gl_FragColor = vec4( vec3( ${glass} ), gl_FragColor.a );`,
    );
  };
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|glass|${glass}`;
  };
  material.needsUpdate = true;
};
/**
 * Depth of the opaque surfaces: the window-space depth, linear under an orthographic camera.
 * One material a side, so a surface shows from where its own material shows it (a ceiling is
 * a sheet facing down: from above the game looks through it at the floor).
 */
const depthMaterials = new Map<THREE.Side, THREE.ShaderMaterial>();
const depthMaterial = (side: THREE.Side) => {
  let m = depthMaterials.get(side);
  if (!m)
    depthMaterials.set(
      side,
      (m = new THREE.ShaderMaterial({
        vertexShader: `#include <common>
    void main() {
      #include <begin_vertex>
      #include <project_vertex>
    }`,
        fragmentShader: `void main() { gl_FragColor = vec4( gl_FragCoord.z, 0.0, 0.0, 1.0 ); }`,
        side,
      })),
    );
  return m;
};

const axis = ([a, sign]: [number, number]) => new THREE.Vector3().setComponent(a, sign);

type Shot = {
  w: number;
  h: number;
  /** Linear surface colour (r, g, b a texel, rows from the top) of what covers it, */
  colour: Float32Array;
  /** how much of the texel the model covers (0…1), */
  cover: Float32Array;
  /** the share of that which is glass, */
  glass: Float32Array;
  /** and (asked for) how far along the view's axis its surface is (model space; NaN: none). */
  depth?: Float32Array;
};

/**
 * One model photographed: `sizes` [w, h] texels a view (0: skipped). The model's box
 * (`min`…`max`, model space) fills each picture exactly, as build_facades.mjs laid its
 * texture coordinates out.
 */
async function photograph(
  id: string,
  entry: Entry,
  min: number[],
  max: number[],
  views: View[],
  sizes: number[][],
  {
    depth: withDepth = false,
    tilt = 0,
    flat = false,
  }: {
    /** With the depth of what each texel shows. */
    depth?: boolean;
    /** The sides from this far above level (radians: TILT). */
    tilt?: number;
    /** For a far LOD's flat walls: what faces up in a side view lit as it is (LIGHT_UP). */
    flat?: boolean;
  } = {},
): Promise<Array<Shot | null>> {
  const placements: Placement[] = Array.from({ length: COPIES }, (_, k) => ({
    model: id,
    x: 1000 + k * STEP,
    y: 0,
    z: 1000 + k * 137,
    turn: 0,
    poi: "",
  }));
  const one: ModelManifest = { models: { [id]: { ...entry, lods: [entry.lods[0]!] } } };
  const near = new THREE.PerspectiveCamera();
  const still = new THREE.PerspectiveCamera();
  still.position.set(0, 1e5, 0);
  still.updateMatrixWorld();
  const stage = async () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI * LIGHT));
    const overhead = new THREE.DirectionalLight(0xffffff, Math.PI * (LIGHT_UP - LIGHT));
    overhead.position.set(0, 1, 0);
    scene.add(overhead, overhead.target);
    const props = createProps(placements, one, loader, { preload: true, detail: false });
    await props.ready;
    scene.add(props.root);
    props.update(still, true);
    const far = props.root.getObjectByName("br-far-buildings");
    if (far) far.visible = false;
    const panes = createPaneRenderer(scene, islandPanes(placements), null, null);
    panes.update(0);
    return { scene, props, panes, overhead };
  };
  const colour = await stage();
  const glass = await stage();
  glass.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) showGlass(m);
  });
  const size = [0, 1, 2].map((a) => Math.max(0.05, max[a]! - min[a]!));
  const centre = new THREE.Vector3(...[0, 1, 2].map((a) => (min[a]! + max[a]!) / 2));
  const camera = new THREE.OrthographicCamera();
  const shots = views.map((view, vi): Shot | null => {
    const [w, h] = sizes[vi] as [number, number];
    if (!w || !h) return null;
    const out: Shot = {
      w,
      h,
      colour: new Float32Array(w * h * 3),
      cover: new Float32Array(w * h),
      glass: new Float32Array(w * h),
      ...(withDepth ? { depth: new Float32Array(w * h).fill(NaN) } : {}),
    };
    const W = w * SS,
      H = h * SS;
    const rt = targetFor(W, H);
    // A side seen from `tilt` above level (the top view is as it was): the camera looks down at
    // the box's middle, and its frame is the box's face on that side, which then fills the
    // picture exactly as it does head on.
    const lean = view.toward[0] === 1 ? 0 : tilt;
    const cos = Math.cos(lean),
      sin = Math.sin(lean);
    const depth = size[view.toward[0]]!,
      height = size[view.v[0]]!;
    const deep = (depth / 2) * cos + (height / 2) * sin + 2;
    camera.left = -size[view.u[0]]! / 2;
    camera.right = size[view.u[0]]! / 2;
    camera.top = (height / 2) * cos - (depth / 2) * sin;
    camera.bottom = -(height / 2) * cos - (depth / 2) * sin;
    camera.near = AWAY - deep;
    camera.far = AWAY + deep;
    camera.updateProjectionMatrix();
    camera.up.copy(axis(view.v));
    const from = axis(view.toward).multiplyScalar(cos).addScaledVector(axis(view.v), sin);
    colour.overhead.visible = flat && view.toward[0] !== 1;
    /** Draw `scene` for copy `k` and read it back: the samples of row `y` from the top start at `(H - 1 - y) * W * 4`. */
    const draw = (scene: THREE.Scene, k: number) => {
      const p = placements[k]!;
      const at = centre.clone().add(new THREE.Vector3(p.x, p.y, p.z));
      // Its near LOD selected from 70 m out on this view's side, looking at it: the props
      // renderer draws nothing past its rings or outside the view it selected for (since
      // 2026-12-03 a selection from far above left the copies unselected: a blank atlas).
      near.fov = 100;
      near.near = 0.5;
      near.far = 2000;
      near.updateProjectionMatrix();
      near.position.copy(at).addScaledVector(from, 70);
      near.lookAt(at);
      near.updateMatrixWorld();
      (scene === colour.scene ? colour : glass).props.update(near, true);
      camera.position.copy(at).addScaledVector(from, AWAY);
      camera.lookAt(at);
      camera.updateMatrixWorld();
      renderer.setRenderTarget(rt);
      renderer.setViewport(0, 0, W, H);
      renderer.setScissor(0, 0, W, H);
      renderer.setScissorTest(true);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, half);
    };
    const f = THREE.DataUtils.fromHalfFloat;
    const sum = new Float32Array(w * h * 4);
    const glassSum = new Float32Array(w * h);
    for (let k = 0; k < COPIES; k++) {
      draw(colour.scene, k);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          for (let sy = 0; sy < SS; sy++) {
            let i = ((H - 1 - (y * SS + sy)) * W + x * SS) * 4;
            for (let sx = 0; sx < SS; sx++, i += 4) {
              sum[o] += f(half[i]!);
              sum[o + 1] += f(half[i + 1]!);
              sum[o + 2] += f(half[i + 2]!);
              sum[o + 3] += f(half[i + 3]!);
            }
          }
        }
      draw(glass.scene, k);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let sy = 0; sy < SS; sy++) {
            let i = ((H - 1 - (y * SS + sy)) * W + x * SS) * 4;
            for (let sx = 0; sx < SS; sx++, i += 4) glassSum[y * w + x] += f(half[i]!);
          }
    }
    const n = COPIES * SS * SS;
    for (let t = 0; t < w * h; t++) {
      const a = sum[t * 4 + 3]! / n;
      out.cover[t] = Math.min(1, a);
      if (a <= 1e-4) continue;
      // (The target holds colour × cover, lit LIGHT: the colour of what covers the texel.)
      for (let c = 0; c < 3; c++)
        out.colour[t * 3 + c] = Math.min(1, Math.max(0, sum[t * 4 + c]! / n / a / LIGHT));
      out.glass[t] = Math.min(1, Math.max(0, glassSum[t]! / n / a));
    }
    if (out.depth) {
      // The first copy's surfaces, its glass with them: the nearest thing the picture shows.
      const own = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
      colour.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible) return;
        const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (!m) return;
        own.set(mesh, mesh.material);
        mesh.material = depthMaterial(m.side);
      });
      draw(colour.scene, 0);
      for (const [mesh, m] of own) mesh.material = m;
      const mid = (min[view.toward[0]]! + max[view.toward[0]]!) / 2;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          // The nearest of the texel's samples that hit anything.
          let z = Infinity;
          for (let sy = 0; sy < SS; sy++) {
            let i = ((H - 1 - (y * SS + sy)) * W + x * SS) * 4;
            for (let sx = 0; sx < SS; sx++, i += 4)
              if (f(half[i + 3]!) > 0.5) z = Math.min(z, f(half[i]!));
          }
          if (z === Infinity) continue;
          const dist = camera.near + z * (camera.far - camera.near);
          out.depth[y * w + x] = mid + view.toward[1] * (AWAY - dist);
        }
    }
    return out;
  });
  renderer.setRenderTarget(null);
  for (const s of [colour, glass]) {
    s.panes.dispose();
    s.props.dispose();
  }
  return shots;
}

const srgb = (v: number) =>
  Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const linear = (b: number) =>
  b <= 0.04045 * 255 ? b / 255 / 12.92 : ((b / 255 + 0.055) / 1.055) ** 2.4;
const glassByte = (g: number) =>
  Math.round(FACADE_GLASS.none + g * (FACADE_GLASS.all - FACADE_GLASS.none));

let atlas = new Uint8Array(0);

async function bake(layout: Layout, manifest: ModelManifest) {
  const W = layout.width,
    H = layout.height,
    G = layout.gutter;
  atlas = new Uint8Array(W * H * 4);
  // (Nothing drawn: mid grey, no glass.)
  for (let i = 0; i < W * H; i++) atlas.set([128, 128, 128, FACADE_GLASS.none], i * 4);
  const means: Record<string, number[][]> = {};
  const glass: Record<string, number[]> = {};
  for (const [id, m] of Object.entries(layout.models)) {
    const entry = manifest.models[id];
    if (!entry) throw new Error(`${id}: not in the manifest`);
    const sizes = m.rects.map(([, , rw, rh]) => [rw! - 2 * G, rh! - 2 * G]);
    // (A far LOD's picture alone: a middle LOD has the balconies, ledges and slopes themselves,
    // and the game lights each as it faces.)
    const shots = await photograph(id, entry, m.min, m.max, layout.views, sizes, {
      tilt: m.lod && entry.air === "far" ? TILT : 0,
      flat: !!m.lod,
    });
    means[id] = [];
    glass[id] = [];
    shots.forEach((shot, vi) => {
      const [rx, ry, rw, rh] = m.rects[vi] as [number, number, number, number];
      const d = new Uint8Array(rw * rh * 4);
      const filled = new Uint8Array(rw * rh);
      for (let y = 0; shot && y < shot.h; y++)
        for (let x = 0; x < shot.w; x++) {
          const t = y * shot.w + x;
          if (shot.cover[t]! < 0.5) continue;
          const i = (y + G) * rw + x + G;
          filled[i] = 1;
          for (let c = 0; c < 3; c++) d[i * 4 + c] = srgb(shot.colour[t * 3 + c]!);
          d[i * 4 + 3] = glassByte(shot.glass[t]!);
        }
      const mean = dilate(d, filled, rw, rh, Math.max(8, G));
      means[id]![vi] = mean.slice(0, 3);
      glass[id]![vi] = mean[3]!;
      for (let y = 0; y < rh; y++)
        atlas.set(d.subarray(y * rw * 4, (y + 1) * rw * 4), ((ry + y) * W + rx) * 4);
    });
    (window as unknown as { facadeProgress: string }).facadeProgress = id;
  }
  return { means, glass, bytes: atlas.length };
}

/**
 * Make a rectangle whole: empty texels take the mean of their filled neighbours, pass after
 * pass, so the model's edge colours (and glass) run into the gutter (and under a silhouette
 * that pokes a little outside the near model); what is still empty takes the rectangle's mean.
 * Returns the mean of what the model covered: its colour in linear light (what the view
 * averages to when it is a pixel across) and its share of glass.
 */
function dilate(d: Uint8Array, filled: Uint8Array, w: number, h: number, passes = 8) {
  let n = 0;
  const mean = [0, 0, 0, 0],
    light = [0, 0, 0];
  for (let i = 0; i < w * h; i++)
    if (filled[i]) {
      n++;
      for (let c = 0; c < 4; c++) mean[c]! += d[i * 4 + c]!;
      for (let c = 0; c < 3; c++) light[c]! += linear(d[i * 4 + c]!);
    }
  for (let c = 0; c < 4; c++) mean[c] = n ? mean[c]! / n : c < 3 ? 128 : FACADE_GLASS.none;
  for (let c = 0; c < 3; c++) light[c] = n ? +(light[c]! / n).toFixed(4) : 0.22;
  for (let pass = 0; pass < passes; pass++) {
    const next = filled.slice();
    for (let py = 0; py < h; py++)
      for (let px = 0; px < w; px++) {
        const i = py * w + px;
        if (filled[i]) continue;
        let k = 0;
        const sum = [0, 0, 0, 0];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const qx = px + dx,
              qy = py + dy;
            if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
            const j = qy * w + qx;
            if (!filled[j]) continue;
            k++;
            for (let c = 0; c < 4; c++) sum[c]! += d[j * 4 + c]!;
          }
        if (!k) continue;
        for (let c = 0; c < 4; c++) d[i * 4 + c] = sum[c]! / k;
        next[i] = 1;
      }
    filled.set(next);
  }
  for (let i = 0; i < w * h; i++)
    if (!filled[i]) for (let c = 0; c < 4; c++) d[i * 4 + c] = mean[c]!;
  const glass = (mean[3]! - FACADE_GLASS.none) / (FACADE_GLASS.all - FACADE_GLASS.none);
  return [...light, +Math.min(1, Math.max(0, glass)).toFixed(4)];
}

/** A part of the baked atlas (RGBA rows from the top), base64. */
function read(from: number, length: number) {
  const bytes = atlas.subarray(from, from + length);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * A model's five photographs at `density` texels a metre (at most `maxSide` a side), with
 * depth: per view its size and, base64, colour (sRGB bytes r g b and the glass share as a byte, 0
 * to 255), cover (a byte) and depth (float32, model space along the view's axis).
 */
async function shots(
  id: string,
  entry: Entry,
  min: number[],
  max: number[],
  views: View[],
  density: number,
  maxSide = 512,
) {
  const size = [0, 1, 2].map((a) => Math.max(0.05, max[a]! - min[a]!));
  const k = Math.min(1, maxSide / (Math.max(...size) * density));
  const sizes = views.map((v) => [
    Math.max(4, Math.ceil(size[v.u[0]]! * density * k)),
    Math.max(4, Math.ceil(size[v.v[0]]! * density * k)),
  ]);
  const taken = await photograph(id, entry, min, max, views, sizes, { depth: true });
  const b64 = (bytes: Uint8Array) => {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  };
  return taken.map((s) => {
    if (!s) return null;
    const rgba = new Uint8Array(s.w * s.h * 4);
    const cover = new Uint8Array(s.w * s.h);
    for (let t = 0; t < s.w * s.h; t++) {
      for (let c = 0; c < 3; c++) rgba[t * 4 + c] = srgb(s.colour[t * 3 + c]!);
      rgba[t * 4 + 3] = Math.round(s.glass[t]! * 255);
      cover[t] = Math.round(s.cover[t]! * 255);
    }
    return {
      w: s.w,
      h: s.h,
      rgba: b64(rgba),
      cover: b64(cover),
      depth: b64(new Uint8Array(s.depth!.buffer)),
    };
  });
}

Object.assign(window, { facades: { bake, read, shots } });
