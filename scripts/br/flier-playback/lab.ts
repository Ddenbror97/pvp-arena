/**
 * Others in the air as you see them (owner, 2026-11-29: "the other bots sometimes the entire
 * parachute is lagging out … only bots or real players also … anything to do with cloudflare
 * memory?"). No browser: the client's own playback clock (lag.ts BrRemoteTimeline) and the
 * arena's interpolation between snapshot rows (br-arena.ts, `brRowAt` below), fed by a room
 * sending 15 snapshots a second over a simulated connection (in order, as a WebSocket is: a
 * late packet holds the ones behind it), and optionally a room that stalls now and then (a long
 * tick or a collection: no snapshot for that long, then the rest at once).
 *
 *   node scripts/br/map-audit/run.mjs ../flier-playback/lab [--seconds=60] [--extrapolate=0|1]
 *
 * Per subject (a canopy gliding 15 m/s and sinking 4.5, a runner at 6.4 m/s) and connection:
 *   frozen   frames the subject stood still on screen (under a fifth of its pace)
 *   jumpMax  m   the largest one-frame step beyond its pace
 *   hitches  n   runs of frozen frames followed by a jump (what the eye reads as lag)
 *   errMax   m   the largest distance from where the room had it at the drawn moment
 */
import { BrRemoteTimeline } from "@/lib/fps/br/lag";
import { brPlayAt, type BrPlayRow } from "@/lib/fps/br/flier-playback";

const arg = (n: string, d: string) =>
  process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const SECONDS = Number(arg("seconds", "60"));
const EXTRA = arg("extrapolate", "both");
const HZ = 15;
const FPS = 60;
const NETS = {
  lan: { latencyMs: 5, jitterMs: 2, spikeEvery: 0, spikeMs: 0 },
  cable: { latencyMs: 35, jitterMs: 12, spikeEvery: 0, spikeMs: 0 },
  wifi: { latencyMs: 60, jitterMs: 45, spikeEvery: 40, spikeMs: 140 },
  mobile: { latencyMs: 110, jitterMs: 80, spikeEvery: 25, spikeMs: 220 },
};
/** Room stalls: every `every` snapshots on average, the room holds `ms` (a long tick, a GC). */
const STALLS = { none: { every: 0, ms: 0 }, stall: { every: 150, ms: 250 } };

let seed = 1;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

type Subject = { name: string; at: (ms: number) => [number, number, number]; phase: number };
const SUBJECTS: Subject[] = [
  {
    name: "canopy",
    // A gentle turn: 15 m/s along an arc of 300 m radius, sinking 4.5 m/s.
    at: (ms) => {
      const s = ms / 1000;
      const a = (15 * s) / 300;
      return [Math.sin(a) * 300, 600 - 4.5 * s, (1 - Math.cos(a)) * 300];
    },
    phase: 2,
  },
  { name: "runner", at: (ms) => [6.4 * (ms / 1000), 0, 0], phase: 4 },
];

function run(
  subject: Subject,
  net: (typeof NETS)[keyof typeof NETS],
  stall: (typeof STALLS)[keyof typeof STALLS],
  extrapolate: boolean,
) {
  seed = 7;
  const timeline = new BrRemoteTimeline();
  // Snapshots: sent at the room's tick time (+ a stall now and then), arrive in order.
  const arrivals: Array<{ at: number; snap: { at: number; row: BrPlayRow } }> = [];
  let lastArrival = 0;
  let held = 0;
  const step = 1000 / HZ;
  for (let k = 0; k * step < SECONDS * 1000 + 2000; k++) {
    const serverMs = 1000 + k * step;
    if (stall.every && rand() < 1 / stall.every) held = stall.ms;
    const sendAt = serverMs + held;
    held = Math.max(0, held - step);
    let delay = net.latencyMs + rand() * net.jitterMs;
    if (net.spikeEvery && rand() < 1 / net.spikeEvery) delay += net.spikeMs;
    const at = Math.max(lastArrival, sendAt + delay);
    lastArrival = at;
    const [x, y, z] = subject.at(serverMs);
    arrivals.push({ at, snap: { at: serverMs, row: [7, x, y, z, subject.phase] } });
  }
  const buffer: Array<{ at: number; row: BrPlayRow }> = [];
  let next = 0;
  const frame = 1000 / FPS;
  let prev: [number, number, number] | null = null;
  let frozenRun = 0;
  const out = { frozen: 0, jumpMax: 0, hitches: 0, errMax: 0, frames: 0 };
  const pos: [number, number, number] = [0, 0, 0];
  for (let now = 1500; now < SECONDS * 1000; now += frame) {
    while (next < arrivals.length && arrivals[next]!.at <= now) {
      const a = arrivals[next++]!;
      if (timeline.observe(a.snap.at, a.at)) buffer.push(a.snap);
      while (buffer.length > 32) buffer.shift();
    }
    if (buffer.length < 2) continue;
    const t = timeline.sample(now, frame);
    if (!brPlayAt(buffer, 7, t, extrapolate, pos)) continue;
    const truth = subject.at(t);
    const err = Math.hypot(pos[0] - truth[0], pos[1] - truth[1], pos[2] - truth[2]);
    if (prev) {
      out.frames++;
      const pace = Math.hypot(
        ...([0, 1, 2].map((i) => subject.at(t)[i]! - subject.at(t - frame)[i]!) as [
          number,
          number,
          number,
        ]),
      );
      const moved = Math.hypot(pos[0] - prev[0], pos[1] - prev[1], pos[2] - prev[2]);
      if (moved < pace * 0.2) {
        out.frozen++;
        frozenRun++;
      } else {
        if (frozenRun >= 2 && moved > pace * 2) out.hitches++;
        frozenRun = 0;
      }
      out.jumpMax = Math.max(out.jumpMax, moved - pace);
      out.errMax = Math.max(out.errMax, err);
    }
    prev = [pos[0], pos[1], pos[2]];
  }
  return { ...out, jumpMax: +out.jumpMax.toFixed(2), errMax: +out.errMax.toFixed(2) };
}

const rows: Record<string, unknown>[] = [];
for (const subject of SUBJECTS)
  for (const [nn, net] of Object.entries(NETS))
    for (const [sn, stall] of Object.entries(STALLS))
      for (const ex of EXTRA === "both" ? [false, true] : [EXTRA === "1"]) {
        const r = run(subject, net, stall, ex);
        rows.push({
          subject: subject.name,
          net: nn,
          room: sn,
          extrapolate: ex ? "on" : "off",
          ...r,
        });
      }
console.table(rows);
