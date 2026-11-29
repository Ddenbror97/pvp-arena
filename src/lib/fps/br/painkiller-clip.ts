import type { PainkillerCue } from "./painkiller-anim";

/**
 * The first-person Painkillers clip (owner, 2026-11-29): five seconds at 60 frames a second,
 * baked by the painkiller lab (scripts/br/painkiller-lab) from solved grips and checked there
 * against the gloves' and the bottle's own geometry, so the game only plays numbers back: no
 * inverse kinematics, no contact tests and no allocation while it runs.
 *
 * A frame is FRAME_FLOATS numbers, all in the view camera's space (metres, −Z forward):
 *   each hand (right, then left): wrist xyz · hand frame quaternion · unit wrist→elbow ·
 *     fifteen finger-joint quaternions (painkiller-hands.ts HAND_JOINTS);
 *   the bottle: base centre xyz · quaternion;   the lid's angle about its hinge (radians);
 *   two capsules: xyz · quaternion · shown (0 or 1).
 * The file: "PKC1", a little-endian uint32 header length, the header (JSON), then the frames as
 * int16 (positions 0.05 mm a step, rotations 1/32767).
 */
export const PK_FPS = 60;
export const HAND_FLOATS = 3 + 4 + 3 + 15 * 4;
export const OFF = { R: 0, L: HAND_FLOATS, bottle: HAND_FLOATS * 2, lid: HAND_FLOATS * 2 + 7 };
export const PILLS = 2;
export const PILL_FLOATS = 8;
export const OFF_PILLS = OFF.lid + 1;
export const FRAME_FLOATS = OFF_PILLS + PILLS * PILL_FLOATS;
const POSITION_STEP = 1 / 20000;
const LID_STEP = 1 / 10000;

/** How each number of a frame is stored and blended: p(osition), q(uaternion, 4), d(irection, 3), a(ngle), s(tep). */
const KINDS: string[] = (() => {
  const hand = ["p", "p", "p", "q", "q", "q", "q", "d", "d", "d"];
  for (let i = 0; i < 15; i++) hand.push("q", "q", "q", "q");
  const out = [...hand, ...hand, "p", "p", "p", "q", "q", "q", "q", "a"];
  for (let i = 0; i < PILLS; i++) out.push("p", "p", "p", "q", "q", "q", "q", "s");
  return out;
})();
/** Where each quaternion starts in a frame. */
const QUATS: number[] = [];
for (let i = 0; i < KINDS.length; i++)
  if (KINDS[i] === "q") {
    QUATS.push(i);
    i += 3;
  }
const DIRS = [OFF.R + 7, OFF.L + 7];

export type PainkillerClip = {
  frames: number;
  seconds: number;
  data: Float32Array;
  /** Sounds, at seconds into the clip (each where the hands do it). */
  cues: [number, PainkillerCue][];
  /** The gun is out of the hands from `down` to `up` (seconds). */
  gun: { down: number; up: number };
  /** The moments the third-person figure follows: [seconds, name]. */
  marks: Record<string, number>;
};
export type ClipHeader = Omit<PainkillerClip, "data">;

export function encodeClip(header: ClipHeader, data: Float32Array) {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const pad = (4 - ((8 + json.length) % 4)) % 4;
  const out = new ArrayBuffer(8 + json.length + pad + data.length * 2);
  const bytes = new Uint8Array(out),
    view = new DataView(out);
  bytes.set([0x50, 0x4b, 0x43, 0x31]);
  view.setUint32(4, json.length + pad, true);
  bytes.set(json, 8);
  for (let i = 0; i < pad; i++) bytes[8 + json.length + i] = 0x20;
  const body = new Int16Array(out, 8 + json.length + pad);
  for (let i = 0; i < data.length; i++) {
    const kind = KINDS[i % FRAME_FLOATS]!;
    const scale =
      kind === "p" ? 1 / POSITION_STEP : kind === "a" ? 1 / LID_STEP : kind === "s" ? 1 : 32767;
    body[i] = Math.max(-32767, Math.min(32767, Math.round(data[i]! * scale)));
  }
  return out;
}

export function decodeClip(buffer: ArrayBuffer): PainkillerClip {
  const view = new DataView(buffer);
  if (view.getUint32(0, false) !== 0x504b4331) throw new Error("Not a Painkillers clip");
  const length = view.getUint32(4, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, length)),
  ) as ClipHeader;
  const body = new Int16Array(buffer.slice(8 + length));
  if (body.length !== header.frames * FRAME_FLOATS) throw new Error("Painkillers clip: size");
  const data = new Float32Array(body.length);
  for (let i = 0; i < body.length; i++) {
    const kind = KINDS[i % FRAME_FLOATS]!;
    data[i] =
      body[i]! *
      (kind === "p" ? POSITION_STEP : kind === "a" ? LID_STEP : kind === "s" ? 1 : 1 / 32767);
  }
  return { ...header, data };
}

/** The clip at `seconds` into `out` (FRAME_FLOATS): the two frames round it, blended. */
export function sampleClip(clip: PainkillerClip, seconds: number, out: Float32Array) {
  const at = Math.max(0, Math.min(clip.frames - 1, seconds * PK_FPS));
  const i = Math.min(clip.frames - 2, Math.floor(at)),
    k = at - i;
  const a = i * FRAME_FLOATS,
    b = a + FRAME_FLOATS,
    d = clip.data;
  for (let j = 0; j < FRAME_FLOATS; j++)
    out[j] =
      KINDS[j] === "s" ? d[k < 0.5 ? a + j : b + j]! : d[a + j]! + (d[b + j]! - d[a + j]!) * k;
  for (const o of QUATS) unit(out, o, 4);
  for (const o of DIRS) unit(out, o, 3);
  return out;
}
function unit(v: Float32Array, o: number, n: number) {
  let s = 0;
  for (let j = 0; j < n; j++) s += v[o + j]! * v[o + j]!;
  s = 1 / (Math.sqrt(s) || 1);
  for (let j = 0; j < n; j++) v[o + j] = v[o + j]! * s;
}
/** Neighbouring frames' quaternions on the same side of the sphere (the bake calls this). */
export function alignQuaternions(data: Float32Array) {
  const frames = data.length / FRAME_FLOATS;
  for (let f = 1; f < frames; f++)
    for (const o of QUATS) {
      const a = (f - 1) * FRAME_FLOATS + o,
        b = f * FRAME_FLOATS + o;
      let dot = 0;
      for (let j = 0; j < 4; j++) dot += data[a + j]! * data[b + j]!;
      if (dot < 0) for (let j = 0; j < 4; j++) data[b + j] = -data[b + j]!;
    }
}
