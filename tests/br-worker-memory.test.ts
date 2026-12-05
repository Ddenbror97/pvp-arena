import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

/**
 * The battle royale's Worker under Cloudflare's 128 MB an isolate (owner, 2026-11-28: players
 * hung in "waiting for game server" after every deploy; the logs said the room's isolate had
 * exceeded its memory while it built the island).
 *
 * scripts/br/worker-memory/measure.mjs starts the real Worker bundle in workerd, opens two
 * rooms as players do, runs their matches from the warm-up into the flight and reads the
 * isolate's heap over the inspector. This is the budget: the island grows with every map
 * change, and the next megabytes must fail here, not in a deployed room.
 */
type Report = {
  island?: { source: string; ms: number };
  bakeUnusable?: { reason: string };
  files: string[];
  lowMB: number;
  peakMB: number;
  match?: { phase: string };
  stages: Array<{ stage: string; lowMB: number; peakMB: number }>;
};
/**
 * What the isolate may hold with two matches running (MB): 21 under the limit. (104 until
 * 2026-12-05, the map then holding 103.2; the hospital quarter and Skyline's three towers, 3,730
 * placements, 516 doors and 5,000 panes more, hold 106.4; owner, 2026-12-05: 108 for the ring's
 * 18 recoloured infill buildings, which hold 106.8 to 107.2.)
 */
const HELD_BUDGET_MB = 108;

it("loads the baked island without building it and holds two matches inside the budget", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["scripts/br/worker-memory/measure.mjs", "--rooms=2", "--ticks=5400", "--limit=0", "--json"],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const report = JSON.parse(stdout.slice(stdout.indexOf("{\n"))) as Report;
  // The island came from the deployment's bake: nothing built in the room, and the 5 MB
  // collision file (22 MB once parsed) never read.
  expect(report.bakeUnusable).toBeUndefined();
  expect(report.island?.source).toBe("baked");
  expect(report.files).toContain("/fps/br/server/island-v2.json");
  expect(report.files).not.toContain(WORLD_ASSETS.collision);
  expect(report.files).not.toContain(WORLD_ASSETS.height);
  // A cold room is ready in about half a second here (ten when it built the island).
  expect(report.island!.ms).toBeLessThan(4_000);
  // Both matches ran through the warm-up.
  expect(["plane", "active"]).toContain(report.match?.phase);
  expect(report.lowMB).toBeGreaterThan(40);
  expect(report.lowMB).toBeLessThan(HELD_BUDGET_MB);
}, 180_000);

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
