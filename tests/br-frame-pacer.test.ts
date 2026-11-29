import { describe, expect, it } from "vitest";
import { FramePacer, PACE } from "@/lib/fps/br/frame-pacer";

/**
 * Frame pacing (owner, Intel UHD, 2026-11-28: the world "shakes" while the camera turns and is
 * still when it is). Measured there: 38–40 fps, but a frame lasted anything from 1 to 14
 * refreshes of the 144 Hz panel and 93–97 % of frames lasted a different time from the one
 * before. The pacer's part is bookkeeping, tested here against a machine that behaves as the
 * browser does: an animation frame is handed out while fewer than two frames are in flight.
 */
type Machine = {
  /** Screen refresh interval (ms). */
  refresh: number;
  /** What a frame costs the slower of the script and the GPU (ms), by the clock (ms). */
  cost: (at: number) => number;
  /** What the GPU timer reports of it (null: no timer). */
  gpu?: (cost: number) => number | null;
  adapt?: (at: number) => boolean;
  /** Animation-frame times as a browser gives them, not exact. */
  jitter?: boolean;
};
function run(pacer: FramePacer, m: Machine, seconds: number, from = 0) {
  /** When each frame in flight is done; the GPU draws them one after the other. */
  const flight: number[] = [];
  let gpuFree = from;
  const drawn: number[] = [];
  const beats: Array<[number, number]> = [];
  const ticks = Math.round((seconds * 1000) / m.refresh);
  for (let i = 0; i < ticks; i++) {
    // (As Chrome hands the times out: rounded to 0.1 ms and a few tenths off either way.)
    const exact = from + i * m.refresh;
    const now = m.jitter ? Math.round((exact + 0.5 * Math.sin(i * 12.9898)) * 10) / 10 : exact;
    // The browser hands out the next animation frame while fewer than two are in flight, and
    // takes them back as done together: unpaced and GPU-bound, frames come in pairs a refresh
    // apart with a long wait between (the Intel UHD in Downtown: 1, 6, 1, 6 refreshes).
    if (flight.length && flight[flight.length - 1]! <= exact) flight.length = 0;
    if (flight.length >= 2) continue;
    if (!pacer.due(now, m.adapt?.(exact) ?? true)) continue;
    const cost = m.cost(exact);
    gpuFree = Math.max(exact, gpuFree) + cost;
    flight.push(gpuFree);
    drawn.push(exact);
    pacer.drawn(now, Math.min(cost, 8), m.gpu ? m.gpu(cost) : cost);
    if (beats.at(-1)?.[1] !== pacer.n) beats.push([exact, pacer.n]);
  }
  /** Refreshes each frame lasted, over the run's last `tail` seconds. */
  const lasted = (tail: number) => {
    const out: number[] = [];
    for (let i = 1; i < drawn.length; i++)
      if (drawn[i]! >= from + (seconds - tail) * 1000)
        out.push(Math.round((drawn[i]! - drawn[i - 1]!) / m.refresh));
    return out;
  };
  const share = (list: number[], k: number) => list.filter((x) => x === k).length / list.length;
  return { drawn, beats, lasted, share, end: from + ticks * m.refresh };
}
const HZ144 = 1000 / 144,
  HZ60 = 1000 / 60;

describe("frame pacing", () => {
  it("leaves a machine that draws every refresh exactly as it was", () => {
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ144, cost: () => 5 }, 20);
    expect(pacer.n).toBe(1);
    expect(r.drawn.length).toBe(Math.round(20000 / HZ144));
    expect(pacer.refresh).toBeCloseTo(HZ144, 3);
  });

  it("gives a GPU-bound machine a steady beat: the Intel UHD on a 144 Hz panel", () => {
    // As measured in Downtown: frames 24 ms apart on average, none of them even.
    const free = run(new FramePacer(false), { refresh: HZ144, cost: () => 24 }, 20);
    const uneven = free.lasted(10);
    expect(new Set(uneven).size).toBeGreaterThan(1);
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ144, cost: () => 24 }, 20);
    expect(pacer.n).toBe(4);
    // Within two seconds, and from then on every frame lasts four refreshes: 36 a second.
    expect(r.beats.find((b) => b[1] === 4)![0]).toBeLessThan(2000);
    const even = r.lasted(10);
    expect(r.share(even, 4)).toBe(1);
    // A few frames a second fewer, not many: at least four fifths of what it made unpaced.
    expect(even.length / uneven.length).toBeGreaterThan(PACE.keep);
    expect(pacer.reason).toContain("every 4 refreshes");
  });

  it("reads the refresh interval from jittered frame times, and keeps the same beat", () => {
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ144, cost: () => 24, jitter: true }, 60);
    expect(Math.abs(pacer.refresh - HZ144)).toBeLessThan(0.15);
    expect(pacer.n).toBe(4);
    expect(Math.max(...r.beats.map((b) => b[1]))).toBe(4);
    expect(r.share(r.lasted(50), 4)).toBeGreaterThan(0.97);
    // One stray short gap does not shorten it either.
    const stray = new FramePacer();
    for (let i = 0; i < 300; i++) stray.due(i * HZ144 + (i === 150 ? 2.5 : 0));
    expect(Math.abs(stray.refresh - HZ144)).toBeLessThan(0.05);
  });

  it("leaves a machine near the screen's rate unpaced: 60 Hz at 40 fps, 144 Hz at 100", () => {
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ60, cost: () => 22 }, 30);
    expect(pacer.n).toBe(1);
    expect(r.beats.every((b) => b[1] === 1)).toBe(true);
    const fast = new FramePacer();
    const f = run(fast, { refresh: HZ144, cost: () => 9 }, 30);
    expect(fast.n).toBe(1);
    expect(f.beats.every((b) => b[1] === 1)).toBe(true);
    // (Under 30 fps on a 60 Hz screen is a steady 30.)
    const slow = new FramePacer();
    const s = run(slow, { refresh: HZ60, cost: () => 30 }, 30);
    expect(slow.n).toBe(2);
    expect(s.share(s.lasted(10), 2)).toBe(1);
  });

  it("takes no beat slower than 29 fps", () => {
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ144, cost: () => 80 }, 30);
    expect(pacer.n * HZ144).toBeLessThanOrEqual(PACE.slowest);
    // (And costs such a machine no frames: every one is drawn as soon as it can be.)
    const free = run(new FramePacer(false), { refresh: HZ144, cost: () => 80 }, 30);
    expect(r.drawn.length).toBeGreaterThanOrEqual(free.drawn.length - 2);
  });

  it("takes a faster beat when the scene gets lighter, and lets go when a beat is not worth it", () => {
    const pacer = new FramePacer();
    // The forest (24 ms), then the plane (12 ms), then a machine-light view (5 ms).
    const cost = (at: number) => (at < 20_000 ? 24 : at < 60_000 ? 12 : 5);
    const r = run(pacer, { refresh: HZ144, cost }, 100);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(19_000)).toBe(4);
    // 12 ms: every second refresh is kept (72 fps, even), every refresh is not.
    expect(at(59_000)).toBe(2);
    expect(at(99_000)).toBe(1);
    expect(r.share(r.lasted(10), 1)).toBe(1);
  });

  it("does not hold a fast machine to a beat it took in a heavy moment", () => {
    // The RTX 2050: a fight at 12.5 ms a frame (80 fps), then 8 ms (script-bound, about 120).
    const pacer = new FramePacer();
    const cost = (at: number) => (at < 15_000 ? 12.5 : 8);
    const r = run(pacer, { refresh: HZ144, cost }, 90);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(14_000)).toBe(2);
    // Let go within a few seconds of the fight's end, and not taken up again.
    expect(at(30_000)).toBe(1);
    expect(r.beats.filter((b) => b[0] > 30_000)).toEqual([]);
    const fps = r.drawn.filter((t) => t > 80_000).length / 10;
    expect(fps).toBeGreaterThan(90);
  });

  it("tries a faster beat that does not hold less and less often", () => {
    // The GPU's timer reads low (it does not see the browser's own work): 17 of the 24 ms.
    const pacer = new FramePacer();
    const r = run(pacer, { refresh: HZ144, cost: () => 24, gpu: () => 17 }, 400);
    const tries = r.beats.filter((b) => b[1] === 3).map((b) => b[0]);
    expect(tries.length).toBeGreaterThan(2);
    expect(tries.length).toBeLessThan(9);
    const gaps = tries.slice(1).map((t, i) => t - tries[i]!);
    for (let i = 1; i < gaps.length; i++)
      expect(gaps[i]!).toBeGreaterThanOrEqual(gaps[i - 1]! * 0.9);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(PACE.holdMax + 10_000);
    // On the beat nearly all the time.
    expect(r.share(r.lasted(380), 4)).toBeGreaterThan(0.93);
    expect(pacer.n).toBe(4);
  });

  it("does not give up a beat for one bad second", () => {
    // A town streaming in: one second of 60 ms frames in a steady 24 ms place.
    const pacer = new FramePacer();
    const cost = (at: number) => (at > 30_000 && at < 31_000 ? 60 : 24);
    const r = run(pacer, { refresh: HZ144, cost }, 60);
    expect(r.beats.filter((b) => b[0] > 5_000)).toEqual([]);
    expect(pacer.n).toBe(4);
    // Two seconds of it is the place, not a hitch: the beat follows, and comes back after.
    const longer = new FramePacer();
    const heavy = (at: number) => (at > 30_000 && at < 50_000 ? 33 : 24);
    const h = run(longer, { refresh: HZ144, cost: heavy }, 120);
    const at = (ms: number) => h.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(29_000)).toBe(4);
    expect(at(40_000)).toBe(5);
    expect(longer.n).toBe(4);
  });

  it("holds a beat the GPU keeps only just, and gives up tries at a faster one", () => {
    // The Intel UHD in the plane: 17 ms a frame unpaced (60 uneven frames a second); paced,
    // the GPU clocks down and a frame takes just under three refreshes. The timer reads low.
    const pacer = new FramePacer();
    let frames = 0;
    const flight: Machine = {
      refresh: HZ144,
      // (Every eighth frame a heavier one: the beat slips there, and only there.)
      cost: () => (pacer.n > 1 ? (frames++ % 8 === 7 ? 26 : 20) : 17),
      gpu: () => 15,
    };
    const r = run(pacer, flight, 300);
    expect(pacer.n).toBe(3);
    expect(Math.max(...r.beats.map((b) => b[1]))).toBe(3);
    const lasted = r.lasted(280);
    // Three refreshes, a fourth now and then (two, and a fifth after, while a faster beat is
    // tried): never the unpaced one-then-four.
    expect(lasted.every((k) => k >= 2 && k <= 5)).toBe(true);
    expect(r.share(lasted, 5)).toBeLessThan(0.01);
    expect(r.share(lasted, 3)).toBeGreaterThan(0.8);
    // (Every 2nd refresh was tried, and less and less often.)
    const tries = r.beats.filter((b) => b[1] === 2).length;
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThan(7);
  });

  it("works without a GPU timer: a try now and then", () => {
    const pacer = new FramePacer();
    const cost = (at: number) => (at < 30_000 ? 24 : 12);
    const r = run(pacer, { refresh: HZ144, cost, gpu: () => null }, 150);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(29_000)).toBe(4);
    expect(pacer.n).toBe(2);
    expect(r.share(r.lasted(10), 2)).toBe(1);
  });

  it("does not learn from loading stalls, a hidden tab, or when switched off", () => {
    const loading = new FramePacer();
    run(loading, { refresh: HZ144, cost: () => 24, adapt: () => false }, 20);
    expect(loading.n).toBe(1);
    const off = new FramePacer(false);
    const r = run(off, { refresh: HZ144, cost: () => 24 }, 20);
    expect(off.n).toBe(1);
    expect(r.drawn.length).toBeGreaterThan(800);
    // A second between animation frames (a hidden tab) is not a frame's time.
    const hidden = new FramePacer();
    for (let i = 0; i < 400; i++) hidden.due(i * HZ144);
    for (let i = 0; i < 200; i++) hidden.due(3000 + i * 1000);
    expect(hidden.n).toBe(1);
    expect(hidden.refresh).toBeCloseTo(HZ144, 3);
    // Switched off in a match: back to every refresh at once.
    const on = new FramePacer();
    run(on, { refresh: HZ144, cost: () => 24 }, 10);
    expect(on.n).toBe(4);
    on.set(false);
    expect(on.n).toBe(1);
    expect(on.due(1e6)).toBe(true);
    expect(on.due(1e6 + HZ144)).toBe(true);
  });
});
