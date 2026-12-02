-- Keeps the partner-credit clawback branch of _withdraw_basis_apply_tx.
--
-- Production's partner credit removal (20261017020000) also changed this function so a
-- clawback (a negative partner_credit posting) lowers the bonus bucket. That change was
-- never written back to the repo, so 20261202040100_store_locker redefined the function
-- from 20261015046000 and would have dropped it. This restores it on top of the
-- store_purchase branch. The body below is production's live definition plus that branch.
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

  elsif p_kind = 'partner_credit' then
    -- A grant posts a positive user_available amount. A clawback posts the
    -- same kind with a negative user_available amount, so a rebuild removes
    -- that bonus instead of leaving it in the bucket.
    for leg in
      select w.owner_id,
        coalesce(sum(p.amount) filter (where w.kind = 'user_available'), 0) as net
      from ledger_postings p
      join wallet_accounts w on w.id = p.account_id
      where p.tx_id = p_tx_id and w.owner_id is not null
      group by w.owner_id
      having coalesce(sum(p.amount) filter (where w.kind = 'user_available'), 0) <> 0
    loop
      if leg.net > 0 then
        insert into withdraw_basis_bucket (user_id, deposits, eligible, bonus)
        values (leg.owner_id, 0, 0, leg.net)
        on conflict (user_id) do update
          set bonus = withdraw_basis_bucket.bonus + excluded.bonus;
      else
        insert into withdraw_basis_bucket (user_id) values (leg.owner_id) on conflict (user_id) do nothing;
        update withdraw_basis_bucket
          set bonus = greatest(bonus + leg.net, 0)
          where user_id = leg.owner_id;
      end if;
    end loop;

  elsif p_kind in (
    'promo_reward', 'referral_reward', 'leaderboard_prize',
    'prestige_reward', 'slot_bonus'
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
