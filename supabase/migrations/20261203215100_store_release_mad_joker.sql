-- Store release (owner, 2026-12-03): Mad Joker (character skin, 20261203215000) goes on sale at
-- $19.99 (owner's price), cosmetic active, product visible and available, shown after Whiskey
-- Rose. Art: public/store/skins/mad_joker-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:mad_joker' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'mad_joker', 'character_skin', c.id, 'Mad Joker',
  'A tattooed clown mercenary. Grinning white half-mask with a red nose, cracked greasepaint, red horn tufts, a black-and-grey tattoo sleeve, a chest rig with a chain of grenades, red shells on the belt and faded woodland cargo trousers.',
  1999, true, true, false, 80, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/mad_joker-card.webp', 'hero', '/store/skins/mad_joker-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:mad_joker' and c.type = 'character_skin'
on conflict (id) do nothing;
