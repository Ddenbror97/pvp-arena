import * as THREE from "three";
import { poseClipDrive } from "./death-clip";
import { fetchFpsAsset } from "./asset-cache";

/**
 * Lying prone and crawling (owner, 2026-11-29): the owner's set of Adobe Mixamo clips, baked by
 * scripts/fps/locomotion/bake-prone.mjs into per-bone rotations in the characters' root space,
 * the way the death, the ladder climb and the rappel are:
 * - `forward`, `back`: "Prone Forward" and "Crawl Backwards In Prone", a cycle each, their
 *   travel taken out. A cycle is played per `stride` crawled (the body is moved by the server),
 *   so what a clip plants on the ground stays where it is put at any pace;
 * - `left`, `right`: crawling sideways (there is no clip for it: made in the bake from the
 *   lying pose: a reach of the near arm and leg, the body over, the far ones after);
 * - `idle`: "Prone Idle", lying still behind the gun;
 * - `turnLeft`, `turnRight`: "Prone Left Turn" / "Prone Right Turn", the shuffle round as the
 *   body turns where it lies (a cycle per TURN_CYCLE turned);
 * - `down`: "Crouch To Prone", the way down, and played backwards the way up;
 * - `death`: "Prone Death" ("crawl death use this animation"), played once where the body lay.
 * The character's root is on the ground at the body's point (under the head and shoulders, where
 * the server has it), facing −z: the body lies behind it. Presentation only.
 */
export const PRONE_CLIP_URL = "/fps/locomotion/prone-v1.json";

export type ProneClipName =
  "forward" | "back" | "left" | "right" | "idle" | "turnLeft" | "turnRight" | "down" | "death";
/** The body turns this far (rad) in a cycle of a turn's shuffle. */
export const TURN_CYCLE = 1.4;

type Clip = {
  loop: boolean;
  ms: number;
  /** Travel a cycle, in hip heights. */
  stride: number;
  rot: number[][];
  /** The hips from the ground under the head's mean place (hip heights). */
  hips: number[][];
};
type ProneClipData = {
  unit: number;
  bones: string[];
  restDir: number[][];
  clips: Record<ProneClipName, Clip>;
};

let data: ProneClipData | null = null;
let loading: Promise<ProneClipData | null> | null = null;

export function loadProneClip(): Promise<ProneClipData | null> {
  if (data) return Promise.resolve(data);
  if (!loading)
    loading =
      typeof fetch === "undefined" || typeof location === "undefined"
        ? Promise.resolve(null)
        : fetchFpsAsset(PRONE_CLIP_URL)
            .then((r) => (r.ok ? (r.json() as Promise<ProneClipData>) : null))
            .then((d) => (data = d))
            .catch(() => null);
  return loading;
}

export const proneClipReady = () => data !== null;

/** Length of the death where it lay (ms); its own 1867 before the clips are in. */
export const proneDeathMs = () => data?.clips.death.ms ?? 1867;
/** Lying still's own length (ms): it breathes at its own pace. */
export const proneIdleMs = () => data?.clips.idle.ms ?? 4933;

/** The clips given directly (tests and tools: there is nothing to fetch from). */
export function primeProneClip(d: unknown) {
  data = d as ProneClipData;
}

/** Up to this many clips are blended into one pose. */
export const PRONE_LAYERS = 5;
/**
 * What to pose: `count` clips, each `phase` cycles into it (one played once: that share of it,
 * held at its end; a still one ignores it) and its
 * weight (their sum is the pose; they need not add to one). The character fills one of these
 * and hands it over every frame (nothing is made anew).
 */
export type ProneBlend = {
  count: number;
  clip: ProneClipName[];
  phase: number[];
  weight: number[];
};
export const newProneBlend = (): ProneBlend => ({
  count: 0,
  clip: Array.from({ length: PRONE_LAYERS }, () => "idle" as ProneClipName),
  phase: new Array<number>(PRONE_LAYERS).fill(0),
  weight: new Array<number>(PRONE_LAYERS).fill(0),
});

const qa = new THREE.Quaternion(),
  qb = new THREE.Quaternion(),
  q = new THREE.Quaternion(),
  q2 = new THREE.Quaternion(),
  rootQ = new THREE.Quaternion(),
  rootInv = new THREE.Quaternion(),
  parentQ = new THREE.Quaternion(),
  v = new THREE.Vector3(),
  w = new THREE.Vector3();
/** Each layer's two frames and the share between them. */
const fi = new Int32Array(PRONE_LAYERS),
  fj = new Int32Array(PRONE_LAYERS),
  ft = new Float32Array(PRONE_LAYERS);

/**
 * Bind the clips to a rig whose bones are at rest; `unit` is the rig's rest hip height in root
 * space (m).
 */
export function bindProneClip(root: THREE.Object3D, bones: Map<string, THREE.Bone>, unit: number) {
  if (!data) return null;
  const d = data;
  const hips = bones.get("Hips");
  if (!hips) return null;
  const drive = poseClipDrive(d, root, bones);
  /** The pose the rig had before, per driven bone (root space), for a blend out of it. */
  const was = drive.map(() => new THREE.Quaternion());
  return {
    /** Metres this rig crawls in a cycle of a clip. */
    stride: (name: ProneClipName) => d.clips[name].stride * unit,
    /**
     * Pose the rig: the blend's clips by their weights, the hips `ahead` m in front of where the
     * clips have them (root space, toward −z). `mix` < 1: only that far from the pose the rig
     * has now (0: left as it is … 1: the clips' alone) — the way down from the feet and back.
     */
    apply(blend: ProneBlend, ahead: number, mix = 1) {
      let total = 0;
      for (let l = 0; l < blend.count; l++) {
        const c = d.clips[blend.clip[l]!];
        const n = c.rot.length;
        const f = c.loop
          ? (((blend.phase[l]! % 1) + 1) % 1) * n
          : Math.max(0, Math.min(1, blend.phase[l]!)) * (n - 1);
        fi[l] = Math.min(n - 1, Math.floor(f));
        fj[l] = c.loop ? (fi[l]! + 1) % n : Math.min(n - 1, fi[l]! + 1);
        ft[l] = f - Math.floor(f);
        total += blend.weight[l]!;
      }
      if (!(total > 0)) return;
      root.getWorldQuaternion(rootQ);
      rootInv.copy(rootQ).invert();
      const partly = mix < 0.999;
      if (partly) {
        // Everything as it is posed now, before any parent below is turned.
        for (let b = 0; b < drive.length; b++)
          was[b]!.copy(rootInv).multiply(drive[b]!.bone.getWorldQuaternion(q));
        hips.getWorldPosition(w);
      }
      for (let b = 0; b < drive.length; b++) {
        const { bone, index, base } = drive[b]!;
        const k = index * 4;
        let sum = 0;
        for (let l = 0; l < blend.count; l++) {
          const weight = blend.weight[l]!;
          if (!(weight > 0)) continue;
          const c = d.clips[blend.clip[l]!];
          const r = c.rot[fi[l]!]!,
            s = c.rot[fj[l]!]!;
          qa.set(r[k]!, r[k + 1]!, r[k + 2]!, r[k + 3]!);
          qb.set(s[k]!, s[k + 1]!, s[k + 2]!, s[k + 3]!);
          q2.slerpQuaternions(qa, qb, ft[l]!);
          sum += weight;
          if (sum === weight) q.copy(q2);
          else q.slerp(q2, weight / sum);
        }
        q.multiply(base);
        if (partly) q.copy(q2.copy(was[b]!).slerp(q, mix));
        q.premultiply(rootQ);
        bone.parent!.getWorldQuaternion(parentQ);
        bone.quaternion.copy(parentQ.invert().multiply(q));
        bone.updateWorldMatrix(false, true);
      }
      // The hips' place from the body's point, in this rig's hip heights.
      v.set(0, 0, 0);
      for (let l = 0; l < blend.count; l++) {
        const weight = blend.weight[l]!;
        if (!(weight > 0)) continue;
        const c = d.clips[blend.clip[l]!];
        const a = c.hips[fi[l]!]!,
          e = c.hips[fj[l]!]!,
          t = ft[l]!;
        v.x += (a[0]! + (e[0]! - a[0]!) * t) * weight;
        v.y += (a[1]! + (e[1]! - a[1]!) * t) * weight;
        v.z += (a[2]! + (e[2]! - a[2]!) * t) * weight;
      }
      v.multiplyScalar(unit / total);
      v.z -= ahead;
      root.localToWorld(v);
      if (partly) v.lerpVectors(w, v, mix);
      hips.parent!.worldToLocal(v);
      hips.position.copy(v);
      hips.updateWorldMatrix(false, true);
    },
  };
}

/**
 * Where in a crawl's cycle the body is pulled over the ground (the share of the cycle a pull
 * begins at): the sound of it (the owner's recording, br-audio.ts crawl) is played there, and
 * the first-person gun moves with it. Forward: the one pull after the reach. Back: the two
 * pushes. Sideways: the body going over between the two pairs of reaches.
 */
export const CRAWL_PULLS: Record<
  "forward" | "back" | "left" | "right" | "turn",
  readonly number[]
> = {
  forward: [0.45],
  back: [0.05, 0.55],
  left: [0.2],
  right: [0.2],
  // (Turning where it lies: the legs come round.)
  turn: [0.25],
};
/** Whether a cycle that went from `before` to `after` (cycles, `after` ≥ `before`) began a pull. */
export function crawlPullBegan(marks: readonly number[], before: number, after: number) {
  if (!(after > before)) return false;
  for (const m of marks) if (Math.floor(after - m) > Math.floor(before - m)) return true;
  return false;
}
/**
 * The crawls' strides in hip heights (as baked; the defaults before the clips are in), for what
 * keeps a cycle without a rig: your own crawl in first person.
 */
export const crawlStride = (name: "forward" | "back" | "left" | "right") =>
  data?.clips[name].stride ?? { forward: 0.55, back: 0.4077, left: 0.2877, right: 0.2877 }[name];

/**
 * A crawl's cycle kept from the way a body goes (your own, in first person: there is no rig to
 * keep it): `phase` (cycles), `pulls` (pulls begun so far, for the sound) and `moving` (0 … 1).
 * `hip`: the hip height the strides are for (m).
 */
export class CrawlCycle {
  phase = 0;
  pulls = 0;
  moving = 0;
  /** Along the body (+ forward) and across it (+ right), eased: the way it crawls. */
  along = 0;
  across = 0;
  constructor(private readonly hip = 0.96) {}
  reset() {
    this.moving = this.along = this.across = 0;
  }
  /** `forward`, `right`: what the body moved this frame in its own frame (m); `dt` s. */
  step(forward: number, right: number, dt: number) {
    const distance = Math.hypot(forward, right);
    const k = 1 - Math.exp(-dt * 12);
    const speed = dt > 0 ? distance / dt : 0;
    this.moving += (Math.min(1, speed / 0.3) - this.moving) * k;
    if (distance > 1e-5) {
      this.along += (forward / distance - this.along) * k;
      this.across += (right / distance - this.across) * k;
    }
    if (this.moving < 0.05 || distance <= 0) return;
    const f = Math.max(0, this.along),
      b = Math.max(0, -this.along),
      s = Math.abs(this.across);
    const sum = f + b + s || 1;
    const stride =
      ((f * crawlStride("forward") + b * crawlStride("back") + s * crawlStride("right")) / sum) *
      this.hip;
    const before = this.phase;
    this.phase += distance / Math.max(0.1, stride);
    const clip = s > f + b ? "right" : f >= b ? "forward" : "back";
    if (crawlPullBegan(CRAWL_PULLS[clip], before, this.phase)) this.pulls++;
  }
}
