/**
 * The performance lab: the island renderer and the real game client as two bundles that run on
 * any page of the deployed site, for measuring on real graphics hardware (production
 * performance audit, 2026-11-24).
 *
 *   node scripts/br/perf-lab/build.mjs <outDir>
 *
 *   world.js  the explorer (scripts/br/explorer/entry.ts: the island renderer with the game's
 *             settings, no players) plus `window.labWorld`: fixed views, pans and walks at
 *             fixed render sizes, every frame timed to the end of the GPU's work.
 *   game.js   the client check (scripts/br/client-sim/ui.tsx: the real client, br-arena.ts,
 *             with its React HUD, against the shared match run in the page) plus
 *             `window.labGame`: scripted play with every frame's interval, script time and
 *             GPU time recorded.
 *
 * Both load the island from `/fps/br/…` of whatever site the page is on. On the owner's
 * computer: open https://pvpspinarena.com/robots.txt (a page without a content policy), set
 * what the run needs on `window` (see lab.md), then import the bundle from a blob.
 *
 * What the bundles change in the game's own code, and nothing else:
 *  - the graphics tier can be forced (`window.__labTier`; quality-tier.ts otherwise decides);
 *  - the tactical map's worker comes from a blob (a bundle has no file beside it);
 *  - the deploy's fingerprint list is asked for when `window.__labHashes === true`.
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const outDir = path.resolve(process.argv[2] ?? "art/br/build/perf-lab");
fs.mkdirSync(outDir, { recursive: true });

const worker = (
  await build({
    entryPoints: [path.join(ROOT, "src/lib/fps/br/tactical-map.worker.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    minify: true,
    logLevel: "error",
  })
).outputFiles[0].text;

const swapIn = (src, a, b, what) => {
  if (!src.includes(a)) throw new Error(`${what} changed: ${a}`);
  return src.replace(a, b);
};
/** [anchor, replacement] for String.replace, failing the build if the anchor has gone. */
const need = (a, b) => [
  {
    [Symbol.replace](src, rep) {
      if (!src.includes(a)) throw new Error(`perf lab anchor gone: ${a.trim().slice(0, 60)}`);
      return src.replace(a, rep);
    },
  },
  b,
];
/** A swap for code that only newer trees have (a bundle of an older tree is built without). */
const swapIfThere = (src, a, b) => (src.includes(a) ? src.replace(a, b) : src);
/**
 * What the client's files have come to import since the lab was written, and a bundle run on a
 * bare page has no use for (2026-12-07): pictures (a transparent pixel each), and the site's
 * server functions with the server's own modules behind them. A server function called from
 * the lab never answers (the HUD's shop, wallet and profile calls stay "loading"): nothing of
 * the lab reaches the site's server or the account signed in on the page.
 */
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const NOTHING = `const hole = new Proxy(function () {}, {
  get: (_, k) => (k === "then" || k === "__esModule" ? undefined : hole),
  apply: () => hole,
  construct: () => hole,
});
module.exports = hole;`;
const NO_SERVER = `const never = () => new Promise(() => {});
const chain = () => {
  const call = new Proxy(function () {}, {
    get: (_, k) => (k === "then" ? undefined : () => call),
    apply: () => never(),
  });
  return call;
};
export const createServerFn = () => chain();
export const createMiddleware = () => chain();
export const createCsrfMiddleware = () => chain();
export const createStart = () => ({});
export const useServerFn = (fn) => fn;
export const createIsomorphicFn = () => {
  let client = () => undefined;
  const fn = (...args) => client(...args);
  fn.client = (f) => ((client = f), fn);
  fn.server = () => fn;
  return fn;
};`;
/** The changes above, made as the game's files are read. */
const lab = {
  name: "perf-lab",
  setup(b) {
    b.onResolve({ filter: /\.(webp|png|jpe?g|gif|avif|svg)$/ }, (args) =>
      args.kind === "import-statement" || args.kind === "dynamic-import"
        ? { path: args.path, namespace: "lab-picture" }
        : null,
    );
    b.onLoad({ filter: /.*/, namespace: "lab-picture" }, () => ({
      loader: "js",
      contents: `export default ${JSON.stringify(PIXEL)};`,
    }));
    b.onResolve({ filter: /^@tanstack\/react-start$/ }, (args) => ({
      path: args.path,
      namespace: "lab-no-server",
    }));
    b.onLoad({ filter: /.*/, namespace: "lab-no-server" }, () => ({
      loader: "js",
      contents: NO_SERVER,
    }));
    b.onResolve(
      { filter: /^(node:|#tanstack-|tanstack-start-manifest:|@tanstack\/react-start\/)/ },
      (args) => ({ path: args.path, namespace: "lab-nothing" }),
    );
    b.onLoad({ filter: /.*/, namespace: "lab-nothing" }, () => ({
      loader: "js",
      contents: NOTHING,
    }));
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]quality-tier\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIn(
        fs.readFileSync(args.path, "utf8"),
        "function detect(): BrTierInfo {",
        `function detect(): BrTierInfo {
  const forced = (globalThis as { __labTier?: BrTier }).__labTier;
  if (forced) return { tier: forced, reason: "lab", gpu: probeGpu(false).gpu, probeMs: null };`,
        "quality-tier.ts",
      ),
    }));
    // `__labFixedRes`: the adaptive resolution held at full scale (the tier's native size), to
    // measure a fixed resolution apart from the adaptive one. Whichever budget the tree has.
    const FIXED = "if ((globalThis as { __labFixedRes?: boolean }).__labFixedRes) return false;";
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]presentation\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIn(
        fs.readFileSync(args.path, "utf8"),
        "  update(ms: number) {",
        `  update(ms: number) {\n    ${FIXED}`,
        "presentation.ts",
      ),
    }));
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]render-budget\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIn(
        fs.readFileSync(args.path, "utf8"),
        "  update(ms: number, gpuMs: number | null): boolean {",
        `  update(ms: number, gpuMs: number | null): boolean {\n    ${FIXED}`,
        "render-budget.ts",
      ),
    }));
    // Switches for measuring one change apart from the others (`window.__labOff = { share:
    // true, order: true, cut: true }` before the import; `window.__labBatchMax`;
    // `__labCut`, `__labDrawOrder` while it runs): final audit 2026-12-01.
    // The staged loading (staged-loading audit 2026-12-08): the props' state and each LOD as it
    // is ready (`__labProps`, `__labLod(id, level)`), read by game.tsx's `stream` scenario.
    const STREAM_STATE = (src) =>
      swapIn(
        swapIn(
          src,
          "  const ready = Promise.all(\n",
          "  (globalThis as { __labProps?: unknown }).__labProps = { states, byModel };\n  const ready = Promise.all(\n",
          "props-renderer.ts",
        ),
        "    loadedFiles++;\n",
        "    loadedFiles++;\n    (globalThis as { __labLod?: (id: string, level: number) => void }).__labLod?.(state.id, level);\n",
        "props-renderer.ts",
      );
    // Where a streamed near LOD stops (`__labStreamStage`: "load" after its file is parsed and
    // its meshes made, "compile" after its programs are compiled; neither is ever drawn): what
    // each stage of the stream costs a frame (final optimisation pass, 2026-12-08).
    // What a LOD's own making costs the page's thread, from its parsed file to its meshes
    // (`__labLoadMs(id, level, ms)`: one synchronous stretch).
    const LOAD_COST = (src) =>
      swapIfThere(
        swapIfThere(
          src,
          "    gltf.scene.updateMatrixWorld(true);\n",
          "    const __labT = performance.now();\n    gltf.scene.updateMatrixWorld(true);\n",
        ),
        '    const streamed = preload === "far" && level === 0 && state.lods.length > 1;\n',
        '    (globalThis as { __labLoadMs?: (id: string, level: number, ms: number) => void }).__labLoadMs?.(state.id, level, performance.now() - __labT);\n    (globalThis as { __labEv?: (name: string) => void }).__labEv?.(`make:${state.id}.${level}:${(performance.now() - __labT).toFixed(0)}`);\n    const streamed = preload === "far" && level === 0 && state.lods.length > 1;\n',
      );
    // A streamed LOD going live, as a frame event for the stall log (final rendering audit).
    const LIVE_EVENT = (src) =>
      swapIfThere(
        src,
        "          const go = () => {\n            liveAt = performance.now();\n",
        '          const go = () => {\n            (globalThis as { __labEv?: (name: string) => void }).__labEv?.("live");\n            liveAt = performance.now();\n',
      );
    const STREAM_STAGES = (src) =>
      swapIfThere(
        swapIfThere(
          src,
          "      lod.compiling = true;\n",
          '      lod.compiling = true;\n      if ((globalThis as { __labStreamStage?: string }).__labStreamStage === "load") {\n        (globalThis as { __labLod?: (id: string, level: number) => void }).__labLod?.(state.id, level);\n        return;\n      }\n',
        ),
        "      await liveTurn();\n",
        '      if ((globalThis as { __labStreamStage?: string }).__labStreamStage === "compile") {\n        (globalThis as { __labLod?: (id: string, level: number) => void }).__labLod?.(state.id, level);\n        return;\n      }\n      await liveTurn();\n',
      );
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]props-renderer\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIfThere(
        swapIfThere(
          swapIfThere(
            LIVE_EVENT(LOAD_COST(STREAM_STAGES(STREAM_STATE(fs.readFileSync(args.path, "utf8"))))),
            "const material = level > 0 ? materialShare.share(own, mesh.geometry) : own;",
            "const material = level > 0 && !(globalThis as { __labOff?: { share?: boolean } }).__labOff?.share ? materialShare.share(own, mesh.geometry) : own;",
          ),
          "export const BATCH_MAX_PLACEMENTS = 32;",
          "export const BATCH_MAX_PLACEMENTS = (globalThis as { __labBatchMax?: number }).__labBatchMax ?? 32;",
        ),
        // The view cut (view-guard.ts): `__labCut.off()` / `.on()` while the match runs, or
        // `__labOff.cut` before the import; `.stats()`: times stood and LODs cut again.
        "const guard = createViewGuard();",
        `const guard = createViewGuard();
  (globalThis as { __labCut?: unknown }).__labCut = {
    on: () => guard.enable(true),
    off: () => guard.enable(false),
    stats: () => ({ stood: guard.stood(), cuts }),
  };
  if ((globalThis as { __labOff?: { cut?: boolean } }).__labOff?.cut) guard.enable(false);`,
      ),
    }));
    // The grass cut to the view (grass.ts): `__labGrass.off()` / `.on()` while the match runs
    // (off: the cone it was kept in before), or `__labOff.grass` before the import.
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]grass\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIfThere(
        fs.readFileSync(args.path, "utf8"),
        "  const setViewCut = (on: boolean) => {",
        `  (globalThis as { __labGrass?: unknown }).__labGrass = {
    on: () => setViewCut(true),
    off: () => setViewCut(false),
    stats: () => ({ rebuilds, instances }),
  };
  if ((globalThis as { __labOff?: { grass?: boolean } }).__labOff?.grass) cut = false;
  const setViewCut = (on: boolean) => {`,
      ),
    }));
    // The Low tier's first-person pack (authored-assets.ts, where the tree has it):
    // `__labVmLow` a file to take as that pack (one not deployed yet), `__labVmFull` the full
    // pack on Low as before (the A/B).
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]authored-assets\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIfThere(
        swapIfThere(
          fs.readFileSync(args.path, "utf8"),
          'const SHARED_PACK_LOW = "/fps/models/viewmodel-shared-low.glb";',
          'const SHARED_PACK_LOW: string = (globalThis as { __labVmLow?: string }).__labVmLow ?? "/fps/models/viewmodel-shared-low.glb";',
        ),
        "retainAuthoredAsset(lowPack ? SHARED_PACK_LOW : SHARED_PACK)",
        "retainAuthoredAsset(lowPack && !(globalThis as { __labVmFull?: boolean }).__labVmFull ? SHARED_PACK_LOW : SHARED_PACK)",
      ),
    }));
    // `__labStream = false`: Ready waits for every LOD, as before #540 (the A/B of the staged
    // loading); unset, the game's own staged loading.
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]br-arena\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIfThere(
        // (The first-person view's own scene beside the world's, for the texture census.)
        swapIfThere(
          swapIn(
            fs.readFileSync(args.path, "utf8"),
            "      streamNear: true,\n",
            "      streamNear: (globalThis as { __labStream?: boolean }).__labStream !== false,\n",
            "br-arena.ts",
          ),
          "        scene: scene as unknown,",
          "        scene: scene as unknown,\n        viewScene: (viewmodel?.viewScene ?? null) as unknown,",
        ),
        "const drawOrder = orderOpaqueByProgram(renderer);",
        `const drawOrder = orderOpaqueByProgram(renderer);
  (globalThis as { __labDrawOrder?: unknown }).__labDrawOrder = {
    on: () => void orderOpaqueByProgram(renderer),
    off: () => renderer.setOpaqueSort(null as never),
  };
  if ((globalThis as { __labOff?: { order?: boolean } }).__labOff?.order) renderer.setOpaqueSort(null as never);`,
      )
        // The view as drawn (vehicle audit, 2026-12-08: patches.ts Recorder.view): the camera,
        // and the vehicle or aircraft you are in as this frame draws it.
        .replace(
          ...need(
            "  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 14000);\n",
            "  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 14000);\n  (globalThis as { __labCamera?: unknown }).__labCamera = camera;\n",
          ),
        )
        .replace(
          ...need(
            "    // Others, interpolated on the server's clock, behind it by this connection's delay (a\n",
            "    (globalThis as { __labCarPose?: unknown }).__labCarPose = carPose;\n    // Others, interpolated on the server's clock, behind it by this connection's delay (a\n",
          ),
        )
        .replace(
          ...need(
            "    const plane3d = flight.sample(t, accumulator, dtMs);\n",
            "    const plane3d = flight.sample(t, accumulator, dtMs);\n    (globalThis as { __labPlanePose?: unknown }).__labPlanePose = flight.seat !== null ? plane3d : null;\n",
          ),
        )
        // The frame's own sections (final rendering audit, 2026-12-08): a mark before each of
        // these statements; patches.ts's `__labMark` adds the time since the mark before to the
        // section the mark ends, so a frame that hitches says which stretch of it did.
        .replace(
          ...need(
            "  function frame(now: number) {\n",
            '  function frame(now: number) {\n    (globalThis as { __labMark?: (k: string) => void }).__labMark?.("<");\n',
          ),
        )
        .replace(
          /\n(    )(drawOrder\.frame\(\);|vehiclesFx\?\.update\(now, carPose, dtMs, camera\.position, t\);|aircraftFx\?\.update\(plane3d, dtMs, camera\.position, now\);|others\.sort\(\(x, y\) => |rappelRopes\?\.begin\(\);|swimSplash\.update\(dtMs\);|bareSnipers\(me\);|rappelRopes\?\.end\(\);|liftFx\?\.update\(|nadeFx\.update\(solid\(\), server, now, camera\);|dropSmoke\.update\(smoking, server, camera\.position\);|nadePreview\.update\(|camera\.getWorldDirection\(listenAt\);|rappelSound\(-1, myRopeHeard\(\), null, body\.y\);|const \{ selectMs \} = island\.update\(camera\);|gpu\.begin\(\);|overlay\.frame\(\{)/g,
          (all, indent, stmt) =>
            `\n${indent}(globalThis as { __labMark?: (k: string) => void }).__labMark?.(${JSON.stringify(stmt.slice(0, 18))});\n${indent}${stmt}`,
        ),
    }));
    // Three's render by part (final rendering audit, 2026-12-08): the scene's matrices, the
    // scene walk (culling and render lists), sorting, shadow maps, the transmission pass, the
    // background and the draws, each timed, and the render list's items counted: patches.ts
    // `__labRP`. A few clock reads a render call.
    b.onLoad({ filter: /node_modules[\\/]three[\\/]build[\\/]three\.module\.js$/ }, (args) => {
      let src = fs.readFileSync(args.path, "utf8");
      const RP = "globalThis.__labRP";
      const timed = (k, stmt) =>
        `{ const __rpT = performance.now(); ${stmt} ${RP}?.(${k}, performance.now() - __rpT); }`;
      for (const [k, stmt] of [
        [0, "if ( scene.matrixWorldAutoUpdate === true ) scene.updateMatrixWorld();"],
        [1, "projectObject( scene, camera, 0, _this.sortObjects );"],
        [2, "currentRenderList.sort( _opaqueSort, _transparentSort );"],
        [3, "shadowMap.render( shadowsArray, scene, camera );"],
      ])
        src = src.replace(...need(stmt, timed(k, stmt)));
      src = src.replace(
        ...need(
          "currentRenderList.finish();",
          `currentRenderList.finish(); ${RP}?.(7, currentRenderList.opaque.length + currentRenderList.transmissive.length + currentRenderList.transparent.length);`,
        ),
      );
      const tail =
        "\t\t\t\t\tif ( transmissiveObjects.length > 0 ) renderTransmissionPass( opaqueObjects, transmissiveObjects, scene, camera );\n\n\t\t\t\t\tif ( _renderBackground ) background.render( scene );\n\n\t\t\t\t\trenderScene( currentRenderList, scene, camera );\n";
      src = src.replace(
        ...need(
          tail,
          `\t\t\t\t\t${timed(4, "if ( transmissiveObjects.length > 0 ) renderTransmissionPass( opaqueObjects, transmissiveObjects, scene, camera );")}\n\t\t\t\t\t${timed(5, "if ( _renderBackground ) background.render( scene );")}\n\t\t\t\t\t${timed(6, "renderScene( currentRenderList, scene, camera );")}\n`,
        ),
      );
      return { loader: "js", contents: src };
    });
    // The island's per-frame parts timed (vehicle audit, 2026-12-08: what a frame that hitches
    // while driving into a town spends its script on): patches.ts's spikeFrames and partsMs.
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]island-scene\.ts$/ }, (args) => {
      const T = "(globalThis as { __labPart?: (k: string, ms: number) => void }).__labPart";
      let src = fs.readFileSync(args.path, "utf8");
      for (const [call, name] of [
        ["        terrain.update(camera);\n", "terrain"],
        ["        floorPatches.update(camera);\n", "floors"],
        ["        vegetation.update(camera);\n", "trees"],
        ["        grass?.update(camera, terrain.surfaceTexture(), full);\n", "grass"],
        ["        props.update(camera, full);\n", "props"],
      ])
        src = src.replace(
          ...need(
            call,
            `        { const __t = performance.now();\n${call}        ${T}?.("${name}", performance.now() - __t); }\n`,
          ),
        );
      return { loader: "ts", contents: src };
    });
    // Vehicle and aircraft physics timed per call (vehicle audit, 2026-12-08): patches.ts
    // counts it to the frame, the snapshot or the in-page match that ran it.
    for (const [file, fn] of [
      ["vehicles", "stepVehicle"],
      ["aircraft", "stepAircraft"],
    ])
      b.onLoad(
        { filter: new RegExp(`src[\\\\/]lib[\\\\/]fps[\\\\/]br[\\\\/]${file}\\.ts$`) },
        (args) => ({
          loader: "ts",
          contents:
            swapIn(
              fs.readFileSync(args.path, "utf8"),
              `export function ${fn}(`,
              `function ${fn}Timed(`,
              `${file}.ts`,
            ) +
            `\nexport function ${fn}(...a: Parameters<typeof ${fn}Timed>): ReturnType<typeof ${fn}Timed> {
  const t0 = performance.now();
  try {
    return ${fn}Timed(...a);
  } finally {
    (globalThis as { __labPhys?: (ms: number) => void }).__labPhys?.(performance.now() - t0);
  }
}\n`,
        }),
      );
    // LAB_REACT=1: React's profiling build with the HUD inside a <Profiler>, so each
    // measurement also says how often the HUD rendered and for how long (`reactCommits`,
    // `reactMsPerSec`). A build apart: the profiling build is a little slower than the one
    // players get.
    if (process.env.LAB_REACT === "1")
      b.onLoad({ filter: /scripts[\\/]br[\\/]client-sim[\\/]ui\.tsx$/ }, (args) => ({
        loader: "tsx",
        contents: swapIn(
          swapIn(
            fs.readFileSync(args.path, "utf8"),
            'import { useEffect, useState } from "react";',
            'import { Profiler, useEffect, useState } from "react";\n(globalThis as { __labReactOn?: boolean }).__labReactOn = true;',
            "client-sim/ui.tsx",
          ),
          ".render(<Harness />)",
          '.render(<Profiler id="hud" onRender={(globalThis as unknown as { __labReact: () => void }).__labReact}><Harness /></Profiler>)',
          "client-sim/ui.tsx",
        ),
      }));
    // `__labBotLook`: the bots' rows carry the outfit, canopy, pack and knife skins their seats
    // are given (a match gives bots none): crowds of cosmetics without a hundred accounts.
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]match\.ts$/ }, (args) => {
      const LOOK = "(globalThis as { __labBotLook?: boolean }).__labBotLook";
      let src = fs.readFileSync(args.path, "utf8");
      for (const field of ["skin", "chute", "pack"])
        src = swapIfThere(
          src,
          `return s.bot || !s.${field} ? 0`,
          `return (s.bot && !${LOOK}) || !s.${field} ? 0`,
        );
      src = swapIfThere(
        src,
        "return s.bot ? 0 : knifeSkinIndex(",
        `return s.bot && !${LOOK} ? 0 : knifeSkinIndex(`,
      );
      return { loader: "ts", contents: src };
    });
    // The in-page match's own world files (client-sim/entry.ts): the stand-in for the room's,
    // which the server has. They go round patches.ts's link and cold store (`__labSimInits`).
    b.onLoad({ filter: /scripts[\\/]br[\\/]client-sim[\\/]entry\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIn(
        fs.readFileSync(args.path, "utf8"),
        String.raw`const get = (p: string) => fetch(new URL(p.replace(/^\//, ""), base));`,
        String.raw`const SIM_FETCH: RequestInit = {};
(globalThis as { __labSimInits?: WeakSet<object> }).__labSimInits?.add(SIM_FETCH);
const get = (p: string) => fetch(new URL(p.replace(/^\//, ""), base), SIM_FETCH);`,
        "client-sim/entry.ts",
      ).replace(
        // (The match's own step, for the physics timing: the server's share, not the client's.)
        ...need(
          "    stepBrMatch(state, world, meta, inputs, clock, TICK_MS, acts);\n",
          "    (globalThis as { __labInSim?: boolean }).__labInSim = true;\n    try {\n      stepBrMatch(state, world, meta, inputs, clock, TICK_MS, acts);\n    } finally {\n      (globalThis as { __labInSim?: boolean }).__labInSim = false;\n    }\n",
        ),
      ),
    }));
    b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]tactical-map\.ts$/ }, (args) => ({
      loader: "ts",
      contents: swapIn(
        fs.readFileSync(args.path, "utf8"),
        'new URL("./tactical-map.worker.ts", import.meta.url)',
        `URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: "text/javascript" }))`,
        "tactical-map.ts",
      ),
    }));
  },
};
const common = {
  bundle: true,
  format: "esm",
  target: "es2022",
  // LAB_MINIFY=0: readable function names (for CPU profiles).
  minify: process.env.LAB_MINIFY !== "0",
  jsx: "automatic",
  loader: { ".css": "text" },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env.DEV": "false",
    __BR_ASSET_HASHES__: "globalThis.__labHashes",
    // (And the game's other files' list, asset-cache.ts: a warm run reads its store as a player's.)
    __FPS_ASSET_HASHES__: "globalThis.__labHashes",
  },
  alias: {
    "@": path.join(ROOT, "src"),
    ...(process.env.LAB_REACT === "1" ? { "react-dom/client": "react-dom/profiling" } : {}),
  },
  plugins: [lab],
  // The package is marked free of side effects; the harness's imports are all side effects.
  ignoreAnnotations: true,
  logLevel: "error",
};

// world.js: the explorer's own entry with a fixed render size and the bench appended (the
// bench reads the entry's locals, as scripts/br/gpu-bench does).
let world = fs.readFileSync(path.join(ROOT, "scripts/br/explorer/entry.ts"), "utf8");
world = world.replaceAll('"../../../src/', '"@/');
world = swapIn(
  world,
  "function resize() {",
  "let benchSize: [number, number] | null = null;\nfunction resize() {",
  "explorer entry",
);
world = swapIn(
  world,
  "const w = innerWidth,\n    h = innerHeight;",
  "const w = benchSize?.[0] ?? innerWidth,\n    h = benchSize?.[1] ?? innerHeight;",
  "explorer entry",
);
// The tier as the page says (the lab sets it before the import), not the query alone.
world = swapIn(
  world,
  'const tierParam = new URLSearchParams(location.search).get("tier");',
  'const tierParam = (globalThis as { __labTier?: string }).__labTier ?? new URLSearchParams(location.search).get("tier");',
  "explorer entry",
);
world += "\n" + fs.readFileSync(path.join(HERE, "world-bench.part.ts"), "utf8");
const tmp = path.join(HERE, ".world.generated.ts");
fs.writeFileSync(tmp, world);
try {
  await build({ ...common, entryPoints: [tmp], outfile: path.join(outDir, "world.js") });
} finally {
  fs.rmSync(tmp);
}
await build({
  ...common,
  entryPoints: [path.join(HERE, "game.tsx")],
  outfile: path.join(outDir, "game.js"),
});
for (const f of ["world.js", "game.js"])
  console.log(
    `${path.join(outDir, f)}: ${(fs.statSync(path.join(outDir, f)).size / 1048576).toFixed(2)} MB`,
  );
