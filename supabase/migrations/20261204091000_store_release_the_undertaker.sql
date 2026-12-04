-- Store release (owner, 2026-12-04): The Undertaker (mythic character skin, 20261204090000) goes
-- on sale at $19.99 (owner's price), cosmetic active, product visible and available, shown after
-- Mad Queen. Art: public/store/skins/the_undertaker-* (scripts/store/render-previews.mjs).
-- Price, visibility and order stay editable in the admin console (Money -> Store).

update public.cosmetics
  set active = true,
      metadata = metadata || jsonb_build_object('suggested_price_usd', 19.99)
  where asset_key = 'skin:the_undertaker' and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select 'the_undertaker', 'character_skin', c.id, 'The Undertaker',
  'Reaper Marshal of the Dark Frontier. A long black leather duster with a torn hem, burgundy lining and a Gothic cross on the back, a silver skull hat with blood-red feathers, a skull-print mask, crossed cartridge bandoliers, twin empty holsters and engraved steel armour.',
  1999, true, true, false, 100, array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/the_undertaker-card.webp', 'hero', '/store/skins/the_undertaker-hero.webp'),
  null
from public.cosmetics c
where c.asset_key = 'skin:the_undertaker' and c.type = 'character_skin'
on conflict (id) do nothing;
