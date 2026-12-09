/** Conservative bootstrap/fallback for cached clients and jittery connections.
 * New clients adapt within 65–110 ms from arrival gaps and physics-pose age.
 * Each input carries its effective drawn delay for bounded server rewind. */
export const REMOTE_DELAY_MS = 110;
export const MIN_PLAYBACK_MS = 65;
export const SNAPSHOT_INTERVAL_MS = 34;
export function boundedPlaybackMs(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(MIN_PLAYBACK_MS, Math.min(REMOTE_DELAY_MS, value))
    : REMOTE_DELAY_MS;
}

/** Bounded arrival jitter estimate; raise quickly, repay reduced delay gradually. */
export class PlaybackDelay {
  private previous: number | null = null;
  private samples: number[] = [];
  private delay: number;
  private target: number;
  /** Bounds and start value: 1v1 and 5v5 by default; the battle royale passes its own. */
  constructor(
    private readonly min = MIN_PLAYBACK_MS,
    private readonly max = REMOTE_DELAY_MS,
    private readonly start = REMOTE_DELAY_MS,
    /**
     * The share of recent arrival gaps the delay covers (the 95th percentile for a player:
     * the odd late packet freezes the others for a moment instead of everyone being drawn
     * later all the time). A spectator's covers them all: BrRemoteTimeline.
     */
    private readonly quantile = 0.95,
    /** Arrival gaps remembered (64: four seconds of the battle royale's snapshots). */
    private readonly remembered = 64,
  ) {
    this.delay = this.target = start;
  }
  observe(receivedAt: number, poseAge: number) {
    if (this.previous !== null) {
      const gap = receivedAt - this.previous;
      if (gap > 0) {
        this.samples.push(Math.max(0, poseAge) + gap + 16);
        if (this.samples.length > this.remembered) this.samples.shift();
        if (this.samples.length >= 20) {
          const sorted = [...this.samples].sort((a, b) => a - b);
          this.target = Math.max(
            this.min,
            Math.min(this.max, sorted[Math.ceil(sorted.length * this.quantile) - 1]!),
          );
        }
      }
    }
    this.previous = receivedAt;
  }
  sample(elapsedMs: number) {
    this.delay += Math.max(
      -Math.max(0, elapsedMs) * 0.025,
      Math.min(Math.max(0, elapsedMs) * 0.1, this.target - this.delay),
    );
    return this.delay;
  }
  reset() {
    this.previous = null;
    this.samples = [];
    this.delay = this.target = this.start;
  }
}
/** Cap on the shooter's view lookback (minimum RTT + REMOTE_DELAY_MS): fully compensated up
 * to 170 ms RTT; tests/fps-hitreg-latency.test.ts checks 50–180 ms RTT. The server-measured
 * command wait is bounded separately (MAX_SERVER_DELAY_MS in lag-compensation.ts). */
export const MAX_REWIND_MS = 280;
/** Map monotonic local time to the least-delayed recent snapshot clock.
 * A burst of old packets after a frame stall must not add permanent playback lag. */
export class SnapshotClock {
  private readonly samples = Array.from({ length: 160 }, () => ({
    at: -Infinity,
    offset: -Infinity,
  }));
  private next = 0;
  private offset = 0;
  observe(serverNow: number, receivedAt: number) {
    if (!Number.isFinite(serverNow) || !Number.isFinite(receivedAt)) return;
    const sample = this.samples[this.next]!;
    sample.at = receivedAt;
    sample.offset = serverNow - receivedAt;
    this.next = (this.next + 1) % this.samples.length;
  }
  now(localNow: number) {
    let offset = -Infinity;
    for (const sample of this.samples)
      if (localNow - sample.at <= 5000) offset = Math.max(offset, sample.offset);
    if (Number.isFinite(offset)) this.offset = offset;
    return localNow + this.offset;
  }
  clear() {
    for (const sample of this.samples) sample.at = sample.offset = -Infinity;
    this.next = this.offset = 0;
  }
}
export type NetworkReport = {
  rttMs: number;
  rttP95Ms: number;
  jitterMs: number;
  tickHz: number;
  authMs: number;
  processingMs: number;
};
export function readNetworkReport(raw: unknown): NetworkReport | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (
    !Object.keys({
      rttMs: 0,
      rttP95Ms: 0,
      jitterMs: 0,
      tickHz: 0,
      authMs: 0,
      processingMs: 0,
    }).every(
      (key) =>
        typeof value[key] === "number" &&
        Number.isFinite(value[key]) &&
        value[key] >= 0 &&
        value[key] <= 10000,
    )
  )
    return null;
  return value as NetworkReport;
}

/** Server-issued, single-use challenges. No client timestamps or claimed ping. */
export class ConnectionTiming {
  private pending: { id: string; at: number } | null = null;
  private sentAt = -Infinity;
  private samples: number[] = [];
  challenge(now: number) {
    // Four a second until three round trips are in (lag compensation starts within a second
    // of connecting or reconnecting, not after three), then one a second.
    // A challenge still unanswered keeps its second: a new one would void it, and a connection
    // slower than 250 ms would never calibrate.
    if (now - this.sentAt < (this.calibrated || this.pending ? 1000 : 250)) return null;
    this.sentAt = now;
    return (this.pending = { id: crypto.randomUUID(), at: now });
  }
  pong(id: string, now: number) {
    if (!this.pending || id !== this.pending.id) return false;
    const rtt = now - this.pending.at;
    this.pending = null;
    if (!Number.isFinite(rtt) || rtt < 0 || rtt > 2000) return false;
    this.samples.push(rtt);
    if (this.samples.length > 16) this.samples.shift();
    return true;
  }
  get calibrated() {
    return this.samples.length >= 3;
  }
  /** The lowest recent round trip, or NaN before three samples. */
  get minRttMs() {
    return this.calibrated ? Math.min(...this.samples) : NaN;
  }
  get latestRttMs() {
    return this.samples.at(-1) ?? NaN;
  }
  /** The lowest recent RTT resists transient jitter and selectively delayed pongs. */
  get lookbackMs() {
    return this.lookbackFor(REMOTE_DELAY_MS);
  }
  lookbackFor(playbackMs: unknown) {
    return this.calibrated
      ? // The target snapshot travels outward and the shot travels back. Include
        // the complete measured trip and the shared interpolation buffer.
        Math.min(MAX_REWIND_MS, Math.min(...this.samples) + boundedPlaybackMs(playbackMs))
      : 0;
  }
  report() {
    if (!this.samples.length) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const jitter =
      this.samples.slice(1).reduce((n, v, i) => n + Math.abs(v - this.samples[i]!), 0) /
      Math.max(1, this.samples.length - 1);
    return {
      rttMs: sorted[Math.floor((sorted.length - 1) * 0.5)]!,
      rttP95Ms: sorted[Math.ceil((sorted.length - 1) * 0.95)]!,
      jitterMs: jitter,
    };
  }
}

/**
 * "Unstable connection" (owner, 2026-12-09: a battle royale with teleporting and drag-back was
 * his internet, not the server; players should be able to tell). A room sends the page
 * something several times a second (snapshots, pings), so a stretch of NET_HICCUP_MS or more
 * with nothing, ended by the late frames arriving at once, is the network. It counts only when
 * this page's own check ran on time through the stretch: a busy page (a long frame, loading, a
 * background tab) holds back its own frames, and that is not the network.
 *
 * The warning shows after two hiccups within NET_WINDOW_MS or one of a second or more, stays
 * NET_SHOW_MS after the last one, and also shows while nothing has arrived for NET_SILENT_MS.
 */
export const NET_HICCUP_MS = 400;
/** How often the page checks (ConnectionWatch.check). */
export const NET_CHECK_MS = 200;
/** A check later than this after the previous one: the page itself was busy or hidden. */
const NET_LATE_MS = 350;
const NET_WINDOW_MS = 20_000;
const NET_SHOW_MS = 10_000;
const NET_SILENT_MS = 1500;
export class ConnectionWatch {
  private last = NaN;
  private checked = NaN;
  private onTimeSince = NaN;
  private hiccups: number[] = [];
  private showUntil = -Infinity;
  /** A new socket: its first frame is not a gap (the recent hiccups still count). */
  restart() {
    this.last = NaN;
  }
  /** Something arrived from the room. */
  frame(now: number) {
    const gap = now - this.last;
    if (
      gap >= NET_HICCUP_MS &&
      now - this.checked <= NET_LATE_MS &&
      this.onTimeSince <= this.last
    ) {
      this.hiccups = this.hiccups.filter((at) => now - at < NET_WINDOW_MS);
      this.hiccups.push(now);
      if (this.hiccups.length >= 2 || gap >= 1000) this.showUntil = now + NET_SHOW_MS;
    }
    this.last = now;
  }
  /** Every NET_CHECK_MS: whether to show the warning now. */
  check(now: number, visible: boolean) {
    if (!visible || !(now - this.checked <= NET_LATE_MS)) this.onTimeSince = now;
    this.checked = now;
    if (!visible) return false;
    const silent = this.onTimeSince <= this.last ? now - this.last : 0;
    return silent >= NET_SILENT_MS || now < this.showUntil;
  }
}

/** Client observations use only the local monotonic clock. WebSocket delivery
 * gaps are measurable; TCP packet loss is not exposed and is never invented. */
export class NetworkObservations {
  private snapshots: number[] = [];
  private pending = new Map<number, number>();
  private acknowledgements: number[] = [];
  reset() {
    this.snapshots = [];
    this.pending.clear();
    this.acknowledgements = [];
  }
  snapshot(now: number) {
    this.snapshots.push(now);
    if (this.snapshots.length > 64) this.snapshots.shift();
  }
  shot(seq: number, now: number) {
    this.pending.set(seq, now);
    if (this.pending.size > 64) this.pending.delete(this.pending.keys().next().value!);
  }
  acknowledge(seq: number, now: number) {
    let key: number | undefined;
    for (const n of this.pending.keys())
      if (n <= seq + 1 && (key === undefined || n > key)) key = n;
    if (key === undefined) return;
    const age = now - this.pending.get(key)!;
    for (const n of this.pending.keys()) if (n <= key) this.pending.delete(n);
    if (age < 0 || age > 5000) return;
    this.acknowledgements.push(age);
    if (this.acknowledgements.length > 64) this.acknowledgements.shift();
  }
  summary() {
    const percentile = (values: number[], q: number) =>
      values.length
        ? [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * q) - 1)]!
        : null;
    const duration = this.snapshots.length > 1 ? this.snapshots.at(-1)! - this.snapshots[0]! : 0;
    const gaps = this.snapshots.slice(1).map((v, i) => v - this.snapshots[i]!);
    return {
      snapshotHz: duration > 0 ? ((this.snapshots.length - 1) * 1000) / duration : 0,
      snapshotGapP95: percentile(gaps, 0.95),
      shotAckP50: percentile(this.acknowledgements, 0.5),
      shotAckP95: percentile(this.acknowledgements, 0.95),
    };
  }
}
