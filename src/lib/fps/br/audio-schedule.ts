/**
 * Web Audio parameters that are written every frame, without their schedules growing (final
 * performance audit, 2026-12-07; owner's brief: "do FPS and frame times degrade over time?").
 *
 * Setting `param.value` is, in Chrome, also a `setValueAtTime` at the context's clock: one more
 * event on the parameter's schedule. Chrome drops events as the clock passes them. While a
 * context is suspended its clock stands still and nothing is passed: every write is kept, and
 * each new one is held against all the others (Chromium audio_param_handler.cc, InsertEvent).
 * A context is suspended until the page has had a click or a key (a match reloaded and watched
 * rather than played; anybody away from the keyboard) and whenever the browser stops it.
 *
 * The listener's place and facing are nine such parameters, written every frame whether the
 * context runs or not. Measured on the owner's laptop (Chrome 158, Intel UHD), on a page that
 * had had no input: after 45 minutes those nine writes took 21.7 ms of every frame; the
 * frame's script had gone from 8.0 ms (at 8 minutes) to 30 ms, and was 10.7 to 11.3 ms with
 * the schedules cleared before each write; the frame pacer had stepped from 48 fps down to 36
 * and then 29 for it. With the context running, as a player's is once they have clicked,
 * Chrome 158 keeps the schedules short itself (24,000 writes over 100 s: 0.7 µs each, first to
 * last), so this is the cost of a page whose sound has not started, not of every match.
 *
 * `placeParam` puts a parameter at a value now with nothing left on its schedule, and only
 * when the value is a new one: for a parameter that only ever jumps (the listener's).
 * A value that is approached (`setTargetAtTime`) is asked for by callers that first check the
 * context runs (aircraft-audio.ts, vehicle-audio.ts, br-audio.ts: ambience, shore, mine).
 */
export function placeParam(param: AudioParam, last: Float64Array, slot: number, value: number) {
  if (last[slot] === value) return;
  last[slot] = value;
  // (From 0: every event, the ones before now too. They are what is never rendered.)
  param.cancelScheduledValues(0);
  param.value = value;
}
