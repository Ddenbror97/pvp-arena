-- Backpack skins (src/lib/fps/backpack-skins.ts): cosmetic looks for the battle royale's worn
-- backpack, on the same Store, ledger and Locker as the parachute skins (20261202070000).
-- Cosmetic only: no gameplay value is read from here. One skin covers all three backpack levels
-- (the level a player loots decides the pack's model and capacity; the skin only its look), so
-- each skin is one cosmetic and one product, never one per level.
--
--  * cosmetics.type and store_products.kind gain 'backpack_skin'.
--  * The Elemental Energy collection, Mythic: Molten Core, Cosmic Infinity, RGB Hyperdrive. Their
--    cosmetics INACTIVE and their products hidden and unavailable (owner's brief: not published
--    for purchase until approved; no final price: price_cents holds a placeholder, the
--    suggestion is in metadata). Releasing one is setting its cosmetic active (a migration) and
--    its product visible and available with its price (the admin console); until then nobody can
--    see, buy or equip them, and only admins can wear them, for testing. The blocker must be
--    cleared to make a product available (store_products_available_ok).
--  * user_prestige.equipped_backpack_skin_id: the Locker's backpack slot.
--  * locker_equip_backpack(p_pack): equip an owned, active backpack skin ('default' clears it).
--  * fps_backpack_skin(p_requested): what the app server signs into a battle royale ticket: the
--    requested skin if the caller owns it (or is an admin, testing), else the equipped owned
--    active one, else null (the packs as modelled).
--  * store_catalog(): as 20261202090000, plus the player's backpack skins (owned_backpacks,
--    equipped_backpack).

alter table public.cosmetics drop constraint if exists cosmetics_type_check;
alter table public.cosmetics
  add constraint cosmetics_type_check
  check (type in ('frame', 'crown', 'character_skin', 'parachute_skin', 'weapon_skin', 'backpack_skin'));

alter table public.store_products drop constraint if exists store_products_kind_check;
alter table public.store_products
  add constraint store_products_kind_check
  check (kind in ('character_skin', 'parachute_skin', 'weapon_skin', 'backpack_skin'));

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('backpack_skin', 'Molten Core',
   'Cracked obsidian over a living core: molten lava creeps through its channels, heating and cooling as you move.',
   'mythic', 'pack:molten_core',
   jsonb_build_object('skin', 'molten_core', 'product', 'molten_core_backpack',
     'collection', 'Elemental Energy', 'modes', jsonb_build_array('br'), 'levels', jsonb_build_array(1, 2, 3)),
   false),
  ('backpack_skin', 'Cosmic Infinity',
   'A living universe on your back: drifting nebulae, a slowly turning spiral galaxy and deep starfields in violet, magenta and cyan.',
   'mythic', 'pack:cosmic_infinity',
   jsonb_build_object('skin', 'cosmic_infinity', 'product', 'cosmic_infinity_backpack',
     'collection', 'Elemental Energy', 'modes', jsonb_build_array('br'), 'levels', jsonb_build_array(1, 2, 3)),
   false),
  ('backpack_skin', 'RGB Hyperdrive',
   'Liquid rainbow chrome: full-spectrum waves flow across every panel and strap, shifting with the light.',
   'mythic', 'pack:rgb_hyperdrive',
   jsonb_build_object('skin', 'rgb_hyperdrive', 'product', 'rgb_hyperdrive_backpack',
     'collection', 'Elemental Energy', 'modes', jsonb_build_array('br'), 'levels', jsonb_build_array(1, 2, 3)),
   false)
on conflict (asset_key) do nothing;

-- Hidden, unavailable and blocked (release_blocker): price_cents must be 1..50000, so it holds
-- a placeholder ($9.99, the parachute's), never charged while the product is unavailable. The
-- owner sets the real price when releasing.
insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select v.id, 'backpack_skin', c.id, c.name, c.description, 999, false, false, false, v.sort_order, array['br'],
  jsonb_build_object('card', '/store/backpacks/' || (c.metadata->>'skin') || '-card.webp',
    'hero', '/store/backpacks/' || (c.metadata->>'skin') || '-hero.webp',
    'tagline', 'One skin. All three backpack levels.'),
  'Awaiting the owner''s approval and price'
from (values ('molten_core_backpack', 'pack:molten_core', 300),
             ('cosmic_infinity_backpack', 'pack:cosmic_infinity', 301),
             ('rgb_hyperdrive_backpack', 'pack:rgb_hyperdrive', 302)) as v(id, asset_key, sort_order)
join public.cosmetics c on c.asset_key = v.asset_key and c.type = 'backpack_skin'
on conflict (id) do nothing;

alter table public.user_prestige
  add column if not exists equipped_backpack_skin_id uuid references public.cosmetics (id);

-- Equip an owned backpack skin, or 'default' for the packs as modelled. From the next match; on
-- every pack level the player picks up.
create or replace function public.locker_equip_backpack(p_pack text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid; c cosmetics; wanted text := nullif(btrim(coalesce(p_pack, '')), '');
begin
  u := public._store_user();
  if wanted is null or char_length(wanted) > 40 then raise exception 'BAD_REQUEST'; end if;
  perform public.prestige_sync_user(u);
  if wanted = 'default' then
    update user_prestige set equipped_backpack_skin_id = null, updated_at = clock_timestamp()
      where user_id = u;
    perform public._audit(u, 'locker_backpack_equipped', null, jsonb_build_object('pack', 'default'));
    return jsonb_build_object('ok', true, 'equipped_backpack', null);
  end if;
  select k.* into c from cosmetics k
    where k.type = 'backpack_skin' and k.active and k.metadata->>'skin' = wanted;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from user_cosmetics where user_id = u and cosmetic_id = c.id) then
    raise exception 'NOT_OWNED';
  end if;
  update user_prestige set equipped_backpack_skin_id = c.id, updated_at = clock_timestamp()
    where user_id = u;
  perform public._audit(u, 'locker_backpack_equipped', null, jsonb_build_object('pack', wanted, 'cosmetic', c.id));
  return jsonb_build_object('ok', true, 'equipped_backpack', wanted);
end $$;
revoke all on function public.locker_equip_backpack(text) from public, anon, authenticated;
grant execute on function public.locker_equip_backpack(text) to authenticated;

-- The backpack skin key ('molten_core', ...) to sign into this caller's battle royale ticket, or
-- null for the packs as modelled.
create or replace function public.fps_backpack_skin(p_requested text default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  wanted text := nullif(btrim(coalesce(p_requested, '')), '');
  found_key text;
begin
  if uid is null then return null; end if;
  if wanted is not null then
    if char_length(wanted) > 40 then return null; end if;
    -- Admins may wear any backpack skin, released or not (development and testing).
    if public.has_role(uid, 'admin') then
      select c.metadata->>'skin' into found_key from public.cosmetics c
        where c.type = 'backpack_skin' and c.metadata->>'skin' = wanted;
      if found_key is not null then return found_key; end if;
    end if;
    select c.metadata->>'skin' into found_key
      from public.cosmetics c
      join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
      where c.type = 'backpack_skin' and c.active and c.metadata->>'skin' = wanted;
    if found_key is not null then return found_key; end if;
  end if;
  select c.metadata->>'skin' into found_key
    from public.user_prestige p
    join public.cosmetics c on c.id = p.equipped_backpack_skin_id
    join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
    where p.user_id = uid and c.type = 'backpack_skin' and c.active;
  return found_key;
end $$;
revoke all on function public.fps_backpack_skin(text) from public, anon, authenticated;
grant execute on function public.fps_backpack_skin(text) to authenticated;

-- store_catalog: as 20261202090000, plus the caller's backpack skins (owned_backpacks,
-- equipped_backpack).
create or replace function public.store_catalog()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); dom money_domain_config; room jsonb; equipped text; equipped_chute text;
  equipped_pack text;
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
    select c.metadata->>'skin' into equipped_pack
      from user_prestige p
      join cosmetics c on c.id = p.equipped_backpack_skin_id and c.type = 'backpack_skin' and c.active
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
    'owned_weapon_skins', case when uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(c.metadata->>'skin' order by o.unlocked_at)
      from user_cosmetics o join cosmetics c on c.id = o.cosmetic_id
      where o.user_id = uid and c.type = 'weapon_skin' and c.active), '[]'::jsonb) end,
    'equipped_weapon_skins', case when uid is null then '{}'::jsonb
      else public._equipped_weapon_skins(uid) end,
    'owned_backpacks', case when uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(c.metadata->>'skin' order by o.unlocked_at)
      from user_cosmetics o join cosmetics c on c.id = o.cosmetic_id
      where o.user_id = uid and c.type = 'backpack_skin' and c.active), '[]'::jsonb) end,
    'equipped_backpack', equipped_pack,
    'available_cents', (room->>'available')::bigint,
    'spendable_cents', (room->>'spendable')::bigint
  );
end $$;
revoke all on function public.store_catalog() from public, anon, authenticated;
grant execute on function public.store_catalog() to anon, authenticated;
