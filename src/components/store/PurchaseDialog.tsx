import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, Wallet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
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
import { GUN_LABEL, modesText, rarityClass, rarityLabel } from "./labels";
import { cn } from "@/lib/utils";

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
}: {
  product: StoreProduct | ParachuteProduct | WeaponSkinProduct | null;
  catalog: StoreCatalog | undefined;
  userId: string | null;
  onClose: () => void;
  onLocker: () => void;
}) {
  const qc = useQueryClient();
  const [phase, setPhase] = useState<Phase>({ at: "confirm" });
  const key = useRef<string>("");
  const inFlight = useRef(false);

  const productId = product?.id ?? null;
  useEffect(() => {
    if (!productId) return;
    key.current = purchaseKey();
    inFlight.current = false;
    setPhase({ at: "confirm" });
    // The balance shown here must be current: refetch when the dialog opens.
    void qc.invalidateQueries({ queryKey: ["store-catalog", userId] });
  }, [productId, qc, userId]);

  if (!product) return null;
  const price = product.priceCents;
  const available = catalog?.availableCents ?? null;
  const spendable = catalog?.spendableCents ?? null;
  const covered = spendable !== null && spendable >= price;
  const after = available !== null ? available - price : null;
  const signedIn = Boolean(userId);
  const busy = phase.at === "buying";

  async function confirm() {
    if (inFlight.current || !product) return;
    inFlight.current = true;
    setPhase({ at: "buying" });
    const result = await purchaseProduct(product.id, key.current, product.priceCents);
    inFlight.current = false;
    void qc.invalidateQueries({ queryKey: ["store-catalog"] });
    void qc.invalidateQueries({ queryKey: ["wallet", userId] });
    void qc.invalidateQueries({ queryKey: ["ledger", userId] });
    if (result.ok) setPhase({ at: "done", balance: result.balanceCents, equipped: "no" });
    else setPhase({ at: "failed", code: result.code });
  }

  async function equip() {
    if (!product || phase.at !== "done") return;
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

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl border-white/10 bg-[#0d0920] p-0 sm:max-w-lg"
        onInteractOutside={(e) => busy && e.preventDefault()}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
      >
        <div className="relative flex items-end gap-4 overflow-hidden rounded-t-2xl bg-[radial-gradient(ellipse_at_30%_100%,rgb(139_53_236/0.35),transparent_65%),linear-gradient(160deg,#1b0f36,#0d0920)] px-5 pt-5">
          <ProductArt
            src={product.preview.card}
            alt=""
            width={600}
            height={760}
            className={cn(
              "-mb-1 shrink-0 object-contain",
              product.kind === "weapon_skin"
                ? "mb-4 h-28 w-40 sm:h-32 sm:w-48"
                : "h-36 w-auto sm:h-44",
            )}
            eager
          />
          <div className="min-w-0 pb-5">
            <span
              className={cn(
                "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
                rarityClass(product.rarity),
              )}
            >
              {rarityLabel(product.rarity)}
            </span>
            <DialogHeader className="mt-1.5 space-y-1 text-left">
              <DialogTitle className="font-display text-lg uppercase italic sm:text-xl">
                {phase.at === "done" ? "It's yours" : product.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {product.kind === "parachute_skin"
                  ? "Parachute"
                  : product.kind === "weapon_skin"
                    ? `${GUN_LABEL[product.gun]} skin`
                    : "Character skin"}{" "}
                · {modesText(product.modes)}
              </DialogDescription>
            </DialogHeader>
          </div>
        </div>

        <div className="space-y-4 px-5 pb-5">
          {phase.at === "done" ? (
            <div className="space-y-4" role="status" aria-live="polite">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/10 p-3">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" aria-hidden />
                <div className="text-sm">
                  <p className="font-semibold">{product.name} is in your Locker.</p>
                  <p className="mt-0.5 text-muted-foreground">
                    Charged {formatUsd(price)} · Balance {formatUsd(phase.balance)}
                  </p>
                </div>
              </div>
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
              <DialogFooter className="gap-2 sm:gap-2">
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
          ) : !signedIn ? (
            <div className="space-y-4 pt-1">
              <p className="text-sm text-muted-foreground">
                Sign in to buy {product.name} for {formatUsd(price)} from your wallet balance.
              </p>
              <DialogFooter>
                <Button asChild className="min-h-11">
                  <Link to="/auth">Sign in</Link>
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <>
              <dl className="divide-y divide-white/5 rounded-xl border border-white/10 bg-white/[0.03] text-sm">
                <Row label="Price" value={formatUsd(price)} strong />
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
                  You need {formatUsd(price - spendable)} more to buy this. Add funds to your
                  wallet, then come back: nothing is charged until you confirm.
                </p>
              ) : null}
              {spendable !== null && available !== null && spendable < available ? (
                <p className="text-xs text-muted-foreground">
                  {formatUsd(spendable)} of your balance can be spent in the Store: deposited funds,
                  not bonus credit or held amounts.
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Cosmetic only: no gameplay advantage. Paid once from your wallet; no subscriptions.
                Equip it in My Locker; it applies from your next match.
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
                  <Button type="button" variant="secondary" className="min-h-11" onClick={onClose}>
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
                      Cancel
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
                      `Confirm purchase — ${formatUsd(price)}`
                    )}
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold text-foreground")}>{value}</dd>
    </div>
  );
}
