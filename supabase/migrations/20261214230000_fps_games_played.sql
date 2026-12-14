begin;

-- PvPStrike games played (2026-12-14, owner: "track games played, they don't need to be
-- finished, for the 3 FPS games in the admin panel"). One row per match a human actually
-- played, written by the match room when the match starts and again when it ends:
--   duel (1v1, practice or cash): when the first round's countdown starts;
--   bomb (5v5 Plant the Bomb):    when the first human joins a match (bots fill the rest);
--   br   (battle royale):         at take-off (players who left during boarding don't count).
-- A match that never ends here (the room was torn down by a restart or deploy) keeps
-- ended_at null and shows as "no result". Bots are never listed; humans only grows.
create table public.fps_games (
  mode text not null check (mode in ('duel', 'bomb', 'br')),
  game_id text not null check (game_id ~ '^[A-Za-z0-9:#._-]{1,80}$'),
  room_id text check (length(room_id) <= 80),
  practice boolean not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  outcome text check (outcome in ('completed', 'abandoned', 'cancelled')),
  reason text check (length(reason) <= 40),
  humans uuid[] not null default '{}' check (cardinality(humans) <= 200),
  updated_at timestamptz not null default now(),
  primary key (mode, game_id),
  check ((ended_at is null) = (outcome is null))
);
create index fps_games_started on public.fps_games (started_at desc);
alter table public.fps_games enable row level security;
revoke all on public.fps_games from public, anon, authenticated;
grant select, insert, update, delete on public.fps_games to service_role;

-- The trusted match room reports each game's cumulative state; a retry or a late start report
-- is harmless: humans are merged, the earliest start and the first end are kept.
-- Rows: { mode, game, room?, practice, startedAt (ms), humans: [uuid], endedAt? (ms),
--         outcome?, reason? }
create or replace function public.fps_games_log(p_rows jsonb)
-- Definer access only to check that the listed humans are real accounts (service_role cannot
-- read auth.users). EXECUTE stays revoked from every browser role.
returns void language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_humans uuid[];
  v_started timestamptz;
  v_ended timestamptz;
  v_outcome text;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 50 then
    raise exception 'INVALID_GAMES_BATCH';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) is distinct from 'object'
      or coalesce(r->>'mode', '') not in ('duel', 'bomb', 'br')
      or coalesce(r->>'game', '') !~ '^[A-Za-z0-9:#._-]{1,80}$' then
      continue;
    end if;
    select coalesce(array_agg(distinct u.id), '{}') into v_humans
    from (select (h #>> '{}')::uuid id
          from jsonb_array_elements(case when jsonb_typeof(r->'humans') = 'array'
            then r->'humans' else '[]'::jsonb end) h
          where jsonb_typeof(h) = 'string'
            and h #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          limit 200) u
    where exists (select 1 from auth.users a where a.id = u.id);
    -- A game with no real account in it (only bots, or deleted accounts) is not recorded.
    if cardinality(v_humans) = 0 and not exists (
      select 1 from public.fps_games g where g.mode = r->>'mode' and g.game_id = r->>'game'
    ) then
      continue;
    end if;
    -- The room's clock, kept within reason (a retry hours later still has its own times).
    v_started := case when jsonb_typeof(r->'startedAt') = 'number'
      then greatest(now() - interval '2 days',
        least(now(), to_timestamp(least(greatest((r->>'startedAt')::double precision, 0), 1e14) / 1000)))
      else now() end;
    v_outcome := case when r->>'outcome' in ('completed', 'abandoned', 'cancelled')
      then r->>'outcome' end;
    v_ended := case when v_outcome is null then null
      when jsonb_typeof(r->'endedAt') = 'number'
      then greatest(v_started, least(now(),
        to_timestamp(least(greatest((r->>'endedAt')::double precision, 0), 1e14) / 1000)))
      else greatest(v_started, now()) end;
    insert into public.fps_games as g
      (mode, game_id, room_id, practice, started_at, ended_at, outcome, reason, humans)
    values (r->>'mode', r->>'game', left(r->>'room', 80), coalesce((r->>'practice')::boolean, true),
      v_started, v_ended, v_outcome, case when v_outcome is not null then left(r->>'reason', 40) end,
      v_humans)
    on conflict (mode, game_id) do update set
      humans = (select coalesce(array_agg(distinct h), '{}')
        from (select unnest(g.humans || excluded.humans) h limit 200) x),
      started_at = least(g.started_at, excluded.started_at),
      ended_at = coalesce(g.ended_at, case when excluded.ended_at is not null
        then greatest(excluded.ended_at, least(g.started_at, excluded.started_at)) end),
      outcome = coalesce(g.outcome, excluded.outcome),
      reason = case when g.outcome is null then excluded.reason else g.reason end,
      updated_at = now();
  end loop;
end;
$$;
revoke all on function public.fps_games_log(jsonb) from public, anon, authenticated;
grant execute on function public.fps_games_log(jsonb) to service_role;

-- The admin panel's "PvPStrike games" view. A game counts when at least one human in it is not
-- excluded (the caller's own account when p_exclude_me, and any listed usernames); excluded
-- accounts are left out of the player counts and the lists too. Days are counted in p_tz.
create or replace function public.fps_admin_games(
  p_days integer default 7,
  p_exclude_me boolean default true,
  p_exclude_names text[] default '{}',
  p_tz text default 'UTC'
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 7), 1), 3650);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 3650));
  v_tz text := 'UTC';
  v_excluded uuid[];
  v_result jsonb;
begin
  perform public._require_admin_stepup();
  if p_tz is not null and length(p_tz) <= 64
    and exists (select 1 from pg_timezone_names where name = p_tz) then
    v_tz := p_tz;
  end if;
  select coalesce(array_agg(distinct id), '{}') into v_excluded from (
    select auth.uid() id where coalesce(p_exclude_me, true) and auth.uid() is not null
    union all
    select p.id from public.profiles p
    where lower(p.username) = any (
      select lower(btrim(n)) from unnest(coalesce(p_exclude_names, '{}'::text[])) n
      where btrim(n) <> '' limit 20)
  ) x;

  with games as (
    select g.*, array(select h from unnest(g.humans) h where h <> all (v_excluded)) counted
    from public.fps_games g
    where g.started_at >= v_since
  ), kept as (
    select *,
      case when outcome is not null then outcome
        when started_at > now() - interval '3 hours' then 'in_progress'
        else 'no_result' end status
    from games where cardinality(counted) > 0
  )
  select jsonb_build_object(
    'since', v_since,
    'days', v_days,
    'tz', v_tz,
    'excluded', (select coalesce(jsonb_agg(coalesce(p.username, e::text) order by p.username), '[]')
      from unnest(v_excluded) e left join public.profiles p on p.id = e),
    'tracking_since', (select min(started_at) from public.fps_games),
    'modes', (select coalesce(jsonb_agg(m order by m.mode_order), '[]') from (
      select x.mode, array_position(array['duel', 'bomb', 'br'], x.mode) mode_order,
        count(k.mode) played,
        count(*) filter (where k.status = 'completed') completed,
        count(*) filter (where k.status = 'abandoned') abandoned,
        count(*) filter (where k.status = 'cancelled') cancelled,
        count(*) filter (where k.status = 'in_progress') in_progress,
        count(*) filter (where k.status = 'no_result') no_result,
        count(*) filter (where k.practice) practice,
        count(*) filter (where k.mode is not null and not k.practice) cash,
        (select count(distinct h) from kept k2, unnest(k2.counted) h where k2.mode = x.mode) players
      from unnest(array['duel', 'bomb', 'br']) x(mode)
      left join kept k on k.mode = x.mode
      group by x.mode) m),
    'players', (select count(distinct h) from kept, unnest(kept.counted) h),
    'per_day', (select coalesce(jsonb_agg(d order by d.day desc, d.mode), '[]') from (
      select (started_at at time zone v_tz)::date as day, mode, count(distinct game_id) played,
        count(distinct h) players
      from kept, unnest(kept.counted) h
      group by 1, 2) d),
    'recent', (select coalesce(jsonb_agg(r order by r.started_at desc), '[]') from (
      select k.mode, k.game_id, k.practice, k.started_at, k.ended_at, k.status, k.reason,
        (select coalesce(jsonb_agg(coalesce(p.username, '(deleted)') order by p.username), '[]')
          from unnest(k.counted) h left join public.profiles p on p.id = h) players
      from kept k order by k.started_at desc limit 100) r)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.fps_admin_games(integer, boolean, text[], text) from public, anon;
grant execute on function public.fps_admin_games(integer, boolean, text[], text)
  to authenticated, service_role;

comment on table public.fps_games is
  'PvPStrike games humans played (duel, bomb, br), finished or not; written by the match rooms (fps_games_log), read by the admin panel (fps_admin_games).';

commit;
