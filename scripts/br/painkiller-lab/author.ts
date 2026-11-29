import * as THREE from "three";
import { basisQuaternion, f, poseHand, type HandPose, type Side } from "@/lib/fps/hand-rig";
import { FOREARM_M, type PainkillerHands } from "@/lib/fps/br/painkiller-hands";
import {
  alignQuaternions,
  FRAME_FLOATS,
  HAND_FLOATS,
  OFF,
  OFF_PILLS,
  PILL_FLOATS,
  PK_FPS,
} from "@/lib/fps/br/painkiller-clip";

/**
 * Painkiller lab: the animation's author. Everything the game plays back is worked out here, in
 * the browser, on the real rig: grips are SOLVED against the bottle's and the lid's geometry with
 * the gloves' own skinned vertices (not guessed from one camera), the arms come from a two-bone
 * solver on the characters' measured bones, and each frame is then checked (validate.ts).
 *
 * Spaces: the view (camera at the origin, −Z forward, metres); the bottle (base centre at the
 * origin, +Y to the lid, +Z the label and the lid's tab, the hinge at −Z); a hand (wrist at the
 * origin, X along the fingers, Y out of the palm).
 */
export const SECONDS = 5;
export const FRAMES = SECONDS * PK_FPS + 1;
/** The characters' own arms (audit: police 0.280 / 0.282, terrorist 0.286 / 0.281). */
export const UPPER_ARM = 0.28,
  FOREARM = FOREARM_M;
/** Shoulder joints from the eyes (audit: 0.19 out, 0.14–0.17 down; the eyes ~0.1 ahead). */
export const SHOULDER = {
  R: new THREE.Vector3(0.19, -0.15, 0.1),
  L: new THREE.Vector3(-0.19, -0.15, 0.1),
};
/** The mouth from the eyes. */
export const MOUTH = new THREE.Vector3(0, -0.072, -0.03);
/** Glove compression allowed at a contact (the padding gives; metres). */
export const PRESS = 0.0008;

export type Bottle = {
  hinge: THREE.Vector3;
  capRadius: number;
  capHeight: number;
  cap: THREE.Vector3;
  tab: { at: THREE.Vector3; width: number; thick: number; depth: number };
  mouth: THREE.Vector3;
  pill: { length: number; radius: number };
};
/** The bottle's outline (radius, height): the audit's measured profile. */
const PROFILE: [number, number][] = [
  [0, 0],
  [0.0242, 0],
  [0.0247, 0.0025],
  [0.0247, 0.065],
  [0.0245, 0.0675],
  [0.0242, 0.07],
  [0.023, 0.0725],
  [0.0203, 0.075],
  [0.0166, 0.0775],
  [0.0166, 0.0883],
  [0, 0.0883],
];
export const LID_OPEN = THREE.MathUtils.degToRad(106);

const V = () => new THREE.Vector3();
const dirv = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const ramp = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

function sdPolygon(r: number, y: number) {
  let d = Infinity,
    inside = false;
  for (let i = 0, j = PROFILE.length - 1; i < PROFILE.length; j = i++) {
    const [ax, ay] = PROFILE[j]!,
      [bx, by] = PROFILE[i]!;
    const ex = bx - ax,
      ey = by - ay,
      wx = r - ax,
      wy = y - ay;
    const k = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(wx - ex * k, wy - ey * k));
    if (ay > y !== by > y && r < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}
const sdBox = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
  const qx = Math.abs(x) - hx,
    qy = Math.abs(y) - hy,
    qz = Math.abs(z) - hz;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0)
  );
};
const sdCylinderY = (x: number, y: number, z: number, r: number, y0: number, y1: number) => {
  const dr = Math.hypot(x, z) - r,
    dy = Math.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2;
  return Math.min(Math.max(dr, dy), 0) + Math.hypot(Math.max(dr, 0), Math.max(dy, 0));
};

export type Pose60 = Float32Array;
type Key = {
  t: number;
  /** Stops here (no speed through the key). */
  hold?: boolean;
  space: "view" | "bottle" | "lid";
  p: THREE.Vector3;
  q: THREE.Quaternion;
};
type PoseKey = { t: number; pose: (t: number) => Pose60 };

export function createAuthor(rig: PainkillerHands, bottle: Bottle) {
  const S = rig.scale;
  rig.hideEnds = false;
  rig.root.position.set(0, 0, 0);
  rig.root.quaternion.identity();
  // ---------------------------------------------------------------- the rig as a measuring tool
  const local = (side: Side) => ({
    wrist: V(),
    hand: new THREE.Vector3(1, 0, 0),
    palm: new THREE.Vector3(0, 1, 0),
    across: new THREE.Vector3(0, 0, rig.hands[side].acrossSign),
  });
  const FLAT: HandPose = {
    index: f(0, 0, 0, 4),
    middle: f(0, 0, 0, 0),
    ring: f(0, 0, 0, -4),
    little: f(0, 0, 0, -8),
    thumb: [
      [0.6, 0.15, 0.78],
      [0.7, 0.15, 0.7],
      [0.75, 0.15, 0.64],
    ],
  };
  const reference = {} as Record<Side, THREE.Quaternion[]>;
  const IDENTITY = new THREE.Quaternion();
  const place = (side: Side, p: THREE.Vector3, q: THREE.Quaternion) => {
    const h = rig.hands[side];
    h.wrist.position.copy(p).multiplyScalar(1 / S);
    h.wrist.quaternion.copy(q);
  };
  /** Finger pose by forward kinematics, always from the same flat hand (no path dependence). */
  /**
   * The thumb turned about its own length (radians at its base; the joints beyond it follow), so
   * its pad, not its side, is what meets a thing it wraps: forward kinematics by direction alone
   * leaves that turn to chance.
   */
  const thumbRoll: Record<Side, number> = { R: 0, L: 0 };
  function rollThumb(side: Side, dirs: HandPose["thumb"], roll: number) {
    const h = rig.hands[side];
    const chain = [h.bones[12]!, h.bones[13]!, h.bones[14]!, h.bones[14]!.children[0]!];
    for (let i = 0; i < 3; i++) chain[i]!.quaternion.copy(reference[side]![12 + i]!);
    const wq = new THREE.Quaternion(),
      a = V(),
      b = V(),
      to = V();
    for (let i = 0; i < 3; i++) {
      h.wrist.updateWorldMatrix(true, true);
      h.wrist.getWorldQuaternion(wq);
      const d = dirs[i]!;
      to.set(d[0]!, d[1]!, d[2]! * h.acrossSign)
        .normalize()
        .applyQuaternion(wq);
      chain[i]!.getWorldPosition(a);
      chain[i + 1]!.getWorldPosition(b).sub(a).normalize();
      const world = chain[i]!.getWorldQuaternion(new THREE.Quaternion()).premultiply(
        new THREE.Quaternion().setFromUnitVectors(b, to),
      );
      chain[i]!.quaternion.copy(
        chain[i]!.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world),
      );
      if (i === 0)
        chain[0]!.quaternion.multiply(
          new THREE.Quaternion().setFromAxisAngle(chain[1]!.position.clone().normalize(), roll),
        );
    }
    h.wrist.updateWorldMatrix(true, true);
  }
  const applyPose = (side: Side, pose: HandPose) => {
    const h = rig.hands[side];
    if (reference[side]) h.bones.forEach((b, i) => b.quaternion.copy(reference[side]![i]!));
    poseHand(h.wrist, side, pose, local(side));
    if (thumbRoll[side]) rollThumb(side, pose.thumb, thumbRoll[side]);
  };
  for (const side of ["R", "L"] as const) {
    place(side, V(), IDENTITY);
    applyPose(side, FLAT);
    reference[side] = rig.hands[side].bones.map((b) => b.quaternion.clone());
  }
  const joints = (side: Side): Pose60 =>
    new Float32Array(rig.hands[side].bones.flatMap((b) => b.quaternion.toArray()));
  const setJoints = (side: Side, j: ArrayLike<number>, at = 0) =>
    rig.hands[side].bones.forEach((b, i) =>
      b.quaternion.set(j[at + i * 4]!, j[at + i * 4 + 1]!, j[at + i * 4 + 2]!, j[at + i * 4 + 3]!),
    );
  // Which joint each glove vertex rides (0–14 as HAND_JOINTS, 15 the hand itself).
  const segments = {} as Record<Side, Int8Array>;
  const groups = {} as Record<Side, number[][]>;
  for (const side of ["R", "L"] as const) {
    const mesh = rig.hands[side].gloves!,
      si = mesh.geometry.getAttribute("skinIndex"),
      sw = mesh.geometry.getAttribute("skinWeight");
    const jointOf = mesh.skeleton.bones.map((b) => rig.hands[side].bones.indexOf(b));
    const seg = new Int8Array(si.count);
    const g: number[][] = Array.from({ length: 16 }, () => []);
    for (let i = 0; i < si.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      const j = jointOf[si.getComponent(i, best)]!;
      seg[i] = j < 0 ? 15 : j;
      g[seg[i]!]!.push(i);
    }
    segments[side] = seg;
    groups[side] = g;
  }
  const scratch = V();
  const refresh = () => {
    rig.root.updateMatrixWorld(true);
    for (const side of ["R", "L"] as const) rig.hands[side].gloves!.skeleton.update();
  };
  /** Skinned glove vertices (view space, metres); `only` limits it to some vertices. */
  const skin = (side: Side, only?: number[], out?: Float32Array) => {
    refresh();
    const mesh = rig.hands[side].gloves!,
      position = mesh.geometry.getAttribute("position");
    const n = only ? only.length : position.count;
    const result = out ?? new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const i = only ? only[k]! : k;
      mesh.applyBoneTransform(i, scratch.fromBufferAttribute(position, i));
      result[k * 3] = scratch.x;
      result[k * 3 + 1] = scratch.y;
      result[k * 3 + 2] = scratch.z;
    }
    return result;
  };
  const vertexAt = (side: Side, index: number) => {
    const a = skin(side, [index]);
    return new THREE.Vector3(a[0], a[1], a[2]);
  };
  /** The vertex furthest along `facing` within `reach` of `near` (a pad, the palm's hollow). */
  const extreme = (
    side: Side,
    near: THREE.Vector3,
    reach: number,
    facing: THREE.Vector3,
    among?: number[],
  ) => {
    const all = skin(side);
    let best = -1,
      score = -Infinity;
    const n = among ? among.length : all.length / 3;
    for (let k = 0; k < n; k++) {
      const i = among ? among[k]! : k;
      const x = all[i * 3]! - near.x,
        y = all[i * 3 + 1]! - near.y,
        z = all[i * 3 + 2]! - near.z;
      if (Math.hypot(x, y, z) > reach) continue;
      const s = x * facing.x + y * facing.y + z * facing.z;
      if (s > score) {
        score = s;
        best = i;
      }
    }
    return best;
  };
  const boneAt = (side: Side, joint: number, end = false) => {
    const b = rig.hands[side].bones[joint]!;
    refresh();
    return (end ? b.children[0]! : b).getWorldPosition(V());
  };

  // ------------------------------------------------------------------------------- the objects
  const bottleM = new THREE.Matrix4(),
    bottleInv = new THREE.Matrix4(),
    lidInv = new THREE.Matrix4(),
    lidM = new THREE.Matrix4();
  let lidAngle = 0;
  const setBottle = (p: THREE.Vector3, q: THREE.Quaternion, angle: number) => {
    bottleM.compose(p, q, ONE);
    bottleInv.copy(bottleM).invert();
    lidAngle = angle;
    lidM
      .copy(bottleM)
      .multiply(new THREE.Matrix4().makeTranslation(bottle.hinge.x, bottle.hinge.y, bottle.hinge.z))
      .multiply(new THREE.Matrix4().makeRotationX(-angle));
    lidInv.copy(lidM).invert();
  };
  const ONE = new THREE.Vector3(1, 1, 1);
  const capZ = bottle.cap.z - bottle.hinge.z,
    capY0 = bottle.cap.y - bottle.hinge.y,
    tabC = bottle.tab.at.clone().sub(bottle.hinge);
  const t1 = V();
  /** Signed distance to the bottle and its lid (view space). */
  const sdf = (x: number, y: number, z: number, parts: "all" | "bottle" | "lid" = "all") => {
    let d = Infinity;
    if (parts !== "lid") {
      t1.set(x, y, z).applyMatrix4(bottleInv);
      d = sdPolygon(Math.hypot(t1.x, t1.z), t1.y);
    }
    if (parts !== "bottle") {
      t1.set(x, y, z).applyMatrix4(lidInv);
      d = Math.min(
        d,
        sdCylinderY(t1.x, t1.y, t1.z - capZ, bottle.capRadius, capY0, capY0 + bottle.capHeight),
        sdBox(
          t1.x - tabC.x,
          t1.y - tabC.y,
          t1.z - tabC.z,
          bottle.tab.width / 2,
          bottle.tab.thick / 2,
          bottle.tab.depth / 2,
        ),
      );
    }
    return d;
  };
  const minSdf = (points: Float32Array, parts: "all" | "bottle" | "lid" = "all") => {
    let d = Infinity;
    for (let i = 0; i < points.length; i += 3)
      d = Math.min(d, sdf(points[i]!, points[i + 1]!, points[i + 2]!, parts));
    return d;
  };

  // ---------------------------------------------------------------- right hand: the bottle grip
  /**
   * The fist round the bottle, solved in the bottle's own space: the hand lies with its knuckle
   * line along the bottle (index towards the lid), the palm is brought up to the glass until its
   * own vertices touch, then each finger is closed joint by joint, knuckle first, until the
   * vertices of that phalanx (and those beyond it) touch; the thumb last, round the other side,
   * stopping on the glass or on the fingers already there.
   */
  const GRIP = {
    /** Bottle height at the hand's centre line (the middle finger's knuckle). */
    y: 0.027,
    /** Wrist to the bottle's axis, along the hand. */
    x: 0.094,
    /** Where round the bottle the palm sits: degrees from +X towards −Z (behind the label). */
    azimuth: 40,
  };
  const wrapLimits = { mcp: 88, pip: 100, dip: 62 };
  function closeFingers(
    side: Side,
    pose: HandPose,
    distance: (points: Float32Array) => number,
    fingers: (keyof HandPose)[] = ["index", "middle", "ring", "little"],
  ) {
    const order = { index: 0, middle: 3, ring: 6, little: 9 } as Record<string, number>;
    const out = { ...pose } as Record<string, unknown>;
    for (const name of fingers) {
      if (name === "thumb") continue;
      const angles = [...(pose[name] as readonly number[])];
      const base = order[name]!;
      const limit = [wrapLimits.mcp, wrapLimits.pip, wrapLimits.dip].map(THREE.MathUtils.degToRad);
      for (let j = 0; j < 3; j++) {
        const ids = groups[side].slice(base + j, base + 3).flat();
        const clear = (a: number) => {
          angles[j] = a;
          out[name] = angles;
          applyPose(side, out as HandPose);
          return distance(skin(side, ids)) >= -PRESS;
        };
        angles[j] = advance(angles[j]!, limit[j]!, clear);
        out[name] = [...angles];
      }
      // Round the glass, not laid along it: closing knuckle-first leaves a finger straight and
      // touching at one point of its middle. So the knuckle is eased back a step, the two joints
      // beyond it closed again, and the knuckle brought back to the glass; kept while that curls
      // the finger further round.
      for (let pass = 0; pass < 3; pass++) {
        const before = [...angles];
        angles[0] = Math.max(0.1, angles[0]! - THREE.MathUtils.degToRad(5));
        for (const j of [1, 2, 0]) {
          const ids = groups[side].slice(base + j, base + 3).flat();
          const clear = (a: number) => {
            angles[j] = a;
            out[name] = angles;
            applyPose(side, out as HandPose);
            return distance(skin(side, ids)) >= -PRESS;
          };
          angles[j] = advance(angles[j]!, limit[j]!, clear);
        }
        // (Not past where it would leave the glass, nor curl the finger into a hook.)
        applyPose(side, out as HandPose);
        const touching = distance(skin(side, groups[side].slice(base, base + 3).flat())) < 0.0006;
        if (
          !touching ||
          angles[1]! > THREE.MathUtils.degToRad(58) ||
          angles[1]! + angles[2]! <= before[1]! + before[2]! + 0.02
        ) {
          for (let k = 0; k < 3; k++) angles[k] = before[k]!;
          break;
        }
      }
      out[name] = [...angles];
    }
    applyPose(side, out as HandPose);
    return out as HandPose;
  }
  /** Thumb directions from a base direction turned about `across` (towards the fingertips). */
  const thumbRound = (base: number[], a0: number, a1: number, a2: number): HandPose["thumb"] => {
    const turn = (d: number[], a: number) => [
      d[0]! * Math.cos(a) + d[1]! * Math.sin(a),
      d[1]! * Math.cos(a) - d[0]! * Math.sin(a),
      d[2]!,
    ];
    const d0 = turn(base, a0),
      d1 = turn(d0, a1),
      d2 = turn(d1, a2);
    // The end joints lose their lean across the hand as they come round the bottle.
    d1[2] = d1[2]! * 0.25;
    d2[2] = 0;
    return [d0, d1, d2];
  };
  function solveGrip() {
    setBottle(V(), IDENTITY, 0);
    const az = THREE.MathUtils.degToRad(GRIP.azimuth);
    const palmDir = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const Zh = new THREE.Vector3(0, 1, 0),
      Yh = palmDir.clone().negate(),
      Xh = new THREE.Vector3().crossVectors(Yh, Zh);
    const q = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(Xh, Yh, Zh),
    );
    const open: HandPose = {
      // (The fingers drawn together a little, as they are round something small.)
      index: f(6, 8, 4, -5),
      middle: f(6, 8, 4, 0),
      ring: f(6, 8, 4, 5),
      little: f(6, 8, 4, 14),
      thumb: thumbRound([0.05, 0.8, 0.22], -0.5, 0, 0),
    };
    // The palm onto the glass, the fingers round it, the thumb; twice more, because closing the
    // fingers draws the palm's own skin in at the knuckles and the web.
    const wristAt = (gap: number) =>
      new THREE.Vector3(0, GRIP.y, 0)
        .addScaledVector(palmDir, 0.0247 + gap)
        .addScaledVector(Xh, -GRIP.x);
    const palmIds = groups.R[15]!;
    const fingerIds = groups.R.slice(0, 12).flat();
    // The thumb leaves the hand at its index side and comes up and round the front of the bottle
    // (not straight out of the middle of the palm, where it reads as a finger stuck on).
    const BASE = [0.05, 0.8, 0.22];
    let pose = open,
      hi = 0.06,
      wrist = wristAt(hi);
    const turns = [-0.5, 0, 0];
    /** The thumb swung in, then its two joints, each until it touches the glass or a finger. */
    const closeThumb = (from: HandPose): HandPose => {
      applyPose("R", from);
      const others = skin("R", fingerIds).slice();
      const thumbClear = (points: Float32Array) => {
        if (minSdf(points) < -PRESS) return false;
        for (let i = 0; i < points.length; i += 3)
          for (let k = 0; k < others.length; k += 9)
            if (
              Math.hypot(
                points[i]! - others[k]!,
                points[i + 1]! - others[k + 1]!,
                points[i + 2]! - others[k + 2]!,
              ) < 0.0035
            )
              return false;
        return true;
      };
      turns[0] = -0.5;
      turns[1] = turns[2] = 0;
      const caps = [1.1, 1.0, 0.9];
      for (let j = 0; j < 3; j++) {
        const ids = groups.R.slice(12 + j, 15).flat();
        const clear = (a: number) => {
          turns[j] = a;
          applyPose("R", { ...from, thumb: thumbRound(BASE, turns[0]!, turns[1]!, turns[2]!) });
          return thumbClear(skin("R", ids));
        };
        turns[j] = advance(turns[j]!, caps[j]!, clear);
      }
      const made = { ...from, thumb: thumbRound(BASE, turns[0]!, turns[1]!, turns[2]!) };
      applyPose("R", made);
      return made;
    };
    /** The thumb's pad to the glass: the roll about its own length at which most of its skin lies on it. */
    const findRoll = () => {
      let best = 0,
        most = -1;
      for (let roll = -0.9; roll <= 0.9001; roll += 0.15) {
        thumbRoll.R = roll;
        applyPose("R", closeThumb(pose));
        const p = skin("R", groups.R[13]!.concat(groups.R[14]!));
        let on = 0;
        for (let i = 0; i < p.length; i += 3) if (sdf(p[i]!, p[i + 1]!, p[i + 2]!) < 0.002) on++;
        // (A small pull towards no roll: among near-equal contacts, the less twisted thumb.)
        const score = on - 40 * Math.abs(roll);
        if (score > most) {
          most = score;
          best = roll;
        }
      }
      thumbRoll.R = best;
    };
    for (let pass = 0; pass < 4; pass++) {
      if (pass === 2) findRoll();
      applyPose("R", pose);
      let lo = 0;
      hi = 0.06;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        place("R", wristAt(mid), q);
        if (minSdf(skin("R", palmIds)) >= -PRESS) hi = mid;
        else lo = mid;
      }
      wrist = wristAt(hi);
      place("R", wrist, q);
      pose = closeFingers("R", { ...open, thumb: pose.thumb }, (p) => minSdf(p));
      pose = closeThumb(pose);
    }
    applyPose("R", pose);
    const handM = new THREE.Matrix4().compose(wrist, q, ONE);
    return {
      pose,
      joints: joints("R"),
      /** The bottle in the hand's frame. */
      bottleInHand: handM.clone().invert(),
      palmGap: hi,
      turns,
    };
  }
  const grip = solveGrip();
  const bottleInHandP = V(),
    bottleInHandQ = new THREE.Quaternion();
  grip.bottleInHand.decompose(bottleInHandP, bottleInHandQ, V());
  /** The bottle's middle (on its axis) in the hand's frame: what the right hand's keys place. */
  const holdPoint = new THREE.Vector3(0, 0.045, 0).applyMatrix4(grip.bottleInHand);

  // ------------------------------------------------------------------ left hand: poses and pads
  const RELAX: HandPose = {
    index: f(16, 24, 12, 5),
    middle: f(22, 30, 14, 0),
    ring: f(28, 34, 16, -5),
    little: f(34, 36, 16, -10),
    thumb: [
      [0.62, 0.22, 0.75],
      [0.72, 0.3, 0.62],
      [0.8, 0.34, 0.5],
    ],
  };
  /**
   * The hand that works the lid, from the left with the palm to the bottle: the index fingertip
   * round the far side, the thumb at the near side, the lid's width between them; the other
   * fingers curled clear of the bottle.
   */
  const PINCH: HandPose = {
    index: f(18, 36, 24, 2),
    middle: f(74, 92, 48, 0),
    ring: f(86, 100, 50, -8),
    little: f(88, 100, 50, -13),
    thumb: [
      [0.6, 0.5, 0.62],
      [0.8, 0.4, 0.42],
      [0.9, 0.25, 0.3],
    ],
  };
  /** A shallow cup for the capsules. */
  const CUP: HandPose = {
    index: f(30, 32, 18, 2),
    middle: f(32, 34, 18, 0),
    ring: f(34, 36, 20, -2),
    little: f(38, 40, 22, -5),
    thumb: [
      [0.6, 0.42, 0.68],
      [0.78, 0.42, 0.46],
      [0.86, 0.4, 0.3],
    ],
  };
  /** The cup closed a little round them for the way to the mouth. */
  const CUP_CLOSED: HandPose = {
    index: f(46, 50, 26, 1),
    middle: f(48, 52, 26, 0),
    ring: f(52, 54, 28, -2),
    little: f(58, 56, 28, -5),
    thumb: [
      [0.62, 0.5, 0.6],
      [0.76, 0.5, 0.42],
      [0.82, 0.48, 0.3],
    ],
  };
  const solved = (side: Side, pose: HandPose) => {
    applyPose(side, pose);
    return joints(side);
  };
  const POSES = {
    relax: solved("L", RELAX),
    pinch: solved("L", PINCH),
    cup: solved("L", CUP),
    cupClosed: solved("L", CUP_CLOSED),
  };
  // Pads (vertices): the thumb's and the index fingertip's, found on the pinch.
  place("L", V(), IDENTITY);
  applyPose("L", PINCH);
  const padOf = (side: Side, firstJoint: number) => {
    const tip = boneAt(side, firstJoint + 2, true),
      joint = boneAt(side, firstJoint + 2);
    const distal = tip.clone().sub(joint).normalize();
    const facing = new THREE.Vector3(0, 0.8, 0).addScaledVector(distal, 0.6).normalize();
    return extreme(side, tip, tip.distanceTo(joint) * 0.9, facing, groups[side][firstJoint + 2]!);
  };
  const thumbPad = (() => {
    // The thumb's pad faces the index fingertip.
    const tip = boneAt("L", 14, true),
      joint = boneAt("L", 14),
      towards = boneAt("L", 2, true).sub(tip).normalize();
    const distal = tip.clone().sub(joint).normalize();
    return extreme(
      "L",
      tip,
      tip.distanceTo(joint) * 0.9,
      towards.multiplyScalar(0.85).addScaledVector(distal, 0.5).normalize(),
      groups.L[14]!,
    );
  })();
  const indexPad = padOf("L", 0);
  // The palm's hollow in the cup, and where two capsules lie in it (hand frame).
  applyPose("L", CUP);
  const cupCloud = skin("L").slice();
  const restOn = (x: number, z: number, r: number) => {
    // A ball of radius r let down onto the glove at (x, z): its centre's height.
    let y = -Infinity;
    for (let i = 0; i < cupCloud.length; i += 3) {
      const d = Math.hypot(cupCloud[i]! - x, cupCloud[i + 2]! - z);
      if (d < r) y = Math.max(y, cupCloud[i + 1]! + Math.sqrt(r * r - d * d));
    }
    return y;
  };
  const pillRest = (x: number, z: number, yaw: number) => {
    const half = bottle.pill.length / 2 - bottle.pill.radius,
      r = bottle.pill.radius;
    const ax = Math.cos(yaw),
      az = Math.sin(yaw);
    // The capsule as three balls: it rests on the highest of them.
    const ys = [-1, 0, 1].map((k) => restOn(x + ax * half * k, z + az * half * k, r + 0.0006));
    const y0 = ys[0]!,
      y2 = ys[2]!;
    const tilt = Math.atan2(y2 - y0, half * 2);
    const y = Math.max(ys[1]!, (y0 + y2) / 2) + 0.0003;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -yaw, tilt, "YZX"));
    return { p: new THREE.Vector3(x, y, z), q };
  };
  const sgn = rig.hands.L.acrossSign;
  const pillSpots = [pillRest(0.074, -0.004 * sgn, 0.5), pillRest(0.088, 0.012 * sgn, -0.75)];

  const elbowOut = V();
  // ----------------------------------------------------------------------------- the timeline
  const T = {
    in: 0.5,
    reach: 0.88,
    pinch: 1.02,
    open0: 1.12,
    open1: 1.48,
    letGo: 1.64,
    tip0: 1.76,
    tip1: 2.08,
    cup: 2.22,
    drop: [2.3, 2.44],
    fall: 0.14,
    lift0: 2.64,
    back0: 2.66,
    back1: 2.96,
    mouth: 3.1,
    swallow: 3.16,
    lower0: 3.24,
    reach2: 3.64,
    pinch2: 3.78,
    close0: 3.88,
    close1: 4.14,
    letGo2: 4.24,
    stow0: 4.26,
    out: 4.72,
  };
  // Right hand: where the bottle's middle is, and how the hand is turned.
  const hq = (along: THREE.Vector3, palm: THREE.Vector3) => basisQuaternion(along, palm);
  /** The right hand from where the bottle should point (its lid's way) and roughly where the fingers do. */
  const holding = (axis: THREE.Vector3, along: THREE.Vector3) => {
    const x = along.clone().addScaledVector(axis, -along.dot(axis)).normalize();
    return hq(x, new THREE.Vector3().crossVectors(axis, x));
  };
  const UP = holding(dirv(-0.03, 0.86, 0.5), dirv(-0.32, 0.48, -0.82));
  /** A hand in line with its forearm (a straight wrist), for where it rests out of the picture. */
  const straight = (side: Side, wrist: THREE.Vector3, palm: THREE.Vector3) => {
    const e = V();
    elbow(side, wrist, e);
    return hq(e.negate(), palm);
  };
  const LOW_C = new THREE.Vector3(0.2, -0.56, -0.24);
  let LOW = hq(dirv(-0.1, 0.62, -0.78), dirv(-0.93, -0.25, -0.1));
  for (let i = 0; i < 4; i++)
    LOW = straight(
      "R",
      LOW_C.clone().sub(holdPoint.clone().applyQuaternion(LOW)),
      dirv(-0.93, -0.25, -0.1),
    );
  type RKey = { t: number; hold?: boolean; c: THREE.Vector3; q: THREE.Quaternion };
  const HOLD_AT = new THREE.Vector3(0.04, -0.065, -0.385);
  // Pouring: the forearm rolled over about its own length (the wrist stays as it is), so the
  // palm comes on top and the bottle's mouth goes to the left and a little down.
  const wristHold = HOLD_AT.clone().sub(holdPoint.clone().applyQuaternion(UP));
  const forearmHold = V();
  elbow("R", wristHold, forearmHold, UP);
  const POUR = THREE.MathUtils.degToRad(100);
  const TIP = new THREE.Quaternion().setFromAxisAngle(forearmHold, POUR).multiply(UP);
  const TIP_C = wristHold
    .clone()
    .add(new THREE.Vector3(-0.012, 0.03, 0))
    .add(holdPoint.clone().applyQuaternion(TIP));
  const tipBottleQ = TIP.clone().multiply(bottleInHandQ);
  /** The bottle's mouth while it pours (view space). */
  const tipMouth = TIP_C.clone().add(
    new THREE.Vector3(0, bottle.mouth.y - 0.045, 0).applyQuaternion(tipBottleQ),
  );
  const shake = (t: number) =>
    0.006 *
    (Math.exp(-(((t - T.drop[0]! + 0.03) / 0.035) ** 2)) +
      Math.exp(-(((t - T.drop[1]! + 0.03) / 0.035) ** 2)));
  const rightKeys: RKey[] = [
    { t: 0, hold: true, c: LOW_C, q: LOW },
    { t: T.in, hold: true, c: HOLD_AT.clone(), q: UP },
    { t: T.tip0, hold: true, c: HOLD_AT.clone(), q: UP },
    { t: T.tip1, hold: true, c: TIP_C, q: TIP },
    { t: T.back0, hold: true, c: TIP_C, q: TIP },
    { t: T.back1, c: new THREE.Vector3(0.085, -0.06, -0.385), q: UP },
    { t: 3.16, c: new THREE.Vector3(0.09, -0.08, -0.38), q: UP },
    { t: T.reach2 - 0.06, hold: true, c: HOLD_AT.clone(), q: UP },
    { t: T.stow0, hold: true, c: HOLD_AT.clone(), q: UP },
    { t: T.out, hold: true, c: LOW_C, q: LOW },
    { t: SECONDS, hold: true, c: LOW_C, q: LOW },
  ];
  const lidAt = (t: number) =>
    t < T.close0
      ? LID_OPEN * ramp(t, T.open0, T.open1)
      : LID_OPEN * (1 - ramp(t, T.close0, T.close1));

  /** Hermite through keys (zero speed at a `hold`), on 7 numbers: position and quaternion. */
  function spline<K extends { t: number; hold?: boolean }>(
    keys: K[],
    t: number,
    resolve: (k: K, out: number[]) => void,
    out: number[],
  ) {
    let i = 0;
    while (i < keys.length - 2 && t >= keys[i + 1]!.t) i++;
    const k0 = keys[i]!,
      k1 = keys[i + 1]!;
    const v = [0, 1, 2, 3].map(() => new Array<number>(7).fill(0));
    const ids = [Math.max(0, i - 1), i, i + 1, Math.min(keys.length - 1, i + 2)];
    ids.forEach((id, n) => resolve(keys[id]!, v[n]!));
    // Quaternions on one side of the sphere.
    for (let n = 1; n < 4; n++) {
      let dot = 0;
      for (let j = 3; j < 7; j++) dot += v[n]![j]! * v[n - 1]![j]!;
      if (dot < 0) for (let j = 3; j < 7; j++) v[n]![j] = -v[n]![j]!;
    }
    const dt = k1.t - k0.t,
      u = Math.min(1, Math.max(0, (t - k0.t) / dt));
    const u2 = u * u,
      u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1,
      h10 = u3 - 2 * u2 + u,
      h01 = -2 * u3 + 3 * u2,
      h11 = u3 - u2;
    for (let j = 0; j < 7; j++) {
      const m0 =
          k0.hold || ids[0] === ids[1] ? 0 : (v[2]![j]! - v[0]![j]!) / (k1.t - keys[ids[0]!]!.t),
        m1 = k1.hold || ids[3] === ids[2] ? 0 : (v[3]![j]! - v[1]![j]!) / (keys[ids[3]!]!.t - k0.t);
      out[j] = h00 * v[1]![j]! + h10 * dt * m0 + h01 * v[2]![j]! + h11 * dt * m1;
    }
    const n = Math.hypot(out[3]!, out[4]!, out[5]!, out[6]!) || 1;
    for (let j = 3; j < 7; j++) out[j] = out[j]! / n;
    return out;
  }
  const rp = V(),
    rq = new THREE.Quaternion(),
    bp = V(),
    bq = new THREE.Quaternion();
  const s7: number[] = new Array(7).fill(0);
  /** The right hand and the bottle at t. */
  function right(t: number) {
    spline(
      rightKeys,
      t,
      (k, o) => {
        o[0] = k.c.x;
        o[1] = k.c.y;
        o[2] = k.c.z;
        o[3] = k.q.x;
        o[4] = k.q.y;
        o[5] = k.q.z;
        o[6] = k.q.w;
      },
      s7,
    );
    rq.set(s7[3]!, s7[4]!, s7[5]!, s7[6]!);
    rp.set(s7[0]!, s7[1]!, s7[2]!).sub(V().copy(holdPoint).applyQuaternion(rq));
    // The shake that brings the capsules out: along the bottle, twice.
    const k = shake(t);
    bq.copy(rq).multiply(bottleInHandQ);
    if (k) rp.addScaledVector(V().set(0, 1, 0).applyQuaternion(bq), -k);
    bp.copy(bottleInHandP).applyQuaternion(rq).add(rp);
    setBottle(bp, bq, lidAt(t));
  }

  /** How the bottle is turned while it is held up (for directions given as the player sees them). */
  const holdBottleQ = UP.clone().multiply(bottleInHandQ);
  // Working the lid, as a flip lid is worked. Opening: the index fingertip steadies it from
  // behind, on the lid's wall just above the hinge (where it hardly moves), and the thumb, under
  // the tab at the front, pushes the tab up and over towards it. A point is given in the
  // lid's own space (it rides the lid as it swings) or in the bottle's.
  type Contact = {
    space: "lid" | "bottle";
    p: THREE.Vector3;
    n: THREE.Vector3;
    p1: THREE.Vector3;
    n1: THREE.Vector3;
  };
  const lidTop = capY0 + bottle.capHeight;
  const TARGETS = {
    open: {
      // Each contact slides as the lid goes over (p, n with the lid shut; p1, n1 with it standing).
      // The thumb: from the tab's lower front edge (the tab stands 6 mm proud: a gloved thumb
      // catches its edge, it does not go under it) in along the lid's underside.
      thumb: {
        space: "lid",
        p: new THREE.Vector3(0, tabC.y - bottle.tab.thick / 2, tabC.z + bottle.tab.depth / 2),
        n: dirv(0, -0.3, 0.95),
        p1: new THREE.Vector3(0, capY0, capZ + 0.004),
        n1: new THREE.Vector3(0, -1, 0),
      },
      // The index fingertip: from the lid's wall round the back (on the hand's own side, just
      // above the hinge) up onto its top, so the standing lid ends pinched between the two.
      index: {
        space: "lid",
        p: new THREE.Vector3(
          -0.64 * bottle.capRadius,
          capY0 + bottle.capHeight * 0.6,
          capZ - 0.77 * bottle.capRadius,
        ),
        n: new THREE.Vector3(-0.64, 0, -0.77),
        p1: new THREE.Vector3(
          -0.2 * bottle.capRadius,
          capY0 + bottle.capHeight,
          capZ - 0.1 * bottle.capRadius,
        ),
        n1: new THREE.Vector3(0, 1, 0),
      },
      lead: "thumb",
    },
  } as Record<"open" | "close", { thumb: Contact; index: Contact; lead: "thumb" | "index" }>;
  // (Closing is the same two contacts the other way: a push forward on the wall above the hinge
  // turns the lid shut, and the thumb under it lets it down.)
  TARGETS.close = TARGETS.open;
  let working: "open" | "close" = "open";
  const slideBy = (angle: number) => ramp(angle, 0.35, LID_OPEN);
  const slide = (c: Contact, angle: number) => c.p.clone().lerp(c.p1, slideBy(angle));
  const normalOf = (c: Contact, angle: number) =>
    c.n.clone().lerp(c.n1, slideBy(angle)).normalize();
  const inBottle = (c: Contact, angle: number) =>
    c.space === "bottle"
      ? c.p.clone()
      : slide(c, angle).applyMatrix4(new THREE.Matrix4().makeRotationX(-angle)).add(bottle.hinge);
  /** How much of the lid's swing the whole hand turns, and of the leading fingertip's travel it moves (the finger makes the rest). */
  const FOLLOW = 0.24,
    FOLLOW_MOVE = 0.86;
  /** The frame of the left hand's "lid" keys: turned part way about the index's point, moved part way with the lead. */
  const followM = new THREE.Matrix4();
  const follow = () => {
    const set = TARGETS[working];
    const anchor = inBottle(TARGETS.open.index, 0);
    const d = inBottle(set[set.lead], lidAngle)
      .sub(inBottle(set[set.lead], 0))
      .multiplyScalar(FOLLOW_MOVE);
    return followM
      .copy(bottleM)
      .multiply(new THREE.Matrix4().makeTranslation(anchor.x + d.x, anchor.y + d.y, anchor.z + d.z))
      .multiply(new THREE.Matrix4().makeRotationX(-lidAngle * FOLLOW))
      .multiply(new THREE.Matrix4().makeTranslation(-anchor.x, -anchor.y, -anchor.z));
  };
  // The hand for that, in the bottle's space with the lid shut: turned as the player should see
  // it (beside the lid, not over it: fingers away from the player, palm to the bottle), and put
  // where the two pads of the open pinch lie about the two points.
  // (Tipped a little towards the fingers to begin with: the hand rocks back as the lid goes over,
  // and the wrist's bend is shared between the two ends of the swing.)
  // (The lid's tab is turned to the left of the right thumb, which lies up the front of the
  // bottle: the left hand goes round the bottle with it, GRIP.azimuth − 40°.)
  const LID_Q = new THREE.Quaternion()
    .setFromAxisAngle(
      new THREE.Vector3(0, 1, 0).applyQuaternion(holdBottleQ),
      -THREE.MathUtils.degToRad(GRIP.azimuth - 40),
    )
    .multiply(
      new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0).applyQuaternion(holdBottleQ),
        THREE.MathUtils.degToRad(24),
      ),
    )
    .multiply(hq(dirv(0.5, 0.55, -0.67), dirv(0.85, -0.5, 0.15)));
  const pinchHand = (() => {
    const q = holdBottleQ.clone().invert().multiply(LID_Q);
    place("L", V(), q);
    applyPose("L", PINCH);
    // (Nearer the thumb's point than the fingertip's: the thumb is the shorter of the two and
    // has less to give; the index finger makes up the difference.)
    const K = 0.8;
    const mid = vertexAt("L", thumbPad)
      .multiplyScalar(K)
      .add(vertexAt("L", indexPad).multiplyScalar(1 - K));
    const p = inBottle(TARGETS.open.thumb, 0)
      .multiplyScalar(K)
      .add(inBottle(TARGETS.open.index, 0).multiplyScalar(1 - K))
      .sub(mid);
    return { p, q };
  })();

  // Left hand keys.
  const lk = (
    t: number,
    space: Key["space"],
    p: THREE.Vector3,
    q: THREE.Quaternion,
    hold = false,
  ): Key => ({ t, space, p, q, hold });
  /** The pinch hand moved by `d` given in the view's directions (as the bottle is held). */
  const off = (d: THREE.Vector3) =>
    pinchHand.p.clone().add(d.applyQuaternion(holdBottleQ.clone().invert()));
  /** Beside the lid along its hinge: the way in and out that slides the fingertips past it, not through it. */
  const BESIDE = pinchHand.p.clone().add(new THREE.Vector3(-0.05, 0.011, 0.008));
  const CUP_Q = hq(dirv(0.22, 0.24, -0.94), dirv(0.08, 0.94, 0.3));
  // The palm's hollow under the pouring mouth, clear of the right hand's fingers.
  const CUP_P = tipMouth
    .clone()
    .add(new THREE.Vector3(-0.014, -0.08, 0.006))
    .sub(new THREE.Vector3(0.081, 0.021, 0).applyQuaternion(CUP_Q));
  const REST_L = new THREE.Vector3(-0.25, -0.56, -0.26),
    REST_LQ = straight("L", REST_L, dirv(0.85, -0.5, 0.05));
  // To the mouth: the hand across it (fingers to the right), the palm turned to the face.
  const MOUTH_Q0 = hq(dirv(0.8, 0.3, -0.52), dirv(0, 0.8, 0.6));
  const MOUTH_Q1 = hq(dirv(0.85, 0.45, -0.25), dirv(-0.1, 0.35, 0.93));
  const VIA_1 = new THREE.Vector3(-0.09, -0.175, -0.31),
    VIA_2 = new THREE.Vector3(-0.1, -0.15, -0.23);
  /** The pinching hand's turn as the player sees it, the lid open. */
  const pinchOpenQ = holdBottleQ
    .clone()
    .multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -LID_OPEN * FOLLOW),
    )
    .multiply(pinchHand.q);
  /** Half way between two turns of a hand at `p`, eased most of the way to a straight wrist there. */
  function between(side: Side, p: THREE.Vector3, a: THREE.Quaternion, b: THREE.Quaternion) {
    const q = a.clone().slerp(b, 0.5);
    for (let i = 0; i < 3; i++) {
      const e = V();
      elbow(side, p, e, q);
      const now = V().copy(rig.hands[side].neutral).applyQuaternion(q);
      q.premultiply(
        new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(now, e), 0.7),
      );
    }
    return q;
  }
  const leftKeys: Key[] = [
    lk(0, "view", REST_L, REST_LQ, true),
    lk(0.22, "view", REST_L, REST_LQ, true),
    lk(T.reach, "lid", BESIDE, pinchHand.q),
    lk(T.pinch, "lid", pinchHand.p, pinchHand.q, true),
    lk(T.open1 + 0.06, "lid", pinchHand.p, pinchHand.q, true),
    lk(T.letGo, "lid", BESIDE, pinchHand.q),
    lk(1.9, "view", VIA_1, between("L", VIA_1, pinchOpenQ, CUP_Q)),
    lk(T.cup, "view", CUP_P, CUP_Q, true),
    lk(T.lift0, "view", CUP_P, CUP_Q, true),
    lk(2.92, "view", new THREE.Vector3(-0.09, -0.185, -0.2), MOUTH_Q0),
    lk(T.mouth, "view", new THREE.Vector3(-0.075, -0.182, -0.12), MOUTH_Q0),
    lk(T.swallow + 0.04, "view", new THREE.Vector3(-0.064, -0.148, -0.082), MOUTH_Q1, true),
    lk(T.lower0, "view", new THREE.Vector3(-0.064, -0.148, -0.082), MOUTH_Q1, true),
    lk(3.47, "view", VIA_2, between("L", VIA_2, MOUTH_Q1, pinchOpenQ)),
    lk(T.reach2, "lid", BESIDE, pinchHand.q),
    lk(T.pinch2, "lid", pinchHand.p, pinchHand.q, true),
    lk(T.close1 + 0.07, "lid", pinchHand.p, pinchHand.q, true),
    lk(T.letGo2 + 0.08, "lid", BESIDE, pinchHand.q),
    lk(T.out, "view", REST_L, REST_LQ, true),
    lk(SECONDS, "view", REST_L, REST_LQ, true),
  ];
  const km = new THREE.Matrix4(),
    kp = V(),
    kq = new THREE.Quaternion(),
    ks = V();
  const lp = V(),
    lq = new THREE.Quaternion();
  /** The left hand at t (call after `right`: its keys ride the bottle and the lid). */
  function left(t: number) {
    follow();
    spline(
      leftKeys,
      t,
      (k, o) => {
        if (k.space === "view") {
          kp.copy(k.p);
          kq.copy(k.q);
        } else {
          km.compose(k.p, k.q, ONE).premultiply(k.space === "lid" ? followM : bottleM);
          km.decompose(kp, kq, ks);
        }
        o[0] = kp.x;
        o[1] = kp.y;
        o[2] = kp.z;
        o[3] = kq.x;
        o[4] = kq.y;
        o[5] = kq.z;
        o[6] = kq.w;
      },
      s7,
    );
    lp.set(s7[0]!, s7[1]!, s7[2]!);
    lq.set(s7[3]!, s7[4]!, s7[5]!, s7[6]!);
    // A small give of the cupped hand as each capsule lands.
    for (const d of T.drop) lp.y -= 0.004 * Math.exp(-(((t - d - T.fall - 0.03) / 0.05) ** 2));
  }

  // Finger inverse kinematics for the pinch: the two pads onto their points on the lid, each
  // frame, from the comfortable pinch (damped least squares on three numbers a digit).
  type Params = number[];
  let pinchState: number[] = [];
  const BACK = 0.006;
  const ballCentre = (joint: number) => {
    const tip = boneAt("L", joint, true),
      from = boneAt("L", joint);
    return tip.addScaledVector(from.sub(tip).normalize(), BACK);
  };
  // The balls' radii, from the gloves, on the pinch.
  place("L", V(), IDENTITY);
  applyPose("L", PINCH);
  const nearestSkin = (joint: number) => {
    const c = ballCentre(joint),
      p = skin("L", groups.L[joint]!);
    let d = Infinity;
    for (let i = 0; i < p.length; i += 3)
      d = Math.min(d, Math.hypot(p[i]! - c.x, p[i + 1]! - c.y, p[i + 2]! - c.z));
    return d;
  };
  // (To the fingertip's end: a lid is pushed with the tip as much as with the pad. Where the pad
  // bears instead, the skin's own distance sets the clearance: onLid.)
  const BALL = { thumb: nearestSkin(14), index: nearestSkin(2) };
  const pinchPose = (a: Params): HandPose => {
    const [mcp, pip, spread, swingA, swingB, curl] = a as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const base = PINCH.thumb.map((d) => new THREE.Vector3(d[0], d[1], d[2]));
    const qa = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), swingA),
      qb = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), swingB);
    const m = new THREE.Vector3().crossVectors(base[0]!, base[2]!).normalize();
    const qc = new THREE.Quaternion().setFromAxisAngle(m, curl);
    const d = base.map((v, i) => {
      const w = v.clone();
      if (i > 0) w.applyQuaternion(qc);
      if (i > 1) w.applyQuaternion(qc);
      return w.applyQuaternion(qb).applyQuaternion(qa).toArray();
    });
    return {
      ...PINCH,
      index: [mcp, pip, pip * 0.5, spread],
      thumb: d as unknown as HandPose["thumb"],
    };
  };
  const PINCH0: Params = [PINCH.index[0], PINCH.index[1], PINCH.index[3], 0, 0, 0];
  const LO = [0.05, 0.3, -0.42, -1.0, -1.0, -0.8],
    HI = [1.2, 1.7, 0.42, 1.0, 1.0, 1.0];
  function solvePinch(start: Params, gap: number, gapIndex = gap, iterations = 14) {
    const set = TARGETS[working];
    // Each fingertip as a ball (its centre a little back from the end of its last bone): the ball
    // rests on the point whichever way the lid has turned under it, so the contact rolls round
    // the fingertip as a real one does instead of one spot of the pad being dragged along.
    const at = (c: Contact, r: number) =>
      slide(c, lidAngle)
        .addScaledVector(normalOf(c, lidAngle), (c === set.index ? gapIndex : gap) + r - PRESS)
        .applyMatrix4(c.space === "lid" ? lidM : bottleM);
    const wantT = at(set.thumb, BALL.thumb),
      wantI = at(set.index, BALL.index);
    const a = [...start];
    const residual = (x: Params) => {
      applyPose("L", pinchPose(x));
      const ci = ballCentre(2),
        ct = ballCentre(14);
      const r = [
        ci.x - wantI.x,
        ci.y - wantI.y,
        ci.z - wantI.z,
        ct.x - wantT.x,
        ct.y - wantT.y,
        ct.z - wantT.z,
      ];
      // Stay near the comfortable pinch where the points allow it.
      for (let i = 0; i < 6; i++) r.push((x[i]! - PINCH0[i]!) * 0.0006);
      return r;
    };
    let r = residual(a);
    let lambda = 1e-4;
    for (let iter = 0; iter < iterations; iter++) {
      const J: number[][] = [];
      for (let i = 0; i < 6; i++) {
        const b = [...a];
        b[i] = b[i]! + 1e-3;
        const rb = residual(b);
        J.push(rb.map((v, k) => (v - r[k]!) / 1e-3));
      }
      // Normal equations (6 × 6), damped.
      const A = Array.from({ length: 6 }, (_, i) =>
        Array.from({ length: 6 }, (_, j) => J[i]!.reduce((s, v, k) => s + v * J[j]![k]!, 0)),
      );
      const g = J.map((row) => -row.reduce((s, v, k) => s + v * r[k]!, 0));
      for (let i = 0; i < 6; i++) A[i]![i] = A[i]![i]! * (1 + lambda) + 1e-9;
      const step = gauss(A, g);
      const next = a.map((v, i) => Math.min(HI[i]!, Math.max(LO[i]!, v + step[i]!)));
      const rn = residual(next);
      const e0 = r.reduce((s, v) => s + v * v, 0),
        e1 = rn.reduce((s, v) => s + v * v, 0);
      if (e1 < e0) {
        for (let i = 0; i < 6; i++) a[i] = next[i]!;
        r = rn;
        lambda *= 0.4;
        if (e0 - e1 < 1e-12) break;
      } else lambda *= 8;
    }
    applyPose("L", pinchPose(a));
    const error = Math.max(Math.hypot(r[0]!, r[1]!, r[2]!), Math.hypot(r[3]!, r[4]!, r[5]!));
    pinchState = [Math.hypot(r[0]!, r[1]!, r[2]!), Math.hypot(r[3]!, r[4]!, r[5]!), ...a].map(
      (v) => +v.toFixed(3),
    );
    return { params: a, joints: joints("L"), error };
  }
  /** The pads' clearance from the lid while the hand slides in beside it and out again. */
  const GAP = 0.003;
  const gapAt = (t: number) =>
    t < 2.5
      ? GAP * (1 - ramp(t, T.pinch, T.pinch + 0.08)) + GAP * ramp(t, T.open1 + 0.01, T.open1 + 0.06)
      : GAP * (1 - ramp(t, T.pinch2, T.pinch2 + 0.08)) +
        GAP * ramp(t, T.close1 + 0.02, T.close1 + 0.07);
  // Left fingers: named poses eased into one another; the pinch is solved on each frame.
  const blend = (a: Pose60, b: Pose60, k: number, out: Pose60) => {
    const qa = new THREE.Quaternion(),
      qb = new THREE.Quaternion();
    for (let i = 0; i < 60; i += 4) {
      qa.fromArray(a, i);
      qb.fromArray(b, i);
      qa.slerp(qb, k).toArray(out, i);
    }
    return out;
  };
  let pinchWarm: Params = [...PINCH0];
  let pinchError = 0;
  const pinchOut = new Float32Array(60);
  const tipIds = {
    thumb: groups.L[13]!.concat(groups.L[14]!),
    index: groups.L[1]!.concat(groups.L[2]!),
  };
  /**
   * The pads onto their points, then each fingertip eased back off until none of it is in the
   * lid: the pad's point fixes where it touches, the fingertip's own surface how hard.
   */
  function onLid(start: Params, gap: number) {
    // The balls put the fingertips about right; the gloves' own skin then sets each one exactly:
    // its clearance is found (by halving) at which the nearest of its skin just presses the lid.
    const lo = [-0.004, -0.004],
      hi = [0.014, 0.014],
      g = [0, 0];
    let s = solvePinch(start, gap, gap);
    for (let i = 0; i < 9; i++) {
      const d = [minSdf(skin("L", groups.L[14]!)), minSdf(skin("L", groups.L[2]!))];
      let moved = false;
      for (let k = 0; k < 2; k++) {
        const want = gap - PRESS;
        if (d[k]! < want - 0.0002) {
          lo[k] = g[k]!;
          g[k] = (g[k]! + hi[k]!) / 2;
          moved = true;
        } else if (d[k]! > want + 0.0003) {
          hi[k] = g[k]!;
          g[k] = (g[k]! + lo[k]!) / 2;
          moved = true;
        }
      }
      if (!moved) break;
      s = solvePinch(s.params, gap + g[0]!, gap + g[1]!, 9);
    }
    return s;
  }
  /** The solved fingers while the hand is at the lid; before, the shape it arrives in; after, the shape it left with. */
  const pinchNow = (t: number): Pose60 => {
    const first = t < 2.5;
    const t0 = first ? T.pinch : T.pinch2,
      t1 = first ? T.open1 + 0.06 : T.close1 + 0.07;
    const shape = first ? pinchShut : pinchOpen;
    if (t < t0 - 0.01) return shape;
    if (t > t1) return lastOn;
    const s = onLid(pinchWarm, gapAt(t));
    pinchWarm = s.params;
    lastOn.set(s.joints);
    if (gapAt(t) < 1e-5) pinchError = s.error;
    const k = ramp(t, t0 - 0.01, t0 + 0.06);
    return k >= 1 ? lastOn : blend(shape, s.joints, k, pinchOut);
  };
  // The fingers as they come to the lid, shut and standing, solved once each (a little clear of
  // it): the shapes the hand already has as it slides in.
  const lastOn = new Float32Array(POSES.pinch);
  let closeWarm: Params = [...PINCH0];
  const arrive = (mode: "open" | "close", t: number) => {
    working = mode;
    right(t);
    left(t);
    place("L", lp, lq);
    let warm = [...PINCH0];
    for (let i = 0; i < 3; i++) warm = solvePinch(warm, GAP).params;
    const solved = onLid(warm, GAP);
    warm = solved.params;
    const j = solved.joints;
    working = "open";
    return { joints: j, warm };
  };
  const pinchShut = arrive("open", T.pinch).joints;
  const standing = arrive("close", T.pinch2);
  const pinchOpen = standing.joints;
  closeWarm = standing.warm;
  const fixed = (p: Pose60) => () => p;
  const leftPoses: PoseKey[] = [
    { t: 0, pose: fixed(POSES.relax) },
    { t: 0.5, pose: fixed(POSES.relax) },
    { t: T.reach, pose: pinchNow },
    { t: T.letGo + 0.04, pose: pinchNow },
    { t: T.cup - 0.04, pose: fixed(POSES.cup) },
    { t: T.lift0 + 0.02, pose: fixed(POSES.cup) },
    { t: 2.96, pose: fixed(POSES.cupClosed) },
    { t: T.swallow, pose: fixed(POSES.cupClosed) },
    { t: T.swallow + 0.14, pose: fixed(POSES.cup) },
    { t: T.lower0 + 0.1, pose: fixed(POSES.cup) },
    { t: T.reach2 + 0.04, pose: pinchNow },
    { t: T.letGo2 + 0.06, pose: pinchNow },
    { t: T.out - 0.12, pose: fixed(POSES.relax) },
    { t: SECONDS, pose: fixed(POSES.relax) },
  ];
  const leftJoints = new Float32Array(60);
  function leftFingers(t: number) {
    let i = 0;
    while (i < leftPoses.length - 2 && t >= leftPoses[i + 1]!.t) i++;
    const a = leftPoses[i]!,
      b = leftPoses[i + 1]!;
    place("L", lp, lq);
    pinchError = 0;
    const pa = a.pose(t),
      pb = a.pose === b.pose ? pa : b.pose(t);
    blend(pa, pb, a.pose === b.pose ? 0 : ramp(t, a.t, b.t), leftJoints);
    return leftJoints;
  }

  // ------------------------------------------------------------------------------- the arms
  /** Two-bone solve from the shoulder: the unit direction from the wrist to the elbow. */
  function elbow(side: Side, wrist: THREE.Vector3, out: THREE.Vector3, hand?: THREE.Quaternion) {
    const s0 = SHOULDER[side];
    // The shoulder comes a little forward with a reach.
    const lead = V().copy(wrist).sub(s0);
    const s = V()
      .copy(s0)
      .addScaledVector(lead.normalize(), Math.min(0.05, wrist.distanceTo(s0) * 0.1));
    const d = V().copy(wrist).sub(s);
    const reach = UPPER_ARM + FOREARM;
    const L = Math.min(d.length(), reach * 0.999);
    d.normalize();
    const a = (UPPER_ARM * UPPER_ARM - FOREARM * FOREARM + L * L) / (2 * L),
      h = Math.sqrt(Math.max(0, UPPER_ARM * UPPER_ARM - a * a));
    // Elbows down and out; further out as the hand comes up to the face.
    const high = Math.min(1, Math.max(0, (wrist.z + 0.2) / 0.1));
    const pole = V().set((side === "R" ? 1 : -1) * (0.5 + 0.75 * high), -1, 0.32 - 0.1 * high);
    // …and towards where the hand itself wants its forearm (a straight wrist), as an arm does.
    if (hand)
      pole
        .normalize()
        .addScaledVector(V().copy(rig.hands[side].neutral).applyQuaternion(hand), 0.8);
    pole.addScaledVector(d, -pole.dot(d)).normalize();
    elbowOut.copy(s).addScaledVector(d, a).addScaledVector(pole, h);
    out.copy(elbowOut).sub(V().copy(s).addScaledVector(d, L)).normalize();
    return { shoulder: s, elbow: elbowOut.clone(), stretched: wrist.distanceTo(s) > reach };
  }

  // ------------------------------------------------------------------------------- the capsules
  const pills = pillSpots.map((spot, i) => ({ spot, drop: T.drop[i]! }));
  const pm = new THREE.Matrix4();
  function pill(i: number, t: number, out: Float32Array, at: number) {
    const { spot, drop } = pills[i]!;
    const land = drop + T.fall;
    const shown = t >= drop - 0.03 && t < T.swallow ? 1 : 0;
    const handM = pm.compose(lp, lq, ONE);
    const restP = spot.p.clone().applyMatrix4(handM),
      restQ = lq.clone().multiply(spot.q);
    const p = restP,
      q = restQ;
    if (t < land) {
      // From the mouth of the bottle: out along it, then falling to where it will lie.
      const from = bottle.mouth
        .clone()
        .add(new THREE.Vector3(0.002 * (i ? 1 : -1), -0.004, 0.003))
        .applyMatrix4(bottleM);
      const k = Math.min(1, Math.max(0, (t - (drop - 0.03)) / (T.fall + 0.03)));
      const flat = V().lerpVectors(from, restP, k);
      // Falling: a late, quickening drop rather than a straight line.
      flat.y = from.y + (restP.y - from.y) * k * k;
      p.copy(flat);
      const spin = new THREE.Quaternion().setFromAxisAngle(dirv(0.3, 0.2, 1), (1 - k) * (2.4 + i));
      q.copy(bq)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2))
        .slerp(restQ, k)
        .multiply(spin);
    } else if (t < land + 0.08) {
      // Settling: a small rock as it comes to rest.
      const k = (t - land) / 0.08;
      q.multiply(
        new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0),
          0.25 * (1 - k) * Math.cos(k * 9),
        ),
      );
    }
    out[at] = p.x;
    out[at + 1] = p.y;
    out[at + 2] = p.z;
    q.toArray(out, at + 3);
    out[at + 7] = shown;
  }

  // ------------------------------------------------------------------------------- one frame
  const eR = V(),
    eL = V();
  const info = {
    pinch: [] as number[],
    pinchError: 0,
    arms: {} as Record<Side, ReturnType<typeof elbow>>,
  };
  /** The whole pose at t: the rig is left in it (for the picture and the checks). */
  function frame(t: number, out: Float32Array, at = 0) {
    const mode = t < 2.5 ? "open" : "close";
    if (mode !== working) {
      working = mode;
      pinchWarm = mode === "close" ? [...closeWarm] : [...PINCH0];
    }
    right(t);
    left(t);
    const lj = leftFingers(t);
    info.pinchError = pinchError;
    info.pinch = pinchState;
    info.arms.R = elbow("R", rp, eR, rq);
    info.arms.L = elbow("L", lp, eL, lq);
    const write = (
      o: number,
      p: THREE.Vector3,
      q: THREE.Quaternion,
      e: THREE.Vector3,
      j: ArrayLike<number>,
    ) => {
      out[o] = p.x;
      out[o + 1] = p.y;
      out[o + 2] = p.z;
      q.toArray(out, o + 3);
      e.toArray(out, o + 7);
      for (let i = 0; i < 60; i++) out[o + 10 + i] = j[i]!;
    };
    write(at + OFF.R, rp, rq, eR, grip.joints);
    write(at + OFF.L, lp, lq, eL, lj);
    out[at + OFF.bottle] = bp.x;
    out[at + OFF.bottle + 1] = bp.y;
    out[at + OFF.bottle + 2] = bp.z;
    bq.toArray(out, at + OFF.bottle + 3);
    out[at + OFF.lid] = lidAngle;
    for (let i = 0; i < pills.length; i++) pill(i, t, out, at + OFF_PILLS + i * PILL_FLOATS);
    // Leave the rig posed.
    rig.setHand("R", rp.x, rp.y, rp.z, rq, eR, grip.joints);
    rig.setHand("L", lp.x, lp.y, lp.z, lq, eL, lj);
    return out;
  }
  function bake() {
    const data = new Float32Array(FRAMES * FRAME_FLOATS);
    pinchWarm = [...PINCH0];
    const errors: number[] = [];
    for (let i = 0; i < FRAMES; i++) {
      frame(i / PK_FPS, data, i * FRAME_FLOATS);
      errors.push(info.pinchError);
    }
    alignQuaternions(data);
    return { data, pinchErrors: errors };
  }

  return {
    T,
    grip,
    info,
    frame,
    bake,
    skin,
    sdf,
    setBottle,
    groups,
    segments,
    setJoints,
    place,
    pads: { thumb: thumbPad, index: indexPad },
    pillSpots,
    lidAt,
    HAND_FLOATS,
    /** Hand measurements in the hand's own frame (metres), for the report. */
    describe() {
      place("R", V(), IDENTITY);
      applyPose("R", FLAT);
      const k = (j: number) =>
        boneAt("R", j)
          .toArray()
          .map((v) => +v.toFixed(4));
      return {
        knuckles: { index: k(0), middle: k(3), ring: k(6), little: k(9), thumb: k(12) },
        gripPalmGap: +grip.palmGap.toFixed(4),
        gripTurns: grip.turns.map((v) => +v.toFixed(3)),
        gripThumbRoll: +thumbRoll.R.toFixed(2),
        gripFingers: Object.fromEntries(
          (["index", "middle", "ring", "little"] as const).map((n) => [
            n,
            (grip.pose[n] as readonly number[]).map((v) => Math.round(THREE.MathUtils.radToDeg(v))),
          ]),
        ),
        holdPoint: holdPoint.toArray().map((v) => +v.toFixed(4)),
        pinchHand: { p: pinchHand.p.toArray().map((v) => +v.toFixed(4)) },
        pillSpots: pillSpots.map((s) => s.p.toArray().map((v) => +v.toFixed(4))),
        fingertipBalls: [+BALL.thumb.toFixed(4), +BALL.index.toFixed(4)],
        tipMouth: tipMouth.toArray().map((v) => +v.toFixed(3)),
        tipAxis: new THREE.Vector3(0, 1, 0)
          .applyQuaternion(tipBottleQ)
          .toArray()
          .map((v) => +v.toFixed(2)),
        cupWrist: CUP_P.toArray().map((v) => +v.toFixed(3)),
      };
    },
  };
}
export type Author = ReturnType<typeof createAuthor>;

/**
 * Close a joint from `lo` towards `hi` until `clear` first fails, and stop just short of that
 * (a scan, then a bisection: the first contact, not a clear pose somewhere beyond it).
 */
function advance(lo: number, hi: number, clear: (a: number) => boolean, steps = 28) {
  if (!clear(lo)) return lo;
  let a = lo;
  for (let s = 1; s <= steps; s++) {
    const b = lo + ((hi - lo) * s) / steps;
    if (!clear(b)) {
      let x = a,
        y = b;
      for (let i = 0; i < 10; i++) {
        const mid = (x + y) / 2;
        if (clear(mid)) x = mid;
        else y = mid;
      }
      clear(x);
      return x;
    }
    a = b;
  }
  clear(hi);
  return hi;
}

function gauss(A: number[][], b: number[]) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[pivot]![c]!)) pivot = r;
    [M[c], M[pivot]] = [M[pivot]!, M[c]!];
    const d = M[c]![c]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r]![c]! / d;
      for (let j = c; j <= n; j++) M[r]![j] = M[r]![j]! - k * M[c]![j]!;
    }
  }
  return M.map((row, i) => row[n]! / (row[i]! || 1e-12));
}
