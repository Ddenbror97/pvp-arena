import { brRewindMs } from "../../src/lib/fps/br/lag";
import { brInputActs as acts, type BrInput } from "../../src/lib/fps/br/match";
import { BrGuessedDrive } from "./br-guessed-drive";
import { BrGuessedSteps } from "./br-guessed-steps";

const MAX_BACKLOG = 8;
/**
 * Inputs kept waiting behind the one a tick takes. The client sends one a tick and the room
 * applies one a tick, so a backlog left by a network burst never drained by itself: every
 * later input, and every shot, waited behind it (up to MAX_PACKET_AGE_MS) for the rest of the
 * match (netcode audit 2026-11-11; the fault 1v1 had on 2026-11-01). Over this depth, a tick
 * skips one input that only repeats held movement: the player gives up one step of a burst
 * (reconciled like any correction), never an action, and is back on time within a few ticks.
 */
const TARGET_BACKLOG = 1;
const MAX_PACKET_AGE_MS = 200;
/**
 * How long a gap in a player's inputs is bridged with their held movement (2026-11-30, the
 * owner's friend "was lagging" in a match: was 100 ms). On a jittery link (a 220 ms late packet
 * every 25th, ±80 ms) gaps over 100 ms stopped the body for everyone, 37 times in 30 s, and the
 * burst that followed was cut back to time: the player stood, then jumped ahead. A bridged
 * tick is paid back when the late inputs arrive: as many repeated-movement inputs as ticks were
 * bridged are skipped (never an action), so the room's count of steps stays the player's own.
 */
const HOLD_MS = 250;
/**
 * How long bridged ticks stay owed while none of them is paid back (owner, 2026-12-12: "lag
 * while running … randomly stops … W is disconnecting, unsynced"). Until now the debt was let go
 * the first tick the queue ran empty, taken for a pause. But on a link with ordinary jitter the
 * late inputs land a tick or two apart: the queue ran empty between them, the debt was let go,
 * and the snapshot's `lead` fell to 0 while the room still stood a step ahead (the client put
 * you a sprint step forward), then the backlog drain skipped the next late input with nothing
 * owed (a step back). About every second and a half at a sprint on a Wi-Fi-like link
 * (tests/br-sprint-reconcile.test.ts). Now a drain pays the debt like any late input, and the
 * debt is let go only when nothing has paid it for this long: a player who really stopped
 * sending (a hidden tab) is not skipped for long on return.
 */
const OWED_FORGET_MS = 1000;

/** Short packet gaps must not turn held movement into stop/start walking. */
export class BrInputQueue {
  private queue: { input: BrInput; at: number; viewMs: number }[] = [];
  private held: { input: BrInput; at: number; clock: number } | null = null;
  /** Inputs skipped to drain a backlog, and how long the last taken input waited (telemetry). */
  skipped = 0;
  lastWaitMs = NaN;
  /**
   * What the last `take` did with the debt: whether it bridged a gap with held movement (a guess
   * at the input still on its way), and the late inputs it skipped to pay bridged ticks back,
   * oldest first. The room re-runs its guessed steps with these (br-guessed-steps.ts).
   */
  bridged = false;
  paid: BrInput[] = [];
  /** The room's guessed steps for this player, until their real inputs replace them. */
  readonly guessed = new BrGuessedSteps();
  /** The same for the vehicle this player drives (br-guessed-drive.ts). */
  readonly drive = new BrGuessedDrive();
  /** Ticks bridged with held movement not yet paid back by skipping a late input. */
  private owed = 0;
  /** Room clock when the debt began or was last paid down (OWED_FORGET_MS). */
  private owedAt = 0;
  /**
   * The inputs after the last one taken that the room has already stood in for with held
   * movement (bridged ticks not yet paid back). Sent with the snapshot (match.ts `you.lead`): the
   * client replays its unacknowledged inputs after these, not over them, or a bridged gap put a
   * player one step ahead and the paid-back input pulled them back (a sprint step is 25 cm).
   */
  get lead() {
    return this.owed;
  }

  /**
   * `viewMs`: how old the sender's picture of the others was when this arrived (lag.ts
   * brViewLookbackMs, from the room's own round-trip measurement).
   */
  push(input: BrInput, at: number, viewMs = 0) {
    this.queue.push({ input, at, viewMs });
    if (this.queue.length > MAX_BACKLOG) this.carry(this.queue.shift()!.input);
  }

  /**
   * One-shot requests of an input dropped unapplied (too old, or over the backlog), handed to
   * the next input taken. A weapon switch sent once on a key press was lost with its packet,
   * and the gun stayed in the hand (owner, 2026-11-29: "cant switch weapon from AWP to AK").
   * Shots and jumps are not carried: a late one would land somewhere the player no longer is.
   */
  /**
   * The room dropped `steps` ticks of its time after a stall too long to catch up on
   * (room-clock.ts): the inputs of those ticks go with them, oldest first (their one-shot
   * requests carried), instead of staying as a backlog that the drain then cut one at a time.
   */
  lose(steps: number) {
    for (let i = 0; i < steps && this.queue.length; i++) this.carry(this.queue.shift()!.input);
  }

  private pending: Pick<BrInput, "slot" | "reload" | "jumpOut" | "deploy"> = {};
  private carry(input: BrInput) {
    if (input.slot !== undefined) this.pending.slot = input.slot;
    if (input.reload) this.pending.reload = true;
    if (input.jumpOut) this.pending.jumpOut = true;
    if (input.deploy) this.pending.deploy = true;
  }

  /**
   * `catchUp`: steps the room still runs in this firing after this one (room-clock.ts). Inputs
   * that waited through a stall of the room are those steps' own, not a backlog to drain.
   */
  take(clock: number, now: number, catchUp = 0): BrInput | undefined {
    while (this.queue.length && now - this.queue[0]!.at > MAX_PACKET_AGE_MS)
      this.carry(this.queue.shift()!.input);
    // Nothing has paid the debt for a second: a pause, not a late burst (the inputs that would
    // pay it back are not coming).
    if (this.owed > 0 && clock - this.owedAt > OWED_FORGET_MS) this.owed = 0;
    this.bridged = false;
    if (this.paid.length) this.paid = [];
    let next = this.queue.shift();
    // The late inputs of a bridged gap: their steps were taken already, with held movement.
    while (next && this.owed > 0 && this.queue.length > 0 && !acts(next.input)) {
      this.owed--;
      this.owedAt = clock;
      this.skipped++;
      this.paid.push(next.input);
      next = this.queue.shift()!;
    }
    if (next && this.queue.length > TARGET_BACKLOG + catchUp && !acts(next.input)) {
      this.skipped++;
      // (A step the room took ahead with held movement, if it owes one: paid back here too.)
      if (this.owed > 0) {
        this.owed--;
        this.owedAt = clock;
        this.paid.push(next.input);
      }
      next = this.queue.shift()!;
    }
    this.lastWaitMs = next ? now - next.at : NaN;
    if (next) {
      const p = this.pending;
      if (p.slot !== undefined || p.reload || p.jumpOut || p.deploy) {
        // A later request of its own wins (a newer switch replaces a lost one).
        next = {
          ...next,
          input: {
            ...next.input,
            ...(p.slot !== undefined && next.input.slot === undefined ? { slot: p.slot } : {}),
            ...(p.reload ? { reload: true } : {}),
            ...(p.jumpOut ? { jumpOut: true } : {}),
            ...(p.deploy ? { deploy: true } : {}),
          },
        };
        this.pending = {};
      }
      this.held = { input: next.input, at: next.at, clock };
      // Shots rewind by the sender's view plus the time this input waited here for its tick.
      return { ...next.input, rewindMs: brRewindMs(next.viewMs, now - next.at) };
    }
    const held = this.held;
    if (!held || clock - held.clock > HOLD_MS || now - held.at > HOLD_MS) return undefined;
    if (this.owed++ === 0) this.owedAt = clock;
    this.bridged = true;
    // Only continuous controls survive a gap. Never repeat a shot, jump, reload,
    // plane exit or weapon selection. One room tick still grants one movement step.
    const input = { ...held.input };
    delete input.slot;
    delete input.rewindMs;
    return { ...input, fire: false, jump: false, jumpOut: false, deploy: false, reload: false };
  }
}
