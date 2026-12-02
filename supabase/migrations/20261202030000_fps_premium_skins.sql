-- Azrael — Death Stalker and The Enforcer character skins (src/lib/fps/character-skins.ts
-- `azrael_death_stalker`, `the_enforcer`), in the launch collection. Added INACTIVE like the
-- others: admins can wear them for testing (fps_character_skin); players get them once they are
-- set active and granted (user_cosmetics), after the owner approves look, performance and price.
-- Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Azrael — Death Stalker',
   'Weathered charcoal hood and torn cloak over dark tactical kit, behind a fitted bone skull mask.',
   'legendary', 'skin:azrael_death_stalker',
   jsonb_build_object('skin', 'azrael_death_stalker', 'collection', 'launch', 'modes', jsonb_build_array('duel', 'bomb', 'br')),
   false),
  ('character_skin', 'The Enforcer',
   'Gunmetal welded face plate, bare tattooed arms, industrial shoulder plates and a heavy plate carrier.',
   'legendary', 'skin:the_enforcer',
   jsonb_build_object('skin', 'the_enforcer', 'collection', 'launch', 'modes', jsonb_build_array('duel', 'bomb', 'br')),
   false)
on conflict (asset_key) do nothing;
