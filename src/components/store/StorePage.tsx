import { useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Backpack, Check, Crosshair, Rotate3d, Shirt, Star, Wallet, Wind } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { formatUsd } from "@/lib/jackpot/math";
import {
  storeCatalogQuery,
  type ParachuteProduct,
  type StoreCatalog,
  type StoreProduct,
  type WeaponSkinProduct,
} from "@/lib/store/api";
import { PurchaseDialog } from "./PurchaseDialog";
import { InspectDialog, type InspectTarget } from "./InspectDialog";
import { LockerPanel } from "./LockerPanel";
import { StoreSkeleton } from "./StoreSkeleton";
import { ProductArt } from "./ProductArt";
import {
  STORE_CATEGORIES,
  GUN_LABEL,
  chuteAccent,
  weaponAccent,
  modesShort,
  modesText,
  rarityClass,
  rarityLabel,
  skinAccent,
  type StoreCategory,
} from "./labels";
import { cn } from "@/lib/utils";

type Tab = "featured" | StoreCategory | "locker";

/**
 * The Store (Featured, one page per category that has products) and My Locker, edge to edge:
 * a category rail on the left (a tab strip on phones), featured panels, then product cards.
 * Nothing rotates on its own and nothing counts down: no timers, discounts or scarcity.
 */
export function StorePage() {
  const { userId } = useAuth();
  const search = useSearch({ from: "/store" });
  const navigate = useNavigate({ from: "/store" });
  const catalog = useQuery(storeCatalogQuery(userId));
  const [buying, setBuying] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<InspectTarget | null>(null);

  const data = catalog.data;
  const categories = useMemo(
    () =>
      STORE_CATEGORIES.filter((c) =>
        c.id === "parachute_skin"
          ? Boolean(data?.parachutes.length)
          : c.id === "weapon_skin"
            ? Boolean(data?.weaponSkins.length)
            : data?.products.some((p) => p.kind === c.id),
      ),
    [data],
  );
  const tab: Tab =
    search.tab === "locker"
      ? "locker"
      : categories.some((c) => c.id === search.tab)
        ? (search.tab as StoreCategory)
        : "featured";
  const go = (next: Tab) =>
    void navigate({ search: (s) => ({ ...s, tab: next === "featured" ? undefined : next }) });

  if (catalog.isLoading && !data) return <StoreSkeleton />;
  if (catalog.isError || !data) {
    return (
      <div className="mx-auto my-16 max-w-md rounded-2xl border border-white/10 bg-card px-6 py-10 text-center">
        <h1 className="font-display text-xl">Store temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">We couldn't load the catalog.</p>
        <Button type="button" className="mt-5 min-h-11" onClick={() => void catalog.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const product = buying
    ? (data.products.find((p) => p.id === buying) ??
      data.parachutes.find((p) => p.id === buying) ??
      data.weaponSkins.find((p) => p.id === buying) ??
      null)
    : null;
  const inspect = (p: StoreProduct | ParachuteProduct) => {
    const common = {
      name: p.name,
      description: p.description,
      rarity: p.rarity,
      modes: p.modes,
      priceCents: p.available ? p.priceCents : null,
      owned: p.owned,
    };
    setInspecting(
      p.kind === "parachute_skin" ? { ...common, chute: p.chute } : { ...common, skin: p.skin },
    );
  };
  const featured = data.products.filter((p) => p.featured).slice(0, 2);
  const shelf = (cat: StoreCategory | null) =>
    data.products.filter((p) => (cat ? p.kind === cat : true));

  const nav: { id: Tab; label: string; short: string; icon: typeof Star; count?: number }[] = [
    { id: "featured", label: "Featured", short: "Featured", icon: Star },
    ...categories.map((c) => ({
      id: c.id as Tab,
      label: c.label,
      short: c.short,
      icon: c.id === "parachute_skin" ? Wind : c.id === "weapon_skin" ? Crosshair : Shirt,
      count:
        c.id === "parachute_skin"
          ? data.parachutes.length
          : c.id === "weapon_skin"
            ? data.weaponSkins.length
            : data.products.filter((p) => p.kind === c.id).length,
    })),
    {
      id: "locker",
      label: "My Locker",
      short: "Locker",
      icon: Backpack,
      ...(data.signedIn
        ? {
            count:
              data.ownedSkins.length +
              1 +
              data.ownedParachutes.length +
              1 +
              data.ownedWeaponSkins.length,
          }
        : {}),
    },
  ];

  return (
    <div className="store-shell relative grid min-h-[inherit] bg-[radial-gradient(ellipse_80%_50%_at_70%_0%,rgb(139_53_236/0.16),transparent),linear-gradient(180deg,#0b0818,#080d1e)] lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* Category rail: vertical on desktop, a scrolling tab strip on phones. */}
      <nav
        aria-label="Store sections"
        className="sticky top-14 z-20 border-b border-white/5 bg-[#0b0818]/90 backdrop-blur sm:top-16 lg:top-16 lg:h-[calc(100dvh-4rem)] lg:border-r lg:border-b-0 lg:bg-black/25"
      >
        <ul className="flex gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:py-6">
          {nav.map((item, i) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <li
                key={item.id}
                className={cn(
                  item.id === "locker" && "lg:mt-4 lg:border-t lg:border-white/5 lg:pt-4",
                )}
              >
                <button
                  type="button"
                  onClick={() => go(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-10 w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary lg:min-h-12 lg:rounded-none lg:rounded-r-xl lg:px-6 lg:text-[15px]",
                    active
                      ? "bg-primary/20 text-foreground lg:bg-[linear-gradient(90deg,rgb(139_53_236/0.35),rgb(139_53_236/0.08))]"
                      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
                  )}
                  data-index={i}
                >
                  {active ? (
                    <span
                      aria-hidden
                      className="absolute inset-y-1.5 left-0 hidden w-1 rounded-r-full bg-primary shadow-[0_0_12px_rgb(139_53_236)] lg:block"
                    />
                  ) : null}
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                  <span className="lg:hidden">{item.short}</span>
                  <span className="hidden lg:inline">{item.label}</span>
                  {item.count !== undefined ? (
                    <span className="ml-auto rounded-full bg-white/[0.06] px-1.5 text-[11px] tabular-nums text-muted-foreground">
                      {item.count}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="min-w-0 px-3 pt-4 pb-24 sm:px-6 lg:px-8 lg:pt-7 lg:pb-12">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl uppercase italic tracking-tight sm:text-3xl">
              {tab === "locker"
                ? "My Locker"
                : tab === "featured"
                  ? "Store"
                  : (categories.find((c) => c.id === tab)?.label ?? "Store")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "locker"
                ? "Your outfits. Pick what you wear in every PvPStrike mode."
                : "Premium PvPStrike outfits. Cosmetic only, paid from your wallet balance."}
            </p>
          </div>
          <BalanceChip catalog={data} />
        </header>

        {tab === "locker" ? (
          <LockerPanel
            catalog={data}
            signedIn={data.signedIn}
            onInspect={setInspecting}
            onStore={() => go("featured")}
          />
        ) : (
          <>
            {tab === "featured" && featured.length ? (
              <section aria-label="Featured" className="mb-8 grid gap-4 min-[1400px]:grid-cols-2">
                {featured.map((p, i) => (
                  <HeroPanel
                    key={p.id}
                    product={p}
                    first={i === 0}
                    equipped={data.equippedSkin === p.skin}
                    onBuy={() => setBuying(p.id)}
                    onInspect={() => inspect(p)}
                    onLocker={() => go("locker")}
                  />
                ))}
              </section>
            ) : null}
            {tab !== "parachute_skin" && tab !== "weapon_skin" ? (
              <section aria-labelledby="shelf-title">
                <div className="mb-3 flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-5 w-1.5 -skew-x-12 rounded-sm bg-primary shadow-[0_0_10px_rgb(139_53_236)]"
                  />
                  <h2
                    id="shelf-title"
                    className="font-display text-base uppercase italic tracking-wide sm:text-lg"
                  >
                    {tab === "featured" ? "All skins" : "Character skins"}
                  </h2>
                </div>
                <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {shelf(tab === "featured" ? null : tab).map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      equipped={data.equippedSkin === p.skin}
                      onBuy={() => setBuying(p.id)}
                      onInspect={() => inspect(p)}
                      onLocker={() => go("locker")}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
            {(tab === "featured" || tab === "weapon_skin") && data.weaponSkins.length ? (
              <section aria-labelledby="weapons-title" className={cn(tab === "featured" && "mt-8")}>
                <div className="mb-3 flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-5 w-1.5 -skew-x-12 rounded-sm bg-primary shadow-[0_0_10px_rgb(139_53_236)]"
                  />
                  <h2
                    id="weapons-title"
                    className="font-display text-base uppercase italic tracking-wide sm:text-lg"
                  >
                    Weapon skins
                  </h2>
                </div>
                <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {data.weaponSkins.map((p) => (
                    <WeaponCard
                      key={p.id}
                      product={p}
                      equipped={data.equippedWeaponSkins[p.gun] === p.weaponSkin}
                      onBuy={() => setBuying(p.id)}
                      onLocker={() => go("locker")}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
            {(tab === "featured" || tab === "parachute_skin") && data.parachutes.length ? (
              <section aria-labelledby="chutes-title" className={cn(tab === "featured" && "mt-8")}>
                <div className="mb-3 flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-5 w-1.5 -skew-x-12 rounded-sm bg-primary shadow-[0_0_10px_rgb(139_53_236)]"
                  />
                  <h2
                    id="chutes-title"
                    className="font-display text-base uppercase italic tracking-wide sm:text-lg"
                  >
                    Parachutes
                  </h2>
                </div>
                <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {data.parachutes.map((p) => (
                    <ParachuteCard
                      key={p.id}
                      product={p}
                      equipped={data.equippedParachute === p.chute}
                      onBuy={() => setBuying(p.id)}
                      onInspect={() => inspect(p)}
                      onLocker={() => go("locker")}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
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
      <InspectDialog
        target={inspecting}
        onClose={() => setInspecting(null)}
        onBuy={
          inspecting && !inspecting.owned
            ? () => {
                const p = inspecting.chute
                  ? data.parachutes.find((x) => x.chute === inspecting.chute)
                  : data.products.find((x) => x.skin === inspecting.skin);
                setInspecting(null);
                if (p) setBuying(p.id);
              }
            : null
        }
      />
    </div>
  );
}

function BalanceChip({ catalog }: { catalog: StoreCatalog }) {
  if (!catalog.signedIn)
    return (
      <Button asChild size="sm" className="min-h-10">
        <Link to="/auth">Sign in to buy</Link>
      </Button>
    );
  return (
    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 py-1.5 pr-1.5 pl-3">
      <Wallet className="h-4 w-4 text-primary-soft" aria-hidden />
      <div className="leading-tight">
        <p className="text-[11px] text-muted-foreground">Available</p>
        <p className="text-sm font-semibold tabular-nums">
          {formatUsd(catalog.availableCents ?? 0)}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary" className="ml-1 min-h-9">
        <Link to="/wallet">Add funds</Link>
      </Button>
    </div>
  );
}

function PriceAction({
  product,
  equipped,
  onBuy,
  onLocker,
  big = false,
}: {
  product: StoreProduct | ParachuteProduct | WeaponSkinProduct;
  equipped: boolean;
  onBuy: () => void;
  onLocker: () => void;
  big?: boolean;
}) {
  if (product.owned)
    return (
      <Button
        type="button"
        variant="secondary"
        className={cn(big ? "min-h-11 px-5" : "min-h-10 w-full")}
        onClick={onLocker}
      >
        <Check className="h-4 w-4" aria-hidden />
        {equipped ? "Equipped" : "Owned · Equip"}
      </Button>
    );
  if (!product.available)
    return (
      <span className="inline-flex min-h-10 items-center text-sm text-muted-foreground">
        Not available
      </span>
    );
  return (
    <Button
      type="button"
      className={cn(
        "font-semibold tabular-nums shadow-[0_0_18px_-4px_rgb(139_53_236/0.8)]",
        big ? "min-h-11 px-6 text-base" : "min-h-10 w-full",
      )}
      onClick={onBuy}
      aria-label={`Buy ${product.name} for ${formatUsd(product.priceCents)}`}
    >
      {formatUsd(product.priceCents)}
    </Button>
  );
}

function HeroPanel({
  product,
  first,
  equipped,
  onBuy,
  onInspect,
  onLocker,
}: {
  product: StoreProduct;
  first: boolean;
  equipped: boolean;
  onBuy: () => void;
  onInspect: () => void;
  onLocker: () => void;
}) {
  const accent = skinAccent(product.skin);
  return (
    <article
      className="relative isolate flex min-h-[19rem] flex-col overflow-hidden rounded-2xl border border-primary/30 bg-[#120b26] shadow-[0_0_40px_-18px_rgb(139_53_236/0.9)] sm:min-h-[22rem] sm:flex-row"
      style={{
        backgroundImage: `radial-gradient(ellipse 60% 80% at 75% 60%, ${accent}66, transparent 70%), linear-gradient(120deg, #1a0f35 0%, #120b26 45%, #22103f 100%)`,
      }}
    >
      {/* The render's operators stand around 70% across it: centred in a band above the text on
          phones, in the panel's right side on wider screens (never under the text). */}
      <div className="pointer-events-none relative -z-10 h-56 overflow-hidden sm:absolute sm:inset-y-0 sm:right-0 sm:h-auto sm:w-[58%]">
        <ProductArt
          src={product.preview.hero}
          alt={`${product.name} on the Police and Terrorist operators`}
          width={1200}
          height={675}
          eager={first}
          className="absolute top-0 left-1/2 h-full w-auto max-w-none -translate-x-[70%]"
        />
      </div>
      <div className="flex flex-1 flex-col p-5 pt-0 sm:max-w-[48%] sm:flex-none sm:p-6">
        <span
          className={cn(
            "inline-flex w-fit items-center rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider",
            rarityClass(product.rarity),
          )}
        >
          {rarityLabel(product.rarity)} skin
        </span>
        <h2 className="mt-3 font-display text-[1.7rem] leading-[1.05] uppercase italic sm:text-4xl min-[1400px]:text-[1.9rem] 2xl:text-4xl">
          {product.name}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">{product.description}</p>
        <p className="mt-3 text-xs text-muted-foreground">{modesText(product.modes)}</p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          <PriceAction
            product={product}
            equipped={equipped}
            onBuy={onBuy}
            onLocker={onLocker}
            big
          />
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 bg-black/40 backdrop-blur"
            onClick={onInspect}
            aria-label={`Inspect ${product.name} in 3D`}
          >
            <Rotate3d className="h-4 w-4" aria-hidden />
            3D view
          </Button>
        </div>
      </div>
    </article>
  );
}

function ProductCard({
  product,
  equipped,
  onBuy,
  onInspect,
  onLocker,
}: {
  product: StoreProduct;
  equipped: boolean;
  onBuy: () => void;
  onInspect: () => void;
  onLocker: () => void;
}) {
  const accent = skinAccent(product.skin);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#110b22] transition-colors hover:border-primary/50 focus-within:border-primary/60">
      <button
        type="button"
        onClick={onInspect}
        aria-label={`Inspect ${product.name} in 3D`}
        className="relative block aspect-[4/3] overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        style={{
          backgroundImage: `radial-gradient(ellipse 70% 70% at 50% 75%, ${accent}55, transparent 70%), linear-gradient(170deg, #1d1236, #0e0a1d)`,
        }}
      >
        <ProductArt
          src={product.preview.card}
          alt=""
          width={600}
          height={760}
          className="absolute inset-x-0 -top-1 mx-auto h-[118%] w-auto object-contain transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
        />
        <span
          className={cn(
            "absolute top-2 left-2 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            rarityClass(product.rarity),
          )}
        >
          {rarityLabel(product.rarity)}
        </span>
        <span className="absolute top-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/45 text-foreground/80 backdrop-blur">
          <Rotate3d className="h-4 w-4" aria-hidden />
        </span>
      </button>
      <div className="flex flex-1 flex-col gap-3 border-t border-white/5 p-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold">{product.name}</h3>
          <p className="text-xs text-muted-foreground">
            Character skin · {modesShort(product.modes)}
          </p>
        </div>
        <div className="mt-auto">
          <PriceAction product={product} equipped={equipped} onBuy={onBuy} onLocker={onLocker} />
        </div>
      </div>
    </li>
  );
}

function ParachuteCard({
  product,
  equipped,
  onBuy,
  onInspect,
  onLocker,
}: {
  product: ParachuteProduct;
  equipped: boolean;
  onBuy: () => void;
  onInspect: () => void;
  onLocker: () => void;
}) {
  const accent = chuteAccent(product.chute);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#110b22] transition-colors hover:border-primary/50 focus-within:border-primary/60">
      <button
        type="button"
        onClick={onInspect}
        aria-label={`Inspect ${product.name} in 3D`}
        className="relative block aspect-[4/3] overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        style={{
          backgroundImage: `radial-gradient(ellipse 70% 70% at 50% 30%, ${accent}55, transparent 70%), linear-gradient(180deg, #4a5a86, #1d1236)`,
        }}
      >
        <ProductArt
          src={product.preview.card}
          alt=""
          width={800}
          height={600}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
        />
        <span
          className={cn(
            "absolute top-2 left-2 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            rarityClass(product.rarity),
          )}
        >
          {rarityLabel(product.rarity)}
        </span>
        <span className="absolute top-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/45 text-foreground/80 backdrop-blur">
          <Rotate3d className="h-4 w-4" aria-hidden />
        </span>
      </button>
      <div className="flex flex-1 flex-col gap-3 border-t border-white/5 p-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold">{product.name}</h3>
          <p className="text-xs text-muted-foreground">Parachute · Battle Royale</p>
        </div>
        <div className="mt-auto">
          <PriceAction product={product} equipped={equipped} onBuy={onBuy} onLocker={onLocker} />
        </div>
      </div>
    </li>
  );
}

/** A weapon skin card: the skinned gun on its glow, the gun and modes, the price. */
function WeaponCard({
  product,
  equipped,
  onBuy,
  onLocker,
}: {
  product: WeaponSkinProduct;
  equipped: boolean;
  onBuy: () => void;
  onLocker: () => void;
}) {
  const accent = weaponAccent(product.weaponSkin);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#110b22] transition-colors hover:border-primary/50 focus-within:border-primary/60">
      <div
        className="relative block aspect-[4/3] overflow-hidden"
        style={{
          backgroundImage: `radial-gradient(ellipse 70% 60% at 50% 50%, ${accent}40, transparent 70%), linear-gradient(180deg, #1a1130, #0c0818)`,
        }}
      >
        <ProductArt
          src={product.preview.card}
          alt={`${product.name} weapon skin`}
          width={800}
          height={600}
          className="absolute inset-0 h-full w-full object-contain transition-transform duration-300 motion-safe:group-hover:scale-[1.04]"
        />
        <span
          className={cn(
            "absolute top-2 left-2 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            rarityClass(product.rarity),
          )}
        >
          {rarityLabel(product.rarity)}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 border-t border-white/5 p-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold">{product.name}</h3>
          <p className="text-xs text-muted-foreground">
            {GUN_LABEL[product.gun]} · {modesShort(product.modes)}
          </p>
        </div>
        <div className="mt-auto">
          <PriceAction product={product} equipped={equipped} onBuy={onBuy} onLocker={onLocker} />
        </div>
      </div>
    </li>
  );
}
