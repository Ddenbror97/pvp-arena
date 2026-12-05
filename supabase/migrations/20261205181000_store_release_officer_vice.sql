-- Store release (owner, 2026-12-05: "put in store for 19,99 when done"): Officer Vice (character
-- skin, 20261205180000) goes on sale at $19.99 (owner's price), cosmetic active, product visible
-- and available, shown after Battle Bunny.
-- Art: public/store/skins/officer_vice-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:officer_vice' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'officer_vice', 'character_skin', c.id, 'Officer Vice',
  'Vice City Patrol. A cropped navy vinyl uniform jacket with short sleeves and VICE PATROL patches, a navy halter top with a silver shield badge, high-cut navy briefs, a leather choker and harness, a duty belt with radio, cuffs and pouch, a thigh holster, garters, fishnets, black over-the-knee boots, a peaked police cap and a long blonde ponytail.',
  1999, true, true, false, 102, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/officer_vice-card.webp', 'hero', '/store/skins/officer_vice-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:officer_vice' and c.type = 'character_skin'
on conflict (id) do nothing;
