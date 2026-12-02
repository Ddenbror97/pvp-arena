-- Woodland Ghillie character skin (src/lib/fps/character-skins.ts `woodland_ghillie`), in the
-- launch collection beside Shadow Operator and Desert Raider. Added INACTIVE like them: admins
-- can wear it for testing (fps_character_skin); players get it once it is set active and
-- granted (user_cosmetics). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Woodland Ghillie',
   'Full woodland ghillie suit: layered burlap strips and leaf cloth over a camouflage under-suit, with a netted hood and team-coloured arm tape.',
   'legendary', 'skin:woodland_ghillie',
   jsonb_build_object('skin', 'woodland_ghillie', 'collection', 'launch', 'modes', jsonb_build_array('duel', 'bomb', 'br')),
   false)
on conflict (asset_key) do nothing;
