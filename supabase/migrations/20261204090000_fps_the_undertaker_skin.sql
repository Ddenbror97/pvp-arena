-- The Undertaker — Reaper Marshal character skin (src/lib/fps/character-skins.ts `the_undertaker`,
-- code 11), the first skin in the Dark Frontier Collection and the first of the new Mythic rarity.
--
-- 1. Mythic rarity: the cosmetics table only allowed common..legendary (prestige.sql); this adds
--    'mythic' above legendary. Existing rows are unaffected.
-- 2. The skin, INACTIVE like the others: admins can wear it for testing (fps_character_skin);
--    players get it only once it is set active and granted (user_cosmetics), after the owner
--    approves look, performance and price (suggested $19.99, not on sale: no store product here).
--    Cosmetic only.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.cosmetics'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%rarity%'
  loop
    execute format('alter table public.cosmetics drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.cosmetics
  add constraint cosmetics_rarity_check
  check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'));

insert into public.cosmetics (type, name, description, rarity, asset_key, metadata, active)
values
  ('character_skin', 'The Undertaker',
   'Reaper Marshal. A long black leather duster with a torn hem, burgundy lining and a Gothic cross on the back, silver skull hat and rings, a skull-print mask, crossed cartridge bandoliers and an empty holster on each thigh.',
   'mythic', 'skin:the_undertaker',
   jsonb_build_object('skin', 'the_undertaker', 'collection', 'dark_frontier',
                      'modes', jsonb_build_array('duel', 'bomb', 'br'), 'suggested_price_usd', 19.99),
   false)
on conflict (asset_key) do nothing;
