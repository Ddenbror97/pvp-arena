import type * as THREE from "three";

type Range = { start: number; count: number };
/** A buffer three uploads by ranges: an attribute, or an interleaved buffer (grass.ts). */
type Ranged = THREE.BufferAttribute | THREE.InterleavedBuffer;
/** Each buffer's one range, kept: three empties `updateRanges` once it has uploaded. */
const RANGES = new WeakMap<Ranged, Range>();

/**
 * Upload the first `count` values of `a` at the next draw: the same as
 * `a.clearUpdateRanges(); a.addUpdateRange(0, count); a.needsUpdate = true`, without a new
 * range object each time (`addUpdateRange` makes one, and three drops it after the upload).
 * Asked for every instanced LOD a selection touches and every grass kind each frame (memory and
 * garbage collection audit, 2026-12-09).
 */
export function uploadFirst(a: Ranged, count: number) {
  let r = RANGES.get(a);
  if (!r) RANGES.set(a, (r = { start: 0, count: 0 }));
  // (three merges ranges into the first in place: the start and count are set again each time.)
  r.start = 0;
  r.count = count;
  const list = a.updateRanges;
  list.length = 0;
  list.push(r);
  a.needsUpdate = true;
}
