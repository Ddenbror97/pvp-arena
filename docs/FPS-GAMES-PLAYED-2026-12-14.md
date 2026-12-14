# PvPStrike games played

Owner, 2026-12-14: "track games played, they don't need to be finished, for the 3 FPS games in the
admin panel".

## What counts as a game

Each match room reports a game when a human starts playing it:

| Mode | Starts when | Key |
|---|---|---|
| 1v1 (`duel`) | The first round's countdown starts (practice or cash) | The match id |
| 5v5 Plant the Bomb (`bomb`) | The first human joins a match; later joiners are added | Room id + a random id per match (a room plays match after match) |
| Battle royale (`br`) | Take-off; players who left while boarding don't count | The match id |

The room reports the game again when it ends:

| Outcome | 1v1 | 5v5 and battle royale |
|---|---|---|
| `completed` (Finished) | Decided on rounds, or a drawn result | The match reached its end |
| `abandoned` (Left early) | A forfeit by disconnect, or both players gone | The room closed with the match still running (everyone left) |
| `cancelled` | Timeout, server restart or runtime error | — |

A game the room never ended (a deploy or eviction tore it down) shows as **No result** after
3 hours, and as **Playing** before that. Bots are never listed.

## Data

- **Table:** `public.fps_games`, one row per (mode, game id). RLS is on, and it has no browser access.
- **Writer:** `fps_games_log(jsonb)`, `service_role` only. Each report carries the game's whole state:
  - players are merged;
  - the earliest start and the first end are kept;
  - accounts that don't exist are dropped.
- **Reader:** `fps_admin_games(days, exclude_me, exclude_names, tz)` checks the admin role and step-up.
  - A game counts if at least one player in it is not excluded.
  - Excluded accounts are left out of the player counts and lists.

The rooms send at most one request per start, joiner and end, off the tick. A failed request is retried twice, kept, and sent with the next change (`workers/fps/games-played.ts`).

## Admin panel

Games → **PvPStrike**:
- totals per mode (played, finished, left early, cancelled, playing now, no result, practice, cash, players);
- a per-day table in the browser's time zone;
- the latest 100 games.

"Leave out my account" is on by default. Testers can be left out by username.

## Release

1. Apply `20261214230000_fps_games_played.sql`. It only adds objects; nothing existing changes.
2. Deploy the site and both match Workers.

Either order is safe:
- Workers without the migration log `fps_games_log_failed` and nothing else changes.
- The admin tab without the migration shows an error.

Games are counted from the Workers' deploy on. There is no backfill: the older tables only record finished battle royales and 1v1 rows with different meanings.
