-- PvPStrike Premium Skin Store & Character Locker.
--
-- Money path: the existing USD wallet and double-entry ledger only. A purchase is one
-- ledger transaction (kind store_purchase, 20261202040000): user_available -price,
-- house_revenue +price, in the money domain of money_domain_config. Nothing here keeps a
-- second balance, and no function writes wallet_accounts except through public._post.
--
--  * store_products: the catalog (one row per sellable cosmetic). Integer cents, no
--    discounts, no expiry. A product with a release_blocker cannot be made purchasable
--    from the admin console; the blocker is cleared by a migration once it is resolved.
--  * store_purchases: one immutable row per completed purchase (unique per user and
--    product, unique per user and idempotency key), tied to its ledger transaction.
--  * store_purchase_failures: rejected or rolled-back attempts, for admin reporting.
--  * store_purchase(): the atomic purchase. Lock order follows 20261014356000: product row,
--    then the buyer's wallets, then the house_revenue system account. A per-user advisory
--    lock serializes one user's purchases (double clicks, two tabs, two products at once).
--    Spendable = user_available minus reward/partner holds, and in the real domain also
--    no more than the deposit-backed (withdraw basis "eligible") part: bonus credit cannot
--    buy cosmetics. user_locked (pending withdrawals, stakes in play) is never touched.
--  * locker_equip(): the server-side equipped character skin ('default' clears it).
--  * fps_character_skin(): now also checks the skin is enabled for the requested mode.
--  * Admin: catalog editing and reporting behind the admin role, a live session and the
--    admin step-up, every change audited. No admin function can move money.
--
-- Released (cosmetics active, products available): Azrael — Death Stalker and The Enforcer
-- ($15.99, featured), Shadow Operator and Desert Raider ($9.99).
-- Woodland Ghillie stays hidden and unpurchasable: FAIRNESS release blocker (camouflage
-- that blends into foliage would be a paid visibility advantage). See docs/STORE.md.

-- Catalog ---------------------------------------------------------------------------------

create table public.store_products (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,39}$'),
  kind text not null check (kind in ('character_skin')),
  cosmetic_id uuid not null unique references public.cosmetics (id),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null check (char_length(btrim(description)) between 1 and 400),
  price_cents bigint not null check (price_cents between 1 and 50000),
  visible boolean not null default false,
  available boolean not null default false,
  featured boolean not null default false,
  sort_order integer not null default 100 check (sort_order between -1000 and 1000),
  modes text[] not null default array['duel', 'bomb', 'br']
    check (cardinality(modes) between 1 and 3 and modes <@ array['duel', 'bomb', 'br']),
  preview jsonb not null default '{}'::jsonb check (jsonb_typeof(preview) = 'object'),
  release_blocker text check (release_blocker is null or char_length(release_blocker) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid,
  -- Purchasable only when shown and not blocked.
  constraint store_products_available_ok check (not available or (visible and release_blocker is null))
);

create table public.store_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  product_id text not null references public.store_products (id),
  cosmetic_id uuid not null references public.cosmetics (id),
  product_name text not null,
  price_cents bigint not null check (price_cents > 0),
  asset text not null,
  account_type text not null,
  ledger_tx_id uuid not null unique references public.ledger_transactions (id),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default clock_timestamp(),
  constraint store_purchases_once unique (user_id, product_id),
  constraint store_purchases_key unique (user_id, idempotency_key)
);
create index store_purchases_created_idx on public.store_purchases (created_at desc);
create index store_purchases_product_idx on public.store_purchases (product_id, created_at desc);

create table public.store_purchase_failures (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id),
  product_id text not null,
  code text not null,
  price_cents bigint,
  idempotency_key text,
  detail text,
  created_at timestamptz not null default clock_timestamp()
);
create index store_purchase_failures_created_idx on public.store_purchase_failures (created_at desc);
create index store_purchase_failures_user_idx on public.store_purchase_failures (user_id, created_at desc);

-- Purchases are a financial record: never edited or removed.
create or replace function public._store_purchase_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'STORE_PURCHASE_IMMUTABLE';
end $$;
create trigger store_purchases_immutable before update or delete on public.store_purchases
  for each row execute function public._store_purchase_immutable();
revoke all on function public._store_purchase_immutable() from public, anon, authenticated;

-- Strict RLS: no browser role reads or writes these tables directly. Everything goes
-- through the functions below.
alter table public.store_products enable row level security;
alter table public.store_purchases enable row level security;
alter table public.store_purchase_failures enable row level security;
revoke all on public.store_products, public.store_purchases, public.store_purchase_failures
  from public, anon, authenticated;
grant all on public.store_products, public.store_purchases, public.store_purchase_failures to service_role;

-- Launch catalog ------------------------------------------------------------------------

update public.cosmetics set active = true
  where asset_key in ('skin:shadow_operator', 'skin:desert_raider', 'skin:azrael_death_stalker', 'skin:the_enforcer')
    and type = 'character_skin';

insert into public.store_products
  (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview, release_blocker)
select v.id, 'character_skin', c.id, v.name, v.description, v.price_cents, v.visible, v.available, v.featured, v.sort_order,
  array['duel', 'bomb', 'br'],
  jsonb_build_object('card', '/store/skins/' || v.id || '-card.webp', 'hero', '/store/skins/' || v.id || '-hero.webp'),
  v.blocker
from (values
  ('azrael_death_stalker', 'Azrael — Death Stalker',
   'Weathered charcoal hood and torn cloak over dark tactical kit, behind a fitted bone skull mask.',
   1599::bigint, true, true, true, 10, null::text),
  ('the_enforcer', 'The Enforcer',
   'Gunmetal welded face plate, bare tattooed arms, industrial shoulder plates and a heavy plate carrier.',
   1599::bigint, true, true, true, 20, null::text),
  ('shadow_operator', 'Shadow Operator',
   'Operate in the shadows. A premium black tactical outfit built for the modern battlefield.',
   999::bigint, true, true, false, 30, null::text),
  ('desert_raider', 'Desert Raider',
   'Built for hostile terrain. A rugged tactical outfit inspired by desert warfare and remote operations.',
   999::bigint, true, true, false, 40, null::text),
  ('woodland_ghillie', 'Woodland Ghillie',
   'Disappear into the wilderness with a detailed woodland camouflage outfit.',
   999::bigint, false, false, false, 50,
   'FAIRNESS: a full ghillie suit blends into foliage and grass, which would sell a visibility advantage. Not purchasable until a fair variant or mode policy is approved (docs/STORE.md).')
) as v (id, name, description, price_cents, visible, available, featured, sort_order, blocker)
join public.cosmetics c on c.asset_key = 'skin:' || v.id and c.type = 'character_skin'
on conflict (id) do nothing;

-- Spending rules ---------------------------------------------------------------------------

-- What the user can spend in the Store right now, in the given money domain:
--   available: the user_available balance
--   free:      available minus reward playthrough and partner holds
--   spendable: free, and in the real domain at most the deposit-backed part (no bonus)
create or replace function public._store_spendable(p_user uuid, p_asset text, p_type text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare bal bigint; holds bigint; free bigint; cash bigint;
begin
  select w.balance into bal from wallet_accounts w
    where w.owner_id = p_user and w.kind = 'user_available' and w.asset = p_asset and w.account_type = p_type;
  bal := greatest(coalesce(bal, 0), 0);
  holds := coalesce(public.referral_unplayed_reward_cents(p_user), 0)
    + coalesce(public.promo_restricted_cents(p_user), 0)
    + coalesce(public.leaderboard_prize_restricted_cents(p_user), 0)
    + coalesce(public._partner_release_block(p_user, bal), 0)
    + coalesce(public._partner_profit_hold(p_user), 0);
  free := greatest(bal - greatest(holds, 0), 0);
  if p_type = 'real' then
    select greatest(b.eligible, 0) into cash from withdraw_basis_bucket b where b.user_id = p_user;
    cash := coalesce(cash, 0);
  else
    cash := bal;
  end if;
  return jsonb_build_object('available', bal, 'free', free, 'cash', cash, 'spendable', least(free, cash));
end $$;
revoke all on function public._store_spendable(uuid, text, text) from public, anon, authenticated;
grant execute on function public._store_spendable(uuid, text, text) to service_role;

-- The signed-in buyer, from a live browser session only (as _fps_user, reading the same
-- request.jwt.claims setting auth.jwt() reads). Server tooling without a session cannot buy.
create or replace function public._store_user() returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); c jsonb;
begin
  if u is null then raise exception 'AUTH_REQUIRED'; end if;
  c := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if c is null or c->>'role' is distinct from 'authenticated' or c->>'session_id' is null then
    raise exception 'LIVE_SESSION_REQUIRED';
  end if;
  perform public._assert_live_session();
  if not exists (select 1 from profiles where id = u) then raise exception 'PROFILE_REQUIRED'; end if;
  return u;
end $$;
revoke all on function public._store_user() from public, anon, authenticated;
grant execute on function public._store_user() to service_role;

create or replace function public._store_fail(
  p_user uuid, p_product text, p_key text, p_code text, p_price bigint, p_detail text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into store_purchase_failures (user_id, product_id, code, price_cents, idempotency_key, detail)
    values (p_user, left(coalesce(p_product, ''), 40), p_code, p_price, left(p_key, 100), left(p_detail, 300));
  return jsonb_build_object('ok', false, 'code', p_code);
end $$;
revoke all on function public._store_fail(uuid, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public._store_fail(uuid, text, text, text, bigint, text) to service_role;

-- Purchase --------------------------------------------------------------------------------

-- p_expected_cents is the price the buyer confirmed. The authoritative price is the
-- catalog row; a mismatch is refused (PRICE_CHANGED), never charged.
-- Business failures return {ok:false, code} and are recorded; nothing else is written.
-- Any error inside the money block rolls the whole block back (ledger, ownership, record)
-- and is recorded as PURCHASE_FAILED. A retry with the same key returns the first result.
create or replace function public.store_purchase(p_product text, p_key text, p_expected_cents bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid;
  pr store_products;
  c cosmetics;
  dom money_domain_config;
  prior store_purchases;
  prof profiles;
  a uuid;
  house uuid;
  room jsonb;
  tx uuid;
  pid uuid;
  bal bigint;
  err text;
begin
  u := public._store_user();
  if p_key is null or p_key !~ '^[A-Za-z0-9:_-]{8,100}$' then
    return public._store_fail(u, p_product, null, 'INVALID_IDEMPOTENCY_KEY', p_expected_cents);
  end if;
  if p_product is null or p_product !~ '^[a-z][a-z0-9_]{1,39}$' then
    return public._store_fail(u, p_product, p_key, 'PRODUCT_UNAVAILABLE', p_expected_cents);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store-user:' || u, 0));

  -- Idempotent replay: the same key returns the same purchase, never a second charge.
  select * into prior from store_purchases where user_id = u and idempotency_key = p_key;
  if found then
    if prior.product_id <> p_product then
      return public._store_fail(u, p_product, p_key, 'IDEMPOTENCY_CONFLICT', p_expected_cents);
    end if;
    select w.balance into bal from wallet_accounts w
      where w.owner_id = u and w.kind = 'user_available' and w.asset = prior.asset and w.account_type = prior.account_type;
    return jsonb_build_object('ok', true, 'replay', true, 'purchase_id', prior.id, 'product', prior.product_id,
      'skin', (select metadata->>'skin' from cosmetics where id = prior.cosmetic_id),
      'price_cents', prior.price_cents, 'balance_cents', coalesce(bal, 0));
  end if;

  select * into prof from profiles where id = u;
  if prof.is_bot then return public._store_fail(u, p_product, p_key, 'FORBIDDEN', p_expected_cents); end if;
  if prof.self_excluded_until is not null and prof.self_excluded_until > now() then
    return public._store_fail(u, p_product, p_key, 'SELF_EXCLUDED', p_expected_cents);
  end if;
  if not public._play_domain_open() then
    return public._store_fail(u, p_product, p_key, 'STORE_PAUSED', p_expected_cents);
  end if;
  select * into strict dom from money_domain_config;

  -- 1. The product row (shared: an admin price edit waits for in-flight purchases).
  select * into pr from store_products where id = p_product for share;
  if not found or not pr.visible or not pr.available or pr.release_blocker is not null then
    return public._store_fail(u, p_product, p_key, 'PRODUCT_UNAVAILABLE', p_expected_cents);
  end if;
  select * into c from cosmetics where id = pr.cosmetic_id;
  if not found or not c.active or c.type <> pr.kind then
    return public._store_fail(u, p_product, p_key, 'PRODUCT_UNAVAILABLE', p_expected_cents);
  end if;
  if p_expected_cents is null or p_expected_cents <> pr.price_cents then
    return public._store_fail(u, p_product, p_key, 'PRICE_CHANGED', p_expected_cents,
      'expected ' || coalesce(p_expected_cents::text, 'null') || ', price ' || pr.price_cents);
  end if;

  -- 2. The buyer's wallets.
  perform public._coinflip_lock_wallets(array[u], dom.asset, dom.account_type);
  if exists (select 1 from user_cosmetics where user_id = u and cosmetic_id = pr.cosmetic_id) then
    return public._store_fail(u, p_product, p_key, 'ALREADY_OWNED', pr.price_cents);
  end if;
  a := public._user_account(u, 'user_available', dom.asset, dom.account_type);
  if dom.account_type = 'real' then perform public._withdraw_basis_sync(); end if;
  room := public._store_spendable(u, dom.asset, dom.account_type);
  if a is null or (room->>'available')::bigint < pr.price_cents then
    return public._store_fail(u, p_product, p_key, 'INSUFFICIENT_BALANCE', pr.price_cents);
  end if;
  if (room->>'free')::bigint < pr.price_cents then
    return public._store_fail(u, p_product, p_key, 'RESTRICTED_FUNDS', pr.price_cents);
  end if;
  if (room->>'cash')::bigint < pr.price_cents then
    return public._store_fail(u, p_product, p_key, 'CASH_ONLY_PURCHASE', pr.price_cents);
  end if;

  begin
    insert into ledger_transactions (kind, idempotency_key, account_type, user_id, memo)
      values ('store_purchase', 'store:' || u || ':' || p_key, dom.account_type, u, 'Store Purchase — ' || pr.name)
      returning id into tx;
    -- 3. The house revenue account.
    perform public._lock_system_accounts(array['house_revenue']::account_kind[], dom.asset, dom.account_type);
    house := public._system_account('house_revenue', dom.asset, dom.account_type);
    perform public._post(tx, a, -pr.price_cents);
    perform public._post(tx, house, pr.price_cents);
    if dom.account_type = 'real' then perform public._withdraw_basis_sync(); end if;
    select w.balance into bal from wallet_accounts w where w.id = a;
    if bal < 0 then raise exception 'NEGATIVE_BALANCE'; end if;
    insert into user_cosmetics (user_id, cosmetic_id) values (u, pr.cosmetic_id);
    insert into store_purchases (user_id, product_id, cosmetic_id, product_name, price_cents, asset, account_type,
      ledger_tx_id, idempotency_key)
      values (u, pr.id, pr.cosmetic_id, pr.name, pr.price_cents, dom.asset, dom.account_type, tx, p_key)
      returning id into pid;
    perform public._audit(u, 'store_purchase', null, jsonb_build_object(
      'purchase', pid, 'product', pr.id, 'cosmetic', pr.cosmetic_id, 'price_cents', pr.price_cents,
      'asset', dom.asset, 'ledger_tx', tx));
  exception when others then
    get stacked diagnostics err = message_text;
    return public._store_fail(u, p_product, p_key, 'PURCHASE_FAILED', pr.price_cents, err);
  end;

  return jsonb_build_object('ok', true, 'replay', false, 'purchase_id', pid, 'product', pr.id,
    'skin', c.metadata->>'skin', 'price_cents', pr.price_cents, 'balance_cents', bal);
end $$;
revoke all on function public.store_purchase(text, text, bigint) from public, anon, authenticated;
grant execute on function public.store_purchase(text, text, bigint) to authenticated;

-- Store and Locker read model ---------------------------------------------------------------

create or replace function public._store_product_json(pr public.store_products, c public.cosmetics, p_owned boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', pr.id, 'kind', pr.kind, 'skin', c.metadata->>'skin', 'name', pr.name,
    'description', pr.description, 'rarity', c.rarity, 'price_cents', pr.price_cents,
    'currency', 'USD', 'available', pr.available, 'featured', pr.featured,
    'sort_order', pr.sort_order, 'modes', to_jsonb(pr.modes), 'preview', pr.preview,
    'owned', coalesce(p_owned, false))
$$;
revoke all on function public._store_product_json(public.store_products, public.cosmetics, boolean) from public, anon, authenticated;
grant execute on function public._store_product_json(public.store_products, public.cosmetics, boolean) to service_role;

-- The public catalog (visible products), and for a signed-in caller what they own, what is
-- equipped and what they can spend. Read only.
create or replace function public.store_catalog()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); dom money_domain_config; room jsonb; equipped text;
begin
  select * into dom from money_domain_config;
  if uid is not null then
    room := public._store_spendable(uid, dom.asset, dom.account_type);
    select c.metadata->>'skin' into equipped
      from user_prestige p
      join cosmetics c on c.id = p.equipped_character_skin_id and c.type = 'character_skin' and c.active
      join user_cosmetics o on o.cosmetic_id = c.id and o.user_id = uid
      where p.user_id = uid;
  end if;
  return jsonb_build_object(
    'signed_in', uid is not null,
    'purchases_open', public._play_domain_open(),
    'products', coalesce((
      select jsonb_agg(public._store_product_json(pr, c,
          uid is not null and exists (select 1 from user_cosmetics o where o.user_id = uid and o.cosmetic_id = c.id))
        order by pr.sort_order, pr.id)
      from store_products pr join cosmetics c on c.id = pr.cosmetic_id
      where pr.visible), '[]'::jsonb),
    'owned_skins', case when uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(c.metadata->>'skin' order by o.unlocked_at)
      from user_cosmetics o join cosmetics c on c.id = o.cosmetic_id
      where o.user_id = uid and c.type = 'character_skin' and c.active), '[]'::jsonb) end,
    'equipped_skin', equipped,
    'available_cents', (room->>'available')::bigint,
    'spendable_cents', (room->>'spendable')::bigint
  );
end $$;
revoke all on function public.store_catalog() from public, anon, authenticated;
grant execute on function public.store_catalog() to anon, authenticated;

-- Equip an owned character skin, or 'default' to wear the standard outfit. Takes effect at
-- the next match: a running match keeps the skin it admitted the player with.
create or replace function public.locker_equip(p_skin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid; c cosmetics; wanted text := nullif(btrim(coalesce(p_skin, '')), '');
begin
  u := public._store_user();
  if wanted is null or char_length(wanted) > 40 then raise exception 'BAD_REQUEST'; end if;
  perform public.prestige_sync_user(u);
  if wanted = 'default' then
    update user_prestige set equipped_character_skin_id = null, updated_at = clock_timestamp()
      where user_id = u;
    perform public._audit(u, 'locker_skin_equipped', null, jsonb_build_object('skin', 'default'));
    return jsonb_build_object('ok', true, 'equipped_skin', null);
  end if;
  select k.* into c from cosmetics k
    where k.type = 'character_skin' and k.active and k.metadata->>'skin' = wanted;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from user_cosmetics where user_id = u and cosmetic_id = c.id) then
    raise exception 'NOT_OWNED';
  end if;
  update user_prestige set equipped_character_skin_id = c.id, updated_at = clock_timestamp()
    where user_id = u;
  perform public._audit(u, 'locker_skin_equipped', null, jsonb_build_object('skin', wanted, 'cosmetic', c.id));
  return jsonb_build_object('ok', true, 'equipped_skin', wanted);
end $$;
revoke all on function public.locker_equip(text) from public, anon, authenticated;
grant execute on function public.locker_equip(text) to authenticated;

-- fps_character_skin: as 20261201230000, plus the mode. A skin is only signed into a ticket
-- for a mode its catalog entry supports (cosmetics.metadata.modes, kept in step with
-- store_products.modes by store_admin_update).
drop function if exists public.fps_character_skin(text);
create or replace function public.fps_character_skin(p_requested text default null, p_mode text default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  wanted text := nullif(btrim(coalesce(p_requested, '')), '');
  mode text := nullif(btrim(coalesce(p_mode, '')), '');
  found_key text;
begin
  if uid is null then return null; end if;
  if mode is not null and mode not in ('duel', 'bomb', 'br') then return null; end if;
  if wanted is not null then
    if char_length(wanted) > 40 then return null; end if;
    -- Admins may wear any character skin, released or not (development and testing).
    if public.has_role(uid, 'admin') then
      select c.metadata->>'skin' into found_key from public.cosmetics c
        where c.type = 'character_skin' and c.metadata->>'skin' = wanted;
      if found_key is not null then return found_key; end if;
    end if;
    select c.metadata->>'skin' into found_key
      from public.cosmetics c
      join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
      where c.type = 'character_skin' and c.active and c.metadata->>'skin' = wanted
        and (mode is null or coalesce(c.metadata->'modes', '["duel","bomb","br"]'::jsonb) ? mode);
    if found_key is not null then return found_key; end if;
  end if;
  select c.metadata->>'skin' into found_key
    from public.user_prestige p
    join public.cosmetics c on c.id = p.equipped_character_skin_id
    join public.user_cosmetics u on u.cosmetic_id = c.id and u.user_id = uid
    where p.user_id = uid and c.type = 'character_skin' and c.active
      and (mode is null or coalesce(c.metadata->'modes', '["duel","bomb","br"]'::jsonb) ? mode);
  return found_key;
end $$;
revoke all on function public.fps_character_skin(text, text) from public, anon, authenticated;
grant execute on function public.fps_character_skin(text, text) to authenticated;

-- Admin ------------------------------------------------------------------------------------

create or replace function public._store_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'FORBIDDEN'; end if;
  perform public._assert_live_session();
  perform public._require_admin_stepup();
  return uid;
end $$;
revoke all on function public._store_admin() from public, anon, authenticated;
grant execute on function public._store_admin() to service_role;

create or replace function public._store_admin_product_json(pr public.store_products)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(pr) || jsonb_build_object(
    'skin', c.metadata->>'skin', 'rarity', c.rarity, 'cosmetic_active', c.active,
    'purchases', (select count(*) from store_purchases s where s.product_id = pr.id),
    'revenue_cents', (select coalesce(sum(s.price_cents), 0) from store_purchases s where s.product_id = pr.id))
  from cosmetics c where c.id = pr.cosmetic_id
$$;
revoke all on function public._store_admin_product_json(public.store_products) from public, anon, authenticated;
grant execute on function public._store_admin_product_json(public.store_products) to service_role;

create or replace function public.store_admin_products()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._store_admin();
  return coalesce((select jsonb_agg(public._store_admin_product_json(pr) order by pr.sort_order, pr.id)
    from store_products pr), '[]'::jsonb);
end $$;
revoke all on function public.store_admin_products() from public, anon, authenticated;
grant execute on function public.store_admin_products() to authenticated;

-- Edits the catalog fields named in p_patch: name, description, price_cents, visible,
-- available, featured, sort_order, modes, preview. Never ownership, never money.
create or replace function public.store_admin_update(p_product text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public._store_admin();
  pr store_products;
  nx store_products;
  k text;
  v jsonb;
  m text;
  c cosmetics;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'BAD_REQUEST'; end if;
  select * into pr from store_products where id = p_product for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  nx := pr;
  for k, v in select key, value from jsonb_each(p_patch) loop
    case k
      when 'name' then
        if jsonb_typeof(v) <> 'string' or char_length(btrim(v #>> '{}')) not between 1 and 60 then raise exception 'BAD_NAME'; end if;
        nx.name := btrim(v #>> '{}');
      when 'description' then
        if jsonb_typeof(v) <> 'string' or char_length(btrim(v #>> '{}')) not between 1 and 400 then raise exception 'BAD_DESCRIPTION'; end if;
        nx.description := btrim(v #>> '{}');
      when 'price_cents' then
        if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)
          or (v #>> '{}')::numeric not between 1 and 50000 then raise exception 'BAD_PRICE'; end if;
        nx.price_cents := (v #>> '{}')::bigint;
      when 'visible' then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'BAD_REQUEST'; end if;
        nx.visible := (v #>> '{}')::boolean;
      when 'available' then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'BAD_REQUEST'; end if;
        nx.available := (v #>> '{}')::boolean;
      when 'featured' then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'BAD_REQUEST'; end if;
        nx.featured := (v #>> '{}')::boolean;
      when 'sort_order' then
        if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)
          or (v #>> '{}')::numeric not between -1000 and 1000 then raise exception 'BAD_ORDER'; end if;
        nx.sort_order := (v #>> '{}')::integer;
      when 'modes' then
        if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) not between 1 and 3 then raise exception 'BAD_MODES'; end if;
        nx.modes := array[]::text[];
        for m in select jsonb_array_elements_text(v) loop
          if m not in ('duel', 'bomb', 'br') or m = any (nx.modes) then raise exception 'BAD_MODES'; end if;
          nx.modes := nx.modes || m;
        end loop;
      when 'preview' then
        if jsonb_typeof(v) <> 'object' then raise exception 'BAD_PREVIEW'; end if;
        if exists (select 1 from jsonb_each(v) e
          where e.key not in ('card', 'hero') or jsonb_typeof(e.value) <> 'string'
            or (e.value #>> '{}') !~ '^/store/[a-z0-9_/-]{1,80}\.(webp|avif|png|jpg)$') then
          raise exception 'BAD_PREVIEW';
        end if;
        nx.preview := v;
      else
        raise exception 'BAD_FIELD %', k;
    end case;
  end loop;
  if nx.available then
    if nx.release_blocker is not null then raise exception 'RELEASE_BLOCKED'; end if;
    if not nx.visible then raise exception 'AVAILABLE_REQUIRES_VISIBLE'; end if;
    select * into c from cosmetics where id = nx.cosmetic_id;
    if not c.active then raise exception 'COSMETIC_INACTIVE'; end if;
  end if;
  if nx is not distinct from pr then
    return public._store_admin_product_json(pr);
  end if;
  update store_products set
    name = nx.name, description = nx.description, price_cents = nx.price_cents, visible = nx.visible,
    available = nx.available, featured = nx.featured, sort_order = nx.sort_order, modes = nx.modes,
    preview = nx.preview, updated_at = clock_timestamp(), updated_by = uid
  where id = pr.id
  returning * into nx;
  if nx.modes is distinct from pr.modes then
    update cosmetics set metadata = metadata || jsonb_build_object('modes', to_jsonb(nx.modes))
      where id = nx.cosmetic_id;
  end if;
  perform public._audit(uid, 'store_product_updated', null, jsonb_build_object(
    'product', pr.id, 'patch', p_patch,
    'before', jsonb_build_object('name', pr.name, 'price_cents', pr.price_cents, 'visible', pr.visible,
      'available', pr.available, 'featured', pr.featured, 'sort_order', pr.sort_order, 'modes', to_jsonb(pr.modes),
      'preview', pr.preview, 'description', pr.description)));
  return public._store_admin_product_json(nx);
end $$;
revoke all on function public.store_admin_update(text, jsonb) from public, anon, authenticated;
grant execute on function public.store_admin_update(text, jsonb) to authenticated;

-- Sales report for [p_from, p_to): totals, per product, recent purchases and failures, and a
-- ledger reconciliation of the purchases against their house_revenue postings.
create or replace function public.store_admin_report(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f timestamptz := coalesce(p_from, '-infinity'::timestamptz);
  t timestamptz := coalesce(p_to, 'infinity'::timestamptz);
  revenue bigint; ledger_rev bigint; ledger_user bigint; orphans bigint;
begin
  perform public._store_admin();
  if f >= t then raise exception 'BAD_RANGE'; end if;
  select coalesce(sum(price_cents), 0) into revenue from store_purchases where created_at >= f and created_at < t;
  select coalesce(sum(p.amount) filter (where w.kind = 'house_revenue'), 0),
         coalesce(-sum(p.amount) filter (where w.kind = 'user_available'), 0)
    into ledger_rev, ledger_user
    from store_purchases s
    join ledger_postings p on p.tx_id = s.ledger_tx_id
    join wallet_accounts w on w.id = p.account_id
    where s.created_at >= f and s.created_at < t;
  select count(*) into orphans from ledger_transactions lt
    where lt.kind = 'store_purchase' and not exists (select 1 from store_purchases s where s.ledger_tx_id = lt.id);
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'purchases', (select count(*) from store_purchases where created_at >= f and created_at < t),
    'revenue_cents', revenue,
    'unique_purchasers', (select count(distinct user_id) from store_purchases where created_at >= f and created_at < t),
    'failed', (select count(*) from store_purchase_failures where created_at >= f and created_at < t),
    'by_product', coalesce((
      select jsonb_agg(jsonb_build_object('product', pr.id, 'name', pr.name,
        'purchases', coalesce(x.n, 0), 'revenue_cents', coalesce(x.rev, 0)) order by pr.sort_order, pr.id)
      from store_products pr
      left join (select product_id, count(*) n, sum(price_cents) rev from store_purchases
        where created_at >= f and created_at < t group by product_id) x on x.product_id = pr.id), '[]'::jsonb),
    'failures_by_code', coalesce((
      select jsonb_object_agg(code, n) from (select code, count(*) n from store_purchase_failures
        where created_at >= f and created_at < t group by code) y), '{}'::jsonb),
    'recent', coalesce((
      select jsonb_agg(r order by r.created_at desc) from (
        select s.id, s.created_at, s.product_id, s.product_name, s.price_cents, s.ledger_tx_id, s.user_id, pf.username
        from store_purchases s left join profiles pf on pf.id = s.user_id
        where s.created_at >= f and s.created_at < t
        order by s.created_at desc limit 200) r), '[]'::jsonb),
    'recent_failures', coalesce((
      select jsonb_agg(r order by r.created_at desc) from (
        select x.id, x.created_at, x.product_id, x.code, x.price_cents, x.detail, x.user_id, pf.username
        from store_purchase_failures x left join profiles pf on pf.id = x.user_id
        where x.created_at >= f and x.created_at < t
        order by x.created_at desc limit 100) r), '[]'::jsonb),
    'reconciliation', jsonb_build_object(
      'purchases_cents', revenue, 'house_revenue_cents', ledger_rev, 'user_debit_cents', ledger_user,
      'orphan_ledger_txs', orphans,
      'ok', revenue = ledger_rev and revenue = ledger_user and orphans = 0)
  );
end $$;
revoke all on function public.store_admin_report(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.store_admin_report(timestamptz, timestamptz) to authenticated;

-- Withdraw basis -----------------------------------------------------------------------------
-- _withdraw_basis_apply_tx as in 20261015046000_leaderboard_poker.sql, plus the
-- store_purchase branch.
create or replace function public._withdraw_basis_apply_tx(
  p_tx_id uuid,
  p_kind text,
  p_game_id bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  leg record;
  v_game text := substring(p_kind from '^(.+)_(?:entry|refund|settlement)$');
  v_pot_e bigint;
  v_pot_b bigint;
  v_pot bigint;
  v_payout bigint;
  v_gain_e bigint;
  v_part_e bigint;
  v_part_b bigint;
  v_hold bigint;
begin
  if p_kind = 'deposit' then
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where p.amount > 0), 0) as amt
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where p.amount > 0), 0) > 0
    loop
      insert into withdraw_basis_bucket (user_id, deposits, eligible, bonus)
      values (leg.owner_id, leg.amt, leg.amt, 0)
      on conflict (user_id) do update
        set deposits = withdraw_basis_bucket.deposits + excluded.deposits,
            eligible = withdraw_basis_bucket.eligible + excluded.eligible;
    end loop;

  elsif p_kind in (
    'promo_reward', 'referral_reward', 'leaderboard_prize',
    'prestige_reward', 'partner_credit', 'slot_bonus'
  ) then
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where p.amount > 0), 0) as amt
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where p.amount > 0), 0) > 0
    loop
      insert into withdraw_basis_bucket (user_id, deposits, eligible, bonus)
      values (leg.owner_id, 0, 0, leg.amt)
      on conflict (user_id) do update
        set bonus = withdraw_basis_bucket.bonus + excluded.bonus;
    end loop;

  elsif p_kind = 'withdrawal' or p_kind = 'refund' then
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount), 0) as net,
        coalesce(sum(p.amount) filter (where w.kind = 'user_locked'), 0) as locked_delta
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
    loop
      insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
      if p_kind = 'withdrawal' and leg.net = 0 and leg.locked_delta > 0 then
        select b.eligible, b.bonus into v_part_e, v_part_b
        from withdraw_basis_bucket b where b.user_id = leg.owner_id;
        v_part_e := least(greatest(v_part_e, 0), leg.locked_delta);
        v_part_b := leg.locked_delta - v_part_e;
        update withdraw_basis_bucket
          set eligible = greatest(eligible - v_part_e, 0),
              bonus = greatest(bonus - v_part_b, 0)
          where user_id = leg.owner_id;
        insert into withdraw_basis_hold (user_id, eligible_part, bonus_part)
        values (leg.owner_id, v_part_e, v_part_b);
      elsif p_kind = 'refund' and leg.net = 0 and leg.locked_delta < 0 then
        select h.eligible_part, h.bonus_part, h.id
          into v_part_e, v_part_b, v_hold
        from withdraw_basis_hold h
        where h.user_id = leg.owner_id
        order by h.id desc
        limit 1;
        if found then
          update withdraw_basis_bucket
            set eligible = eligible + v_part_e, bonus = bonus + v_part_b
            where user_id = leg.owner_id;
          delete from withdraw_basis_hold where id = v_hold;
        end if;
      end if;
    end loop;

  elsif p_kind = 'store_purchase' then
    -- Store purchase (20261202040100): the price leaves user_available for house_revenue.
    -- It is spent from the deposit-backed part first (the purchase RPC only allows it when
    -- that part covers the whole price), the rest from bonus, so eligible + bonus keeps
    -- tracking what is left in the wallet.
    for leg in
      select w.owner_id,
        coalesce(-sum(p.amount) filter (where w.kind = 'user_available' and p.amount < 0), 0) as spent
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(-sum(p.amount) filter (where w.kind = 'user_available' and p.amount < 0), 0) > 0
    loop
      insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
      select b.eligible into v_part_e from withdraw_basis_bucket b where b.user_id = leg.owner_id;
      v_part_e := least(greatest(v_part_e, 0), leg.spent);
      v_part_b := leg.spent - v_part_e;
      update withdraw_basis_bucket
        set eligible = greatest(eligible - v_part_e, 0),
            bonus = greatest(bonus - v_part_b, 0)
        where user_id = leg.owner_id;
    end loop;

  elsif p_kind = 'poker_hand' and p_game_id is not null then
    -- The pot: contributions leave each seat stake pro rata, payouts take the pot's mix.
    v_pot_e := 0;
    v_pot := 0;
    for leg in
      select w.owner_id, hp.seat_id,
        coalesce(-sum(p.amount) filter (where p.amount < 0), 0) as put
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      join poker_hand_players hp on hp.hand_id = p_game_id and hp.user_id = w.owner_id
      where p.tx_id = p_tx_id and w.kind = 'user_locked'
      group by w.owner_id, hp.seat_id
      having coalesce(-sum(p.amount) filter (where p.amount < 0), 0) > 0
      order by w.owner_id
    loop
      select greatest(s.eligible, 0), greatest(s.bonus, 0) into v_part_e, v_part_b
      from withdraw_basis_stake s
      where s.user_id = leg.owner_id and s.game = 'poker' and s.game_id = leg.seat_id;
      v_part_e := coalesce(v_part_e, 0);
      v_part_b := coalesce(v_part_b, 0);
      if v_part_e + v_part_b > 0 then
        v_gain_e := least(v_part_e, (leg.put * v_part_e) / (v_part_e + v_part_b));
      else
        v_gain_e := 0;
      end if;
      update withdraw_basis_stake
        set eligible = greatest(eligible - v_gain_e, 0),
            bonus = greatest(bonus - (leg.put - v_gain_e), 0)
        where user_id = leg.owner_id and game = 'poker' and game_id = leg.seat_id;
      insert into withdraw_basis_poker_put (hand_id, user_id, put, eligible)
      values (p_game_id, leg.owner_id, leg.put, v_gain_e)
      on conflict (hand_id, user_id) do update set put = excluded.put, eligible = excluded.eligible;
      v_pot_e := v_pot_e + v_gain_e;
      v_pot := v_pot + leg.put;
    end loop;
    for leg in
      select w.owner_id, hp.seat_id,
        coalesce(sum(p.amount) filter (where p.amount > 0), 0) as amt
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      join poker_hand_players hp on hp.hand_id = p_game_id and hp.user_id = w.owner_id
      where p.tx_id = p_tx_id and w.kind = 'user_locked'
      group by w.owner_id, hp.seat_id
      having coalesce(sum(p.amount) filter (where p.amount > 0), 0) > 0
      order by w.owner_id
    loop
      if v_pot > 0 then
        v_gain_e := (leg.amt * v_pot_e) / v_pot;
      else
        v_gain_e := 0;
      end if;
      insert into withdraw_basis_stake (user_id, game, game_id, eligible, bonus)
      values (leg.owner_id, 'poker', leg.seat_id, v_gain_e, leg.amt - v_gain_e)
      on conflict (user_id, game, game_id) do update
        set eligible = withdraw_basis_stake.eligible + excluded.eligible,
            bonus = withdraw_basis_stake.bonus + excluded.bonus;
    end loop;

  elsif p_kind like '%\_entry' escape '\' and p_game_id is not null then
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where w.kind = 'user_locked' and p.amount > 0), 0) as stake
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where w.kind = 'user_locked' and p.amount > 0), 0) > 0
    loop
      insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
      select b.eligible into v_part_e from withdraw_basis_bucket b where b.user_id = leg.owner_id;
      v_part_e := least(greatest(v_part_e, 0), leg.stake);
      v_part_b := leg.stake - v_part_e;
      update withdraw_basis_bucket
        set eligible = greatest(eligible - v_part_e, 0),
            bonus = greatest(bonus - v_part_b, 0)
        where user_id = leg.owner_id;
      insert into withdraw_basis_stake (user_id, game, game_id, eligible, bonus)
      values (leg.owner_id, v_game, p_game_id, v_part_e, v_part_b)
      on conflict (user_id, game, game_id) do update
        set eligible = withdraw_basis_stake.eligible + excluded.eligible,
            bonus = withdraw_basis_stake.bonus + excluded.bonus;
      insert into withdraw_basis_ledger_stake (ledger_tx_id, user_id, eligible, bonus, stake_total)
      values (p_tx_id, leg.owner_id, v_part_e, v_part_b, leg.stake)
      on conflict (ledger_tx_id) do update
        set eligible = excluded.eligible,
            bonus = excluded.bonus,
            stake_total = excluded.stake_total,
            user_id = excluded.user_id;
    end loop;

  elsif p_kind like '%\_refund' escape '\' and p_game_id is not null then
    delete from withdraw_basis_ledger_stake s
    using ledger_transactions t
    where t.game_id = p_game_id and s.ledger_tx_id = t.id
      and t.kind::text = v_game || '_entry';
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where w.kind = 'user_available' and p.amount > 0), 0) as back
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where w.kind = 'user_available' and p.amount > 0), 0) > 0
    loop
      select s.eligible, s.bonus into v_part_e, v_part_b
      from withdraw_basis_stake s
      where s.user_id = leg.owner_id and s.game = v_game and s.game_id = p_game_id;
      if found then
        update withdraw_basis_bucket
          set eligible = eligible + v_part_e, bonus = bonus + v_part_b
          where user_id = leg.owner_id;
        delete from withdraw_basis_stake
          where user_id = leg.owner_id and game = v_game and game_id = p_game_id;
      end if;
    end loop;

  elsif p_kind like '%\_settlement' escape '\' and p_game_id is not null then
    if not exists (select 1 from withdraw_basis_stake s where s.game = v_game and s.game_id = p_game_id) then
      for leg in
        select w.owner_id,
          coalesce(sum(-p.amount) filter (where w.kind = 'user_locked' and p.amount < 0), 0) as stake
        from ledger_postings p
        join wallet_accounts w on w.id = p.account_id
        where p.tx_id = p_tx_id and w.owner_id is not null
        group by w.owner_id
        having coalesce(sum(-p.amount) filter (where w.kind = 'user_locked' and p.amount < 0), 0) > 0
      loop
        insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
        select b.eligible into v_part_e from withdraw_basis_bucket b where b.user_id = leg.owner_id;
        v_part_e := least(greatest(v_part_e, 0), leg.stake);
        v_part_b := leg.stake - v_part_e;
        update withdraw_basis_bucket
          set eligible = greatest(eligible - v_part_e, 0), bonus = greatest(bonus - v_part_b, 0)
          where user_id = leg.owner_id;
        insert into withdraw_basis_stake (user_id, game, game_id, eligible, bonus)
        values (leg.owner_id, v_game, p_game_id, v_part_e, v_part_b)
        on conflict (user_id, game, game_id) do update
          set eligible = withdraw_basis_stake.eligible + excluded.eligible,
              bonus = withdraw_basis_stake.bonus + excluded.bonus;
      end loop;
    end if;
    select coalesce(sum(s.eligible), 0), coalesce(sum(s.bonus), 0)
      into v_pot_e, v_pot_b
    from withdraw_basis_stake s
    where s.game = v_game and s.game_id = p_game_id;
    v_pot := v_pot_e + v_pot_b;
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where w.kind = 'user_available' and p.amount > 0), 0) as amt
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where w.kind = 'user_available' and p.amount > 0), 0) > 0
    loop
      v_payout := leg.amt;
      insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
      if v_pot > 0 then
        v_gain_e := (v_payout * v_pot_e) / v_pot;
      else
        v_gain_e := 0;
      end if;
      update withdraw_basis_bucket
        set eligible = eligible + v_gain_e,
            bonus = bonus + (v_payout - v_gain_e)
        where user_id = leg.owner_id;
    end loop;
    delete from withdraw_basis_stake where game = v_game and game_id = p_game_id;
  end if;
end $$;
revoke all on function public._withdraw_basis_apply_tx(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public._withdraw_basis_apply_tx(uuid, text, bigint) to service_role;
