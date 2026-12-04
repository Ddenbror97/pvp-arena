-- Mad Queen character skin (src/lib/fps/character-skins.ts `mad_queen`, code 10), in the Chaos
-- Collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $14.99, not on sale). Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Mad Queen',
   'Platinum twin ponytails dipped in crimson, a gold crown under the left eye, a cropped black-and-crimson biker jacket, a torn crown crop top, laced leather shorts, torn fishnets and platform combat boots.',
   'legendary', 'skin:mad_queen',
   jsonb_build_object('skin', 'mad_queen', 'collection', 'chaos',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
