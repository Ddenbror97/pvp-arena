/**
 * Perf lab, game bench: imported before anything of the game. Builds the page the client
 * harness needs (scripts/br/client-sim/ui.tsx) and records, per displayed frame, what the
 * browser and the game spend on it. Nothing here changes how the game draws.
 *
 *  - frame interval: from requestAnimationFrame timestamps (what the player sees);
 *  - script: time inside the frame's requestAnimationFrame callbacks (the client's own work);
 *  - GPU: the arena's own timer query results (br-arena.ts GpuTimer), read as it reads them;
 *  - draw calls: every WebGL draw call of the frame (scene, viewmodel, present passes);
 *  - server: time in the in-page match's 30 Hz step (the stand-in for the Cloudflare room;
 *    in a real match it runs on the server, so it is reported apart);
 *  - long tasks (PerformanceObserver) and the JS heap.
 */
import duelCss from "@/components/fps/duel.css";
import brCss from "@/components/fps/br.css";
import { BrRenderBudget } from "@/lib/fps/br/render-budget";
import { FramePacer } from "@/lib/fps/br/frame-pacer";

type Frame = {
  t: number;
  cb: number;
  calls: number;
  tick: number;
  width: number;
  /** Triangles sent (every pass), and the draws inside multi-draw calls (one driver draw each). */
  tris: number;
  multi: number;
  /** Optional census (`__labCensus`): GL calls of the frame by kind. */
  gl: Record<string, number> | null;
  /**
   * What the frame sent up to the GPU (bytes: buffers and textures, and of that textures),
   * and the shader programs it linked: the work a frame can stall on in the browser's GPU
   * process, which neither its script time nor the GPU timer shows (2026-12-01).
   */
  up: number;
  tex: number;
  links: number;
  /**
   * Of `cb`, the time inside three's `renderer.render` (every pass: the world, the weapon, the
   * fullscreen passes): what is left is the client's own update (prediction, the other
   * players, the island's selection, the HUD's numbers). `timeRenders` wraps the renderer.
   */
  render: number;
  /**
   * The view as drawn at the end of the frame (vehicle audit, 2026-12-08): the camera's place,
   * its forward, right and up axes and vertical field of view, and the place of the vehicle or
   * aircraft you are in (NaN on foot) with its heading. Null until `rec.view` has run.
   */
  view: number[] | null;
  /** Vehicle and aircraft physics run inside this frame's callbacks (ms, calls). */
  physMs: number;
  physN: number;
  /** The island's per-frame parts (build.mjs `__labPart`: terrain, grass, props…), ms. */
  parts: Record<string, number> | null;
  /** GL calls timed (`__labGlt`): per call name [ms, calls] in this frame (null: not asked). */
  glt: Record<string, [number, number]> | null;
  /**
   * Inside three's `render` (final rendering audit, 2026-12-08; build.mjs patches three): ms in
   * the scene's matrix update, the scene walk (culling, render lists), sorting, shadow maps,
   * the transmission pass, the background, the draws, and the render-list items (count).
   */
  rp: number[];
  /** Shader program switches (`useProgram`) in the frame. */
  prog: number;
  /** Events of the frame (`__labEv`: a LOD going live, a file parsed…), for the stall log. */
  ev: string[] | null;
  /**
   * The arena's frame by stretch (`__labMark`, build.mjs): ms from one mark to the next, by the
   * statement the stretch ends at ("<": the frame function's start). Null until a mark.
   */
  secs: Record<string, number> | null;
  /** The JS heap when the frame began (MB, `performance.memory`; NaN where it is not given). */
  heap: number;
};
type G = typeof globalThis & {
  __labSize?: [number, number];
  __brAssumeLock?: boolean;
  __labRec: Recorder;
  __labT0: number;
};
const L = globalThis as G;
L.__labT0 = performance.now();
L.__brAssumeLock = true;
// `__labFixed`: the adaptive resolution held at full scale, so a fixed-resolution run measures
// the renderer and cannot be hidden by a lower resolution (release audit 2026-11-24).
if ((L as { __labFixed?: boolean }).__labFixed) BrRenderBudget.prototype.update = () => false;
// Every file of the load in the resource timeline (the browser keeps 250 by default).
performance.setResourceTimingBufferSize(20000);

/**
 * The connection, for loading runs (staged-loading audit, 2026-12-08). Set before the import:
 *
 *  - `__labCold = true`: every request of the page's own files goes out with `cache: "no-store"`,
 *    as for a player's first match (nothing is read from the browser's store, nothing is put
 *    in it: the owner's own cache is left as it was).
 *  - `__labNet = { mbps, rttMs }`: one link of `mbps` megabits a second that every response of
 *    the page's own files shares, each answered `rttMs` after it is asked. What is metered is
 *    what such a link would carry: the site sends models, sounds and tables compressed (the
 *    zone's compression rule, zstd), so a decoded byte of those counts as the share it was on
 *    the wire (`WIRE`, measured on the live site and the deploy's files 2026-12-08); pictures,
 *    MP3 and Opus are sent as they are. Only for cold runs: a file from the store crosses no
 *    link.
 */
{
  const page = L as { __labCold?: boolean; __labNet?: { mbps: number; rttMs?: number } };
  const cold = page.__labCold === true,
    net = page.__labNet;
  const WIRE: Array<[RegExp, number]> = [
    [/\.glb$/, 0.62],
    [/\.json$/, 0.3],
    [/\.wav$/, 0.86],
    [/\.bin$/, 0.5],
  ];
  /** The in-page match's own requests (build.mjs): the room's side, not the player's. */
  const simInits = new WeakSet<object>();
  (L as { __labSimInits?: WeakSet<object> }).__labSimInits = simInits;
  if (cold || net) {
    const own = window.fetch.bind(window);
    /** When the link has sent everything asked of it so far (ms, performance clock). */
    let linkFree = 0;
    const bytesPerMs = net ? (net.mbps * 1e6) / 8 / 1000 : Infinity;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const href =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(href, location.href);
      if (url.origin !== location.origin || (init && simInits.has(init))) return own(input, init);
      if (cold) init = { ...init, cache: "no-store" };
      if (!net) return own(input, init);
      if (net.rttMs) await sleep(net.rttMs);
      const response = await own(input, init);
      if (!response.body) return response;
      const share = WIRE.find(([re]) => re.test(url.pathname))?.[1] ?? 1;
      const metered = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          async transform(chunk, out) {
            const now = performance.now();
            linkFree = Math.max(now, linkFree) + (chunk.byteLength * share) / bytesPerMs;
            if (linkFree - now > 1) await sleep(linkFree - now);
            out.enqueue(chunk);
          },
        }),
      );
      return new Response(metered, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    };
  }
}

/**
 * Sound. The page's audio is heard by nobody (the benches run at night, on the owner's own
 * machines): every connection to a context's output goes through a gain of nothing, so each
 * sound is still made, mixed and placed, as it is for a player.
 *
 * And whether the context runs is part of what is measured. Chrome keeps one suspended until
 * the page has had a key or a click, which a bench page loaded by a tool never has; its clock
 * then stands still, and a parameter written every frame keeps every write (final audit
 * 2026-12-07: the frame cost more each frame, 21.7 ms of it after 45 minutes on the owner's
 * laptop). A player has clicked. `__labAudio()` says what state the contexts are in,
 * `__labAudio("resume")` starts them once the page has had its key press and
 * `__labAudio("suspend")` stops them, to measure the page of somebody who has not clicked.
 */
const contexts: AudioContext[] = [];
if (typeof AudioContext !== "undefined") {
  const Browser = AudioContext;
  (L as unknown as { AudioContext: typeof AudioContext }).AudioContext = class extends Browser {
    constructor(options?: AudioContextOptions) {
      super(options);
      contexts.push(this);
    }
  };
  const quiet = new WeakMap<BaseAudioContext, GainNode>();
  const connect = AudioNode.prototype.connect as (
    this: AudioNode,
    to: AudioNode | AudioParam,
    ...rest: number[]
  ) => AudioNode | void;
  const disconnect = AudioNode.prototype.disconnect as (
    this: AudioNode,
    ...rest: unknown[]
  ) => void;
  const silenced = (to: AudioDestinationNode) => {
    let gain = quiet.get(to.context);
    if (!gain) {
      gain = to.context.createGain();
      gain.gain.value = 0;
      connect.call(gain, to);
      quiet.set(to.context, gain);
    }
    return gain;
  };
  AudioNode.prototype.connect = function (
    this: AudioNode,
    to: AudioNode | AudioParam,
    ...rest: number[]
  ) {
    if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...rest);
    connect.call(this, silenced(to), ...rest);
    return to;
  } as typeof AudioNode.prototype.connect;
  AudioNode.prototype.disconnect = function (this: AudioNode, ...rest: unknown[]) {
    if (rest[0] instanceof AudioDestinationNode) rest[0] = silenced(rest[0]);
    return disconnect.call(this, ...rest);
  } as typeof AudioNode.prototype.disconnect;
}
(L as unknown as { __labAudio: (ask?: "resume" | "suspend") => Promise<string> }).__labAudio =
  async (ask) => {
    for (const context of contexts) {
      if (ask === "resume") await context.resume();
      if (ask === "suspend") await context.suspend();
    }
    return (
      contexts.map((c) => `${c.state}@${c.currentTime.toFixed(1)}s`).join(" ") +
      (navigator.userActivation?.hasBeenActive ? " (page has had input)" : " (no input yet)")
    );
  };

// The page: the HUD's styles and a fixed-size host (CSS px) for the arena and the HUD.
const [cw, ch] = L.__labSize ?? [1536, 864];
const style = document.createElement("style");
style.textContent = `html,body{margin:0;overflow:hidden;background:#000}canvas{display:block}${duelCss}\n${brCss}`;
document.head.append(style);
document.body.innerHTML = `<div class="duel-game br-game" style="position:fixed;left:0;top:0;right:auto;bottom:auto;width:${cw}px;height:${ch}px"><div class="duel-render-host" id="arena" style="position:absolute;inset:0"></div><div id="hud"></div></div>`;

// The arena asks before the page is left mid-match; a measurement must never be held by it.
const add = EventTarget.prototype.addEventListener;
EventTarget.prototype.addEventListener = function (
  this: EventTarget,
  type: string,
  ...rest: unknown[]
) {
  // (`addEventListener(...)` called bare in a strict module has no `this`: the window's.)
  if ((this === window || this === undefined) && type === "beforeunload") return;
  return (add as (...a: unknown[]) => void).call(this, type, ...rest);
} as typeof add;

let canvas: HTMLCanvasElement | null = null;

/**
 * How smoothly the view moved over drawn frames (vehicle audit, 2026-12-08), on the frames' own
 * timestamps (what the game steps by), so an uneven beat is not counted as shake:
 *
 *  - camDevCm: each frame's camera place against the straight line between the frames either
 *    side of it at its moment (RMS, cm; p99 and the worst): 0 for any glide, however fast, and
 *    millimetres for a car accelerating; a 30 Hz stagger or a snap stands out;
 *  - rotDevDeg: the same for the view's direction (degrees);
 *  - subjPx: the vehicle you are in, on screen (px of a 1080-line picture), against the line
 *    between its places the frames either side: a car that shakes in its chase view;
 *  - camSnaps: frames whose camera was 2 cm or more off that line;
 *  - physMsFrame / physCallsFrame: vehicle and aircraft physics run in a drawn frame (mean);
 *    physSnapMsPerSec and physSimMsPerSec: the same when a snapshot arrived (reconciliation)
 *    and in the in-page match (the server's), ms a second.
 */
function viewStats(
  f: Frame[],
  snap: { ms: number; n: number },
  sim: { ms: number; n: number },
  span: number,
) {
  const v = f.filter((x) => x.view);
  const rms = (a: number[]) =>
    a.length ? +Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length).toFixed(3) : null;
  const top = (a: number[], p: number) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    return +s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(3);
  };
  const cam: number[] = [],
    rot: number[] = [],
    subj: number[] = [],
    speed: number[] = [];
  const screen = (w: number[]) => {
    // The vehicle in the view's own axes: across and up over along, in px of 1080 lines.
    const dx = w[12]! - w[0]!,
      dy = w[13]! - w[1]!,
      dz = w[14]! - w[2]!;
    const along = dx * w[3]! + dy * w[4]! + dz * w[5]!;
    if (!(along > 0.5)) return null;
    const k = 540 / Math.tan(((w[16]! / 2) * Math.PI) / 180);
    return [
      ((dx * w[6]! + dy * w[7]! + dz * w[8]!) / along) * k,
      ((dx * w[9]! + dy * w[10]! + dz * w[11]!) / along) * k,
    ];
  };
  for (let i = 1; i + 1 < v.length; i++) {
    const a = v[i - 1]!,
      b = v[i]!,
      c = v[i + 1]!;
    const span2 = c.t - a.t;
    if (!(span2 > 0) || span2 > 100) continue;
    const k = (b.t - a.t) / span2;
    const A = a.view!,
      B = b.view!,
      C = c.view!;
    const lin = (j: number) => A[j]! + (C[j]! - A[j]!) * k;
    cam.push(Math.hypot(B[0]! - lin(0), B[1]! - lin(1), B[2]! - lin(2)) * 100);
    const fx = lin(3),
      fy = lin(4),
      fz = lin(5);
    const n = Math.hypot(fx, fy, fz) || 1;
    const dot = (B[3]! * fx + B[4]! * fy + B[5]! * fz) / n;
    rot.push((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
    if (Number.isFinite(A[12]) && Number.isFinite(B[12]) && Number.isFinite(C[12])) {
      const sa = screen(A),
        sb = screen(B),
        sc = screen(C);
      if (sa && sb && sc)
        subj.push(
          Math.hypot(
            sb[0]! - (sa[0]! + (sc[0]! - sa[0]!) * k),
            sb[1]! - (sa[1]! + (sc[1]! - sa[1]!) * k),
          ),
        );
      const dt = (b.t - a.t) / 1000;
      if (dt > 0) speed.push(Math.hypot(B[12]! - A[12]!, B[14]! - A[14]!) / dt);
    }
  }
  if (!cam.length) return {};
  const physMs = f.reduce((s, x) => s + x.physMs, 0),
    physN = f.reduce((s, x) => s + x.physN, 0);
  return {
    camDevCm: rms(cam),
    camDevP99: top(cam, 0.99),
    camDevMax: top(cam, 1),
    camSnaps: cam.filter((x) => x >= 2).length,
    rotDevDeg: rms(rot),
    rotDevMax: top(rot, 1),
    ...(subj.length ? { subjPx: rms(subj), subjPxMax: top(subj, 1) } : {}),
    ...(speed.length ? { vehSpeed: top(speed, 0.5) } : {}),
    physMsFrame: f.length ? +(physMs / f.length).toFixed(4) : null,
    physCallsFrame: f.length ? +(physN / f.length).toFixed(2) : null,
    physSnapMsPerSec: span ? +((snap.ms * 1000) / span).toFixed(3) : null,
    physSimMsPerSec: span ? +((sim.ms * 1000) / span).toFixed(3) : null,
  };
}

/** One frame as a stall-log row (see `Recorder.stalls`). */
function stallRow(f: Frame, gap: number): unknown[] {
  const parts = Object.entries(f.parts ?? {})
    .filter(([, ms]) => ms >= 1)
    .sort((a, b) => b[1] - a[1])
    .map(([k, ms]) => `${k}:${ms.toFixed(1)}`)
    .join(" ");
  return [
    +((f.t - L.__labT0) / 1000).toFixed(2),
    +gap.toFixed(1),
    +f.cb.toFixed(1),
    +f.render.toFixed(1),
    f.calls,
    +(f.up / 1048576).toFixed(2),
    +(f.tex / 1048576).toFixed(2),
    f.links,
    f.prog,
    +f.rp[0]!.toFixed(1),
    +f.rp[1]!.toFixed(1),
    +f.rp[6]!.toFixed(1),
    +f.tick.toFixed(1),
    parts,
    f.ev ? f.ev.slice(0, 8).join(" ") : "",
    // The heap as the frame began (MB): a drop from one frame to the next is a collection.
    Math.round(f.heap),
    // The arena's stretches of 1 ms or more (`__labMark`), longest first.
    Object.entries(f.secs ?? {})
      .filter(([, ms]) => ms >= 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, ms]) => `${k}:${ms.toFixed(1)}`)
      .join(" "),
    // (With `__labGlt`: the GL calls the frame spent longest in, ms and calls.)
    f.glt
      ? Object.entries(f.glt)
          .filter(([, v]) => v[0] >= 1)
          .sort((a, b) => b[1][0] - a[1][0])
          .slice(0, 4)
          .map(([k, v]) => `${k}:${v[0].toFixed(1)}/${v[1]}`)
          .join(" ")
      : "",
  ];
}

class Recorder {
  on = false;
  frames: Frame[] = [];
  gpu: number[] = [];
  /** When each GPU timer result was read (ms, performance.now): for series by time. */
  gpuAt: number[] = [];
  long: number[] = [];
  heap: number[] = [];
  private cur: Frame | null = null;
  private tickAcc = 0;
  private calls = 0;
  private tris = 0;
  private multi = 0;
  /** The census of the frame being drawn (null: not asked for). */
  gl: Record<string, number> | null = null;
  /** Every frame ever drawn (frame count and the last stamp), for liveness checks. */
  total = 0;
  last = 0;
  /** React's commits of the HUD while measuring (ms each; the profiling build only). */
  react: number[] = [];
  /** Inside a frame's requestAnimationFrame callbacks (vehicle physics is counted to it). */
  inFrame = false;
  /**
   * Vehicle and aircraft physics outside the frames (vehicle audit, 2026-12-08): the client's
   * reconciliation when a snapshot arrives, and the in-page match's own step (the server's).
   */
  physSnap = { ms: 0, n: 0 };
  physSim = { ms: 0, n: 0 };
  start() {
    this.frames = [];
    this.gpu = [];
    this.gpuAt = [];
    this.long = [];
    this.heap = [];
    this.react = [];
    this.physSnap = { ms: 0, n: 0 };
    this.physSim = { ms: 0, n: 0 };
    this.on = true;
  }
  /** One part of three's `render` (build.mjs: 0 matrices … 6 draws; 7 render-list items). */
  rpart(k: number, v: number) {
    const c = this.cur;
    if (c) c.rp[k]! += v;
  }
  progSwitch() {
    if (this.cur) this.cur.prog++;
  }
  /** The last `__labMark` of this frame (ms), and where the arena's frame began. */
  markAt: number | null = null;
  /** `__labMark`: the stretch of the arena's frame since the mark before ends here. */
  mark(k: string) {
    const c = this.cur;
    if (!c) return;
    const now = performance.now();
    if (this.markAt !== null && k !== "<") {
      const secs = (c.secs ??= {});
      secs[k] = (secs[k] ?? 0) + now - this.markAt;
    }
    this.markAt = now;
  }
  /** Something that happened in this frame (`__labEv`), for the stall log. */
  event(name: string) {
    const c = this.cur;
    if (!c) return;
    (c.ev ??= []).push(name);
  }
  /** One GL call (`__labGlt`), `ms` long. */
  glCall(name: string, ms: number) {
    const g = this.cur?.glt;
    if (!g) return;
    const e = (g[name] ??= [0, 0]);
    e[0] += ms;
    e[1]++;
  }
  /** One timed part of the frame (build.mjs `__labPart`), `ms` long. */
  part(name: string, ms: number) {
    if (!this.cur) return;
    const p = (this.cur.parts ??= {});
    p[name] = (p[name] ?? 0) + ms;
  }
  /** One call of stepVehicle or stepAircraft (build.mjs wraps them), `ms` long. */
  phys(ms: number) {
    if (!this.on) return;
    if ((L as { __labInSim?: boolean }).__labInSim) {
      this.physSim.ms += ms;
      this.physSim.n++;
    } else if (this.inFrame && this.cur) {
      this.cur.physMs += ms;
      this.cur.physN++;
    } else {
      this.physSnap.ms += ms;
      this.physSnap.n++;
    }
  }
  /** The view as the frame left it (see Frame.view): the arena's camera and your vehicle. */
  view(f: Frame) {
    if (!this.on) return;
    const page = L as {
      __labCamera?: { matrixWorld: { elements: number[] }; fov: number };
      __labCarPose?: { x: number; y: number; z: number; yaw: number } | null;
      __labPlanePose?: { x: number; y: number; z: number } | null;
    };
    const cam = page.__labCamera;
    if (!cam) return;
    const e = cam.matrixWorld.elements;
    const car = page.__labCarPose ?? null,
      plane = page.__labPlanePose ?? null;
    const v = car ?? plane;
    f.view = [
      e[12]!,
      e[13]!,
      e[14]!,
      -e[8]!,
      -e[9]!,
      -e[10]!,
      e[0]!,
      e[1]!,
      e[2]!,
      e[4]!,
      e[5]!,
      e[6]!,
      v ? v.x : NaN,
      v ? v.y : NaN,
      v ? v.z : NaN,
      car ? car.yaw : NaN,
      cam.fov,
    ];
  }
  reactCommit(ms: number) {
    if (this.on) this.react.push(ms);
  }
  /** The last 20 frames as stall-log rows (kept always, measured or not). */
  private ring: unknown[][] = [];
  /**
   * Frames followed by a gap over 50 ms (final rendering audit, 2026-12-08), each with the 20
   * frames before it and the 5 after: [s since the lab began, gap to the next frame, script,
   * of it three's render, draws, MB sent, of it texture MB, programs linked, program switches,
   * render: matrices ms, scene walk ms, draws ms, the in-page match's step ms, the island's
   * parts over 1 ms, the frame's events].
   */
  stalls: Array<{ at: number; gap: number; measuring: boolean; rows: unknown[][] }> = [];
  private openStalls: Array<{ rows: unknown[][]; more: number }> = [];
  frameStart(t: number) {
    if (this.cur && this.cur.t === t) return this.cur;
    const prev = this.cur;
    if (prev) {
      const gap = t - prev.t;
      const row = stallRow(prev, gap);
      for (const o of this.openStalls) {
        o.rows.push(row);
        o.more--;
      }
      this.openStalls = this.openStalls.filter((o) => o.more > 0);
      this.ring.push(row);
      if (this.ring.length > 20) this.ring.shift();
      if (gap > 50 && gap < 3000 && this.stalls.length < 100) {
        const e = {
          at: +((prev.t - L.__labT0) / 1000).toFixed(1),
          gap: Math.round(gap),
          measuring: this.on,
          rows: [...this.ring],
        };
        this.stalls.push(e);
        this.openStalls.push({ rows: e.rows, more: 5 });
      }
    }
    if (this.cur && this.on) this.frames.push(this.cur);
    canvas ??= document.querySelector("#arena canvas");
    this.cur = {
      t,
      cb: 0,
      calls: 0,
      tick: this.tickAcc,
      width: canvas?.width ?? 0,
      tris: 0,
      multi: 0,
      gl: census ? (this.gl = {}) : null,
      up: 0,
      tex: 0,
      links: 0,
      render: 0,
      view: null,
      physMs: 0,
      physN: 0,
      parts: null,
      glt: glt ? {} : null,
      rp: [0, 0, 0, 0, 0, 0, 0, 0],
      prog: 0,
      ev: null,
      secs: null,
      heap:
        ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? NaN) / 1048576,
    };
    this.markAt = null;
    this.tickAcc = 0;
    this.calls = 0;
    this.tris = 0;
    this.multi = 0;
    this.total++;
    this.last = t;
    return this.cur;
  }
  draw(tris: number, sub = 0) {
    this.calls++;
    this.tris += tris;
    this.multi += sub;
    if (this.cur) {
      this.cur.calls = this.calls;
      this.cur.tris = this.tris;
      this.cur.multi = this.multi;
    }
  }
  tick(ms: number) {
    this.tickAcc += ms;
  }
  /** Bytes sent up in the frame being drawn (`tex`: a texture's). */
  sent(bytes: number, tex: boolean) {
    if (!this.cur) return;
    this.cur.up += bytes;
    if (tex) this.cur.tex += bytes;
  }
  linked() {
    if (this.cur) this.cur.links++;
  }
  rendered(ms: number) {
    if (this.cur) this.cur.render += ms;
  }
  gpuResult(ms: number) {
    if (!this.on) return;
    this.gpu.push(ms);
    this.gpuAt.push(performance.now());
  }
  longTask(ms: number) {
    if (this.on) this.long.push(ms);
  }
  sampleHeap() {
    const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (this.on && m) this.heap.push(m.usedJSHeapSize / 1048576);
  }
  stop() {
    this.on = false;
    // Frames drawn: with frame pacing (frame-pacer.ts) the client leaves animation frames
    // out, and those are not frames a player sees.
    const f = this.frames.slice(1).filter((x) => x.calls > 0);
    const iv: number[] = [];
    for (let i = 1; i < f.length; i++) iv.push(f[i]!.t - f[i - 1]!.t);
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    const pct = (a: number[], p: number) => {
      if (!a.length) return null;
      const s = sorted(a);
      return +s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(2);
    };
    /** "1 % low": the frame rate of the worst 1 % of frames (their mean interval). */
    const low = (p: number) => {
      if (!iv.length) return null;
      const s = sorted(iv).reverse();
      const n = Math.max(1, Math.round(s.length * p));
      const mean = s.slice(0, n).reduce((a, b) => a + b, 0) / n;
      return +(1000 / mean).toFixed(1);
    };
    const span = f.length > 1 ? f[f.length - 1]!.t - f[0]!.t : 0;
    const cb = f.map((x) => x.cb),
      calls = f.map((x) => x.calls),
      tick = f.reduce((a, x) => a + x.tick, 0);
    // The census: the median count of each kind of GL call per drawn frame.
    const kinds = new Set<string>();
    for (const x of f) for (const k in x.gl ?? {}) kinds.add(k);
    const gl = Object.fromEntries(
      [...kinds].sort().map((k) => [
        k,
        pct(
          f.map((x) => x.gl?.[k] ?? 0),
          0.5,
        ),
      ]),
    );
    // How even the frames are: the spread of the intervals, and the share of frames whose
    // interval differs from the one before by more than 25 % (frame pacing).
    const meanIv = iv.length ? iv.reduce((a, b) => a + b, 0) / iv.length : 0;
    const sd = iv.length
      ? Math.sqrt(iv.reduce((a, b) => a + (b - meanIv) * (b - meanIv), 0) / iv.length)
      : 0;
    let uneven = 0;
    for (let i = 1; i < iv.length; i++)
      if (Math.abs(iv[i]! - iv[i - 1]!) > 0.25 * Math.max(iv[i]!, iv[i - 1]!)) uneven++;
    // The longest gaps between frames and what the page did in each: [gap, the client's own
    // script, the in-page match's step] in ms. A gap with little of either was not the page's
    // script (a collection, the GPU process, the compositor).
    const spikes = f
      .map((x, i) =>
        i ? [+(x.t - f[i - 1]!.t).toFixed(0), +f[i - 1]!.cb.toFixed(0), +x.tick.toFixed(0)] : [0],
      )
      .filter((x) => x[0]! > 40)
      .sort((a, b) => b[0]! - a[0]!)
      .slice(0, 4);
    // The frames with the most script, and what each sent up to the GPU: [script ms, the gap
    // to the next frame (ms), MB sent, of it texture MB, programs linked]. And the frames'
    // script against what they sent: the median script of frames that sent over 1 MB, and of
    // those that sent none.
    const mb = (b: number) => +(b / 1048576).toFixed(2);
    const worst = f
      .map((x, i) => [
        +x.cb.toFixed(1),
        i + 1 < f.length ? +(f[i + 1]!.t - x.t).toFixed(0) : 0,
        mb(x.up),
        mb(x.tex),
        x.links,
      ])
      .sort((a, b) => b[0]! - a[0]!)
      .slice(0, 8);
    const heavy = f.filter((x) => x.up > 1048576),
      none = f.filter((x) => x.up === 0);
    const sentMB = mb(f.reduce((a, x) => a + x.up, 0)),
      texMB = mb(f.reduce((a, x) => a + x.tex, 0));
    const views = viewStats(f, this.physSnap, this.physSim, span);
    // The slowest frames' script by part (vehicle audit, 2026-12-08): [script, render, the
    // rest, the gap after it, then the island's parts over 2 ms as name:ms].
    const spikeFrames = f
      .map((x, i) => ({ x, gap: i + 1 < f.length ? f[i + 1]!.t - x.t : 0 }))
      .sort((a, b) => b.x.cb - a.x.cb)
      .slice(0, 5)
      .map(({ x, gap }) => [
        +x.cb.toFixed(1),
        +x.render.toFixed(1),
        +(x.cb - x.render).toFixed(1),
        +gap.toFixed(0),
        ...Object.entries(x.parts ?? {})
          .filter(([, ms]) => ms >= 2)
          .sort((a, b) => b[1] - a[1])
          .map(([k, ms]) => `${k}:${ms.toFixed(1)}`),
        // (`__labGlt`: the GL calls' own time in the frame, then the calls over 1 ms, and how
        // many vertex arrays, buffers and textures it made.)
        ...(x.glt
          ? [
              `gl:${Object.values(x.glt)
                .reduce((a, e) => a + e[0], 0)
                .toFixed(1)}`,
              ...Object.entries(x.glt)
                .filter(([, e]) => e[0] >= 1)
                .sort((a, b) => b[1][0] - a[1][0])
                .slice(0, 5)
                .map(([k, e]) => `${k}:${e[0].toFixed(1)}/${e[1]}`),
              ...["createVertexArray", "createBuffer", "createTexture"]
                .filter((k) => x.glt![k])
                .map((k) => `${k}#${x.glt![k]![1]}`),
            ]
          : []),
      ]);
    const partNames = new Set<string>();
    for (const x of f) for (const k in x.parts ?? {}) partNames.add(k);
    const partsMs = Object.fromEntries(
      [...partNames].map((k) => [
        k,
        +(f.reduce((a, x) => a + (x.parts?.[k] ?? 0), 0) / Math.max(1, f.length)).toFixed(3),
      ]),
    );
    // Three's render by part, ms a frame (build.mjs): what the draws' submission is made of.
    const RP = ["matrices", "walk", "sort", "shadows", "transmission", "background", "draws"];
    const nf = Math.max(1, f.length);
    const renderParts = Object.fromEntries([
      ...RP.map((k, i) => [k, +(f.reduce((a, x) => a + x.rp[i]!, 0) / nf).toFixed(3)]),
      ["items", Math.round(f.reduce((a, x) => a + x.rp[7]!, 0) / nf)],
    ]);
    const programSwitches = Math.round(f.reduce((a, x) => a + x.prog, 0) / nf);
    return {
      ...views,
      spikeFrames,
      renderParts,
      programSwitches,
      ...(partNames.size ? { partsMs } : {}),
      frames: f.length,
      seconds: +(span / 1000).toFixed(1),
      fps: span ? +(((f.length - 1) * 1000) / span).toFixed(1) : null,
      medianMs: pct(iv, 0.5),
      p95Ms: pct(iv, 0.95),
      p99Ms: pct(iv, 0.99),
      maxMs: pct(iv, 1),
      low1: low(0.01),
      low01: low(0.001),
      over33: iv.filter((x) => x > 33.4).length,
      over50: iv.filter((x) => x > 50).length,
      over100: iv.filter((x) => x > 100).length,
      // Frames that lasted more than one refresh (of the fastest tenth's interval).
      over1Refresh: iv.length
        ? +(iv.filter((x) => x > 1.5 * (pct(iv, 0.1) ?? 0)).length / iv.length).toFixed(2)
        : null,
      scriptMs: pct(cb, 0.5),
      scriptP95: pct(cb, 0.95),
      scriptP99: pct(cb, 0.99),
      // The script's two halves (final audit, 2026-12-07): submitting the frame to three.js,
      // and everything before it. (0 and the whole of it until `timeRenders` has been called.)
      renderMs: pct(
        f.map((x) => x.render),
        0.5,
      ),
      updateMs: pct(
        f.map((x) => x.cb - x.render),
        0.5,
      ),
      updateP99: pct(
        f.map((x) => x.cb - x.render),
        0.99,
      ),
      gpuMs: pct(this.gpu, 0.5),
      gpuP95: pct(this.gpu, 0.95),
      gpuMax: pct(this.gpu, 1),
      drawCalls: pct(calls, 0.5),
      drawCallsMax: pct(calls, 1),
      mtris: +(
        (pct(
          f.map((x) => x.tris),
          0.5,
        ) ?? 0) / 1e6
      ).toFixed(2),
      multiDraws: pct(
        f.map((x) => x.multi),
        0.5,
      ),
      sdMs: +sd.toFixed(2),
      ...(spikes.length ? { spikes } : {}),
      worst,
      sent: {
        MB: sentMB,
        texMB,
        links: f.reduce((a, x) => a + x.links, 0),
        framesOver1MB: heavy.length,
        scriptOver1MB: pct(
          heavy.map((x) => x.cb),
          0.5,
        ),
        scriptNone: pct(
          none.map((x) => x.cb),
          0.5,
        ),
      },
      uneven: iv.length > 1 ? +(uneven / (iv.length - 1)).toFixed(2) : null,
      ...(kinds.size ? { gl } : {}),
      serverMsPerSec: span ? +((tick * 1000) / span).toFixed(1) : null,
      // The frame rate with the in-page match's step taken out of the page's time (in a real
      // match it runs on the server): meaningful with the "fence" clock, where frames run back
      // to back; with the display clock the screen's pacing caps it anyway.
      fpsWithoutServer: span > tick ? +(((f.length - 1) * 1000) / (span - tick)).toFixed(1) : null,
      longTasks: this.long.length,
      longTaskMs: +this.long.reduce((a, b) => a + b, 0).toFixed(0),
      longTaskMax: this.long.length ? +Math.max(...this.long).toFixed(0) : 0,
      // The drawing buffer's width over the frames (the adaptive resolution at work).
      widths: Object.fromEntries(
        [
          ...f.reduce(
            (m, x) => m.set(x.width, (m.get(x.width) ?? 0) + 1),
            new Map<number, number>(),
          ),
        ]
          .sort((a, b) => b[0] - a[0])
          .map(([w, n]) => [w, +(n / Math.max(1, f.length)).toFixed(2)]),
      ),
      heapMinMB: this.heap.length ? +Math.min(...this.heap).toFixed(0) : null,
      heapMaxMB: this.heap.length ? +Math.max(...this.heap).toFixed(0) : null,
      // The collections as the heap shows them from frame to frame (memory and garbage
      // collection audit, 2026-12-09): every drop of 16 MB or more between one frame's start
      // and the next ([s into the leg, MB collected, the frame's ms]; a major collection, or a
      // large minor one), and how fast the heap grew between them (MB a second: what survived
      // the minor collections, the old generation's growth).
      ...(() => {
        const all = this.frames.filter((x) => Number.isFinite(x.heap));
        const drops: number[][] = [];
        let grew = 0;
        for (let i = 1; i < all.length; i++) {
          const d = all[i]!.heap - all[i - 1]!.heap;
          if (d > 0) grew += d;
          else if (d <= -16)
            drops.push([
              +((all[i - 1]!.t - (all[0]?.t ?? 0)) / 1000).toFixed(1),
              +-d.toFixed(0),
              +(all[i]!.t - all[i - 1]!.t).toFixed(1),
            ]);
        }
        const s = all.length > 1 ? (all[all.length - 1]!.t - all[0]!.t) / 1000 : 0;
        return {
          heapDrops: drops,
          heapGrowthMBs: s > 0 ? +(grew / s).toFixed(1) : null,
        };
      })(),
      // The HUD's React renders (LAB_REACT=1 builds only): commits a second, their time in ms
      // a second of play, and the longest.
      ...(this.react.length || (L as { __labReactOn?: boolean }).__labReactOn
        ? {
            reactCommits: span > 0 ? +((this.react.length * 1000) / span).toFixed(1) : null,
            reactMsPerSec:
              span > 0 ? +((this.react.reduce((a, b) => a + b, 0) * 1000) / span).toFixed(2) : null,
            reactMaxMs: this.react.length ? +Math.max(...this.react).toFixed(2) : 0,
          }
        : {}),
    };
  }
}
const rec = new Recorder();
L.__labRec = rec;
/**
 * Time every `renderer.render` of the arena's renderer into the frame being drawn (three makes
 * `render` on each renderer, not on a prototype: wrapped where the arena's own is known).
 */
(L as unknown as { __labTimeRenders: unknown }).__labTimeRenders = (renderer: {
  render: (...a: unknown[]) => unknown;
}) => {
  const render = renderer.render;
  renderer.render = function (this: unknown, ...a: unknown[]) {
    const s = performance.now();
    try {
      return render.apply(this, a);
    } finally {
      rec.rendered(performance.now() - s);
    }
  };
};
// (React's <Profiler onRender> in a LAB_REACT=1 build: build.mjs wraps the HUD in one.)
(L as unknown as { __labReact: unknown }).__labReact = (
  _id: string,
  _phase: string,
  actualDuration: number,
) => rec.reactCommit(actualDuration);

/**
 * The frame clock. "display" (default): the browser's requestAnimationFrame, paced by the
 * screen (vsync). "fence": frames as fast as the machine runs them, with at most two frames'
 * GPU work in flight (a WebGL fence per frame), as an uncapped, vsync-off game loop would be.
 * Used where the browser has no display to pace frames by (screen off: Chrome then runs
 * requestAnimationFrame at 1 Hz) and to measure uncapped frame rates. The frame's own work is
 * identical; only when the next one starts differs. Presenting to the screen is not included.
 */
type Clock = "display" | "fence";
const clock: Clock = (globalThis as { __labClock?: Clock }).__labClock ?? "display";
// The "fence" clock runs frames back to back, not on the screen's refreshes: there is no beat
// to keep, and the frame pacer (frame-pacer.ts) only watches.
if (clock === "fence") FramePacer.prototype.due = () => true;
// On the display's clock: `__labPacer` is the client's own pacer, for reading what it has
// learnt and for holding it on a beat (which beats a place keeps, measured one at a time).
else {
  const due = FramePacer.prototype.due;
  FramePacer.prototype.due = function (this: FramePacer, now: number, adapt?: boolean) {
    (globalThis as { __labPacer?: FramePacer }).__labPacer = this;
    return due.call(this, now, adapt);
  };
}
// `__labMotion = false`: the pacer is never told that you drive or fly (`setMotion`, tried in
// the vehicle audit 2026-12-08 and not kept: see frame-pacer.ts `jumpy`), for measuring the
// same bundle with and without it. (Without the mode in the client it changes nothing.)
if ((globalThis as { __labMotion?: boolean }).__labMotion === false)
  (FramePacer.prototype as unknown as { setMotion(on: boolean): void }).setMotion = () => {};
const browserRaf = window.requestAnimationFrame.bind(window);
let queued = new Map<number, FrameRequestCallback>();
let nextId = 1;
const fences: WebGLSync[] = [];
let gl2: WebGL2RenderingContext | null = null;
const channel = new MessageChannel();
let scheduled = false;
const kick = () => {
  if (scheduled) return;
  scheduled = true;
  channel.port2.postMessage(0);
};
channel.port1.onmessage = () => {
  scheduled = false;
  if (!queued.size) return;
  gl2 ??=
    (document.querySelector("#arena canvas") as HTMLCanvasElement | null)?.getContext("webgl2") ??
    null;
  // Two frames in flight at most: wait (without blocking the page) for the older one's GPU work.
  if (gl2 && fences.length >= 2) {
    const f = fences[0]!;
    const st = gl2.clientWaitSync(f, 0, 0);
    if (st !== gl2.ALREADY_SIGNALED && st !== gl2.CONDITION_SATISFIED && !gl2.isContextLost()) {
      setTimeout(kick, 0);
      return;
    }
    gl2.deleteSync(f);
    fences.shift();
  }
  const run = queued;
  queued = new Map();
  const t = performance.now();
  for (const cb of run.values()) cb(t);
  if (gl2 && !gl2.isContextLost()) {
    const f = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (f) fences.push(f);
    gl2.flush();
  }
};
const raf =
  clock === "fence"
    ? (cb: FrameRequestCallback) => {
        const id = nextId++;
        queued.set(id, cb);
        kick();
        return id;
      }
    : browserRaf;
if (clock === "fence") window.cancelAnimationFrame = (id: number) => void queued.delete(id);
window.requestAnimationFrame = (cb: FrameRequestCallback) =>
  raf((t) => {
    const frame = rec.frameStart(t);
    const s = performance.now();
    rec.inFrame = true;
    try {
      cb(t);
    } finally {
      rec.inFrame = false;
      frame.cb += performance.now() - s;
      // (What ran after the arena's last mark: the rest of its frame, and other callbacks.)
      if (rec.markAt !== null) rec.mark("tail");
      rec.view(frame);
    }
  });
(L as unknown as { __labMark: (k: string) => void }).__labMark = (k) => rec.mark(k);
// Vehicle and aircraft physics (build.mjs wraps stepVehicle and stepAircraft): its time, by
// whether a frame, a snapshot or the in-page match ran it.
(L as unknown as { __labPhys: (ms: number) => void }).__labPhys = (ms) => rec.phys(ms);
(L as unknown as { __labPart: (name: string, ms: number) => void }).__labPart = (name, ms) =>
  rec.part(name, ms);
// The in-page match steps on a 33 ms interval (client-sim entry.ts): time it apart.
const si = window.setInterval.bind(window);
window.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
  si(
    typeof fn === "function"
      ? () => {
          const s = performance.now();
          try {
            (fn as (...a: unknown[]) => void)(...args);
          } finally {
            if (ms !== undefined && ms > 30 && ms < 40) rec.tick(performance.now() - s);
          }
        }
      : fn,
    ms,
  )) as typeof window.setInterval;

const proto = WebGL2RenderingContext.prototype;
const census = (globalThis as { __labCensus?: boolean }).__labCensus === true;
/** Every GL call timed (off by default: it wraps every call, a little over a millisecond a frame). */
const glt = (globalThis as { __labGlt?: boolean }).__labGlt === true;
/** Triangles of a draw of `count` vertices in `mode` (points and lines: none). */
const trisOf = (mode: number, count: number) =>
  mode === 4 ? count / 3 : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0;
{
  type Fn = (...a: number[]) => void;
  const wrap = (name: string, tris: (a: number[]) => number) => {
    const orig = (proto as unknown as Record<string, Fn>)[name]!;
    (proto as unknown as Record<string, Fn>)[name] = function (this: unknown, ...a: number[]) {
      rec.draw(tris(a));
      return orig.apply(this, a);
    };
  };
  wrap("drawElements", (a) => trisOf(a[0]!, a[1]!));
  wrap("drawArrays", (a) => trisOf(a[0]!, a[2]!));
  wrap("drawElementsInstanced", (a) => trisOf(a[0]!, a[1]!) * a[4]!);
  wrap("drawArraysInstanced", (a) => trisOf(a[0]!, a[2]!) * a[3]!);
  wrap("drawRangeElements", (a) => trisOf(a[0]!, a[3]!));
}
// Multi-draw (three.js BatchedMesh): one call here, one driver draw per item on Windows.
// Counted apart (`multiDraws`), so `drawCalls` stays what the earlier audits counted.
const getExt = proto.getExtension;
const wrappedExt = new WeakSet<object>();
proto.getExtension = function (this: WebGL2RenderingContext, name: string) {
  const ext = getExt.call(this, name) as Record<string, unknown> | null;
  if (ext && name === "WEBGL_multi_draw" && !wrappedExt.has(ext)) {
    wrappedExt.add(ext);
    type Multi = (...a: unknown[]) => void;
    const sum = (list: ArrayLike<number>, at: number, n: number) => {
      let total = 0;
      for (let i = 0; i < n; i++) total += list[at + i]!;
      return total;
    };
    const me = ext.multiDrawElementsWEBGL as Multi | undefined;
    if (me)
      ext.multiDrawElementsWEBGL = function (this: unknown, ...a: unknown[]) {
        const n = a[6] as number;
        rec.draw(trisOf(a[0] as number, sum(a[1] as ArrayLike<number>, a[2] as number, n)), n);
        return me.apply(this, a);
      };
    const mei = ext.multiDrawElementsInstancedWEBGL as Multi | undefined;
    if (mei)
      ext.multiDrawElementsInstancedWEBGL = function (this: unknown, ...a: unknown[]) {
        const counts = a[1] as ArrayLike<number>,
          at = a[2] as number,
          inst = a[6] as ArrayLike<number>,
          instAt = a[7] as number,
          n = a[8] as number;
        let v = 0;
        for (let i = 0; i < n; i++) v += counts[at + i]! * inst[instAt + i]!;
        rec.draw(trisOf(a[0] as number, v), n);
        return mei.apply(this, a);
      };
    const ma = ext.multiDrawArraysWEBGL as Multi | undefined;
    if (ma)
      ext.multiDrawArraysWEBGL = function (this: unknown, ...a: unknown[]) {
        const n = a[5] as number;
        rec.draw(trisOf(a[0] as number, sum(a[3] as ArrayLike<number>, a[4] as number, n)), n);
        return ma.apply(this, a);
      };
  }
  return ext;
} as typeof proto.getExtension;

/**
 * The ledger: what the page asked the GPU to hold, from the allocating calls themselves
 * (textures with their mip chains, renderbuffers with their samples, vertex and index
 * buffers), and the shaders compiled. An estimate of graphics memory from the page's side:
 * the driver's own figure cannot be read from a page.
 */
const BPP: Record<number, number> = {
  0x8229: 1, 0x822b: 2, 0x8051: 4, 0x8058: 4, 0x8c41: 4, 0x8c43: 4, 0x8059: 4, 0x8c3a: 4,
  0x822d: 2, 0x822f: 4, 0x881b: 8, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8815: 16, 0x8814: 16,
  0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, 0x1908: 4, 0x1907: 4, 0x1909: 1,
  0x1906: 1, 0x190a: 2, 0x1902: 4, 0x84f9: 4, 0x1903: 1, 0x8d48: 1, 0x8d62: 2,
}; // prettier-ignore
const ledger = {
  tex: new Map<WebGLTexture, number>(),
  /** Each texture's size as allocated ("2048×2048", an array's "1024×1024×12"), for `sizes`. */
  shape: new Map<WebGLTexture, string>(),
  rb: new Map<WebGLRenderbuffer, number>(),
  buf: new Map<WebGLBuffer, number>(),
  boundTex: new Map<number, WebGLTexture | null>(),
  boundBuf: new Map<number, WebGLBuffer | null>(),
  boundRb: null as WebGLRenderbuffer | null,
  shaders: 0,
  programs: 0,
  /** When each program was linked (ms since the page's start): late ones are stalls in play. */
  links: [] as number[],
  uploads: 0,
  uploadBytes: 0,
};
const sumMap = (m: Map<unknown, number>) => {
  let t = 0;
  for (const v of m.values()) t += v;
  return t;
};
(L as unknown as { __labGl: unknown }).__labGl = {
  ledger,
  /** The textures held by size, largest share first: [size, how many, MB]. */
  sizes: (least = 4) => {
    const by = new Map<string, [number, number]>();
    for (const [t, bytes] of ledger.tex) {
      const key = ledger.shape.get(t) ?? "?";
      const e = by.get(key) ?? [0, 0];
      e[0]++;
      e[1] += bytes;
      by.set(key, e);
    }
    return [...by]
      .map(([size, [n, bytes]]) => [size, n, +(bytes / 1048576).toFixed(1)] as const)
      .filter((e) => e[2] >= least)
      .sort((a, b) => b[2] - a[2]);
  },
  totals: () => ({
    textures: ledger.tex.size,
    textureMB: +(sumMap(ledger.tex) / 1048576).toFixed(0),
    renderbuffers: ledger.rb.size,
    renderbufferMB: +(sumMap(ledger.rb) / 1048576).toFixed(0),
    buffers: ledger.buf.size,
    bufferMB: +(sumMap(ledger.buf) / 1048576).toFixed(0),
    shaders: ledger.shaders,
    programs: ledger.programs,
    lastLinkS: ledger.links.length
      ? +((ledger.links[ledger.links.length - 1]! - L.__labT0) / 1000).toFixed(1)
      : null,
    uploads: ledger.uploads,
    uploadMB: +(ledger.uploadBytes / 1048576).toFixed(1),
  }),
};
{
  type Any = (...a: unknown[]) => unknown;
  const P = proto as unknown as Record<string, Any>;
  const before = (name: string, hook: (a: unknown[]) => void) => {
    const orig = P[name]!;
    P[name] = function (this: unknown, ...a: unknown[]) {
      hook(a);
      return orig.apply(this, a);
    };
  };
  const faces = (target: number) => (target === 0x8513 ? 6 : 1);
  const mips = (levels: number) => (levels > 1 ? 4 / 3 : 1);
  const setTex = (target: number, bytes: number, shape?: string) => {
    const t = ledger.boundTex.get(
      target === 0x8513 || (target >= 0x8515 && target <= 0x851a) ? 0x8513 : target,
    );
    if (!t) return;
    ledger.tex.set(t, bytes);
    if (shape) ledger.shape.set(t, shape);
  };
  before(
    "bindTexture",
    (a) => void ledger.boundTex.set(a[0] as number, a[1] as WebGLTexture | null),
  );
  before("bindBuffer", (a) => void ledger.boundBuf.set(a[0] as number, a[1] as WebGLBuffer | null));
  before("bindRenderbuffer", (a) => void (ledger.boundRb = a[1] as WebGLRenderbuffer | null));
  before("texStorage2D", (a) =>
    setTex(
      a[0] as number,
      (a[3] as number) *
        (a[4] as number) *
        (BPP[a[2] as number] ?? 4) *
        mips(a[1] as number) *
        faces(a[0] as number),
      `${a[3]}×${a[4]}${faces(a[0] as number) > 1 ? " cube" : ""}`,
    ),
  );
  before("texStorage3D", (a) =>
    setTex(
      a[0] as number,
      (a[3] as number) *
        (a[4] as number) *
        (a[5] as number) *
        (BPP[a[2] as number] ?? 4) *
        mips(a[1] as number),
      `${a[3]}×${a[4]}×${a[5]}`,
    ),
  );
  before("texImage2D", (a) => {
    const src = a[a.length - 1] as { width?: number; height?: number; videoWidth?: number } | null;
    const w = a.length >= 9 ? (a[3] as number) : (src?.width ?? 0),
      h = a.length >= 9 ? (a[4] as number) : (src?.height ?? 0);
    const target = a[0] as number;
    // (A cube map arrives face by face: six calls on the one texture.)
    const bytes = w * h * (BPP[a[2] as number] ?? 4);
    if (src) rec.sent(bytes, true);
    if (a[1] !== 0) return;
    if (target >= 0x8515 && target <= 0x851a) {
      const t = ledger.boundTex.get(0x8513);
      if (t) ledger.tex.set(t, (target === 0x8515 ? 0 : (ledger.tex.get(t) ?? 0)) + bytes);
    } else setTex(target, bytes, `${w}×${h}`);
  });
  before("texImage3D", (a) => {
    if (a[1] === 0)
      setTex(
        a[0] as number,
        (a[3] as number) * (a[4] as number) * (a[5] as number) * (BPP[a[2] as number] ?? 4),
        `${a[3]}×${a[4]}×${a[5]}`,
      );
  });
  before("compressedTexImage2D", (a) => {
    const t = ledger.boundTex.get(a[0] as number);
    const bytes = (a[6] as ArrayBufferView | undefined)?.byteLength ?? 0;
    rec.sent(bytes, true);
    if (t) ledger.tex.set(t, (a[1] === 0 ? 0 : (ledger.tex.get(t) ?? 0)) + bytes);
  });
  // (Once a texture: its storage may already have been asked for with its mip chain, and a
  // texture written every frame has its mips made again every frame. Counted each time, the
  // high tier's textures read 10 GB after a tour of the island: final audit 2026-12-07.)
  const mipped = new WeakSet<WebGLTexture>();
  before("texStorage2D", (a) => {
    const t = ledger.boundTex.get(a[0] as number);
    if (t && (a[1] as number) > 1) mipped.add(t);
  });
  before("texStorage3D", (a) => {
    const t = ledger.boundTex.get(a[0] as number);
    if (t && (a[1] as number) > 1) mipped.add(t);
  });
  before("generateMipmap", (a) => {
    const t = ledger.boundTex.get(a[0] as number);
    if (!t || !ledger.tex.has(t) || mipped.has(t)) return;
    mipped.add(t);
    ledger.tex.set(t, ledger.tex.get(t)! * (4 / 3));
  });
  before("deleteTexture", (a) => {
    ledger.tex.delete(a[0] as WebGLTexture);
    ledger.shape.delete(a[0] as WebGLTexture);
  });
  before("renderbufferStorage", (a) => {
    if (ledger.boundRb)
      ledger.rb.set(
        ledger.boundRb,
        (a[2] as number) * (a[3] as number) * (BPP[a[1] as number] ?? 4),
      );
  });
  before("renderbufferStorageMultisample", (a) => {
    if (ledger.boundRb)
      ledger.rb.set(
        ledger.boundRb,
        (a[3] as number) *
          (a[4] as number) *
          (BPP[a[2] as number] ?? 4) *
          Math.max(1, a[1] as number),
      );
  });
  before("deleteRenderbuffer", (a) => void ledger.rb.delete(a[0] as WebGLRenderbuffer));
  before("bufferData", (a) => {
    const b = ledger.boundBuf.get(a[0] as number);
    const d = a[1] as number | ArrayBufferView | ArrayBuffer | null;
    if (b) ledger.buf.set(b, typeof d === "number" ? d : (d?.byteLength ?? 0));
    if (d && typeof d !== "number") rec.sent(d.byteLength, false);
  });
  before("deleteBuffer", (a) => void ledger.buf.delete(a[0] as WebGLBuffer));
  before("compileShader", () => void ledger.shaders++);
  before("linkProgram", () => {
    ledger.programs++;
    ledger.links.push(performance.now());
    rec.linked();
  });
  const upload = (bytes: number, tex = false) => {
    ledger.uploads++;
    ledger.uploadBytes += bytes;
    rec.sent(bytes, tex);
  };
  before("texSubImage2D", (a) => {
    const src = a[a.length - 1] as { width?: number; height?: number } | null;
    upload(
      a.length >= 9
        ? (a[4] as number) * (a[5] as number) * 4
        : (src?.width ?? 0) * (src?.height ?? 0) * 4,
      true,
    );
  });
  before("texSubImage3D", (a) =>
    upload((a[5] as number) * (a[6] as number) * (a[7] as number) * 4, true),
  );
  before("bufferSubData", (a) => {
    const d = a[2] as (ArrayBufferView & { BYTES_PER_ELEMENT?: number }) | undefined;
    // (With a length, only that many elements of the view go up.)
    upload(
      a.length >= 5 && a[4] ? (a[4] as number) * (d?.BYTES_PER_ELEMENT ?? 1) : (d?.byteLength ?? 0),
    );
  });

  // The census (`__labCensus`, off by default: it wraps the hot calls): GL calls per frame.
  if (census) {
    const count = (label: string, names: string[]) => {
      for (const name of names) {
        if (typeof P[name] !== "function") continue;
        before(name, () => {
          const g = rec.gl;
          if (g) g[label] = (g[label] ?? 0) + 1;
        });
      }
    };
    count("useProgram", ["useProgram"]);
    count("bindTexture", ["bindTexture"]);
    count("activeTexture", ["activeTexture"]);
    count("bindVertexArray", ["bindVertexArray"]);
    count("bindFramebuffer", ["bindFramebuffer"]);
    count("bindBuffer", ["bindBuffer", "bindBufferBase", "bindBufferRange"]);
    count(
      "uniform",
      Object.getOwnPropertyNames(proto).filter((n) => /^uniform(?!Block)/.test(n)),
    );
    count("bufferSubData", ["bufferSubData", "bufferData"]);
    count("texSubImage", ["texSubImage2D", "texSubImage3D", "texImage2D", "texImage3D"]);
    count("state", ["enable", "disable", "blendFunc", "blendFuncSeparate", "blendEquation",
      "blendEquationSeparate", "depthFunc", "depthMask", "colorMask", "cullFace", "frontFace",
      "stencilFunc", "stencilOp", "stencilMask", "polygonOffset", "scissor", "viewport"]); // prettier-ignore
    count("clear", ["clear", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "clearBufferfi"]);
    count("blit", ["blitFramebuffer", "invalidateFramebuffer", "copyTexSubImage2D"]);
    count("sync", ["getError", "readPixels", "getParameter", "finish", "clientWaitSync",
      "getSyncParameter", "getBufferSubData", "checkFramebufferStatus"]); // prettier-ignore
    count("query", ["beginQuery", "endQuery", "getQueryParameter"]);
  }
  // Every call timed (`__labGlt`, vehicle audit 2026-12-08): what a frame that hitches inside
  // three's render waits on (a call that waits for the GPU process: a program's first use, a
  // buffer or texture the driver has to convert).
  if (glt)
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (name === "constructor" || !d || typeof d.value !== "function") continue;
      const orig = P[name]!;
      P[name] = function (this: unknown, ...a: unknown[]) {
        const t = performance.now();
        try {
          return orig.apply(this, a);
        } finally {
          rec.glCall(name, performance.now() - t);
        }
      };
    }
}
// Program switches per frame (always counted: one increment a call), and the hooks that
// build.mjs puts into three's `render` and the props' stream (final rendering audit).
{
  const up = proto.useProgram;
  proto.useProgram = function (this: WebGL2RenderingContext, p: WebGLProgram | null) {
    rec.progSwitch();
    return up.call(this, p);
  };
}
(L as unknown as { __labRP: (k: number, v: number) => void }).__labRP = (k, v) => rec.rpart(k, v);
(L as unknown as { __labEv: (name: string) => void }).__labEv = (name) => rec.event(name);
const gqp = proto.getQueryParameter;
proto.getQueryParameter = function (this: WebGL2RenderingContext, q: WebGLQuery, pname: GLenum) {
  const v = gqp.call(this, q, pname);
  if (pname === this.QUERY_RESULT && typeof v === "number") rec.gpuResult(v / 1e6);
  return v;
};
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) rec.longTask(e.duration);
  }).observe({ type: "longtask", buffered: false });
} catch {
  // (No long-task timing in this browser.)
}
si(() => rec.sampleHeap(), 500);
// Long animation frames with what ran in them (`__labLoaf`: [ms since the lab began, the
// frame's ms, then per script: its ms, how it was called and the function): which task a long
// gap between frames was. Names are the bundle's own: build with LAB_MINIFY=0 to read them.
try {
  const loaf: unknown[] = [];
  (L as { __labLoaf?: unknown[] }).__labLoaf = loaf;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as Array<
      PerformanceEntry & {
        scripts?: Array<{
          duration: number;
          invokerType: string;
          invoker: string;
          sourceFunctionName: string;
          sourceCharPosition: number;
        }>;
      }
    >) {
      if (e.duration < 100 || loaf.length > 60) continue;
      loaf.push([
        Math.round(e.startTime - L.__labT0),
        Math.round(e.duration),
        ...(e.scripts ?? [])
          .filter((x) => x.duration >= 5)
          .map((x) => [
            Math.round(x.duration),
            x.invokerType,
            x.invoker.slice(0, 40),
            x.sourceFunctionName,
            x.sourceCharPosition,
          ]),
      ]);
    }
  }).observe({ type: "long-animation-frame", buffered: false });
} catch {
  // (An engine without the entry type: no list.)
}

export {};
