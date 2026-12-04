-- Store release (owner, 2026-12-04): The Champion (character skin, 20261204120000) goes on sale at
-- $19.99 (owner's price), cosmetic active, product visible and available, shown after Mad Queen.
-- Art: public/store/skins/the_champion-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:the_champion' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'the_champion', 'character_skin', c.id, 'The Champion',
  'A heavyweight champion in a hooded black satin robe embroidered in gold (THE CHAMPION, a crown and laurels on the back, a fringed hem), gold-trimmed trunks, a lion championship belt, a gold chain with a lion medallion, white hand wraps and black-and-gold boxing boots.',
  1999, true, true, false, 100, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/the_champion-card.webp', 'hero', '/store/skins/the_champion-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:the_champion' and c.type = 'character_skin'
on conflict (id) do nothing;
