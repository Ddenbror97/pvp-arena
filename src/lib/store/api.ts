import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isCharacterSkinId, type CharacterSkinId, type SkinMode } from "@/lib/fps/character-skins";
import { isParachuteSkinId, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { isBackpackSkinId, type BackpackSkinId } from "@/lib/fps/backpack-skins";
import {
  WEAPON_SKINS,
  isSkinnableGun,
  isWeaponSkinId,
  type SkinnableGun,
  type WeaponSkinId,
} from "@/lib/fps/weapon-skins";

/**
 * Premium Skin Store and Locker (supabase/migrations/20261202040100_store_locker.sql).
 * Every price, balance and ownership here is read from the database. The browser sends the
 * product, an idempotency key and the price it showed; the server decides and charges.
 */

export type StoreProduct = {
  id: string;
  kind: "character_skin";
  skin: CharacterSkinId;
  name: string;
  description: string;
  rarity: string;
  /** Integer cents (USD). */
  priceCents: number;
  available: boolean;
  featured: boolean;
  sortOrder: number;
  modes: SkinMode[];
  preview: { card?: string; hero?: string };
  owned: boolean;
};

/** A parachute skin for sale (Battle Royale only; parachute-skins.ts). */
export type ParachuteProduct = Omit<StoreProduct, "kind" | "skin"> & {
  kind: "parachute_skin";
  chute: ParachuteSkinId;
};

/** A weapon skin for sale (weapon-skins.ts): one gun, every mode. */
export type WeaponSkinProduct = Omit<StoreProduct, "kind" | "skin"> & {
  kind: "weapon_skin";
  weaponSkin: WeaponSkinId;
  gun: SkinnableGun;
};

/**
 * A backpack skin for sale (Battle Royale only; backpack-skins.ts): one product unlocks the look
 * on all three backpack levels.
 */
export type BackpackProduct = Omit<StoreProduct, "kind" | "skin"> & {
  kind: "backpack_skin";
  pack: BackpackSkinId;
};

export type StoreCatalog = {
  signedIn: boolean;
  purchasesOpen: boolean;
  /** Character skins. */
  products: StoreProduct[];
  /** Parachute skins (20261202060000), their own category. */
  parachutes: ParachuteProduct[];
  ownedSkins: CharacterSkinId[];
  equippedSkin: CharacterSkinId | null;
  ownedParachutes: ParachuteSkinId[];
  equippedParachute: ParachuteSkinId | null;
  /** Weapon skins (20261202090000), their own category. */
  weaponSkins: WeaponSkinProduct[];
  ownedWeaponSkins: WeaponSkinId[];
  /** The skin equipped on each gun (guns without one are absent). */
  equippedWeaponSkins: Partial<Record<SkinnableGun, WeaponSkinId>>;
  /** Backpack skins (20261205010000), their own category. */
  backpacks: BackpackProduct[];
  ownedBackpacks: BackpackSkinId[];
  equippedBackpack: BackpackSkinId | null;
  /** user_available, cents (signed in only). */
  availableCents: number | null;
  /** What the Store can spend: the whole available balance, promo credits included (signed in only). */
  spendableCents: number | null;
};

export type PurchaseResult =
  | {
      ok: true;
      replay: boolean;
      purchaseId: string;
      product: string;
      skin: CharacterSkinId | null;
      priceCents: number;
      balanceCents: number;
    }
  | { ok: false; code: StoreErrorCode };

export type StoreErrorCode =
  | "INSUFFICIENT_BALANCE"
  | "RESTRICTED_FUNDS"
  | "CASH_ONLY_PURCHASE"
  | "ALREADY_OWNED"
  | "PRODUCT_UNAVAILABLE"
  | "PRICE_CHANGED"
  | "STORE_PAUSED"
  | "SELF_EXCLUDED"
  | "IDEMPOTENCY_CONFLICT"
  | "INVALID_IDEMPOTENCY_KEY"
  | "PURCHASE_FAILED"
  | "AUTH_REQUIRED"
  | "SESSION"
  | "FORBIDDEN"
  | "NETWORK";

const int = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};
const MODES: readonly SkinMode[] = ["duel", "bomb", "br"];

/** The fields every product has (price, flags, modes, art), or null for a malformed row. */
function parseCommon(r: Record<string, unknown>): Omit<StoreProduct, "kind" | "skin"> | null {
  const price = int(r["price_cents"]);
  if (price === null || price <= 0) return null;
  const preview = (r["preview"] ?? {}) as Record<string, unknown>;
  const path = (v: unknown) =>
    typeof v === "string" && /^\/store\/[a-z0-9_/-]{1,80}\.(webp|avif|png|jpg)$/.test(v)
      ? v
      : undefined;
  const card = path(preview["card"]);
  const hero = path(preview["hero"]);
  return {
    id: String(r["id"]),
    name: String(r["name"] ?? ""),
    description: String(r["description"] ?? ""),
    rarity: String(r["rarity"] ?? ""),
    priceCents: price,
    available: r["available"] === true,
    featured: r["featured"] === true,
    sortOrder: int(r["sort_order"]) ?? 100,
    modes: (Array.isArray(r["modes"]) ? r["modes"] : []).filter((m): m is SkinMode =>
      MODES.includes(m as SkinMode),
    ),
    preview: { ...(card ? { card } : {}), ...(hero ? { hero } : {}) },
    owned: r["owned"] === true,
  };
}

/** A character skin product (rows of another kind: null). */
export function parseProduct(raw: unknown): StoreProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const skin = r["skin"];
  if ((r["kind"] ?? "character_skin") !== "character_skin") return null;
  if (!isCharacterSkinId(skin) || skin === "default") return null;
  const base = parseCommon(r);
  return base ? { ...base, kind: "character_skin", skin } : null;
}

/** A parachute product row (kind parachute_skin; its key in `skin`, a parachute skin id). */
export function parseParachute(raw: unknown): ParachuteProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const chute = r["skin"];
  if (r["kind"] !== "parachute_skin" || !isParachuteSkinId(chute) || chute === "default")
    return null;
  const base = parseCommon(r);
  return base ? { ...base, kind: "parachute_skin", chute } : null;
}

/** A weapon skin product row (kind weapon_skin; its key in `skin`, a weapon skin id). */
export function parseWeaponSkin(raw: unknown): WeaponSkinProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = r["skin"];
  if (r["kind"] !== "weapon_skin" || !isWeaponSkinId(id)) return null;
  const base = parseCommon(r);
  return base ? { ...base, kind: "weapon_skin", weaponSkin: id, gun: WEAPON_SKINS[id].gun } : null;
}

/** A backpack skin product row (kind backpack_skin; its key in `skin`, a backpack skin id). */
export function parseBackpack(raw: unknown): BackpackProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const pack = r["skin"];
  if (r["kind"] !== "backpack_skin" || !isBackpackSkinId(pack) || pack === "default") return null;
  const base = parseCommon(r);
  return base ? { ...base, kind: "backpack_skin", pack } : null;
}

export function parseCatalog(raw: unknown): StoreCatalog {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(r["products"]) ? r["products"] : [];
  const products = rows
    .map(parseProduct)
    .filter((p): p is StoreProduct => p !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const parachutes = rows
    .map(parseParachute)
    .filter((p): p is ParachuteProduct => p !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const ownedChutes = (Array.isArray(r["owned_parachutes"]) ? r["owned_parachutes"] : []).filter(
    (s): s is ParachuteSkinId => isParachuteSkinId(s) && s !== "default",
  );
  const chute = r["equipped_parachute"];
  const weaponSkins = rows
    .map(parseWeaponSkin)
    .filter((p): p is WeaponSkinProduct => p !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const ownedWeapons = (
    Array.isArray(r["owned_weapon_skins"]) ? r["owned_weapon_skins"] : []
  ).filter(isWeaponSkinId);
  const equippedWeapons: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
  const rawEquipped = r["equipped_weapon_skins"];
  if (rawEquipped && typeof rawEquipped === "object")
    for (const [gun, id] of Object.entries(rawEquipped as Record<string, unknown>))
      if (isSkinnableGun(gun) && isWeaponSkinId(id) && WEAPON_SKINS[id].gun === gun)
        equippedWeapons[gun] = id;
  const backpacks = rows
    .map(parseBackpack)
    .filter((p): p is BackpackProduct => p !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const ownedPacks = (Array.isArray(r["owned_backpacks"]) ? r["owned_backpacks"] : []).filter(
    (s): s is BackpackSkinId => isBackpackSkinId(s) && s !== "default",
  );
  const pack = r["equipped_backpack"];
  const owned = (Array.isArray(r["owned_skins"]) ? r["owned_skins"] : []).filter(
    (s): s is CharacterSkinId => isCharacterSkinId(s) && s !== "default",
  );
  const equipped = r["equipped_skin"];
  return {
    signedIn: r["signed_in"] === true,
    purchasesOpen: r["purchases_open"] === true,
    products,
    parachutes,
    ownedSkins: [...new Set(owned)],
    equippedSkin: isCharacterSkinId(equipped) && equipped !== "default" ? equipped : null,
    ownedParachutes: [...new Set(ownedChutes)],
    equippedParachute: isParachuteSkinId(chute) && chute !== "default" ? chute : null,
    weaponSkins,
    ownedWeaponSkins: [...new Set(ownedWeapons)],
    equippedWeaponSkins: equippedWeapons,
    backpacks,
    ownedBackpacks: [...new Set(ownedPacks)],
    equippedBackpack: isBackpackSkinId(pack) && pack !== "default" ? pack : null,
    availableCents: int(r["available_cents"]),
    spendableCents: int(r["spendable_cents"]),
  };
}

export function storeCatalogQuery(userId: string | null) {
  return queryOptions({
    queryKey: ["store-catalog", userId],
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("store_catalog" as never);
      if (error) throw error;
      return parseCatalog(data);
    },
  });
}

/** A fresh idempotency key: one per confirmed purchase, reused by its retries. */
export function purchaseKey(): string {
  return crypto.randomUUID();
}

export function errorCode(error: unknown): StoreErrorCode {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/AUTH_REQUIRED/.test(message)) return "AUTH_REQUIRED";
  if (/SESSION|LIVE_SESSION_REQUIRED|JWT/i.test(message)) return "SESSION";
  if (/FORBIDDEN/.test(message)) return "FORBIDDEN";
  if (/fetch|network|Failed to/i.test(message)) return "NETWORK";
  return "PURCHASE_FAILED";
}

export async function purchaseProduct(
  product: string,
  key: string,
  expectedCents: number,
): Promise<PurchaseResult> {
  let data: unknown;
  try {
    const r = await supabase.rpc(
      "store_purchase" as never,
      { p_product: product, p_key: key, p_expected_cents: expectedCents } as never,
    );
    if (r.error) return { ok: false, code: errorCode(r.error) };
    data = r.data;
  } catch (error) {
    return { ok: false, code: errorCode(error) };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  if (r["ok"] !== true) {
    const code = String(r["code"] ?? "PURCHASE_FAILED") as StoreErrorCode;
    return { ok: false, code };
  }
  const skin = r["skin"];
  return {
    ok: true,
    replay: r["replay"] === true,
    purchaseId: String(r["purchase_id"]),
    product: String(r["product"]),
    skin: isCharacterSkinId(skin) ? skin : null,
    priceCents: int(r["price_cents"]) ?? 0,
    balanceCents: int(r["balance_cents"]) ?? 0,
  };
}

/** Equip an owned skin, or "default". Applies from the player's next match. */
export async function equipSkin(skin: CharacterSkinId): Promise<CharacterSkinId | null> {
  const { data, error } = await supabase.rpc("locker_equip" as never, { p_skin: skin } as never);
  if (error) throw error;
  const v = ((data ?? {}) as Record<string, unknown>)["equipped_skin"];
  return isCharacterSkinId(v) && v !== "default" ? v : null;
}

/** Equip an owned canopy, or "default". Applies from the player's next Battle Royale match. */
export async function equipParachute(chute: ParachuteSkinId): Promise<ParachuteSkinId | null> {
  const { data, error } = await supabase.rpc(
    "locker_equip_parachute" as never,
    { p_chute: chute } as never,
  );
  if (error) throw error;
  const v = ((data ?? {}) as Record<string, unknown>)["equipped_parachute"];
  return isParachuteSkinId(v) && v !== "default" ? v : null;
}

/**
 * Equip an owned backpack skin, or "default". Applies from the player's next Battle Royale match,
 * on every backpack level they pick up.
 */
export async function equipBackpack(pack: BackpackSkinId): Promise<BackpackSkinId | null> {
  const { data, error } = await supabase.rpc(
    "locker_equip_backpack" as never,
    { p_pack: pack } as never,
  );
  if (error) throw error;
  const v = ((data ?? {}) as Record<string, unknown>)["equipped_backpack"];
  return isBackpackSkinId(v) && v !== "default" ? v : null;
}

/**
 * Equip an owned weapon skin on its gun, or take a gun's skin off (`{ clear: gun }`). Applies
 * from the player's next match. Returns what is equipped on every gun now.
 */
export async function equipWeaponSkin(
  choice: WeaponSkinId | { clear: SkinnableGun },
): Promise<Partial<Record<SkinnableGun, WeaponSkinId>>> {
  const key = typeof choice === "string" ? choice : `default:${choice.clear}`;
  const { data, error } = await supabase.rpc(
    "locker_equip_weapon" as never,
    { p_skin: key } as never,
  );
  if (error) throw error;
  return parseCatalog({
    equipped_weapon_skins: ((data ?? {}) as Record<string, unknown>)["equipped_weapon_skins"],
  }).equippedWeaponSkins;
}

export function lockerError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/NOT_OWNED/.test(message)) return "You don't own that skin yet.";
  if (/NOT_FOUND/.test(message)) return "That skin isn't available.";
  if (/SESSION|AUTH_REQUIRED/.test(message)) return "Please sign in again to change your outfit.";
  return "Couldn't change your outfit. Try again.";
}

/** What a refusal means for the buyer, in plain words. */
export function storeErrorMessage(code: StoreErrorCode): string {
  switch (code) {
    case "INSUFFICIENT_BALANCE":
      return "Your available balance doesn't cover this skin.";
    // Refusals from before 2026-12-02, when the Store spent deposited funds only.
    case "RESTRICTED_FUNDS":
    case "CASH_ONLY_PURCHASE":
      return "Your available balance doesn't cover this skin.";
    case "ALREADY_OWNED":
      return "You already own this skin. Find it in My Locker.";
    case "PRODUCT_UNAVAILABLE":
      return "This skin isn't available to buy right now.";
    case "PRICE_CHANGED":
      return "The price changed since you opened this. Check the new price before buying.";
    case "STORE_PAUSED":
      return "Purchases are paused for maintenance. Nothing was charged.";
    case "SELF_EXCLUDED":
      return "Purchases are unavailable during self-exclusion.";
    case "AUTH_REQUIRED":
    case "SESSION":
      return "Your session ended. Sign in again to buy. Nothing was charged.";
    case "NETWORK":
      return "We couldn't reach the server. Try again: you will not be charged twice.";
    default:
      return "The purchase didn't go through and nothing was charged. Try again.";
  }
}

/** True when topping up the wallet is the way forward. */
export const needsFunds = (code: StoreErrorCode) =>
  code === "INSUFFICIENT_BALANCE" || code === "CASH_ONLY_PURCHASE";

// Admin -------------------------------------------------------------------------------------

export type AdminProduct = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  visible: boolean;
  available: boolean;
  featured: boolean;
  sort_order: number;
  modes: SkinMode[];
  preview: { card?: string; hero?: string };
  release_blocker: string | null;
  cosmetic_active: boolean;
  skin: string;
  rarity: string;
  purchases: number;
  revenue_cents: number;
  updated_at: string;
};

export type StoreReport = {
  purchases: number;
  revenue_cents: number;
  unique_purchasers: number;
  failed: number;
  by_product: { product: string; name: string; purchases: number; revenue_cents: number }[];
  failures_by_code: Record<string, number>;
  recent: {
    id: string;
    created_at: string;
    product_id: string;
    product_name: string;
    price_cents: number;
    ledger_tx_id: string;
    user_id: string;
    username: string | null;
  }[];
  recent_failures: {
    id: number;
    created_at: string;
    product_id: string;
    code: string;
    price_cents: number | null;
    detail: string | null;
    user_id: string;
    username: string | null;
  }[];
  reconciliation: {
    purchases_cents: number;
    house_revenue_cents: number;
    user_debit_cents: number;
    orphan_ledger_txs: number;
    ok: boolean;
  };
};

export async function adminProducts(): Promise<AdminProduct[]> {
  const { data, error } = await supabase.rpc("store_admin_products" as never);
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as AdminProduct[];
}

export async function adminUpdateProduct(
  id: string,
  patch: Partial<
    Pick<
      AdminProduct,
      | "name"
      | "description"
      | "price_cents"
      | "visible"
      | "available"
      | "featured"
      | "sort_order"
      | "modes"
      | "preview"
    >
  >,
): Promise<AdminProduct> {
  const { data, error } = await supabase.rpc(
    "store_admin_update" as never,
    { p_product: id, p_patch: patch } as never,
  );
  if (error) throw error;
  return data as AdminProduct;
}

export async function adminReport(from: string | null, to: string | null): Promise<StoreReport> {
  const { data, error } = await supabase.rpc(
    "store_admin_report" as never,
    { p_from: from, p_to: to } as never,
  );
  if (error) throw error;
  return data as StoreReport;
}

export function adminError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code = message.match(/\b[A-Z][A-Z0-9_]{3,}\b/)?.[0];
  switch (code) {
    case "RELEASE_BLOCKED":
      return "This product has a release blocker. It can't be made purchasable from here.";
    case "AVAILABLE_REQUIRES_VISIBLE":
      return "A purchasable product must also be visible.";
    case "COSMETIC_INACTIVE":
      return "The cosmetic behind this product isn't released yet.";
    case "BAD_PRICE":
      return "Price must be a whole number of cents between 1 and 50000.";
    case "BAD_NAME":
      return "Name must be 1–60 characters.";
    case "BAD_DESCRIPTION":
      return "Description must be 1–400 characters.";
    case "BAD_MODES":
      return "Pick at least one mode, each once.";
    case "BAD_PREVIEW":
      return "Preview paths must be /store/… image files.";
    case "BAD_ORDER":
      return "Order must be a whole number between -1000 and 1000.";
    case "ADMIN_STEP_UP":
      return "Confirm your admin PIN again to manage the Store.";
    case "FORBIDDEN":
      return "Admins only.";
    default:
      return code ? `Request refused (${code}).` : "Request failed.";
  }
}
