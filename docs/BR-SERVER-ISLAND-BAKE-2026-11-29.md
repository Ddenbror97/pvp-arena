# BR: the match server no longer builds the island (2026-11-29)

Owner, 2026-11-28: "We are still getting stuck in the air after battle royale updates 'waiting for game server' … we keep getting the same problem over and over with cloudflare. investigate and solve permanent."

Branch `fix/br-server-bake-2026-11-29`. Needs **the site and the BR Worker** deployed, the site first.

## Cause

Cloudflare resets an isolate that holds more than 128 MB, and every BR room shares one isolate with the island. Measured in the real runtime (workerd), not in Node:

- A cold room **built the island in the isolate**: the layout, every model's doorways and every building's loot spots, from the 5 MB collision file (22 MB once parsed). Ten seconds of work. With the JS heap capped at 48, 64, 80 or 96 MB, `main`'s Worker dies of "JavaScript heap out of memory" during that build: it needs more than 96 MB of live JS heap at some moment, next to about 75 MB of buffers. The room was reset, the client's retry started the same build, and it was reset again.
- #400–#402 moved the collision tables to the build. The room still parsed the collision file and still computed the layout, the doors and the loot, so the cold start still did not fit.
- **A second fault, added by #401:** to save about 1 MB the room kept only 64 generated tree cells (of 1,600). The rooms then generated the same cells over and over, and **a tick took four to five times as long** (three rooms: mean 0.96 → 4.5 ms in the flight and landing, p99 3.3 → 12.4 ms). CI did not show it: since #401 the Worker tests failed earlier, for another reason (below).

The memory came on gradually: the island has grown with every map change (1.37 M collision boxes in early November, 1.71 M now, 108,000 window panes), and no test measured the Worker's memory.

## Fix

1. **The whole island is worked out by the deployment build** (`scripts/br/bake-server-world.mjs`, run by `vite build`) and published as binary sections under `public/fps/br/server/`. A cold room downloads them and assembles the island; it computes nothing and never reads the collision file (`src/lib/fps/br/server-island.ts`, `workers/fps/br.ts` `loadIsland`).
2. **Less is kept for the match:**
   - the sections read once (the full layout, the tree clearings) are in a chunk of their own, freed after assembly;
   - loot spots stay packed (they were 35,000 objects);
   - the loot roll's room test reads flat boxes (it made a row array per box through a proxy);
   - the road-surface index is flat arrays (it was about 6 MB of objects in Node; the client gains the same).
3. **Every tree cell may stay generated again** (all 1,600 are a few megabytes; the three-room run had 823 cells in 2.9 MB). The collision cell cache stays at #400's 512 KB: 4 MB made no measurable difference to a tick.
4. **A budget in the test suite** (`tests/br-worker-memory.test.ts`): the real Worker bundle in workerd, two rooms, matches run from the warm-up into the flight, the isolate's heap read over the inspector. It fails when the isolate holds more than 104 MB, or when the island is not loaded from the bake.
5. **One log line per cold start**, `br_island_loaded` (source, milliseconds), and `br_island_bake_unusable` if a room ever has to build the island itself.

The bake decides nothing about the island: it stores what the normal build arrives at, and the room runs the same assembly code on the stored values. The bake script restores its own output and compares it with the island it just built before it writes a file; `tests/br-server-island.test.ts` compares more (below).

If the bake cannot be read (a site deployed without it), the room builds the island as before and logs `br_island_bake_unusable`. That path is the one that does not fit, so the log line is an alarm, not a normal state.

## Measurements

`node scripts/br/worker-memory/measure.mjs --rooms=N --ticks=5400`: workerd through Miniflare, the real Worker bundle, rooms opened as players open them, matches run from the warm-up into the flight. MB are JS heap in use + ArrayBuffers. The runtime has no forced collection, so "held" is the lowest sample late in a stage, with the JS heap capped (48 MB) so the collector runs often: a close estimate, not an exact figure.

| | `main` (40fa3035, #402) | This branch |
|---|---|---|
| Cold start: until the island is in | 10.3 s | 0.55–0.95 s |
| Cold start: worked out in the room | layout, doorways, loot spots | nothing |
| JS heap capped at 48 MB | dies during the cold start (also at 64, 80 and 96 MB) | runs three rooms |
| Highest sample, no cap, cold start | 285.7 MB | 92.4 MB |
| Highest sample, no cap, two matches running | 141.6 MB | 135.2 MB |
| Held, 48 MB cap: 1 / 2 / 3 rooms | cannot run | 88.2 / 91.8 / 95.5 MB |
| The island at rest, Node, forced collection | 29.8 MB heap + 62.6 MB buffers | 15.7 MB + 63.5 MB |
| A match's loot roll (Node) | 934 ms | 200–320 ms |
| A tick, three rooms, flight and landing (Node): mean / p99 | 4.51 / 12.35 ms | 0.88 / 2.96 ms |

- Without a heap cap V8 lets tens of MB of garbage stand between collections: that is the difference between "highest sample" and "held". How Cloudflare counts it is not documented in detail (see "Not done").
- Node's pointers are twice workerd's, so its heap figures read higher than the Worker's; they are exact for comparing the two columns.
- A match adds 5.4 MB of heap in Node and is released in full when it ends (six in a row, no growth).
- The three-room load test (`br-runtime`) on this machine, mean / p99 of a tick: 4.20 / 18.2 ms before #400, 10.84 / 59.7 ms on #402's code, 3.76 / 16.1 ms on this branch. Its 12 ms limit is met on CI's machine (7.1 ms before #400) and not on this two-core container at any of the three commits.

## Tests

| Test | What it covers |
|---|---|
| `tests/br-server-island.test.ts` (7) | The island a room assembles from the baked bytes against the island built from the world's files: layout, doors, panes, trees, heights, land cover, ladders, lifts; 5,000 collision, support, sight and road-surface queries; the loot and vehicles of three seeds; the flat room test against the row one; the once-read sections share no chunk with a kept one. |
| `tests/br-worker-memory.test.ts` | The budget above, in workerd. |
| `tests/setup/server-island-bake.ts` | Bakes before the unit suite (a second when current). On `main` the Worker tests fail in CI since #402 ("expected 503 to be 101", 10 tests in `br-runtime`, `br-own-worker` and the anti-cheat runtime): the bake's files were not there before the build step. |
| Road surface | 600,000 points round every road: the flat index gives bit-identical results to the old one (checked once against `main`; the road tests cover it from here). |

## Deploy

1. **Site first** (its build bakes the island and publishes `island-v3.json`, `island-v2.json` and the chunks; format 3 since 2026-12-13, see BR-SHARED-ISLAND-MEMORY-2026-12-13.md).
2. **Then the BR Worker** (`workers/fps/wrangler.br.jsonc`).

Either order is safe: the site still publishes `world-v1.json` for the Worker of #402, and a new Worker without the new files builds the island itself (and says so in its log).

After the deploy, the BR Worker's log should show one `br_island_loaded` with `"source":"baked"` and `ms` under a second or two for the first room.

## Not done, and what remains tight

- **Not verified in production.** Everything above is local workerd. Cloudflare's own accounting of the 128 MB is not documented in detail; if it counts garbage V8 has not collected yet, two running matches can still read over 128 MB for moments (135 MB without a heap cap here, against 286 MB before).
- **About 92 MB is held with two matches running**, 36 MB under the limit. The largest parts: the collision tables 38 MB, the heightfield 12.5 MB, panes 3.5 MB, the query stamps 3.4 MB, doors about 3–5 MB of heap.
- **Later in a match** (landed, fighting, vehicles) was not measured for memory: the harness runs to take-off. The tick benchmark ran into the fight.
- **Many rooms in one isolate** still add up, a few MB each. If BR gets enough players for many matches at once, the structural answer is several BR Workers (each its own isolate and island) with the lobby spreading matches over them.
- Further cuts that were measured but not made: doors as flat arrays (about 3–5 MB), the collision coordinates' 10,000 pages as one array (about 2.5 MB), a minified Worker bundle (about 1.5 MB), less garbage per tick.
- The three-room tick test could not be shown passing on this machine (see above); CI decides it.
