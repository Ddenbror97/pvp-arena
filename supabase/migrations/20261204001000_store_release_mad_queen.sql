-- Store release (owner, 2026-12-04): Mad Queen (character skin, 20261204000000) goes on sale at
-- $19.99 (owner's price), cosmetic active, product visible and available, shown after Mad Joker.
-- Art: public/store/skins/mad_queen-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:mad_queen' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'mad_queen', 'character_skin', c.id, 'Mad Queen',
  'A punk queen in crimson and gold. Platinum twin ponytails dipped in crimson, a gold crown under the left eye, a cropped black-and-crimson biker jacket, a torn crown crop top, laced leather shorts, torn fishnets and platform combat boots.',
  1999, true, true, false, 90, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/mad_queen-card.webp', 'hero', '/store/skins/mad_queen-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:mad_queen' and c.type = 'character_skin'
on conflict (id) do nothing;
