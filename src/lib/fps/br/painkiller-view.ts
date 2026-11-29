import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { AK_VIEWMODEL, M4_VIEWMODEL } from "../authored-viewmodel";
import {
  decodeClip,
  FRAME_FLOATS,
  OFF,
  OFF_PILLS,
  PILL_FLOATS,
  PILLS,
  sampleClip,
  type PainkillerClip,
} from "./painkiller-clip";
import { createPainkillerHands } from "./painkiller-hands";

/**
 * Taking the Painkillers in first person (owner, 2026-11-29): the two hands (painkiller-hands.ts),
 * the bottle with its hinged lid and two capsules (painkillers.glb), played from the baked clip
 * (painkiller-clip.ts; the lab's solved and checked frames).
 *
 * The right hand brings the bottle up already in its grip; the left pinches the lid's tab and
 * swings it open; the bottle is tipped over the cupped left palm and shaken twice, a capsule
 * each; the left hand takes them to the mouth; it comes back, closes the lid, and the bottle
 * goes away. The lid is on its hinge throughout, so it is never loose.
 *
 * Both arm dresses are built: the Police duty sleeves and watch (every gun but the AK, the
 * knife, the grenades) and the Terrorist's snow-camo smock (the AK). The gloves and their rig
 * are the same mesh on both (the lab's audit), so one clip fits both.
 *
 * A use that is stopped part way (X, a switch, a sprint, a death) drops the hands out of the
 * picture with whatever they hold, in a quarter of a second, and the gun comes back up.
 */
export type PainkillerDress = "police" | "jacket";
const EXIT_MS = 260;
/** The gun going down and coming up (ms each way). */
const GUN_MS = 280;

export type PainkillerView = ReturnType<typeof createPainkillerView>;
export function createPainkillerView(
  camera: THREE.PerspectiveCamera,
  loader: GLTFLoader,
  url: (path: string) => string,
  /** `web: false` leaves the right glove's web to be made by hand (`web()`: the lab, after its bake). */
  options: { web?: boolean } = {},
) {
  const root = new THREE.Group();
  root.name = "painkillers-first-person";
  root.visible = false;
  camera.add(root);
  const rigs = {
    police: createPainkillerHands(root, M4_VIEWMODEL, camera),
    jacket: createPainkillerHands(root, AK_VIEWMODEL, camera),
  };
  const props = new THREE.Group();
  root.add(props);
  let bottle: THREE.Object3D | null = null,
    lid: THREE.Object3D | null = null,
    clip: PainkillerClip | null = null,
    loaded = false,
    stopped = false;
  const pills: THREE.Object3D[] = [];
  const ready = Promise.all([
    rigs.police.ready,
    rigs.jacket.ready,
    loader.loadAsync(url("/fps/br/models/painkillers.glb")).then((g) => {
      const b = g.scene.getObjectByName("Painkillers"),
        pill =
          g.scene.getObjectByName("Painkiller_Pill") ?? g.scene.getObjectByName("Painkiller Pill");
      if (!b || !pill) throw new Error("painkillers.glb: parts missing");
      bottle = b;
      lid = b.getObjectByName("Lid") ?? null;
      props.add(b);
      for (let i = 0; i < PILLS; i++) {
        const p = i ? pill.clone() : pill;
        p.visible = false;
        pills.push(p);
        props.add(p);
      }
      props.traverse((o) => {
        o.layers.set(1);
        if (o instanceof THREE.Mesh) {
          o.castShadow = o.receiveShadow = false;
          o.frustumCulled = false;
        }
      });
    }),
    fetch(url("/fps/br/models/painkillers-pov.bin"))
      .then((r) => {
        if (!r.ok) throw new Error(`painkillers-pov.bin HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => {
        clip = decodeClip(b);
      })
      // (Without its clip the use shows as it did before: the gun stays, the HUD and sounds.)
      .catch((e) => console.warn("Painkillers clip unavailable.", e)),
  ])
    .then(() => {
      loaded = !stopped;
      if (loaded && options.web !== false) webs();
    })
    .catch((e) => console.warn("Painkillers first person unavailable.", e));

  const frame = new Float32Array(FRAME_FLOATS);
  const q = new THREE.Quaternion(),
    e = new THREE.Vector3();
  let seconds = -1,
    exit = -1,
    gun = 0,
    dress: PainkillerDress = "police";

  /**
   * The right glove's web at the thumb (painkiller-hands.ts addWeb), from its grip on the bottle
   * (the same on every frame), kept out of the bottle's own glass.
   */
  const BOTTLE_RADIUS = 0.0247,
    BOTTLE_BODY = 0.068;
  const bottleInverse = new THREE.Matrix4(),
    bottleMatrix = new THREE.Matrix4(),
    ONE = new THREE.Vector3(1, 1, 1);
  function webs() {
    if (!clip) return 0;
    sampleClip(clip, 1, frame);
    const b = OFF.bottle;
    bottleMatrix.compose(
      e.set(frame[b]!, frame[b + 1]!, frame[b + 2]!).clone(),
      q.set(frame[b + 3]!, frame[b + 4]!, frame[b + 5]!, frame[b + 6]!).clone(),
      ONE,
    );
    bottleInverse.copy(bottleMatrix).invert();
    const outOfGlass = (p: THREE.Vector3) => {
      p.applyMatrix4(bottleInverse);
      const r = Math.hypot(p.x, p.z),
        wall = BOTTLE_RADIUS + 0.0003;
      if (p.y > -0.002 && p.y < BOTTLE_BODY && r < wall && r > 1e-6) {
        p.x *= wall / r;
        p.z *= wall / r;
      }
      p.applyMatrix4(bottleMatrix);
    };
    let drawn = 0;
    for (const rig of [rigs.police, rigs.jacket]) {
      if (!rig.loaded) continue;
      const o = OFF.R;
      q.set(frame[o + 3]!, frame[o + 4]!, frame[o + 5]!, frame[o + 6]!);
      e.set(frame[o + 7]!, frame[o + 8]!, frame[o + 9]!);
      rig.setHand("R", frame[o]!, frame[o + 1]!, frame[o + 2]!, q, e, frame, o + 10);
      drawn += rig.addWeb("R", outOfGlass);
    }
    return drawn;
  }
  function pose(dressNow: PainkillerDress) {
    if (!clip || !bottle) return;
    sampleClip(clip, seconds, frame);
    rigs.police.root.visible = dressNow === "police";
    rigs.jacket.root.visible = dressNow === "jacket";
    const rig = rigs[dressNow];
    for (const side of ["R", "L"] as const) {
      const o = OFF[side];
      q.set(frame[o + 3]!, frame[o + 4]!, frame[o + 5]!, frame[o + 6]!);
      e.set(frame[o + 7]!, frame[o + 8]!, frame[o + 9]!);
      rig.setHand(side, frame[o]!, frame[o + 1]!, frame[o + 2]!, q, e, frame, o + 10);
    }
    const b = OFF.bottle;
    bottle.position.set(frame[b]!, frame[b + 1]!, frame[b + 2]!);
    bottle.quaternion.set(frame[b + 3]!, frame[b + 4]!, frame[b + 5]!, frame[b + 6]!);
    if (lid) lid.rotation.x = -frame[OFF.lid]!;
    for (let i = 0; i < pills.length; i++) {
      const o = OFF_PILLS + i * PILL_FLOATS,
        p = pills[i]!;
      p.visible = frame[o + 7]! > 0.5;
      p.position.set(frame[o]!, frame[o + 1]!, frame[o + 2]!);
      p.quaternion.set(frame[o + 3]!, frame[o + 4]!, frame[o + 5]!, frame[o + 6]!);
    }
  }

  return {
    root,
    rigs,
    ready,
    get loaded() {
      return loaded;
    },
    get clip() {
      return clip;
    },
    /** The hands are in the picture (the gun's pass is drawn for them). */
    get shown() {
      return root.visible;
    },
    /** How far down the gun is for them (0 in the hands … 1 out of the picture), eased. */
    get gunDown() {
      return gun * gun * (3 - 2 * gun);
    },
    /**
     * This frame: `at` seconds into the use (null: not taking any, or stopped), on the arms
     * `wear`, moved with the walk's sway (`sx`…: metres and radians, as the gun and the knife).
     */
    update(
      dtMs: number,
      at: number | null,
      wear: PainkillerDress,
      sx = 0,
      sy = 0,
      sz = 0,
      pitch = 0,
      yaw = 0,
      roll = 0,
    ) {
      if (!loaded || !clip) {
        gun = Math.max(0, gun - dtMs / GUN_MS);
        return;
      }
      let down = false;
      if (at !== null) {
        seconds = Math.min(clip.seconds, Math.max(0, at));
        dress = wear;
        exit = -1;
        down = seconds >= clip.gun.down && seconds < clip.gun.up;
      } else if (seconds >= 0) {
        // Stopped: finished (the hands are already away) or cut short (they drop out).
        if (seconds >= clip.gun.up) seconds = -1;
        else {
          exit = exit < 0 ? 0 : exit + dtMs;
          if (exit >= EXIT_MS) seconds = exit = -1;
          else down = exit < EXIT_MS * 0.5;
        }
      }
      gun = Math.min(1, Math.max(0, gun + (down ? dtMs : -dtMs) / GUN_MS));
      if (seconds < 0) {
        root.visible = false;
        return;
      }
      root.visible = true;
      const k = exit < 0 ? 0 : exit / EXIT_MS,
        drop = k * k;
      root.position.set(sx, sy - 0.5 * drop, sz + 0.06 * drop);
      root.rotation.set(pitch - 0.5 * drop, yaw, roll);
      pose(dress);
    },
    /** Lab and checks: the clip at `at` seconds on `wear`, nothing else. */
    show(at: number, wear: PainkillerDress) {
      seconds = at;
      exit = -1;
      root.visible = true;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      pose(wear);
    },
    setClip(next: PainkillerClip) {
      clip = next;
      if (options.web !== false) webs();
    },
    /** Make the right glove's web now (once): how many of its vertices were drawn out. */
    web() {
      return webs();
    },
    dispose() {
      stopped = true;
      loaded = false;
      rigs.police.dispose();
      rigs.jacket.dispose();
      props.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
          m.dispose();
        }
      });
      root.removeFromParent();
    },
  };
}
