import {
  brDriveOf,
  type BrDrive,
  type DriveInput,
  type Vehicle,
} from "../../src/lib/fps/br/vehicles";

export { brDriveOf, type BrDrive };

function same(a: BrDrive, b: BrDrive) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** `target` becomes a copy of `v` (same object: the match, its world and the views hold it). */
function setVehicle(target: Vehicle, v: Vehicle) {
  for (const key of Object.keys(target) as (keyof Vehicle)[]) if (!(key in v)) delete target[key];
  Object.assign(target, v);
}

/** A step of a driven vehicle the match took this tick (match.ts stepVehicles sets `seat.drove`). */
export type BrDrove = { input: DriveInput; to: BrDrive };

/** A step that leaves the record: a crash, or the vehicle flooded or wrecked. */
const rough = (impact: number, v: Vehicle) => impact !== 0 || !!v.drowned || v.destroyed;

/**
 * The steps the room guessed for a driver, replaced by their real inputs when those land (owner,
 * 2026-12-14: "it feels laggy driving a motorbike and going left/right").
 *
 * The same as br-guessed-steps.ts does on foot. A driver's late input is bridged by the room with
 * the keys they held (br-input.ts), and skipped when it lands. When the steering changed in that
 * gap (A to D in a weave), the room turned the wheel the old way for a tick and the player the new
 * way, and the snapshot swung the bike's heading back by up to 13° (and a car's by 7°), a dozen
 * times in 20 s over a link with a late packet now and then (tests/br-guessed-drive.test.ts).
 *
 * Now the room keeps, while any guess is owed, the vehicle as the driver's real inputs alone leave
 * it (`clean`, from the vehicle before the first guess). Each late input that pays a guess back is
 * stepped on `clean` in its place, and the vehicle everyone sees becomes `clean` with only the
 * guesses still owed after it. The driver is sent `clean` as their vehicle's row, with no steps
 * to skip: their replay ends exactly where their own prediction stands. A crash, a shot, a push,
 * getting out or anything but the driver's own steps ends the record, and the room falls back to
 * the skip count (`lead`) as before.
 */
export class BrGuessedDrive {
  private clean: Vehicle | null = null;
  private guesses: DriveInput[] = [];
  private expect: BrDrive | null = null;
  private start: Vehicle | null = null;

  /** The vehicle the driver is sent while guesses are owed (no `lead` with it). */
  get view(): Vehicle | null {
    return this.clean;
  }

  private drop() {
    this.clean = null;
    this.guesses = [];
    this.expect = null;
  }

  /**
   * Before the tick's step. `v`: the vehicle the seat drives (else undefined); `paid`: the late
   * inputs the queue skipped this tick to pay guesses back (oldest first).
   */
  before(
    v: Vehicle | undefined,
    bridged: boolean,
    paid: readonly DriveInput[],
    step: (v: Vehicle, input: DriveInput) => number,
  ) {
    this.start = null;
    if (!v) return this.drop();
    if (this.clean && (this.clean.id !== v.id || !this.expect || !same(brDriveOf(v), this.expect)))
      this.drop();
    if (this.clean && paid.length) {
      const clean = this.clean;
      for (const input of paid) {
        if (rough(step(clean, input), clean)) return this.drop();
        this.guesses.shift();
      }
      const next = { ...clean };
      for (const input of this.guesses) if (rough(step(next, input), next)) return this.drop();
      setVehicle(v, next);
    }
    if (bridged && !this.clean && !rough(0, v)) this.start = { ...v };
  }

  /**
   * After the tick's step. `drove`: the driver's step the match took (else undefined), `lead`:
   * the bridged ticks the queue still owes.
   */
  after(
    v: Vehicle | undefined,
    bridged: boolean,
    drove: BrDrove | undefined,
    lead: number,
    step: (v: Vehicle, input: DriveInput) => number,
  ) {
    const plain = !!v && !!drove && same(brDriveOf(v), drove.to);
    if (!plain) return this.drop();
    if (bridged) {
      if (!this.clean) {
        if (!this.start || this.start.id !== v.id) return;
        this.clean = this.start;
      }
      this.guesses.push(drove.input);
    } else if (this.clean) {
      if (rough(step(this.clean, drove.input), this.clean)) return this.drop();
    }
    this.start = null;
    if (!this.clean) return;
    // Owed ticks this record does not hold (bridged before it began, or let go by the queue).
    if (this.guesses.length !== lead || !this.guesses.length) return this.drop();
    this.expect = drove.to;
  }
}
