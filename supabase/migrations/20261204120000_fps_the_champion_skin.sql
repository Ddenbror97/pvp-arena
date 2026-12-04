-- The Champion character skin (src/lib/fps/character-skins.ts `the_champion`, code 12), in the
-- Hall of Champions collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $19.99, not on sale). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'The Champion',
   'A heavyweight champion in a hooded black satin robe embroidered in gold (THE CHAMPION, a crown and laurels on the back, a fringed hem), gold-trimmed trunks, a lion championship belt, a gold chain with a lion medallion, white hand wraps and black-and-gold boxing boots.',
   'legendary', 'skin:the_champion',
   jsonb_build_object('skin', 'the_champion', 'collection', 'hall_of_champions',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 19.99),
   false)
on conflict (asset_key) do nothing;
