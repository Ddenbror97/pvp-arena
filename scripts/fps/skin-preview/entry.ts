import * as THREE from "three";
import { createCharacter, type CarryGun } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { loadLocomotion } from "@/lib/fps/locomotion";
import { deathPose } from "@/lib/fps/death-presentation";
import { loadDeathClip } from "@/lib/fps/death-clip";
import { loadRappelClip } from "@/lib/fps/rappel-clip";
import { loadProneClip } from "@/lib/fps/prone-clip";
import { fitCharacterGear, loadGearModels } from "@/lib/fps/br/character-gear";
import { preloadBackpackSkin } from "@/lib/fps/br/backpack-skin-material";
import { packSkinOfGear } from "@/lib/fps/backpack-skins";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { CHARACTER_SKIN_IDS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { setFirstPersonSkin } from "@/lib/fps/first-person-skin";
import { createKarambitViewmodel } from "@/lib/fps/karambit-viewmodel";
import { AK_VIEWMODEL, M4_VIEWMODEL, createAuthoredViewmodel } from "@/lib/fps/authored-viewmodel";

/**
 * Character skin preview (art/blender/skins, character-skins.ts): the game's own characters,
 * update loop and motion states, in any skin, pose, light and view.
 *
 *  - capture.mjs drives window.show(...) for the screenshot sheets and window.bench(...) for
 *    the frame-time comparison;
 *  - opened in a browser with ?ui (serve.mjs), a panel: rig, skin, pose, light, battle royale
 *    gear, side-by-side; drag to turn, wheel to zoom.
 */
const W = Number(new URLSearchParams(location.search).get("w") ?? 960),
  H = Number(new URLSearchParams(location.search).get("h") ?? 540);
/** ?alpha: a transparent background and no floor (the Store's preview art, scripts/store). */
const ALPHA = new URLSearchParams(location.search).has("alpha");
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
  alpha: ALPHA,
});
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2);
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.position.set(3, 5, 2);
const lamp = new THREE.PointLight(0xffc98a, 0, 8, 2);
lamp.position.set(1.2, 2.2, -1.4);
scene.add(hemi, sun, lamp);
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x6a6a60, roughness: 1 }),
);
scene.add(ground);
ground.visible = !ALPHA;
/** Studio rim lights (the "studio" preset only): violet from behind left, cool from the right. */
const rimL = new THREE.DirectionalLight(0xa66bff, 0),
  rimR = new THREE.DirectionalLight(0x9fc4ff, 0);
rimL.position.set(-3, 3, 3);
rimR.position.set(3.5, 2.5, 2.5);
scene.add(rimL, rimR);

/** Lighting presets: the conditions the owner asked the skins to read in. */
const LIGHTS = {
  day: { bg: 0xb7c6d4, sky: 0xe4eaff, gnd: 0x40382c, hemi: 2, sun: 1.8, lamp: 0, floor: 0x6a6a60 },
  "dark-interior": {
    bg: 0x14161a,
    sky: 0x8090a8,
    gnd: 0x1a1814,
    hemi: 0.35,
    sun: 0,
    lamp: 6,
    floor: 0x2b2a27,
  },
  forest: {
    bg: 0x5d6e52,
    sky: 0xc8dcb4,
    gnd: 0x2c3a22,
    hemi: 1.4,
    sun: 0.9,
    lamp: 0,
    floor: 0x3e4a2e,
  },
  mountain: {
    bg: 0xa9b3bd,
    sky: 0xe9eef6,
    gnd: 0x6f6a62,
    hemi: 1.8,
    sun: 2.2,
    lamp: 0,
    floor: 0x7c7870,
  },
  sand: {
    bg: 0xd9c7a0,
    sky: 0xfff2d8,
    gnd: 0xb59a6c,
    hemi: 1.6,
    sun: 2.4,
    lamp: 0,
    floor: 0xc2a878,
  },
  industrial: {
    bg: 0x6f7377,
    sky: 0xc7ccd2,
    gnd: 0x3b3c3d,
    hemi: 1.1,
    sun: 0.6,
    lamp: 2,
    floor: 0x55585b,
  },
  mine: {
    bg: 0x0b0a09,
    sky: 0x40382c,
    gnd: 0x0b0a09,
    hemi: 0.12,
    sun: 0,
    lamp: 9,
    floor: 0x26211c,
  },
  /** Store art: a soft key from the front, strong coloured rims (with ?alpha). */
  studio: {
    bg: 0x120a24,
    sky: 0xe2deff,
    gnd: 0x3a2656,
    hemi: 2.1,
    sun: 3.4,
    lamp: 0,
    floor: 0x1a1030,
  },
} as const;
type Light = keyof typeof LIGHTS;
function light(name: Light) {
  const l = LIGHTS[name] ?? LIGHTS.day;
  scene.background = ALPHA ? null : new THREE.Color(l.bg);
  rimL.intensity = name === "studio" ? 6 : 0;
  rimR.intensity = name === "studio" ? 3.5 : 0;
  renderer.toneMappingExposure = name === "studio" ? 1.45 : 1;
  sun.position.set(...((name === "studio" ? [1.5, 4, -3] : [3, 5, 2]) as [number, number, number]));
  hemi.color.set(l.sky);
  hemi.groundColor.set(l.gnd);
  hemi.intensity = l.hemi;
  sun.intensity = l.sun;
  lamp.intensity = l.lamp;
  (ground.material as THREE.MeshStandardMaterial).color.set(l.floor);
}

const kit = createWeaponKit();
type Actor = ReturnType<typeof createCharacter>;
const actors = new Map<string, Actor>();
function actor(seat: "A" | "B", skin: CharacterSkinId, br: boolean) {
  const key = `${seat}|${skin}|${br}`;
  let a = actors.get(key);
  if (!a) {
    a = createCharacter(seat, null, kit, { worldRifle: true, bothRifles: br, bareHead: br });
    a.setSkin(skin);
    actors.set(key, a);
  }
  return a;
}
/** Resolves when every rig and skin is drawn (the skin's file is loaded and bound). */
async function settled(a: Actor, skin: CharacterSkinId) {
  await a.ready;
  for (let i = 0; i < 600 && a.skin !== skin; i++) await new Promise((r) => setTimeout(r, 25));
}

type Pose =
  | "idle"
  | "aim"
  | "run"
  | "sprint"
  | "strafe"
  | "crouch"
  | "crouch-walk"
  | "reload"
  | "prone"
  | "crawl"
  | "swim"
  | "canopy"
  | "bike"
  | "zip"
  | "rappel"
  | "jump"
  | "death";
const POSES: Pose[] = [
  "idle",
  "aim",
  "run",
  "sprint",
  "strafe",
  "crouch",
  "crouch-walk",
  "reload",
  "prone",
  "crawl",
  "swim",
  "canopy",
  "bike",
  "zip",
  "rappel",
  "jump",
  "death",
];

/** Run the game's update for `t` seconds of a pose; the root ends where the motion took it. */
function pose(a: Actor, p: Pose, t = 1.2, extra: Parameters<Actor["update"]>[5] = {}) {
  a.root.position.set(0, 0, 0);
  a.root.rotation.set(0, 0, 0);
  const steps = Math.round(t * 60);
  const move = { run: 5.6, sprint: 7, strafe: 2.4, "crouch-walk": 1.4, crawl: 0.9 } as Record<
    string,
    number
  >;
  const v = move[p] ?? 0,
    sideways = p === "strafe";
  a.resetMotion(v, sideways ? 1 : 0, sideways ? 0 : -1);
  for (let i = 0; i <= steps; i++) {
    const now = i * (1000 / 60);
    if (sideways) a.root.position.x += v / 60;
    else a.root.position.z -= v / 60;
    if (p === "death") {
      const c = deathPose(Math.max(0, now - 200), 0, 0, a.deathClipMs);
      if (now > 200) a.root.position.y = c.height;
      a.update(1000 / 60, now, 0, now <= 200, false, now > 200 ? { death: c.progress } : {});
      continue;
    }
    const motion: Parameters<Actor["update"]>[5] =
      p === "prone" || p === "crawl"
        ? { prone: { t: 1 } }
        : p === "swim"
          ? { swim: true, primary: "none" }
          : p === "canopy"
            ? { canopy: { pullL: 0.35, pullR: 0.15, flare: 0, toggleY: 2.15 } }
            : p === "bike"
              ? {
                  seated: {
                    drop: 0.33,
                    lean: 0.32,
                    foot: [0.2, 0.3, -0.5],
                    handL: [-0.29, 1.0, -0.58],
                    handR: [0.29, 1.0, -0.58],
                    grip: { fingers: [0, 0, -1], back: [0, 1, 0] },
                  },
                  primary: "none",
                }
              : p === "zip"
                ? { zip: { handle: [0, 2.25, 0], reach: 1, tuck: 0.2 } }
                : p === "rappel"
                  ? {
                      // Braced on a wall 0.9 m ahead, the rope over an edge 3 m up.
                      rappel: {
                        clip: "idle" as const,
                        ms: now,
                        clip2: null,
                        ms2: 0,
                        mix: 0,
                        wall: 0.9,
                        lip: [0, 3, -0.9] as [number, number, number],
                      },
                      primary: "none" as const,
                    }
                  : p === "reload"
                    ? { reloading: true }
                    : p === "jump"
                      ? { airborne: true }
                      : {};
    if (p === "jump") a.root.position.y = 0.35;
    a.update(1000 / 60, now, p === "aim" ? -0.25 : 0, true, p === "crouch" || p === "crouch-walk", {
      ...motion,
      ...extra,
    });
  }
}

const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 500);
const VIEWS: Record<string, [number, number, number]> = {
  front: [0, 1.05, -5.4],
  back: [0, 1.15, 5.4],
  left: [-5.4, 1.05, 0],
  right: [5.4, 1.05, 0],
  diag: [3.6, 1.35, -3.9],
  "back-diag": [-3.6, 1.45, 3.9],
  above: [0.01, 6.2, 1.2],
  below: [3.6, -0.6, -2.6],
  close: [0.7, 1.55, -1.5],
  // Above and behind either side (the rappel seen from the rope's top, as a player above).
  "high-back-l": [-2.4, 3.2, 3.0],
  "high-back-r": [2.4, 3.2, 3.0],
  "hip-l": [-2.6, 1.0, 0.6],
  "hip-r": [2.6, 1.0, 0.6],
  // The seat close, sitting back on the rope: from behind and below, and either side low.
  "seat-under": [0.25, 0.1, 1.5],
  "seat-l": [-1.5, 0.5, 0.9],
  "seat-r": [1.5, 0.5, 0.9],
};
function aim(view: string, target: THREE.Vector3, zoom = 1) {
  const e = VIEWS[view] ?? VIEWS["front"]!;
  cam.position.set(target.x + e[0] / zoom, e[1] + (target.y - 0.9) * 0.5, target.z + e[2] / zoom);
  cam.lookAt(target.x, view === "close" ? 1.5 : view === "above" ? 0.4 : target.y, target.z);
}
function centre(a: Actor) {
  const box = new THREE.Box3().setFromObject(a.root);
  return box.isEmpty() ? new THREE.Vector3(0, 0.9, 0) : box.getCenter(new THREE.Vector3());
}

declare global {
  interface Window {
    ready: Promise<unknown>;
    skins: readonly string[];
    poses: readonly string[];
    show: (o: {
      seat: "A" | "B";
      skin: CharacterSkinId;
      pose?: Pose;
      view?: string;
      light?: Light;
      br?: boolean;
      /** Battle royale gear code: helmet + 4 × vest + 16 × backpack levels (match.ts). */
      gear?: number;
      /** Side by side: these skins in a row (the same rig and pose). */
      row?: CharacterSkinId[];
      /** Side by side: both rigs in the same skin (Police left, Terrorist right). */
      pair?: boolean;
      /** Turn the character(s), radians (0: facing the front camera). */
      yaw?: number;
      /** Slide the framing sideways (metres; positive puts the characters further right). */
      offsetX?: number;
      /** Tone-mapping exposure for this shot (light outfits want less than dark ones). */
      exposure?: number;
      /** Guns worn on the back (battle royale carry): [right of the pack, left of it]. */
      back?: [CarryGun | null, CarryGun | null];
      /** The gun in hand ("none": empty hands). */
      primary?: "ak47" | "m4" | "none";
      /** Frame this height (metres) instead of the character's middle (close-ups of the arms). */
      focusY?: number;
      /** Metres between side-by-side characters (default 1.25). */
      spacing?: number;
      zoom?: number;
      /** Look at this bone (by name) rather than the figure's centre. */
      at?: string;
      /** The camera at this offset from what it looks at, in place of the view. */
      eye?: [number, number, number];
      /** Debug: every inside (back) face drawn magenta, so a gap shows as a hole in the colour. */
      inside?: boolean;
    }) => Promise<{ tris: number; calls: number }>;
    /** Your own first-person gun and arms (the AK: Terrorist sleeves, the M4: Police) in a skin. */
    firstPerson: (o: {
      gun: "ak" | "m4";
      skin: CharacterSkinId;
      light?: Light;
    }) => Promise<unknown>;
    /**
     * The game's pose as the skin pipeline uses it (poses.mjs → art/blender/skins/game-poses.json):
     * per bone of the outfit's skeleton, the matrix (column-major) taking a vertex bound wholly to
     * it from the outfit's file to the posed character's own space (its feet at the origin).
     */
    posed: (o: {
      seat: "A" | "B";
      skin: CharacterSkinId;
      pose: Pose;
    }) => Promise<Record<string, number[]>>;
    bench: (o: {
      seat: "A" | "B" | "mixed";
      skin: CharacterSkinId;
      n: number;
      seconds: number;
    }) => Promise<unknown>;
    /**
     * A skin's levels of detail in the game's renderer (character-skin-mesh.ts OutfitLod): the
     * character seen from the front at `distance` metres through a `fov`° view (default 70, the
     * game's), and the level and triangles drawn.
     */
    lodProbe: (o: {
      seat: "A" | "B";
      skin: CharacterSkinId;
      distance: number;
      fov?: number;
    }) => Promise<{ level: number; tris: number; calls: number }>;
  }
}
window.skins = CHARACTER_SKIN_IDS;
window.poses = POSES;
// The worn gear's models (gear.glb, as the battle royale loads them; the stand-ins until then).
const gearLoader = new GLTFLoader();
gearLoader.setMeshoptDecoder(MeshoptDecoder);
window.ready = Promise.all([
  loadLocomotion(),
  loadDeathClip(),
  loadProneClip(),
  loadRappelClip(),
  loadGearModels(gearLoader, "/fps/br/models/gear.glb"),
]);

window.show = async ({
  seat,
  skin,
  pose: p = "idle",
  view = "front",
  light: l = "day",
  br = false,
  gear = 0,
  row,
  pair = false,
  yaw = 0,
  offsetX = 0,
  exposure,
  focusY,
  spacing = 1.25,
  zoom = 1,
  back,
  primary,
  at,
  eye,
  inside,
}) => {
  light(l);
  if (exposure !== undefined) renderer.toneMappingExposure = exposure;
  for (const a of actors.values()) a.root.removeFromParent();
  const list: ["A" | "B", CharacterSkinId][] = pair
    ? [
        ["A", skin],
        ["B", skin],
      ]
    : (row ?? [skin]).map((s) => [seat, s]);
  const shown: Actor[] = [];
  for (const [i, [rig, s]] of list.entries()) {
    const a = actor(rig, s, br);
    await settled(a, s);
    scene.add(a.root);
    pose(a, p, back ? 3 : 1.2, {
      ...(back ? { back, pack: 0 } : {}),
      ...(primary ? { primary } : {}),
    });
    a.root.position.x += (i - (list.length - 1) / 2) * spacing;
    a.root.rotation.y += yaw;
    if (br) fitCharacterGear(a, gear);
    // A skinned backpack's textures, before the picture (the game loads them on sight).
    if (br) await preloadBackpackSkin(packSkinOfGear(gear));
    shown.push(a);
  }
  const c = shown.length === 1 ? centre(shown[0]!) : new THREE.Vector3(0, 0.9, 0);
  c.x += offsetX;
  if (focusY !== undefined) c.y = focusY;
  if (inside)
    for (const a of shown) {
      const skinned: THREE.SkinnedMesh[] = [];
      a.root.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh && !o.userData.inside && o.visible)
          skinned.push(o as THREE.SkinnedMesh);
      });
      for (const m of skinned) {
        const back = new THREE.SkinnedMesh(
          m.geometry,
          new THREE.MeshBasicMaterial({ color: 0xff00ff, side: THREE.BackSide }),
        );
        back.userData.inside = true;
        back.bind(m.skeleton, m.bindMatrix);
        back.frustumCulled = false;
        m.parent!.add(back);
        back.position.copy(m.position);
        back.quaternion.copy(m.quaternion);
        back.scale.copy(m.scale);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats) mt.side = THREE.FrontSide;
      }
    }
  // A bone to look at, from an eye offset from it (close-ups: the seat on the rope).
  let bone: THREE.Object3D | undefined;
  if (at)
    shown[0]?.root.traverse((o) => {
      if (!bone && o.name.replace(/^mixamorig:?/, "").replace(/_\d+$/, "") === at) bone = o;
    });
  if (bone) bone.getWorldPosition(c);
  if (eye) {
    cam.position.set(c.x + eye[0], c.y + eye[1], c.z + eye[2]);
    cam.lookAt(c);
  } else aim(view, c, list.length > 1 ? zoom / (0.55 * list.length) : zoom);
  renderer.info.reset();
  renderer.render(scene, cam);
  return { tris: renderer.info.render.triangles, calls: renderer.info.render.calls };
};

window.lodProbe = async ({ seat, skin, distance, fov = 70 }) => {
  await window.show({ seat, skin });
  const a = actor(seat, skin, false);
  const c = centre(a);
  const was = cam.fov;
  cam.fov = fov;
  cam.updateProjectionMatrix();
  cam.position.set(c.x, c.y + 0.15, c.z - distance);
  cam.lookAt(c);
  renderer.info.reset();
  renderer.render(scene, cam);
  const info = { tris: renderer.info.render.triangles, calls: renderer.info.render.calls };
  let level = -1;
  a.root.traverse((o) => {
    if ((o as THREE.LOD).isLOD) level = (o as THREE.LOD).getCurrentLevel();
  });
  cam.fov = was;
  cam.updateProjectionMatrix();
  return { level, ...info };
};

window.posed = async ({ seat, skin, pose: p }) => {
  await window.show({ seat, skin, pose: p });
  const a = actor(seat, skin, false);
  let mesh: THREE.SkinnedMesh | null = null;
  a.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    // (The full outfit, also while its level of detail shows another: skinLod 0.)
    if (m.isSkinnedMesh && m.name === "skin-outfit" && (m.visible || m.userData["skinLod"] === 0))
      mesh = m;
  });
  if (!mesh) throw new Error(`no outfit for ${skin}`);
  const m: THREE.SkinnedMesh = mesh;
  a.root.updateMatrixWorld(true);
  const toRoot = a.root.matrixWorld
    .clone()
    .invert()
    .multiply(m.matrixWorld)
    .multiply(m.bindMatrixInverse);
  const out: Record<string, number[]> = {};
  m.skeleton.bones.forEach((b, i) => {
    const e = toRoot
      .clone()
      .multiply(b.matrixWorld)
      .multiply(m.skeleton.boneInverses[i]!)
      .multiply(m.bindMatrix);
    out[b.name] = e.elements.map((x) => Math.round(x * 1e5) / 1e5);
  });
  return out;
};

/**
 * Frame time with `n` operators running in place (the game's update and draw), after a warm-up.
 * Relative numbers only: headless software rendering is not a graphics card.
 */
window.bench = async ({ seat, skin, n, seconds }) => {
  light("day");
  for (const a of actors.values()) a.root.removeFromParent();
  const crowd: Actor[] = [];
  for (let i = 0; i < n; i++) {
    const s: "A" | "B" = seat === "mixed" ? (i % 2 ? "B" : "A") : seat;
    const a = createCharacter(s, null, kit, { worldRifle: true });
    a.setSkin(skin);
    crowd.push(a);
  }
  for (const [i, a] of crowd.entries()) {
    await settled(a, skin);
    scene.add(a.root);
    a.root.position.set((i % 10) * 1.3 - 6, 0, -Math.floor(i / 10) * 1.6 - 3);
    a.resetMotion(0, 0, -1);
  }
  cam.position.set(0, 4.5, 9);
  cam.lookAt(0, 0.8, -6);
  const frames: number[] = [];
  let now = 0;
  const t0 = performance.now();
  // Warm-up: shader compile and first uploads (reported apart: the spawn hitch).
  const w0 = performance.now();
  for (const a of crowd) a.update(16, now, 0, true, false);
  renderer.render(scene, cam);
  const firstFrame = performance.now() - w0;
  while (performance.now() - t0 < seconds * 1000) {
    const f0 = performance.now();
    now += 16.7;
    for (const a of crowd) a.update(16.7, now, 0, true, false);
    renderer.render(scene, cam);
    renderer.getContext().finish();
    frames.push(performance.now() - f0);
  }
  renderer.info.reset();
  renderer.render(scene, cam);
  const info = {
    calls: renderer.info.render.calls,
    tris: renderer.info.render.triangles,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
    programs: renderer.info.programs?.length ?? 0,
  };
  for (const a of crowd) {
    a.root.removeFromParent();
    a.dispose();
  }
  frames.sort((a, b) => a - b);
  const avg = frames.reduce((s, f) => s + f, 0) / frames.length;
  const worst1 = frames.slice(Math.floor(frames.length * 0.99));
  const low1 = worst1.reduce((s, f) => s + f, 0) / Math.max(1, worst1.length);
  return {
    n,
    skin,
    seat,
    frames: frames.length,
    avgMs: avg,
    fps: 1000 / avg,
    low1Fps: 1000 / low1,
    firstFrameMs: firstFrame,
    ...info,
  };
};

const fpCam = new THREE.PerspectiveCamera(60, W / H, 0.01, 100);
fpCam.layers.enableAll();
for (const l of [hemi, sun, lamp]) l.layers.enableAll();
const fpViews = new Map<string, ReturnType<typeof createAuthoredViewmodel>>();
let knifeView: { g: THREE.Group; v: ReturnType<typeof createKarambitViewmodel> } | null = null;
window.firstPerson = async ({ gun, skin, light: l = "day" }) => {
  light(l);
  for (const a of actors.values()) a.root.removeFromParent();
  scene.add(fpCam);
  for (const v of fpViews.values()) v.root.visible = false;
  if (gun === "knife") {
    // The Karambit's arms (karambit-viewmodel.ts), posed at rest as in battle royale.
    knifeView ??= (() => {
      const g = new THREE.Group();
      fpCam.add(g);
      return { g, v: createKarambitViewmodel(g, M4_VIEWMODEL) };
    })();
    await knifeView.v.ready;
    knifeView.v.root.visible = true;
    setFirstPersonSkin(skin);
    for (let i = 0; i < 90; i++) {
      const pose = knifeView.v.animator!.update({
        dt: 1 / 60,
        equipped: true,
        moving: 0,
        walking: false,
        backward: false,
        strafe: 0,
        airborne: false,
        reducedMotion: false,
      });
      knifeView.v.pose(pose);
      const vp = pose.viewPosition;
      knifeView.g.position.set(vp.x, vp.y, vp.z);
    }
    fpCam.position.set(0, 1.6, 0);
    fpCam.rotation.set(0, 0, 0);
    fpCam.updateMatrixWorld(true);
    renderer.render(scene, fpCam);
    return { gun, skin };
  }
  if (knifeView) knifeView.v.root.visible = false;
  let view = fpViews.get(gun);
  if (!view) {
    const holder = new THREE.Group();
    // Where the 1v1 renderer holds the first-person weapon (renderer.ts weaponGroup).
    holder.position.set(0.24, -0.3, -0.48);
    fpCam.add(holder);
    view = createAuthoredViewmodel(holder, true, gun === "m4" ? M4_VIEWMODEL : AK_VIEWMODEL);
    fpViews.set(gun, view);
    await view.ready;
  }
  view.root.visible = true;
  setFirstPersonSkin(skin);
  fpCam.position.set(0, 1.6, 0);
  fpCam.rotation.set(0, 0, 0);
  fpCam.updateMatrixWorld(true);
  renderer.render(scene, fpCam);
  return { gun, skin };
};

// Interactive panel (?ui): pick and look round.
if (new URLSearchParams(location.search).has("ui")) {
  const state = {
    seat: "A" as "A" | "B",
    skin: "shadow_operator" as CharacterSkinId,
    pose: "idle" as Pose,
    light: "day" as Light,
    br: false,
    gear: 0,
    side: false,
    yaw: 0,
    zoom: 1,
  };
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;top:8px;left:8px;background:#000a;color:#fff;font:12px sans-serif;padding:8px;display:grid;gap:4px";
  const select = (label: string, values: readonly string[], key: keyof typeof state) => {
    const s = document.createElement("select");
    for (const v of values) s.add(new Option(`${label}: ${v}`, v));
    s.value = String(state[key]);
    s.onchange = () => {
      (state as Record<string, unknown>)[key] =
        key === "gear"
          ? Number(s.value)
          : key === "br" || key === "side"
            ? s.value === "true"
            : s.value;
      void redraw();
    };
    panel.append(s);
  };
  select("rig", ["A", "B"], "seat");
  select("skin", CHARACTER_SKIN_IDS, "skin");
  select("pose", POSES, "pose");
  select("light", Object.keys(LIGHTS), "light");
  select("battle royale", ["false", "true"], "br");
  select("gear", ["0", "1", "5", "21", "42", "63"], "gear");
  select("side by side", ["false", "true"], "side");
  document.body.append(panel);
  const redraw = async () => {
    await window.show({
      seat: state.seat,
      skin: state.skin,
      pose: state.pose,
      light: state.light,
      br: state.br,
      gear: state.gear,
      ...(state.side ? { row: [...CHARACTER_SKIN_IDS] } : {}),
      zoom: state.zoom,
    });
  };
  let drag: number | null = null;
  renderer.domElement.onpointerdown = (e) => (drag = e.clientX);
  window.onpointerup = () => (drag = null);
  window.onpointermove = (e) => {
    if (drag === null) return;
    state.yaw += (e.clientX - drag) * 0.01;
    drag = e.clientX;
    for (const a of actors.values()) a.root.rotation.y = state.yaw;
    renderer.render(scene, cam);
  };
  renderer.domElement.onwheel = (e) => {
    state.zoom = Math.min(4, Math.max(0.5, state.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    void redraw();
  };
  void window.ready.then(redraw);
}
