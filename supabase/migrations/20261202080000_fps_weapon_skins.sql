-- FPS weapon skins (src/lib/fps/weapon-skins.ts): cosmetic finishes for the AK-47, M4, AWP,
-- Desert Eagle, SPAS-12 and MP5 in the 1v1, 5v5 and battle royale. Cosmetic only: no gameplay
-- value is read from here.
--
--  * cosmetics.type gains 'weapon_skin' (keeping 'parachute_skin' from 20261202070000); the six launch skins are added INACTIVE (not for sale,
--    not granted, not equippable by players): released later by setting active = true and
--    granting user_cosmetics rows (no payment or store is wired here).
--  * fps_weapon_skin_equips: one equipped skin per gun per player, set by prestige_equip like
--    frames, crowns and character skins (only active, owned skins).
--  * fps_weapon_skins(p_requested): what the app server signs into a match ticket: per gun, the
--    requested skin if the caller owns it (active) or is an admin (testing), else the equipped
--    owned active skin, else nothing. Called with the player's own session.

alter table public.cosmetics drop constraint if exists cosmetics_type_check;
alter table public.cosmetics
  add constraint cosmetics_type_check
  check (type in ('frame', 'crown', 'character_skin', 'parachute_skin', 'weapon_skin'));

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('weapon_skin', 'AK-47 | Rainbow Overdrive',
   'A deep-space nebula over the whole rifle, its clouds cycling through one rainbow.',
   'legendary', 'weapon_skin:ak47_rainbow_overdrive',
   jsonb_build_object('skin', 'ak47_rainbow_overdrive', 'gun', 'ak47', 'collection', 'launch'),
   false),
  ('weapon_skin', 'M4 | Galaxy Rift',
   'Violet and blue nebulae, drifting star fields and a spiral galaxy on the magazine.',
   'legendary', 'weapon_skin:m4_galaxy_rift',
   jsonb_build_object('skin', 'm4_galaxy_rift', 'gun', 'm4', 'collection', 'launch'),
   false),
  ('weapon_skin', 'AWP | Crimson Cosmos',
   'Deep space on the stock: a crimson nebula fading into a navy starfield.',
   'legendary', 'weapon_skin:awp_crimson_cosmos',
   jsonb_build_object('skin', 'awp_crimson_cosmos', 'gun', 'awp', 'collection', 'launch'),
   false),
  ('weapon_skin', 'Desert Eagle | Scarlet Nebula',
   'Black space with crimson and magenta nebula clouds and a dust of white stars.',
   'legendary', 'weapon_skin:deagle_scarlet_nebula',
   jsonb_build_object('skin', 'deagle_scarlet_nebula', 'gun', 'deagle', 'collection', 'launch'),
   false),
  ('weapon_skin', 'SPAS-12 | Cosmic Marble',
   'Blue and violet marble swirled with light and scattered stars.',
   'epic', 'weapon_skin:spas12_cosmic_marble',
   jsonb_build_object('skin', 'spas12_cosmic_marble', 'gun', 'spas12', 'collection', 'launch'),
   false),
  ('weapon_skin', 'MP5 | Crystal Chrome',
   'Liquid chrome wrapped in ribbons of black-set blue, violet and cyan crystal.',
   'legendary', 'weapon_skin:mp5_crystal_chrome',
   jsonb_build_object('skin', 'mp5_crystal_chrome', 'gun', 'mp5', 'collection', 'launch'),
   false)
on conflict (asset_key) do nothing;

create table if not exists public.fps_weapon_skin_equips (
  user_id uuid not null references auth.users (id) on delete cascade,
  gun text not null check (gun in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5')),
  cosmetic_id uuid not null references public.cosmetics (id) on delete cascade,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, gun)
);
alter table public.fps_weapon_skin_equips enable row level security;
-- Read and written only through the security-definer functions below.
revoke all on table public.fps_weapon_skin_equips from public, anon, authenticated;

-- prestige_equip: as before (20261201230000), plus the weapon skin slots (one per gun).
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
    if gun_key is null or gun_key not in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5') then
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

-- Per gun, the skin key to sign into this caller's match ticket: {"ak47": "...", "m4": "..."}
-- (guns without one are absent). p_requested: skin keys the player asked for (development).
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
    if row_key is not null and row_gun in ('ak47', 'm4', 'awp', 'deagle', 'spas12', 'mp5') then
      result := result || jsonb_build_object(row_gun, row_key);
    end if;
    row_gun := null;
    row_key := null;
  end loop;
  return result;
end $$;

revoke all on function public.fps_weapon_skins(text[]) from public, anon;
grant execute on function public.fps_weapon_skins(text[]) to authenticated;
