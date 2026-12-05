-- Backpack skins released (owner, 2026-12-05: "put backpacks in the store, 9,99 each"):
-- Molten Core, Cosmic Infinity and RGB Hyperdrive (20261205010000) on sale at $9.99 each, one
-- purchase per skin covering all three backpack levels. Their cosmetics become active (wearable
-- and equippable when owned), their products visible and available at 999 cents, the release
-- blocker cleared. Not featured.

update public.cosmetics
  set active = true
  where type = 'backpack_skin'
    and asset_key in ('pack:molten_core', 'pack:cosmic_infinity', 'pack:rgb_hyperdrive');

update public.store_products
  set price_cents = 999,
      release_blocker = null,
      visible = true,
      available = true,
      updated_at = now()
  where kind = 'backpack_skin'
    and id in ('molten_core_backpack', 'cosmic_infinity_backpack', 'rgb_hyperdrive_backpack');
