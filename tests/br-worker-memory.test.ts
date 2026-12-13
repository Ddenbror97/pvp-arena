import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * The battle royale's Worker under Cloudflare's 128 MB an isolate (owner, 2026-11-28: players
 * hung in "waiting for game server" after every deploy; the logs said the room's isolate had
 * exceeded its memory while it built the island).
 *
 * scripts/br/worker-memory/measure.mjs starts the real Worker bundle in workerd, opens two
 * rooms as players do, runs their matches through the warm-up, the flight and the landing
 * into the ground game, and reads the isolate's heap over the inspector. This is the budget:
 * the island grows with every map change, and the next megabytes must fail here, not in a
 * deployed room. (Until 2026-12-09 the matches stopped in the flight, before anyone landed:
 * the ground game, its loot, doors, glass and fights, holds about 2.5 MB more than that
 * measured. Two matches held 110.5 MB there, over the budget, until the collision stamps a
 * byte each and the bake's pages read in place took 3.6 MB off: 106.8.)
 *
 * The isolate's tree cache is full first (--trees=all), as in an isolate that has run matches
 * all over the island: 5.45 MB of trees, about 3 MB more than a fresh isolate's two matches
 * make. With it two matches held 110.2 MB; each match's ground loot held compact (2026-12-09,
 * about 2 MB a match) brings them to 105.6.
 */
type Match = {
  phase: string;
  tick: number;
  aboard: number;
  landed: number;
  alive: number;
  lootTaken: number;
  doorsOpened: number;
  panesBroken: number;
  damage: number;
  kills: number;
};
type Report = {
  island?: { source: string; ms: number };
  bakeUnusable?: { reason: string };
  files: string[];
  lowMB: number;
  peakMB: number;
  /** After a full collection (the inspector's), with the matches running. */
  retainedMB?: number;
  /** The same once every player left and the rooms let their matches go. */
  cleanupRetainedMB?: number;
  match?: { phase: string };
  matches?: Match[];
  stages: Array<{ stage: string; lowMB: number; peakMB: number; request?: { meanMs: number } }>;
};
/**
 * What the isolate may hold with two matches running (MB): 12 under the limit. (104 until
 * 2026-12-05, the map then holding 103.2; the hospital quarter and Skyline's three towers, 3,730
 * placements, 516 doors and 5,000 panes more, hold 106.4; owner, 2026-12-05: 108 for the ring's
 * 18 recoloured infill buildings, which hold 106.8 to 107.2. Owner, 2026-12-09: kept at 108
 * when the test moved into the ground game and the full tree cache; two matches there hold
 * 105.6 with the loot held compact. Owner, 2026-12-10: 116 for the bots' pathfinding, each
 * match's own searches and remembered steps, about 3 MB a match: two matches hold ~114.
 * 2026-12-12: two matches held 115.9 (over, CI red); the Worker minified as deployed (its source
 * 6.5 → 1.9 MB), the path searches' x/z columns dropped (0.75 MB a match) and an ended match let
 * go of: 110.0 after a full collection. A match is about 4.4 MB more (5.3 before): five held
 * 122.5, where four held 126.4 before. 2026-12-13: the collision boxes kept once per model and
 * the cell lists gap-coded (bake format 3, exact): 28.8 MB less, two matches hold 80.7, six 99.1.
 * The budget stays 116.)
 */
const HELD_BUDGET_MB = 116;

it("loads the baked island and holds two matches inside the budget through the ground game", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "scripts/br/worker-memory/measure.mjs",
      "--rooms=2",
      "--active=1800",
      "--cleanup",
      "--trees=all",
      "--limit=0",
      "--json",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const report = JSON.parse(stdout.slice(stdout.indexOf("{\n"))) as Report;
  // The island came from the deployment's bake: nothing built in the room, and the 5 MB
  // collision file (22 MB once parsed) never read.
  expect(report.bakeUnusable).toBeUndefined();
  expect(report.island?.source).toBe("baked");
  expect(report.files).toContain("/fps/br/server/island-v3.json");
  expect(report.files).not.toContain(WORLD_ASSETS.collision);
  expect(report.files).not.toContain(WORLD_ASSETS.height);
  // A cold room is ready in about half a second here (ten when it built the island).
  expect(report.island!.ms).toBeLessThan(4_000);
  // Both matches came down and played (fixed seeds, so the same matches each run): everyone
  // left the plane and landed, and in the minute after the last landing the bots had taken
  // loot, opened doors, broken windows and fought. Numbers taken without that are not the
  // budget's.
  expect(report.matches).toHaveLength(2);
  for (const m of report.matches!) {
    expect(m.phase).toBe("active");
    expect(m.aboard).toBe(0);
    // (A few may be on a ladder, a line or a lift, not on the ground, at the last tick.)
    expect(m.landed).toBeGreaterThan(90);
    expect(m.lootTaken).toBeGreaterThan(50);
    expect(m.doorsOpened).toBeGreaterThan(50);
    expect(m.panesBroken).toBeGreaterThan(0);
    expect(m.damage).toBeGreaterThan(100);
    expect(m.kills).toBeGreaterThan(0);
  }
  // The budget, in the ground game: the stage's lowest sample (as always), and what a full
  // collection leaves.
  expect(report.lowMB).toBeGreaterThan(40);
  expect(report.lowMB).toBeLessThan(HELD_BUDGET_MB);
  expect(report.retainedMB).toBeLessThan(HELD_BUDGET_MB);
  // Once everybody left, each room let its match go: the isolate holds the island (and the
  // caches it shares), not the matches (each about 2 MB in the ground game with its loot held
  // compact; 4 MB before).
  expect(report.cleanupRetainedMB).toBeLessThan(report.retainedMB! - 2 * 1.2);
  // A coarse guard on the rooms' work: a tick of one room well inside half a tick's time.
  const active = report.stages.find((s) => s.stage === "active")!;
  expect(active.request!.meanMs).toBeLessThan(TICK_MS / 2);
}, 420_000);

it("creates, ends and lets go of match after match, keeping nothing of them", async () => {
  // A room isolate lives for many matches: each one's memory must go with it (the matches
  // have new ids, so new seeds, loot and bots, each time).
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "scripts/br/worker-memory/measure.mjs",
      "--rooms=1",
      "--ticks=900",
      "--cleanup",
      "--cycles=3",
      "--trees=all",
      "--limit=0",
      "--json",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const report = JSON.parse(stdout.slice(stdout.indexOf("{\n"))) as Report & {
    cycles: Array<{ retainedMB: number; cleanupRetainedMB: number }>;
  };
  expect(report.cycles).toHaveLength(3);
  const [first, ...rest] = report.cycles;
  for (const c of report.cycles) expect(c.retainedMB - c.cleanupRetainedMB).toBeGreaterThan(0.5);
  for (const c of rest) {
    expect(Math.abs(c.cleanupRetainedMB - first!.cleanupRetainedMB)).toBeLessThan(0.75);
    expect(Math.abs(c.retainedMB - first!.retainedMB)).toBeLessThan(1);
  }
}, 300_000);

it("keeps the bake when a file of it fails for a while, asking for that file again", async () => {
  // Production, 2026-12-02: the 16 MB first chunk answered 500 now and then, and the room
  // started the island over until one try went through (six minutes at 99 %).
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "scripts/br/worker-memory/measure.mjs",
      "--rooms=1",
      "--ticks=60",
      "--limit=0",
      "--fail=3",
      "--json",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const report = JSON.parse(stdout.slice(stdout.indexOf("{\n"))) as Report;
  expect(report.bakeUnusable).toBeUndefined();
  expect(report.island?.source).toBe("baked");
  // Each file of the bake arrived once: nothing was downloaded again from the start.
  expect(new Set(report.files).size).toBe(report.files.length);
}, 180_000);
