-- Parachute skins (src/lib/fps/parachute-skins.ts): cosmetic canopies for the battle royale,
-- on the same Store, ledger and Locker as the character skins (20261202040100). Cosmetic only:
-- no gameplay value is read from here.
--
--  * cosmetics.type and store_products.kind gain 'parachute_skin'.
--  * Purple Dominion: its cosmetic INACTIVE and its product hidden and unavailable (owner's
--    brief: unpublished until approved; suggested price $9.99). Releasing it is setting the
--    cosmetic active (a migration) and the product visible and available (the admin console);
--    until then nobody can see, buy or equip it, and only admins can fly it, for testing.
--  * user_prestige.equipped_parachute_skin_id: the Locker's canopy slot.
--  * locker_equip_parachute(p_chute): equip an owned, active canopy ('default' clears it).
--  * fps_parachute_skin(p_requested): what the app server signs into a battle royale ticket:
--    the requested canopy if the caller owns it (or is an admin, testing), else the equipped
--    owned active one, else null (the default).
--  * store_catalog(): as before, plus the player's canopies (owned_parachutes,
--    equipped_parachute).

alter table public.cosmetics drop constraint if exists cosmetics_type_check;
alter table public.cosmetics
  add constraint cosmetics_type_check check (type in ('frame', 'crown', 'character_skin', 'parachute_skin'));

alter table public.store_products drop constraint if exists store_products_kind_check;
alter table public.store_products
  add constraint store_products_kind_check check (kind in ('character_skin', 'parachute_skin'));

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('parachute_skin', 'Purple Dominion',
   'Own the skies. Descend beneath the signature PVPspinArena canopy, leaving twin trails of violet smoke across the battlefield.',
   'legendary', 'chute:purple_dominion',
   jsonb_build_object('skin', 'purple_dominion', 'collection', 'parachutes', 'modes', jsonb_build_array('br'),
     'suggested_price_usd', 9.99),
   false)
on conflict (asset_key) do nothing;

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'purple_dominion', 'parachute_skin', c.id, 'Purple Dominion',
  'Own the skies. Descend beneath the signature PVPspinArena canopy, leaving twin trails of violet smoke across the battlefield.',
  999, false, false, false, 200, array['br'],
  jsonb_build_object('card', '/store/parachutes/purple_dominion-card.webp', 'hero', '/store/parachutes/purple_dominion-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'chute:purple_dominion' and c.type = 'parachute_skin'
on conflict (id) do nothing;

alter table public.user_prestige
  add column if not exists equipped_parachute_skin_id uuid references public.cosmetics (id);

-- Equip an owned canopy, or 'default' for the standard one. From the next match.
create or replace function public.locker_equip_parachute(p_chute text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid; c cosmetics; wanted text := nullif(btrim(coalesce(p_chute, '')), '');
begin
  u := public._store_user();
  if wanted is null or char_length(wanted) > 40 then raise exception 'BAD_REQUEST'; end if;
  perform public.prestige_sync_user(u);
  if wanted = 'default' then
    update user_prestige set equipped_parachute_skin_id = null, updated_at = clock_timestamp()
      where user_id = u;
    perform public._audit(u, 'locker_parachute_equipped', null, jsonb_build_object('chute', 'default'));
    return jsonb_build_object('ok', true, 'equipped_parachute', null);
  end if;
  select k.* into c from cosmetics k
    where k.type = 'parachute_skin' and k.active and k.metadata->>'skin' = wanted;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from user_cosmetics where user_id = u and cosmetic_id = c.id) then
    raise exception 'NOT_OWNED';
  end if;
  update user_prestige set equipped_parachute_skin_id = c.id, updated_at = clock_timestamp()
    where user_id = u;
  perform public._audit(u, 'locker_parachute_equipped', null, jsonb_build_object('chute', wanted, 'cosmetic', c.id));
  return jsonb_build_object('ok', true, 'equipped_parachute', wanted);
end $$;
revoke all on function public.locker_equip_parachute(text) from public, anon, authenticated;
grant execute on function public.locker_equip_parachute(text) to authenticated;

-- The canopy key ('purple_dominion', ...) to sign into this caller's battle royale ticket, or
-- null for the default.
create or replace function public.fps_parachute_skin(p_requested text default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  wanted text := nullif(btrim(coalesce(p_requested, '')), '');
  found_key text;
begin
  if uid is null then return null; end if;
  if wanted is not null then
    if char_length(wanted) > 40 then return null; end if;
    -- Admins may fly any canopy, released or not (development and testing).
    if public.has_role(uid, 'admin') then
      select c.metadata->>'skin' into found_key from public.cosmetics c
        where c.type = 'parachute_skin' and c.metadata->>'skin' = wanted;
      if found_key is not null then return found_key; end if;
    end if;
    select c.metadata->>'skin' into found_key
      from public.cosmetics c
      join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
      where c.type = 'parachute_skin' and c.active and c.metadata->>'skin' = wanted;
    if found_key is not null then return found_key; end if;
  end if;
  select c.metadata->>'skin' into found_key
    from public.user_prestige p
    join public.cosmetics c on c.id = p.equipped_parachute_skin_id
    join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
    where p.user_id = uid and c.type = 'parachute_skin' and c.active;
  return found_key;
end $$;
revoke all on function public.fps_parachute_skin(text) from public, anon, authenticated;
grant execute on function public.fps_parachute_skin(text) to authenticated;

-- store_catalog: as 20261202040100 (character skins unchanged: owned_skins and equipped_skin
-- stay character skins only), plus the caller's canopies.
create or replace function public.store_catalog()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); dom money_domain_config; room jsonb; equipped text; equipped_chute text;
begin
  select * into dom from money_domain_config;
  if uid is not null then
    room := public._store_spendable(uid, dom.asset, dom.account_type);
    select c.metadata->>'skin' into equipped
      from user_prestige p
      join cosmetics c on c.id = p.equipped_character_skin_id and c.type = 'character_skin' and c.active
      join user_cosmetics o on o.cosmetic_id = c.id and o.user_id = uid
      where p.user_id = uid;
    select c.metadata->>'skin' into equipped_chute
      from user_prestige p
      join cosmetics c on c.id = p.equipped_parachute_skin_id and c.type = 'parachute_skin' and c.active
      join user_cosmetics o on o.cosmetic_id = c.id and o.user_id = uid
      where p.user_id = uid;
  end if;
  return jsonb_build_object(
    'signed_in', uid is not null,
    'purchases_open', public._play_domain_open(),
    'products', coalesce((
      select jsonb_agg(public._store_product_json(pr, c,
          uid is not null and exists (select 1 from user_cosmetics o where o.user_id = uid and o.cosmetic_id = c.id))
        order by pr.sort_order, pr.id)
      from store_products pr join cosmetics c on c.id = pr.cosmetic_id
      where pr.visible), '[]'::jsonb),
    'owned_skins', case when uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(c.metadata->>'skin' order by o.unlocked_at)
      from user_cosmetics o join cosmetics c on c.id = o.cosmetic_id
      where o.user_id = uid and c.type = 'character_skin' and c.active), '[]'::jsonb) end,
    'equipped_skin', equipped,
    'owned_parachutes', case when uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(c.metadata->>'skin' order by o.unlocked_at)
      from user_cosmetics o join cosmetics c on c.id = o.cosmetic_id
      where o.user_id = uid and c.type = 'parachute_skin' and c.active), '[]'::jsonb) end,
    'equipped_parachute', equipped_chute,
    'available_cents', (room->>'available')::bigint,
    'spendable_cents', (room->>'spendable')::bigint
  );
end $$;
revoke all on function public.store_catalog() from public, anon, authenticated;
grant execute on function public.store_catalog() to anon, authenticated;
