-- Store release (owner, 2026-12-04: "put in store for 19,00"): Battle Bunny (character skin,
-- 20261204130000) goes on sale at $19.00 (owner's price), cosmetic active, product visible and
-- available, shown after The Champion.
-- Art: public/store/skins/battle_bunny-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.00)
  where asset_key = 'skin:battle_bunny' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'battle_bunny', 'character_skin', c.id, 'Battle Bunny',
  'Hoppin'' Havoc. A battered pink plush rabbit mascot suit with a white belly panel, a big stitched mascot head with one upright ear and one bent, buck teeth and a repaired cheek, patched knees and elbows, a tactical belt with pouches, padded pink gloves, pink combat boots and a pom-pom tail.',
  1900, true, true, false, 101, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/battle_bunny-card.webp', 'hero', '/store/skins/battle_bunny-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:battle_bunny' and c.type = 'character_skin'
on conflict (id) do nothing;
