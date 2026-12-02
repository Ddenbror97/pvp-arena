-- Store release (owner, 2026-12-02): the two items added unpublished go on sale.
--
--  * Neon Maverick (character skin, 20261202050000): cosmetic active, and a new product at its
--    suggested $14.99, shown after the launch skins. Art: public/store/skins/neon_maverick-*
--    (scripts/store/render-previews.mjs).
--  * The canopy installed as Purple Dominion (parachute skin, 20261202070000, id
--    purple_dominion): renamed Violet Descent and priced $4.99 (owner), cosmetic active,
--    product visible and available (the Parachutes page appears once it is visible).
--
-- Prices, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics set active = true
  where (asset_key = 'skin:neon_maverick' and type = 'character_skin')
     or (asset_key = 'chute:purple_dominion' and type = 'parachute_skin');

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'neon_maverick', 'character_skin', c.id, 'Neon Maverick',
  'Loud, fast and impossible to miss. A stylized operator in a purple hoodie, black chest rig, camo cargos, high-tops, shades and a gaming headset.',
  1499, true, true, false, 60, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/neon_maverick-card.webp', 'hero', '/store/skins/neon_maverick-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:neon_maverick' and c.type = 'character_skin'
on conflict (id) do nothing;

update public.cosmetics
  set name = 'Violet Descent',
      metadata = metadata || jsonb_build_object('suggested_price_usd', 4.99)
  where asset_key = 'chute:purple_dominion' and type = 'parachute_skin';

update public.store_products
  set name = 'Violet Descent', price_cents = 499, visible = true, available = true,
      updated_at = clock_timestamp()
  where id = 'purple_dominion' and release_blocker is null;
