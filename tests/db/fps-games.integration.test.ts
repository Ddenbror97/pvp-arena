import postgres from "postgres";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyTestSchema } from "./schema";
import { testDatabaseUrl } from "./test-url";

/**
 * PvPStrike games played (20261214230000): the match rooms log every game a human played,
 * finished or not, and the admin panel counts them per mode with accounts left out.
 */
const sql = postgres(testDatabaseUrl(), {
  max: 2,
  prepare: false,
  onnotice: () => {},
  idle_timeout: 5,
});
const adminSessions = new Map<string, string>();

async function user(name = "gp") {
  const id = randomUUID();
  const username = (name + id.replace(/-/g, "")).slice(0, 20);
  await sql`insert into pvp_test.test_auth_users(id) values (${id}) on conflict do nothing`;
  await sql`select pvp_test.ensure_profile(${username}, true)
    from (select set_config('test.uid', ${id}, true)) c`;
  return { id, username };
}
async function admin() {
  const { id, username } = await user("adm");
  const sessionId = randomUUID(),
    deviceId = randomUUID();
  await sql`insert into pvp_test.user_roles (user_id, role) values (${id}::uuid, 'admin')`;
  await sql`insert into pvp_test.admin_devices (id, user_id, token_hash, verified_at)
    values (${deviceId}::uuid, ${id}::uuid, ${randomBytes(32).toString("hex")}, clock_timestamp())`;
  await sql`insert into pvp_test.test_auth_sessions (id, user_id) values (${sessionId}::uuid, ${id}::uuid)`;
  await sql`insert into pvp_test.admin_stepup (session_id, user_id, device_id)
    values (${sessionId}::uuid, ${id}::uuid, ${deviceId}::uuid)`;
  adminSessions.set(id, sessionId);
  return { id, username };
}
function asUser<T>(uid: string, fn: (tx: postgres.TransactionSql) => Promise<T>) {
  const session = adminSessions.get(uid);
  const claims = JSON.stringify({
    role: "authenticated",
    sub: uid,
    ...(session ? { session_id: session } : {}),
  });
  return sql.begin(async (tx) => {
    await tx`select set_config('test.uid', ${uid}, true), set_config('request.jwt.claims', ${claims}, true)`;
    await tx.unsafe("set local role authenticated");
    return fn(tx);
  }) as Promise<T>;
}
type Row = {
  mode: "duel" | "bomb" | "br";
  game: string;
  room?: string;
  practice: boolean;
  startedAt?: number;
  humans: string[];
  endedAt?: number;
  outcome?: string;
  reason?: string;
};
const log = (rows: Row[]) =>
  sql.begin(async (tx) => {
    await tx.unsafe("set local role service_role");
    await tx`select pvp_test.fps_games_log(${sql.json(rows)}::jsonb)`;
  });
const game = (mode: string, id: string) =>
  sql`select * from pvp_test.fps_games where mode = ${mode} and game_id = ${id}`.then((r) => r[0]);
type ModeRow = {
  mode: string;
  played: number;
  completed: number;
  abandoned: number;
  cancelled: number;
  in_progress: number;
  no_result: number;
  practice: number;
  cash: number;
  players: number;
};
type Report = {
  modes: ModeRow[];
  players: number;
  per_day: { day: string; mode: string; played: number; players: number }[];
  recent: { mode: string; game_id: string; status: string; players: string[] }[];
  excluded: string[];
  tz: string;
};
const report = (a: string, args: { days?: number; me?: boolean; names?: string[]; tz?: string }) =>
  asUser(
    a,
    async (tx) =>
      (
        await tx`select pvp_test.fps_admin_games(${args.days ?? 7}, ${args.me ?? true},
          ${args.names ?? []}::text[], ${args.tz ?? "UTC"}) r`
      )[0]!.r as Report,
  );
let n = 0;
const id = (p: string) => `${p}-${Date.now()}-${n++}`;

describe("PvPStrike games played", () => {
  beforeAll(() => applyTestSchema(sql), 300_000);
  afterAll(() => sql.end());

  it("records a game at its start, merges retries and keeps the first end", async () => {
    const a = await user(),
      b = await user(),
      g = id("br");
    const t0 = Date.now() - 60_000;
    await log([{ mode: "br", game: g, room: g, practice: true, startedAt: t0, humans: [a.id] }]);
    let row = await game("br", g);
    expect(row.ended_at).toBeNull();
    expect(row.outcome).toBeNull();
    expect(row.humans).toEqual([a.id]);
    // A later report (someone else in it) and a start-only retry: merged, still open.
    await log([{ mode: "br", game: g, practice: true, startedAt: t0 + 5000, humans: [b.id] }]);
    await log([{ mode: "br", game: g, practice: true, startedAt: t0, humans: [a.id] }]);
    row = await game("br", g);
    expect([...row.humans].sort()).toEqual([a.id, b.id].sort());
    expect(row.ended_at).toBeNull();
    expect(new Date(row.started_at).getTime()).toBe(t0);
    // The end, then a second end report: the first is kept.
    await log([
      {
        mode: "br",
        game: g,
        practice: true,
        startedAt: t0,
        humans: [a.id],
        endedAt: t0 + 30_000,
        outcome: "abandoned",
        reason: "abandoned",
      },
    ]);
    await log([
      {
        mode: "br",
        game: g,
        practice: true,
        startedAt: t0,
        humans: [a.id],
        endedAt: t0 + 50_000,
        outcome: "completed",
        reason: "completed",
      },
    ]);
    row = await game("br", g);
    expect(row.outcome).toBe("abandoned");
    expect(new Date(row.ended_at).getTime()).toBe(t0 + 30_000);
  });

  it("ignores bots, unknown accounts, malformed rows and absurd clocks", async () => {
    const a = await user(),
      g1 = id("d"),
      g2 = id("d"),
      g3 = id("d");
    await log([
      // Only a bot / an unknown id: not a game a human played.
      { mode: "duel", game: g1, practice: true, humans: ["not-a-uuid", randomUUID()] },
      // Bad mode and bad id: skipped, the rest of the batch still goes in.
      { mode: "chess" as "duel", game: g2, practice: true, humans: [a.id] },
      { mode: "duel", game: "bad id with spaces", practice: true, humans: [a.id] },
      { mode: "duel", game: g3, practice: false, startedAt: 1e20, humans: [a.id] },
    ]);
    expect(await game("duel", g1)).toBeUndefined();
    expect(await game("chess", g2)).toBeUndefined();
    const row = await game("duel", g3);
    expect(row.practice).toBe(false);
    expect(new Date(row.started_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    await expect(
      log(
        Array.from({ length: 51 }, () => ({
          mode: "duel",
          game: id("x"),
          practice: true,
          humans: [],
        })),
      ),
    ).rejects.toThrow(/INVALID_GAMES_BATCH/);
  });

  it("counts games per mode with the caller and named accounts left out", async () => {
    const boss = await admin(),
      p1 = await user(),
      p2 = await user(),
      tester = await user("tst");
    const now = Date.now();
    const rows: Row[] = [
      // The admin alone: never counted while their account is left out.
      { mode: "duel", game: id("d"), practice: true, startedAt: now - 1000, humans: [boss.id] },
      // A finished cash duel between two players.
      {
        mode: "duel",
        game: id("d"),
        practice: false,
        startedAt: now - 9000,
        humans: [p1.id, p2.id],
        endedAt: now - 2000,
        outcome: "completed",
        reason: "ROUNDS",
      },
      // A 5v5 the player left (bots finished nothing): abandoned.
      {
        mode: "bomb",
        game: id("b"),
        practice: true,
        startedAt: now - 8000,
        humans: [p1.id, boss.id],
        endedAt: now - 1000,
        outcome: "abandoned",
        reason: "abandoned",
      },
      // A battle royale still running, and one only the named tester played.
      { mode: "br", game: id("r"), practice: true, startedAt: now - 7000, humans: [p2.id] },
      { mode: "br", game: id("r"), practice: true, startedAt: now - 6000, humans: [tester.id] },
    ];
    await log(rows);
    // Older than the window: not counted.
    const old = id("r");
    await log([{ mode: "br", game: old, practice: true, startedAt: now, humans: [p1.id] }]);
    await sql`update pvp_test.fps_games set started_at = now() - interval '20 days'
      where mode = 'br' and game_id = ${old}`;

    const r = await report(boss.id, { names: [tester.username.toUpperCase()] });
    const mine = (m: string) => r.modes.find((x) => x.mode === m)!;
    // Other tests' games share the schema: compare only what these rows add.
    const recent = r.recent.filter((x) => rows.some((row) => row.game === x.game_id));
    expect(recent.map((x) => x.mode).sort()).toEqual(["bomb", "br", "duel"]);
    expect(r.recent.some((x) => x.game_id === old)).toBe(false);
    expect(recent.find((x) => x.mode === "bomb")!.players).toEqual([p1.username]);
    expect(recent.find((x) => x.mode === "br")!.status).toBe("in_progress");
    expect(recent.find((x) => x.mode === "duel")!.status).toBe("completed");
    expect(r.excluded.sort()).toEqual([boss.username, tester.username].sort());
    expect(mine("duel").played).toBeGreaterThanOrEqual(1);
    expect(mine("duel").cash).toBeGreaterThanOrEqual(1);
    expect(mine("bomb").abandoned).toBeGreaterThanOrEqual(1);
    expect(mine("br").in_progress).toBeGreaterThanOrEqual(1);
    for (const m of r.modes) expect(m.played).toBe(m.practice + m.cash);
    for (const m of r.modes)
      expect(m.played).toBe(m.completed + m.abandoned + m.cancelled + m.in_progress + m.no_result);

    // Including the admin: their solo practice duel counts again.
    const all = await report(boss.id, { me: false, tz: "America/Sao_Paulo" });
    expect(all.tz).toBe("America/Sao_Paulo");
    expect(all.modes.find((x) => x.mode === "duel")!.played).toBe(mine("duel").played + 1);
    expect(all.modes.find((x) => x.mode === "br")!.played).toBe(mine("br").played + 1);
    // An unknown time zone falls back to UTC instead of failing.
    expect((await report(boss.id, { tz: "Mars/Olympus" })).tz).toBe("UTC");
    // Per day: one row per day and mode, games counted once whatever their player count.
    const duelDay = all.per_day.filter((d) => d.mode === "duel");
    expect(duelDay.reduce((s, d) => s + Number(d.played), 0)).toBe(
      all.modes.find((x) => x.mode === "duel")!.played,
    );
  });

  it("keeps the table and the writer away from browsers and the report behind step-up", async () => {
    const u = await user();
    for (const role of ["anon", "authenticated"]) {
      const [p] = await sql`select
        has_function_privilege(${role}, 'pvp_test.fps_games_log(jsonb)', 'execute') write,
        has_table_privilege(${role}, 'pvp_test.fps_games', 'select') read,
        has_table_privilege(${role}, 'pvp_test.fps_games', 'insert') ins`;
      expect(p).toEqual({ write: false, read: false, ins: false });
    }
    const [anon] = await sql`select has_function_privilege('anon',
      'pvp_test.fps_admin_games(integer,boolean,text[],text)', 'execute') r`;
    expect(anon!.r).toBe(false);
    // A signed-in player without the admin role and step-up is refused.
    await expect(asUser(u.id, (tx) => tx`select pvp_test.fps_admin_games()`)).rejects.toThrow();
  });
});
