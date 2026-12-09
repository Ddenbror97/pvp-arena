/**
 * How long a match lives once its players leave, shared by the 1v1, 5v5 and battle royale rooms
 * (lifecycle audit, 2026-12-09).
 *
 * Owner (2026-12-09): a match must never keep running for its bots alone, and the last real
 * player may come back for a minute and a half. So when the last player's socket goes, the match
 * stops at once (no simulation, no bots, no snapshots: the room's timer is cleared) and is kept
 * ABANDON_MS for that player; if nobody comes back it is destroyed with everything the room held
 * for it (state, timers, stored keys, its place in the lobby). Before this the battle royale kept
 * all 100 seats running for two minutes and the 5v5 its ten for one.
 *
 * A socket can also die without a close (a laptop shut, a network gone): the room keeps sending
 * to it until TCP gives up, minutes later, and the player counts as present the whole time. Every
 * room pings its players about once a second and every client answers at once (match-socket.ts,
 * in the socket's message handler, so a background tab answers too): a player socket that has
 * said nothing for SILENT_MS while being pinged is closed with SILENT_CLOSE and handled as a
 * disconnect (a live client that wakes up reconnects on its own).
 */

/** How long a match nobody plays is kept for its last player (owner: "1.5 minute"). */
export const ABANDON_MS = 90_000;
/** A player socket silent this long, although pinged, is closed as dead. */
export const SILENT_MS = 20_000;
/** The close code for a dead socket (clients reconnect on it). */
export const SILENT_CLOSE = 4008;

export type LifecycleEnv = {
  /** "1" only in tests: enables the shorter test-only durations below. */
  FPS_TEST_HOOKS?: string;
  BR_TEST_HOOKS?: string;
  /** Test only: ABANDON_MS. (BR_TEST_EMPTY_ROOM_MS is the battle royale's older name for it.) */
  FPS_TEST_ABANDON_MS?: string;
  BR_TEST_EMPTY_ROOM_MS?: string;
  /** Test only: SILENT_MS. */
  FPS_TEST_SILENT_MS?: string;
};

const testOnly = (env: LifecycleEnv, value: string | undefined) => {
  if (env.FPS_TEST_HOOKS !== "1" && env.BR_TEST_HOOKS !== "1") return null;
  const ms = Number(value);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

export const abandonMs = (env: LifecycleEnv) =>
  testOnly(env, env.FPS_TEST_ABANDON_MS ?? env.BR_TEST_EMPTY_ROOM_MS) ?? ABANDON_MS;
export const silentMs = (env: LifecycleEnv) => testOnly(env, env.FPS_TEST_SILENT_MS) ?? SILENT_MS;

/**
 * When each connection was last heard from and last pinged. A connection counts as dead only
 * while the room is pinging it: one it has not pinged lately (a spectator, a paused duel) is
 * never timed out.
 */
export class Liveness {
  private heardAt = new Map<string, number>();
  private pingedAt = new Map<string, number>();

  heard(id: string, now: number) {
    this.heardAt.set(id, now);
  }
  pinged(id: string, now: number) {
    this.pingedAt.set(id, now);
  }
  forget(id: string) {
    this.heardAt.delete(id);
    this.pingedAt.delete(id);
  }
  /** Silent for `ms` although pinged after it last spoke, and pinged within the last 2 s. */
  silent(id: string, now: number, ms: number) {
    const heard = this.heardAt.get(id);
    const pinged = this.pingedAt.get(id);
    if (heard === undefined || pinged === undefined) return false;
    return now - heard > ms && pinged > heard && now - pinged <= 2000;
  }
}

/** One line per match closed or resumed by these rules (Workers Logs). */
export function logLifecycle(
  event: "fps_match_closed" | "fps_match_resumed",
  fields: { mode: "duel" | "bomb" | "br"; matchId: string; reason?: string; idleMs?: number },
) {
  console.log(JSON.stringify({ event, ...fields }));
}
