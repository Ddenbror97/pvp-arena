import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, ShoppingBag, Wallet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatUsd } from "@/lib/jackpot/math";
import {
  equipParachute,
  equipWeaponSkin,
  equipSkin,
  lockerError,
  needsFunds,
  purchaseKey,
  purchaseProduct,
  storeErrorMessage,
  type StoreCatalog,
  type StoreErrorCode,
  type ParachuteProduct,
  type WeaponSkinProduct,
  type StoreProduct,
} from "@/lib/store/api";
import { ProductArt } from "./ProductArt";
import { GUN_LABEL, displayName, itemAccent, modesText } from "./labels";
import "./purchase-success.css";
const ItemTurntable = lazy(() => import("./ItemTurntable"));

type Phase =
  | { at: "confirm" }
  | { at: "buying" }
  | { at: "failed"; code: StoreErrorCode }
  | { at: "done"; balance: number; equipped: "no" | "busy" | "yes"; equipError?: string };

/**
 * Confirm → atomic purchase → success. One idempotency key per opening of the dialog: a retry
 * after a network failure (or a double click) can never charge twice; the server returns the
 * first result for the same key.
 */
export function PurchaseDialog({
  product,
  catalog,
  userId,
  onClose,
  onLocker,
  onRestoreFocus,
}: {
  product: StoreProduct | ParachuteProduct | WeaponSkinProduct | null;
  catalog: StoreCatalog | undefined;
  userId: string | null;
  onClose: () => void;
  onLocker: () => void;
  onRestoreFocus: () => void;
}) {
  const qc = useQueryClient();
  const [phase, setPhase] = useState<Phase>({ at: "confirm" });
  const [showCelebration, setShowCelebration] = useState(false);
  const key = useRef<string>("");
  const inFlight = useRef(false);

  const productId = product?.id ?? null;
  useEffect(() => {
    if (!productId) return;
    key.current = purchaseKey();
    inFlight.current = false;
    setPhase({ at: "confirm" });
    setShowCelebration(false);
    // The balance shown here must be current: refetch when the dialog opens.
    void qc.invalidateQueries({ queryKey: ["store-catalog", userId] });
  }, [productId, qc, userId]);

  useEffect(() => {
    if (!showCelebration) return;
    const timeout = window.setTimeout(() => setShowCelebration(false), 2600);
    return () => window.clearTimeout(timeout);
  }, [showCelebration]);

  if (!product) return null;
  const price = product.priceCents;
  const available = catalog?.availableCents ?? null;
  const spendable = catalog?.spendableCents ?? null;
  const covered = spendable !== null && spendable >= price;
  const after = available !== null ? available - price : null;
  const signedIn = Boolean(userId);
  const busy = phase.at === "buying";

  async function confirm() {
    if (
      inFlight.current ||
      !product ||
      product.owned ||
      !covered ||
      !catalog?.purchasesOpen ||
      !product.available
    )
      return;
    inFlight.current = true;
    setPhase({ at: "buying" });
    const result = await purchaseProduct(product.id, key.current, product.priceCents);
    inFlight.current = false;
    void qc.invalidateQueries({ queryKey: ["store-catalog"] });
    void qc.invalidateQueries({ queryKey: ["wallet", userId] });
    void qc.invalidateQueries({ queryKey: ["ledger", userId] });
    if (result.ok) {
      setPhase({ at: "done", balance: result.balanceCents, equipped: "no" });
      setShowCelebration(true);
    } else setPhase({ at: "failed", code: result.code });
  }

  async function equip() {
    if (!product || phase.at !== "done" || phase.equipped !== "no") return;
    setPhase({ ...phase, equipped: "busy" });
    try {
      if (product.kind === "parachute_skin") await equipParachute(product.chute);
      else if (product.kind === "weapon_skin") await equipWeaponSkin(product.weaponSkin);
      else await equipSkin(product.skin);
      void qc.invalidateQueries({ queryKey: ["store-catalog"] });
      setPhase({ ...phase, equipped: "yes" });
    } catch (error) {
      setPhase({ ...phase, equipped: "no", equipError: lockerError(error) });
    }
  }

  const category =
    product.kind === "weapon_skin"
      ? "Weapon skin"
      : product.kind === "character_skin"
        ? "Character skin"
        : "Parachute skin";

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
        <DialogContent
          className="max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-3xl gap-0 overflow-y-auto rounded-2xl border-violet-400/25 bg-[#111020] p-0 shadow-[0_28px_90px_rgb(0_0_0/0.72),0_0_45px_rgb(103_39_184/0.12)] md:h-[32rem] md:grid-cols-[1.1fr_1fr] md:overflow-hidden"
          style={{ animation: "none" }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus();
          }}
          onInteractOutside={(e) => busy && e.preventDefault()}
          onEscapeKeyDown={(e) => busy && e.preventDefault()}
        >
          <div
            className="relative min-h-[17rem] overflow-hidden border-b border-violet-300/10 md:min-h-0 md:border-r md:border-b-0"
            style={{
              backgroundImage: `radial-gradient(ellipse at 50% 68%, ${itemAccent(product)}55, transparent 67%), linear-gradient(150deg, #18172c, #0c0c1c)`,
            }}
          >
            <Suspense fallback={<ItemArtwork product={product} />}>
              <ItemTurntable product={product} />
            </Suspense>
          </div>
          <div className="relative flex min-w-0 flex-col gap-4 border-t-2 border-t-violet-400/35 p-5 sm:p-7 md:overflow-y-auto md:border-t-0 md:border-l-2 md:border-l-violet-400/35 md:pt-16">
            <div className="space-y-2 pr-7">
              <p className="text-[11px] font-bold tracking-[0.18em] text-violet-300 uppercase">
                {product.kind === "character_skin"
                  ? "Character skin"
                  : product.kind === "parachute_skin"
                    ? "Parachute"
                    : "Weapon skin"}
              </p>
              <DialogTitle className="text-2xl leading-tight sm:text-3xl">
                {displayName(product)}
              </DialogTitle>
              <DialogDescription className="md:min-h-10">
                {phase.at === "done"
                  ? "Added to your Locker."
                  : `${product.kind === "character_skin" ? "Character skin" : product.kind === "parachute_skin" ? "Parachute" : GUN_LABEL[product.gun]} · ${modesText(product.modes)}`}
              </DialogDescription>
            </div>
            {phase.at === "done" ? (
              <div className="space-y-4" role="status" aria-live="polite">
                <dl className="grid grid-cols-2 divide-x divide-white/10 rounded-xl border border-white/10 bg-white/[0.03] text-sm">
                  <div className="space-y-1 p-3">
                    <dt className="text-muted-foreground">Paid</dt>
                    <dd className="font-semibold tabular-nums">{formatUsd(price)}</dd>
                  </div>
                  <div className="space-y-1 p-3">
                    <dt className="text-muted-foreground">New balance</dt>
                    <dd className="font-semibold text-emerald-300 tabular-nums">
                      {formatUsd(phase.balance)}
                    </dd>
                  </div>
                </dl>
                {phase.equipped === "yes" ? (
                  <p className="text-sm text-emerald-200">
                    {product.kind === "parachute_skin"
                      ? "Equipped. You'll fly it from your next Battle Royale match."
                      : product.kind === "weapon_skin"
                        ? `Equipped on your ${GUN_LABEL[product.gun]} from your next match.`
                        : "Equipped. You'll wear it from your next match."}
                  </p>
                ) : null}
                {phase.equipError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {phase.equipError}
                  </p>
                ) : null}
                <DialogFooter className="grid gap-2 sm:grid-cols-2 sm:space-x-0">
                  <Button type="button" variant="secondary" className="min-h-11" onClick={onClose}>
                    Continue shopping
                  </Button>
                  {phase.equipped === "yes" ? (
                    <Button type="button" className="min-h-11" onClick={onLocker}>
                      Open My Locker
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      className="min-h-11"
                      onClick={() => void equip()}
                      disabled={phase.equipped === "busy"}
                    >
                      {phase.equipped === "busy" ? (
                        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                      ) : null}
                      Equip now
                    </Button>
                  )}
                </DialogFooter>
              </div>
            ) : product.owned ? (
              <Button type="button" className="min-h-11" onClick={onLocker}>
                Open My Locker
              </Button>
            ) : !product.available ? (
              <p className="text-sm text-muted-foreground">Coming soon</p>
            ) : !signedIn ? (
              <div className="space-y-4 pt-1">
                <p className="text-xl font-semibold tabular-nums text-white">{formatUsd(price)}</p>
                <DialogFooter>
                  <Button asChild className="min-h-11">
                    <Link to="/auth">Sign in to buy</Link>
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <>
                <dl className="divide-y divide-white/5 rounded-xl border border-white/10 bg-white/[0.03] text-sm">
                  <Row
                    label="Available balance"
                    value={available === null ? "…" : formatUsd(available)}
                  />
                  <Row
                    label="Balance after purchase"
                    value={after === null ? "…" : covered ? formatUsd(after) : "—"}
                  />
                </dl>
                {spendable !== null && !covered ? (
                  <p className="text-sm text-amber-200" role="status">
                    Add {formatUsd(price - spendable)} to buy this item.
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Cash first, then promo credits. Purchases don’t count toward playthrough.
                </p>
                {phase.at === "failed" ? (
                  <p
                    className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm"
                    role="alert"
                  >
                    {storeErrorMessage(phase.code)}
                  </p>
                ) : null}
                {!catalog?.purchasesOpen && catalog ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Purchases are paused right now. Nothing will be charged.
                  </p>
                ) : null}
                {phase.at === "failed" && phase.code === "ALREADY_OWNED" ? (
                  <DialogFooter className="gap-2 sm:gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      onClick={onClose}
                    >
                      Close
                    </Button>
                    <Button type="button" className="min-h-11" onClick={onLocker}>
                      Open My Locker
                    </Button>
                  </DialogFooter>
                ) : (
                  <DialogFooter className="gap-2 sm:gap-2">
                    {(!covered && spendable !== null) ||
                    (phase.at === "failed" && needsFunds(phase.code)) ? (
                      <Button asChild variant="secondary" className="min-h-11">
                        <Link to="/wallet">
                          <Wallet className="h-4 w-4" aria-hidden />
                          Add funds
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        onClick={onClose}
                        disabled={busy}
                      >
                        Back
                      </Button>
                    )}
                    <Button
                      type="button"
                      className="min-h-11"
                      onClick={() => void confirm()}
                      disabled={busy || !covered || !catalog?.purchasesOpen || !product.available}
                      aria-describedby={undefined}
                    >
                      {busy ? (
                        <>
                          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                          Processing…
                        </>
                      ) : phase.at === "failed" ? (
                        `Try again — ${formatUsd(price)}`
                      ) : (
                        <>
                          <ShoppingBag className="size-4" aria-hidden /> Buy · {formatUsd(price)}
                        </>
                      )}
                    </Button>
                  </DialogFooter>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {showCelebration && (
        <div
          className="store-purchase-celebration pointer-events-none fixed inset-0 z-[60] grid place-items-center"
          role="status"
          aria-live="polite"
        >
          <div className="store-purchase-flash" aria-hidden />
          <div className="store-purchase-ring" aria-hidden />
          <div className="store-purchase-ring store-purchase-ring-second" aria-hidden />
          <div className="store-purchase-card">
            <span className="store-purchase-check">
              <Check size={24} strokeWidth={2.5} aria-hidden />
            </span>
            <strong>Purchase successful</strong>
            <span>{category}</span>
          </div>
        </div>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ItemArtwork({
  product,
}: {
  product: NonNullable<Parameters<typeof PurchaseDialog>[0]["product"]>;
}) {
  return (
    <ProductArt
      src={product.preview.card ?? product.preview.hero}
      alt={displayName(product)}
      width={800}
      height={760}
      eager
      className={`absolute inset-0 size-full object-contain p-5 ${product.kind === "weapon_skin" && product.gun === "karambit" ? "-rotate-90" : ""}`}
    />
  );
}
