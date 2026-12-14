import {
  brFootOf,
  type BrFoot,
  type DropBody,
  type DropInput,
  type DropPhase,
} from "../../src/lib/fps/br/drop";

export { brFootOf, type BrFoot };

function same(a: BrFoot, b: BrFoot) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** `target` becomes a copy of `body` (same object: the room and the views hold it). */
function setBody(target: DropBody, body: DropBody) {
  for (const key of Object.keys(target) as (keyof DropBody)[])
    if (!(key in body)) delete target[key];
  Object.assign(target, body);
}

/** A step on foot the match took this tick (match.ts stepBrMatch sets `seat.moved`). */
export type BrMoved = { input: DropInput; to: BrFoot };

/**
 * The steps the room guessed for a player on foot, replaced by their real inputs when those land
 * (owner, 2026-12-12: "Going A/D still pushes and gives a lagg swing").
 *
 * When a player's input is late the room bridges the tick with their held movement (br-input.ts)
 * and, when the late input lands, skips it: the count of steps stays the player's own. That was
 * right only while the held keys were still the keys: a strafe from A to D that changed in the
 * gap was stepped the old way by the room and the new way by the player, and the snapshot pulled
 * them a step and a half sideways (a strafe step is 17 cm, 33 cm between the two). At ordinary
 * Wi-Fi jitter that was 20 to 50 times a minute while strafing, and over a hundred with a late
 * packet now and then (tests/br-sprint-reconcile.test.ts).
 *
 * Now the room keeps, while any guess is owed, the body as the player's real inputs alone leave
 * it (`clean`, from the body before the first guess). Each late input that pays a guess back is
 * stepped on `clean` in its place, and the body everyone sees becomes `clean` with only the guesses
 * still owed after it. The owner is sent `clean` itself, with no steps to skip: their replay of
 * the inputs the room has not seen ends exactly where their own prediction stands, whatever the
 * guesses were. Anything but plain steps on foot (another phase, a fall that hurts, a push by a
 * car) ends the record, and the room falls back to the skip count (`lead`) as before.
 *
 * The countdown's warm-up (match.ts stepWarmup) was left out at first: tapping A/D there still
 * pulled the player back 10 to 85 times in 40 s on the real room bundle (owner, 2026-12-12:
 * "laggs from the start in the 2 minute wait countdown"). It is in now: 0 to 3. It walks players
 * on the match's own world, `state.solid` (match.ts matchWorld), as the match does.
 */
export class BrGuessedSteps {
  private clean: DropBody | null = null;
  private guesses: DropInput[] = [];
  private expect: BrFoot | null = null;
  private start: DropBody | null = null;

  /** The body the owner's client is sent while guesses are owed (no `lead` with it). */
  get view(): DropBody | null {
    return this.clean;
  }

  private drop() {
    this.clean = null;
    this.guesses = [];
    this.expect = null;
  }

  /**
   * Before the tick's step. `paid`: the late inputs the queue skipped this tick to pay guesses
   * back (oldest first), as the match would step them (match.ts brFootInput).
   */
  before(
    body: DropBody,
    bridged: boolean,
    paid: readonly DropInput[],
    step: (body: DropBody, input: DropInput) => DropPhase | null,
  ) {
    this.start = null;
    if (this.clean && (!this.expect || !same(brFootOf(body), this.expect))) this.drop();
    if (this.clean && paid.length) {
      const clean = this.clean;
      for (const input of paid) {
        if (step(clean, input) !== null || clean.phase !== "ground") return this.drop();
        this.guesses.shift();
      }
      const next = { ...clean };
      for (const input of this.guesses)
        if (step(next, input) !== null || next.phase !== "ground") return this.drop();
      setBody(body, next);
    }
    if (bridged && !this.clean && body.phase === "ground") this.start = { ...body };
  }

  /**
   * After the tick's step. `moved`: the plain step on foot the match took (else null), `lead`:
   * the bridged ticks the queue still owes.
   */
  after(
    body: DropBody,
    bridged: boolean,
    moved: BrMoved | undefined,
    lead: number,
    step: (body: DropBody, input: DropInput) => DropPhase | null,
  ) {
    const plain = !!moved && same(brFootOf(body), moved.to);
    if (!plain) return this.drop();
    if (bridged) {
      if (!this.clean) {
        if (!this.start) return;
        this.clean = this.start;
      }
      this.guesses.push(moved.input);
    } else if (this.clean) {
      if (step(this.clean, moved.input) !== null || this.clean.phase !== "ground")
        return this.drop();
    }
    this.start = null;
    if (!this.clean) return;
    // Owed ticks this record does not hold (bridged before it began, or let go by the queue).
    if (this.guesses.length !== lead || !this.guesses.length) return this.drop();
    this.expect = moved.to;
  }
}
