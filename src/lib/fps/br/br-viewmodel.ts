import { alignedSightPosition } from "./sight-alignment";
import type { GrenadeCue } from "../grenades/grenade-audio";
import * as THREE from "three";
import { weaponSkinByCode, type WeaponSkinId } from "../weapon-skins";
import { ATTACHMENT_SKIN_PARTS, prepareWeaponSkin } from "../weapon-skin-material";
import { rifleFinishTextures } from "../rifle-materials";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  AK_VIEWMODEL,
  AWP_POLICE_VIEWMODEL,
  createAuthoredViewmodel,
  HUNTING_POLICE_VIEWMODEL,
  DEAGLE_POLICE_VIEWMODEL,
  M4_VIEWMODEL,
  MP5_POLICE_VIEWMODEL,
  SPAS12_POLICE_VIEWMODEL,
} from "../authored-viewmodel";
import {
  SPAS12_EQUIP_FROM,
  SPAS12_INSPECT,
  SPAS12_INSPECT_MS,
  SPAS12_VIEWMODEL_REST,
  spas12Equip,
} from "../spas12-animation";
import { sampleVec } from "../reload-animation";
import { DEAGLE_VIEWMODEL_REST } from "../deagle-animation";
import { MP5_VIEWMODEL_REST } from "../mp5-animation";
import { AWP_VIEWMODEL_REST, boltPose, RELOAD_BOLT, SHOT_BOLT } from "../awp-animation";
import { createGrenadeViewmodel } from "../grenades/grenade-viewmodel";
import { createKarambitViewmodel } from "../karambit-viewmodel";
import { isKarambitInspect } from "../karambit-animator";
import type { GrenadeView } from "../grenades/grenade-timeline";
import { createMuzzleFlash } from "../muzzle-flash";
import {
  AK_CASING,
  casingPoolOf,
  createShellCasings,
  DEAGLE_CASING,
  M4_CASING,
  MP5_CASING,
  SPAS12_CASING,
} from "../shell-casings";
import { createViewmodelMotion } from "../viewmodel-motion";
import {
  findMount,
  foldM4FrontPost,
  fitAttachments,
  loadAttachmentParts,
  normPart,
  removeAttachments,
  type AttachmentMount,
  type AttachmentParts,
} from "./attachment-fit";
import type { Gun } from "./inventory";
import { ITEMS, type ItemId, type OpticDef, type WeaponDef } from "./items";
import { reloadClip } from "./reload-progress";
import { createPainkillerView } from "./painkiller-view";

/**
 * First-person guns for the battle royale: the 1v1/5v5 authored AK-47, M4 and AWP and the
 * battle royale MP5, Desert Eagle and SPAS-12 (arms, reload, bolt and slide clips, sway), drawn in their own pass like the arena renderer, plus the owner's
 * attachments (art/blender/br/build_attachments.mjs): any optic sits on the gun's top rail
 * (AK rail adapter; M4 carry handle removed; the snipers have no scope of their own: the AWP's
 * and the Hunting Rifle's are never drawn) and any muzzle device on the
 * barrel, so every accessory fits every gun. The M4 is unsuppressed unless it carries the
 * Silencer, which then shows as its own suppressor.
 *
 * Aiming (right mouse): the gun slides so the optic's reticle sits on the screen centre and the
 * world camera zooms by the optic's magnification; magnified scopes (4× and above) switch to a
 * full-screen scope view instead (the page draws the reticle).
 *
 * With no gun drawn the Karambit is in the hand (both hands, the 1v1/5v5 clips, F inspects).
 */
type Variant = "ak47" | "m4" | "awp" | "hunting" | "mp5" | "deagle" | "spas12";
const REST = {
  // renderer.ts VIEWMODEL_REST / M4_VIEWMODEL_REST and awp-animation.ts AWP_VIEWMODEL_REST;
  // the MP5's and Deagle's researched holds (mp5-animation.ts, deagle-animation.ts).
  ak47: { x: 0.14, y: -0.12, z: -0.2, pitch: 0.012, yaw: 0.014, roll: -0.05 },
  m4: { x: 0.14, y: -0.12, z: -0.2, pitch: 0.012, yaw: 0.014, roll: -0.05 },
  awp: AWP_VIEWMODEL_REST,
  // The Hunting Rifle is built on the AWP's grips and scope eye: the same hold.
  hunting: AWP_VIEWMODEL_REST,
  mp5: MP5_VIEWMODEL_REST,
  deagle: DEAGLE_VIEWMODEL_REST,
  spas12: SPAS12_VIEWMODEL_REST,
};
/** Optic magnification from which aiming switches to the full-screen scope view. */
export const SCOPE_VIEW_ZOOM = 3;
const AIM_MS = 160;
/** Eye to a reflex sight's reticle when aimed (metres; irons and rails: 0.2). */
const SIGHT_EYE_M = 0.13;

export function createBrViewmodel(renderer: THREE.WebGLRenderer, loader: GLTFLoader, base: string) {
  const viewScene = new THREE.Scene();
  const viewCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 8);
  // The authored viewmodels draw on layer 1 (arena renderer convention); attachments on 0.
  viewCamera.layers.enable(1);
  viewScene.add(viewCamera);
  viewScene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 1.9));
  const key = new THREE.DirectionalLight(0xfff0d8, 1.6);
  key.position.set(-1, 2, 1);
  viewScene.add(key);
  const group = new THREE.Group();
  viewCamera.add(group);
  const views = {
    ak47: createAuthoredViewmodel(group, true, AK_VIEWMODEL),
    m4: createAuthoredViewmodel(group, true, M4_VIEWMODEL),
    awp: createAuthoredViewmodel(group, true, AWP_POLICE_VIEWMODEL),
    hunting: createAuthoredViewmodel(group, true, HUNTING_POLICE_VIEWMODEL),
    // Police sleeves, like the AWP, the knife and the grenades in the battle royale.
    mp5: createAuthoredViewmodel(group, true, MP5_POLICE_VIEWMODEL),
    deagle: createAuthoredViewmodel(group, true, DEAGLE_POLICE_VIEWMODEL),
    spas12: createAuthoredViewmodel(group, true, SPAS12_POLICE_VIEWMODEL),
  };
  const flash = createMuzzleFlash();
  group.add(flash.root);
  flash.root.visible = false;
  // Spent cases from the ejection port (the 1v1/5v5 casings: 7.62 for the AK, 5.56 for the M4,
  // 9 mm for the MP5, .50 AE for the Deagle); the AWP's bolt keeps its case in the BR.
  const casings = {
    ak: createShellCasings(1, AK_CASING),
    m4: createShellCasings(1, M4_CASING),
    mp5: createShellCasings(1, MP5_CASING),
    deagle: createShellCasings(1, DEAGLE_CASING),
    // The SPAS-12 throws out a whole 12 gauge hull.
    spas12: createShellCasings(1, SPAS12_CASING),
  };
  for (const pool of Object.values(casings)) viewScene.add(pool.mesh);
  const ejectAt = new THREE.Vector3(),
    ejectRight = new THREE.Vector3(),
    ejectUp = new THREE.Vector3(),
    ejectBack = new THREE.Vector3();
  const motion = createViewmodelMotion();
  // Attachments: one template per mesh name, cloned onto each gun as needed.
  let parts: AttachmentParts = new Map();
  const url = (p: string) => new URL(p.replace(/^\//, ""), base).href;
  const attachmentsReady = loadAttachmentParts(loader, url("/fps/br/models/attachments.glb")).then(
    (p) => {
      parts = p;
    },
  );
  // Grenades in hand: the 1v1/5v5 first-person grenade arms and clips (police sleeves, like
  // the player's own character), driven by the same local handling (LocalGrenadeHands).
  const nadeHands = createGrenadeViewmodel(viewCamera, M4_VIEWMODEL);
  let handsUp = false;
  // Taking the Painkillers (painkiller-view.ts): the two hands, the bottle and its capsules from
  // the baked clip; the gun (or the knife) goes down for them and comes back by itself.
  const pills = createPainkillerView(viewCamera, loader, url);
  let pillsAt: number | null = null;
  // The Karambit (always carried; in the hand whenever no gun is drawn): the 1v1/5v5 two-hand
  // first-person knife and its Blender clips, on the same police sleeves as the grenades.
  const knifeGroup = new THREE.Group();
  viewCamera.add(knifeGroup);
  const knife = createKarambitViewmodel(knifeGroup, M4_VIEWMODEL);
  let knifeUp = false;
  let knifeCue: ((cue: string) => void) | null = null;
  void knife.ready.then(() => {
    // The inspections and idle tricks play silent, as in the 1v1/5v5 (owner, 2026-11-13).
    if (knife.animator)
      knife.animator.onCue = (cue, clip) => {
        if (!isKarambitInspect(clip)) knifeCue?.(cue);
      };
  });
  /**
   * The pictures sent to the GPU ahead of their first draw (warmTextures): what is left of them,
   * and for which guns in the kit the list was made.
   */
  const warmQueue: THREE.Texture[] = [];
  let warmKey: string | null = null;
  const texturesOf = (root: THREE.Object3D, out: Set<THREE.Texture>) =>
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        for (const v of Object.values(mat))
          if ((v as THREE.Texture | null)?.isTexture) out.add(v as THREE.Texture);
        // A shader's own pictures (the rifles' finishes: rifle-materials.ts), shared by every
        // rifle: the first one drawn sent them, on the frame of its first pickup.
        for (const t of rifleFinishTextures(mat)) out.add(t);
      }
    });
  const ready = Promise.all([
    pills.ready,
    ...Object.values(views).map((v) => v.ready),
    attachmentsReady,
    nadeHands.ready,
    knife.ready,
  ]).then(() => {
    viewScene.updateMatrixWorld(true);
    viewScene.matrixWorldAutoUpdate = false;
  });

  const mounts = new Map<Variant, AttachmentMount>();
  function mountFor(id: Variant): AttachmentMount | null {
    const cached = mounts.get(id);
    if (cached) return cached;
    const view = views[id];
    if (!view.loaded) return null;
    const master = view.root.getObjectByName("Weapon_Master");
    if (!master) return null;
    master.updateWorldMatrix(true, true);
    const m = findMount(master, id, master.worldToLocal(group.localToWorld(view.muzzle().clone())));
    // Under a red dot or a scope the M4's front post folds down out of the sight's window.
    if (id === "m4") foldM4FrontPost(m);
    mounts.set(id, m);
    return m;
  }

  let current: Variant | null = null;
  let fitted = "";
  const fittedParts: THREE.Object3D[] = [];
  let opticAim: THREE.Vector3 | null = null;
  /** The fitted optic's mesh: hidden only behind a magnified scope's full-screen view. */
  let opticMesh: THREE.Object3D | null = null;
  let gunOptic: OpticDef | null = null;
  /** The fitted Laser Sight's lens point (laser-beam.ts), null without one. */
  let laserEmitter: THREE.Object3D | null = null;
  function fit(gun: Gun) {
    const id = gun.item as Variant;
    const skin = weaponSkinByCode(gun.skin ?? 0)?.id ?? null;
    const key = `${id}:${gun.optic}:${gun.muzzle}:${gun.laser ?? null}:${skin}`;
    const mount = mountFor(id);
    if (!mount || key === fitted) return;
    fitted = key;
    removeAttachments(fittedParts);
    // The gun's weapon skin goes on its Silencer and scopes too.
    const r = fitAttachments(
      mount,
      id,
      parts,
      gun.optic,
      gun.muzzle,
      { skin: { id: skin, model: "firstPerson" } },
      gun.laser ?? null,
    );
    fittedParts.push(...r.added);
    opticAim = r.opticAim;
    opticMesh = r.opticMesh;
    laserEmitter = r.laserEmitter;
    gunOptic = gun.optic ? (ITEMS[gun.optic] as OpticDef) : null;
  }

  const sightPoint = new THREE.Vector3(),
    sightPosition = new THREE.Vector3(),
    sightLine = new THREE.Vector3(),
    sightFix = new THREE.Quaternion(),
    sightTurn = new THREE.Quaternion();
  const FORWARD = new THREE.Vector3(0, 0, -1);
  let aimT = 0;
  /**
   * How far the Laser Sight's beam follows the barrel rather than the crosshair (0 … 1): out of
   * the ready position (sprinting, reloading) the gun turns aside and the beam goes with it
   * (owner, 2026-11-29: "when running fast the gun is pointing slightly to the side but the
   * laser does not follow, same when reload"). Eased as the gun moves there and back.
   */
  let reloadBlend = 0;
  const LASER_FOLLOW_IN = 10,
    LASER_FOLLOW_OUT = 9;
  let kick = 0,
    shots = 0,
    shotAt = -1e9;
  // The SPAS-12's own equip (raised into the ready position) and inspection (F), both
  // client-only offsets on the whole viewmodel (spas12-animation.ts); frame-clock ms.
  let equipAt = -1e9,
    equipPending = false,
    inspectAt = -1e9;
  return {
    ready,
    set onGrenadeCue(callback: (cue: GrenadeCue) => void) {
      nadeHands.onCue = (cue) => {
        if (cue === "pin-out") callback("pin");
        else if (cue === "release") callback("throw");
        else if (cue === "draw") callback("draw");
      };
    },
    /** First-person Karambit sound cues (equip, flips, spins, catches, slash, stab). */
    set onKnifeCue(callback: (cue: string) => void) {
      knifeCue = callback;
    },
    /** A swing (the caller gates it on the knife's draw time and cooldown, like the server). */
    knifeAttack(kind: "slash" | "stab") {
      knife.animator?.attack(kind);
    },
    /** F: one of the two inspects (cosmetic; a swing or a switch cuts it). */
    knifeInspect() {
      if (knifeUp) knife.animator?.inspect();
    },
    /** Show or hide the knife hands and the guns for a shader compile (hidden ones are skipped). */
    prepareCompile(show: boolean) {
      knife.prepareCompile(show);
      // Every gun too: a gun's programs were otherwise compiled on the frame it first came into
      // the hand (the AK-47's own: 380 ms of the first pickup's frame in skin-pickup-lab.mjs,
      // compiled there without the browser's parallel compile). Each view shows itself again
      // on its next update.
      for (const v of Object.values(views)) v.root.visible = show && v.loaded;
      // Cases have no instances until the first shot: draw one for the compile.
      for (const pool of Object.values(casings)) pool.mesh.count = show ? 1 : 0;
    },
    /** Compile fitted optics in the first-person scene, including their lit reticles.
     * The world/loot pass has fog and different geometry, so it cannot warm these variants. */
    async prepareAttachments() {
      // Every gun's attachment mount measured now (a few hundred raycasts against the gun):
      // measured on its first fit, it was a quarter of a second of the first pickup's frame for
      // the AK-47 in skin-pickup-lab.mjs. One a task, so the loading screen keeps drawing.
      for (const id of Object.keys(views) as Variant[]) {
        mountFor(id);
        await new Promise((r) => setTimeout(r, 0));
      }
      try {
        for (const [id, def] of Object.entries(ITEMS)) {
          if (def.category !== "optic") continue;
          // (The Laser Sight with each: its materials compiled too.)
          fit({ item: "m4", mag: 0, optic: id as ItemId, muzzle: "silencer", laser: "laser" });
          await renderer.compileAsync(viewScene, viewCamera);
        }
      } finally {
        // Restore the bare rifle; preparation must never equip loot or leave a sight fitted.
        fit({ item: "m4", mag: 0, optic: null, muzzle: null });
        fitted = "";
      }
    },
    viewScene,
    viewCamera,
    /**
     * The pictures the first frame on foot draws, sent to the GPU now, `n` a call
     * (renderer.initTexture): the Karambit's hands and sleeves (in the hand with no gun drawn)
     * and the views of `guns` (and of attachments named among them). Three sends a picture the first time it is drawn, and a landing's
     * first frame sent them all at once: 36 MB of the hands' pictures on Intel UHD at the low
     * tier's half size, a frame of 55 ms (final rendering audit, 2026-12-08). Called during the
     * flight, nothing is left for the landing. True once every one of them is there (one not
     * loaded yet is waited for).
     */
    warmTextures(guns: readonly string[], n = 1) {
      const key = guns.join();
      if (key !== warmKey) {
        warmKey = key;
        const all = new Set<THREE.Texture>();
        texturesOf(knifeGroup, all);
        for (const g of guns) {
          if (g in views) texturesOf(views[g as Variant].root, all);
          else {
            // An attachment (a scope, a muzzle device, the Laser Sight): its part's pictures.
            const mesh = (ITEMS[g as ItemId] as { mesh?: string } | undefined)?.mesh;
            const part = mesh ? parts.get(normPart(mesh)) : undefined;
            if (part) texturesOf(part, all);
          }
        }
        warmQueue.length = 0;
        warmQueue.push(...all);
      }
      let sent = 0;
      for (let i = warmQueue.length - 1; i >= 0 && sent < n; i--) {
        const t = warmQueue[i]!;
        // (Its picture not loaded yet: asked for again next time.)
        if (t.version === 0) continue;
        warmQueue.splice(i, 1);
        // (Already there: drawn, or sent before.)
        if ((renderer.properties.get(t) as { __version?: number }).__version === t.version)
          continue;
        renderer.initTexture(t);
        sent++;
      }
      return warmQueue.length === 0;
    },
    /**
     * Ready the weapon skin `gun` would be drawn in (its skin, or `own`: the skin you own for its
     * kind, which it takes when you pick it up), on the gun and on its fitted Silencer and
     * scope, before it is first in the hand: the skin's files downloaded, its pictures sent to
     * the GPU one a frame and its shader compiled (weapon-skin-material.ts prepareWeaponSkin).
     * Battle royale: guns lying near you (owner, 2026-12-14: the game froze the first time a
     * skinned gun was picked up). Once per skin; true once ready (false: no skin, not loaded).
     */
    async prepareSkin(
      gun: Pick<Gun, "item" | "optic" | "muzzle"> & { skin?: number },
      own: WeaponSkinId | null = null,
    ) {
      const view = (views as Record<string, (typeof views)[keyof typeof views]>)[gun.item];
      if (!view?.loaded || !view.skinGun) return false;
      const mine = weaponSkinByCode(gun.skin ?? 0);
      const id = mine?.gun === view.skinGun ? mine.id : own;
      if (!id) return false;
      const jobs = [
        prepareWeaponSkin(view.root, view.skinGun, id, {
          model: "firstPerson",
          own: true,
          attachments: true,
        }),
      ];
      await attachmentsReady;
      for (const part of [gun.optic, gun.muzzle]) {
        if (!part || !(ATTACHMENT_SKIN_PARTS as readonly string[]).includes(part)) continue;
        // (The M4's Silencer is its own suppressor, in the gun's skin: attachment-fit.ts.)
        if (gun.item === "m4" && part === "silencer") continue;
        const template = parts.get(normPart((ITEMS[part] as { mesh: string }).mesh));
        if (template)
          jobs.push(
            prepareWeaponSkin(template, view.skinGun, id, {
              model: "firstPerson",
              part: part as (typeof ATTACHMENT_SKIN_PARTS)[number],
              attachments: true,
            }),
          );
      }
      return (await Promise.all(jobs)).every(Boolean);
    },
    /** The gun group (tests and the attachment check). */
    group,
    /** The gun in hand (null: unarmed) and its attachments. */
    setGun(gun: Gun | null) {
      const id = (gun?.item ?? null) as Variant | null;
      if (id !== current) {
        current = id;
        fitted = "";
        equipPending = id === "spas12";
        inspectAt = -1e9;
      }
      if (gun) fit(gun);
      // The gun's own weapon skin (inventory.ts Gun.skin; it belongs to the gun).
      if (id && id in views) {
        const view = views[id as keyof typeof views];
        const skin = weaponSkinByCode(gun?.skin ?? 0);
        if (view.skinGun)
          view.setWeaponSkin(skin?.gun === view.skinGun ? skin.id : null, { attachments: true });
      }
    },
    /** Your Karambit's weapon skin (null: the standard knife). Cosmetic only. */
    setKnifeSkin(id: WeaponSkinId | null) {
      knife.setWeaponSkin(id);
    },
    /** F: look the gun over (the SPAS-12; cosmetic, cut by a shot, a reload, aiming, a switch). */
    gunInspect(now: number) {
      if (current === "spas12" && now - inspectAt > SPAS12_INSPECT_MS) inspectAt = now;
    },
    shot(now: number) {
      inspectAt = -1e9;
      kick = 1;
      shots++;
      shotAt = now;
      // The case leaves the port (not a bolt action's: its bolt is worked after the shot).
      if (current && current !== "awp" && current !== "hunting") {
        const v = views[current];
        if (v.loaded && v.ejectionPort(ejectAt)) {
          group.updateWorldMatrix(true, false);
          group.localToWorld(ejectAt);
          ejectRight.set(1, 0, 0).transformDirection(group.matrixWorld);
          ejectUp.set(0, 1, 0).transformDirection(group.matrixWorld);
          ejectBack.set(0, 0, 1).transformDirection(group.matrixWorld);
          casings[current === "spas12" ? "spas12" : casingPoolOf(current)].emit(
            ejectAt,
            ejectRight,
            ejectUp,
            ejectBack,
            now,
          );
        }
      }
    },
    /** Aim amount 0..1 (eased), for the zoom and the HUD. */
    get aim() {
      return aimT;
    },
    /** True while a magnified optic fills the view (no gun has a scope of its own). */
    scopeView(gun: Gun | null) {
      if (!gun?.optic || aimT < 0.95) return false;
      return (ITEMS[gun.optic] as OpticDef).zoom >= SCOPE_VIEW_ZOOM;
    },
    update(
      dt: number,
      now: number,
      o: {
        gun: Gun | null;
        aiming: boolean;
        reload: number;
        empty: boolean;
        moving: boolean;
        sprinting: boolean;
        airborne: boolean;
        lookX: number;
        lookY: number;
        silenced: boolean;
        flash: boolean;
        /** The Karambit is in the hand (on foot, no gun or grenade drawn). */
        knife: boolean;
        walking: boolean;
        backward: boolean;
        strafe: number;
        /** Steady Aim: the sway's scale while aiming (1 without the perk). */
        aimSway?: number;
        /**
         * Prone (prone.ts): how far down (0 … 1), the crawl's cycle (cycles; prone-clip.ts
         * CrawlCycle) and how much it is moving (0 … 1). The gun is held low and canted, lowered
         * out of the way on the way down and up, and goes with each reach and pull of a crawl.
         */
        prone?: { t: number; phase: number; moving: number };
      },
    ) {
      aimT = THREE.MathUtils.clamp(aimT + (o.aiming ? dt : -dt) / AIM_MS, 0, 1);
      {
        const want = o.gun && o.reload > 0 && o.reload < 1 ? 1 : 0;
        const rate = want > reloadBlend ? LASER_FOLLOW_IN : LASER_FOLLOW_OUT;
        reloadBlend += (want - reloadBlend) * (1 - Math.exp((-rate * dt) / 1000));
      }
      kick = Math.max(0, kick - dt / 90);
      for (const [id, v] of Object.entries(views) as Array<[Variant, (typeof views)["ak47"]]>) {
        if (id !== current) {
          v.update(false, 0, 0);
          continue;
        }
        let bolt = null;
        // `o.reload` is the reload's progress, 0 → 1. The clips and the AWP's bolt take the time
        // gone (as renderer.ts in 1v1/5v5); they were given the time left, so every reload played
        // backwards, from the full magazine back to the empty one, then snapped to rest.
        // The Hunting Rifle works its bolt on the AWP's timeline (same cycle and reload).
        const bolted = id === "awp" || id === "hunting" ? (ITEMS[id] as WeaponDef) : null;
        const clip = reloadClip(o.reload, (bolted ?? (ITEMS.awp as WeaponDef)).reloadMs);
        if (bolted) {
          if (clip.t > 0 && o.empty) bolt = boltPose(clip.boltMs, RELOAD_BOLT);
          else if (now - shotAt < bolted.intervalMs) bolt = boltPose(now - shotAt, SHOT_BOLT);
        }
        v.update(!!o.gun, clip.t, kick, o.empty ? "empty" : "tactical", bolt);
      }
      const sway = motion.update({
        dt,
        lookX: o.lookX,
        lookY: o.lookY,
        // The Karambit's walk/run clips carry their own stride; keep look sway and breathing.
        // (Flat on the ground the gun goes with the crawl's cycle, below: no walking bob.)
        moving: o.moving && !o.knife && !((o.prone?.t ?? 0) >= 1),
        sprinting: o.sprinting && !o.knife && !o.prone,
        airborne: o.airborne,
        reloading: o.reload > 0,
        kick,
        shot: shots,
      });
      const rest = current ? REST[current] : REST.ak47;
      // (Steady Aim eases in with the aim: the hip's sway is the same with or without it.)
      const swayScale = (1 - aimT * 0.85) * (1 - aimT * (1 - (o.aimSway ?? 1)));
      group.rotation.set(
        rest.pitch * (1 - aimT) + sway.pitch * swayScale,
        rest.yaw * (1 - aimT) + sway.yaw * swayScale,
        rest.roll * (1 - aimT) + sway.roll * swayScale,
      );
      group.position.set(
        rest.x + sway.x * swayScale,
        rest.y + sway.y * swayScale,
        rest.z + sway.z * swayScale,
      );
      // The Painkillers' hands, with the walk's sway (a little of it: they are busy), on the
      // sleeves of the gun that went down for them; the gun dips out of the picture meanwhile.
      pills.update(
        dt,
        pillsAt,
        current === "ak47" ? "jacket" : "police",
        sway.x * 0.5,
        sway.y * 0.5,
        sway.z * 0.5,
        sway.pitch * 0.5,
        sway.yaw * 0.5,
        sway.roll * 0.5,
      );
      const down = pills.gunDown;
      if (down > 0) {
        group.position.y -= 0.36 * down;
        group.position.x += 0.05 * down;
        group.rotation.x -= 0.55 * down;
        group.rotation.z -= 0.25 * down;
      }
      if (o.prone) {
        const t = Math.min(1, o.prone.t);
        // Lying behind the gun: a little lower and canted on the elbows (gone in the sights).
        const flat = t * t * (3 - 2 * t) * (1 - aimT);
        // On the way down or up the hands are busy with the ground: the gun dips out of the view.
        const busy = Math.sin(Math.PI * t) * (1 - 0.6 * aimT);
        // The crawl: the gun goes forward and down with the reach, and comes back and rolls
        // with the pull (forward clip: the reach to 0.45 of the cycle, the pull from there).
        const u = o.prone.phase - Math.floor(o.prone.phase);
        const go = o.prone.moving * (t >= 1 ? 1 : 0) * (1 - 0.7 * aimT);
        const reach = Math.sin(Math.PI * Math.min(1, u / 0.45)),
          pull = u > 0.45 ? Math.sin((Math.PI * (u - 0.45)) / 0.55) : 0;
        group.position.x += -0.012 * flat + 0.006 * go * (pull - reach);
        group.position.y += -0.014 * flat - 0.07 * busy - 0.016 * go * reach + 0.008 * go * pull;
        group.position.z += 0.01 * flat - 0.02 * go * reach + 0.014 * go * pull;
        group.rotation.x += -0.5 * busy - 0.05 * go * reach;
        group.rotation.y += 0.05 * busy;
        group.rotation.z += -0.1 * flat - 0.25 * busy + 0.07 * go * (pull - reach);
      }
      if (current === "spas12") {
        if (equipPending) {
          equipPending = false;
          equipAt = now;
        }
        const up = spas12Equip(now - equipAt);
        if (up !== 0) {
          const { position: p, rotation: r } = SPAS12_EQUIP_FROM;
          group.position.set(
            group.position.x + p[0] * up,
            group.position.y + p[1] * up,
            group.position.z + p[2] * up,
          );
          group.rotation.set(
            group.rotation.x + r[0] * up,
            group.rotation.y + r[1] * up,
            group.rotation.z + r[2] * up,
          );
        }
        // The inspection ends with anything else the hands have to do.
        if (o.aiming || o.reload > 0 || o.sprinting) inspectAt = -1e9;
        const look = (now - inspectAt) / SPAS12_INSPECT_MS;
        if (look > 0 && look < 1) {
          const p = sampleVec(SPAS12_INSPECT.position, look),
            r = sampleVec(SPAS12_INSPECT.rotation, look);
          group.position.set(
            group.position.x + p[0],
            group.position.y + p[1],
            group.position.z + p[2],
          );
          group.rotation.set(
            group.rotation.x + r[0],
            group.rotation.y + r[1],
            group.rotation.z + r[2],
          );
        }
      }
      if (current && aimT > 0) {
        const mount = mounts.get(current);
        // Iron sights with a marked front post (MP5, Deagle): turn the gun so the rear
        // aperture and the front post line up on the view axis, then place the aperture.
        if (mount?.ironAim && mount.ironFront && !opticAim) {
          // Master → group space (both world matrices are from the same update, so their
          // relation holds whatever the group's pose this frame), then into the camera.
          const front = mount.master.localToWorld(sightLine.copy(mount.ironFront));
          group.worldToLocal(front);
          const rear = group.worldToLocal(
            mount.master.localToWorld(sightPoint.copy(mount.ironAim)),
          );
          sightLine.sub(rear).normalize().applyQuaternion(group.quaternion);
          sightFix.setFromUnitVectors(sightLine, FORWARD);
          const k = aimT * aimT * (3 - 2 * aimT);
          group.quaternion.premultiply(sightTurn.identity().slerp(sightFix, k));
        }
        const target =
          opticAim ??
          mount?.ironAim ??
          (mount ? sightPoint.copy(mount.rail).setY(mount.rail.y + 0.02) : null);
        if (mount && target) {
          sightPoint.copy(target);
          mount.master.localToWorld(sightPoint);
          group.worldToLocal(sightPoint);
          const eye = opticAim && gunOptic && gunOptic.zoom < SCOPE_VIEW_ZOOM ? SIGHT_EYE_M : 0.2;
          alignedSightPosition(sightPosition, sightPoint, group.quaternion, eye);
          group.position.lerp(sightPosition, aimT * aimT * (3 - 2 * aimT));
        }
      }
      // Muzzle flash at the (possibly extended) muzzle: none with a flash hider or silencer.
      const since = now - shotAt;
      flash.root.visible = !!o.gun && o.flash && since < 45;
      if (flash.root.visible && current) {
        const v = views[current];
        flash.update(45 - since, 0, 0, shots);
        flash.root.position.copy(v.muzzle());
        flash.root.scale.multiplyScalar(o.silenced ? 0.42 : 1);
      }
      group.visible = !!o.gun && down < 0.98;
      for (const pool of Object.values(casings)) pool.update(dt, now);
      // Karambit: the animator's state machine (idle, walk/run, air, swings, inspects), then
      // its controls pose the two hands; framed like the arena renderer (rest at zero).
      knifeUp = o.knife && knife.loaded;
      knife.root.visible = false;
      if (knife.animator) {
        const pose = knife.animator.update({
          dt: dt / 1000,
          equipped: knifeUp,
          moving: o.moving ? (o.walking ? 0.5 : 1) : 0,
          walking: o.walking,
          backward: o.backward,
          strafe: o.strafe,
          airborne: o.airborne,
          reducedMotion: false,
        });
        if (knifeUp) {
          knife.pose(pose);
          knife.root.visible = down < 0.98;
          const vp = pose.viewPosition;
          knifeGroup.position.set(sway.x + vp.x, sway.y + vp.y - 0.36 * down, sway.z + vp.z);
          knifeGroup.rotation.set(sway.pitch - 0.55 * down, sway.yaw, sway.roll);
        }
      }
      // Sights stay in view when aimed: their frames are open and the lit reticle sits on
      // their own glass (sight-reticle.ts). Magnified scopes switch to the full-screen view.
      if (opticMesh)
        opticMesh.visible = !(gunOptic && gunOptic.zoom >= SCOPE_VIEW_ZOOM && aimT >= 0.95);
    },
    /**
     * Taking Painkillers this frame: seconds into the clip (painkiller-anim.ts; a shortened use
     * plays it faster), or null when none are being taken (finished, or stopped: the hands then
     * drop out by themselves). Call before `update`.
     */
    painkillers(seconds: number | null) {
      pillsAt = seconds;
    },
    /** The Painkillers' clip is loaded (until then a use shows as before: the gun stays up). */
    get painkillersReady() {
      return pills.loaded && !!pills.clip;
    },
    /** The grenade hands this frame (hidden unless a grenade is drawn). */
    grenade(dt: number, view: GrenadeView) {
      nadeHands.update(dt / 1000, view);
      handsUp = view.kind !== "hidden";
    },
    /** Draw the gun over the scene; true when it was drawn (its pass clears the depth). */
    /**
     * The Laser Sight's lens in the view camera's own space (its depth −z), or false with no
     * laser on the gun in hand (none fitted, the gun lowered for the knife or a grenade).
     * Each node's matrix is made from its pose as it stands (the animation's), so this matches
     * the frame about to be drawn.
     */
    laserEmitter(out: THREE.Vector3, dir?: THREE.Vector3) {
      if (!laserEmitter || !current || knifeUp || handsUp || pills.gunDown > 0.02) return false;
      out.set(0, 0, 0);
      // The lens looks down the device's −Z (attachment-fit.ts placeLaser): the barrel's way.
      dir?.set(0, 0, -1);
      for (let o: THREE.Object3D | null = laserEmitter; o && o !== viewCamera; o = o.parent) {
        if (!o.visible) return false;
        o.updateMatrix();
        out.applyMatrix4(o.matrix);
        dir?.transformDirection(o.matrix);
      }
      return true;
    },
    /** How far the beam follows the barrel (0: to the crosshair … 1: where the gun points). */
    get laserFollow() {
      return Math.max(motion.sprint, reloadBlend);
    },
    /** The view camera's vertical field of view (degrees): the gun is drawn with it. */
    get viewFov() {
      return viewCamera.fov;
    },
    render(camera: THREE.PerspectiveCamera, hidden: boolean) {
      if (hidden || (!current && !handsUp && !knifeUp && !pills.shown)) return false;
      if (viewCamera.aspect !== camera.aspect) {
        viewCamera.aspect = camera.aspect;
        viewCamera.updateProjectionMatrix();
      }
      viewCamera.position.copy(camera.position);
      viewCamera.quaternion.copy(camera.quaternion);
      // The world matrices of what is shown only. three's updateMatrixWorld recomposes hidden
      // branches too, and everything rides on this camera: the other six guns, the grenade
      // hands, the knife and the Painkillers were all recomposed every frame (performance
      // audit 2026-12-01: 4 % of the frame's script time for parts nobody sees). A part that
      // is shown again is recomposed here before it is next drawn.
      viewCamera.updateWorldMatrix(false, false);
      for (const child of viewCamera.children) {
        if (!child.visible) continue;
        if (child !== group) child.updateMatrixWorld(true);
        else {
          group.updateWorldMatrix(false, false);
          for (const view of group.children) if (view.visible) view.updateMatrixWorld(true);
        }
      }
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(viewScene, viewCamera);
      renderer.autoClear = true;
      return true;
    },
    dispose() {
      removeAttachments(fittedParts);
      for (const v of Object.values(views)) v.dispose();
      nadeHands.dispose();
      pills.dispose();
      knife.dispose();
      flash.dispose();
      for (const pool of Object.values(casings)) pool.dispose();
    },
  };
}
