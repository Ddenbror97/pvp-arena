# BR: the shared island's collision tables, 28 MB smaller and exact (2026-12-13)

Owner, 2026-12-13: a production-grade audit of the BR Worker's shared island memory after #615, implemented (not only recommended), with the island exactly as it is: no lossy formats, no less collision, terrain, map or buildings, no change to movement, bots, ticks, bandwidth or anti-cheat, and the 116 MB budget not raised.

Branch `claude/project-thread-gztnr1`. Needs **the site and the BR Worker** deployed; either order is safe (below).

## What holds the isolate

Heap snapshot of the isolate after a full collection, two matches run into the ground game and let go of (`measure.mjs --snapshot`, `attribute.mjs`), `main` at b0882fb: **100.6 MB** with no match.

| Part                                      |   MB | What it is                                                                                                         |
| ----------------------------------------- | ---: | ------------------------------------------------------------------------------------------------------------------ |
| Collision boxes (coordinates)             | 21.8 | 1,943,766 boxes × 6 float32, paged and palette-coded (`CollisionCoordinates`)                                      |
| Collision cell lists (CSR)                | 13.6 | `cellItems` 11.7 (u32 box numbers by 4 m cell), `shotItems` 1.9                                                    |
| Heightfield + land cover                  | 16.0 | 2561 × 2561 u16 heights 12.5, cover 1.6 (one chunk)                                                                |
| Collision grid, flags, slants             |  6.8 | `occupied`/`firstSlot`/`cellStart`/`shotStart` 2.7, `seeThrough` and `slantBox` a byte a box 3.2, `slantBits` 0.75 |
| Tree cache (all cells, `--trees=all`)     |  5.7 | 6 floats a tree, generated per 64 m cell                                                                           |
| Loot spots, models                        |  4.0 | the bake's loot chunk                                                                                              |
| Window panes                              |  3.9 | panes' boxes, cell index, placements                                                                               |
| Bots' StepTable                           |  3.1 | per island (bot-path.ts)                                                                                           |
| Doors                                     |  3.1 | 2.35 as objects                                                                                                    |
| Query stamps, hot cell cache, road tops   |  4.5 | `scratch.seen` 1.85, hot 0.8, road surface 1.8                                                                     |
| Worker source + bytecode + module context |  5.7 |                                                                                                                    |
| The rest                                  | 12.4 | many small holders                                                                                                 |

The collision tables were 42 MB of the 100.6. That is where the work went.

## What changed

**1. Boxes stored once per model** (`src/lib/fps/br/collision-boxes.ts`, `InstancedBoxes`). 1,641,450 of the 1.94 M world boxes are a model's boxes turned and moved: 82,458 placements of 1,096 models, 205,168 model boxes. A world box is `fround(turnBox(template, turn) + place)`; the store keeps each model's boxes once (39,784 distinct numbers in a float64 palette, a 16-bit code a coordinate), each placement as a turn and a place (51,223 instances; consecutive non-model boxes merged into raw runs), and computes a coordinate on reading with the same operations the world was built with. Box numbers, and so every query's order, are unchanged: a box finds its instance from a byte (`boxInst`) and a per-256 block start. 21.8 → 6.5 MB.

**2. Cell lists gap-coded** (`packCellLists`, `cellList`). Each 4 m cell's ascending box numbers as LEB128 gaps (most gaps are 1 byte), read in the same order. 13.6 → 3.8 MB (`cellBytes` 3.27, `shotBytes` 0.56). Decoding is a few shifts per box, on lists the queries walk anyway.

**3. Per-box flags as bits** (`seeThroughBits`, `slantBoxBits`) and the slant cell bitmap as a 32 m block bitmap in front of the existing `slantCells` map. 3.9 → 0.4 MB.

**4. Bake format 3 beside format 2** (`island-v3.json`, `island-v2.json`). The deployment bake writes both; chunk files are named by content hash so the island's shared chunks are stored once. The new Worker reads v3, and falls back to v2 (upgrading the tables in the room, `StaticWorld.upgradeTables`, the old chunk freed) when a site has not been deployed yet. The old Worker reads v2 from a new site as today.

**5. The benchmark** (`scripts/br/worker-memory/measure.mjs`):

- `--silent-ms` (default 600 s, test-only binding `FPS_TEST_SILENT_MS` that already existed): six or more fast-forwarded rooms in one process let their ping answers wait behind the steps past the production 20 s, the rooms closed their players as dead and the matches went back to "waiting". That is what limited #615's runs to five rooms.
- **Validity**: a run where a match was closed, a player socket closed, or (with `--active`) a match is not on the ground with nobody aboard and 80+ landed, prints `INVALID RUN` and exits 3. Waiting or reset rooms are never counted as running matches.
- `--act`: the players play as clients from their snapshots, in real time (a room closes a socket over 70 messages a second): jump, parachute, land, sprint, strafe, jump, crouch, open doors they walk into, pick up loot, drive cars, slash, shoot once armed. `report.players` tallies what the room answered. The rooms' own `fps_room_stats` lines (production tick timings) are in the report.
- `--batch` (ticks per request).

Nothing in the client, the protocol or the simulation changed.

## Exactness

| Check                                                                                                                                                                                                                      | Result                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Every coordinate of every box, built island vs format-3 bake vs format-2 bake vs `main`                                                                                                                                    | 11,662,596 / 11,662,596 bit-identical                                       |
| 60,000 query sites over the whole island (town, forest, mountains, coast, interiors): height, support, blocked, raycast (distance, box, kind), hit normal, blocker distance, `forEachBox` order, `topBetween`, slant faces | identical hashes for `main` built, `main` baked, branch built, branch baked |
| Every cell list (solid and shot) vs a naive grid of the boxes                                                                                                                                                              | identical, same order                                                       |
| Slant flags, see-through flags                                                                                                                                                                                             | identical                                                                   |
| Format 2 → 3 upgrade and 3 → 2 round trip                                                                                                                                                                                  | identical                                                                   |
| Bake self-check (`server-world-bake.ts`)                                                                                                                                                                                   | every coordinate, both formats, before writing                              |

## Measurements

All in workerd through Miniflare (`scripts/br/worker-memory/measure.mjs`), the real Worker bundle minified as deployed, every tree cell generated (`--trees=all`), the matches run through the warm-up, flight and landing into a minute of the ground game. **Held** = after a full collection (the inspector's). **Peak** = highest sample with V8's garbage in it (48 MB heap cap). Every run below printed `valid run`: no match closed, no socket closed, every match on the ground with nobody aboard.

### Memory attribution (heap snapshot, isolate with no match, after two matches)

| Part                                                                          | Before (MB) | After (MB) | Saved (MB) |          % |
| ----------------------------------------------------------------------------- | ----------: | ---------: | ---------: | ---------: |
| Collision geometry (box coordinates, per-box flags, slant prisms)             |       25.15 |       6.99 |      18.16 |       72 % |
| Spatial indexes (cell lists, grid rank/select, slant map)                     |       17.01 |       6.51 |      10.50 |       62 % |
| Heightfield + land cover                                                      |       15.99 |      15.99 |          0 |        0 % |
| Tree cache                                                                    |        5.71 |       5.71 |          0 |        0 % |
| Other shared data (loot, panes, doors, StepTable, roads, code, query stamps…) |       36.76 |      36.65 |       0.11 |        0 % |
| **Total**                                                                     |  **100.62** |  **71.85** |  **28.77** | **28.6 %** |

### Matches per isolate

Ground game, bots only besides one idle player socket per match. Tick = a ground-game tick in steps of 150 (both trees ran side by side for this table, so ticks are only comparable within a row; the controlled comparison is below).

| Matches              | Before held | After held | After peak | Headroom to 128 (held) | Tick mean / p99 (ms, after) | Result                            |
| -------------------- | ----------: | ---------: | ---------: | ---------------------: | --------------------------: | --------------------------------- |
| Idle (after matches) |       100.6 |       71.8 |          – |                   56.2 |                           – | measured                          |
| 1                    |       104.9 |       76.0 |      103.1 |                   52.0 |                   4.7 / 5.3 | measured, valid                   |
| 2                    |       109.5 |       81.3 |      108.2 |                   46.7 |                   6.4 / 8.5 | measured, valid                   |
| 3                    |       114.4 |       85.3 |      112.6 |                   42.7 |                   6.4 / 8.1 | measured, valid                   |
| 4                    |       118.5 |       89.5 |      115.7 |                   38.5 |                  7.4 / 15.0 | measured, valid                   |
| 5                    |       122.9 |       94.2 |      120.7 |                   33.8 |                  9.4 / 30.8 | measured, valid                   |
| 6                    |       126.9 |       99.1 |      124.9 |                   28.9 |                25.9 / 133.7 | measured, valid; CPU-saturated    |
| 8                    |      ~135.6 |     ~108.3 |          – |                  ~19.7 |                           – | **extrapolated** (4.6 MB a match) |
| 10                   |      ~144.4 |     ~117.6 |          – |                  ~10.4 |                           – | **extrapolated**                  |

8 and 10 could not be run as valid matches on either tree. Fast-forwarded, the first matches down reached the gas while the CPU-bound isolate stepped the rest, and their lone idle player died ("no living player" closes a match); in real time the isolate stalls long enough that a client's inputs arrive in bursts over the 70-a-second limit and the room closes the socket (also at 15 inputs a second). The harness flags both as invalid instead of counting them.

Peak: before, the highest sample passed 128 MB with one match (130.6); after, it stays under 128 through six (124.9).

### Lifecycle

Three create → run → end cycles in one isolate: held 68.3 / 69.1 / 68.5, after each end 67.2 / 67.5 / 67.2 MB (`main`: 97.4 / 97.8 / 97.6 and 96.0 / 96.3 / 96.1). No growth. Cold start (island loaded from the bake): 480–840 ms (`main` 790–1,580).

### Real clients and bots

Real time, one match, the players playing from their snapshots (`--act`):

| Players (+ bots) | Before held | After held | After peak | Players' room actions done (after)                        |
| ---------------- | ----------: | ---------: | ---------: | --------------------------------------------------------- |
| 1 (+99)          |       105.5 |       76.5 |      102.9 | landed, ran 50+ m, slashed                                |
| 50 (+50)         |       107.7 |       78.8 |      107.4 | 34 car entries, 31 exits, 186 pickups, 4 doors, 114 shots |
| 100 (+0)         |       106.1 |       76.2 |      103.6 | 11 car entries, 3 doors, 2 pickups                        |

A human costs the room less memory than a bot (no path searches). The players walk straight at what they want (no path search), so few get indoors and armed; the bots do the fighting.

### CPU

| Measure                                                  |             `main` | Branch             |
| -------------------------------------------------------- | -----------------: | ------------------ |
| Ground-game tick, 1 match, 3 runs each, alternating (ms) | 3.93 / 4.03 / 3.82 | 3.95 / 3.74 / 3.76 |
| Ground-game tick, 3 matches, 2 runs each (ms)            |        4.52 / 4.53 | 4.61 / 4.57        |
| Flight tick, 1 match (ms)                                | 1.91 / 1.85 / 1.78 | 1.87 / 1.78 / 1.77 |
| Collections in the ground-game minute, 1 match           |       24 / 24 / 24 | 26 / 25 / 24       |
| Raycast, 120 m in town (60,000 sites, Node)              |             ~50 ms | ~41 ms             |
| Line of sight, 400 m                                     |            ~107 ms | ~99 ms             |
| `forEachBox` sweep                                       |            ~5.1 ms | ~4.1 ms            |
| Body movement queries (warm and cold cache)              |  same within noise | same               |
| Bot sim seeds 11, 22, tick p99 (ms)                      |        8.68 / 7.02 | 8.78 / 6.92        |

Test-suite timing guards on this container (they fail on `main` here too, at 12 ms; CI's machine is faster): `br-runtime` three 100-player rooms, mean / p99 ms, alternating: `main` 5.68 / 23.4, 5.29 / 20.0, 7.12 / 28.3, 6.27 / 27.0; branch 6.87 / 31.5, 7.01 / 30.9, 7.11 / 28.5 (mixed: alternating pairs 7.01 vs 7.12 and 7.11 vs 6.27; averages 7.0 vs 6.1). `br-combat` 100 rifle shooters p99, alternating: `main` 11.2, 8.8, 8.4, 9.4; branch 8.2, 9.0, 11.0, 8.5, 7.2 ms.

Bot-only matches (`scripts/br/bot-sim/run.mjs 11,22`, 34 game minutes): every outcome identical to `main` (deaths by cause, gas deaths 24 / 26, pickups 734 / 550, every path plan, duel, stuck bot), only the wall-clock fields differ.

**What limits matches per isolate now is CPU, not memory.** A ground-game match costs about 4–5 ms of a 33 ms tick, so one isolate thread saturates near six bot-filled matches on this container (rooms fall to 22–26 steps a second); a match of 50–100 playing humans costs more per tick than a bot match (room stats 16–26 ms mean at 50, 80+ at 100, on this shared 4-core container with the 100 clients in the same machine), on both trees alike.

## Capacity

Conservative: **four ground-game matches per isolate** (89.5 MB held, 115.7 MB peak, 38 MB to the limit, the tick still inside its budget here). Memory alone would allow about ten; the CPU of one isolate thread is the limit past five or six, and Cloudflare decides how many rooms share an isolate. If BR runs many matches at once, more BR Workers (each its own isolate and island) is the structural answer, as before.

## Remaining

- The heightfield (16 MB with land cover) is the largest part left; the only exact compact form found costs 2× in `heightAt`.
- Doors as objects (2.35 MB), window panes (3.9 MB), the tree cache (5.7 MB) and the bundled collision-fill/furniture JSON (1.7 MB) are each a few MB.
- Per match: about 4.6 MB (bots' path searches, loot, the match state).
- CPU per match (above).

## Rejected

| Idea                                                                    | Why not                                                                                                                                                  |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heightfield tiles, plane-predicted u8/u16 residuals                     | Exact (12.5 → 7.2 MB, 0 mismatches) but `heightAt` about 2× slower (march 13 → 27 ms, random 19 → 32 ms): every body, bot and bullet reads it each tick. |
| Float32 or lower-resolution terrain                                     | Not exact (owner: no).                                                                                                                                   |
| Dropping `collision-fill`/`furniture-sites` JSON from the Worker bundle | 1.7 MB, but the cold-build fallback (a site without the bake) needs them.                                                                                |
| Compressing chunks (deflate) and inflating per query                    | Saves held memory only by decompressing during ticks.                                                                                                    |
| Deduplicating models that look alike                                    | Not verified to collide alike; only exact template identity is shared.                                                                                   |
| Smaller tree cache                                                      | The cache's size is what keeps ticks fast (#401 lost 4× tick time).                                                                                      |

## Deploy

1. **Site** (`vite build` bakes and publishes `island-v3.json`, `island-v2.json` and the chunks).
2. **BR Worker** (`workers/fps/wrangler.br.jsonc`).

Either order is safe, both checked in workerd: the old Worker on a new site reads `island-v2.json` (109.9 MB held with two matches, as today); the new Worker on an old site reads `island-v2.json` and logs `"source":"baked-v2"` (99.3 MB, the old chunk freed). After both are deployed the first room logs `br_island_loaded` with `"source":"baked"`.

**Rollback**: redeploy the previous Worker; it reads `island-v2.json`, which the new site still publishes. The site needs no rollback. Remove the v2 manifest only once no Worker reads it.
