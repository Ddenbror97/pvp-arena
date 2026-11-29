import * as THREE from "three";
import type { Side } from "@/lib/fps/hand-rig";
import { FRAME_FLOATS, OFF, OFF_PILLS, PILL_FLOATS, PK_FPS } from "@/lib/fps/br/painkiller-clip";
import type { PainkillerHands } from "@/lib/fps/br/painkiller-hands";
import { FOREARM, FRAMES, LID_OPEN, SHOULDER, UPPER_ARM, type Author, type Bottle } from "./author";

/**
 * Painkiller lab: the checks. Every frame of the bake is measured on the posed rig itself (the
 * gloves' skinned vertices, the bottle's and the lid's signed distance, the solved arms) and
 * anything out of tolerance is listed with its time, so a defect between two keys cannot hide.
 *
 * Tolerances come from the audit, not from the picture: the glove's padding gives about 1 mm
 * at a contact (PRESS 0.8 mm is what the grips are solved to), so up to 1.6 mm into the glass is
 * compression and more is a visible sink; a grip contact more than 1.5 mm off the surface is a
 * visible gap (a fingertip is 21 mm thick).
 */
export const TOLERANCE = {
  sink: 0.0016,
  gap: 0.0015,
  /** Wrist, degrees: bent back (extension), bent in (flexion), to the thumb side, to the little-finger side. */
  wrist: { extension: 65, flexion: 70, radial: 22, ulnar: 36 },
  /** Elbow interior angle, degrees (180 = straight arm). */
  elbow: { min: 28, max: 168 },
  /** Degrees a frame (60 a second): a wrist, a finger joint, a forearm. */
  turn: { wrist: 9, finger: 14, forearm: 6 },
  /** Anything of the hands or bottle nearer the eye than this, inside the picture (m). */
  near: 0.045,
  /** Hands apart (vertex to vertex), below which they are taken to touch (m). */
  hands: 0.0012,
};

type Worst = { value: number; t: number };
const worst = (): Worst => ({ value: -Infinity, t: 0 });
const note = (w: Worst, value: number, t: number) => {
  if (value > w.value) {
    w.value = value;
    w.t = t;
  }
};
const deg = THREE.MathUtils.radToDeg;

export function createValidator(
  author: Author,
  rig: PainkillerHands,
  bottle: Bottle,
  dress: string,
) {
  const T = author.T;
  const r = {
    dress,
    sink: { R: worst(), L: worst() },
    sinkBySegment: { R: new Array<number>(16).fill(0), L: new Array<number>(16).fill(0) },
    gripGap: {} as Record<string, number>,
    pinchGap: worst(),
    pinchSink: worst(),
    lidMovedUntouched: [] as number[],
    wrist: {
      R: { extension: worst(), flexion: worst(), radial: worst(), ulnar: worst() },
      L: { extension: worst(), flexion: worst(), radial: worst(), ulnar: worst() },
    },
    elbowMin: { R: worst(), L: worst() },
    elbowMax: { R: worst(), L: worst() },
    stretched: [] as number[],
    turn: {
      wristR: worst(),
      wristL: worst(),
      fingerR: worst(),
      fingerL: worst(),
      forearmR: worst(),
      forearmL: worst(),
    },
    wristSpeed: { R: worst(), L: worst() },
    near: worst(),
    nearFrames: [] as number[],
    handsApart: { value: Infinity, t: 0 },
    handsTouch: [] as number[],
    /** Frames in touch, by which parts (left joint – right joint; 15 the hand itself). */
    touching: {} as Record<string, number>,
    forearmsApart: { value: Infinity, t: 0 },
    pillGap: { min: Infinity, max: -Infinity },
    boneLength: 0,
    /** Every quarter second: [t, R bent back, R to the little finger, L bent back, L to the little finger] (degrees). */
    wristTable: [] as number[][],
    failures: [] as string[],
  };
  const lengths: number[] = [];
  let previous: Float32Array | null = null;
  const q0 = new THREE.Quaternion(),
    q1 = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    w = new THREE.Vector3();
  const tanV = Math.tan(THREE.MathUtils.degToRad(30)),
    tanH = tanV * (16 / 9);
  const pinching = (t: number) =>
    (t >= T.open0 && t <= T.open1) || (t >= T.close0 && t <= T.close1);

  return {
    report: r,
    /** Call with the rig posed for frame i (author.frame just ran) and its numbers at `o` in `data`. */
    frame(i: number, data: Float32Array) {
      const t = i / PK_FPS,
        o = i * FRAME_FLOATS;
      const verts = { R: author.skin("R"), L: author.skin("L") };
      // Sinking into the bottle and the lid; the grip's and the pinch's contact.
      for (const side of ["R", "L"] as const) {
        const seg = author.segments[side],
          p = verts[side];
        const minBy = new Array<number>(16).fill(Infinity);
        for (let k = 0; k < seg.length; k++) {
          const d = author.sdf(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!);
          if (d < minBy[seg[k]!]!) minBy[seg[k]!] = d;
        }
        const deepest = -Math.min(...minBy);
        note(r.sink[side], deepest, t);
        minBy.forEach(
          (d, s) => (r.sinkBySegment[side][s] = Math.max(r.sinkBySegment[side][s]!, -d)),
        );
        if (side === "R" && i === 60)
          ["index", "middle", "ring", "little", "thumb"].forEach((name, f) => {
            r.gripGap[name] = +Math.min(...minBy.slice(f * 3, f * 3 + 3)).toFixed(4);
            r.gripGap["palm"] = +minBy[15]!.toFixed(4);
          });
      }
      // Each working fingertip on the lid: the nearest of its own skin to it (not sunk, not off).
      const tipGap = (ids: number[]) => {
        const p = author.skin("L", ids);
        let d = Infinity;
        for (let k = 0; k < p.length; k += 3)
          d = Math.min(d, author.sdf(p[k]!, p[k + 1]!, p[k + 2]!, "lid"));
        return d;
      };
      const tips = [tipGap(author.groups.L[2]!), tipGap(author.groups.L[14]!)];
      if (pinching(t)) note(r.pinchGap, Math.max(Math.abs(tips[0]!), Math.abs(tips[1]!)), t);
      if (previous && Math.abs(data[o + OFF.lid]! - previous[OFF.lid]!) > 1e-5) {
        // The lid moves only with a fingertip on it.
        if (Math.min(tips[0]!, tips[1]!) > TOLERANCE.gap) r.lidMovedUntouched.push(+t.toFixed(3));
      }
      // Wrists, elbows, reach.
      for (const side of ["R", "L"] as const) {
        const h = o + OFF[side];
        q0.set(data[h + 3]!, data[h + 4]!, data[h + 5]!, data[h + 6]!);
        // The forearm in the hand's frame, against its straight-wrist direction.
        v.set(data[h + 7]!, data[h + 8]!, data[h + 9]!).applyQuaternion(q1.copy(q0).invert());
        const n = rig.hands[side].neutral;
        const turn = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(-1, 0, 0));
        v.applyQuaternion(turn);
        // +Y of the hand is out of the palm: the forearm towards it is the hand bent BACK.
        const back = deg(Math.atan2(v.y, -v.x)),
          across = deg(Math.atan2(v.z * rig.hands[side].acrossSign, -v.x));
        if (i % 15 === 0) {
          if (side === "R") r.wristTable.push([+t.toFixed(2)]);
          r.wristTable[r.wristTable.length - 1]!.push(Math.round(back), Math.round(across));
        }
        note(r.wrist[side].extension, back, t);
        note(r.wrist[side].flexion, -back, t);
        // The forearm towards the thumb side is the hand bent to the little finger (ulnar).
        note(r.wrist[side].ulnar, across, t);
        note(r.wrist[side].radial, -across, t);
        const wristP = new THREE.Vector3(data[h]!, data[h + 1]!, data[h + 2]!);
        const elbow = wristP
          .clone()
          .addScaledVector(w.set(data[h + 7]!, data[h + 8]!, data[h + 9]!), FOREARM);
        const lead = wristP.clone().sub(SHOULDER[side]);
        const shoulder = SHOULDER[side]
          .clone()
          .addScaledVector(lead.clone().normalize(), Math.min(0.05, lead.length() * 0.1));
        if (wristP.distanceTo(shoulder) > UPPER_ARM + FOREARM) r.stretched.push(+t.toFixed(3));
        const angle = deg(shoulder.clone().sub(elbow).angleTo(wristP.clone().sub(elbow)));
        note(r.elbowMax[side], angle, t);
        note(r.elbowMin[side], -angle, t);
        if (previous) {
          const ph = OFF[side];
          q1.set(previous[ph + 3]!, previous[ph + 4]!, previous[ph + 5]!, previous[ph + 6]!);
          note(r.turn[`wrist${side}`], deg(q0.angleTo(q1)), t);
          note(
            r.turn[`forearm${side}`],
            deg(w.angleTo(v.set(previous[ph + 7]!, previous[ph + 8]!, previous[ph + 9]!))),
            t,
          );
          note(
            r.wristSpeed[side],
            wristP.distanceTo(v.set(previous[ph]!, previous[ph + 1]!, previous[ph + 2]!)) * PK_FPS,
            t,
          );
          for (let j = 0; j < 15; j++) {
            q0.fromArray(data, h + 10 + j * 4);
            q1.fromArray(previous, ph + 10 + j * 4);
            note(r.turn[`finger${side}`], deg(q0.angleTo(q1)), t);
          }
        }
      }
      // Bones keep their lengths (rotations only): each joint to the next.
      let n = 0;
      for (const side of ["R", "L"] as const)
        for (const b of rig.hands[side].bones) {
          const len = b.children[0] ? b.children[0].position.length() : 0;
          if (i === 0) lengths.push(len);
          else r.boneLength = Math.max(r.boneLength, Math.abs(len - lengths[n]!));
          n++;
        }
      // Too near the eye, inside the picture.
      let nearest = Infinity;
      for (const side of ["R", "L"] as const) {
        const p = verts[side];
        for (let k = 0; k < p.length; k += 3) {
          const z = -p[k + 2]!;
          if (
            z < nearest &&
            Math.abs(p[k]!) < Math.max(z, 0.001) * tanH &&
            Math.abs(p[k + 1]!) < Math.max(z, 0.001) * tanV
          )
            nearest = z;
        }
      }
      note(r.near, -nearest, t);
      if (nearest < TOLERANCE.near) r.nearFrames.push(+t.toFixed(3));
      // The two gloves apart (every third vertex of the left against every second of the right).
      let apart = Infinity,
        pair = [0, 0];
      const a = verts.L,
        b = verts.R;
      for (let k = 0; k < a.length; k += 9)
        for (let m = 0; m < b.length; m += 6) {
          const dx = a[k]! - b[m]!,
            dy = a[k + 1]! - b[m + 1]!,
            dz = a[k + 2]! - b[m + 2]!;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < apart) {
            apart = d;
            pair = [author.segments.L[k / 3]!, author.segments.R[m / 3]!];
          }
        }
      apart = Math.sqrt(apart);
      if (apart < TOLERANCE.hands)
        r.touching[pair.join("-")] = (r.touching[pair.join("-")] ?? 0) + 1;
      if (apart < r.handsApart.value) r.handsApart = { value: apart, t };
      if (apart < TOLERANCE.hands) r.handsTouch.push(+t.toFixed(3));
      // Forearms apart (their centre lines; each about 35 mm thick at the wrist end).
      const seg = (side: Side) => {
        const h = o + OFF[side];
        const p = new THREE.Vector3(data[h]!, data[h + 1]!, data[h + 2]!);
        return [
          p,
          p
            .clone()
            .addScaledVector(new THREE.Vector3(data[h + 7]!, data[h + 8]!, data[h + 9]!), FOREARM),
        ] as const;
      };
      const [a0, a1] = seg("R"),
        [b0, b1] = seg("L");
      let fa = Infinity;
      for (let x = 0; x <= 10; x++)
        for (let y = 0; y <= 10; y++)
          fa = Math.min(
            fa,
            v.lerpVectors(a0, a1, x / 10).distanceTo(w.lerpVectors(b0, b1, y / 10)),
          );
      if (fa < r.forearmsApart.value) r.forearmsApart = { value: fa, t };
      // Capsules lying in the palm: their surface against the glove.
      for (let k = 0; k < 2; k++) {
        const po = o + OFF_PILLS + k * PILL_FLOATS;
        if (data[po + 7]! < 0.5 || t < T.drop[k]! + T.fall + 0.1) continue;
        const c = new THREE.Vector3(data[po]!, data[po + 1]!, data[po + 2]!);
        const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(q0.fromArray(data, po + 3));
        const half = bottle.pill.length / 2 - bottle.pill.radius;
        let d = Infinity;
        const p = verts.L;
        for (let m = 0; m < p.length; m += 3) {
          v.set(p[m]!, p[m + 1]!, p[m + 2]!).sub(c);
          const s = Math.max(-half, Math.min(half, v.dot(axis)));
          d = Math.min(d, v.addScaledVector(axis, -s).length() - bottle.pill.radius);
        }
        r.pillGap.min = Math.min(r.pillGap.min, d);
        r.pillGap.max = Math.max(r.pillGap.max, d);
      }
      previous = data.slice(o, o + FRAME_FLOATS);
    },
    finish(pinchErrors: number[]) {
      const f = r.failures;
      const fix = (w: Worst) => `${w.value.toFixed(4)} at ${w.t.toFixed(2)} s`;
      for (const side of ["R", "L"] as const) {
        if (r.sink[side].value > TOLERANCE.sink) f.push(`${side} glove sinks ${fix(r.sink[side])}`);
        for (const [k, limit] of Object.entries(TOLERANCE.wrist))
          if (r.wrist[side][k as keyof typeof TOLERANCE.wrist].value > limit)
            f.push(`${side} wrist ${k} ${fix(r.wrist[side][k as keyof typeof TOLERANCE.wrist])}`);
        if (-r.elbowMin[side].value < TOLERANCE.elbow.min)
          f.push(`${side} elbow folded ${fix(r.elbowMin[side])}`);
        if (r.elbowMax[side].value > TOLERANCE.elbow.max)
          f.push(`${side} elbow straight ${fix(r.elbowMax[side])}`);
        for (const part of ["wrist", "finger", "forearm"] as const)
          if (r.turn[`${part}${side}`].value > TOLERANCE.turn[part])
            f.push(`${side} ${part} turns ${fix(r.turn[`${part}${side}`])} a frame`);
      }
      for (const [name, d] of Object.entries(r.gripGap))
        if (d > TOLERANCE.gap) f.push(`grip: ${name} ${d} off the bottle`);
      if (r.pinchGap.value > TOLERANCE.gap) f.push(`pinch pads ${fix(r.pinchGap)} off the lid`);
      if (r.lidMovedUntouched.length)
        f.push(`lid moved untouched at ${r.lidMovedUntouched.slice(0, 8).join(", ")}`);
      if (r.stretched.length) f.push(`arm past its reach at ${r.stretched.slice(0, 8).join(", ")}`);
      if (r.nearFrames.length)
        f.push(`too near the eye at ${r.nearFrames[0]}–${r.nearFrames[r.nearFrames.length - 1]}`);
      if (r.handsTouch.length) {
        // As spans of time.
        const spans: string[] = [];
        let from = r.handsTouch[0]!,
          last = from;
        for (const x of [...r.handsTouch.slice(1), Infinity]) {
          if (x - last > 0.03) {
            spans.push(`${from}–${last}`);
            from = x;
          }
          last = x;
        }
        f.push(`gloves touch at ${spans.join(", ")}`);
      }
      if (r.forearmsApart.value < 0.07)
        f.push(
          `forearms ${r.forearmsApart.value.toFixed(3)} apart at ${r.forearmsApart.t.toFixed(2)}`,
        );
      if (r.pillGap.min < -0.0012 || r.pillGap.max > 0.0025)
        f.push(`capsules ${r.pillGap.min.toFixed(4)} … ${r.pillGap.max.toFixed(4)} from the palm`);
      if (r.boneLength > 1e-6) f.push(`bone length changed by ${r.boneLength}`);
      const pe = Math.max(...pinchErrors);
      return {
        ...r,
        pinchSolveError: +pe.toFixed(5),
        pinchOff: pinchErrors
          .map((e, i) => [+(i / PK_FPS).toFixed(2), +(e * 1000).toFixed(1)])
          .filter((x) => x[1]! > 1.5),
        frames: FRAMES,
        lidOpen: LID_OPEN,
      };
    },
  };
}
