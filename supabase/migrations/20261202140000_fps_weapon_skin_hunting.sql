-- Hunting Rifle | Astral Gilt (owner's reference, 2026-12-02): the first weapon skin for the
-- Hunting Rifle (battle royale loot; bought in 1v1 and 5v5), at the owner's price ($9.99, as
-- the MP5, the SPAS-12 and the Desert Eagle). The gun lists of the weapon skin functions and
-- of fps_weapon_skin_equips take 'hunting' (20261202090000 otherwise unchanged).

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('weapon_skin', 'Hunting Rifle | Astral Gilt',
   'A violet galaxy traced with constellations, wound in cracked gold filigree.',
   'legendary', 'weapon_skin:hunting_astral_gilt',
   jsonb_build_object('skin', 'hunting_astral_gilt', 'gun', 'hunting', 'collection', 'launch'),
   true)
on conflict (asset_key) do nothing;

alter table public.fps_weapon_skin_equips drop constraint if exists fps_weapon_skin_equips_gun_check;
alter table public.fps_weapon_skin_equips
  add constraint fps_weapon_skin_equips_gun_check
  check (gun in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5', 'hunting'));

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'hunting_astral_gilt', 'weapon_skin', c.id, c.name, c.description, 999, true, true, false, 306,
  array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/weapon-skins/hunting_astral_gilt-card.webp'),
  null
from public.cosmetics c
where c.asset_key = 'weapon_skin:hunting_astral_gilt' and c.type = 'weapon_skin'
on conflict (id) do nothing;

create or replace function public.prestige_equip(p_cosmetic uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  c public.cosmetics;
  clearing boolean := false;
  gun_key text;
begin
  if uid is null then raise exception 'FORBIDDEN'; end if;
  if p_cosmetic is null then raise exception 'BAD_REQUEST'; end if;
  perform public.prestige_sync_user(uid);
  select * into c from public.cosmetics where id = p_cosmetic and active;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.user_cosmetics where user_id = uid and cosmetic_id = c.id) then
    raise exception 'LOCKED';
  end if;
  if c.type = 'frame' then
    select equipped_frame_id = c.id into clearing from public.user_prestige where user_id = uid;
    update public.user_prestige
      set equipped_frame_id = case when clearing then null else c.id end,
          updated_at = clock_timestamp()
      where user_id = uid;
  elsif c.type = 'crown' then
    select equipped_crown_id = c.id into clearing from public.user_prestige where user_id = uid;
    update public.user_prestige
      set equipped_crown_id = case when clearing then null else c.id end,
          updated_at = clock_timestamp()
      where user_id = uid;
  elsif c.type = 'character_skin' then
    select equipped_character_skin_id = c.id into clearing from public.user_prestige where user_id = uid;
    update public.user_prestige
      set equipped_character_skin_id = case when clearing then null else c.id end,
          updated_at = clock_timestamp()
      where user_id = uid;
  elsif c.type = 'weapon_skin' then
    gun_key := c.metadata->>'gun';
    if gun_key is null or gun_key not in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5', 'hunting') then
      raise exception 'BAD_REQUEST';
    end if;
    select exists (
      select 1 from public.fps_weapon_skin_equips
        where user_id = uid and gun = gun_key and cosmetic_id = c.id
    ) into clearing;
    if clearing then
      delete from public.fps_weapon_skin_equips where user_id = uid and gun = gun_key;
    else
      insert into public.fps_weapon_skin_equips (user_id, gun, cosmetic_id)
        values (uid, gun_key, c.id)
        on conflict (user_id, gun) do update
          set cosmetic_id = excluded.cosmetic_id, updated_at = clock_timestamp();
    end if;
  else
    raise exception 'BAD_REQUEST';
  end if;
  perform public._audit(
    uid,
    case when clearing then 'prestige_cosmetic_unequipped' else 'prestige_cosmetic_equipped' end,
    null,
    jsonb_build_object('cosmetic', c.id, 'type', c.type)
  );
  return public.prestige_state();
end $$;

revoke all on function public.prestige_equip(uuid) from public, anon, authenticated;
grant execute on function public.prestige_equip(uuid) to authenticated;

create or replace function public.fps_weapon_skins(p_requested text[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  result jsonb := '{}'::jsonb;
  wanted text;
  row_gun text;
  row_key text;
  admin boolean;
begin
  if uid is null then return result; end if;
  -- the equipped, owned, active skins first
  for row_gun, row_key in
    select e.gun, c.metadata->>'skin'
      from public.fps_weapon_skin_equips e
      join public.cosmetics c on c.id = e.cosmetic_id
      join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
      where e.user_id = uid and c.type = 'weapon_skin' and c.active
        and c.metadata->>'gun' = e.gun
  loop
    result := result || jsonb_build_object(row_gun, row_key);
  end loop;
  if p_requested is null then return result; end if;
  admin := public.has_role(uid, 'admin');
  -- requests override the equipped skin for their gun (at most 8, short keys only)
  foreach wanted in array p_requested[1:8] loop
    continue when wanted is null or char_length(wanted) > 40;
    select c.metadata->>'gun', c.metadata->>'skin' into row_gun, row_key
      from public.cosmetics c
      where c.type = 'weapon_skin' and c.metadata->>'skin' = wanted
        and (
          -- admins may use any weapon skin, released or not (development and testing)
          admin
          or (c.active and exists (
            select 1 from public.user_cosmetics u where u.cosmetic_id = c.id and u.user_id = uid))
        );
    if row_key is not null and row_gun in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5', 'hunting') then
      result := result || jsonb_build_object(row_gun, row_key);
    end if;
    row_gun := null;
    row_key := null;
  end loop;
  return result;
end $$;

revoke all on function public.fps_weapon_skins(text[]) from public, anon;
grant execute on function public.fps_weapon_skins(text[]) to authenticated;

create or replace function public.locker_equip_weapon(p_skin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid; c cosmetics; wanted text := nullif(btrim(coalesce(p_skin, '')), ''); gun_key text;
begin
  u := public._store_user();
  if wanted is null or char_length(wanted) > 40 then raise exception 'BAD_REQUEST'; end if;
  if wanted like 'default:%' then
    gun_key := substr(wanted, 9);
    if gun_key not in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5', 'hunting') then
      raise exception 'BAD_REQUEST';
    end if;
    delete from fps_weapon_skin_equips where user_id = u and gun = gun_key;
    perform public._audit(u, 'locker_weapon_skin_equipped', null,
      jsonb_build_object('gun', gun_key, 'skin', 'default'));
  else
    select k.* into c from cosmetics k
      where k.type = 'weapon_skin' and k.active and k.metadata->>'skin' = wanted;
    if not found then raise exception 'NOT_FOUND'; end if;
    if not exists (select 1 from user_cosmetics where user_id = u and cosmetic_id = c.id) then
      raise exception 'NOT_OWNED';
    end if;
    gun_key := c.metadata->>'gun';
    insert into fps_weapon_skin_equips (user_id, gun, cosmetic_id)
      values (u, gun_key, c.id)
      on conflict (user_id, gun) do update
        set cosmetic_id = excluded.cosmetic_id, updated_at = clock_timestamp();
    perform public._audit(u, 'locker_weapon_skin_equipped', null,
      jsonb_build_object('gun', gun_key, 'skin', wanted, 'cosmetic', c.id));
  end if;
  return jsonb_build_object('ok', true, 'equipped_weapon_skins', public._equipped_weapon_skins(u));
end $$;

revoke all on function public.locker_equip_weapon(text) from public, anon, authenticated;
grant execute on function public.locker_equip_weapon(text) to authenticated;
