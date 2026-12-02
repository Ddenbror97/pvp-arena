import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Crosshair, Grid2X2, Package, Shirt, Wallet, Wind } from "lucide-react";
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

export function StorePage() {
  const { userId } = useAuth();
  const search = useSearch({ from: "/store" });
  const navigate = useNavigate({ from: "/store" });
  const catalog = useQuery(storeCatalogQuery(userId));
  const [buying, setBuying] = useState<string | null>(null);
  const openedFrom = useRef<HTMLElement | null>(null);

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
      onOpen={(trigger) => {
        openedFrom.current = trigger;
        setBuying(p.id);
      }}
    />
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "featured", label: "Featured" },
    ...shelves.map((s) => ({ id: s.id as Tab, label: s.label })),
    { id: "locker", label: "My Locker" },
  ];

  const icons = {
    featured: Grid2X2,
    character_skin: Shirt,
    weapon_skin: Crosshair,
    parachute_skin: Wind,
    locker: Package,
  };
  const section = tabs.find((t) => t.id === tab)?.label;

  return (
    <div className="store-shell min-h-[inherit] bg-[radial-gradient(ellipse_70%_40%_at_50%_0%,rgb(139_53_236/0.14),transparent),#09071a]">
      <div className="mx-auto w-full max-w-[80rem] px-4 pt-6 pb-24 sm:px-6 lg:px-10 lg:pt-8 lg:pb-14">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Store</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "locker"
                ? "Choose what you wear and carry. Changes apply from your next match."
                : "Customize your PvPStrike loadout."}
            </p>
          </div>
          <BalanceChip catalog={data} />
        </header>

        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-7">
          <nav
            aria-label="Store sections"
            className="min-w-0 rounded-2xl border border-white/10 bg-[#100d20] p-2 lg:sticky lg:top-24"
          >
            <ul className="flex gap-1 overflow-x-auto lg:flex-col">
              {tabs.map((t) => {
                const active = tab === t.id;
                const Icon = icons[t.id];
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => go(t.id)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2.5 whitespace-nowrap rounded-lg border border-transparent px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                        active
                          ? "border-primary/35 bg-primary/15 text-foreground"
                          : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="min-w-0">
            <h2 className="mb-4 text-xl font-semibold tracking-tight">{section}</h2>
            {tab === "locker" ? (
              <LockerPanel catalog={data} signedIn={data.signedIn} onStore={() => go("featured")} />
            ) : tab === "featured" ? (
              <div className="space-y-7">
                {shelves.map((s) => (
                  <section key={s.id} aria-labelledby={`shelf-${s.id}`}>
                    <div className="mb-4 flex items-end justify-between gap-3">
                      <h3 id={`shelf-${s.id}`} className="text-base font-semibold tracking-tight">
                        {s.label}
                      </h3>
                    </div>
                    <Grid>{s.items.map(tile)}</Grid>
                  </section>
                ))}
              </div>
            ) : (
              <Grid>{shelves.find((s) => s.id === tab)?.items.map(tile)}</Grid>
            )}
          </div>
        </div>
      </div>

      <PurchaseDialog
        key={product?.id}
        product={product}
        catalog={data}
        userId={userId}
        onClose={() => setBuying(null)}
        onRestoreFocus={() => openedFrom.current?.focus()}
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
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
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
  onOpen: (trigger: HTMLButtonElement) => void;
}) {
  const accent = itemAccent(product);
  const portrait = product.kind === "character_skin";
  const photo = product.kind === "parachute_skin";
  const status = product.owned ? (equipped ? "Equipped" : "Owned") : null;
  return (
    <li>
      <button
        type="button"
        onClick={(event) => onOpen(event.currentTarget)}
        aria-haspopup="dialog"
        aria-label={
          status
            ? `${product.name}, ${status}. Inspect item`
            : `${product.name}, ${formatUsd(product.priceCents)}`
        }
        className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#151125] text-left transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div
          className="relative aspect-[5/4] w-full overflow-hidden"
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
        <div className="flex w-full flex-wrap items-end justify-between gap-x-2 gap-y-1 p-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium leading-snug">{displayName(product)}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{itemSubtitle(product)}</p>
          </div>
          {status ? null : (
            <p className="shrink-0 text-sm font-semibold tabular-nums">
              {product.available ? formatUsd(product.priceCents) : "Soon"}
            </p>
          )}
        </div>
      </button>
    </li>
  );
}
