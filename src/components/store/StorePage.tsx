import { useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { formatUsd } from "@/lib/jackpot/math";
import { storeCatalogQuery, type StoreCatalog } from "@/lib/store/api";
import { PurchaseDialog } from "./PurchaseDialog";
import { LockerPanel } from "./LockerPanel";
import { StoreSkeleton } from "./StoreSkeleton";
import { ProductArt } from "./ProductArt";
import {
  STORE_CATEGORIES,
  displayName,
  itemAccent,
  itemSubtitle,
  type AnyProduct,
  type StoreCategory,
} from "./labels";
import { cn } from "@/lib/utils";

type Tab = "featured" | StoreCategory | "locker";

/**
 * The Store (redesign, owner 2026-12-02: "cleaner, more modern; no 3D view, no rarity
 * markers"). One sticky tab bar (Featured, a tab per category that has items, My Locker), a
 * single hero on Featured, then calm grids of item tiles: the art on its own colour, the name,
 * what it is, the price. A tile opens the purchase sheet; owned items say so. Nothing rotates,
 * counts down or nags: no timers, discounts or scarcity.
 */
export function StorePage() {
  const { userId } = useAuth();
  const search = useSearch({ from: "/store" });
  const navigate = useNavigate({ from: "/store" });
  const catalog = useQuery(storeCatalogQuery(userId));
  const [buying, setBuying] = useState<string | null>(null);

  const data = catalog.data;
  const shelves = useMemo(() => (data ? shelvesOf(data) : []), [data]);
  const tab: Tab =
    search.tab === "locker"
      ? "locker"
      : shelves.some((s) => s.id === search.tab)
        ? (search.tab as StoreCategory)
        : "featured";
  const go = (next: Tab) =>
    void navigate({ search: (s) => ({ ...s, tab: next === "featured" ? undefined : next }) });

  if (catalog.isLoading && !data) return <StoreSkeleton />;
  if (catalog.isError || !data) {
    return (
      <div className="mx-auto my-16 max-w-md rounded-2xl border border-white/10 bg-card px-6 py-10 text-center">
        <h1 className="text-xl font-semibold">Store temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">We couldn't load the catalog.</p>
        <Button type="button" className="mt-5 min-h-11" onClick={() => void catalog.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const all = shelves.flatMap((s) => s.items);
  const product = buying ? (all.find((p) => p.id === buying) ?? null) : null;
  const hero = all.find((p) => p.featured && !p.owned) ?? all.find((p) => p.featured) ?? null;
  const equipped = (p: AnyProduct) =>
    p.kind === "character_skin"
      ? data.equippedSkin === p.skin
      : p.kind === "parachute_skin"
        ? data.equippedParachute === p.chute
        : data.equippedWeaponSkins[p.gun] === p.weaponSkin;
  const tile = (p: AnyProduct) => (
    <ItemTile
      key={p.id}
      product={p}
      equipped={equipped(p)}
      onOpen={() => (p.owned ? go("locker") : setBuying(p.id))}
    />
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "featured", label: "Featured" },
    ...shelves.map((s) => ({ id: s.id as Tab, label: s.label })),
    { id: "locker", label: "My Locker" },
  ];

  return (
    <div className="store-shell min-h-[inherit] bg-[radial-gradient(ellipse_70%_40%_at_50%_0%,rgb(139_53_236/0.14),transparent),#09071a]">
      <div className="mx-auto w-full max-w-[90rem] px-4 pt-6 pb-24 sm:px-6 lg:px-10 lg:pt-8 lg:pb-14">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {tab === "locker" ? "My Locker" : "Store"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "locker"
                ? "Choose what you wear and carry. Changes apply from your next match."
                : "Cosmetics for every PvPStrike mode. Paid from your wallet balance."}
            </p>
          </div>
          <BalanceChip catalog={data} />
        </header>

        {/* One tab bar for every screen size: scrolls sideways on phones. */}
        <nav
          aria-label="Store sections"
          className="sticky top-14 z-20 -mx-4 mt-6 border-b border-white/[0.06] bg-[#09071a]/85 px-4 backdrop-blur-md sm:top-16 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10"
        >
          <ul className="flex gap-6 overflow-x-auto [scrollbar-width:none]">
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => go(t.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex min-h-12 items-center whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                      active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                    {active ? (
                      <span
                        aria-hidden
                        className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-primary"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-8">
          {tab === "locker" ? (
            <LockerPanel catalog={data} signedIn={data.signedIn} onStore={() => go("featured")} />
          ) : tab === "featured" ? (
            <div className="space-y-12">
              {hero ? (
                <Hero
                  product={hero}
                  equipped={equipped(hero)}
                  onBuy={() => setBuying(hero.id)}
                  onLocker={() => go("locker")}
                />
              ) : null}
              {shelves.map((s) => (
                <section key={s.id} aria-labelledby={`shelf-${s.id}`}>
                  <div className="mb-4 flex items-end justify-between gap-3">
                    <h2 id={`shelf-${s.id}`} className="text-lg font-semibold tracking-tight">
                      {s.label}
                    </h2>
                    {s.items.length > 4 ? (
                      <button
                        type="button"
                        onClick={() => go(s.id)}
                        className="inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        See all {s.items.length}
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                  <Grid>{s.items.slice(0, 4).map(tile)}</Grid>
                </section>
              ))}
            </div>
          ) : (
            <Grid>{shelves.find((s) => s.id === tab)?.items.map(tile)}</Grid>
          )}
        </div>
      </div>

      <PurchaseDialog
        product={product}
        catalog={data}
        userId={userId}
        onClose={() => setBuying(null)}
        onLocker={() => {
          setBuying(null);
          go("locker");
        }}
      />
    </div>
  );
}

/** The catalog's categories that have items, in order, each with its items. */
function shelvesOf(data: StoreCatalog) {
  return STORE_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    items: (c.id === "parachute_skin"
      ? data.parachutes
      : c.id === "weapon_skin"
        ? data.weaponSkins
        : data.products.filter((p) => p.kind === c.id)) as AnyProduct[],
  })).filter((s) => s.items.length > 0);
}

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4 md:grid-cols-3 xl:grid-cols-4">
      {children}
    </ul>
  );
}

function BalanceChip({ catalog }: { catalog: StoreCatalog }) {
  if (!catalog.signedIn)
    return (
      <Button asChild className="min-h-10 rounded-full px-5">
        <Link to="/auth">Sign in to buy</Link>
      </Button>
    );
  return (
    <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.03] py-1 pr-1 pl-4">
      <Wallet className="h-4 w-4 text-muted-foreground" aria-hidden />
      <p className="text-sm font-semibold tabular-nums">{formatUsd(catalog.availableCents ?? 0)}</p>
      <Button asChild size="sm" variant="secondary" className="min-h-9 rounded-full px-4">
        <Link to="/wallet">Add funds</Link>
      </Button>
    </div>
  );
}

/** One item: its art on its own colour, name, what it is, the price (or Owned / Equipped). */
function ItemTile({
  product,
  equipped,
  onOpen,
}: {
  product: AnyProduct;
  equipped: boolean;
  onOpen: () => void;
}) {
  const accent = itemAccent(product);
  const portrait = product.kind === "character_skin";
  const photo = product.kind === "parachute_skin";
  const status = product.owned ? (equipped ? "Equipped" : "Owned") : null;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        disabled={!product.owned && !product.available}
        aria-label={
          status
            ? `${product.name}, ${status}. Open My Locker`
            : `${product.name}, ${formatUsd(product.priceCents)}`
        }
        className="group flex w-full flex-col text-left focus-visible:outline-none disabled:cursor-not-allowed"
      >
        <div
          className={cn(
            "relative w-full overflow-hidden rounded-2xl ring-1 ring-white/[0.06] transition duration-300 group-hover:ring-white/20 group-focus-visible:ring-2 group-focus-visible:ring-primary motion-safe:group-hover:-translate-y-0.5",
            portrait ? "aspect-square" : "aspect-[4/3]",
          )}
          style={{
            backgroundImage: `radial-gradient(circle at 50% 62%, ${accent}40, transparent 65%), linear-gradient(180deg, #17122c, #0e0a1f)`,
          }}
        >
          <ProductArt
            src={product.preview.card}
            alt=""
            width={portrait ? 600 : 800}
            height={portrait ? 760 : 600}
            className={cn(
              "absolute inset-0 h-full w-full transition-transform duration-500 motion-safe:group-hover:scale-[1.04]",
              portrait
                ? "object-contain object-bottom pt-3"
                : photo
                  ? "object-cover"
                  : "object-contain px-3 py-2",
            )}
          />
          {status ? (
            <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-foreground backdrop-blur">
              <Check className="h-3 w-3" aria-hidden />
              {status}
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex items-start justify-between gap-3 px-0.5">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-medium leading-snug">{displayName(product)}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{itemSubtitle(product)}</p>
          </div>
          {status ? null : (
            <p className="shrink-0 text-[15px] font-semibold tabular-nums">
              {product.available ? formatUsd(product.priceCents) : "Soon"}
            </p>
          )}
        </div>
      </button>
    </li>
  );
}

/** The Featured page's one hero: big art, the name, a line about it, the price. */
function Hero({
  product,
  equipped,
  onBuy,
  onLocker,
}: {
  product: AnyProduct;
  equipped: boolean;
  onBuy: () => void;
  onLocker: () => void;
}) {
  const accent = itemAccent(product);
  const art = product.preview.hero ?? product.preview.card;
  return (
    <article
      className="relative isolate grid overflow-hidden rounded-3xl ring-1 ring-white/[0.06] md:min-h-[26rem] md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
      style={{
        backgroundImage: `radial-gradient(ellipse 60% 90% at 72% 55%, ${accent}55, transparent 70%), linear-gradient(110deg, #120d26 30%, #1b1238)`,
      }}
    >
      <div className="relative order-2 flex flex-col justify-end gap-4 p-6 sm:p-8 md:order-1 md:p-10">
        <p className="text-xs font-medium tracking-wide text-primary-soft">Featured</p>
        <h2 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
          {displayName(product)}
        </h2>
        {product.description ? (
          <p className="max-w-md text-sm leading-relaxed text-foreground/75">
            {product.description}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{itemSubtitle(product)}</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {product.owned ? (
            <Button
              type="button"
              variant="secondary"
              className="min-h-12 rounded-full px-6"
              onClick={onLocker}
            >
              <Check className="h-4 w-4" aria-hidden />
              {equipped ? "Equipped" : "Owned · Equip"}
            </Button>
          ) : product.available ? (
            <Button
              type="button"
              className="min-h-12 rounded-full px-7 text-base font-semibold tabular-nums"
              onClick={onBuy}
            >
              Buy · {formatUsd(product.priceCents)}
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">Coming soon</span>
          )}
        </div>
      </div>
      <div className="relative order-1 h-64 sm:h-80 md:order-2 md:h-auto">
        <ProductArt
          src={art}
          alt={product.name}
          width={1200}
          height={675}
          eager
          className="absolute inset-0 h-full w-full object-contain object-center"
        />
      </div>
    </article>
  );
}
