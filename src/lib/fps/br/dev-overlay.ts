/**
 * FPS counter (owner, 2026-12-14: "make the F3 window modern look and only display FPS …
 * transparent no window and placed at the top"): the frame rate alone, as bare text in the
 * top left corner (clear of the compass at the top centre and the minimap at the top right), no
 * box. Its colour says how it is going ("green when over 100 FPS and yellow under 99, and red
 * under like 49"): fpsColor. Shown and hidden by the "FPS window" key
 * (rebindable, F3 by default) in the 1v1, 5v5 and battle royale settings.
 *
 * Renderer-side only: nothing here is read by the simulation (fairness boundary). The text is a
 * plain DOM element refreshed four times a second, so it costs nothing measurable per frame.
 */

/** GPU time per frame from timer queries; null where the extension is missing (most mobiles). */
export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  /** Latest finished measurement (ms). */
  last: number | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as GpuTimer["ext"];
  }

  /**
   * After a context loss: queries and the extension belong to the old context. Drop them and
   * fetch the extension again from the restored one.
   */
  reset() {
    this.pending.length = 0;
    this.active = null;
    this.last = null;
    this.ext = this.gl.getExtension("EXT_disjoint_timer_query_webgl2") as GpuTimer["ext"];
  }

  get supported() {
    return this.ext !== null;
  }

  begin() {
    if (!this.ext || this.active || this.gl.isContextLost()) return;
    // Collect finished queries here too: end() polls only after a query it started, so with
    // more than four pending begin() refused every new one and the reading froze for good.
    if (this.pending.length) this.poll();
    if (this.pending.length > 4) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  end() {
    if (!this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
    this.poll();
  }

  private poll() {
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext!.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const q = this.pending[0]!;
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      if (!disjoint) this.last = ns / 1e6;
      gl.deleteQuery(q);
      this.pending.shift();
    }
  }

  dispose() {
    for (const q of this.pending) this.gl.deleteQuery(q);
    this.pending.length = 0;
  }
}

/** Green at 100 FPS and up, yellow from 50, red below 50. */
export function fpsColor(fps: number) {
  return fps >= 100 ? "#34d65c" : fps >= 50 ? "#ffd60a" : "#ff3b30";
}

export type DevSample = { frameMs: number };

/** Frames kept: about a second at the highest refresh rates. */
const WINDOW = 240;

export class DevOverlay {
  readonly element: HTMLDivElement;
  private readonly frames = new Float32Array(WINDOW);
  private count = 0;
  private lastText = 0;

  constructor(parent: HTMLElement, visible = true) {
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;left:14px;top:12px;margin:0;padding:0;" +
      "background:none;font:700 16px/1 'Inter',system-ui,-apple-system," +
      "'Segoe UI',sans-serif;letter-spacing:.06em;font-variant-numeric:tabular-nums;" +
      "text-shadow:0 1px 2px #000c,0 0 6px #0008;pointer-events:none;user-select:none;" +
      "z-index:50;white-space:nowrap";
    el.style.display = visible ? "block" : "none";
    parent.appendChild(el);
    this.element = el;
  }

  get visible() {
    return this.element.style.display !== "none";
  }

  toggle(show = !this.visible) {
    this.element.style.display = show ? "block" : "none";
    if (show) this.lastText = 0;
  }

  /** Record one frame; the text refreshes at most four times a second. */
  frame(sample: DevSample, now = performance.now()) {
    this.frames[this.count % WINDOW] = sample.frameMs;
    this.count++;
    if (!this.visible || now - this.lastText < 250) return;
    this.lastText = now;
    this.element.textContent = this.text();
    this.element.style.color = fpsColor(Math.round(this.fps()));
  }

  /** Frames per second over the last second of frames (newest first, up to 1000 ms). */
  fps() {
    const n = Math.min(this.count, WINDOW);
    let ms = 0,
      k = 0;
    for (; k < n && ms < 1000; k++) ms += this.frames[(this.count - 1 - k) % WINDOW]!;
    return ms > 0 ? (k * 1000) / ms : 0;
  }

  text() {
    return this.count ? `${Math.round(this.fps())} FPS` : "";
  }

  dispose() {
    this.element.remove();
  }
}
