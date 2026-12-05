/**
 * The collision audits' shared core (collision audit 2026-11-27, new buildings 2026-11-29, Iron
 * Peak Mines 2026-11-30): one run of a body from a standing point at a heading and a pace through
 * the movement the server and the client both run (stepDrop), counted (back, bounce, stutter,
 * stall, snag, inside, fast, jolt, tread, slide retention; with the first-person view at 144 fps:
 * back, shake, hitch, far, height jumps), and the client/room reconciliation session over a
 * simulated connection (workers/fps/br-input.ts BrInputQueue, room-clock.ts Cadence).
 *
 * Used by new-buildings.ts and mine.ts.
 */
import { newDropBody, stepDrop, type DropInput, type Route } from "@/lib/fps/br/drop";
import { BrFrameView } from "@/lib/fps/br/frame-view";
import { hullHeight } from "@/lib/fps/br/prone";
import type { StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { PLAYER_RADIUS } from "@/lib/fps/map";
import { MOVE_SPEED, TICK_MS, WALK_SPEED_SCALE } from "@/lib/fps/simulation";
import { brReplayAfter, type BrInput } from "@/lib/fps/br/match";
import { BrInputQueue } from "../../../workers/fps/br-input";
import { Cadence } from "../../../workers/fps/room-clock";

export type Counts = {
  runs: number;
  ticks: number;
  back: number;
  bounce: number;
  stutter: number;
  /** Stutters in the air: falling past the side of something below (a fall, not a slide). */
  airStutter: number;
  /** Falls of 2 m or more (off a roof, a deck, a gallery: where from is in the failure). */
  drop: number;
  stall: number;
  snag: number;
  inside: number;
  fast: number;
  jolt: number;
  tread: number;
  slideTicks: number;
  slideKept: number;
  frames: number;
  vback: number;
  shake: number;
  hitch: number;
  far: number;
  vjump: number;
  swum: number;
  us: number;
  steps: number;
};
export const zeroCounts = (): Counts => ({
  runs: 0,
  ticks: 0,
  back: 0,
  bounce: 0,
  stutter: 0,
  airStutter: 0,
  drop: 0,
  stall: 0,
  snag: 0,
  inside: 0,
  fast: 0,
  jolt: 0,
  tread: 0,
  slideTicks: 0,
  slideKept: 0,
  frames: 0,
  vback: 0,
  shake: 0,
  hitch: 0,
  far: 0,
  vjump: 0,
  swum: 0,
  us: 0,
  steps: 0,
});
export const addCounts = (a: Counts, b: Counts) => {
  for (const k of Object.keys(a) as Array<keyof Counts>) a[k] += b[k];
};
export type Pace = "walk" | "run" | "sprint" | "crouch" | "jump";
export const PACE_SCALE: Record<Pace, number> = {
  walk: WALK_SPEED_SCALE,
  run: 1,
  sprint: 1.5,
  crouch: 0.48,
  jump: 1.5,
};
export const inputOf = (yaw: number, pace: Pace, jump = false): DropInput =>
  ({
    forward: 1,
    strafe: 0,
    yaw,
    jump,
    sprint: pace === "sprint" || pace === "jump",
    ...(pace === "walk" ? { walk: true } : {}),
    ...(pace === "crouch" ? { crouch: true } : {}),
  }) as DropInput;
export type Spot = { x: number; y: number; z: number };
export type Failure = {
  model: string;
  id: number;
  at: [number, number, number];
  yaw: number;
  pace: Pace;
  what: string;
};
/**
 * The sweep's run over a world (the island with doors and panes as the audit wants them):
 * `run(spot, yaw, pace, ticks, counts, view)`.
 */
export function sweepRunner(world: StaticWorld, meta: WorldMeta, route: Route) {
  const R = PLAYER_RADIUS;
  /**
   * One run from `spot` at `yaw` and `pace` for `ticks` ticks, counted into `c`. `view`: the
   * first-person view drawn at 144 fps as well. Returns what went wrong in this run (empty: none).
   */
  function run(spot: Spot, yaw: number, pace: Pace, ticks: number, c: Counts, view: boolean) {
    const hx = -Math.sin(yaw),
      hz = -Math.cos(yaw);
    const body = Object.assign(newDropBody(), spot, {
      grounded: true,
      crouched: pace === "crouch",
      phase: "ground" as const,
    });
    const frameView = view ? new BrFrameView() : null;
    const FPS = 144;
    const pace1 = (MOVE_SPEED * PACE_SCALE[pace] * TICK_MS) / 1000;
    const prog: number[] = [],
      rises: number[] = [];
    const flips: Array<[number, number]> = [];
    const across: number[] = [],
      moves: number[] = [];
    const bad: string[] = [];
    const local = zeroCounts();
    let leftAt: [number, number, number] | null = null;
    let still = 0,
      stillAir = false,
      moving = false,
      swam = false,
      acc = 0,
      lx = NaN,
      ly = NaN,
      lz = NaN,
      i = 0;
    const frames = view ? Math.round((ticks * TICK_MS * FPS) / 1000) : ticks;
    for (let f = 0; f < frames; f++) {
      acc += view ? 1000 / FPS : TICK_MS;
      while (acc >= TICK_MS - 1e-9) {
        // Jumps: one jump a second (each from the ground), pressed into whatever is ahead.
        const input = inputOf(yaw, pace, pace === "jump" && i % 30 === 5);
        const x0 = body.x,
          y0 = body.y,
          z0 = body.z,
          was = body.grounded;
        const t0 = performance.now();
        stepDrop(world, meta, route, body, input, 0, TICK_MS);
        local.us += (performance.now() - t0) * 1000;
        local.steps++;
        if (body.phase !== "ground") swam = true;
        acc -= TICK_MS;
        const mx = body.x - x0,
          mz = body.z - z0,
          len = Math.hypot(mx, mz);
        prog.push(len);
        const al = mx * hx + mz * hz,
          ac = mx * hz - mz * hx;
        if (i > 2) {
          if (al < -0.005) {
            local.back++;
            bad.push(`back ${(-al * 1000).toFixed(0)} mm at tick ${i}`);
          }
          const h = hullHeight(body);
          if (world.blocked(body.x, body.y + 0.36, body.z, h - 0.36, R - 0.01)) {
            local.inside++;
            bad.push(`inside a wall at tick ${i}${body.grounded ? "" : " (air)"}`);
          }
          if (len > pace1 * (pace === "jump" ? 1.001 : 1) + 1e-6) {
            local.fast++;
            bad.push(`faster than the pace at tick ${i}`);
          }
          // Slides: a tick held back from the heading by something beside (the step's part
          // along the free axis kept, as a share). The per-axis stepper keeps all of it on a
          // wall along x or z.
          const sx = Math.abs(hx * pace1),
            sz = Math.abs(hz * pace1);
          if (len > 1e-4 && len < pace1 * 0.98 && Math.min(sx, sz) > pace1 * 0.2) {
            const kept = Math.max(
              Math.abs(mx) / Math.max(sx, 1e-9),
              Math.abs(mz) / Math.max(sz, 1e-9),
            );
            local.slideTicks++;
            local.slideKept += Math.min(1, kept);
          }
        }
        if (Math.abs(ac) > 0.01) {
          const sgn = Math.sign(ac);
          if (!flips.length || flips[flips.length - 1]![1] !== sgn) flips.push([i, sgn]);
          else flips[flips.length - 1]![0] = i;
          if (flips.length >= 3 && i - flips[flips.length - 3]![0] <= 6) {
            local.bounce++;
            bad.push(`bounce at tick ${i}`);
            flips.length = 0;
          }
        }
        if (len < 1e-4) {
          still++;
          if (!body.grounded) stillAir = true;
        } else {
          // (Stopped in the air for a tick or three: falling down the side of something below,
          // a porch roof, a railing, a ramp's higher end. That is the fall's, not a slide's.)
          if (moving && still > 0 && still <= 3) {
            if (stillAir) local.airStutter++;
            else local.stutter++;
            bad.push(`stutter at tick ${i}${stillAir ? " (air)" : ""}`);
          }
          still = 0;
          stillAir = false;
          moving = true;
        }
        rises.push(was && body.grounded ? body.y - y0 : NaN);
        if (was && !body.grounded) leftAt = [x0, y0, z0];
        if (!was && body.grounded && leftAt && leftAt[1] - body.y >= 2) {
          local.drop++;
          bad.push(
            `drop ${(leftAt[1] - body.y).toFixed(1)} m from ${leftAt.map((v) => v.toFixed(2)).join(",")} at tick ${i}`,
          );
        }
        if (body.grounded) leftAt = null;
        local.ticks++;
        i++;
      }
      if (frameView) {
        const v = frameView.sample(
          world,
          meta,
          route,
          body,
          inputOf(yaw, pace),
          0,
          acc,
          1000 / FPS,
          {
            x: 0,
            y: 0,
            z: 0,
          },
        );
        if (f > 8 && Number.isFinite(lx)) {
          const mx = v.x - lx,
            mz = v.z - lz;
          if (mx * hx + mz * hz < -0.001) {
            local.vback++;
            bad.push(`view back at frame ${f}`);
          }
          across.push(mx * hz - mz * hx);
          moves.push(Math.hypot(mx, mz));
          const n = across.length;
          if (
            n >= 3 &&
            Math.abs(across[n - 1]!) > 0.0004 &&
            Math.abs(across[n - 2]!) > 0.0004 &&
            Math.abs(across[n - 3]!) > 0.0004 &&
            Math.sign(across[n - 1]!) !== Math.sign(across[n - 2]!) &&
            Math.sign(across[n - 2]!) !== Math.sign(across[n - 3]!)
          ) {
            local.shake++;
            bad.push(`view shake at frame ${f}`);
          }
          // The eye's height in one frame: a snap, not a glide (a 144 fps frame of a jump's
          // rise is 3–4 cm; steps up and down are eased out over STEP_EASE_MS).
          if (Math.abs(v.y - ly) > 0.06 && body.grounded) {
            local.vjump++;
            bad.push(`view height jumps ${((v.y - ly) * 100).toFixed(0)} cm at frame ${f}`);
          }
          if (Math.hypot(v.x - body.x, v.z - body.z) > 0.3) {
            local.far++;
            bad.push(`view far from the body at frame ${f}`);
          }
          local.frames++;
        }
        lx = v.x;
        ly = v.y;
        lz = v.z;
      }
    }
    if (frameView) {
      const sorted = moves.filter((m) => m > 1e-4).sort((a, b) => a - b);
      const med = sorted[sorted.length >> 1] ?? 0;
      if (med > 0.002)
        for (let k = 1; k + 1 < moves.length; k++)
          if (moves[k]! > med * 2.2 && moves[k - 1]! < med * 1.3) {
            if (!local.hitch) bad.push(`hitch at frame ${k}`);
            local.hitch++;
          }
    }
    // A run that reached water is the swim's, not the walls'.
    if (swam) {
      c.swum++;
      return [];
    }
    // Jolts: a tick that rises or falls more than 0.12 m between two that hardly do (a kerb, a
    // threshold, a tread met as a box: a flight's ramp rises a little every tick instead), and
    // treads (up, level, up within three ticks: the 0, 0.19, 0, 0.19 of tread boxes).
    for (let k = 1; k + 1 < rises.length; k++) {
      const d = rises[k]!;
      if (!(Math.abs(d) > 0.12)) continue;
      if (Math.abs(rises[k - 1]!) < 0.03 && Math.abs(rises[k + 1]!) < 0.03) local.jolt++;
      if (k >= 2 && Math.abs(rises[k - 1]!) < 0.02 && Math.abs(rises[k - 2]!) > 0.12) {
        local.tread++;
        bad.push(`tread jolt at tick ${k}`);
      }
    }
    const pace0 = Math.max(...prog);
    for (let k = 1; k + 1 < prog.length; k++)
      if (
        prog[k]! < pace0 * 0.5 &&
        prog[k - 1]! >= pace0 * 0.8 &&
        Math.max(prog[k + 1]!, prog[k + 2] ?? 0, prog[k + 3] ?? 0) >= pace0 * 0.8
      ) {
        local.snag++;
        bad.push(`snag at tick ${k}`);
      }
    for (let k = 3; k < prog.length; k++) {
      if (prog[k]! >= pace0 * 0.2) continue;
      let ahead = 0;
      for (let q = k + 1; q < Math.min(prog.length, k + 31); q++) ahead += prog[q]!;
      if (ahead > 1.5) {
        if (!local.stall) bad.push(`stall at tick ${k}`);
        local.stall++;
      }
    }
    local.runs++;
    addCounts(c, local);
    return bad;
  }
  return run;
}

export type Net = {
  name: string;
  oneWay: number;
  jitter: number;
  spikeEvery: number;
  spike: number;
  loss: number;
};
export const NETS: Net[] = [
  { name: "LAN", oneWay: 1, jitter: 1, spikeEvery: 0, spike: 0, loss: 0 },
  { name: "30-60 ms", oneWay: 15, jitter: 15, spikeEvery: 0, spike: 0, loss: 0 },
  { name: "100-150 ms", oneWay: 50, jitter: 25, spikeEvery: 0, spike: 0, loss: 0 },
  { name: "200 ms", oneWay: 100, jitter: 10, spikeEvery: 0, spike: 0, loss: 0 },
  // Wi-Fi: jitter and a late burst every 1.7 s (snapshots and inputs held, then all at once).
  {
    name: "jitter + late snapshots",
    oneWay: 40,
    jitter: 40,
    spikeEvery: 1700,
    spike: 120,
    loss: 0,
  },
  // A lost packet is resent a round trip and the 200 ms minimum timeout later; everything
  // behind it waits (one ordered stream).
  { name: "2 % loss (resent)", oneWay: 40, jitter: 15, spikeEvery: 0, spike: 0, loss: 0.02 },
];

export type Tally = {
  snaps: number;
  corr: number;
  over1cm: number;
  over5cm: number;
  over25cm: number;
  back: number;
  max: number;
  sum: number;
  held: number;
  skipped: number;
  unexplained: number;
};
export const tally = (): Tally => ({
  snaps: 0,
  corr: 0,
  over1cm: 0,
  over5cm: 0,
  over25cm: 0,
  back: 0,
  max: 0,
  sum: 0,
  held: 0,
  skipped: 0,
  unexplained: 0,
});
/**
 * The reconciliation session over a world: `session(start, steer, net, hz, tally)` (`rand`: the
 * audit's seeded random, for the network's delays and the clocks' phase; `secs` a run).
 */
export function reconcileSession(
  world: StaticWorld,
  meta: WorldMeta,
  route: Route,
  rand: () => number,
  secs: number,
) {
  /**
   * One run: the client steps an input a tick and sends it; the room takes one a tick from its
   * queue; a snapshot (the room's body and the last input it took) goes out at the cadence; the
   * client resets to it and replays what is unacknowledged.
   */
  function session(start: Spot, steer: (i: number) => DropInput, net: Net, hz: number, t: Tally) {
    const wire = <T>(v: T) => JSON.parse(JSON.stringify(v)) as T;
    const body0 = Object.assign(newDropBody(), start, { grounded: true, phase: "ground" as const });
    const room = wire(body0),
      mine = wire(body0);
    const queue = new BrInputQueue();
    const cadence = new Cadence(hz);
    let roomSeq = -1;
    const up: Array<{ at: number; input: BrInput }> = [],
      down: Array<{
        at: number;
        seq: number;
        body: typeof room;
        timing: number;
        lead: number | undefined;
      }> = [];
    // Input-timing events in the room since the last snapshot went out (an input repeated
    // through a gap, or one skipped to drain a backlog).
    let timing = 0;
    let upLast = 0,
      downLast = 0;
    const pending: Array<{ seq: number; input: DropInput }> = [];
    const delay = (now: number) => {
      let d = net.oneWay + rand() * net.jitter;
      if (net.spikeEvery && now % net.spikeEvery < net.spike)
        d += net.spike - (now % net.spikeEvery);
      if (net.loss && rand() < net.loss) d += 2 * net.oneWay + 200;
      return d;
    };
    const ticks = Math.round((secs * 1000) / TICK_MS);
    // The client's ticks are offset from the room's by a random phase.
    const phase = rand() * TICK_MS;
    for (let i = 0; i < ticks; i++) {
      const now = i * TICK_MS;
      // Client: one input a tick, predicted at once and sent.
      const cAt = now + phase;
      const input = steer(i);
      stepDrop(world, meta, route, mine, input, 0, TICK_MS);
      pending.push({ seq: i, input });
      upLast = Math.max(upLast, cAt + delay(cAt));
      up.push({ at: upLast, input: { ...(input as object), seq: i } as BrInput });
      // Room: its tick at `now + TICK_MS`.
      const rAt = now + TICK_MS;
      while (up.length && up[0]!.at <= rAt) {
        const packet = up.shift()!;
        queue.push(packet.input, packet.at);
      }
      const before = queue.skipped;
      const taken = queue.take(rAt, rAt);
      t.skipped += queue.skipped - before;
      timing += queue.skipped - before;
      if (taken && taken.seq > roomSeq) roomSeq = taken.seq;
      else if (taken) {
        t.held++;
        timing++;
      }
      stepDrop(world, meta, route, room, (taken as DropInput | undefined) ?? null, 0, TICK_MS);
      if (cadence.due(rAt) && roomSeq >= 0) {
        downLast = Math.max(downLast, rAt + delay(rAt));
        // (The room's bridged steps not yet paid back go out with it, workers/fps/br.ts
        // `you.lead`, as the client replays after them: br-arena.ts brReplayAfter.)
        down.push({
          at: downLast,
          seq: roomSeq,
          body: wire(room),
          timing,
          lead: queue.lead || undefined,
        });
        timing = 0;
      }
      // Client: snapshots that have arrived by its next tick.
      while (down.length && down[0]!.at <= cAt + TICK_MS) {
        const snap = down.shift()!;
        const was = { x: mine.x, y: mine.y, z: mine.z };
        Object.assign(mine, wire(snap.body));
        while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
        for (const p of brReplayAfter(pending, snap.lead))
          stepDrop(world, meta, route, mine, p.input, 0, TICK_MS);
        const dx = mine.x - was.x,
          dy = mine.y - was.y,
          dz = mine.z - was.z;
        const d = Math.hypot(dx, dy, dz);
        t.snaps++;
        if (d > 0.001) {
          t.corr++;
          t.sum += d;
          t.max = Math.max(t.max, d);
          // A correction with no input-timing event in the room since the last snapshot: not the
          // queue's, so the step itself disagreed (collision, or anything else).
          if (!snap.timing) t.unexplained++;
          if (d > 0.01) t.over1cm++;
          if (d > 0.05) t.over5cm++;
          if (d > 0.25) t.over25cm++;
          // Pushed back against the way the input was going.
          const yaw = input.yaw;
          if (dx * -Math.sin(yaw) + dz * -Math.cos(yaw) < -0.005) t.back++;
        }
      }
    }
  }
  return session;
}
