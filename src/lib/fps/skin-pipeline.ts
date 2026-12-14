import * as THREE from "three";
import {
  keepSkinAssets,
  setSkinBindGate,
  setSkinLoading,
  setSkinPreparer,
  shrinkTexture,
  skinsBusy,
} from "./character-skin-mesh";
import { detectBrTier } from "./br/quality-tier";
import { setWeaponSkinCompiler, weaponSkinsBusy } from "./weapon-skin-material";

/** Frames from one skin file's fetch and parse beginning to the next's. */
const LOAD_EVERY = 2;
/** And never longer than this between two (ms). */
const LOAD_WITHIN_MS = 100;
/**
 * Frames from one outfit put on to the next. The wearer's gear is fitted again in the frame
 * after its outfit goes on (character-gear.ts, a new skin being a new kind of wearer): one a
 * frame, that fit and the next outfit's binding fell in the same frame (2026-12-07).
 */
const BIND_EVERY = 2;
const BIND_WITHIN_MS = 100;

/**
 * How a match's renderer takes character skins (cosmetics performance audit, 2026-12-05).
 * Without it, a skin seen for the first time froze one frame for 100–550 ms: its textures
 * uploaded (a 2048 one alone took 30–70 ms), its shader linked and its outfit bound, all at once.
 * The battle royale, 1v1 and 5v5 renderers start one for their match:
 *
 *  - the `keep` skins most recently put on stay loaded until the match ends (pooled or swapped
 *    bodies hand skins on: each time the last wearer of one let go, it was disposed and later
 *    parsed and uploaded again);
 *  - a skin first seen is readied before its outfit is drawn: its textures at most 1024 across
 *    below the high tier (decoded at that size, off the main thread: sized-pictures.ts),
 *    uploaded one a frame, then its shader compiled;
 *  - skin files not held yet are fetched and parsed one every other frame (LOAD_EVERY), not all
 *    in the frames they happen to arrive in (a crowd in a dozen different skins coming into
 *    view: 2026-12-07);
 *  - outfits are put on one every other frame (BIND_EVERY: binding, the back measured for the
 *    gun mounts, and in the next frame the wearer's gear fitted);
 *  - a weapon skin's pictures are uploaded one a frame and its shader compiled before the skin
 *    is put on (200–400 ms on Intel UHD when it was compiled on the frame the skin appeared).
 *
 * Call `step()` once a frame before drawing, and `dispose()` before the renderer is disposed.
 * The outfit appears a few frames later than before.
 */
export function startSkinPipeline(options: {
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  scene: THREE.Scene;
  /** Skin files kept loaded beyond the ones worn; default by tier (4 / 8 / 13). */
  keep?: number;
  /** While the graphics context is lost, nothing is uploaded. */
  lost?: () => boolean;
  /** The first-person guns' own scene and camera, where the renderer has one. */
  views?: () => { scene: THREE.Scene; camera: THREE.Camera } | null;
}) {
  const tier = detectBrTier().tier;
  const release = keepSkinAssets(
    options.keep ?? (tier === "standard" ? 13 : tier === "balanced" ? 8 : 4),
  );
  const textureMax = tier === "standard" ? Infinity : 1024;
  const uploads: { texture: THREE.Texture; done(): void }[] = [];
  const binds: (() => void)[] = [];
  const loads: (() => void)[] = [];
  let sinceLoad = LOAD_EVERY,
    loadedAt = -Infinity,
    sinceBind = BIND_EVERY,
    boundAt = -Infinity;
  let stopped = false;
  const prepare = async (gltf: { scene: THREE.Object3D }) => {
    const textures = new Set<THREE.Texture>();
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        for (const v of Object.values(m as object))
          if (v instanceof THREE.Texture && v.userData["sharedKey"] === undefined) textures.add(v);
    });
    for (const texture of textures) await shrinkTexture(texture, textureMax);
    for (const texture of textures) {
      if (stopped) return;
      await new Promise<void>((done) => uploads.push({ texture, done }));
    }
    if (stopped) return;
    await options.renderer.compileAsync(gltf.scene, options.camera, options.scene).catch(() => {});
  };
  const gate = () => new Promise<void>((go) => binds.push(go));
  const loading = {
    textureMax,
    gate: () => (stopped ? Promise.resolve() : new Promise<void>((go) => loads.push(go))),
  };
  const onGpu = (texture: THREE.Texture) =>
    (options.renderer.properties.get(texture) as { __version?: number }).__version ===
    texture.version;
  const compileGun = async (
    object: THREE.Object3D,
    model: "firstPerson" | "world",
    textures: readonly THREE.Texture[],
  ) => {
    // The skin's pictures one a frame (with the character skins' own), not all on the frame
    // the skin first shows in.
    for (const texture of textures) {
      if (stopped) return;
      if (!onGpu(texture)) await new Promise<void>((done) => uploads.push({ texture, done }));
    }
    if (stopped) return;
    const view = model === "firstPerson" ? options.views?.() : null;
    await options.renderer.compileAsync(
      object,
      view?.camera ?? options.camera,
      view?.scene ?? options.scene,
    );
    // Its program's link check and uniform tables read now too (program-warmup.ts): three
    // reads them with synchronous calls on a program's first draw otherwise. Only this gun's
    // programs: others still compiling in the background would be waited for.
    object.traverse((o) => {
      const material = (o as THREE.Mesh).material;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        const program = (
          options.renderer.properties.get(m) as {
            currentProgram?: { getUniforms(): unknown; getAttributes(): unknown };
          }
        ).currentProgram;
        program?.getUniforms();
        program?.getAttributes();
      }
    });
  };
  setSkinPreparer(prepare);
  setSkinBindGate(gate);
  setSkinLoading(loading);
  setWeaponSkinCompiler(compileGun);
  return {
    /**
     * This frame's share of the skins' work: one texture upload, and every other frame a skin
     * file begun and an outfit put on.
     */
    step() {
      // (Every other frame; every frame where frames are long, so a slow machine does not
      // wait a second a skin.)
      const now = performance.now();
      if (loads.length && (++sinceLoad >= LOAD_EVERY || now - loadedAt > LOAD_WITHIN_MS)) {
        sinceLoad = 0;
        loadedAt = now;
        loads.shift()!();
      }
      const upload = uploads.shift();
      if (upload) {
        // (Already sent: a weapon skin's picture asked for twice, for two guns at once.)
        if (!options.lost?.() && !onGpu(upload.texture))
          options.renderer.initTexture(upload.texture);
        upload.done();
      }
      if (binds.length && (++sinceBind >= BIND_EVERY || now - boundAt > BIND_WITHIN_MS)) {
        sinceBind = 0;
        boundAt = now;
        binds.shift()!();
      }
    },
    /**
     * Once the skins asked for so far are on (or after `maxMs`): a renderer waits for this before
     * its loading compile, so the skins known at the start are ready behind the loading screen
     * and the first frames of play do not take them on (1v1: 120–190 ms, audit 2026-12-05).
     * Needs frames running (step), as the renderers draw while they load.
     */
    async settled(maxMs: number) {
      const until = performance.now() + maxMs;
      let quiet = 0;
      while (!stopped && performance.now() < until) {
        const busy =
          skinsBusy() ||
          weaponSkinsBusy() ||
          uploads.length > 0 ||
          binds.length > 0 ||
          loads.length > 0;
        quiet = busy ? 0 : quiet + 1;
        // Idle twice in a row (a snapshot may still be asking for one).
        if (quiet >= 2) return;
        await new Promise((r) => setTimeout(r, 60));
      }
    },
    dispose() {
      if (stopped) return;
      stopped = true;
      release();
      setSkinPreparer(null, prepare);
      setSkinBindGate(null, gate);
      setSkinLoading(null, loading);
      setWeaponSkinCompiler(null, compileGun);
      // (Whoever waits on a skin goes on: their outfit is let go as the arena is.)
      for (const u of uploads.splice(0)) u.done();
      for (const go of binds.splice(0)) go();
      for (const go of loads.splice(0)) go();
    },
  };
}
