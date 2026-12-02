-- Neon Maverick character skin (src/lib/fps/character-skins.ts `neon_maverick`), in the
-- Stylized Operators collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $14.99, not on sale). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Neon Maverick',
   'Purple hoodie with rolled sleeves, black chest rig, camo cargo trousers, high-tops, shades and a gaming headset.',
   'legendary', 'skin:neon_maverick',
   jsonb_build_object('skin', 'neon_maverick', 'collection', 'stylized_operators',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
