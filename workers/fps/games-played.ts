/**
 * PvPStrike games played (migration 20261214230000): the match room tells the database when a
 * game a human plays starts, who played in it, and how it ended (or nothing, when the room is
 * torn down first). The admin panel counts these, finished or not.
 *
 * One small request per change, off the tick (waitUntil), never blocking a step or a snapshot.
 * Each report carries the game's whole state, so a retry or a report that arrives late is
 * harmless (the database merges the players and keeps the first end). A failed report is kept
 * and sent with the next change, after a short bounded retry.
 */
export type GameMode = "duel" | "bomb" | "br";
export type GameOutcome = "completed" | "abandoned" | "cancelled";

type Env = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };

export type GameRow = {
  mode: GameMode;
  game: string;
  room: string;
  practice: boolean;
  startedAt: number;
  humans: string[];
  endedAt?: number;
  outcome?: GameOutcome;
  reason?: string;
};

/** The database's limits (fps_games): ids it accepts, players kept, rows per request. */
const GAME_ID = /^[A-Za-z0-9:#._-]{1,80}$/;
const MAX_HUMANS = 200;
const MAX_ROWS = 50;
const RETRY_MS = [1000, 4000];

export class GamesPlayed {
  private current: GameRow | null = null;
  private pending = new Map<string, GameRow>();
  private sending = false;

  constructor(
    private readonly mode: GameMode,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /** The game being played now (started, not ended), if any. */
  get game(): string | null {
    return this.current && !this.current.outcome ? this.current.game : null;
  }

  /**
   * A game starts with these humans in it. The same game again (a restarted room resuming it)
   * only adds players; a different one while another is open ends that one as abandoned.
   */
  begin(game: string, room: string, practice: boolean, humans: Iterable<string>, now = Date.now()) {
    if (!GAME_ID.test(game)) return;
    if (this.current?.game === game) {
      for (const h of humans) this.add(h);
      this.queue();
      return;
    }
    if (this.game) this.end("abandoned", "replaced", now);
    this.current = {
      mode: this.mode,
      game,
      room: room.slice(0, 80),
      practice,
      startedAt: now,
      humans: [],
    };
    for (const h of humans) this.add(h);
    this.queue();
  }

  /** A human joined the game being played (a reconnect changes nothing). */
  join(user: string) {
    if (!this.current || this.current.outcome) return;
    if (this.add(user)) this.queue();
  }

  /** The game being played ended. A second end is ignored, as the database does. */
  end(outcome: GameOutcome, reason: string, now = Date.now()) {
    if (!this.current || this.current.outcome) return;
    this.current.outcome = outcome;
    this.current.reason = reason.slice(0, 40);
    this.current.endedAt = Math.max(now, this.current.startedAt);
    this.queue();
  }

  /** Rows not yet acknowledged by the database (tests and diagnostics). */
  unsent(): GameRow[] {
    return [...this.pending.values()];
  }

  async flush(env: Env) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
    if (this.sending || !this.pending.size) return;
    this.sending = true;
    try {
      for (let attempt = 0; this.pending.size; attempt++) {
        const rows = [...this.pending.values()].slice(0, MAX_ROWS);
        try {
          const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/fps_games_log`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: env.SUPABASE_SERVICE_ROLE_KEY,
              Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
            body: JSON.stringify({ p_rows: rows }),
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          // A newer state queued while this one was in flight stays for the next round.
          for (const row of rows)
            if (this.pending.get(row.game) === row) this.pending.delete(row.game);
        } catch (error) {
          if (attempt >= RETRY_MS.length) {
            console.warn(
              JSON.stringify({
                event: "fps_games_log_failed",
                mode: this.mode,
                rows: rows.length,
                error: String(error).slice(0, 160),
              }),
            );
            return;
          }
          await this.sleep(RETRY_MS[attempt]!);
        }
      }
    } finally {
      this.sending = false;
    }
  }

  private add(user: string) {
    const c = this.current!;
    if (!user || c.humans.includes(user) || c.humans.length >= MAX_HUMANS) return false;
    c.humans.push(user);
    return true;
  }

  private queue() {
    const c = this.current!;
    this.pending.set(c.game, { ...c, humans: [...c.humans] });
  }
}

/** How a 1v1 ended, from the room's own phase and reason. */
export function duelOutcome(phase: string, reason: string): GameOutcome {
  if (phase === "completed") return reason === "DISCONNECT" ? "abandoned" : "completed";
  if (reason === "INCONCLUSIVE" || reason === "ROUNDS") return "completed";
  if (reason === "BOTH_DISCONNECTED" || reason === "NO_SHOW") return "abandoned";
  return "cancelled";
}
