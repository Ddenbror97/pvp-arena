-- FPS character skins (src/lib/fps/character-skins.ts): cosmetic outfits for the 1v1, 5v5 and
-- battle royale characters. Cosmetic only: no gameplay value is read from here.
--
--  * cosmetics.type gains 'character_skin'; the two launch skins are added INACTIVE (not for
--    sale, not granted, not equippable by players): released later by setting active = true
--    and granting user_cosmetics rows (no payment is wired here).
--  * user_prestige.equipped_character_skin_id: the slot, set by prestige_equip like frames and
--    crowns (only active, owned skins).
--  * fps_character_skin(p_requested): what the app server signs into a match ticket: the
--    requested skin if the caller owns it (active) or is an admin (testing), else the equipped
--    owned active skin, else null (the default). Called with the player's own session.

alter table public.cosmetics drop constraint if exists cosmetics_type_check;
alter table public.cosmetics
  add constraint cosmetics_type_check check (type in ('frame', 'crown', 'character_skin'));

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Shadow Operator',
   'Matte black combat shirt, charcoal cargo trousers, black plate carrier and balaclava.',
   'legendary', 'skin:shadow_operator',
   jsonb_build_object('skin', 'shadow_operator', 'collection', 'launch', 'modes', jsonb_build_array('duel', 'bomb', 'br')),
   false),
  ('character_skin', 'Desert Raider',
   'Olive combat shirt, sand cargo trousers with reinforced knees, coyote plate carrier and shemagh.',
   'epic', 'skin:desert_raider',
   jsonb_build_object('skin', 'desert_raider', 'collection', 'launch', 'modes', jsonb_build_array('duel', 'bomb', 'br')),
   false)
on conflict (asset_key) do nothing;

alter table public.user_prestige
  add column if not exists equipped_character_skin_id uuid references public.cosmetics (id);

-- prestige_equip: as before (20260928130000), plus the character skin slot.
create or replace function public.prestige_equip(p_cosmetic uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  c public.cosmetics;
  clearing boolean := false;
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

-- The skin key ('shadow_operator', ...) to sign into this caller's match ticket, or null.
create or replace function public.fps_character_skin(p_requested text default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  wanted text := nullif(btrim(coalesce(p_requested, '')), '');
  found_key text;
begin
  if uid is null then return null; end if;
  if wanted is not null then
    if char_length(wanted) > 40 then return null; end if;
    -- Admins may wear any character skin, released or not (development and testing).
    if public.has_role(uid, 'admin') then
      select c.metadata->>'skin' into found_key from public.cosmetics c
        where c.type = 'character_skin' and c.metadata->>'skin' = wanted;
      if found_key is not null then return found_key; end if;
    end if;
    select c.metadata->>'skin' into found_key
      from public.cosmetics c
      join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
      where c.type = 'character_skin' and c.active and c.metadata->>'skin' = wanted;
    if found_key is not null then return found_key; end if;
  end if;
  select c.metadata->>'skin' into found_key
    from public.user_prestige p
    join public.cosmetics c on c.id = p.equipped_character_skin_id
    join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
    where p.user_id = uid and c.type = 'character_skin' and c.active;
  return found_key;
end $$;

revoke all on function public.fps_character_skin(text) from public, anon;
grant execute on function public.fps_character_skin(text) to authenticated;
