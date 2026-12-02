# PvPStrike Premium Skin Store & Character Locker

The Store sells cosmetic character skins for real money from the player's existing USD wallet.
My Locker is where players equip what they own. This doc covers the money path, the rules
it enforces, how to add a product, and the open release blocker (Woodland Ghillie).

## Pieces

| Where | What |
| --- | --- |
| `supabase/migrations/20261202040000_store_tx_kind.sql` | ledger kind `store_purchase` |
| `supabase/migrations/20261202040100_store_locker.sql` | catalog, purchase records, failure log, RPCs, admin, withdraw-basis branch |
| `src/routes/store.tsx`, `src/components/store/*` | `/store` page (lazy route chunk): Featured, one page per non-empty category, My Locker |
| `src/components/store/SkinViewer.tsx` | the 3D preview: a lazy chunk, one renderer, made on demand and released on close |
| `src/lib/store/api.ts` | client reads and calls (no prices or balances decided in the browser) |
| `src/components/admin/StoreAdmin.tsx` | admin console tab **Money → Store** |
| `scripts/store/render-previews.mjs` | the product art: real renders of the game's operators (no generated images) |
| `src/routes/rewards.tsx` | Rewards (formerly Prestige); `/prestige` redirects here with a 301 |

## Catalog at launch

| Product | Price | Shown | Notes |
| --- | --- | --- | --- |
| Azrael — Death Stalker | $15.99 | featured | cloak is cosmetic bones only (no hitbox change) |
| The Enforcer | $15.99 | featured | shoulder plates go with the vest (not drawn in BR) |
| Shadow Operator | $9.99 | yes | |
| Desert Raider | $9.99 | yes | |
| Woodland Ghillie | — | hidden | fairness release blocker (below) |

Fairness notes for the two premium skins: Azrael is as dark as Shadow Operator (charcoal), with
a bone-white skull mask that stands out; The Enforcer shows bare skin and gunmetal. Neither is
camouflage. Azrael's cloak widens the drawn silhouette behind the body; hit detection is
unchanged (the cloak has no hitbox), so it never hides a hittable part.

## Money path (one ledger, no second wallet)

A purchase is one balanced ledger transaction in the money domain of `money_domain_config`
(USD / `real` in production):

```
user_available   -price
house_revenue    +price      kind store_purchase, memo "Store Purchase — <name>"
```

`store_purchase(p_product, p_key, p_expected_cents)` (security definer, `authenticated` only):

1. `_store_user()`: signed in with a live browser session (role `authenticated`, a
   `session_id` that is still active), and has a profile. Service tooling cannot buy.
2. Idempotency: the key is per user (`store:<uid>:<key>` in the ledger, unique per user in
   `store_purchases`). The same key returns the first result (`replay: true`), never a second
   charge. The same key for another product is `IDEMPOTENCY_CONFLICT`.
3. A per-user advisory lock serializes one player's purchases (double clicks, two tabs,
   two products at once).
4. Checks: not a bot, not self-excluded, real-money play open (`_play_domain_open()`),
   product visible + available + no release blocker + cosmetic active, the confirmed price
   equals the catalog price (`PRICE_CHANGED` otherwise: a client price is never charged).
5. Lock order (as `20261014356000_lock_order.sql`): product row (share), the buyer's wallets,
   then `house_revenue`. Not already owned (`ALREADY_OWNED`).
6. Spendable, all three must cover the price:
   * `available`: the `user_available` balance (`INSUFFICIENT_BALANCE`). `user_locked`
     (pending withdrawals, stakes in play) is never spent.
   * `free`: available minus reward/partner holds (promo, referral and leaderboard-prize
     playthrough, partner release block and profit hold) (`RESTRICTED_FUNDS`).
   * `cash`: in the real domain, the deposit-backed part of the balance (withdraw basis
     `eligible`). Bonus credit cannot buy cosmetics (`CASH_ONLY_PURCHASE`).
7. Inside one sub-transaction: ledger transaction, both postings, withdraw-basis sync,
   ownership (`user_cosmetics`), purchase record (`store_purchases`), audit
   (`audit_logs: store_purchase`). Any error rolls all of it back and is recorded as
   `PURCHASE_FAILED`; nothing is charged.

Business refusals return `{ok:false, code}` and are recorded in `store_purchase_failures`
(for the admin report); nothing else is written. The withdraw basis takes the price from
`eligible` first (`_withdraw_basis_apply_tx` branch `store_purchase`), so a full basis rebuild
gives the same buckets as the incremental path (tested).

Records are immutable: `store_purchases` rejects UPDATE and DELETE (trigger). No browser role
can read or write `store_products`, `store_purchases` or `store_purchase_failures` directly
(RLS on, no grants); `user_cosmetics` stays select-own only, so ownership cannot be self-granted.

## Locker and matches

* `locker_equip(p_skin)` saves the equipped skin on the server (`'default'` clears it). Only
  owned, active skins. Audited.
* `fps_character_skin(p_requested, p_mode)` signs into the match ticket: the equipped, owned,
  active skin, if enabled for that mode (`cosmetics.metadata.modes`, kept in step with the
  product's modes). `?skin=` on a page is still a testing request (admins may wear any skin).
* A change applies from the next match. The rooms take the skin when the player joins (5v5),
  before the match starts (1v1) or before take-off (Battle Royale); a reconnect during the
  match keeps the skin it started with (`tests/fps-skin-match-lock.test.ts`).

## Adding a product

1. The skin exists in `src/lib/fps/character-skins.ts` (registry, GLB) and as an inactive
   `cosmetics` row (`asset_key 'skin:<id>'`, `metadata.skin`, `metadata.modes`).
2. Render the art: `node scripts/store/render-previews.mjs <skin_id>` writes
   `public/store/skins/<id>-card.{webp,avif}` (600×760) and `<id>-hero.{webp,avif}`
   (1200×675). Add the skin to `CARD` in the script for its rig, pose and exposure.
3. A migration: activate the cosmetic and insert the product, for example

   ```sql
   update public.cosmetics set active = true where asset_key = 'skin:new_skin';
   insert into public.store_products
     (id, kind, cosmetic_id, name, description, price_cents, visible, available, featured, sort_order, modes, preview)
   select 'new_skin', 'character_skin', c.id, 'New Skin', 'One or two sentences.', 999,
     true, true, false, 40, array['duel','bomb','br'],
     jsonb_build_object('card', '/store/skins/new_skin-card.webp', 'hero', '/store/skins/new_skin-hero.webp')
   from public.cosmetics c where c.asset_key = 'skin:new_skin';
   ```

   Prices are whole cents. There are no discount, timer or stock fields, by design.
4. Afterwards admins edit name, description, price, visibility, availability, featured,
   order, modes and preview paths in **Admin → Money → Store**. Every change is audited with
   its before state. Admins cannot grant ownership, move money, or release a product with a
   release blocker.
5. A new kind of product (weapon skins, for example) adds a `kind` value, an entry in
   `STORE_CATEGORIES` (`src/components/store/labels.ts`) and its grant step in
   `store_purchase`. The rail shows a category only when it has visible products.

## Release blocker: Woodland Ghillie (fairness)

A full ghillie suit (burlap strips, leaf cloth, netted hood) is camouflage. In the woodland
and grass of Battle Royale, and at range in 1v1 and 5v5, it makes the wearer harder to see.
Selling it would sell a visibility advantage. The product is in the catalog with
`visible = false`, `available = false` and a `release_blocker`, so it cannot be bought or
switched on from the admin console. The rules of play are unchanged.

Options for the owner (pick one, then clear the blocker in a migration):

1. **Fair variant**: keep the ghillie silhouette, but tone the colours and add team arm
   bands and a brighter hood, so it reads at the same distance as the other skins (art change,
   then a visibility check against the default skin on the BR terrain).
2. **Free for everyone**: give every player a ghillie (or a camouflage of the same strength),
   so no one pays for the advantage.
3. **Non-competitive only**: allow it in modes or places where visibility does not decide
   fights (for example lobby and warm-up only), via the product's `modes`.
4. **Do not sell it**.

## Tests

* `tests/db/store.integration.test.ts` (isolated `pvp_test` schema, test balances only):
  success, exact $9.99, insufficient, duplicate key, double click, two skins at once,
  overspend race with another money path, unknown/hidden/unavailable/blocked products, price
  manipulation, direct table writes and self-grant refused, unauthenticated / no session /
  revoked / expired sessions, retry with the same key, ledger failure and ownership failure
  rollback, locked funds, bonus credit, promo holds, withdraw-basis parity, paused play,
  catalog, Locker and mode-aware tickets, admin step-up, validation, audit, report and
  reconciliation.
* `tests/db/security.integration.test.ts`: the new functions in the browser-callable allowlist.
* `tests/fps-skin-match-lock.test.ts`: a reconnect keeps the match's skin.
