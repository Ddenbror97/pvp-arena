/**
 * Frame pacing for machines that cannot draw a frame every screen refresh (2026-11-28; owner,
 * Intel UHD: "objects sometimes appear to move, jump, shake … when rotating or dragging the
 * camera", "significantly reduced or disappears when the player stands still").
 *
 * Measured on the owner's Intel UHD (144 Hz panel, Low, 1280 × 720, Downtown and the forest, a
 * slow turn): the picture was steady frame against frame (the steadying pass holds it), but
 * the frames did not come evenly. The browser hands out the next frame as soon as the GPU has
 * room for it, two at a time when the GPU is the slow part, so a frame lasted anything from 1
 * to 14 refreshes: 7 ms, then 42 ms, then 7 ms. 93–97 % of frames lasted a different time
 * from the one before (the standard deviation of a frame's time was 16–21 ms at 38–40 fps).
 * The camera turns by the clock, so the world moved in a small step, then a large one, then a
 * small one: it shakes while the view moves and is still when the view is. On the RTX 2050 a
 * frame is one refresh and there is nothing to see.
 *
 * The pacer draws on a steady beat instead: every `n`th refresh, `n` the smallest count the
 * machine keeps. With it, 84–92 % of frames lasted exactly four refreshes there (deviation
 * 2–3 ms, no frame over 42 ms where they ran to 104) at 35 fps: a few frames a second fewer,
 * each on time. Games on consoles hold 30 or 60 for the same reason.
 *
 *  - It only watches until frames come late: a machine that draws every refresh (`n` = 1) is
 *    left exactly as it was.
 *  - It takes a beat only where frames last two refreshes or more unpaced, and only one
 *    that leaves at least `keep` of the frames the machine makes without it (40 uneven frames
 *    a second to 36 even ones: yes; 100 of the 144 Hz panel's to 72, or 45 on a 60 Hz screen
 *    to 30: no, those machines are left as they were).
 *  - It steps back to a faster beat when the frame's cost says there is room, or that the
 *    beat now costs more frames than it may (the GPU's own time where the browser measures
 *    it, and the script's), or else tries one now and then. A faster beat that does not hold
 *    is slowed again like any other, and the next try waits twice as long.
 *
 * Measured again on the owner's Intel UHD on 2026-12-01 (Low, 144 Hz, the pacer held on one
 * beat at a time, five seconds a place): every 3rd refresh, 48 frames a second, held at the
 * military base (48.0, every frame on time), in Downtown (47.8), on the open field (47.4), in
 * LA Shopping (46.7) and on the airfield, places where the frame costs 13–18 ms; it did not at
 * Millhaven or in the forest (20–21 ms), where every 4th does. That is what `room` says. But
 * in play the pacer sat on every 4th everywhere on the ground, the mine tunnels at 10 ms a
 * frame included, and on every 5th (29, and 24–27 on the routes, the zip line and in the
 * water) once anything had made frames late, for minutes. Four things kept it there:
 *
 *  - Room was 90 frames in a row under the bar. The GPU's time jitters (its 95th percentile
 *    in a town is 2–5 ms over its mean): one frame over and the count began again. The cost
 *    is smoothed now (`smooth`), so a place's cost is judged, not its heaviest frame.
 *  - A faster beat was given up on its first second. The GPU clocks down on a slow beat and
 *    takes a moment to clock up again on a faster one, and that moment was what was judged.
 *    A beat just taken is left to settle first (`settle`), and then needs two windows of late
 *    frames like any other.
 *  - The wait after a try that failed, doubled each time up to 160 s, held wherever the player
 *    went next, and for every beat. It is for the beat that failed and the place it failed
 *    in: where the cost is clearly lower than it was there (`lighter`), that beat is tried
 *    without waiting, and any other slowing waits only `hold`.
 *  - The beat it fell back to after a failed try was judged as the try for the rest of
 *    `trial`: one failed try could cascade a beat or two slower, doubling the wait each time.
 *    The try is over once it is given up (and a faster beat is tried only where the cost fits
 *    it with a margin: `near`).
 *  - It took a beat wherever frames lasted two refreshes or more, even where they came evenly
 *    (3, 4, 3, 4), and held it late in a session where its own frames came later than their
 *    cost (Downtown, twenty minutes in: 52 even frames a second unpaced, 40 uneven ones on
 *    every 3rd refresh). It takes a beat only for uneven frames now (`jumpy`), and lets go of
 *    one whose frames keep coming late though the cost fits it (`letGo`).
 *  - A hitch (a town streaming in at speed, the map opened) slowed the beat although the
 *    frame's cost fitted it, and the wait then kept it slow. A beat the cost fits is no longer
 *    slowed for late frames, unless they come so late that the slower beat would cost
 *    almost nothing (`fits`): a slower beat does not make a hitch shorter, it only takes
 *    frames from the seconds after it.
 *
 * Pure bookkeeping (tests/br-frame-pacer.test.ts): the arena asks `due(now)` at every
 * animation frame and draws only when it says so.
 *
 * Off for one browser: localStorage "br-pace" = "off".
 */
export const PACE = {
  /** Frames looked at for a decision (about a second). */
  window: 36,
  /**
   * Unpaced: frames later than a refresh above this share, lasting `from` refreshes or more on
   * average, and the machine needs a beat. (Under two refreshes a frame it is near the
   * screen's own rate, a frame is one refresh or two, and that is left as it is: the RTX 2050
   * at 80–140 fps on the 144 Hz panel, any machine at 31 fps or more on a 60 Hz screen.)
   */
  late: 0.25,
  from: 2,
  /**
   * On a beat: it is slowed only when more than this share of frames miss it, two windows
   * running (one window of late frames is a hitch: a town streaming in, a change of player
   * watched). A frame that slips one refresh now and then (4, 4, 5, 4) is nothing like the
   * unpaced 1, 6, 1, 7, and a slower beat takes a fifth of the frames from all of them: in
   * the forest on the Intel UHD 18 % of frames slipped at every 4th refresh, and at a 25 % bar
   * the pacer sat at every 5th, 29 fps where 34 were to be had (2026-11-28).
   */
  slip: 0.35,
  /** Nearly every frame late: the beat is wrong for this place, and is changed at once. */
  lost: 0.9,
  /**
   * Unpaced, a beat is taken only where at least this share of frames lasted two refreshes
   * more or less than the one before (1, 6, 1, 6: the shaking of 2026-11-28). Frames that
   * alternate 3 and 4 are left alone: measured on the owner's Intel UHD on 2026-12-01, they
   * are what that machine makes unpaced now (a spread of 2–4 ms), and every beat costs frames.
   * Driving and flying (`setMotion`) a frame that lasts one refresh more or less than the one
   * before counts too (see `setMotion`).
   */
  jumpy: 0.3,
  /**
   * A held beat whose frames come late though the cost fits it, this many windows running,
   * is let go (unpaced; taken again only if the frames then come unevenly).
   */
  letGo: 4,
  /**
   * A held beat that the frame's cost fits is kept through late frames while they last, on
   * average, under this much (refreshes) over the beat: 4, 5, 4, 4 through a hitch is 34
   * frames a second, every 5th 29, and the hitch is as long either way.
   */
  fits: 0.6,
  /**
   * A beat is taken only if it leaves this share of the frames the machine makes without it.
   * (Every 4th refresh where it makes 38–40 a second unpaced: 0.9. Every 2nd where it makes
   * 110 of 144, script-bound and near enough even: 0.65, left unpaced. So is 45 on a 60 Hz
   * screen: 0.67.)
   */
  keep: 0.75,
  /** A faster beat is tried when a frame's cost is under this share of it … */
  room: 0.85,
  /**
   * … or, where the beat held leaves too few of the frames the machine could make (`keep`),
   * under this share of it: what the browser measures of a frame is not all of it.
   */
  near: 0.92,
  /** … for this many frames in a row. */
  roomFrames: 90,
  /**
   * The cost is a moving average over about this many frames: the GPU's time jitters from
   * frame to frame, and it is the place that has room or not, not each frame of it.
   */
  smooth: 12,
  /** No beat slower than this (ms a frame): under 29 fps pacing is not what is wrong. */
  slowest: 35,
  /**
   * After the beat was slowed: no faster one is tried for this long (ms). A beat whose try
   * did not hold (slowed again within `trial` ms) is not tried again for twice that, doubled
   * with each failure there up to `holdMax`, and back to this once it has held for `settled`.
   * (Until 2026-12-01 the doubled wait was one for all beats and all places: on the owner's
   * Intel UHD a dozen failed tries at every 2nd refresh made it 160 s, and a slowing on
   * entering the mall then held every 5th refresh, 29 fps, through the next two routes,
   * where every 3rd and 4th fitted.)
   */
  hold: 10_000,
  holdMax: 160_000,
  trial: 5_000,
  settled: 30_000,
  /**
   * A beat just taken up is not judged for this long (ms): on a slow beat the GPU clocks
   * down, and the first frames of a faster one are drawn at the old clock.
   */
  settle: 1_000,
  /**
   * The wait after a failed try does not hold where the frame costs this share, or less, of
   * what it cost where the try failed: that is another place, and may keep the faster beat.
   */
  lighter: 0.9,
  /** Without a measured cost: a faster beat is tried this long (ms) after the last slowing. */
  probe: 20_000,
  /** A gap this long (ms) is not a frame (a hidden tab, a stall): ignored. */
  gap: 250,
} as const;

/** The player's or tester's switch: localStorage "br-pace" = "off" (never throws). */
export function paceWanted(): boolean {
  try {
    return localStorage.getItem("br-pace") !== "off";
  } catch {
    return true;
  }
}

export class FramePacer {
  /** Refreshes a frame: 1 draws every animation frame (the pacer only watches). */
  n = 1;
  /** The screen's refresh interval (ms), from the animation frames' own times. */
  refresh = 0;
  /** Why the beat is what it is (the developer overlay, debug()). */
  reason = "";
  enabled: boolean;
  private lastTick = -Infinity;
  private lastDrawn = -Infinity;
  /** The gaps between animation frames lately (the refresh interval is read from them). */
  private gaps: number[] = [];
  private sinceRefresh = 0;
  /** Refreshes each of the last frames took. */
  private took: number[] = [];
  /** The frame before's refreshes, frames since that differ from theirs by two or more. */
  private prevK = 0;
  private jumps = 0;
  /** Windows running in which a held beat's frames came late though its cost fitted it. */
  private lateFit = 0;
  private roomRun = 0;
  /** Windows running in which the beat was missed too often, and the last one's mean. */
  private slipping = 0;
  private slipMean = 0;
  private holdUntil = -Infinity;
  private slowedAt = -Infinity;
  private fasterAt = -Infinity;
  /**
   * Per beat (refreshes a frame): no new try at it before this time (ms), unless the cost is
   * clearly under what it was when a try at it failed; the wait, doubled with each failure
   * at that beat; and that cost. A failed try at every 2nd says nothing of every 3rd or 4th.
   */
  private retryAt: number[] = [];
  private retryMs: number[] = [];
  private failCost: number[] = [];
  /** Driving or flying (`setMotion`), and whether the beat held was taken so. */
  private moving = false;
  private motionBeat = false;
  /** The cost when the beat now held was tried (the failure's cost, if it fails). */
  private triedCost = 0;
  /** A beat just taken up is judged from here on. */
  private settleUntil = -Infinity;
  /** The frame's cost (ms), smoothed (null: not measured), and what it was when last slowed. */
  private cost: number | null = null;
  private heldCost = 0;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  /** On or off (the switch, tools); off or on again, it starts from watching. */
  set(enabled: boolean) {
    this.enabled = enabled;
    this.n = 1;
    this.took.length = 0;
    this.roomRun = this.slipping = this.lateFit = this.prevK = this.jumps = 0;
    this.holdUntil = this.slowedAt = this.fasterAt = this.settleUntil = -Infinity;
    this.retryAt.length = this.retryMs.length = this.failCost.length = 0;
    this.cost = null;
    this.heldCost = 0;
    this.reason = "";
    this.motionBeat = false;
  }

  /**
   * Whether the view is carried fast and steadily (a vehicle you drive, the aircraft you fly):
   * the arena says so every frame (vehicle audit, 2026-12-08). Then frames that alternate one
   * refresh apart (2, 3, 2, 3 on a 144 Hz panel) count as uneven as well. On foot they are
   * left alone (`jumpy`), but in a car at 30 m/s the world moves 42 cm in one frame and 62 in
   * the next, and the ground and the roadside shake with it: measured on the owner's Intel UHD
   * on the runway, three frames in four lasted a different time from the one before (58 a
   * second, a spread of 4 ms). On a beat every frame moves the world by the same step (48 a
   * second there). A beat taken so is let go when you get out: on foot the pacer starts again
   * from watching, as before.
   */
  setMotion(on: boolean) {
    if (on === this.moving) return;
    this.moving = on;
    if (!on && this.motionBeat) this.set(this.enabled);
  }

  /**
   * At every animation frame, with its time (ms): whether to draw this one. `adapt`: whether
   * the beat may change now (not while the island loads: those stalls are not the machine's
   * speed).
   */
  due(now: number, adapt = true): boolean {
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 2 && gap < 60) {
      this.gaps.push(gap);
      if (this.gaps.length > 600) this.gaps.shift();
      if (!this.refresh || ++this.sinceRefresh >= 20) this.measureRefresh();
    }
    if (!this.enabled || !this.refresh) {
      this.lastDrawn = now;
      return true;
    }
    const since = now - this.lastDrawn;
    if (since < (this.n - 0.5) * this.refresh) return false;
    this.lastDrawn = now;
    if (since < PACE.gap && adapt && now >= this.settleUntil)
      this.note(Math.max(1, Math.round(since / this.refresh)), now);
    return true;
  }

  /**
   * Animation frames come a whole number of refreshes apart: the refresh interval is the
   * middle of the shortest gaps among the last few hundred. Not the least of them: the browser
   * rounds and jitters the times it hands out (Chrome 158 on the owner's 144 Hz panel: 6.4 to
   * 7.4 ms about the true 6.94), and with a refresh read 8 % short every frame counted as a
   * refresh later than it was (2026-11-28: the pacer slowed the forest to every 6th).
   */
  private measureRefresh() {
    this.sinceRefresh = 0;
    const sorted = [...this.gaps].sort((a, b) => a - b);
    // (The third shortest: one stray gap, or two, is not the screen.)
    const anchor = sorted[Math.min(2, sorted.length - 1)]!;
    let from = 0,
      to = sorted.length;
    while (from < to && sorted[from]! < anchor * 0.85) from++;
    while (to > from && sorted[to - 1]! > anchor * 1.3) to--;
    const refresh = sorted[(from + to) >> 1]!;
    // No frames a refresh apart any more: another screen, or a machine too slow for any beat.
    // Either way what was learnt no longer holds: back to watching.
    if (this.n > 1 && refresh > this.refresh * 1.3) {
      const on = this.enabled;
      this.set(on);
    }
    this.refresh = refresh;
  }

  /**
   * After a frame is drawn: what it cost (ms), the script's time and the GPU's where the
   * browser measures it (null: not known). A faster beat is tried when the cost says so.
   */
  drawn(now: number, scriptMs: number, gpuMs: number | null) {
    if (!this.enabled || !this.refresh) return;
    if (gpuMs === null) this.cost = null;
    else {
      const cost = Math.max(scriptMs, gpuMs);
      this.cost = this.cost === null ? cost : this.cost + (cost - this.cost) / PACE.smooth;
    }
    if (this.n <= 1) return;
    const cost = this.cost;
    // The wait after a slowing. It is for the place the beat was slowed in: one clearly
    // lighter is another matter, and is not kept waiting.
    if (now < this.holdUntil && (cost === null || cost > this.heldCost * PACE.lighter)) {
      this.roomRun = 0;
      return;
    }
    // A beat whose last try failed waits its turn, unless this place is clearly lighter than
    // the one it failed in.
    const next = this.n - 1;
    if (
      now < (this.retryAt[next] ?? -Infinity) &&
      (cost === null || cost > (this.failCost[next] ?? Infinity) * PACE.lighter)
    ) {
      this.roomRun = 0;
      return;
    }
    if (cost === null) {
      // Not measured: a try now and then.
      if (now - this.slowedAt > PACE.probe) this.faster(now, "a try");
      return;
    }
    // Room for the next faster beat, or this beat leaves too few of the frames the machine
    // would make on its own (it took the beat in a heavier place than this one).
    const room = cost <= (this.n - 1) * this.refresh * PACE.room;
    // (Never to a beat the cost does not fit with a margin (`near`), other than none at all:
    // a faster beat whose interval the frame overruns is late at once and slowed again, and
    // the wait after it grows. In LA Shopping, 14–15 ms a frame on every 3rd, every 2nd was
    // tried every time the wait ran out; and standing there at 13.5–13.9 ms, just under
    // every 2nd's 13.9, it was tried and failed as well: the cost the browser measures is
    // not all of the frame.)
    const dear =
      Math.max(1, cost / this.refresh) / this.n < PACE.keep &&
      (this.n === 2 || cost <= (this.n - 1) * this.refresh * PACE.near);
    this.roomRun = room || dear ? this.roomRun + 1 : 0;
    if (this.roomRun >= PACE.roomFrames) this.faster(now, room ? "room" : "the beat cost too much");
  }

  private faster(now: number, why: string) {
    this.n--;
    this.took.length = 0;
    this.roomRun = this.slipping = this.lateFit = 0;
    this.fasterAt = now;
    this.triedCost = this.cost ?? 0;
    this.settleUntil = now + PACE.settle;
    this.reason = this.n === 1 ? `every refresh (${why})` : `every ${this.n} refreshes (${why})`;
  }

  /** A frame that took `k` refreshes. */
  private note(k: number, now: number) {
    const took = this.took;
    if (this.prevK && Math.abs(k - this.prevK) >= (this.moving ? 1 : 2)) this.jumps++;
    this.prevK = k;
    took.push(k);
    if (took.length < PACE.window) return;
    let late = 0,
      sum = 0;
    for (const t of took) {
      sum += t;
      if (t > this.n) late++;
    }
    const mean = sum / took.length,
      share = late / took.length,
      jumpy = this.jumps / took.length;
    took.length = 0;
    this.jumps = 0;
    // Unpaced, late frames that come evenly (3, 4, 3, 4 refreshes) are left as they are: a
    // beat is for frames that come unevenly (1, 6, 1, 6), and costs frames.
    if (share <= (this.n === 1 ? PACE.late : PACE.slip) || (this.n === 1 && jumpy < PACE.jumpy)) {
      this.slipping = 0;
      this.lateFit = 0;
      // Kept. A faster beat that has held this long was right: a later try at it need not
      // wait.
      if (this.fasterAt > this.slowedAt && now - this.fasterAt > PACE.settled) {
        this.retryMs[this.n] = PACE.hold;
        this.failCost[this.n] = Infinity;
      }
      return;
    }
    // Frames come late. A beat is slowed only when it is missed two windows running, or by
    // nearly every frame; one just tried (`trial`) is judged the same way, once it has
    // settled, and its failing makes the next try wait longer.
    const tried = now - this.fasterAt < PACE.trial;
    this.slipping++;
    // (Unpaced, two windows too, and the lighter of the two is the machine's speed: put down
    // in a town that is still streaming in, the forest read as every 5th refresh for one
    // second, and was held there for ten.)
    const lighter = Math.min(mean, this.slipping > 1 ? this.slipMean : Infinity);
    this.slipMean = mean;
    if (this.n === 1 && this.slipping < 2) return;
    if (this.n > 1 && share < PACE.lost && this.slipping < 2) return;
    // A beat that was held, and that the frame's cost fits: the late frames are not for want
    // of a slower beat (a town streaming in at speed, a screen opened over the game), and a
    // slower one would only take frames from the seconds after. Kept, unless the frames
    // already last nearly as long as on the slower beat (the cost the browser measures is
    // then not all of it, and the slower beat costs little).
    // But late frames on a beat the cost fits, window after window, are the beat's own: on
    // the owner's Intel UHD, twenty minutes into a session, Downtown made 52 even frames a
    // second unpaced (3 or 4 refreshes each) and 40 on every 3rd refresh, unevenly, at the
    // same cost. Let go: unpaced, the beat is taken again only if the frames come unevenly.
    if (
      this.n > 1 &&
      !tried &&
      this.cost !== null &&
      this.cost <= this.n * this.refresh * PACE.room
    ) {
      if (++this.lateFit >= PACE.letGo) {
        this.n = 1;
        this.slipping = this.lateFit = this.prevK = 0;
        this.slowedAt = now;
        this.reason = "every refresh (a beat's frames came later than their cost)";
        return;
      }
      if (mean < this.n + PACE.fits) return;
    }
    // The beat the machine does keep, if it leaves enough of the frames it makes now.
    const slowest = Math.max(1, Math.floor(PACE.slowest / this.refresh));
    // (One step from a beat that was held or tried; from none, or one lost altogether,
    // straight to what the frames' own times say.)
    const jump = this.n === 1 || (share >= PACE.lost && !tried);
    const speed = this.n === 1 ? lighter : mean;
    const want = Math.min(slowest, Math.max(this.n + 1, jump ? Math.ceil(speed - 0.25) : 0));
    if (want <= this.n || speed / want < PACE.keep) return;
    if (this.n === 1 && speed < PACE.from) return;
    // A failed try: the next at that beat waits, twice as long as the last (and not where
    // the cost is what it was here).
    if (tried) {
      const b = this.n;
      this.retryMs[b] = Math.min(PACE.holdMax, (this.retryMs[b] ?? PACE.hold) * 2);
      this.retryAt[b] = now + this.retryMs[b]!;
      this.failCost[b] = this.triedCost;
    }
    // (Taken unpaced while driving or flying: for the motion's sake, let go on foot.)
    if (this.n === 1) this.motionBeat = this.moving;
    this.n = want;
    this.slipping = this.lateFit = 0;
    this.slowedAt = now;
    // Any slowing: a short wait before a faster beat (for this place: see `drawn`).
    this.holdUntil = now + PACE.hold;
    this.heldCost = this.cost ?? 0;
    // The try is over: the beat it falls back to is held, and judged as any held beat. (Taken
    // for the try for the rest of `trial`, one failed try at every 2nd on the owner's Intel
    // UHD cascaded to every 4th and 5th in six seconds, the wait doubling at each step.)
    this.fasterAt = -Infinity;
    this.reason = `every ${this.n} refreshes`;
  }
}
