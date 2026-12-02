-- Founder's Legacy launch reward (owner, 2026-12-02): win one battle royale match between Sunday
-- 6 December 2026 and 90 days later and the Sakura Rogue character skin is yours, for good.
--
-- * The skin is a cosmetics row like every character skin (owned through user_cosmetics,
--   equipped with locker_equip), with no store product: it is never sold and never in a case.
-- * reward_campaigns holds the window; br_reward_on_result (a trigger on br_matches) grants the
--   skin to the winner of a match recorded inside it. br_record_result writes a match once
--   (idempotent by match id), and the grant is idempotent too, so a retried write grants nothing
--   twice. Only the server writes br_matches (the BrRoom, service role).
-- * Wins already recorded inside the window when this is applied are granted at the end.
-- * Times: 00:00 in São Paulo (UTC-3) on 6 December 2026 to 00:00 on 6 March 2027 (90 days).

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Sakura Rogue',
   'Founder''s Legacy: black tactical streetwear with cherry blossom artwork, tattoos and a high ponytail. Won in the battle royale launch event.',
   'legendary', 'skin:sakura_rogue',
   jsonb_build_object('skin', 'sakura_rogue', 'collection', 'founders_legacy',
                      'exclusive', 'founder', 'acquisition', 'br_launch_reward',
                      'transferable', false, 'purchasable', false,
                      'modes', jsonb_build_array('duel', 'bomb', 'br')),
   true)
on conflict (asset_key) do nothing;

create table if not exists public.reward_campaigns (
  id text primary key,
  cosmetic_id uuid not null references public.cosmetics (id),
  kind text not null check (kind in ('br_win')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- humans in the match the winner needs (1: any battle royale win counts)
  min_humans integer not null default 1 check (min_humans >= 1),
  active boolean not null default true,
  check (ends_at > starts_at)
);
alter table public.reward_campaigns enable row level security;
revoke all on table public.reward_campaigns from public, anon, authenticated;

create table if not exists public.reward_grants (
  campaign_id text not null references public.reward_campaigns (id),
  user_id uuid not null,
  match_id uuid not null,
  granted_at timestamptz not null default clock_timestamp(),
  primary key (campaign_id, user_id)
);
alter table public.reward_grants enable row level security;
revoke all on table public.reward_grants from public, anon, authenticated;

insert into public.reward_campaigns (id, cosmetic_id, kind, starts_at, ends_at, min_humans)
select 'br_launch_sakura_rogue', c.id, 'br_win',
  '2026-12-06 00:00:00-03'::timestamptz, '2027-03-06 00:00:00-03'::timestamptz, 1
from public.cosmetics c
where c.asset_key = 'skin:sakura_rogue'
on conflict (id) do nothing;

-- Grant every open br_win campaign's cosmetic to a match's winner (idempotent).
create or replace function public._br_grant_win_rewards(p_match uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  m public.br_matches;
  k public.reward_campaigns;
  granted integer := 0;
begin
  select * into m from br_matches where id = p_match;
  if not found or m.winner_user is null then return 0; end if;
  for k in
    select * from reward_campaigns
      where kind = 'br_win' and active
        and m.ended_at >= starts_at and m.ended_at < ends_at
        and m.humans >= min_humans
  loop
    insert into reward_grants (campaign_id, user_id, match_id)
      values (k.id, m.winner_user, m.id)
      on conflict (campaign_id, user_id) do nothing;
    if found then
      insert into user_cosmetics (user_id, cosmetic_id)
        values (m.winner_user, k.cosmetic_id)
        on conflict (user_id, cosmetic_id) do nothing;
      perform _audit(m.winner_user, 'reward_granted', null,
        jsonb_build_object('campaign', k.id, 'cosmetic', k.cosmetic_id, 'match', m.id));
      granted := granted + 1;
    end if;
  end loop;
  return granted;
end $$;
revoke all on function public._br_grant_win_rewards(uuid) from public, anon, authenticated;

create or replace function public.br_reward_on_result()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform _br_grant_win_rewards(new.id);
  return new;
end $$;
revoke all on function public.br_reward_on_result() from public, anon, authenticated;

drop trigger if exists br_matches_reward on public.br_matches;
-- AFTER INSERT ... FOR EACH ROW runs once br_record_result's insert of the match row is done;
-- the grant reads only br_matches (the winner), not the player rows written after it.
create trigger br_matches_reward
  after insert on public.br_matches
  for each row execute function public.br_reward_on_result();

-- The caller's view of the launch reward (the homepage and the Locker): the window, and whether
-- they have earned it.
create or replace function public.br_launch_reward()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'campaign', k.id,
    'skin', c.metadata->>'skin',
    'starts_at', k.starts_at,
    'ends_at', k.ends_at,
    'active', k.active,
    'earned', auth.uid() is not null and exists (
      select 1 from user_cosmetics u where u.user_id = auth.uid() and u.cosmetic_id = k.cosmetic_id))
  from reward_campaigns k join cosmetics c on c.id = k.cosmetic_id
  where k.id = 'br_launch_sakura_rogue';
$$;
revoke all on function public.br_launch_reward() from public, anon;
grant execute on function public.br_launch_reward() to authenticated;

-- Wins recorded inside the window before this migration ran.
select public._br_grant_win_rewards(m.id)
from public.br_matches m
join public.reward_campaigns k on k.id = 'br_launch_sakura_rogue'
where m.winner_user is not null and m.ended_at >= k.starts_at and m.ended_at < k.ends_at;
