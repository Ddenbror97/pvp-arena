-- Blackwater Raider character skin (src/lib/fps/character-skins.ts `blackwater_raider`, code 15),
-- in the Blackwater Corsairs collection. Added INACTIVE like the others: admins can wear it for
-- testing (fps_character_skin); players get it once it is set active and granted
-- (user_cosmetics), after the owner approves look, performance and price (suggested $19.99 in the
-- brief; released by 20261205151000_store_release_blackwater_raider.sql). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Blackwater Raider',
   'A modern maritime raider: a black-and-burgundy shemagh wrapped over his head and face with gold compass roses and skull-and-cutlass art, amber wraparound goggles, a charcoal tank under a black chest rig with worn leather pouches and brass canisters, gold chains with a ship''s-wheel pendant, nautical tattoo sleeves, black fingerless gloves with brass knuckles, a gold watch, a burgundy waist sash, an anchor-buckle belt, dark cargo trousers and black lace-up boots.',
   'mythic', 'skin:blackwater_raider',
   jsonb_build_object('skin', 'blackwater_raider', 'collection', 'blackwater_corsairs',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 19.99),
   false)
on conflict (asset_key) do nothing;
