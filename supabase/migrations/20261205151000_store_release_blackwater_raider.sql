-- Store release (owner, 2026-12-05: "put in store for 19,99 when done"): Blackwater Raider
-- (mythic character skin, 20261205150000) goes on sale at $19.99 (owner's price), cosmetic active,
-- product visible and available, shown after Officer Vice.
-- Art: public/store/skins/blackwater_raider-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:blackwater_raider' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'blackwater_raider', 'character_skin', c.id, 'Blackwater Raider',
  'Scourge of the Blackwater Corsairs. A black-and-burgundy shemagh with gold compass roses and skull-and-cutlass art, amber goggles, a chest rig of worn leather pouches and brass canisters, gold chains with a ship''s-wheel pendant, nautical tattoo sleeves, brass knuckles and a burgundy sash.',
  1999, true, true, false, 103, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/blackwater_raider-card.webp', 'hero', '/store/skins/blackwater_raider-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:blackwater_raider' and c.type = 'character_skin'
on conflict (id) do nothing;
