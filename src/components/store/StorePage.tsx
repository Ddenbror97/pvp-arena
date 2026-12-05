import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Backpack,
  Check,
  Crosshair,
  Grid2X2,
  Package,
  Shirt,
  ShoppingBag,
  Wind,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { formatUsd } from "@/lib/jackpot/math";
import { storeCatalogQuery, type StoreCatalog } from "@/lib/store/api";
import { PurchaseDialog } from "./PurchaseDialog";
import { PurchaseCelebration } from "./PurchaseCelebration";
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
  const [celebration, setCelebration] = useState<{ category: string; id: number } | null>(null);
  const openedFrom = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!celebration) return;
    const timeout = window.setTimeout(() => setCelebration(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [celebration]);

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
        : p.kind === "backpack_skin"
          ? data.equippedBackpack === p.pack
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
    backpack_skin: Backpack,
    locker: Package,
  };
  const section = tabs.find((t) => t.id === tab)?.label;

  return (
    <div className="store-shell min-h-[inherit] bg-[#090915] text-foreground lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)]">
      <nav
        aria-label="Store sections"
        className="min-w-0 border-b border-white/10 bg-[#0d0d1b] lg:border-r lg:border-b-0"
      >
        <div className="lg:sticky lg:top-16 lg:py-7">
          <p className="hidden px-5 pb-4 text-[11px] font-semibold tracking-[0.2em] text-white/45 uppercase lg:block">
            Browse
          </p>
          <ul className="flex gap-1 overflow-x-auto p-2 lg:flex-col lg:gap-0.5 lg:p-0">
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
                      "relative flex min-h-11 w-full items-center gap-3 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary lg:rounded-none lg:px-5",
                      active
                        ? "bg-violet-500/15 text-white before:absolute before:inset-y-2 before:left-0 before:hidden before:w-0.5 before:rounded-full before:bg-violet-400 lg:before:block"
                        : "text-white/60 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {t.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="min-w-0 pb-20 lg:pb-16">
        <header className="relative isolate mb-6 flex min-h-28 items-center overflow-hidden border-b border-violet-400/20 bg-[radial-gradient(ellipse_at_75%_100%,rgb(89_31_159/0.45),transparent_55%),linear-gradient(105deg,#101023,#151026_75%,#090915)] px-5 py-5 sm:px-6 lg:px-8">
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 right-[27%] h-full w-px -skew-x-[35deg] bg-violet-400/15"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 right-[24%] h-full w-px -skew-x-[35deg] bg-violet-400/15"
          />
          <img
            src="/store/skins/azrael_death_stalker-card.webp"
            alt=""
            width={600}
            height={760}
            loading="eager"
            aria-hidden
            className="pointer-events-none absolute -top-8 right-[6%] -z-10 h-64 w-64 object-contain object-top opacity-85 [mask-image:linear-gradient(to_bottom,black_55%,transparent_100%)]"
          />
          <div className="relative z-10">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Store{" "}
              <span className="ml-1 text-violet-400" aria-hidden>
                ///
              </span>
            </h1>
            <p className="mt-1 text-sm text-white/65">
              {tab === "locker"
                ? "Choose what you wear and carry. Changes apply from your next match."
                : "Customize your PvPStrike loadout."}
            </p>
          </div>
        </header>

        <div className="px-4 sm:px-6 lg:px-7 xl:px-9">
          <h2 className="mb-4 text-lg font-semibold tracking-tight">{section}</h2>
          {tab === "locker" ? (
            <LockerPanel catalog={data} signedIn={data.signedIn} onStore={() => go("featured")} />
          ) : tab === "featured" ? (
            <div className="space-y-8">
              {shelves.map((s) => (
                <section key={s.id} aria-labelledby={`shelf-${s.id}`}>
                  <div className="mb-3 flex items-end justify-between gap-3">
                    <h3
                      id={`shelf-${s.id}`}
                      className="text-sm font-semibold tracking-tight text-white/75"
                    >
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

      <PurchaseDialog
        key={product?.id}
        product={product}
        catalog={data}
        userId={userId}
        onClose={() => setBuying(null)}
        onPurchased={(category) => {
          setBuying(null);
          setCelebration({ category, id: Date.now() });
        }}
        onRestoreFocus={() => openedFrom.current?.focus()}
        onLocker={() => {
          setBuying(null);
          go("locker");
        }}
      />
      {celebration && <PurchaseCelebration key={celebration.id} category={celebration.category} />}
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
        : c.id === "backpack_skin"
          ? data.backpacks
          : data.products.filter((p) => p.kind === c.id)) as AnyProduct[],
  })).filter((s) => s.items.length > 0);
}

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
      {children}
    </ul>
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
        className="group relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#131222] text-left shadow-[0_12px_32px_rgb(0_0_0/0.16)] transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-violet-400/70 hover:shadow-[0_12px_30px_rgb(105_37_180/0.2)] focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div
          className="relative aspect-[3/2] w-full overflow-hidden"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 80%, ${accent}48, transparent 68%), linear-gradient(180deg, #17152a, #0c0b1d)`,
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
                ? "object-contain object-bottom pt-1"
                : photo
                  ? "object-cover"
                  : "object-contain px-3 py-2",
            )}
          />
          {status ? (
            <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md border border-violet-300/30 bg-violet-700/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur">
              <Check className="h-3 w-3" aria-hidden />
              {status}
            </span>
          ) : null}
        </div>
        <div className="relative flex min-h-[4.25rem] w-full flex-col justify-between gap-1 border-t border-white/5 bg-[#11101f]/95 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-snug text-white">
              {displayName(product)}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-white/55">{itemSubtitle(product)}</p>
          </div>
          {status ? null : (
            <p className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-white">
              <ShoppingBag className="size-3.5 text-violet-300" aria-hidden />
              {product.available ? formatUsd(product.priceCents) : "Soon"}
            </p>
          )}
        </div>
        <span
          aria-hidden
          className="pointer-events-none absolute right-0 bottom-0 size-5 bg-[linear-gradient(135deg,transparent_50%,rgb(139_53_236/0.85)_50%)] opacity-70 transition-opacity group-hover:opacity-100"
        />
      </button>
    </li>
  );
}
