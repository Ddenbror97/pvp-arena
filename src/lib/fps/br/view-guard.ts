import type { Camera } from "three";

/**
 * What stands round the player is behind him for the most part: the buildings, fences, lamps
 * and furniture the props renderer selects by distance stand in a ring round the camera, and a
 * view takes in under a third of that ring. All of the ring went to the GPU every frame all
 * the same (final GPU audit, 2026-12-01, RTX 2050 pane, a turn at each place: of the 2.9 M
 * triangles of buildings and props in a Downtown frame of 3.85 M, 1.1 M could be in view; of
 * 1.8 M at LA Shopping 0.86 M; of 1.1 M in the deep forest 0.49 M; a GPU that is bound by its
 * vertices, as the Intel UHD is, pays for every one of them).
 *
 * Testing every instance against the view every frame, and uploading the instances again
 * whenever the view moves, would cost the main thread more than it saves the GPU. A guard is
 * the view made wider by a margin: what the guard holds is drawn, and nothing is tested or
 * uploaded again until the view leaves the guard, which it does a few times in a turn and not
 * at all while the player looks about within the margin. The moment it leaves, the guard is
 * stood round the view as it is then and the instances are cut again, in that same frame,
 * before it is drawn: nothing that can be in view is ever missing, by a single frame.
 *
 * The guard is a pyramid of four planes from the camera, each turned outward by `turn` from
 * the view's own side (or further: see `set`) and moved outward by `back`. A ball is held when it reaches inside all
 * four. The view is inside the guard while its four corner rays point into every plane (it has
 * not turned or widened past the margin) and the camera has not moved out through a plane by
 * more than `back` (stepping back or aside). It is also stood again, though the view is inside
 * it, after `travel` metres and when the view has become much narrower (`narrow`): the guard
 * would hold, but far more than the view can show. The far and near planes are not the guard's
 * business: how far something is drawn is the LOD rings', and what is behind the camera is
 * outside the pyramid.
 */
export const VIEW_GUARD = {
  /** How far the view may turn (or widen) before the guard is stood again (rad). */
  turn: (25 * Math.PI) / 180,
  /** How far the camera may back out through a guard plane before it is stood again (m). */
  back: 4,
  /**
   * The guard is stood again once the camera is this far (m) from where it was stood: walking
   * forward never leaves a pyramid, and what was passed would be drawn behind the player.
   */
  travel: 30,
  /** The widest a guard plane opens from the view's axis (rad): a pyramid, never a half-space. */
  widest: (89 * Math.PI) / 180,
  /**
   * A view this much narrower than the one the guard was stood round (its width over that
   * one's) is given a guard of its own: through a scope the guard of the naked eye would hold
   * four times what the scope can show, for as long as the player looks through it.
   */
  narrow: 0.55,
} as const;

export type ViewGuard = {
  /** Whether the camera's view is inside the guard as it stands (nothing needs cutting). */
  holds(camera: Camera): boolean;
  /** Stand the guard round the camera's view as it is now. */
  set(camera: Camera): void;
  /** Whether a ball reaches inside the guard: only such things can be in view while it holds. */
  has(x: number, y: number, z: number, radius: number): boolean;
  /** Off: the guard holds everything, as before it existed (the perf lab's and explorer's A/B). */
  enable(on: boolean): void;
  /** How many times the guard has been stood. */
  stood(): number;
};

/** The view's sides at one metre ahead: left, right, bottom, top (any projection offset). */
function sides(camera: Camera, out: Float64Array) {
  const p = camera.projectionMatrix.elements;
  out[0] = (-1 + p[8]!) / p[0]!;
  out[1] = (1 + p[8]!) / p[0]!;
  out[2] = (-1 + p[9]!) / p[5]!;
  out[3] = (1 + p[9]!) / p[5]!;
}
/** A perspective view (the guard is for those; any other holds everything). */
const perspective = (camera: Camera) => camera.projectionMatrix.elements[11] === -1;

export function createViewGuard(o: typeof VIEW_GUARD = VIEW_GUARD): ViewGuard {
  // Four planes, inward normal and constant each: left, right, bottom, top.
  const plane = new Float64Array(16);
  const at = new Float64Array(3);
  const side = new Float64Array(4);
  const axes = new Float64Array(9);
  let on = true,
    all = true,
    count = 0,
    standing = false,
    /** The view's width at one metre when the guard was stood. */
    width = 0;
  /** The camera's right, up and forward, unit length (its matrix may be scaled). */
  const read = (camera: Camera) => {
    const e = camera.matrixWorld.elements;
    for (let a = 0; a < 3; a++) {
      const x = e[a * 4]!,
        y = e[a * 4 + 1]!,
        z = e[a * 4 + 2]!;
      const l = Math.hypot(x, y, z) || 1;
      // (The third axis points back out of the screen: forward is its opposite.)
      const s = a === 2 ? -1 / l : 1 / l;
      axes[a * 3] = x * s;
      axes[a * 3 + 1] = y * s;
      axes[a * 3 + 2] = z * s;
    }
    return e;
  };
  return {
    holds(camera) {
      if (!standing) return false;
      if (all) return !on || !perspective(camera);
      if (!perspective(camera)) return false;
      const e = read(camera);
      const x = e[12]! - at[0]!,
        y = e[13]! - at[1]!,
        z = e[14]! - at[2]!;
      if (x * x + y * y + z * z > o.travel * o.travel) return false;
      sides(camera, side);
      if (side[1]! - side[0]! < width * o.narrow) return false;
      for (let k = 0; k < 4; k++) {
        const nx = plane[k * 4]!,
          ny = plane[k * 4 + 1]!,
          nz = plane[k * 4 + 2]!;
        if (nx * x + ny * y + nz * z < -o.back) return false;
        // The view's four corner rays: right·sx + up·sy + forward.
        for (let c = 0; c < 4; c++) {
          const sx = side[c & 1]!,
            sy = side[2 + (c >> 1)]!;
          const dx = axes[0]! * sx + axes[3]! * sy + axes[6]!,
            dy = axes[1]! * sx + axes[4]! * sy + axes[7]!,
            dz = axes[2]! * sx + axes[5]! * sy + axes[8]!;
          if (nx * dx + ny * dy + nz * dz < 0) return false;
        }
      }
      return true;
    },
    set(camera) {
      standing = true;
      count++;
      all = !on || !perspective(camera);
      if (all) return;
      const e = read(camera);
      at[0] = e[12]!;
      at[1] = e[13]!;
      at[2] = e[14]!;
      sides(camera, side);
      width = side[1]! - side[0]!;
      // Each pair of planes opens by the margin past the view's own side. And as far as the
      // view's corners go when it turns the other way by the margin: a turn swings the far
      // corners out through the planes above and below long before its edge reaches the side
      // plane (at 75° and 16:9 after 21° of a 25° margin), and a tilt likewise through the sides.
      const tanAcross = Math.max(Math.abs(side[0]!), Math.abs(side[1]!)),
        tanUp = Math.max(Math.abs(side[2]!), Math.abs(side[3]!));
      const h = Math.atan(tanAcross),
        v = Math.atan(tanUp);
      const open = (own: number, tan: number, other: number) =>
        Math.min(
          o.widest,
          Math.max(
            own + o.turn,
            Math.atan((tan * Math.cos(other)) / Math.cos(Math.min(o.widest, other + o.turn))),
          ),
        );
      const across = open(h, tanAcross, v),
        upward = open(v, tanUp, h);
      // A side plane's inward normal: the axis across it, leaning forward by the half angle.
      const put = (k: number, axis: number, sign: number, angle: number) => {
        const c = Math.cos(angle) * sign,
          s = Math.sin(angle);
        const nx = axes[axis * 3]! * c + axes[6]! * s,
          ny = axes[axis * 3 + 1]! * c + axes[7]! * s,
          nz = axes[axis * 3 + 2]! * c + axes[8]! * s;
        plane[k * 4] = nx;
        plane[k * 4 + 1] = ny;
        plane[k * 4 + 2] = nz;
        plane[k * 4 + 3] = -(nx * at[0]! + ny * at[1]! + nz * at[2]!);
      };
      put(0, 0, 1, across);
      put(1, 0, -1, across);
      put(2, 1, 1, upward);
      put(3, 1, -1, upward);
    },
    has(x, y, z, radius) {
      if (all) return true;
      const reach = -(radius + o.back);
      return (
        plane[0]! * x + plane[1]! * y + plane[2]! * z + plane[3]! >= reach &&
        plane[4]! * x + plane[5]! * y + plane[6]! * z + plane[7]! >= reach &&
        plane[8]! * x + plane[9]! * y + plane[10]! * z + plane[11]! >= reach &&
        plane[12]! * x + plane[13]! * y + plane[14]! * z + plane[15]! >= reach
      );
    },
    enable(value) {
      if (on === value) return;
      on = value;
      standing = false; // stood again, and everything cut again, at the next frame
    },
    stood: () => count,
  };
}
