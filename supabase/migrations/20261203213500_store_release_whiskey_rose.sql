-- Store release (owner, 2026-12-03): Whiskey Rose (character skin, 20261203200000) goes on sale
-- at $15.99 (owner's price), cosmetic active, product visible and available, shown after Neon
-- Maverick. Art: public/store/skins/whiskey_rose-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 15.99)
  where asset_key = 'skin:whiskey_rose' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'whiskey_rose', 'character_skin', c.id, 'Whiskey Rose',
  'A modern Western bounty hunter. Leather cowboy hat, ivory tank, turquoise and silver, dark denim, an engraved buckle, a thigh holster, Western boots, fingerless gloves and a rose tattoo.',
  1599, true, true, false, 70, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/whiskey_rose-card.webp', 'hero', '/store/skins/whiskey_rose-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:whiskey_rose' and c.type = 'character_skin'
on conflict (id) do nothing;
