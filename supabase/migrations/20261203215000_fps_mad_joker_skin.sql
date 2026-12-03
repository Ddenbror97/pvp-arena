-- Mad Joker character skin (src/lib/fps/character-skins.ts `mad_joker`, code 9), in the Chaos
-- Collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $14.99, not on sale). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Mad Joker',
   'Grinning white half-mask with a red nose, cracked greasepaint, red horn tufts, a black-and-grey tattoo sleeve, a chest rig with a chain of grenades, red shells on the belt and faded woodland cargo trousers.',
   'legendary', 'skin:mad_joker',
   jsonb_build_object('skin', 'mad_joker', 'collection', 'chaos',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
