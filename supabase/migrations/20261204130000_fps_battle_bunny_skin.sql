-- Battle Bunny character skin (src/lib/fps/character-skins.ts `battle_bunny`, code 13), in the
-- Mascot Mayhem collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $14.99 in the brief, not on sale).
-- Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Battle Bunny',
   'Hoppin'' Havoc. A battered pink plush rabbit mascot suit with a white belly panel, a big stitched mascot head with one upright ear and one bent, buck teeth and a repaired cheek, patched knees and elbows, a tactical belt with pouches, padded pink gloves, pink combat boots and a pom-pom tail.',
   'legendary', 'skin:battle_bunny',
   jsonb_build_object('skin', 'battle_bunny', 'collection', 'mascot_mayhem', 'subtitle', 'Hoppin'' Havoc',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
