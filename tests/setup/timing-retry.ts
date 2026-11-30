/**
 * For the files that assert wall-clock timings against a real match server over real
 * WebSockets (latencies, snapshot counts, tick budgets). A shared CI machine stalls for a
 * moment now and then, and one such stall fails a run that has nothing wrong with it: of the
 * 44 CI runs that completed between 2026-11-28 and 2026-11-30, 10 failed on these tests
 * alone, each a 33-minute run and its rerun (claude/optimization-investigation-2026-11-30.md).
 *
 * In CI a failed test in these files is tried up to twice more. The limits themselves stay as
 * they are: a regression fails all three attempts and still fails the run. Outside CI nothing
 * is retried, so a failure at a desk is seen the first time.
 *
 * Only for tests that make their own room or runtime on every attempt, as these files do.
 */
export const TIMING_RETRY = { retry: process.env["CI"] ? 2 : 0 } as const;
