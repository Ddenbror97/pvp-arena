/**
 * The one-second worker (20261207230000_one_second_worker.sql): one pg_cron job runs the four
 * clocked games' ticks in one call, roulette first, each in its own transaction, so one failing
 * does not stop the others. Runs against the isolated `pvp_test` copy of every migration.
 * Requires TEST_DATABASE_URL and refuses production.
 */
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyTestSchema } from "./schema";
import { testDatabaseUrl } from "./test-url";

const url = testDatabaseUrl();
const d = url ? describe : describe.skip;
const sql = url
  ? postgres(url, { max: 4, prepare: false, onnotice: () => {}, idle_timeout: 5 })
  : (null as never);
afterAll(async () => {
  if (!url) return;
  await sql`drop schema if exists pvp_test cascade`;
  await sql.end();
});

const WORKERS = ["roulette", "coinflip", "jackpot", "slot"];
/** Each worker's gate stamp (_tick_gate), as epoch ms. */
async function stamps(): Promise<Record<string, number>> {
  const rows = await sql`select name, last_run_at from pvp_test.worker_tick_gate
    where name = any(${WORKERS})`;
  return Object.fromEntries(rows.map((r) => [r.name as string, (r.last_run_at as Date).getTime()]));
}
/** Every worker's stamp an hour back, and the database's clock now. */
async function rewind(): Promise<number> {
  for (const name of WORKERS)
    await sql`insert into pvp_test.worker_tick_gate (name, last_run_at)
      values (${name}, now() - interval '1 hour')
      on conflict (name) do update set last_run_at = excluded.last_run_at`;
  const [row] = await sql`select clock_timestamp() t`;
  return (row!.t as Date).getTime();
}

d("one-second worker", () => {
  beforeAll(async () => {
    const [row] = await sql`select exists(select 1 from pg_namespace where nspname = 'pvp_test') e`;
    if (!row!.e) await applyTestSchema(sql);
  }, 180_000);

  it("runs every clocked game's tick in one call", async () => {
    const from = await rewind();
    await sql.unsafe("call pvp_test.pvp_second_tick()");
    const s = await stamps();
    for (const name of WORKERS) expect(s[name], name).toBeGreaterThanOrEqual(from);
  });

  it("goes on to the next game when one tick fails", async () => {
    const from = await rewind();
    await sql.unsafe("alter function pvp_test.coinflip_tick() rename to coinflip_tick_kept");
    try {
      await sql.unsafe(`create function pvp_test.coinflip_tick() returns jsonb
        language plpgsql as $f$ begin raise exception 'coinflip down'; end $f$`);
      await sql.unsafe("call pvp_test.pvp_second_tick()");
      const s = await stamps();
      // Roulette before it, jackpot and slot/poker after it: all ran.
      for (const name of ["roulette", "jackpot", "slot"])
        expect(s[name], name).toBeGreaterThanOrEqual(from);
      // The failing one never reached its gate.
      expect(s["coinflip"]).toBeLessThan(from);
    } finally {
      await sql.unsafe("drop function if exists pvp_test.coinflip_tick()");
      await sql.unsafe("alter function pvp_test.coinflip_tick_kept() rename to coinflip_tick");
    }
  });

  it("is not callable by browsers", async () => {
    const [row] = await sql`select
      has_function_privilege('anon', 'pvp_test.pvp_second_tick()', 'execute') anon,
      has_function_privilege('authenticated', 'pvp_test.pvp_second_tick()', 'execute') auth`;
    expect(row).toEqual({ anon: false, auth: false });
  });

  it("moves the four one-second jobs onto pvp-roulette-worker in production", () => {
    const migration = readFileSync(
      "supabase/migrations/20261207230000_one_second_worker.sql",
      "utf8",
    );
    const prod = migration.slice(
      migration.indexOf("-- prod-only:begin"),
      migration.indexOf("-- prod-only:end"),
    );
    for (const job of ["pvp-coinflip-worker", "pvp-jackpot-worker", "pvp-slot-worker"])
      expect(prod).toContain(`'${job}'`);
    expect(prod).toContain("cron.unschedule");
    expect(prod).toContain(
      "cron.schedule('pvp-roulette-worker', '1 second', 'call public.pvp_second_tick()')",
    );
    // Roulette first, slot/poker (which commits as it goes) last and unwrapped.
    const order = [
      "roulette_tick",
      "coinflip_tick",
      "jackpot_tick",
      "call public.slot_tick_worker",
    ];
    const at = order.map((s) => migration.indexOf(s));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});
