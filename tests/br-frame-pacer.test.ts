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
  /**
   * Frames in flight before the browser holds the next animation frame back (2: frames come
   * in pairs and the GPU-bound machine's frames are uneven, as on 2026-11-28; 1: each frame
   * waits for the one before, and they come evenly, as the Intel UHD's did on 2026-12-01).
   * A function of the beat: late in a session the paced frames came later than their cost.
   */
  inFlight?: number | ((at: number) => number);
  /** The cost when paced, if it differs (by the clock). */
  paced?: (at: number) => number;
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
    const inFlight = typeof m.inFlight === "function" ? m.inFlight(exact) : (m.inFlight ?? 2);
    if (flight.length >= inFlight) continue;
    if (!pacer.due(now, m.adapt?.(exact) ?? true)) continue;
    const cost = pacer.n > 1 && m.paced ? m.paced(exact) : m.cost(exact);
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
    // (Every 2nd refresh is not tried: the 15 ms the timer reads do not fit it. Until
    // 2026-12-01 it was, and given up, less and less often.)
    expect(r.beats.filter((b) => b[1] === 2)).toEqual([]);
  });

  // The four things that kept the Intel UHD on every 4th and 5th refresh where every 3rd
  // holds (2026-12-01; frame-pacer.ts has the measurements).
  it("lets a faster beat settle: the GPU clocks up a moment after it is asked for more", () => {
    // Northstar: 16 ms a frame, 24 ms where the player came from. For the first 0.7 s of
    // a faster beat the GPU still runs at the clock the slower one left it at.
    const pacer = new FramePacer();
    let n = 1,
      fasterAt = -Infinity;
    const machine: Machine = {
      refresh: HZ144,
      cost: (at) => {
        if (pacer.n < n) fasterAt = at;
        n = pacer.n;
        const place = at < 15_000 ? 24 : 16;
        return at - fasterAt < 700 && n > 1 ? place * 1.45 : place;
      },
    };
    const r = run(pacer, machine, 60);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(14_000)).toBe(4);
    // Every 3rd within a few seconds of arriving, and kept: 48 frames a second, not 36.
    expect(at(22_000)).toBe(3);
    expect(r.beats.filter((b) => b[0] > 22_000)).toEqual([]);
    expect(r.share(r.lasted(30), 3)).toBe(1);
  });

  it("judges the place, not its heaviest frame: the GPU's time jitters over the bar", () => {
    // Northstar: 17.5 ms a frame, and one frame in ten at 22 (every 4th refresh is given
    // up as too dear under 20.8 ms a frame, and that had to be 90 frames in a row).
    const pacer = new FramePacer();
    let frames = 0;
    const cost = (at: number) => (at < 15_000 ? 24 : frames++ % 10 === 9 ? 22 : 17.5);
    const r = run(pacer, { refresh: HZ144, cost }, 60);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(14_000)).toBe(4);
    expect(at(25_000)).toBe(3);
    expect(pacer.n).toBe(3);
    expect(r.share(r.lasted(30), 3)).toBeGreaterThan(0.97);
  });

  it("waits after a failed try only in the place it failed in", () => {
    // Millhaven: 24 ms a frame that the timer reads as 17 (a try at every 3rd fails, again
    // and again, and the wait grows to its longest); then a mine tunnel at 10 ms.
    const pacer = new FramePacer();
    const cost = (at: number) => (at < 300_000 ? 24 : 10);
    const r = run(pacer, { refresh: HZ144, cost, gpu: (c) => (c > 20 ? 17 : c) }, 330);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(299_000)).toBe(4);
    const tries = r.beats.filter((b) => b[1] === 3 && b[0] < 300_000).map((b) => b[0]);
    expect(tries.length).toBeGreaterThan(2);
    // (The last try in the town was over a minute before the tunnel: the wait is long by now.)
    expect(300_000 - tries.at(-1)!).toBeGreaterThan(60_000);
    // In the tunnel: every 2nd refresh within ten seconds (72 frames a second), and then
    // let go altogether (10 ms a frame is near the screen's own rate: 100 a second).
    expect(at(310_000)).toBeLessThanOrEqual(2);
    expect(r.drawn.filter((t) => t > 315_000).length / 15).toBeGreaterThan(71);
  });

  it("does not slow a beat the cost fits for a hitch, however long", () => {
    // The forest at 21 ms on every 4th, on a machine whose unpaced frames are uneven; then
    // twenty seconds of a route at speed, where every other frame stalls for 19 ms more than
    // the browser's timers see (streaming in).
    const pacer = new FramePacer();
    let frames = 0;
    const stalls = (ms: number) => (at: number) =>
      at > 30_000 && at < 50_000 && frames++ % 2 ? ms : 21;
    const r = run(pacer, { refresh: HZ144, cost: stalls(40), gpu: () => 21 }, 90);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(29_000)).toBe(4);
    // Kept through the first seconds (4, 5, 4, 5: 32 frames a second, where every 5th is 29).
    // Then the beat is let go (late window after window, the cost fitting: on 2026-12-01 that
    // was the beat's own doing late in a session); unpaced the frames come unevenly, and a
    // beat is taken again within three seconds.
    expect(at(35_000)).toBe(4);
    const unpaced = r.beats.filter((b) => b[0] > 5_000 && b[1] === 1);
    for (const u of unpaced) {
      const next = r.beats.find((b) => b[0] > u[0]);
      expect(next![0] - u[0]).toBeLessThan(3_000);
    }
    const during = r.drawn.filter((t) => t > 31_000 && t <= 49_000).length / 18;
    expect(during).toBeGreaterThan(29.5);
    // And 36 a second again within seconds of the end.
    const after = r.drawn.filter((t) => t > 52_000 && t <= 62_000).length / 10;
    expect(after).toBeGreaterThan(35.5);
    // Stalls so long that the frames come as on every 5th or slower anyway: slowed, since
    // that costs nothing; and every 4th again once it is over, and kept.
    const worse = new FramePacer();
    frames = 0;
    const w = run(worse, { refresh: HZ144, cost: stalls(50), gpu: () => 21 }, 90);
    expect(w.beats.filter((b) => b[0] > 30_000 && b[0] < 40_000)[0]![1]).toBe(5);
    expect(worse.n).toBe(4);
    expect(w.drawn.filter((t) => t > 51_000 && t <= 61_000).length / 10).toBeGreaterThan(35.5);
  });

  it("does not try a beat the frame's cost does not fit", () => {
    // LA Shopping on every 3rd: 14.5 ms a frame, more than every 2nd refresh gives (13.9).
    // Every 3rd leaves fewer than three quarters of the 69 frames that cost would allow, but
    // every 2nd cannot hold: it is not tried (and every 3rd is kept, on time).
    const pacer = new FramePacer();
    const cost = (at: number) => (at < 15_000 ? 24 : 14.5);
    const r = run(pacer, { refresh: HZ144, cost }, 120);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(14_000)).toBe(4);
    expect(at(30_000)).toBe(3);
    expect(r.beats.filter((b) => b[1] === 2)).toEqual([]);
    expect(r.share(r.lasted(80), 3)).toBe(1);
    // Nor one it fits only just: standing in LA Shopping at 13.6 ms, the browser's measure
    // of a frame whose whole cost was more (every 2nd refresh is 13.9).
    const near = new FramePacer();
    const n = run(
      near,
      { refresh: HZ144, cost: (at) => (at < 15_000 ? 24 : 15), gpu: (c) => (c < 20 ? 13.6 : c) },
      120,
    );
    expect(n.beats.filter((b) => b[1] === 2)).toEqual([]);
    expect(near.n).toBe(3);
  });

  it("holds the beat it falls back to after a failed try as any held beat", () => {
    // Every 3rd refresh at 15 ms a frame, which the GPU's timer reads as 11: room, it says,
    // for every 2nd. That try fails, and for three seconds after it every other frame stalls
    // (a town streaming in, which the timers do not see). The beat it fell back to is the one
    // it held before the try: kept through the stalls, not taken for the try (on the
    // owner's Intel UHD a failed try at every 2nd cascaded to every 4th and 5th in six
    // seconds, the wait before any faster beat doubling at each step, to 160 s).
    const pacer = new FramePacer();
    let last = 1,
      backAt = -Infinity,
      frames = 0;
    const cost = (at: number) => {
      if (last === 2 && pacer.n === 3 && backAt < 0) backAt = at;
      last = pacer.n;
      if (at < 15_000) return 24;
      return at - backAt < 3_000 && frames++ % 2 ? 30 : 15;
    };
    const r = run(pacer, { refresh: HZ144, cost, gpu: () => 11 }, 60);
    expect(backAt).toBeGreaterThan(15_000);
    // Every 3rd from then on (every 2nd tried again now and then), never every 4th or 5th.
    const after = r.beats.filter((b) => b[0] > backAt).map((b) => b[1]);
    expect(Math.max(...after, 3)).toBe(3);
  });

  it("does not keep a place waiting for the failed tries of another", () => {
    // As the pacer's log on the owner's Intel UHD had it: every 2nd refresh tried, and failed,
    // again and again where the timers read 10.5 ms and a frame costs 15; then ten seconds
    // entering a mall whose frames cost 30 where the timers read 14 (slowed: right); then a
    // route at 17 ms a frame, where every 3rd refresh holds.
    const pacer = new FramePacer();
    const cost = (at: number) => (at < 200_000 ? 15 : at < 210_000 ? 30 : 17);
    const gpu = (c: number) => (c === 15 ? 10.5 : c === 30 ? 14 : c);
    const r = run(pacer, { refresh: HZ144, cost, gpu }, 250);
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    // (Tried, and less and less often: the wait for every 2nd grows.)
    const tries = r.beats.filter((b) => b[1] === 2 && b[0] < 200_000).map((b) => b[0]);
    expect(tries.length).toBeGreaterThan(2);
    expect(tries.length).toBeLessThan(8);
    // Every 3rd again within twenty seconds of leaving the mall (it waited 160 s), and kept.
    expect(at(230_000)).toBe(3);
    expect(r.share(r.lasted(20), 3)).toBe(1);
  });

  it("leaves a machine whose frames come evenly unpaced, however slow", () => {
    // The Intel UHD on 2026-12-01: each frame waits for the one before, and they come 3 or 4
    // refreshes apart (frames of 19 and 23 ms by turns): about 41 a second, a spread of
    // 3-4 ms. A beat would only take frames from them. (The refresh is learnt while the
    // island loads, at the screen's rate.)
    const pacer = new FramePacer();
    let k = 0;
    const r = run(
      pacer,
      {
        refresh: HZ144,
        cost: (at) => (at < 5_000 ? 3 : k++ % 2 ? 19 : 23),
        adapt: (at) => at > 5_000,
        inFlight: 1,
      },
      13,
    );
    expect(pacer.refresh).toBeCloseTo(HZ144, 1);
    expect(r.beats.every((b) => b[1] === 1)).toBe(true);
    // (And the uneven machine of 2026-11-28 at 24 ms still gets its beat.)
    const uneven = new FramePacer();
    run(uneven, { refresh: HZ144, cost: () => 24 }, 30);
    expect(uneven.n).toBe(4);
  });

  it("driving or flying, holds a beat where frames alternate a refresh apart; on foot, not", () => {
    // The Intel UHD on the runway in a car (vehicle audit, 2026-12-08): each frame waits for
    // the one before and lasts 2 or 3 refreshes by turns (frames of 12.5 and 16 ms): 58 a
    // second, three in four a different length from the one before.
    const machine = (k = { i: 0 }) => ({
      refresh: HZ144,
      cost: (at: number) => (at < 5_000 ? 3 : k.i++ % 2 ? 12.5 : 16),
      adapt: (at: number) => at > 5_000,
      inFlight: 1,
    });
    const onFoot = new FramePacer();
    const free = run(onFoot, machine(), 13);
    expect(onFoot.n).toBe(1);
    const unpaced = free.lasted(5);
    expect(new Set(unpaced).size).toBe(2);
    const driving = new FramePacer();
    driving.setMotion(true);
    const r = run(driving, machine(), 13);
    expect(driving.n).toBe(3);
    const even = r.lasted(5);
    expect(r.share(even, 3)).toBe(1);
    // Every 3rd refresh keeps over four fifths of the frames it made unpaced.
    expect(even.length / unpaced.length).toBeGreaterThan(PACE.keep);
    // Out of the car: watching again, unpaced, as on foot.
    driving.setMotion(false);
    expect(driving.n).toBe(1);
    // A beat the frames' own unevenness took (1, 6, 1, 6) is not let go on leaving a car.
    const shaking = new FramePacer();
    shaking.setMotion(false);
    run(shaking, { refresh: HZ144, cost: () => 24 }, 20);
    expect(shaking.n).toBe(4);
    shaking.setMotion(true);
    shaking.setMotion(false);
    expect(shaking.n).toBe(4);
  });

  it("lets go of a beat whose frames come later than their cost", () => {
    // Twenty minutes into a session on the Intel UHD: Downtown at 13 ms of GPU time and 6 of
    // script made 52 even frames a second unpaced, and 40 uneven ones held on every 3rd
    // refresh. Modelled: uneven unpaced frames at first (the beat is taken), then a machine
    // whose paced frames come a refresh late whatever the beat, where the timers read 14 ms,
    // and whose unpaced ones cost 17 and come evenly.
    const pacer = new FramePacer();
    const late = (at: number) => at > 20_000;
    let clock = 0;
    const r0 = () => clock > 20_000;
    const r = run(
      pacer,
      {
        refresh: HZ144,
        cost: (at) => ((clock = at), late(at) ? 17 : 24),
        // (Paced, a refresh late whatever the beat: as every beat was, there.)
        paced: (at) => ((clock = at), late(at) ? pacer.n * HZ144 + 5 : 24),
        gpu: () => (pacer.n > 1 && r0() ? 14 : 24),
        inFlight: (at) => (late(at) ? 1 : 2),
      },
      60,
    );
    const at = (ms: number) => r.beats.filter((b) => b[0] <= ms).at(-1)![1];
    expect(at(19_000)).toBeGreaterThan(1);
    // Let go within fifteen seconds (slowed first, as frames late by a refresh are), and left
    // unpaced: 48 even frames a second, where the beat gave 29 late ones.
    expect(at(35_000)).toBe(1);
    expect(r.beats.filter((b) => b[0] > 35_000)).toEqual([]);
    expect(r.drawn.filter((t) => t > 40_000).length / 20).toBeGreaterThan(47);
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
