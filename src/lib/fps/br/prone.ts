import { CROUCH_EYE_HEIGHT, EYE_HEIGHT, PRONE_EYE_HEIGHT } from "../map";

/**
 * Prone and crawling in the battle royale (owner, 2026-11-29: "a production-grade prone and
 * crawling movement system … comparable to PUBG and Warzone"). Everything that can be tuned
 * is here; the mechanics are in movement.ts (the stance, the speeds, the hull), player-volumes.ts
 * (what a bullet hits), combat.ts (accuracy) and the clips in prone-clip.ts.
 *
 * The rules, decided by the room alone (a client only ever asks, with `prone` in its input):
 * - Down only from the ground, where the ground is no steeper than `maxSlope` and the water no
 *   deeper than `maxWater`. Up only where a crouching hull fits; standing where a standing one
 *   does. Under something low the body stays down.
 * - Going down or getting up takes time (`downMs` …): the hull is the taller stance's the whole
 *   way down, so nothing low is slipped under by tapping the key, and no step of either is
 *   faster than the stance left or the stance taken.
 * - No jump from prone (Space gets up). Any other way of moving (water, a vehicle, a ladder, a
 *   rope, a line, a lift, the parachute) ends it.
 */
export const PRONE = {
  /**
   * Crawling (m/s): slower than the crouch (2.4) and the quiet walk (2.25) in every direction.
   * A diagonal is the two axes' shares, never their sum.
   */
  forward: 1.0,
  back: 0.7,
  side: 0.65,
  /** Stand → prone, crouch → prone, prone → stand, prone → crouch (ms). */
  downMs: 700,
  crouchDownMs: 520,
  upMs: 750,
  crouchUpMs: 560,
  /** The eye over the ground lying down (m): map.ts PRONE_EYE_HEIGHT. */
  eye: PRONE_EYE_HEIGHT,
  /** The hull's height lying down (m), on the same 0.7 m square as every stance. */
  hull: 0.62,
  /** Steepest ground crawled up or lain down on (rise over run; on foot it is 1.0). */
  maxSlope: 0.7,
  /** Deepest water lain down in (m): deeper, the body gets up (the face would be under). */
  maxWater: 0.2,
  /**
   * Accuracy (combat.ts brSpread's stance factor): lying still as the crouch, and no better
   * (weapon balance is unchanged); on the way down or up, off balance ("drop shots").
   */
  spread: 0.75,
  spreadMoving: 1.6,
  spreadChanging: 3,
} as const;

/**
 * Where the body lies from its point (the hull's middle, under the head and shoulders, where
 * the eye is), along the way it faces (m; negative: behind). Its volumes for bullets
 * (player-volumes.ts), its drawing (authored-character.ts) and what the room checks before it
 * tells anyone a lying body is hidden (match.ts) all read these.
 */
export const PRONE_BODY = {
  head: { at: 0.12, y: 0.32, size: 0.36 },
  /** [from, to] along the body, the height from the ground up, the width. */
  chest: { span: [-0.5, -0.05], height: 0.38, width: 0.6 },
  stomach: { span: [-0.88, -0.5], height: 0.33, width: 0.56 },
  legs: { span: [-1.75, -0.88], height: 0.27, width: 0.6 },
} as const;

/** The hull's height over the feet for a stance (the eye plus head room). */
export const hullHeight = (p: { crouched?: boolean; proneT?: number }) =>
  (p.proneT ?? 0) >= 1 ? PRONE.hull : (p.crouched ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) + 0.2;

/** Down, or on the way down or up. */
export const lying = (p: { prone?: boolean; proneT?: number }) => !!p.prone || (p.proneT ?? 0) > 0;

/** Back on the feet at once (another way of moving has taken over): the hull is the caller's to check. */
export function endProne(p: { prone?: boolean; proneT?: number }) {
  if (p.prone !== undefined) delete p.prone;
  if (p.proneT !== undefined) delete p.proneT;
}

/**
 * How much of a crawl the pace is (0 on the feet … 1 crawling): by half-way down the body is at
 * crawling pace; getting up it gathers pace as it rises. Always between the two paces.
 */
export const crawlShare = (p: { prone?: boolean; proneT?: number }) => {
  const t = p.proneT ?? 0;
  return p.prone ? Math.min(1, t * 2) : t;
};
