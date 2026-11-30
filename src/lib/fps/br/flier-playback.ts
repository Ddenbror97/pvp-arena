/**
 * Others in the air, past the newest snapshot (owner, 2026-11-29: "the other bots sometimes the
 * entire parachute is lagging out").
 *
 * Others are drawn between two snapshots on the server's clock, a playback delay behind it
 * (lag.ts). When a snapshot comes later than that delay covers (a late packet, or the room
 * holding a tick), the drawn moment passes the newest one and everyone stood still on it until
 * the next arrived, then jumped on. On foot that reads as a short stutter; a canopy flies 15 to
 * 34 m/s against the sky, so it stood still and then leapt metres, every flier at once (the
 * bots are simply most of them during the drop: a real player's row is the same row).
 *
 * In the air (free fall, under a canopy) the motion is smooth and steady: past the newest
 * snapshot a flier carries on at the velocity of its last two, for at most EXTRAPOLATE_MS, and
 * the next snapshot takes over without a step (it is where that motion led). On the ground,
 * where people stop and turn on a tick, nothing is guessed: the row stands as before.
 *
 * A row is [seat, x, y, z, phase, …] (match.ts playerRow, positions already in metres here).
 */
export type BrPlayRow = number[];
export type BrPlaySnap = { at: number; rows?: Map<number, BrPlayRow>; row?: BrPlayRow };

/** The longest a flier is carried on past its newest snapshot (then it waits, as before). */
export const EXTRAPOLATE_MS = 300;
/** Phase codes (match.ts PHASE_CODE) carried on: free fall and the canopy. */
const AIRBORNE = new Set([1, 2]);

const rowOf = (s: BrPlaySnap, seat: number) => (s.rows ? s.rows.get(seat) : s.row);

/** Whether a row (as sent) is a flier's, which may be carried past the newest snapshot. */
export const brRowAirborne = (row: BrPlayRow | undefined) => !!row && AIRBORNE.has(row[4]!);

/**
 * How far past its newest snapshot `b` a flier is drawn at server time `t` (ms; 0 when it is not
 * carried on), and its velocity from the snapshot before (`out`, m/s). `buffer` is oldest first.
 */
export function brFlierLead(
  buffer: readonly BrPlaySnap[],
  seat: number,
  t: number,
  out: [number, number, number],
) {
  const b = buffer[buffer.length - 1];
  if (!b || t <= b.at) return 0;
  const rb = rowOf(b, seat);
  if (!brRowAirborne(rb)) return 0;
  for (let i = buffer.length - 2; i >= 0; i--) {
    const a = buffer[i]!;
    const ra = rowOf(a, seat);
    if (!ra) continue;
    if (!brRowAirborne(ra) || b.at - a.at > 400 || b.at <= a.at) return 0;
    const dt = (b.at - a.at) / 1000;
    out[0] = (rb![1]! - ra[1]!) / dt;
    out[1] = (rb![2]! - ra[2]!) / dt;
    out[2] = (rb![3]! - ra[3]!) / dt;
    return Math.min(t - b.at, EXTRAPOLATE_MS) / 1000;
  }
  return 0;
}

const vel: [number, number, number] = [0, 0, 0];
/**
 * One seat's place at server time `t` as the arena draws it: between the two snapshots either
 * side of `t`, or the newest one (carried on in the air when `extrapolate`). Writes `out`;
 * false when the seat is in no snapshot.
 */
export function brPlayAt(
  buffer: readonly BrPlaySnap[],
  seat: number,
  t: number,
  extrapolate: boolean,
  out: [number, number, number],
) {
  let a = buffer[0],
    b = buffer[buffer.length - 1];
  for (let i = 0; i + 1 < buffer.length; i++)
    if (buffer[i]!.at <= t && buffer[i + 1]!.at >= t) {
      a = buffer[i];
      b = buffer[i + 1];
      break;
    }
  if (!a || !b) return false;
  const rb = rowOf(b, seat);
  if (!rb) return false;
  const ra = rowOf(a, seat) ?? rb;
  const k = b.at > a.at ? Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at))) : 1;
  out[0] = ra[1]! + (rb[1]! - ra[1]!) * k;
  out[1] = ra[2]! + (rb[2]! - ra[2]!) * k;
  out[2] = ra[3]! + (rb[3]! - ra[3]!) * k;
  if (extrapolate) {
    const lead = brFlierLead(buffer, seat, t, vel);
    out[0] += vel[0] * lead;
    out[1] += vel[1] * lead;
    out[2] += vel[2] * lead;
  }
  return true;
}
