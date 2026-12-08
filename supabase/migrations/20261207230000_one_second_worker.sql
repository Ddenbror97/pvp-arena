-- One pg_cron job a second for the four clocked games, instead of one each (cost audit,
-- 2026-12-07: claude/supabase-cost-audit-2026-12-07.md).
--
-- pvp-roulette-worker, pvp-coinflip-worker, pvp-jackpot-worker and pvp-slot-worker each ran
-- every second. Together they were 91 % of the database's execution time, and pg_cron opens a
-- new connection for every run (cron.use_background_workers is off): four new backends a
-- second, ~345,600 a day, each writing its run to cron.job_run_details (31 % of the database's
-- size). The idle database sat at ~10 % CPU for it.
--
-- Now pvp-roulette-worker alone runs every second and calls pvp_second_tick(), which runs the
-- four ticks one after another, roulette first, each in its own transaction:
--  - roulette keeps its one-second lifecycle and runs first, where it ran before;
--  - a tick that fails is logged (WARNING) and the next one still runs, as when each was its own
--    job; slot/poker is last (its procedure commits as it goes and is not wrapped);
--  - each tick still takes its own gate (_tick_gate) and beat (_tick_beat), so
--    settlement_worker_health and every per-worker clock read as before;
--  - the job keeps its name, so the health check's timeout scan and the AGENTS.md rule hold.
-- A procedure (not a function), so it can commit between the ticks. It sets no search_path for
-- the same reason (a SET clause forbids COMMIT); every name in it is schema-qualified.

create or replace procedure public.pvp_second_tick()
language plpgsql
as $proc$
begin
  begin
    perform public.roulette_tick();
  exception when others then
    raise warning 'pvp_second_tick: roulette_tick failed: %', sqlerrm;
  end;
  commit;
  begin
    perform public.coinflip_tick();
  exception when others then
    raise warning 'pvp_second_tick: coinflip_tick failed: %', sqlerrm;
  end;
  commit;
  begin
    perform public.jackpot_tick();
  exception when others then
    raise warning 'pvp_second_tick: jackpot_tick failed: %', sqlerrm;
  end;
  commit;
  call public.slot_tick_worker();
end
$proc$;
revoke all on procedure public.pvp_second_tick() from public, anon, authenticated;

-- prod-only:begin
do $jobs$
declare jid bigint;
begin
  for jid in
    select jobid from cron.job
    where jobname in ('pvp-coinflip-worker', 'pvp-jackpot-worker', 'pvp-slot-worker')
  loop
    perform cron.unschedule(jid);
  end loop;
end
$jobs$;

-- (Same name: pg_cron updates the existing job in place.)
select cron.schedule('pvp-roulette-worker', '1 second', 'call public.pvp_second_tick()');
-- prod-only:end
