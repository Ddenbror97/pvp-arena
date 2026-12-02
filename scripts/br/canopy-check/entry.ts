import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createCharacter } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import {
  createCanopy,
  DIVE_SWING,
  HARNESS_Y,
  hangCanopy,
  hangPilot,
  loadCanopy,
  type CanopyPose,
} from "@/lib/fps/br/canopy";
import { createCanopySmoke, type SmokeQuality } from "@/lib/fps/br/canopy-smoke";
import { createSceneTarget, STEADY } from "@/lib/fps/br/scene-target";
import { PARACHUTE_SKINS, parseParachuteSkinId } from "@/lib/fps/parachute-skins";

/**
 * Parachute check (owner's parachute spec §5): the game's canopy and character, posed by the
 * game's own code, from the rear, side, front, top, low and three-quarter views, and from the
 * gameplay camera. Driven by capture.mjs. `?skin=<id>` (parachute-skins.ts) shows a canopy skin
 * and, for a skin with smoke, its trails as the game lets them out (the last seconds of the
 * flight flown before each picture); `&q=low|balanced|high` the smoke's quality.
 */

const params = new URLSearchParams(location.search);
const skinId = parseParachuteSkinId(params.get("skin"));
const skin = PARACHUTE_SKINS[skinId];
const W = Number(params.get("w") ?? 960),
  H = Number(params.get("h") ?? 540);
// `&logdepth=1`: the battle royale's depth buffer where it has no reversed depth (its
// materials, the smoke's included, must draw with it).
// `&pipeline=br` (the bench only): the battle royale's own frame, reversed depth into its
// offscreen scene target, the steadying pass in the air and the present pass (scene-target.ts).
const brPipeline = params.get("pipeline") === "br";
const steadyOff = params.get("steady") === "off";
// `&alpha=1`: a transparent background and no ground (the Store composites the island in).
const alpha = params.get("alpha") === "1";
const renderer = new THREE.WebGLRenderer({
  alpha,
  preserveDrawingBuffer: alpha,
  antialias: !brPipeline,
  logarithmicDepthBuffer: params.get("logdepth") === "1",
  reversedDepthBuffer: brPipeline,
});
renderer.info.autoReset = false;
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
if (brPipeline) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
}
const sceneTarget = brPipeline ? createSceneTarget(renderer, 4) : null;
sceneTarget?.resize();
document.body.appendChild(renderer.domElement);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa3b8c9);
scene.fog = new THREE.Fog(0xa3b8c9, 300, 1600);
scene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.position.set(-2, 4, 3);
scene.add(sun);
if (alpha) {
  scene.background = null;
  scene.fog = null;
}
// `&bg=/path.jpg`: a picture behind everything (the Store's art: the island from the plane).
const bgUrl = params.get("bg");
if (bgUrl) {
  scene.fog = null;
  void new THREE.TextureLoader().loadAsync(bgUrl).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    scene.background = t;
  });
}
// Ground far below with a grid (the drop as seen from the canopy).
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x6f7f52, roughness: 1 }),
);
ground.position.y = -180;
scene.add(ground);
const grid = new THREE.GridHelper(4000, 200, 0x4c5a3a, 0x58683f);
grid.position.y = -179.9;
scene.add(grid);
// `&sky=1`: no QA grid, a hazy ground far below (the Store's art).
if (alpha || bgUrl) {
  ground.visible = false;
  grid.visible = false;
}
if (params.get("sky") && !alpha) {
  grid.visible = false;
  ground.position.y = -600;
  (ground.material as THREE.MeshStandardMaterial).color.set(0x56684a);
  scene.fog = new THREE.Fog(0xa3b8c9, 200, 1400);
}

const kit = createWeaponKit();
const plain = new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.8 });
const char = createCharacter("A", plain, kit, { worldRifle: true, bareHead: true });
scene.add(char.root);
type Show = {
  view: "rear" | "side" | "front" | "top" | "low" | "three-quarter" | "game" | "chase";
  deploy?: number;
  landed?: number;
  brakeL?: number;
  brakeR?: number;
  dive?: number;
  flare?: number;
  height?: number;
  /** The pendulum's swing (radians); defaults to the settled swing for `dive`. */
  swing?: number;
  /** System bank (radians, + left). */
  roll?: number;
  /** Gameplay camera's look pitch (radians). */
  pitch?: number;
  /** Seconds of flight flown before the picture (the smoke trail); 0: none. */
  trail?: number;
  /** Turning while the trail was let out (rad/s, + left). */
  turn?: number;
};
const w = window as unknown as Record<string, unknown>;
let canopy: ReturnType<typeof createCanopy> | null = null;
w.ready = Promise.all([
  char.ready,
  loadCanopy(loader, location.origin + (skin.asset ?? "/fps/br/models/canopy.glb")).then((t) => {
    canopy = createCanopy(t);
    scene.add(canopy.root);
  }),
]).then(() => true);
const smoke = skin.smoke
  ? createCanopySmoke((params.get("q") as SmokeQuality | null) ?? "high", skin.smoke)
  : null;
if (smoke) scene.add(smoke.mesh);
let clock = 100;
w.show = (o: Show) => {
  const pose: CanopyPose = {
    deploy: o.deploy ?? 10,
    landed: o.landed ?? -1,
    brakeL: o.brakeL ?? 0,
    brakeR: o.brakeR ?? 0,
    dive: o.dive ?? 0,
    time: 3,
  };
  const y = o.height ?? 0;
  // As br-arena.ts: pilot and wing hung from the harness, swung and banked together.
  const swing = o.swing ?? DIVE_SWING * pose.dive;
  const roll = o.roll ?? 0;
  const harness = new THREE.Vector3(0, y + HARNESS_Y, 0);
  hangPilot(char.root, harness, 0, swing, roll);
  for (let i = 0; i < 40; i++)
    char.update(16, 10_000 + i * 16, 0, true, false, {
      airborne: true,
      primary: "m4",
      canopy: {
        pullL: pose.brakeL,
        pullR: pose.brakeR,
        flare: o.flare ?? 0,
        toggleY: HARNESS_Y + 0.42,
        dive: Math.max(0, Math.min(1, swing / DIVE_SWING)),
      },
    });
  hangCanopy(canopy!.root, harness, 0, swing, roll);
  canopy!.pose(pose);
  const cam = new THREE.PerspectiveCamera(o.view === "game" ? 70 : 40, W / H, 0.1, 5000);
  const c = new THREE.Vector3(0, y + 3.2, 0);
  const at: Record<Show["view"], [number, number, number]> = {
    rear: [0, 3.6, 15],
    side: [16, 3.4, 0],
    front: [0, 2.6, -15],
    top: [0.01, 22, 0.01],
    low: [3, -5, 7],
    "three-quarter": [10, 6, 11],
    // The gameplay camera (br-arena.ts): behind and above, looking a little down.
    game: [0, 5.2, 10.5],
    // The parachute camera (br-arena.ts airChase, under a full canopy, the look's default
    // pitch): 8.4 m out, 0.75 rad down onto a point 4.5 m over the feet: over the wing's top.
    chase: [0, 4.5 + Math.sin(0.75) * 8.4, Math.cos(0.75) * 8.4],
  };
  const [cx, cy, cz] = at[o.view];
  cam.position.set(cx, y + cy, cz);
  // The smoke: the last `trail` seconds flown (16 m/s forward, 5 m/s down, turning `turn`)
  // ending where the picture is taken, the nozzles' puffs let out as the game does each frame.
  const trail = o.trail ?? (smoke ? 5 : 0);
  if (smoke && trail > 0 && pose.landed < 0) {
    clock += 60; // (a fresh sky: the last picture's puffs long gone)
    const steps = Math.round(trail * 60);
    const turn = o.turn ?? 0;
    const at0 = new THREE.Vector3();
    for (let k = 0; k <= steps; k++) {
      const left = (steps - k) / 60; // seconds before the picture
      // heading at that time, and the position integrated back along the arc
      const h = -turn * left;
      let px = 0,
        pz = 0;
      const n = Math.max(1, Math.round(left * 10));
      for (let j = 0; j < n; j++) {
        const hh = (-turn * (left * (j + 0.5))) / n;
        px += Math.sin(hh) * 16 * (left / n);
        pz += Math.cos(hh) * 16 * (left / n);
      }
      const pos = new THREE.Vector3(px, y + HARNESS_Y + 5 * left, pz);
      hangCanopy(canopy!.root, pos, h, swing, roll);
      canopy!.pose({ ...pose, time: clock + k / 60 });
      canopy!.root.updateMatrixWorld(true);
      for (let i = 0; i < canopy!.nozzles.length; i++) {
        canopy!.nozzles[i]!.getWorldPosition(at0);
        smoke.emit(i, at0, at0.distanceTo(cam.position), clock + k / 60);
      }
    }
    smoke.end(clock + steps / 60);
    hangCanopy(canopy!.root, harness, 0, swing, roll);
    canopy!.pose(pose);
  }
  if (o.view === "game") {
    // br-arena.ts's chase camera, facing the way the pilot flies (heading 0, −z).
    const diving = Math.max(0, Math.min(1, swing / DIVE_SWING));
    const dist = 6.4 + 0.9 * diving;
    const camPitch = Math.max(-0.75, Math.min(0.3, o.pitch ?? -0.3)) - 0.14 - 0.22 * diving;
    cam.position.set(0, y + 2.5 - Math.sin(camPitch) * dist, Math.cos(camPitch) * dist);
    cam.lookAt(0, y + 2.5 - 1.2 * diving, -2.2 * diving);
    cam.fov = 70 + 7 * diving;
    cam.updateProjectionMatrix();
  } else if (o.view === "chase") cam.lookAt(0, y + 4.5, 0);
  else cam.lookAt(c);
  renderer.render(scene, cam);
  return true;
};

/**
 * Benchmark (owner's brief §12): `n` canopies of a skin flying together the way a BR drop
 * looks from one of them (spread over 400 m, steering, the chase camera on the first), each
 * letting out its smoke as the game does; the default canopy under the same conditions for the
 * comparison. Returns the mean and p95 frame times, draw calls, triangles and puffs alive.
 * Run on the software renderer here: relative numbers, not a GPU's.
 */
const templates = new Map<string, Promise<Parameters<typeof createCanopy>[0]>>();
const templateOf = (asset: string) => {
  let t = templates.get(asset);
  if (!t) templates.set(asset, (t = loadCanopy(loader, location.origin + asset)));
  return t;
};
w.bench = async (o: {
  n: number;
  seconds: number;
  skin: string;
  q?: SmokeQuality;
  /** Leave the last frame up (a picture of the run: capture.mjs BENCH_SHOT). */
  keep?: boolean;
  /** The canopies without their smoke (what the smoke costs: capture.mjs BENCH_NOSMOKE). */
  noSmoke?: boolean;
}) => {
  const id = parseParachuteSkinId(o.skin);
  const def = PARACHUTE_SKINS[id];
  const t = await templateOf(def.asset ?? "/fps/br/models/canopy.glb");
  char.root.visible = false;
  if (canopy) canopy.root.visible = false;
  const fx = def.smoke && !o.noSmoke ? createCanopySmoke(o.q ?? "high", def.smoke) : null;
  if (fx) scene.add(fx.mesh);
  const fleet = Array.from({ length: o.n }, (_, i) => {
    const c = createCanopy(t);
    scene.add(c.root);
    // a loose stream of fliers behind and beside the first
    const a = i * 2.39996;
    const r = i === 0 ? 0 : 12 + Math.sqrt(i) * 70;
    return {
      c,
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      y: 300 + ((i * 37) % 120),
      h: 0,
      turn: ((i % 5) - 2) * 0.08,
    };
  });
  const cam = new THREE.PerspectiveCamera(70, W / H, 0.1, 5000);
  const at = new THREE.Vector3();
  const nozzle = new THREE.Vector3();
  const times: number[] = [];
  let calls = 0,
    tris = 0;
  const start = performance.now();
  let last = start,
    sim = 0;
  await new Promise<void>((done) => {
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      times.push(now - last);
      last = now;
      sim += dt;
      for (const f of fleet) {
        f.h += f.turn * dt;
        f.x -= Math.sin(f.h) * 16 * dt;
        f.z -= Math.cos(f.h) * 16 * dt;
        f.y -= 5 * dt;
        at.set(f.x, f.y, f.z);
        hangCanopy(f.c.root, at, f.h, 0, -f.turn * 1.2);
        f.c.pose({
          deploy: 10,
          landed: -1,
          brakeL: f.turn > 0 ? f.turn * 6 : 0,
          brakeR: f.turn < 0 ? -f.turn * 6 : 0,
          dive: 0,
          time: sim,
        });
        if (fx) {
          f.c.root.updateMatrixWorld(true);
          for (let k = 0; k < f.c.nozzles.length; k++) {
            f.c.nozzles[k]!.getWorldPosition(nozzle);
            fx.emit(fleet.indexOf(f) * 2 + k, nozzle, nozzle.distanceTo(cam.position), sim);
          }
        }
      }
      if (fx) fx.end(sim);
      const lead = fleet[0]!;
      // (The parachute camera as chase: br-arena.ts airChase under a full canopy.)
      const feet = lead.y - HARNESS_Y;
      cam.position.set(
        lead.x + Math.sin(lead.h) * Math.cos(0.75) * 8.4,
        feet + 4.5 + Math.sin(0.75) * 8.4,
        lead.z + Math.cos(lead.h) * Math.cos(0.75) * 8.4,
      );
      cam.lookAt(lead.x, feet + 4.5, lead.z);
      renderer.info.reset();
      renderer.render(scene, cam);
      calls = renderer.info.render.calls;
      tris = renderer.info.render.triangles;
      if (sceneTarget) {
        // (As br-arena.ts aloft: the steadying, then onto the canvas.)
        sceneTarget.steady(steadyOff ? null : { camera: cam, strength: STEADY.strength });
        sceneTarget.present(0);
      }
      if (now - start < o.seconds * 1000) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  // The smoke's overdraw in the last frame: its fragments (behind the scene's depth, as drawn)
  // over the picture's pixels. What its fill costs on any GPU scales with it.
  let overdraw = 0;
  if (fx && !sceneTarget) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    const drawn = fx.mesh.material as THREE.ShaderMaterial;
    const counting = drawn.clone();
    counting.fragmentShader = drawn.fragmentShader.replace(
      "gl_FragColor = vec4(col, a);",
      "gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); return;",
    );
    counting.blending = THREE.CustomBlending;
    counting.blendSrc = THREE.OneFactor;
    counting.blendDst = THREE.OneFactor;
    counting.toneMapped = false;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    fx.mesh.material = counting;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(fx.mesh, cam);
    renderer.autoClear = auto;
    fx.mesh.material = drawn;
    const px = new Uint16Array(size.x * size.y * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, size.x, size.y, px);
    let frags = 0;
    for (let i = 0; i < px.length; i += 4) frags += THREE.DataUtils.fromHalfFloat(px[i]!);
    overdraw = Math.round((frags / (size.x * size.y)) * 100) / 100;
    renderer.setRenderTarget(null);
    rt.dispose();
    counting.dispose();
  }
  if (!o.keep) {
    for (const f of fleet) scene.remove(f.c.root);
    if (fx) {
      scene.remove(fx.mesh);
      fx.dispose();
    }
  }
  const settled = times.slice(10).sort((a, b) => a - b);
  const mean = settled.reduce((s, v) => s + v, 0) / Math.max(1, settled.length);
  return {
    skin: id,
    n: o.n,
    frameMs: Math.round(mean * 100) / 100,
    p95Ms: Math.round((settled[Math.floor(settled.length * 0.95)] ?? 0) * 100) / 100,
    fps: Math.round((1000 / mean) * 10) / 10,
    calls,
    tris,
    overdraw,
  };
};
