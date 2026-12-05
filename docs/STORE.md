# PvPStrike Premium Skin Store & Character Locker

The Store sells cosmetic character skins for real money from the player's existing USD wallet.
My Locker is where players equip what they own. This doc covers the money path, the rules
it enforces, how to add a product, and the Woodland Ghillie fairness review.

## Pieces

| Where                                                  | What                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `supabase/migrations/20261202040000_store_tx_kind.sql` | ledger kind `store_purchase`                                                           |
| `supabase/migrations/20261202040100_store_locker.sql`  | catalog, purchase records, failure log, RPCs, admin, withdraw-basis branch             |
| `src/routes/store.tsx`, `src/components/store/*`       | `/store` page (lazy route chunk): Featured, one page per non-empty category, My Locker |
| `src/components/store/SkinViewer.tsx`                  | the 3D preview: a lazy chunk, one renderer, made on demand and released on close       |
| `src/lib/store/api.ts`                                 | client reads and calls (no prices or balances decided in the browser)                  |
| `src/components/admin/StoreAdmin.tsx`                  | admin console tab **Money → Store**                                                    |
| `scripts/store/render-previews.mjs`                    | the product art: real renders of the game's operators (no generated images)            |
| `src/routes/rewards.tsx`                               | Rewards (formerly Prestige); `/prestige` redirects here with a 301                     |

## Catalog at launch

| Product                    | Price  | Shown    | Notes                                                                            |
| -------------------------- | ------ | -------- | -------------------------------------------------------------------------------- |
| Azrael — Death Stalker     | $15.99 | featured | cloak is cosmetic bones only (no hitbox change)                                  |
| The Enforcer               | $15.99 | featured | shoulder plates go with the vest (not drawn in BR)                               |
| Shadow Operator            | $9.99  | yes      |                                                                                  |
| Desert Raider              | $9.99  | yes      |                                                                                  |
| Woodland Ghillie           | $24.99 | yes      | released by the owner after the fairness review (below)                          |
| Neon Maverick              | $14.99 | yes      | released 2026-12-02 (`20261202080000`); stylized operator, not camouflage        |
| Violet Descent (parachute) | $4.99  | yes      | released 2026-12-02 (`20261202080000`); Battle Royale only; id `purple_dominion` |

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
6. Spendable: the whole `user_available` balance, as for a game stake
   (`INSUFFICIENT_BALANCE`). Promo, referral, leaderboard-prize and partner credit can buy
   items; their holds only limit withdrawals. `user_locked` (pending withdrawals, stakes in
   play) is never spent. The withdraw basis takes the price from deposit-backed cash
   (`eligible`) first, then from bonus, as a stake does. A purchase is not a wager and does not
   count toward playthrough. (`20261202100000`; before it, purchases were deposit-backed only
   and refused with `RESTRICTED_FUNDS` or `CASH_ONLY_PURCHASE`.)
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

- `locker_equip(p_skin)` saves the equipped skin on the server (`'default'` clears it). Only
  owned, active skins. Audited.
- `fps_character_skin(p_requested, p_mode)` signs into the match ticket: the equipped, owned,
  active skin, if enabled for that mode (`cosmetics.metadata.modes`, kept in step with the
  product's modes). `?skin=` on a page is still a testing request (admins may wear any skin).
- A change applies from the next match. The rooms take the skin when the player joins (5v5),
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

## Parachutes (20261202070000)

Parachute skins are their own category (`kind 'parachute_skin'`, Battle Royale only), on the
same ledger, purchase function and audit as the character skins.

- Registry: `src/lib/fps/parachute-skins.ts` (the canopy GLB, its smoke colours, a two-bit code
  for the BR player row). Canopies are built by `art/blender/br/build_canopy.mjs --skin <id>`
  from the default wing (same shape, deploy, steering, dive and landing) with
  `canopy_skin_textures.py`'s textures; the smoke is `src/lib/fps/br/canopy-smoke.ts`, drawn by
  every client from the canopies it draws. Only the skin's code is synced.
- Locker: `locker_equip_parachute(p_chute)` (the canopy slot, `'default'` clears it);
  `fps_parachute_skin(p_requested)` signs the canopy into the battle royale ticket (`chute`).
  `?chute=` on the BR page is a testing request (admins may fly any canopy).
- `store_catalog()` adds `owned_parachutes` and `equipped_parachute`; the Store shows a
  Parachutes page when a parachute product is visible, and My Locker always lists the standard
  canopy and the owned ones.
- Violet Descent (id `purple_dominion`, built as "Purple Dominion"): added unpublished (cosmetic
  inactive, product hidden and unavailable), then renamed and released by the owner on
  2026-12-02 at $4.99: `20261202080000` renames it, sets the cosmetic active and the product
  visible and available. Art: `public/store/parachutes/` (rendered from the
  game's canopy by `SKY=1 SKIN=<id> W=… H=… node scripts/br/canopy-check/capture.mjs`).
  Licensing: `public/fps/br/models/ATTRIBUTION-parachutes.md` (all original work).

## Backpacks (20261205010000)

Backpack skins are their own category (`kind 'backpack_skin'`, Battle Royale only), on the
same ledger, purchase function and audit as the other cosmetics. **One skin covers all three
backpack levels**: one cosmetic, one product, one entitlement; the level a player loots decides
the pack's model and capacity, the skin only how it is drawn ("One skin. All three backpack
levels.").

- Registry: `src/lib/fps/backpack-skins.ts` (Molten Core `molten_core`, Cosmic Infinity
  `cosmic_infinity`, RGB Hyperdrive `rgb_hyperdrive`; products `<id>_backpack`; Mythic, the
  Elemental Energy collection; a two-bit code for the BR player row, bits 26–27).
- Look: `src/lib/fps/br/backpack-skin-material.ts`, a material over the existing worn packs
  (gear.glb `backpack-1` … `-3`), laid in each pack's own space (triplanar), so the photo-scanned
  UV atlases are not used and nothing stretches across their islands; the pack's own normal map
  and photo shading keep its seams, webbing and zippers. One shared set of tiling textures
  (`public/fps/br/backpack-skins/`, `art/blender/br/backpack_skin_textures.py`, 1.4 MB with the
  low tier's half-size copies), each level its own scale and composition. Animated on the
  client's clock: nothing synced but the skin's code. Downloaded only when someone in view wears
  one (the shader programs are built behind the loading screen, without the textures).
- Locker: `locker_equip_backpack(p_pack)` (the backpack slot, `'default'` clears it);
  `fps_backpack_skin(p_requested)` signs the skin into the battle royale ticket (`pack`). `?pack=`
  on the BR page is a testing request (admins may wear any).
- `store_catalog()` adds `owned_backpacks` and `equipped_backpack`; the Store shows a Backpacks
  page when a backpack product is visible; its preview is the game's own pack in the live
  material, with Level 1 / 2 / 3 buttons. My Locker lists the owned skins.
- **Released 2026-12-05 at $9.99 each** (owner; 20261205020000: cosmetics active, products
  visible and available, blocker cleared, not featured). Before that they were added
  unpublished: cosmetics inactive, products hidden, unavailable and blocked
  (`release_blocker`), with a placeholder price ($9.99; the column needs one) that is never
  charged while the product is unavailable. Releasing one: a migration setting its cosmetic
  active, then the admin console setting the product's price, clearing the blocker and making it
  visible and available. Art: `public/store/backpacks/` (rendered from the game's packs by
  `scripts/br/backpack-check/capture.mjs`). Licensing: all original work (procedural textures;
  the packs are the existing gear.glb models, `ATTRIBUTION-gear.md`).

## Woodland Ghillie (fairness review)

A full ghillie suit (burlap strips, leaf cloth, netted hood) is camouflage: in the woodland and
grass of Battle Royale, and at range in 1v1 and 5v5, it makes the wearer harder to see. This was
flagged before release with four options (tone it down, free for everyone, only where it does
not matter, not for sale). The owner decided on 2026-12-01 to sell it as it is, at $24.99, in
every mode. The rules of play are unchanged.

`release_blocker` stays in the schema for any future product: while it is set, the product
cannot be bought or switched on from the admin console; a migration clears it.

## Owner decisions (2026-12-01)

- Store purchases spend like the games (owner, 2026-12-02, replacing "deposited funds only"
  from 2026-12-01): any available balance, promo credits included, deposit-backed cash
  first; locked funds are never touched.
- Self-excluded players cannot buy; purchases pause when real-money play is switched off.

## Tests

- `tests/db/store.integration.test.ts` (isolated `pvp_test` schema, test balances only):
  success, exact $9.99, insufficient, duplicate key, double click, two skins at once,
  overspend race with another money path, unknown/hidden/unavailable/blocked products, price
  manipulation, direct table writes and self-grant refused, unauthenticated / no session /
  revoked / expired sessions, retry with the same key, ledger failure and ownership failure
  rollback, locked funds, promo and referral credit purchases, promo playthrough kept, withdraw-basis parity, paused play,
  catalog, Locker and mode-aware tickets, admin step-up, validation, audit, report and
  reconciliation.
- `tests/db/security.integration.test.ts`: the new functions in the browser-callable allowlist.
- `tests/fps-skin-match-lock.test.ts`: a reconnect keeps the match's skin.
