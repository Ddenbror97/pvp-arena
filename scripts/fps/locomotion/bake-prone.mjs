/**
 * Bake the owner's prone set (2026-11-29; art/mixamo, Adobe Mixamo licence: free for use in
 * games, not for redistribution as animation files) into per-bone rotations for the characters
 * (src/lib/fps/prone-clip.ts):
 *
 *   Prone Forward, Crawl Backwards In Prone   the two crawls ("using the two attached FBX
 *                                             animation files")
 *   Prone Idle                                lying still
 *   Prone Left Turn, Prone Right Turn         turning where it lies
 *   Crouch To Prone                           the way down (and, backwards, the way up)
 *   Prone Death                               "crawl death use this animation"
 *
 * As the other baked clips (root space, rotations relative to the clip's rest pose, rest
 * directions). Each crawl is one cycle that loops, its travel taken out (the server moves the
 * body; the game plays a cycle per `stride` crawled, so what the clip plants on the ground
 * stays there). The hips are given from the point on the ground under the head's place lying
 * still (the body lies behind the player's point, br/prone.ts PRONE_BODY), their height over
 * the ground kept. The way down starts over the hips (a crouching body stands over its point)
 * and ends there; the death is from where the head was at its start.
 *
 * There is no clip for crawling sideways: `left` and `right` are made here from the lying
 * pose with a two-bone solver on the same skeleton (the near arm and leg reach out, the body
 * shifts over, the far arm and leg follow; never the forward crawl turned sideways).
 *
 * Keyframes kept a second: the forward crawl 15 (it is played three to four times its own
 * pace; the worst a joint is then off its 30-a-second place is printed), lying still 3 (it
 * only breathes), the backward crawl, the way down, the turns and the death 20.
 *
 *   node scripts/fps/locomotion/bake-prone.mjs
 */
import fs from "node:fs";
import path from "node:path";

globalThis.self = globalThis;
const THREE = await import("three");
const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const OUT = path.join(ROOT, "public/fps/locomotion/prone-v1.json");
/** Bones driven, parents first, each with the child its direction points to. */
const BONES = [
  ["Hips", "Spine"],
  ["Spine", "Spine1"],
  ["Spine1", "Spine2"],
  ["Spine2", "Neck"],
  ["Neck", "Head"],
  ["Head", "HeadTop_End"],
  ...["Left", "Right"].flatMap((s) => [
    [`${s}Shoulder`, `${s}Arm`],
    [`${s}Arm`, `${s}ForeArm`],
    [`${s}ForeArm`, `${s}Hand`],
    [`${s}Hand`, `${s}HandMiddle1`],
    [`${s}UpLeg`, `${s}Leg`],
    [`${s}Leg`, `${s}Foot`],
    [`${s}Foot`, `${s}ToeBase`],
  ]),
];
/** Joints whose place is checked against the ground and between keyframe rates. */
const JOINTS = [
  "Head",
  ...["Left", "Right"].flatMap((s) => [
    `${s}ForeArm`,
    `${s}Hand`,
    `${s}Leg`,
    `${s}Foot`,
    `${s}ToeBase`,
  ]),
];
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const half = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const halfInv = half.clone().invert();
/** Clip frame to root space: a half turn about y (the clips face +z, the characters −z). */
const toRootQ = (q) => half.clone().multiply(q).multiply(halfInv);
const toRootV = (v) => v.clone().applyQuaternion(half);
const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
const wp = (o) => o.getWorldPosition(new THREE.Vector3());

function load(file) {
  const buf = fs.readFileSync(path.join(ROOT, "art/mixamo", file));
  const root = new FBXLoader().parse(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length),
    "",
  );
  const get = (n) => {
    const o = root.getObjectByName("mixamorig" + n);
    if (!o) throw Error("no mixamorig" + n);
    return o;
  };
  root.updateMatrixWorld(true);
  const unit = wp(get("Hips")).y;
  const rest = new Map(BONES.map(([b]) => [b, wq(get(b))]));
  const restDir = BONES.map(([b, c]) =>
    toRootV(
      wp(get(c))
        .sub(wp(get(b)))
        .normalize(),
    )
      .toArray()
      .map(r4),
  );
  const clip = root.animations[0];
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  /** The skeleton as it is now: every driven bone's rotation, the hips' and the joints' places. */
  const read = () => {
    root.updateMatrixWorld(true);
    return {
      rot: BONES.flatMap(([b]) =>
        toRootQ(wq(get(b)).multiply(rest.get(b).clone().invert())).toArray(),
      ),
      hips: toRootV(wp(get("Hips"))).divideScalar(unit),
      head: toRootV(wp(get("Head"))).divideScalar(unit),
      joints: JOINTS.map((j) => toRootV(wp(get(j))).divideScalar(unit)),
    };
  };
  const at = (t) => {
    mixer.setTime(Math.min(clip.duration - 1e-6, Math.max(0, t)));
    return read();
  };
  return { root, get, unit, restDir, clip, at, read };
}

/** Each rotation on the side of the one before it (the runtime's slerp takes the short way). */
function continuous(frames) {
  for (let i = 1; i < frames.length; i++) {
    const rot = frames[i].rot,
      prev = frames[i - 1].rot;
    for (let k = 0; k < rot.length; k += 4) {
      const dot =
        rot[k] * prev[k] +
        rot[k + 1] * prev[k + 1] +
        rot[k + 2] * prev[k + 2] +
        rot[k + 3] * prev[k + 3];
      if (dot < 0) for (let j = 0; j < 4; j++) rot[k + j] = -rot[k + j];
    }
  }
}

/**
 * A looping crawl: `n` frames over the cycle, the travel out, the hips from the ground under
 * the head's mean place. Returns the clip and what was measured of it.
 */
function cycle(frames, drift, unit, ms, over = null) {
  const n = frames.length;
  continuous(frames);
  const flat = (v, i) => v.clone().sub(drift.clone().multiplyScalar(i / n));
  const head =
    over ?? frames.reduce((s, f, i) => s.add(flat(f.head, i)), new THREE.Vector3()).divideScalar(n);
  const lowest = Math.min(...frames.flatMap((f) => f.joints.map((j) => j.y)));
  return {
    clip: {
      loop: true,
      ms: Math.round(ms),
      /** Travel a cycle (hip heights) and its way in root space (x right, z back). */
      stride: r4(Math.hypot(drift.x, drift.z)),
      rot: frames.map((f) => f.rot.map(r4)),
      hips: frames.map((f, i) => {
        const h = flat(f.hips, i);
        return [r4(h.x - head.x), r4(h.y), r4(h.z - head.z)];
      }),
    },
    lowest: lowest * unit,
    drift,
    head,
  };
}

/** A clip that loops where it lies (lying still, a turn): `fps` keyframes a second. */
function inPlace(file, fps, over = null) {
  const src = load(file);
  const { clip, unit } = src;
  const n = Math.round(clip.duration * fps);
  const frames = Array.from({ length: n }, (_, i) => src.at((i / n) * clip.duration));
  return { ...cycle(frames, new THREE.Vector3(), unit, clip.duration * 1000, over), src };
}

/** A Mixamo crawl at `fps` keyframes a second (its own 30 for the check). */
function crawl(file, fps) {
  const src = load(file);
  const { clip, unit } = src;
  const n = Math.round(clip.duration * fps);
  const frames = Array.from({ length: n }, (_, i) => src.at((i / n) * clip.duration));
  const drift = src.at(clip.duration).hips.clone().sub(src.at(0).hips);
  // How far a joint is off at this rate: half-way between two kept frames, the mean of them
  // against the clip there (the runtime's blend is a slerp; positions bound the error).
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const a = frames[i].joints,
      b = i + 1 < n ? frames[i + 1].joints : frames[0].joints.map((j) => j.clone().add(drift)),
      mid = src.at(((i + 0.5) / n) * clip.duration).joints;
    for (let j = 0; j < mid.length; j++)
      worst = Math.max(worst, a[j].clone().add(b[j]).multiplyScalar(0.5).distanceTo(mid[j]) * unit);
  }
  return { ...cycle(frames, drift, unit, clip.duration * 1000), src, worst, n };
}

/**
 * A clip played once, `from` … `to` of it (shares of its length). The hips are from the ground
 * under the head at its start (the death, where the body lay), or with `settle` from under
 * the hips at its start to under that point at its end (the way down: a crouching body stands
 * over its point, a lying one lies behind it).
 */
function once(file, fps, from = 0, to = 1, settle = null) {
  const src = load(file);
  const { clip, unit } = src;
  const t0 = from * clip.duration,
    t1 = to * clip.duration;
  const n = Math.round((t1 - t0) * fps) + 1;
  const frames = Array.from({ length: n }, (_, i) => src.at(t0 + (i / (n - 1)) * (t1 - t0)));
  continuous(frames);
  const start = settle ? frames[0].hips : frames[0].head;
  const over = (i) => {
    if (!settle) return start;
    const k = i / (n - 1);
    return start.clone().lerp(settle, k * k * (3 - 2 * k));
  };
  return {
    clip: {
      loop: false,
      ms: Math.round((t1 - t0) * 1000),
      stride: 0,
      rot: frames.map((f) => f.rot.map(r4)),
      hips: frames.map((f, i) => {
        const o = over(i);
        return [r4(f.hips.x - o.x), r4(f.hips.y), r4(f.hips.z - o.z)];
      }),
    },
    lowest: Math.min(...frames.flatMap((f) => f.joints.map((j) => j.y))) * unit,
  };
}

// ---------------------------------------------------------------------------------------------
const forward = crawl("Prone_Forward.fbx", 15);
const death = once("Prone_Death.fbx", 20);
const back = crawl("Crawl_Backwards_In_Prone.fbx", 20);
// Lying still, and everything that starts or ends in that pose, over the same point.
const idle = inPlace("Prone_Idle.fbx", 3);
const turnLeft = inPlace("Prone_Left_Turn.fbx", 20, idle.head),
  turnRight = inPlace("Prone_Right_Turn.fbx", 20, idle.head);
// (The clip's first tenth and last seventh hardly move.)
const down = once("Crouch_To_Prone.fbx", 20, 0.1, 0.86, idle.head);
const { src } = idle;
const { get, unit } = src;

// The two-bone solver (as the characters' own: authored-character.ts limb), on this skeleton.
const turnTo = (bone, child, target) => {
  const a = wp(bone);
  const from = wp(child).sub(a).normalize(),
    to = target.clone().sub(a).normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(from, to);
  const parent = wq(bone.parent);
  bone.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
  bone.updateWorldMatrix(false, true);
};
const limb = (upper, lower, end, target, pole) => {
  const a = wp(upper),
    l1 = a.distanceTo(wp(lower)),
    l2 = wp(lower).distanceTo(wp(end));
  const d = target.clone().sub(a);
  const dist = Math.min(Math.max(d.length(), 2), l1 + l2 - 0.1);
  d.normalize();
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const joint = a
    .clone()
    .addScaledVector(d, along)
    .addScaledVector(p, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
  turnTo(upper, lower, joint);
  turnTo(lower, end, a.clone().addScaledVector(d, dist));
};
const setWorldQ = (bone, q) => {
  bone.quaternion.copy(wq(bone.parent).invert().multiply(q));
  bone.updateWorldMatrix(false, true);
};
const SIDES = ["Left", "Right"];
const LIMBS = SIDES.flatMap((s) => [
  { side: s, arm: true, bones: [`${s}Arm`, `${s}ForeArm`, `${s}Hand`] },
  { side: s, arm: false, bones: [`${s}UpLeg`, `${s}Leg`, `${s}Foot`] },
]);

/** The skeleton lying still (Prone Idle's first frame), and what it rests on. */
const lie = () => {
  src.at(0);
  src.root.updateMatrixWorld(true);
  return {
    local: new Map(BONES.map(([b]) => [b, get(b).quaternion.clone()])),
    hips: get("Hips").position.clone(),
    hipsWorld: wp(get("Hips")),
    limbs: LIMBS.map((l) => {
      const [u, m, e] = l.bones.map(get);
      const a = wp(u),
        j = wp(m),
        end = wp(e);
      const d = end.clone().sub(a).normalize();
      const pole = j.clone().sub(a);
      return { ...l, end, endQ: wq(e), pole: pole.addScaledVector(d, -pole.dot(d)).normalize() };
    }),
  };
};
const base = lie();
const restore = () => {
  for (const [b, q] of base.local) get(b).quaternion.copy(q);
  get("Hips").position.copy(base.hips);
  src.root.updateMatrixWorld(true);
};
/** Pose from the lying one: the hips moved (clip space, cm) and each limb's end put somewhere. */
const pose = (hipsBy, ends, tilt = 0) => {
  restore();
  const hips = get("Hips");
  const parent = hips.parent;
  parent.updateWorldMatrix(true, false);
  hips.position.copy(parent.worldToLocal(base.hipsWorld.clone().add(hipsBy)));
  if (tilt) {
    // The chest up off the ground: the whole body turned about the hips' left–right axis.
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt);
    setWorldQ(hips, q.multiply(wq(hips)));
  }
  hips.updateWorldMatrix(false, true);
  base.limbs.forEach((l, i) => {
    const [u, m, e] = l.bones.map(get);
    limb(u, m, e, ends[i].at, ends[i].pole ?? l.pole);
    setWorldQ(e, ends[i].q ?? l.endQ);
  });
  return src.read();
};

// Sideways (clip space: the body faces +z, its right is −x). One cycle: the near hand, then
// the near knee, reach out by the stride; the body shifts over them; the far hand and knee
// follow. Each reach lifts off the ground and comes down; what is down stays where it is.
const SIDE_CM = 30,
  SIDE_MS = 900,
  SIDE_N = 24;
const ease = (k) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};
function sideways(dir) {
  const x = dir === "right" ? -1 : 1;
  const near = dir === "right" ? "Right" : "Left";
  const frames = [];
  for (let i = 0; i < SIDE_N; i++) {
    const u = i / SIDE_N;
    const step = (from, to) => ease((u - from) / (to - from));
    const lift = (from, to) =>
      u > from && u < to ? Math.sin(((u - from) / (to - from)) * Math.PI) : 0;
    const ends = base.limbs.map((l) => {
      const lead = l.side === near;
      const [from, to] = l.arm
        ? lead
          ? [0, 0.3]
          : [0.5, 0.8]
        : lead
          ? [0.08, 0.38]
          : [0.58, 0.88];
      return {
        at: l.end
          .clone()
          .add(
            new THREE.Vector3(x * SIDE_CM * step(from, to), (l.arm ? 5 : 4) * lift(from, to), 0),
          ),
      };
    });
    // The body goes over between the two pairs of reaches, and rises a little as it does.
    const over = ease((u - 0.2) / 0.6);
    frames.push(
      pose(new THREE.Vector3(x * SIDE_CM * over, 1.5 * Math.sin(over * Math.PI), 0), ends),
    );
  }
  return cycle(
    frames,
    toRootV(new THREE.Vector3(x * SIDE_CM, 0, 0)).divideScalar(unit),
    unit,
    SIDE_MS,
  );
}
const right = sideways("right"),
  left = sideways("left");

const clips = {
  forward: forward.clip,
  back: back.clip,
  left: left.clip,
  right: right.clip,
  idle: idle.clip,
  turnLeft: turnLeft.clip,
  turnRight: turnRight.clip,
  down: down.clip,
  death: death.clip,
};
fs.writeFileSync(
  OUT,
  JSON.stringify({
    version: 1,
    source:
      "Adobe Mixamo: Prone Forward, Crawl Backwards In Prone, Prone Idle, Prone Left Turn, Prone Right Turn, Crouch To Prone, Prone Death; left and right made from the lying pose. Baked by scripts/fps/locomotion/bake-prone.mjs",
    /** The source rig's hip height (cm): strides and hips are in hip heights. */
    unit: r4(unit),
    bones: BONES.map(([b]) => b),
    restDir: src.restDir,
    clips,
  }),
);
const line = (name, c, extra = "") =>
  console.log(
    `${name.padEnd(8)} ${String(c.clip.rot.length).padStart(3)} frames, ${String(c.clip.ms).padStart(5)} ms, stride ${c.clip.stride} hip heights (${(c.clip.stride * unit).toFixed(1)} cm), lowest joint ${c.lowest.toFixed(1)} cm${extra}`,
  );
line("forward", forward, `, worst joint off at 15/s: ${forward.worst.toFixed(2)} cm`);
line("back", back);
line("left", left);
line("right", right);
line("idle", idle);
line("turnLeft", turnLeft);
line("turnRight", turnRight);
line("down", down);
line("death", death);
console.log(`unit ${unit.toFixed(1)} cm, ${fs.statSync(OUT).size} bytes`);
