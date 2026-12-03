-- Whiskey Rose character skin (src/lib/fps/character-skins.ts `whiskey_rose`), the first of the
-- Western Legends collection. Added INACTIVE like the others: admins can wear it for testing
-- (fps_character_skin); players get it once it is set active and granted (user_cosmetics), after
-- the owner approves look, performance and price (suggested $14.99, not on sale). No store
-- product: that is a separate release migration, as for Neon Maverick. Cosmetic only.
insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'Whiskey Rose',
   'Modern Western bounty hunter: brown leather cowboy hat, ivory sleeveless top, turquoise and silver jewellery, dark denim, an engraved buckle, a leather thigh holster, Western boots, fingerless gloves and a rose tattoo.',
   'legendary', 'skin:whiskey_rose',
   jsonb_build_object('skin', 'whiskey_rose', 'collection', 'western_legends',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 14.99),
   false)
on conflict (asset_key) do nothing;
