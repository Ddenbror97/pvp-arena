-- The Store spends like the games (owner, 2026-12-02).
--
-- Before: a purchase needed deposit-backed cash for the whole price, and promo, referral,
-- leaderboard-prize and partner holds were taken off what could be spent
-- (RESTRICTED_FUNDS, CASH_ONLY_PURCHASE). Pool, coinflip, jackpot, roulette, slots and
-- poker take any user_available balance, so promo credits can buy items now too.
--
--  * Spendable = the user_available balance. Holds keep limiting withdrawals only.
--  * The price is taken from deposit-backed cash first, then from bonus, as a game stake
--    is (_withdraw_basis_apply_tx store_purchase branch, unchanged): a player keeps any
--    promo left over and gives up that much withdrawable cash.
--  * A purchase is not a wager: it does not count toward promo, referral or prize
--    playthrough.
--  * Self-exclusion, bots and the real-play switch still block purchases.

-- What the user can spend in the Store right now, in the given money domain: the whole
-- user_available balance, as a game stake can (promo, referral, prize and partner credit
-- included). Holds only limit withdrawals.
create or replace function public._store_spendable(p_user uuid, p_asset text, p_type text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare bal bigint;
begin
  select w.balance into bal from wallet_accounts w
    where w.owner_id = p_user and w.kind = 'user_available' and w.asset = p_asset and w.account_type = p_type;
  bal := greatest(coalesce(bal, 0), 0);
  return jsonb_build_object('available', bal, 'spendable', bal);
end $$;
revoke all on function public._store_spendable(uuid, text, text) from public, anon, authenticated;
grant execute on function public._store_spendable(uuid, text, text) to service_role;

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
  if a is null or (room->>'spendable')::bigint < pr.price_cents then
    return public._store_fail(u, p_product, p_key, 'INSUFFICIENT_BALANCE', pr.price_cents);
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
