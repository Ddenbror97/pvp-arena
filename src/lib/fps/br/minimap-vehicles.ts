/**
 * Enemy vehicle markers, client side (vehicle-markers.ts has the room's side): the records the
 * room authorizes, played back on the server's clock like the vehicles themselves, and drawn on
 * the minimap's SVG (BrZone) and the tactical map's canvas.
 *
 * Cheap on purpose (owner's spec §7): no React state (the frame loop writes the few `<path>`s
 * straight into the minimap's marker layer, and only when a marker moved a fraction of a pixel
 * or turned), no allocation per frame (samples in typed arrays, one object per marker for as
 * long as it is shown), no canvas or context of its own, no filters or animations.
 */
import { MARKER_CLASSES, MARKER_FIELDS, type MarkerClass } from "./vehicle-markers";

/**
 * The icon registry: original top-down silhouettes, nose up (−y), in a 24-unit box about the
 * vehicle's centre, and the size each is drawn at on the 180 px minimap (spec §3: 16–22 px).
 * The car's windscreen and rear window are cut out (even-odd), so it reads as a car at 18 px.
 */
export const VEHICLE_ICONS: Record<MarkerClass, { d: string; px: number; evenOdd?: boolean }> = {
  car: {
    d:
      "M-4.6 -11.5H4.6Q5.8 -11.5 5.8 -10V10.2Q5.8 11.5 4.4 11.5H-4.4Q-5.8 11.5 -5.8 10.2V-10Q-5.8 -11.5 -4.6 -11.5Z" +
      "M5.8 -4.8L7.6 -4.2V-3H5.8ZM-5.8 -4.8L-7.6 -4.2V-3H-5.8Z" +
      "M-4.3 -5.4H4.3L3.5 -1.7H-3.5ZM-3.8 5.3H3.8L4.2 8.5H-4.2Z",
    px: 18,
    evenOdd: true,
  },
  bike: {
    d: "M-1.4 -11.5H1.4L1.9 -7.4H5.4V-5.5H2.2L2.8 2.5L2.3 9.6L1.3 11.5H-1.3L-2.3 9.6L-2.8 2.5L-2.2 -5.5H-5.4V-7.4H-1.9Z",
    px: 16,
  },
  plane: {
    d: "M0 -11.6L1.3 -10.4L1.5 -4.6L11.4 -4V-1.1L1.5 -0.3L1 7.6L4.8 8.3V10.5L0.7 10.8L0 11.8L-0.7 10.8L-4.8 10.5V8.3L-1 7.6L-1.5 -0.3L-11.4 -1.1V-4L-1.5 -4.6L-1.3 -10.4Z",
    px: 22,
  },
};
export const MARKER_FILL = "#ff4545";
export const MARKER_EDGE = "rgba(28, 6, 6, 0.9)";

/**
 * Drawn this much behind the vehicles' own playback moment: positions come about every 133 ms
 * (VEHICLE_MARKERS.sendMs at 15 snapshots a second), so the moment drawn nearly always lies
 * between two of them (18 m a pixel: at 120 km/h that is half a pixel behind).
 */
export const MARKER_DELAY_MS = 90;
/** A marker silent this long (unchanged: not sent) stood still until one interval ago. */
const HOLD_GAP_MS = 350;
const INTERVAL_MS = 133;
/** Samples kept per marker. */
const KEPT = 6;

/** A marker as drawn this frame (read by the tactical map; reused, never reallocated). */
export type DrawnMarker = {
  id: number;
  cls: MarkerClass;
  x: number;
  z: number;
  /** Heading, radians (as a player's yaw). */
  yaw: number;
};

type Track = DrawnMarker & {
  at: Float64Array;
  sx: Float64Array;
  sz: Float64Array;
  sh: Float64Array;
  n: number;
  /** The `<path>` on the minimap and what was last written to it. */
  el: SVGPathElement | null;
  wx: number;
  wz: number;
  wh: number;
};

const HALF = 5000;
const toMap = (v: number) => ((v + HALF) / (2 * HALF)) * 256;
/** Shortest turn from a to b, degrees. */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

export class MinimapVehicles {
  private readonly tracks = new Map<number, Track>();
  /** The markers drawn this frame, for the tactical map (the same objects every frame). */
  readonly live: DrawnMarker[] = [];
  private lastAt = -Infinity;
  private layer: SVGGElement | null = null;
  /** Map units per screen pixel of the minimap (read once when the layer is attached). */
  private unitsPerPx = 256 / 3 / 180;

  /** A snapshot taken at `at` (room ms) with or without a marker list (`vm`). */
  receive(vm: readonly number[] | undefined, at: number) {
    if (at < this.lastAt - 2000) this.clear(); // a restarted room: its clock went back
    if (at > this.lastAt) this.lastAt = at;
    if (!vm) return;
    // The list is the whole authorized set: anything not in it goes now.
    for (const [id, t] of this.tracks) {
      let kept = false;
      for (let i = 0; i < vm.length; i += MARKER_FIELDS) if (vm[i] === id) kept = true;
      if (!kept) this.drop(id, t);
    }
    for (let i = 0; i + MARKER_FIELDS <= vm.length; i += MARKER_FIELDS) {
      const id = vm[i]!,
        cls = MARKER_CLASSES[vm[i + 1]!] ?? "car";
      let t = this.tracks.get(id);
      if (!t) {
        t = {
          id,
          cls,
          x: vm[i + 2]!,
          z: vm[i + 3]!,
          yaw: 0,
          at: new Float64Array(KEPT),
          sx: new Float64Array(KEPT),
          sz: new Float64Array(KEPT),
          sh: new Float64Array(KEPT),
          n: 0,
          el: null,
          wx: NaN,
          wz: NaN,
          wh: NaN,
        };
        this.tracks.set(id, t);
        this.live.push(t);
      }
      if (t.cls !== cls) {
        t.cls = cls;
        t.el?.remove();
        t.el = null;
      }
      const last = t.n - 1;
      // Unchanged markers are not sent: one silent for a while stood where it was until the
      // interval before this sample (it does not creep across all the time it stood).
      if (t.n && at - t.at[last]! > HOLD_GAP_MS)
        this.push(t, at - INTERVAL_MS, t.sx[last]!, t.sz[last]!, t.sh[last]!);
      this.push(t, at, vm[i + 2]!, vm[i + 3]!, vm[i + 4]!);
    }
  }

  private push(t: Track, at: number, x: number, z: number, h: number) {
    if (t.n && at <= t.at[t.n - 1]!) t.n--; // not newer: replaces the newest
    if (t.n === KEPT) {
      t.at.copyWithin(0, 1);
      t.sx.copyWithin(0, 1);
      t.sz.copyWithin(0, 1);
      t.sh.copyWithin(0, 1);
      t.n--;
    }
    t.at[t.n] = at;
    t.sx[t.n] = x;
    t.sz[t.n] = z;
    t.sh[t.n] = h;
    t.n++;
  }

  /**
   * Positions and headings for the room's time `t` (the vehicles' playback moment): between
   * the two samples about it, the heading the short way round; before the first or past the
   * newest, that sample as it is (no running on past the last word from the room).
   */
  sample(t: number) {
    const tm = t - MARKER_DELAY_MS;
    for (const k of this.tracks.values()) {
      if (!k.n) continue;
      let i = k.n - 1;
      while (i > 0 && k.at[i - 1]! > tm) i--;
      // k.at[i] is the first sample after tm (or the newest); i − 1 the one before.
      if (i === 0 || tm >= k.at[k.n - 1]!) {
        const j = tm >= k.at[k.n - 1]! ? k.n - 1 : 0;
        k.x = k.sx[j]!;
        k.z = k.sz[j]!;
        k.yaw = (k.sh[j]! * Math.PI) / 180;
        continue;
      }
      const a = i - 1,
        f = Math.min(1, Math.max(0, (tm - k.at[a]!) / (k.at[i]! - k.at[a]!)));
      k.x = k.sx[a]! + (k.sx[i]! - k.sx[a]!) * f;
      k.z = k.sz[a]! + (k.sz[i]! - k.sz[a]!) * f;
      k.yaw = ((k.sh[a]! + turn(k.sh[a]!, k.sh[i]!) * f) * Math.PI) / 180;
    }
  }

  /** The minimap's marker layer (BrZone), or null when the minimap is not shown. */
  attach = (layer: SVGGElement | null) => {
    if (layer === this.layer) return;
    for (const t of this.tracks.values()) {
      t.el?.remove();
      t.el = null;
    }
    this.layer = layer;
    const svg = layer?.ownerSVGElement;
    if (svg && svg.clientWidth > 0) this.unitsPerPx = svg.viewBox.baseVal.width / svg.clientWidth;
  };

  /** Write the markers that moved into the minimap's layer (after `sample`). */
  draw() {
    const layer = this.layer;
    if (!layer) return;
    const still = 0.15 * this.unitsPerPx; // map units: a sixth of a pixel
    for (const t of this.tracks.values()) {
      const icon = VEHICLE_ICONS[t.cls];
      let el = t.el;
      if (!el) {
        el = t.el = layer.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
        el.setAttribute("d", icon.d);
        el.setAttribute("class", `vh ${t.cls}`);
        if (icon.evenOdd) el.setAttribute("fill-rule", "evenodd");
        layer.appendChild(el);
        t.wx = NaN;
      }
      const mx = toMap(t.x),
        my = toMap(t.z),
        deg = (t.yaw * 180) / Math.PI;
      if (
        Math.abs(mx - t.wx) < still &&
        Math.abs(my - t.wz) < still &&
        Math.abs(turn(t.wh, deg)) < 1.5
      )
        continue;
      t.wx = mx;
      t.wz = my;
      t.wh = deg;
      const s = (icon.px / 24) * this.unitsPerPx;
      el.setAttribute(
        "transform",
        `translate(${mx.toFixed(2)} ${my.toFixed(2)}) rotate(${(-deg).toFixed(1)}) scale(${s.toFixed(4)})`,
      );
    }
  }

  private drop(id: number, t: Track) {
    t.el?.remove();
    this.tracks.delete(id);
    const i = this.live.indexOf(t);
    if (i >= 0) this.live.splice(i, 1);
  }

  clear() {
    for (const [id, t] of this.tracks) this.drop(id, t);
    this.lastAt = -Infinity;
  }

  /** How many markers are shown (tests, the dev overlay). */
  get size() {
    return this.tracks.size;
  }
}

/** The icons as canvas paths for the tactical map (built once, in the browser). */
let paths: Record<MarkerClass, Path2D> | null = null;
export function vehicleIconPaths() {
  if (!paths && typeof Path2D !== "undefined")
    paths = {
      car: new Path2D(VEHICLE_ICONS.car.d),
      bike: new Path2D(VEHICLE_ICONS.bike.d),
      plane: new Path2D(VEHICLE_ICONS.plane.d),
    };
  return paths;
}
