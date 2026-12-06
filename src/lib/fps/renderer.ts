import { disposeFirstPersonSkins, setFirstPersonSkin } from "./first-person-skin";
import { readStrikeBinds, strikeKey, type StrikeBinds } from "./key-bindings";
import { warmPrograms } from "./program-warmup";
import { clampPitch, mouseLook, moveAxes, PITCH_LIMIT, wrapYaw } from "@/lib/fps/look";
import { isMacOS, MouseResampler } from "@/lib/fps/mouse-resample";
import * as THREE from "three";
import { isKarambitInspect } from "./karambit-animator";
import { SHOT_AT_GAP_MS, SHOT_AT_M } from "./shot-awareness";
import { createPerfOverlay } from "./perf-overlay";
import { cycleEquipment } from "./equipment-cycle";
import type { ArenaLoadProgress } from "./loading";
import { EYE_HEIGHT, STEP_HEIGHT, eyeHeight } from "./map";
import { DEFAULT_MAP_ID, getMap } from "./maps/registry";
import { createMapEnvironment } from "./maps/environments";
import type { Input, MatchState, Player, Seat, Weapon } from "./protocol";
import { predictMovement, TICK_MS, WEAPONS } from "./simulation";
import { createCharacter } from "./character";
import { characterSide } from "./sides";
import { COMBAT_VERSION, KNIFE, recoveryProfile } from "./combat";
import { createBloodEffects } from "./blood-effects";
import { HANDLING, decay, recoverRecoil, shotRecoil, frameDelta } from "./handling";
import { anchorHit, createImpactEffects } from "./impacts";
import { decalDepthOffset } from "./maps/depth-layers";
import { createWeaponKit, AK_MUZZLE } from "./weapon";
import {
  AirbornePresentation,
  StepPresentation,
  CameraCorrection,
  CameraStance,
  CameraVertical,
  FrameMotion,
  JumpPresentation,
  RemotePresentation,
  RenderBudget,
} from "./presentation";
import { capturePointer } from "./pointer-capture";
import { TriggerFeedback } from "./trigger-feedback";
import { createViewHands } from "./view-hands";
import { createMuzzleFlash } from "./muzzle-flash";
import {
  AK_VIEWMODEL,
  AWP_POLICE_VIEWMODEL,
  AWP_TERRORIST_VIEWMODEL,
  createAuthoredViewmodel,
  DEAGLE_POLICE_VIEWMODEL,
  DEAGLE_TERRORIST_VIEWMODEL,
  HUNTING_POLICE_VIEWMODEL,
  HUNTING_TERRORIST_VIEWMODEL,
  M4_VIEWMODEL,
  MP5_POLICE_VIEWMODEL,
  MP5_TERRORIST_VIEWMODEL,
  SPAS12_POLICE_VIEWMODEL,
  SPAS12_TERRORIST_VIEWMODEL,
} from "./authored-viewmodel";
import { SPAS12_INSPECT, SPAS12_INSPECT_MS, SPAS12_VIEWMODEL_REST } from "./spas12-animation";
import { shellReloadClip } from "./shotgun-client";
import { MP5_VIEWMODEL_REST } from "./mp5-animation";
import { DEAGLE_VIEWMODEL_REST } from "./deagle-animation";
import { DEAGLE } from "./sidearm";
import {
  AWP_VIEWMODEL_REST,
  boltPose,
  RELOAD_BOLT,
  SHOT_BOLT,
  type BoltPose,
} from "./awp-animation";
import { AWP_TIMELINE } from "./awp-timeline";
import { drawnGun, primaryStats } from "./simulation";
import { createKarambitViewmodel, KARAMBIT_VIEWMODEL_REST } from "./karambit-viewmodel";
import type { KarambitControls } from "./karambit-animator";
import {
  AK_CASING,
  casingPoolOf,
  createShellCasings,
  DEAGLE_CASING,
  M4_CASING,
  MP5_CASING,
  SPAS12_CASING,
} from "./shell-casings";
import { INSPECT_MS, M4_INSPECT, sampleVec } from "./reload-animation";
import { REMOTE_DELAY_MS, SnapshotClock, PlaybackDelay, boundedPlaybackMs } from "./network";
import { createViewmodelMotion } from "./viewmodel-motion";
import { deathPose, deathSupport } from "./death-presentation";
import {
  AWP,
  boltAction,
  HUNTING,
  MP5,
  primaryOf,
  sniperOf,
  SPAS12,
  type Primary,
} from "./primary";
import { AwpScope } from "./awp-scope";
import { createGrenadeClient } from "./grenades/grenade-client";
import type { GrenadeCue } from "./audio";
import type { GrenadeSoundOptions } from "./grenades/grenade-audio";
import { throwKindOf, type GrenadeType, type ThrowKind } from "./grenades/rules";
import { releaseSharedRifleTextures } from "./rifle-materials";
import { releaseWeaponSkins } from "./weapon-skin-material";
import { skinForGun } from "./weapon-skins";
import { litLookup } from "./shared-release";
import { startSkinPipeline } from "./skin-pipeline";

/**
 * World camera vertical FOV. 70° ≈ 102° horizontal at 16:9 — between CS:GO (≈106°) and COD
 * (≈96–100°); opponents read ~13% larger than at the previous 78° without changing hitboxes.
 */
export const WORLD_FOV = 70;
/** Authored AK rest framing in the 60° viewmodel camera: right-hand pivot, chunky receiver. */
// Hip-fire bore converges on the centered aim ray at 10 m. The old 0.24 rad
// yaw pointed past the reticle to its left after the authored rifle changed.
export const VIEWMODEL_REST = { x: 0.14, y: -0.12, z: -0.2, pitch: 0.012, yaw: 0.014, roll: -0.05 };
/**
 * Police M4A1 rest framing (its own; the AK's above is unchanged): lower-right, muzzle toward
 * the screen centre, carry handle below the crosshair, both hands and the white sleeves in
 * view. Yaw/pitch converge the bore on the aim ray at 10 m like the AK.
 */
export const M4_VIEWMODEL_REST = {
  x: 0.14,
  y: -0.12,
  z: -0.2,
  pitch: 0.012,
  yaw: 0.014,
  roll: -0.05,
};
/** Suppressed muzzle: a small, dim flash and little smoke (the AK keeps its full flash). */
const SUPPRESSED_FLASH = { scale: 0.42, light: 0.7, smoke: 0.45 };

export type ArenaFrame = {
  state: MatchState;
  visibility?: Record<Seat, boolean>;
  serverNow: number;
  poseAt?: number;
  /** Opponent poses from physics steps since the previous snapshot (redacted when hidden). */
  trail?: Array<{ poseAt: number; pose?: Partial<Player> }>;
  settled: boolean;
  settlementPending: boolean;
};
export type ArenaControls = {
  diagnostics: () => {
    camera: number[];
    calls: number;
    triangles: number;
    frameMs: number;
    cpuMs: number;
    geometries: number;
    textures: number;
    programs: number;
    pixelRatio: number;
    opponentVisible: boolean;
    opponentModel: string;
    opponentPoseAt: number;
    opponentStance: number;
    opponentPlaybackErrorMs: number;
    playbackMs: number;
    drawnPlaybackMs: number;
    opponentPosition: number[] | null;
    /** World height of the drawn opponent's head (null: not drawn). */
    opponentHeadY: number | null;
    renderFrames: number;
    renderIntervalMs: number;
  };
  audioPresentation: () => { yaw: number; poseAt: number };
  ready: Promise<void>;
  setSensitivity: (value: number) => void;
  setKeyBindings: (value: StrikeBinds) => void;
  /** Reduced motion: smaller viewmodel camera choreography and movement layers. */
  setReducedMotion: (reduced: boolean) => void;
  snapshot: (frame: ArenaFrame, seat: Seat | null) => void;
  lock: () => Promise<void>;
  dispose: () => void;
  suspend: (paused: boolean) => void;
};

/** Rendering is disposable and cosmetic. Only validated server snapshots determine damage and results. */
export function mountArena(
  host: HTMLElement,
  send: (input: Input) => void,
  onLock: (locked: boolean) => void,
  onLocalShot?: (weapon: Weapon, seq: number, primary?: Primary) => void,
  onLoadProgress?: (progress: ArenaLoadProgress) => void,
  /** The match's map (registry id; absent means Dustfront). Unknown ids throw. */
  options: {
    mapId?: string | null;
    /** First-person Karambit animation sound cues (equip, flip, spin, catch, slash, stab…). */
    onKnifeCue?: (cue: string) => void;
    /** Own hit on an opponent confirmed (the hit marker shows): its sound. */
    onHitConfirmed?: () => void;
    /** An opponent's bullet struck within SHOT_AT_M of the player: its sound. */
    onShotAt?: () => void;
    /** AWP zoom edges (true: zooming in), for the scope sounds. */
    onScope?: (entering: boolean) => void;
    /** Grenade sounds (own handling centred; world sounds with a bearing and a gain). */
    onGrenadeSound?: (cue: GrenadeCue, options: GrenadeSoundOptions) => void;
  } = {},
): ArenaControls {
  const map = getMap(options.mapId);
  const lighting = map.presentation.lighting;
  onLoadProgress?.({ value: 10, label: "Preparing graphics" });
  const scene = new THREE.Scene();
  // The weapon pass needs only its rig and lights. Re-traversing the entire
  // arena for this second pass wastes matrix, skeleton and light setup work.
  const viewScene = new THREE.Scene();
  scene.background = new THREE.Color(lighting.background);
  // The map's haze (Dustfront: warm and dusty, starting beyond the 40 m playable area).
  scene.fog = new THREE.Fog(lighting.fog.color, lighting.fog.near, lighting.fog.far);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: "high-performance",
    // Not on a Mac (isMacOS: frames out of step with the screen).
    desynchronized: !isMacOS(),
  });
  if (!context) throw new Error("WebGL 2 is unavailable in this browser");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    antialias: true,
    powerPreference: "high-performance",
  });
  const budget = new RenderBudget();
  const cameraStance = new CameraStance();
  const cameraVertical = new CameraVertical();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = lighting.exposure;
  host.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(WORLD_FOV, 1, 0.06, map.presentation.viewDistance);
  // Character skins (skin-pipeline.ts): readied a frame at a time before they are first drawn
  // (a skin first seen froze one frame for 100–300 ms), kept for the match (half time swaps them
  // between the two bodies), put on one a frame.
  const skins = startSkinPipeline({
    renderer,
    camera,
    scene,
    views: () => ({ scene: viewScene, camera: viewCamera }),
  });
  const viewCamera = new THREE.PerspectiveCamera(60, 1, 0.03, 8);
  viewCamera.layers.set(1);
  camera.rotation.order = "YXZ";
  camera.position.set(0, EYE_HEIGHT, map.spawns.A.z);
  scene.add(camera);
  const hemisphere = new THREE.HemisphereLight(
    lighting.hemisphere.sky,
    lighting.hemisphere.ground,
    lighting.hemisphere.intensity,
  );
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(lighting.sun.color, lighting.sun.intensity);
  // Across the arena diagonal, so neither spawn looks straight into the sun.
  sun.position.set(...lighting.sun.position);
  sun.castShadow = true;
  // Static (rendered once after load), so the shadow map is a one-off cost (Dustfront: 2048
  // texels over ±26 m, ~2.4 cm per texel).
  const shadow = map.presentation.shadow;
  sun.shadow.mapSize.set(shadow.mapSize, shadow.mapSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = shadow.far;
  sun.shadow.camera.left = -shadow.extent;
  sun.shadow.camera.right = shadow.extent;
  sun.shadow.camera.top = shadow.extent;
  sun.shadow.camera.bottom = -shadow.extent;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  const logoCanvas = document.createElement("canvas");
  logoCanvas.width = 1024;
  logoCanvas.height = 384;
  const logo = logoCanvas.getContext("2d")!;
  logo.fillStyle = "#100a20";
  logo.fillRect(0, 0, 1024, 384);
  logo.fillStyle = "#a245ff";
  logo.beginPath();
  logo.moveTo(0, 384);
  logo.lineTo(320, 0);
  logo.lineTo(365, 0);
  logo.lineTo(45, 384);
  logo.fill();
  logo.textAlign = "center";
  logo.font = "italic 900 160px sans-serif";
  logo.fillStyle = "#eee6ff";
  logo.fillText("PVP", 512, 205);
  logo.font = "italic 700 64px sans-serif";
  logo.fillStyle = "#af5bff";
  logo.fillText("spinArena", 512, 285);
  const logoTexture = new THREE.CanvasTexture(logoCanvas);
  logoTexture.colorSpace = THREE.SRGBColorSpace;
  let artDisposed = false;
  new THREE.ImageLoader().load("/brand/arena-logo-email.png", (image) => {
    if (artDisposed) return;
    logo.fillStyle = "#0c0818";
    logo.fillRect(0, 0, 1024, 384);
    const gradient = logo.createLinearGradient(0, 384, 1024, 0);
    gradient.addColorStop(0, "#5424a0");
    gradient.addColorStop(0.5, "#170c31");
    gradient.addColorStop(1, "#271044");
    logo.fillStyle = gradient;
    logo.beginPath();
    logo.moveTo(0, 384);
    logo.lineTo(250, 0);
    logo.lineTo(310, 0);
    logo.lineTo(60, 384);
    logo.fill();
    logo.drawImage(image, 200, 24, 624, 332);
    logoTexture.needsUpdate = true;
  });
  const branding = new THREE.MeshStandardMaterial({
    map: logoTexture,
    emissive: 0x442066,
    emissiveMap: logoTexture,
    emissiveIntensity: 0.7,
    roughness: 0.65,
  });
  const environment = createMapEnvironment(scene, map);
  // The arena is static. Compose its local transforms once, not every render pass.
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) object.matrixAutoUpdate = false;
  });
  const impacts = createImpactEffects(scene);
  const blood = createBloodEffects(scene, map, impacts);
  const woundAt = { x: 0, y: 0, z: 0 };
  // Capture the arena once for rough metallic reflections, excluding all players. Re-captured
  // once the authored map replaces the blockout (before Ready), never per frame.
  let reflections: THREE.WebGLRenderTarget | undefined;
  const captureReflections = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const hidden = Object.values(characters).map((c) => [c.root, c.root.visible] as const);
    for (const [root] of hidden) root.visible = false;
    const next = pmrem.fromScene(scene, 0.04, 0.1, 100);
    for (const [root, visible] of hidden) root.visible = visible;
    pmrem.dispose();
    reflections?.dispose();
    reflections = next;
    scene.environment = next.texture;
    viewScene.environment = scene.environment;
  };
  const weaponKit = createWeaponKit();
  const characters = {
    A: createCharacter("A", branding, weaponKit),
    B: createCharacter("B", branding, weaponKit),
  };
  const actorFor = (player: Seat) => characters[state ? characterSide(state, player) : player];
  scene.add(characters.A.root, characters.B.root);
  captureReflections();
  scene.environmentIntensity = lighting.environmentIntensity;
  viewScene.environmentIntensity = scene.environmentIntensity;
  viewScene.fog = scene.fog;
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = shadowCanvas.height = 64;
  const shadowPen = shadowCanvas.getContext("2d")!,
    shade = shadowPen.createRadialGradient(32, 32, 2, 32, 32, 32);
  shade.addColorStop(0, "rgba(0,0,0,.32)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  shadowPen.fillStyle = shade;
  shadowPen.fillRect(0, 0, 64, 64);
  const contactTexture = new THREE.CanvasTexture(shadowCanvas);
  const contactMaterial = new THREE.MeshBasicMaterial({
    map: contactTexture,
    transparent: true,
    depthWrite: false,
    ...decalDepthOffset(1),
  });
  const contactShadows = {} as Record<Seat, THREE.Mesh>;
  const shadowRotation = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI / 2,
  );
  const shadowPosition = new THREE.Vector3();
  for (const [side, actor] of Object.entries(characters)) {
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), contactMaterial);
    contact.name = "contact-shadow";
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.008;
    actor.root.add(contact);
    contactShadows[side as Seat] = contact;
  }
  characters.A.root.visible = false;
  characters.B.root.visible = false;
  const weaponGroup = new THREE.Group();
  weaponGroup.name = "first-person-weapon";
  viewCamera.add(weaponGroup);
  viewScene.add(viewCamera);
  weaponGroup.position.set(0.24, -0.3, -0.48);
  const rifle = weaponKit.rifle();
  // The shoulder stock sits behind the eye in a first-person stance.
  const shoulderStock = rifle.getObjectByName("stock")!;
  shoulderStock.scale.z = 0.5;
  shoulderStock.position.z = 0.08;
  weaponGroup.add(rifle);
  const magazine = rifle.getObjectByName("curved-magazine")!,
    chargingHandle = rifle.getObjectByName("charging-handle")!;
  rifle.traverse((object) => {
    object.layers.set(1);
    if (object instanceof THREE.Mesh) object.castShadow = false;
  });
  const muzzle = createMuzzleFlash();
  weaponGroup.add(muzzle.root);
  const smokeMaterial = new THREE.MeshBasicMaterial({
    color: 0xbcb3cb,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const smoke = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 5), smokeMaterial);
  smoke.layers.set(1);
  weaponGroup.add(smoke);
  const flashLight = new THREE.PointLight(0xffb35f, 0, 2);
  flashLight.layers.set(1);
  weaponGroup.add(flashLight);
  const viewLight = new THREE.HemisphereLight(0xe4eaff, 0x392346, 1.8);
  viewLight.layers.set(1);
  viewScene.add(viewLight);
  const viewSun = new THREE.DirectionalLight(0xffe0c6, 3);
  viewSun.position.set(-1, 3, 2);
  viewSun.layers.set(1);
  viewScene.add(viewSun);
  // Cool rim light from behind-right separates gloves, forearm and steel edges from the map.
  const viewRim = new THREE.DirectionalLight(0xbfd6ff, 1.6);
  viewRim.position.set(2, 1.4, -2.5);
  viewRim.layers.set(1);
  viewScene.add(viewRim);
  const weaveCanvas = document.createElement("canvas");
  weaveCanvas.width = weaveCanvas.height = 128;
  const weavePen = weaveCanvas.getContext("2d")!,
    weavePixels = weavePen.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const offset = (y * 128 + x) * 4;
      const value = 105 + ((x + y) % 4 < 2 ? 40 : 0) + Math.sin(x * 0.23 + y * 0.13) * 10;
      for (let c = 0; c < 3; c++) weavePixels.data[offset + c] = value;
      weavePixels.data[offset + 3] = 255;
    }
  weavePen.putImageData(weavePixels, 0, 0);
  const weave = new THREE.CanvasTexture(weaveCanvas);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.repeat.set(3, 5);
  const glove = new THREE.MeshStandardMaterial({
    color: 0x121218,
    roughness: 0.82,
    bumpMap: weave,
    bumpScale: 0.001,
  });
  const sleeve = new THREE.MeshStandardMaterial({
    color: 0x171922,
    roughness: 0.91,
    bumpMap: weave,
    bumpScale: 0.0018,
  });
  const hands = createViewHands(glove, sleeve);
  weaponGroup.add(hands.root);
  // The Terrorist side keeps the AK; the Police side carries the M4A1. Sides swap at halftime,
  // so both are prepared before Ready and switching never compiles shaders mid-match.
  const authoredViews = {
    ak: createAuthoredViewmodel(weaponGroup),
    m4: createAuthoredViewmodel(weaponGroup, true, M4_VIEWMODEL),
    // The AWP (spawn buy menu) on each team's arms; prepared before Ready like the rifles.
    awpT: createAuthoredViewmodel(weaponGroup, true, AWP_TERRORIST_VIEWMODEL),
    awpP: createAuthoredViewmodel(weaponGroup, true, AWP_POLICE_VIEWMODEL),
    // The MP5 (spawn buy menu) and the Desert Eagle (sidearm, 2) on each team's arms.
    mp5T: createAuthoredViewmodel(weaponGroup, true, MP5_TERRORIST_VIEWMODEL),
    mp5P: createAuthoredViewmodel(weaponGroup, true, MP5_POLICE_VIEWMODEL),
    deagleT: createAuthoredViewmodel(weaponGroup, true, DEAGLE_TERRORIST_VIEWMODEL),
    deagleP: createAuthoredViewmodel(weaponGroup, true, DEAGLE_POLICE_VIEWMODEL),
    // The Hunting Rifle (the AWP's rig and clips) and the SPAS-12 (spawn buy menu).
    huntT: createAuthoredViewmodel(weaponGroup, true, HUNTING_TERRORIST_VIEWMODEL),
    huntP: createAuthoredViewmodel(weaponGroup, true, HUNTING_POLICE_VIEWMODEL),
    spasT: createAuthoredViewmodel(weaponGroup, true, SPAS12_TERRORIST_VIEWMODEL),
    spasP: createAuthoredViewmodel(weaponGroup, true, SPAS12_POLICE_VIEWMODEL),
  };
  /** The inspection's length: the SPAS-12 has its own (spas12-animation.ts). */
  const inspectMs = () => (authoredView.variant === "spas12" ? SPAS12_INSPECT_MS : INSPECT_MS);
  /** A gun slot (primary or sidearm) is drawn: the authored gun view is in the hands. */
  const isGun = (w: Weapon) => w === "rifle" || w === "sidearm";
  let authoredView = authoredViews.ak;
  // The Karambit (secondary slot) on each team's own arms: Police steel-blue duty sleeve,
  // Terrorist snow-camo smock sleeve. Same Blender clips on both.
  const knifeViews = {
    ak: createKarambitViewmodel(weaponGroup, AK_VIEWMODEL),
    m4: createKarambitViewmodel(weaponGroup, M4_VIEWMODEL),
  };
  let knifeView = knifeViews.ak;
  // Grenades (4): on each team's own arms, plus every grenade, cloud and fire in the world.
  const grenades = createGrenadeClient({
    scene,
    viewCamera,
    map,
    variants: { police: M4_VIEWMODEL, terrorist: AK_VIEWMODEL },
    sound: (cue, o) => options.onGrenadeSound?.(cue, o),
  });
  for (const view of Object.values(knifeViews))
    void view.ready.then(() => {
      // The F inspections play silent in the 1v1 (owner, 2026-11-13: "remove the inspect pling").
      if (view.animator)
        view.animator.onCue = (cue, clip) => {
          if (!isKarambitInspect(clip)) options.onKnifeCue?.(cue);
        };
    });
  /** Local knife swing presentation, gated like the server (draw time, shared cooldown). */
  let knifeReadyAt = 0,
    knifeDrawnAt = 0,
    lastKnifeEquipped = false;
  /** `side` is the character side (A Police, B Terrorist), which swaps at halftime. */
  const selectViewmodel = (side: Seat | null, primary: Primary = "rifle", sidearm = false) => {
    const police = side === "A";
    const chosen = sidearm
      ? police
        ? authoredViews.deagleP
        : authoredViews.deagleT
      : primary === "awp"
        ? police
          ? authoredViews.awpP
          : authoredViews.awpT
        : primary === "mp5"
          ? police
            ? authoredViews.mp5P
            : authoredViews.mp5T
          : primary === "hunting"
            ? police
              ? authoredViews.huntP
              : authoredViews.huntT
            : primary === "spas12"
              ? police
                ? authoredViews.spasP
                : authoredViews.spasT
              : police
                ? authoredViews.m4
                : authoredViews.ak;
    knifeView = side === "A" ? knifeViews.m4 : knifeViews.ak;
    grenades.setTeam(side === "A" ? "police" : "terrorist");
    for (const view of Object.values(knifeViews)) if (view !== knifeView) view.root.visible = false;
    if (chosen === authoredView) return;
    authoredView.update(false, 0, 0);
    authoredView = chosen;
    inspectStart = -Infinity;
    // Drawing the AWP, MP5 or Deagle (bought, switched to, or the side swapped): it comes up
    // from below.
    if (chosen.variant !== "ak" && chosen.variant !== "m4") drawStart = performance.now();
    for (const pool of Object.values(casingPools)) pool.clear();
  };
  /** Ejected cases per rifle: 5.56 brass for the M4, 7.62×39 brass for the AK. */
  const casingPools = {
    m4: createShellCasings(1, M4_CASING),
    ak: createShellCasings(1, AK_CASING),
    // 9 mm for the MP5, .50 AE for the Desert Eagle.
    mp5: createShellCasings(1, MP5_CASING),
    deagle: createShellCasings(1, DEAGLE_CASING),
    // The SPAS-12 throws out a whole 12 gauge hull.
    spas12: createShellCasings(1, SPAS12_CASING),
  };
  for (const pool of Object.values(casingPools)) viewScene.add(pool.mesh);
  let skinReloading = false,
    skinKills = -1;
  let inspectStart = -Infinity,
    drawStart = -Infinity,
    /** Client time of the last presented AWP shot (bolt cycle and case ejection). */
    awpShotAt = -Infinity,
    awpEjected = true,
    /** The SPAS-12's reload: begun on an empty tube; last seen loading; broken off by a shot. */
    shellEmpty = false,
    shellWasLoading = -Infinity,
    shellBrokenAt = -Infinity,
    lastRifleDrawn = false,
    lastPrimary: Primary | null = null;
  const ejectAt = new THREE.Vector3(),
    ejectRight = new THREE.Vector3(),
    ejectUp = new THREE.Vector3(),
    ejectBack = new THREE.Vector3();
  /** Local rifle shot: eject a case from the port (visual only). */
  const ejectCase = (now: number) => {
    if (!isGun(weapon)) return;
    if (!authoredView.ejectionPort(ejectAt)) return;
    weaponGroup.updateWorldMatrix(true, false);
    weaponGroup.localToWorld(ejectAt);
    ejectRight.set(1, 0, 0).transformDirection(weaponGroup.matrixWorld);
    ejectUp.set(0, 1, 0).transformDirection(weaponGroup.matrixWorld);
    ejectBack.set(0, 0, 1).transformDirection(weaponGroup.matrixWorld);
    casingPools[
      authoredView.variant === "spas12" ? "spas12" : casingPoolOf(authoredView.variant)
    ].emit(ejectAt, ejectRight, ejectUp, ejectBack, now);
  };
  let preparedAssets = 0;
  const visualReady = Promise.all(
    [
      authoredViews.ak.ready,
      authoredViews.m4.ready,
      authoredViews.awpT.ready,
      authoredViews.awpP.ready,
      authoredViews.mp5T.ready,
      authoredViews.mp5P.ready,
      authoredViews.deagleT.ready,
      authoredViews.deagleP.ready,
      authoredViews.huntT.ready,
      authoredViews.huntP.ready,
      authoredViews.spasT.ready,
      authoredViews.spasP.ready,
      knifeViews.ak.ready,
      knifeViews.m4.ready,
      grenades.ready,
      characters.A.ready,
      characters.B.ready,
      environment.ready,
    ].map((asset) =>
      asset.then(() => {
        if (!stopped)
          onLoadProgress?.({
            value: 15 + ++preparedAssets * 10,
            label: "Preparing map, operators and weapons",
          });
      }),
    ),
  ).then(async () => {
    if (stopped) return;
    // The authored map is static: compose its transforms once, then reflect and shadow it.
    scene.updateMatrixWorld(true);
    captureReflections();
    // Cache static arena shadows; moving characters have inexpensive contact shadows.
    for (const actor of Object.values(characters))
      actor.root.traverse((object) => {
        if (object instanceof THREE.Mesh) object.castShadow = false;
      });
    renderer.shadowMap.needsUpdate = true;
    onLoadProgress?.({ value: 80, label: "Compiling arena graphics" });
    // The skins already asked for go on now, behind the loading screen (skin-pipeline.ts).
    await skins.settled(3000);
    if (stopped) return;
    // Prepare hidden combat effects and both lighting variants before Ready.
    // compileAsync uses parallel shader compilation where the driver supports it.
    // Both team models must be ready for halftime, even if one is hidden in POV.
    const actors = Object.values(characters).map((actor) => ({
      root: actor.root,
      visible: actor.root.visible,
    }));
    let compiled: ReturnType<THREE.WebGLRenderer["compileAsync"]>;
    try {
      for (const actor of actors) actor.root.visible = true;
      compiled = renderer.compileAsync(scene, camera);
    } finally {
      for (const actor of actors) actor.root.visible = actor.visible;
    }
    await compiled;
    if (stopped) return;
    onLoadProgress?.({ value: 90, label: "Preparing weapon graphics" });
    // Shell casings are instanced meshes with no instances until the first shot, which the
    // compile skips: draw one of each for this compile, or the first shot of a match compiles
    // the brass shader mid-fight (render audit 2026-11-03).
    for (const pool of Object.values(casingPools)) pool.mesh.count = 1;
    // The grenade hands are hidden until 4 is pressed: show them for this compile too.
    grenades.prepareCompile(true);
    // The Karambit hands (both teams) are hidden until drawn: show them for this compile too.
    for (const view of Object.values(knifeViews)) view.prepareCompile(true);
    const viewCompiled = renderer.compileAsync(viewScene, viewCamera);
    grenades.prepareCompile(false);
    for (const view of Object.values(knifeViews)) view.prepareCompile(false);
    for (const pool of Object.values(casingPools)) pool.mesh.count = 0;
    await viewCompiled;
    if (stopped) return;
    warmPrograms(renderer);
    renderer.domElement.dataset["authoredModels"] =
      authoredViews.ak.loaded &&
      authoredViews.m4.loaded &&
      characters.A.loaded &&
      characters.B.loaded
        ? "ready"
        : "fallback";
    onLoadProgress?.({ value: 100, label: "Arena ready" });
  });
  // Floor PBR/environment reflections stay world anchored. A throttled planar
  // capture reused a stale projection and made the floor swim during mouse look.
  let recoilPitch = 0,
    recoilYaw = 0,
    kick = 0,
    shotIndex = 0,
    confirmedShot = -1e12,
    lastEventId = -1;
  let smokeUntil = 0,
    landKick = 0,
    wasAirborne = false,
    lookX = 0,
    lookY = 0;
  const viewmodelMotion = createViewmodelMotion();
  let lastServerOffset = 0;
  const crosshair = host.parentElement?.querySelector<HTMLElement>(".duel-crosshair");
  const hitMarker = host.parentElement?.querySelector<HTMLElement>(".duel-hit-marker");
  /** When the last "being shot at" cue played (shot-awareness.ts). */
  let shotAtAt = -Infinity;
  /** AWP 4× zoom (right mouse); the lens overlay is a sibling element of the canvas host. */
  const scope = new AwpScope();
  const scopeOverlay = host.parentElement?.querySelector<HTMLElement>(".awp-scope");
  let scopeOn = false,
    lastOverlay = false,
    lastFov = WORLD_FOV,
    lastAwpCrosshair = false;
  /** The local player's primary (rifle slot): the AWP or the side's rifle. */
  const ownPrimary = (): Primary => (state && seat ? primaryOf(state.players[seat]) : "rifle");
  const renderedWeaponFor = (): Weapon =>
    grenades.up
      ? "grenade"
      : state && seat && state.players[seat].weapon !== "grenade"
        ? state.players[seat].weapon
        : weapon === "grenade"
          ? "rifle"
          : weapon;
  let state: MatchState | null = null,
    seat: Seat | null = "A",
    predicted: Player | null = null;
  let pending: Input[] = [],
    seq = -1,
    yaw = 0,
    pitch = 0,
    weapon: Weapon = "rifle",
    /** The grenade type drawn while `weapon` is "grenade". */
    nade: GrenadeType = "he",
    fire = false,
    fireLatched = false,
    /** Right mouse held: the knife's secondary attack (stab). */
    alt = false,
    altLatched = false,
    reducedMotion =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
    flashPending = false,
    reload = false,
    jump = false;
  let binds = readStrikeBinds();
  const keys = new Set<string>();
  // Match the existing runtime's integer-millisecond tick; avoid steadily filling its command queue.
  const inputStepMs = Math.ceil(TICK_MS);
  let animation = 0,
    previous = performance.now(),
    accumulator = 0,
    muzzleUntil = 0,
    stopped = false,
    lastRound = 0;
  let visibility: Record<Seat, boolean> = { A: true, B: true };
  const correction = new CameraCorrection();
  const frameMotion = new FrameMotion(map);
  const jumpPresentation = new JumpPresentation();
  const triggerFeedback = new TriggerFeedback();
  const remoteMotion = new RemotePresentation(map);
  // In the air, as drawn (presentation.ts): by vertical speed, so a crate's top is ground.
  const ownAir = new AirbornePresentation(),
    remoteAir = new AirbornePresentation(),
    stepPresentation = new StepPresentation();
  const remoteClock = new SnapshotClock();
  const playbackDelay = new PlaybackDelay();
  let playbackMs = REMOTE_DELAY_MS;
  let drawnPlaybackMs = REMOTE_DELAY_MS;
  const remotePose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, at: 0, crouch: 0 };
  let renderPose: Player | null = null;
  const previewInput: Input = {
    v: 1,
    type: "input",
    seq: 0,
    forward: 0,
    strafe: 0,
    yaw: 0,
    pitch: 0,
    fire: false,
    reload: false,
    weapon: "rifle",
    jump: false,
    sprint: false,
    crouch: false,
  };
  const locked = () => document.pointerLockElement === renderer.domElement;
  let lastWheelSwitch = -Infinity;
  // The mouse's reports are spread evenly over the frames (mouse-resample.ts: a Mac's 120 Hz
  // screen against a ~125 Hz mouse or trackpad turned the view in uneven steps).
  const looker = new MouseResampler();
  const clear = () => {
    looker.reset();
    keys.clear();
    fire = false;
    fireLatched = false;
    alt = false;
    altLatched = false;
    flashPending = false;
    reload = false;
    jump = false;
    lastWheelSwitch = -Infinity;
  };
  let sensitivity = 1;
  const mouse = (e: MouseEvent) => {
    if (!locked()) return;
    looker.push(e.movementX, e.movementY, e.timeStamp);
  };
  /** Turn the view by this frame's share of the mouse's movement. */
  const applyLook = (now: number) => {
    const { dx, dy } = looker.take(now);
    if (!dx && !dy) return;
    if (!locked()) return looker.reset();
    const look = HANDLING.sensitivity * sensitivity * scope.sensitivity();
    const view = mouseLook(yaw, pitch, dx, dy, look);
    yaw = wrapYaw(view.yaw);
    pitch = view.pitch;
    lookX += dx;
    lookY += dy;
  };
  const down = (e: KeyboardEvent) => {
    if (!locked()) return;
    const code = strikeKey(e.code, binds);
    if (code === "Escape") {
      clear();
      document.exitPointerLock();
      return;
    }
    if (
      [
        "Space",
        "KeyW",
        "KeyS",
        "KeyA",
        "KeyD",
        "KeyR",
        "Digit1",
        "Digit2",
        "Digit3",
        "Digit4",
        "Digit5",
        "ControlLeft",
        "ControlRight",
      ].includes(code)
    )
      e.preventDefault();
    keys.add(code);
    if (code === "KeyR") reload = true;
    if (code === "Space" && !e.repeat) jump = true;
    // A released grenade leaves the hand before anything else can be drawn.
    // 1 the primary, 2 the sidearm (the Desert Eagle, when carried), 3 the Karambit (as in CS).
    const hasSidearm = !!(state && seat && state.players[seat].sidearm);
    if (
      (code === "Digit1" || (code === "Digit2" && hasSidearm) || code === "Digit3") &&
      !grenades.hands.busy
    ) {
      weapon = code === "Digit1" ? "rifle" : code === "Digit2" ? "sidearm" : "knife";
      grenades.putAway();
      scope.reset();
    }
    // 4: draw a grenade; again: the next type carried (HE → smoke → incendiary).
    if (
      (code === "Digit4" || code === "Digit5") &&
      !e.repeat &&
      state &&
      seat &&
      state.players[seat].hp > 0
    ) {
      const type = grenades.select(weapon, state.players[seat].grenades, performance.now());
      if (type) {
        weapon = "grenade";
        nade = type;
        scope.reset();
      }
    }
    if (code === "KeyF" && !e.repeat && weapon === "grenade")
      grenades.hands.inspect(performance.now());
    // Karambit inspect (F): cosmetic only; attacks and weapon switches interrupt it.
    if (code === "KeyF" && !e.repeat && weapon === "knife") knifeView.animator?.inspect();
    // Police M4A1 inspection: cosmetic only, cancelled by firing, reloading or switching.
    if (
      code === "KeyF" &&
      !e.repeat &&
      weapon === "rifle" &&
      (authoredView.variant === "m4" ||
        authoredView.variant === "awp" ||
        authoredView.variant === "spas12")
    ) {
      const now = performance.now();
      if (now - inspectStart > inspectMs()) {
        inspectStart = now;
        authoredView.pulseWeaponSkin("inspect");
      }
    }
    if (code === "KeyR" || code === "Digit1" || code === "Digit2" || code === "Digit3")
      inspectStart = -Infinity;
  };
  const up = (e: KeyboardEvent) => keys.delete(strikeKey(e.code, binds));
  const wheel = (e: WheelEvent) => {
    if (!locked() || !Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    e.preventDefault();
    // Bound trackpad bursts; both directions include each carried grenade.
    const now = performance.now();
    if (
      now - lastWheelSwitch < 150 ||
      grenades.hands.busy ||
      !state ||
      !seat ||
      state.players[seat].hp <= 0
    )
      return;
    lastWheelSwitch = now;
    const next = cycleEquipment(
      weapon,
      nade,
      state.players[seat].grenades,
      e.deltaY,
      !!state.players[seat].sidearm,
    );
    if (next.weapon === "grenade") {
      if (!grenades.draw(next.nade!, weapon, state.players[seat].grenades, now)) return;
      nade = next.nade!;
      scope.reset();
    } else grenades.putAway();
    weapon = next.weapon;
    fire = fireLatched = alt = altLatched = false;
    scope.reset();
    inspectStart = -Infinity;
  };
  const presentLocalShot = (commandSeq: number) => {
    if (authorizationSuspended || !document.hasFocus() || state?.phase !== "live" || !seat) return;
    const own = state.players[seat],
      now = performance.now();
    if (!isGun(weapon)) return;
    const deagle = weapon === "sidearm";
    const primary = deagle ? null : primaryOf(own);
    // The AWP and the Hunting Rifle: bolt actions (the scope drops, the case waits for the bolt).
    const sniper = primary ? sniperOf(primary) : null;
    const awp = !!sniper;
    const mp5 = primary === "mp5";
    const interval = deagle
      ? DEAGLE.cycleMs
      : sniper
        ? sniper.cycleMs
        : mp5
          ? MP5.cycleMs
          : primary === "spas12"
            ? SPAS12.cycleMs
            : state.combatVersion === COMBAT_VERSION
              ? 100
              : WEAPONS.rifle.fireIntervalMs;
    if (
      triggerFeedback.request(own, weapon, commandSeq, now, Date.now() + lastServerOffset, interval)
    ) {
      if (awp) {
        scope.shot(now);
        awpShotAt = now;
        awpEjected = false;
      }
      kick = 1;
      muzzleUntil = now + 42;
      smokeUntil = now + 240;
      flashPending = true;
      inspectStart = -Infinity;
      // The AWP's case leaves the port when the bolt is drawn back, not at the shot.
      if (!awp) ejectCase(now);
      onLocalShot?.(weapon, commandSeq, primary && primary !== "rifle" ? primary : undefined);
    }
  };
  /**
   * Local knife swing: plays the first-person attack only when the server would also accept it
   * (drawn, cooldown elapsed, alive, live). The server resolves the hit on its own clock.
   */
  const presentLocalAttack = (kind: "slash" | "stab") => {
    if (
      authorizationSuspended ||
      state?.phase !== "live" ||
      !seat ||
      !predicted ||
      predicted.hp <= 0
    )
      return;
    const now = performance.now();
    if (now < knifeReadyAt || now < knifeDrawnAt) return;
    knifeReadyAt = now + KNIFE[kind].cooldownMs;
    knifeView.animator?.attack(kind);
    inspectStart = -Infinity;
  };
  const contextmenu = (e: Event) => {
    if (locked()) e.preventDefault();
  };
  const mousedown = (e: MouseEvent) => {
    if (!locked() || (e.button !== 0 && e.button !== 2)) return;
    const stab = e.button === 2;
    // Grenade: left overhand, right underhand, both medium; held buttons ride the regular input
    // ticks (the hold pulls the pin, the release throws).
    if (weapon === "grenade") {
      if (stab) alt = true;
      else fire = true;
      return;
    }
    // AWP / Hunting Rifle: right mouse toggles the zoom (the server applies it from input.scope).
    if (stab && weapon === "rifle" && boltAction(ownPrimary())) {
      if (state?.phase === "live" && predicted && predicted.hp > 0) scope.toggle();
      return;
    }
    if (stab && weapon !== "knife") return;
    if (stab) {
      alt = true;
      altLatched = true;
    } else {
      fire = true;
      fireLatched = true;
    }
    if (weapon === "knife") presentLocalAttack(stab ? "stab" : "slash");
    else presentLocalShot(seq + 1);
    if (!authorizationSuspended && state?.phase === "live" && predicted && predicted.hp > 0) {
      send({
        v: 1,
        type: "input",
        combatVersion: 2,
        seq: ++seq,
        round: state.round,
        combatOnly: true,
        forward: 0,
        strafe: 0,
        yaw,
        pitch,
        fire: true,
        ...(stab ? { alt: true } : {}),
        reload: false,
        weapon,
        jump: false,
        sprint: false,
        playbackMs: drawnPlaybackMs,
      });
      fireLatched = false;
      altLatched = false;
    }
  };
  const mouseup = (e: MouseEvent) => {
    if (e.button === 2) alt = false;
    else fire = false;
  };
  const pointer = () => {
    if (!locked()) clear();
    onLock(locked());
  };
  const hidden = () => {
    if (document.hidden) {
      clear();
      if (locked()) document.exitPointerLock();
    }
  };
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    renderer.setPixelRatio(budget.ratio(w, h, window.devicePixelRatio));
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    viewCamera.aspect = camera.aspect;
    viewCamera.updateProjectionMatrix();
  };
  // F3: performance window (fps, frame and GPU time, draw calls, render scale, graphics card).
  const perf = createPerfOverlay(renderer, host);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  document.addEventListener("mousemove", mouse);
  document.addEventListener("keydown", down);
  document.addEventListener("keyup", up);
  document.addEventListener("wheel", wheel, { passive: false });
  document.addEventListener("mousedown", mousedown);
  document.addEventListener("contextmenu", contextmenu);
  document.addEventListener("mouseup", mouseup);
  document.addEventListener("pointerlockchange", pointer);
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("blur", clear);
  let authorizationSuspended = false;
  let frameMs = 0,
    cpuMs = 0;
  const opponentFrustum = new THREE.Frustum(),
    viewProjection = new THREE.Matrix4(),
    opponentBounds = new THREE.Sphere(new THREE.Vector3(), 1.65),
    actorMotion = {
      stance: 0,
      airborne: false,
      weapon: "rifle" as Weapon,
      reloading: false,
      death: undefined as number | undefined,
      primary: "rifle" as Primary | "deagle",
      nade: undefined as GrenadeType | undefined,
      nadeHold: undefined as ThrowKind | undefined,
    };
  let actorElapsed = 0;
  /** False while the opponent is not animated (hidden or off-screen); see resetMotion. */
  let opponentAnimated = false;
  let opponentDeathAt: number | null = null;
  let deathFeetY = 0,
    deathFloorY = 0;
  let lastSpread = -1,
    lastReloading = false;
  let lastDraw = 0,
    renderFrames = 0,
    renderIntervalMs = 0,
    hadFocus = document.hasFocus();
  const began = performance.now();
  scene.updateMatrixWorld(true);
  viewScene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
  viewScene.matrixWorldAutoUpdate = false;
  const emitInput = () => {
    const controlled = !document.hidden && document.hasFocus() && locked();
    if (seat && state && predicted) {
      const active =
        !authorizationSuspended && controlled && state.phase === "live" && predicted.hp > 0;
      const input: Input = {
        v: 1,
        type: "input",
        seq: ++seq,
        round: state.round,
        playbackMs: drawnPlaybackMs,
        ...(state.combatVersion === COMBAT_VERSION ? { combatVersion: COMBAT_VERSION } : {}),
        forward: active ? moveAxes(keys).forward : 0,
        strafe: active ? moveAxes(keys).strafe : 0,
        yaw: Math.max(
          -Math.PI * 2,
          Math.min(Math.PI * 2, yaw + (state.combatVersion === COMBAT_VERSION ? 0 : recoilYaw)),
        ),
        pitch: clampPitch(pitch + (state.combatVersion === COMBAT_VERSION ? 0 : recoilPitch)),
        fire:
          active &&
          (weapon === "grenade"
            ? fire
            : fire || fireLatched || (weapon === "knife" && (alt || altLatched))),
        ...(active && ((weapon === "knife" && (alt || altLatched)) || (weapon === "grenade" && alt))
          ? { alt: true }
          : {}),
        reload: active && reload && weapon !== "grenade",
        weapon,
        ...(weapon === "grenade" ? { nade } : {}),
        jump: active && jump,
        sprint: false,
        walk: active && (keys.has("ShiftLeft") || keys.has("ShiftRight")),
        crouch: active && (keys.has("ControlLeft") || keys.has("ControlRight")),
        ...(active && weapon === "rifle" && scope.wanted ? { scope: true } : {}),
      };
      if (state.phase === "live" && !authorizationSuspended) {
        // Movement speed follows the predicted zoom (scoped AWP: 100 u/s), as on the server.
        if (scopeOn) predicted.scoped = true;
        else delete predicted.scoped;
        const beforeY = predicted.y;
        const beforeTuck = predicted.airCrouchOffset ?? 0;
        const stood = !predicted.velocityY;
        const beforeX = predicted.x,
          beforeZ = predicted.z;
        predictMovement(predicted, input, TICK_MS, map);
        if (weapon === "grenade" && predicted.hp > 0) {
          const result = grenades.tick({
            fire: input.fire,
            alt: !!input.alt,
            now: performance.now(),
            serverNow: Date.now() + lastServerOffset,
            airborne: (predicted.velocityY ?? 0) !== 0,
            eye: { x: predicted.x, y: predicted.y + eyeHeight(predicted), z: predicted.z },
            yaw: input.yaw,
            pitch: input.pitch,
            velocity: {
              x: ((predicted.x - beforeX) * 1000) / TICK_MS,
              y: predicted.velocityY ?? 0,
              z: ((predicted.z - beforeZ) * 1000) / TICK_MS,
            },
          });
          // Thrown: the previous weapon comes back (the server switches at the same moment).
          if (result === "done") weapon = grenades.back;
        }
        // Air-duck changes the feet coordinate, not the head's jump trajectory.
        // Interpolate in the new stance space; landing remains the original path.
        const tuckDelta = (predicted.airCrouchOffset ?? 0) - beforeTuck;
        // A riser stepped onto: the eye glides up it (presentation.ts StepPresentation).
        const rise = predicted.y - beforeY;
        if (stood && !predicted.velocityY && rise > 0 && rise <= STEP_HEIGHT + 1e-6) {
          stepPresentation.advance(rise);
          jumpPresentation.advance(predicted.y, predicted.y);
        } else
          jumpPresentation.advance(beforeY + (predicted.velocityY ? tuckDelta : 0), predicted.y);
        pending.push(input);
        if (pending.length > 60) pending.shift();
      }
      // The AWP and the Deagle are semi-automatic: only the click (mousedown) fires, never a
      // held trigger.
      if (input.fire && input.weapon === "rifle" && !boltAction(ownPrimary()))
        presentLocalShot(input.seq);
      // Held knife buttons repeat at the server's cooldown; present each accepted swing.
      if (input.fire && input.weapon === "knife") presentLocalAttack(input.alt ? "stab" : "slash");
      send(input);
      fireLatched = false;
      altLatched = false;
      reload = false;
      jump = false;
    }
  };
  const frame = (now: number) => {
    if (stopped) return;
    const cpuStart = performance.now();
    frameMs = now - previous;
    const tickDt = frameDelta(now, previous);
    const focused = !document.hidden && document.hasFocus();
    if (focused !== hadFocus) {
      if (!focused) clear();
      else frameMotion.reset();
      hadFocus = focused;
    }
    const controlled = focused && locked();
    previous = now;
    applyLook(now);
    accumulator += tickDt;
    while (accumulator >= inputStepMs) {
      accumulator -= inputStepMs;
      emitInput();
    }
    correction.update(tickDt);
    if (now - began > 2500 && controlled && state?.phase === "live" && budget.update(frameMs))
      resize();
    // Only drawing is throttled. Fixed input/network work stays above this gate.
    if (!focused && now - lastDraw < 1000 / 15) {
      animation = requestAnimationFrame(frame);
      return;
    }
    renderIntervalMs = lastDraw ? now - lastDraw : 0;
    playbackMs = playbackDelay.sample(renderIntervalMs);
    const dt = frameDelta(now, lastDraw || now - tickDt);
    lastDraw = now;
    renderFrames++;
    // A slow frame must not expire the entire first muzzle flash unseen.
    if (flashPending) {
      muzzleUntil = now + 42;
      flashPending = false;
    }
    if (state?.combatVersion === COMBAT_VERSION && predicted) {
      const own = state.players[seat ?? "A"],
        profile = recoveryProfile(own.sprayCount ?? 0),
        serverNow = Date.now() + lastServerOffset;
      const age = Math.max(0, serverNow - own.lastShotAt),
        sinceUpdate = Math.max(
          0,
          serverNow - Math.max(own.recoilUpdatedAt ?? serverNow, own.lastShotAt + profile.delayMs),
        );
      const factor = age >= profile.resetMs ? 0 : Math.exp((-profile.rate * sinceUpdate) / 1000);
      const blend = 1 - Math.exp(-dt / 25);
      recoilPitch += ((own.recoilPitch ?? 0) * factor - recoilPitch) * blend;
      recoilYaw += ((own.recoilYaw ?? 0) * factor - recoilYaw) * blend;
    } else if (!fire || now - confirmedShot > 220) {
      recoilPitch = recoverRecoil(recoilPitch, dt);
      recoilYaw = recoverRecoil(recoilYaw, dt);
    }
    kick = decay(kick, HANDLING.kickDecay, dt);
    landKick = decay(landKick, 14, dt);
    if (predicted && seat) {
      // Render the unsent fraction of a physics tick immediately. Network input
      // and authoritative physics still run at their original fixed cadence.
      renderPose ??= { ...predicted };
      Object.assign(renderPose, predicted);
      if (!authorizationSuspended && controlled && state?.phase === "live" && predicted.hp > 0) {
        Object.assign(previewInput, moveAxes(keys));
        previewInput.yaw = yaw;
        previewInput.jump = jump;
        previewInput.sprint = false;
        previewInput.walk = keys.has("ShiftLeft") || keys.has("ShiftRight");
        previewInput.crouch = keys.has("ControlLeft") || keys.has("ControlRight");
        predictMovement(renderPose, previewInput, accumulator, map);
      }
      const active =
        !authorizationSuspended && controlled && state?.phase === "live" && predicted.hp > 0;
      const motion = frameMotion.sample(
        renderPose,
        active ? previewInput : null,
        tickDt,
        correction,
      );
      camera.position.set(
        motion.x,
        cameraVertical.sample(
          jumpPresentation.sample(predicted.y, accumulator / inputStepMs) -
            stepPresentation.sample(dt) +
            cameraStance.sample(
              predicted.airCrouchOffset || renderPose.airCrouchOffset ? predicted : renderPose,
              dt,
            ) +
            correction.y,
          dt,
        ),
        motion.z,
      );
      // A nearby HE blast shakes the view a little (the aim itself never moves).
      const quake = grenades.shake * 0.012;
      camera.rotation.set(
        Math.min(PITCH_LIMIT, pitch + recoilPitch) + quake * Math.sin(now * 0.09),
        yaw + recoilYaw + quake * Math.sin(now * 0.071 + 1),
        quake * 0.6 * Math.sin(now * 0.05),
        "YXZ",
      );
    } else if (state) {
      const p = state.players.A;
      camera.position.set(p.x, p.y + eyeHeight(p), p.z);
      camera.rotation.set(p.pitch, p.yaw, 0, "YXZ");
    }
    // Server uses positive pitch upward; Three camera rotation uses positive pitch upward too.
    camera.updateMatrixWorld();
    if (state) {
      const otherSeat = seat === "B" ? "A" : "B",
        other = state.players[otherSeat];
      const model = characterSide(state, otherSeat);
      characters[model === "A" ? "B" : "A"].root.visible = false;
      const actor = characters[model];
      if (other.hp > 0) opponentDeathAt = null;
      else if (opponentDeathAt === null) {
        opponentDeathAt = now;
        deathFeetY = other.y;
        deathFloorY = deathSupport(other.x, other.y, other.z, map);
      }
      const collapse =
        opponentDeathAt === null
          ? null
          : deathPose(now - opponentDeathAt, deathFeetY, deathFloorY, actor.deathClipMs);
      // Server visibility is applied on the playback timeline (RemotePresentation), so the
      // opponent disappears when the drawn pose reaches cover, not when the packet arrives.
      const visible = remoteMotion.sample(
        remoteClock.now(now) - playbackMs,
        remotePose,
        renderIntervalMs,
      );
      if (visible) {
        drawnPlaybackMs = boundedPlaybackMs(remoteClock.now(now) - remotePose.at);
        actor.root.position.set(remotePose.x, remotePose.y, remotePose.z);
        actor.root.rotation.y = remotePose.yaw;
        actor.root.rotation.x = collapse?.pitch ?? 0;
        actor.root.rotation.z = collapse?.roll ?? 0;
        if (collapse) {
          actor.root.position.y = collapse.height;
          actor.root.position.x += Math.sin(actor.root.rotation.y) * collapse.backward;
          actor.root.position.z += Math.cos(actor.root.rotation.y) * collapse.backward;
        }
        actor.root.updateWorldMatrix(true, false);
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        opponentFrustum.setFromProjectionMatrix(viewProjection);
        // Conservative whole-rig bounds include the weapon and crouch. This is
        // cosmetic culling only; server visibility and hitboxes are unchanged.
        opponentBounds.center.set(0, 0.85, 0).applyMatrix4(actor.root.matrixWorld);
        actorElapsed += dt;
        const inView = opponentFrustum.intersectsSphere(opponentBounds);
        if (inView) {
          if (!opponentAnimated) {
            // Reappearing (after redaction or off-screen): seed the gait from the
            // opponent's real velocity so the first frame is not read as a stride jump.
            const v = remoteMotion.velocity(remotePose.at),
              yaw = actor.root.rotation.y;
            actor.resetMotion(
              Math.hypot(v.x, v.z) * 1000,
              v.x * Math.cos(yaw) - v.z * Math.sin(yaw),
              v.x * Math.sin(yaw) + v.z * Math.cos(yaw),
            );
            actorElapsed = Math.min(actorElapsed, dt);
          }
          opponentAnimated = true;
          actorMotion.stance = remotePose.crouch;
          actorMotion.airborne = remoteAir.sample(other.velocityY, actorElapsed);
          actorMotion.weapon = other.weapon;
          actorMotion.nade = other.weapon === "grenade" ? other.nade : undefined;
          actorMotion.nadeHold = other.nadeHold ? throwKindOf(other.nadeHold.mask) : undefined;
          actorMotion.primary = other.weapon === "sidearm" ? "deagle" : primaryOf(other);
          actorMotion.reloading = other.reloadUntil > Date.now() + lastServerOffset;
          actorMotion.death = collapse?.progress;
          actor.update(
            Math.min(actorElapsed, 250),
            now,
            remotePose.pitch,
            other.hp > 0,
            !!other.crouched,
            actorMotion,
          );
          actorElapsed = 0;
        } else {
          actor.root.visible = false;
          opponentAnimated = false;
        }
        const shadow = contactShadows[otherSeat];
        shadow.quaternion.copy(actor.root.quaternion).invert().multiply(shadowRotation);
        shadowPosition.set(
          actor.root.position.x +
            Math.sin(actor.root.rotation.y) * (collapse?.progress ?? 0) * 0.65,
          (collapse
            ? deathFloorY
            : deathSupport(actor.root.position.x, other.y, actor.root.position.z, map)) + 0.008,
          actor.root.position.z +
            Math.cos(actor.root.rotation.y) * (collapse?.progress ?? 0) * 0.65,
        );
        actor.root.worldToLocal(shadowPosition);
        shadow.position.copy(shadowPosition);
        shadow.scale.set(1, 1 + (collapse?.progress ?? 0), 1);
        if (actor.root.visible) actor.root.updateMatrixWorld();
      } else {
        actor.root.visible = false;
        opponentAnimated = false;
      }
    }

    // The grenade slot follows the local hands at once (the server confirms the draw a tick later).
    const renderedWeapon = renderedWeaponFor();
    // The drawn gun's view follows the slot at once (1 primary, 2 sidearm).
    if (state && seat)
      selectViewmodel(
        characterSide(state, seat),
        primaryOf(state.players[seat]),
        renderedWeapon === "sidearm",
      );
    const authoredTip = isGun(renderedWeapon) && authoredView.loaded ? authoredView.muzzle() : null;
    const barrel = authoredTip?.z ?? (isGun(renderedWeapon) ? AK_MUZZLE.z : -0.225);
    const barrelY = authoredTip?.y ?? (isGun(renderedWeapon) ? AK_MUZZLE.y : 0);
    muzzle.update(muzzleUntil - now, barrel, barrelY, shotIndex);
    muzzle.root.position.x = authoredTip?.x ?? 0;
    const suppressed = authoredTip !== null && authoredView.variant === "m4";
    if (suppressed) muzzle.root.scale.multiplyScalar(SUPPRESSED_FLASH.scale);
    flashLight.position.set(0, barrelY, barrel - 0.02);
    flashLight.intensity = muzzle.root.visible
      ? 2.5 * (suppressed ? SUPPRESSED_FLASH.light : 1)
      : 0;
    smoke.visible = now < smokeUntil;
    smokeMaterial.opacity = smoke.visible
      ? Math.max(0, (smokeUntil - now) / 240) * 0.13 * (suppressed ? SUPPRESSED_FLASH.smoke : 1)
      : 0;
    smoke.position.set(0, 0.025 + (1 - Math.max(0, (smokeUntil - now) / 240)) * 0.08, barrel);
    smoke.scale.setScalar(1 + (1 - Math.max(0, (smokeUntil - now) / 240)) * 1.3);
    // AWP zoom: predicted like the server's rule; the lens hides the viewmodel and narrows the
    // world camera to a true 4×.
    const serverClock = Date.now() + lastServerOffset;
    const zoomed = scope.update(state && seat ? state.players[seat] : null, dt, now, serverClock);
    if (zoomed !== scopeOn) {
      scopeOn = zoomed;
      options.onScope?.(zoomed);
    }
    if (scope.overlay !== lastOverlay) {
      lastOverlay = scope.overlay;
      scopeOverlay?.classList.toggle("is-on", lastOverlay);
    }
    const fov = scope.fov(WORLD_FOV);
    if (fov !== lastFov) {
      lastFov = fov;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const awpCrosshair = boltAction(ownPrimary()) && renderedWeaponFor() === "rifle";
    if (awpCrosshair !== lastAwpCrosshair) {
      lastAwpCrosshair = awpCrosshair;
      // Snipers have no hip crosshair (CS); the scope reticle replaces it when zoomed. A data
      // attribute on the HUD root (React does not own it) hides the crosshair in CSS.
      if (host.parentElement) host.parentElement.dataset["awp"] = awpCrosshair ? "1" : "";
    }
    weaponGroup.visible = !!seat && !!state && state.players[seat].hp > 0 && !scope.overlay;
    // Casings in flight hide with the rifle: drawn without the weapon's muzzle light they need a
    // second shader variant, compiled at the moment of death (render audit 2026-11-03).
    for (const pool of Object.values(casingPools)) pool.mesh.visible = weaponGroup.visible;
    const moving =
      locked() && (keys.has("KeyW") || keys.has("KeyS") || keys.has("KeyA") || keys.has("KeyD"));
    const spreadAirborne = !!predicted?.velocityY;
    const airborne = ownAir.sample(predicted?.velocityY, dt);
    if (wasAirborne && !airborne) landKick = 0.018;
    wasAirborne = airborne;
    const reloadRemaining =
      state && seat
        ? Math.max(0, state.players[seat].reloadUntil - (Date.now() + lastServerOffset))
        : 0;
    // A skinned rifle reacts when a reload starts (weapon-skins.ts; cosmetic).
    if (reloadRemaining > 0 && !skinReloading) authoredView.pulseWeaponSkin("reload");
    skinReloading = reloadRemaining > 0;
    const ownPlayer = state && seat ? state.players[seat] : null;
    const ownGun = ownPlayer && isGun(ownPlayer.weapon) ? drawnGun(ownPlayer) : null;
    const reloadMs = ownGun
      ? ownGun.reloadMs
      : ownPlayer
        ? primaryStats(ownPlayer).reloadMs
        : WEAPONS.rifle.reloadMs;
    const reloadProgress = reloadRemaining ? Math.min(1, reloadRemaining / reloadMs) : 0;
    // The SPAS-12: the server's stage picks the part of its clip (spas12-animation.ts); a
    // reload broken off by a shot plays the clip's end quickly instead of snapping to rest.
    const shells =
      authoredView.variant === "spas12" && ownPlayer && ownPlayer.weapon === "rifle"
        ? ownPlayer
        : null;
    if (shells?.shellStage === 0 && shells.reloadUntil) shellEmpty = shells.ammo === 0;
    let shellClip = shells
      ? shellReloadClip(shells.shellStage, shells.reloadUntil, serverClock)
      : 0;
    if (shells) {
      if (shellClip > 0) shellWasLoading = shellClip < 0.66 ? now : shellWasLoading;
      else if (now - shellWasLoading < 60 && shellBrokenAt < shellWasLoading) shellBrokenAt = now;
      if (!shellClip && now - shellBrokenAt < 220)
        shellClip = shellReloadClip(
          2,
          serverClock + 500 - ((now - shellBrokenAt) / 220) * 500,
          serverClock,
        );
    }
    const authoredRifle = authoredView.loaded && isGun(renderedWeapon);
    // The authored rifle animates the reload on its own rig; the fallback/pistol keep the tilt cue.
    const reloadTilt = reloadRemaining && !authoredRifle ? Math.sin(reloadProgress * Math.PI) : 0;
    // Procedural fallback hands only while the authored rifle has not loaded.
    hands.update(false, reloadTilt);
    hands.root.visible = isGun(renderedWeapon) && !authoredView.loaded;
    // An empty AK has no bolt hold-open: that reload chambers a round with the charging handle.
    // Ammo only changes when the server completes the reload, so this holds for its whole window.
    const reloadKind = shells
      ? shellEmpty && shellClip > 0
        ? "empty"
        : "tactical"
      : ownGun && ownGun.ammo === 0
        ? "empty"
        : "tactical";
    // AWP bolt: after a shot (local presentation or the server's clock, whichever is newer) and
    // at the end of an empty reload; the case leaves the port as the bolt reaches the rear.
    let bolt: BoltPose | null = null;
    if (authoredView.variant === "awp" && ownPlayer) {
      if (reloadRemaining > 0) {
        if (reloadKind === "empty") bolt = boltPose((1 - reloadProgress) * reloadMs, RELOAD_BOLT);
      } else {
        // The Hunting Rifle works the same bolt on its shorter cycle (the clip sped up).
        const pace = primaryOf(ownPlayer) === "hunting" ? AWP.cycleMs / HUNTING.cycleMs : 1;
        const sinceShot = Math.min(now - awpShotAt, serverClock - ownPlayer.lastShotAt) * pace;
        if (sinceShot >= 0 && sinceShot < AWP.cycleMs) bolt = boltPose(sinceShot, SHOT_BOLT);
        if (!awpEjected && (now - awpShotAt) * pace >= AWP_TIMELINE.bolt.eject) {
          awpEjected = true;
          ejectCase(now);
        }
      }
    }
    authoredView.update(
      isGun(renderedWeapon),
      shells ? shellClip : reloadRemaining ? 1 - reloadProgress : 0,
      kick,
      reloadKind,
      bolt,
    );
    magazine.position.y = -reloadTilt * 0.08;
    magazine.rotation.x = reloadTilt * 0.14;
    chargingHandle.position.z = -0.04 + kick * 0.008;
    // Breathing, look sway, stride bob, sprint tuck and recoil roll (viewmodel-motion.ts).
    const sway = viewmodelMotion.update({
      dt,
      lookX,
      lookY,
      // The Karambit's walk/run clips carry their own stride; keep look sway and breathing.
      moving: moving && renderedWeapon !== "knife",
      sprinting: false,
      airborne,
      reloading: reloadRemaining > 0,
      kick,
      shot: shotIndex,
    });
    lookX = lookY = 0;
    const knife = renderedWeapon === "knife" && knifeView.loaded;
    const alive = !!seat && !!state && state.players[seat].hp > 0;
    // Karambit: state machine over the Blender clips, then the controls drive the team's arms.
    if (knife !== lastKnifeEquipped) {
      lastKnifeEquipped = knife;
      if (knife) knifeDrawnAt = now + KNIFE.drawMs;
    }
    let knifePose: KarambitControls | null = null;
    for (const view of Object.values(knifeViews)) view.root.visible = false;
    if (knifeView.animator) {
      const { strafe: strafeKeys, forward: forwardKeys } = moveAxes(keys);
      knifePose = knifeView.animator.update({
        dt: dt / 1000,
        equipped: knife && alive,
        moving: locked() && moving ? 1 : 0,
        walking: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        backward: forwardKeys < 0,
        strafe: locked() ? strafeKeys : 0,
        airborne,
        reducedMotion,
      });
      if (knife && alive) {
        knifeView.pose(knifePose);
        knifeView.root.visible = true;
      }
    }
    const rest = knife
      ? KARAMBIT_VIEWMODEL_REST
      : authoredView.variant === "awp"
        ? AWP_VIEWMODEL_REST
        : authoredView.variant === "mp5"
          ? MP5_VIEWMODEL_REST
          : authoredView.variant === "spas12"
            ? SPAS12_VIEWMODEL_REST
            : authoredView.variant === "deagle"
              ? DEAGLE_VIEWMODEL_REST
              : authoredView.variant === "m4"
                ? M4_VIEWMODEL_REST
                : VIEWMODEL_REST;
    // Inspection offsets (M4 only), relative to the stable camera; never during a reload.
    if (reloadRemaining > 0 || !isGun(renderedWeapon) || !authoredRifle) inspectStart = -Infinity;
    const inspect = (now - inspectStart) / inspectMs();
    const inspectClip = authoredView.variant === "spas12" ? SPAS12_INSPECT : M4_INSPECT;
    const ip = inspect >= 0 && inspect < 1 ? sampleVec(inspectClip.position, inspect) : null,
      ir = ip ? sampleVec(inspectClip.rotation, inspect) : null;
    const framed = authoredRifle || knife;
    // AWP, MP5 and Deagle draw: the gun swings up from below (bought, switched to, or the side
    // swapped).
    const rifleDrawn =
      authoredRifle && authoredView.variant !== "ak" && authoredView.variant !== "m4";
    if (rifleDrawn && !lastRifleDrawn) drawStart = now;
    lastRifleDrawn = rifleDrawn;
    const drawT = rifleDrawn ? Math.min(1, (now - drawStart) / AWP_TIMELINE.equipMs) : 1;
    const draw = 1 - drawT * drawT * (3 - 2 * drawT);
    // Knife clips may frame the blade toward screen centre (viewmodel only; aim never moves).
    const vp = knife && knifePose ? knifePose.viewPosition : null;
    weaponGroup.position.set(
      (framed ? rest.x : 0.23) + sway.x + (ip?.[0] ?? 0) + (vp?.x ?? 0),
      (framed ? rest.y : -0.24) +
        sway.y -
        landKick -
        reloadTilt * 0.07 +
        (ip?.[1] ?? 0) +
        (vp?.y ?? 0) -
        draw * 0.22,
      (framed ? rest.z : -0.62) + sway.z + (ip?.[2] ?? 0) + (vp?.z ?? 0),
    );
    weaponGroup.rotation.set(
      (framed ? rest.pitch : 0) + sway.pitch + reloadTilt * 0.13 + (ir?.[0] ?? 0) - draw * 0.7,
      (framed ? rest.yaw : 0.18) + sway.yaw + (ir?.[1] ?? 0),
      (framed ? rest.roll : -0.02) + sway.roll - reloadTilt * 0.55 + (ir?.[2] ?? 0),
    );
    for (const pool of Object.values(casingPools)) pool.update(dt, now);
    rifle.visible = isGun(renderedWeapon) && !authoredView.loaded;
    const spread =
      Math.round(
        ((moving ? 3 : 0) + (spreadAirborne ? 4 : 0) + Math.min(5, recoilPitch * 45)) * 100,
      ) / 100;
    if (spread !== lastSpread) {
      crosshair?.style.setProperty("--duel-spread", `${spread}px`);
      lastSpread = spread;
    }
    if (lastReloading !== reloadRemaining > 0) {
      lastReloading = reloadRemaining > 0;
      crosshair?.classList.toggle("is-reloading", lastReloading);
    }
    impacts.update(dt, now);
    grenades.frame({
      dt,
      now,
      serverNow: Date.now() + lastServerOffset,
      world: state?.grenades,
      owner: seat === "A" ? 0 : seat === "B" ? 1 : null,
      camera,
      move: moving ? (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 0.5 : 1) : 0,
      alive,
      listener: { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw },
    });
    environment.update?.(dt, now);
    camera.layers.set(0);
    skins.step();
    renderer.info.autoReset = false;
    renderer.info.reset();
    perf.begin();
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.autoClear = false;
    renderer.clearDepth();
    camera.layers.set(1);
    viewCamera.position.copy(camera.position);
    viewCamera.quaternion.copy(camera.quaternion);
    // Knife camera choreography: a small local tilt/roll of the viewmodel camera only.
    if (knife && knifePose) viewCamera.quaternion.multiply(knifePose.viewRotation);
    viewCamera.updateMatrixWorld();
    renderer.render(viewScene, viewCamera);
    camera.layers.set(0);
    cpuMs = performance.now() - cpuStart;
    perf.end(frameMs, cpuMs);
    animation = requestAnimationFrame(frame);
  };
  animation = requestAnimationFrame(frame);
  return {
    setKeyBindings: (value) => {
      binds = value;
      clear();
    },
    setSensitivity: (value) => {
      sensitivity = Number.isFinite(value) ? Math.max(0.1, Math.min(3, value)) : 1;
    },
    setReducedMotion: (reduced) => {
      reducedMotion = !!reduced;
    },
    diagnostics: () => ({
      camera: [camera.position.x, camera.position.y, camera.position.z, camera.rotation.y],
      prediction: predicted ? [predicted.x, predicted.y, predicted.z] : null,
      correction: [correction.x, correction.y, correction.z],
      pendingInputs: pending.length,
      accumulator,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      frameMs,
      cpuMs,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      pixelRatio: renderer.getPixelRatio(),
      opponentVisible: actorFor(seat === "B" ? "A" : "B").root.visible,
      opponentModel: actorFor(seat === "B" ? "A" : "B").root.name,
      opponentPoseAt: remotePose.at,
      opponentStance: remotePose.crouch,
      opponentPlaybackErrorMs: remoteClock.now(performance.now()) - playbackMs - remotePose.at,
      playbackMs,
      drawnPlaybackMs,
      opponentPosition: actorFor(seat === "B" ? "A" : "B").root.visible
        ? actorFor(seat === "B" ? "A" : "B").root.position.toArray()
        : null,
      opponentHeadY: actorFor(seat === "B" ? "A" : "B").root.visible
        ? (actorFor(seat === "B" ? "A" : "B")
            .root.getObjectByName("head-center")
            ?.getWorldPosition(new THREE.Vector3()).y ?? null)
        : null,
      renderFrames,
      renderIntervalMs,
    }),
    audioPresentation: () => ({ yaw: camera.rotation.y, poseAt: remotePose.at }),
    ready: visualReady,
    suspend(paused) {
      authorizationSuspended = paused;
      if (paused) {
        clear();
        pending = [];
        correction.reset();
        frameMotion.reset();
        if (seat && state) predicted = { ...state.players[seat] };
      }
    },
    snapshot(frame, assignedSeat) {
      // This scene simulates one map. A snapshot from another map is never applied: the host
      // remounts on the authoritative map id instead (it changes only on a client/server skew).
      if ((frame.state.mapId ?? DEFAULT_MAP_ID) !== map.id) return;
      if (authorizationSuspended) remoteClock.clear();
      remoteClock.observe(frame.serverNow, performance.now());
      const resetPresentation =
        authorizationSuspended ||
        seat !== assignedSeat ||
        lastRound !== frame.state.round ||
        (state?.phase !== frame.state.phase && frame.state.phase !== "live");
      authorizationSuspended = false;
      state = frame.state;
      if (resetPresentation) playbackDelay.reset();
      playbackDelay.observe(
        performance.now(),
        Math.max(0, frame.serverNow - (frame.poseAt ?? frame.serverNow)),
      );
      visibility = frame.visibility ?? { A: true, B: true };
      seat = assignedSeat;
      // Character skins (character-skins.ts): each player's on the character of the side they
      // play now (sides swap at half time); yours in first person too.
      for (const player of ["A", "B"] as const)
        characters[characterSide(state, player)].setSkin(state.skins?.[player]);
      setFirstPersonSkin(seat ? state.skins?.[seat] : undefined);
      // Weapon skins (weapon-skins.ts): each player's on the guns of their character, yours on
      // your first-person rifles. Cheap when unchanged.
      for (const player of ["A", "B"] as const)
        characters[characterSide(state, player)].setWeaponSkins(state.wskins?.[player]);
      for (const view of Object.values(authoredViews))
        if (typeof view === "object" && view && "skinGun" in view && view.skinGun)
          view.setWeaponSkin(skinForGun(seat ? state.wskins?.[seat] : null, view.skinGun));
      // ...and on your Karambit.
      for (const view of Object.values(knifeViews))
        view.setWeaponSkin(skinForGun(seat ? state.wskins?.[seat] : null, "karambit"));
      // ...and lights up for a moment when you get a kill (the existing kill count).
      const kills = seat ? state.players[seat].kills : -1;
      if (skinKills >= 0 && kills > skinKills) authoredView.pulseWeaponSkin("kill");
      skinKills = kills;
      selectViewmodel(
        seat ? characterSide(state, seat) : null,
        seat ? primaryOf(state.players[seat]) : "rifle",
        seat ? renderedWeaponFor() === "sidearm" : false,
      );
      const measuredOffset = frame.serverNow - Date.now();
      lastServerOffset =
        lastRound === 0
          ? measuredOffset
          : lastServerOffset + (measuredOffset - lastServerOffset) * 0.05;
      if (seat) {
        const authoritative = state.players[seat];
        seq = Math.max(seq, authoritative.lastSeq);
        // A purchase hands out the new primary drawn (the server switches to the rifle slot).
        const primaryNow = primaryOf(authoritative);
        if (primaryNow !== lastPrimary) {
          if (lastPrimary !== null) weapon = authoritative.weapon;
          lastPrimary = primaryNow;
          triggerFeedback.reset();
          awpShotAt = -Infinity;
          awpEjected = true;
        }
        if (lastRound !== state.round) {
          grenades.reset();
          pending = [];
          // The server resets the loadout at respawn; do not replay last round's pistol choice.
          weapon = authoritative.weapon;
          yaw = authoritative.yaw;
          pitch = authoritative.pitch;
          // Physical movement keys can remain held through the winner card.
          // Clearing them here loses a keydown arriving with the respawn packet
          // and makes movement stop until the player presses the key again.
          if (lastRound === 0 || !locked()) clear();
          else fire = reload = jump = false;
          recoilPitch = 0;
          recoilYaw = 0;
          kick = 0;
          shotIndex = 0;
          triggerFeedback.reset();
          scope.reset();
          awpShotAt = -Infinity;
          awpEjected = true;
          fireLatched = false;
          flashPending = false;
          muzzleUntil = 0;
          smokeUntil = 0;
          impacts.reset();
          blood.reset();
        }
        lastRound = state.round;
        if (authoritative.hp <= 0 && grenades.up) {
          grenades.putAway();
          weapon = "rifle";
        }
        const before = predicted;
        predicted = { ...authoritative };
        pending = pending.filter((i) => i.seq > authoritative.lastSeq);
        for (const i of pending)
          if (state.phase === "live") predictMovement(predicted, i, TICK_MS, map);
        if (resetPresentation) {
          opponentAnimated = false;
          cameraStance.reset();
          cameraVertical.reset();
          jumpPresentation.reset();
          stepPresentation.reset();
          correction.reset();
          frameMotion.reset();
          remoteMotion.clear();
          opponentDeathAt = null;
        } else if (before) correction.reconcile(before, predicted);
        for (const e of state.events) {
          if (e.id !== undefined && e.id <= lastEventId) continue;
          if (e.id !== undefined) lastEventId = e.id;
          // A knife striking a wall leaves no bullet hole (its sound is in the audio layer).
          if (e.type === "impact" && e.impact && e.weapon !== "knife")
            impacts.emit(e.impact, performance.now());
          // Burns tick four times a second: no blood for fire.
          // The mist is for a body in view: never the one the camera is in (it would be in
          // the lens; your own hits are the hurt feedback's). Drawn on the body as it is
          // on screen (it is shown a little behind the server).
          if (e.hit && e.nade !== "fire") {
            const other = e.hit.victim !== seat,
              body = actorFor(e.hit.victim).root;
            blood.emit(e.hit, performance.now(), {
              mist: other,
              at:
                other && body.visible ? anchorHit(e.hit.point, body.position, woundAt) : undefined,
            });
          }
          if (e.type === "nade-throw" || e.type === "nade-detonate")
            grenades.event(e, e.seat === seat, Date.now() + lastServerOffset, camera.position);
          if (e.type === "nade-throw" && e.projectile && e.seat && e.seat !== seat)
            actorFor(e.seat).throw(performance.now(), e.projectile.kind, e.projectile.type);
          if (e.type === "shot" && e.weapon === "knife") {
            // Own swings were presented by the first-person animation; the opponent swings.
            if (e.seat && e.seat !== seat)
              actorFor(e.seat).shot(performance.now(), e.attack ?? "slash");
          } else if (e.type === "shot") {
            if (e.seat === seat) {
              const now = performance.now();
              if (now - confirmedShot > 300) shotIndex = 0;
              if (state.combatVersion !== COMBAT_VERSION) {
                const recoil = shotRecoil(authoritative.weapon, shotIndex++);
                recoilPitch = Math.min(HANDLING.maxPitch, recoilPitch + recoil.pitch);
                recoilYaw = Math.max(
                  -HANDLING.maxYaw,
                  Math.min(HANDLING.maxYaw, recoilYaw + recoil.yaw),
                );
              } else {
                shotIndex = authoritative.sprayCount ?? 0;
              }
              const alreadyPresented = triggerFeedback.confirm(e.shotSeq);
              if (!alreadyPresented) {
                kick = 1;
                muzzleUntil = now + 42;
                smokeUntil = now + 240;
                ejectCase(now);
              }
              confirmedShot = now;
            } else if (e.seat) actorFor(e.seat).shot(performance.now());
          }
          if (
            e.seat === seat &&
            e.hit?.victim !== seat &&
            (e.type === "hit" || e.type === "headshot")
          ) {
            hitMarker?.getAnimations().forEach((a) => a.cancel());
            hitMarker?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], {
              duration: 180,
              fill: "forwards",
            });
            options.onHitConfirmed?.();
          }
          // The opponent's bullet struck close by (impact points are public: no position of
          // the shooter is involved). At most one cue every SHOT_AT_GAP_MS.
          if (
            e.type === "impact" &&
            e.impact &&
            e.weapon !== "knife" &&
            e.seat !== seat &&
            Math.hypot(
              e.impact.point.x - camera.position.x,
              e.impact.point.y - camera.position.y,
              e.impact.point.z - camera.position.z,
            ) < SHOT_AT_M &&
            performance.now() - shotAtAt > SHOT_AT_GAP_MS
          ) {
            shotAtAt = performance.now();
            options.onShotAt?.();
          }
        }
      }
      if (!seat)
        for (const e of state.events) {
          if (e.id !== undefined && e.id <= lastEventId) continue;
          if (e.id !== undefined) lastEventId = e.id;
          if (e.type === "impact" && e.impact && e.weapon !== "knife")
            impacts.emit(e.impact, performance.now());
          if (e.type === "nade-throw" || e.type === "nade-detonate")
            grenades.event(e, false, Date.now() + lastServerOffset, camera.position);
          if (e.type === "shot" && e.seat)
            actorFor(e.seat).shot(
              performance.now(),
              e.weapon === "knife" ? (e.attack ?? "slash") : undefined,
            );
        }
      lastRound = state.round;
      const other = state.players[seat === "B" ? "A" : "B"];
      remoteMotion.pushFrame(
        other,
        frame.poseAt ?? frame.serverNow,
        visibility[seat === "B" ? "A" : "B"] !== false,
        Array.isArray(frame.trail) ? frame.trail.slice(0, 6) : undefined,
      );
    },
    lock: () => capturePointer(renderer.domElement),
    dispose() {
      // (While the scene is whole: three's shared lookup texture, handed back at the end.)
      const lookup = litLookup(renderer, scene);
      stopped = true;
      perf.dispose();
      cancelAnimationFrame(animation);
      observer.disconnect();
      if (locked()) document.exitPointerLock();
      document.removeEventListener("mousemove", mouse);
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      document.removeEventListener("wheel", wheel);
      document.removeEventListener("mousedown", mousedown);
      grenades.dispose();
      document.removeEventListener("contextmenu", contextmenu);
      document.removeEventListener("mouseup", mouseup);
      document.removeEventListener("pointerlockchange", pointer);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", clear);
      const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>();
      const collect = (o: THREE.Object3D) => {
        if (o instanceof THREE.Sprite) materials.add(o.material);
        if (
          o instanceof THREE.Mesh ||
          o instanceof THREE.LineSegments ||
          o instanceof THREE.Points
        ) {
          geometries.add(o.geometry);
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) materials.add(m);
          if (o instanceof THREE.InstancedMesh) o.dispose();
        }
      };
      scene.traverse(collect);
      viewScene.traverse(collect);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      sun.shadow.map?.dispose();
      artDisposed = true;
      logoTexture.dispose();
      contactTexture.dispose();
      weave.dispose();
      muzzle.dispose();
      // Dispose every prepared gun, including MP5/Deagle and future loadouts.
      // A hand-maintained list previously left four model/shared-texture leases alive.
      for (const view of Object.values(authoredViews)) view.dispose();
      for (const view of Object.values(knifeViews)) view.dispose();
      for (const pool of Object.values(casingPools)) pool.dispose();
      weaponKit.dispose();
      environment.dispose();
      reflections?.dispose();
      impacts.dispose();
      blood.dispose();
      characters.A.dispose();
      characters.B.dispose();
      skins.dispose();
      // What the whole page shares, handed back so this renderer no longer listens on it and
      // can be collected once the match is over (shared-release.ts).
      releaseSharedRifleTextures();
      releaseWeaponSkins();
      disposeFirstPersonSkins();
      lookup?.dispose();
      renderer.dispose();
      // Each mount owns its context. Release the native drawing buffers on SPA
      // navigation rather than waiting for the browser's context/GC limit.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
