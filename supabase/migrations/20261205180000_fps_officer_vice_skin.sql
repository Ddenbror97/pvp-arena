-- Officer Vice character skin (src/lib/fps/character-skins.ts `officer_vice`, code 14), in the
-- Vice City Patrol collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (legendary, suggested $14.99, not on sale).
-- Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Officer Vice',
   'Vice City Patrol. A cropped navy vinyl uniform jacket with short sleeves and VICE PATROL patches, a navy halter top with a silver shield badge, high-cut navy briefs, a leather choker and harness, a duty belt with radio, cuffs and pouch, a thigh holster, garters, fishnets, black over-the-knee boots, a peaked police cap and a long blonde ponytail.',
   'legendary', 'skin:officer_vice',
   jsonb_build_object('skin', 'officer_vice', 'collection', 'vice_city_patrol', 'subtitle', 'Vice City Patrol',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
