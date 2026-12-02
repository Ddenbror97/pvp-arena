import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatUsd, parseUsdToCents } from "@/lib/jackpot/math";
import type { SkinMode } from "@/lib/fps/character-skins";
import {
  adminError,
  adminProducts,
  adminReport,
  adminUpdateProduct,
  type AdminProduct,
} from "@/lib/store/api";
import { MODE_LABEL } from "@/components/store/labels";
import { cn } from "@/lib/utils";

const RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "all", label: "All time", days: null },
] as const;

/**
 * Store management (admin role + step-up in every RPC, each change audited): catalog fields
 * only. Prices are whole cents; no discounts or timers exist to set. Money never moves from
 * here, and ownership cannot be granted or removed.
 */
export function StoreAdmin() {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30d");
  const days = RANGES.find((r) => r.id === range)!.days;
  const from = days ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
  const products = useQuery({ queryKey: ["store-admin-products"], queryFn: adminProducts });
  const report = useQuery({
    queryKey: ["store-admin-report", range],
    queryFn: () => adminReport(from, null),
  });
  return (
    <div className="space-y-8">
      <section aria-labelledby="store-sales" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="store-sales" className="font-display text-base">
            Sales
          </h2>
          <div className="flex gap-1" role="radiogroup" aria-label="Range">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={range === r.id}
                onClick={() => setRange(r.id)}
                className={cn(
                  "h-8 rounded-md px-3 text-xs",
                  range === r.id ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {report.isError ? (
          <p className="text-sm text-destructive">{adminError(report.error)}</p>
        ) : !report.data ? (
          <div className="h-24 animate-pulse rounded-lg bg-muted" />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Stat label="Revenue" value={formatUsd(report.data.revenue_cents)} />
              <Stat label="Purchases" value={String(report.data.purchases)} />
              <Stat label="Unique purchasers" value={String(report.data.unique_purchasers)} />
              <Stat label="Failed attempts" value={String(report.data.failed)} />
              <Stat
                label="Ledger reconciliation"
                value={report.data.reconciliation.ok ? "Balanced" : "MISMATCH"}
                tone={report.data.reconciliation.ok ? "ok" : "bad"}
              />
            </dl>
            {!report.data.reconciliation.ok ? (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
                Purchases {formatUsd(report.data.reconciliation.purchases_cents)} · house revenue
                postings {formatUsd(report.data.reconciliation.house_revenue_cents)} · player debits{" "}
                {formatUsd(report.data.reconciliation.user_debit_cents)} · ledger transactions
                without a purchase: {report.data.reconciliation.orphan_ledger_txs}
              </p>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <Table
                title="Revenue per skin"
                head={["Skin", "Purchases", "Revenue"]}
                rows={report.data.by_product.map((p) => [
                  p.name,
                  String(p.purchases),
                  formatUsd(p.revenue_cents),
                ])}
              />
              <Table
                title="Failed purchases by reason"
                head={["Reason", "Count"]}
                rows={Object.entries(report.data.failures_by_code).map(([code, n]) => [
                  code,
                  String(n),
                ])}
              />
            </div>
            <Table
              title="Recent purchases"
              head={["When", "Player", "Skin", "Price", "Ledger tx"]}
              rows={report.data.recent.map((r) => [
                new Date(r.created_at).toLocaleString(),
                r.username ?? r.user_id.slice(0, 8),
                r.product_name,
                formatUsd(r.price_cents),
                r.ledger_tx_id.slice(0, 8),
              ])}
            />
            <Table
              title="Recent failed attempts"
              head={["When", "Player", "Product", "Reason", "Detail"]}
              rows={report.data.recent_failures.map((r) => [
                new Date(r.created_at).toLocaleString(),
                r.username ?? r.user_id.slice(0, 8),
                r.product_id,
                r.code,
                r.detail ?? "",
              ])}
            />
          </>
        )}
      </section>

      <section aria-labelledby="store-catalog" className="space-y-3">
        <h2 id="store-catalog" className="font-display text-base">
          Catalog
        </h2>
        {products.isError ? (
          <p className="text-sm text-destructive">{adminError(products.error)}</p>
        ) : !products.data ? (
          <div className="h-24 animate-pulse rounded-lg bg-muted" />
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {products.data.map((p) => (
              <ProductEditor key={`${p.id}:${p.updated_at}`} product={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ProductEditor({ product }: { product: AdminProduct }) {
  const qc = useQueryClient();
  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description);
  const [price, setPrice] = useState((product.price_cents / 100).toFixed(2));
  const [visible, setVisible] = useState(product.visible);
  const [available, setAvailable] = useState(product.available);
  const [featured, setFeatured] = useState(product.featured);
  const [order, setOrder] = useState(String(product.sort_order));
  const [modes, setModes] = useState<SkinMode[]>(product.modes);
  const [card, setCard] = useState(product.preview.card ?? "");
  const [hero, setHero] = useState(product.preview.hero ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const cents = parseUsdToCents(price);

  async function save() {
    if (cents === null) {
      setMessage({ text: "Enter a price like 9.99.", error: true });
      return;
    }
    if (
      cents !== product.price_cents &&
      !window.confirm(
        `Change the price of ${product.name} from ${formatUsd(product.price_cents)} to ${formatUsd(cents)}?`,
      )
    )
      return;
    setBusy(true);
    setMessage(null);
    const patch: Parameters<typeof adminUpdateProduct>[1] = {};
    if (name !== product.name) patch.name = name;
    if (description !== product.description) patch.description = description;
    if (cents !== product.price_cents) patch.price_cents = cents;
    if (visible !== product.visible) patch.visible = visible;
    if (available !== product.available) patch.available = available;
    if (featured !== product.featured) patch.featured = featured;
    if (Number(order) !== product.sort_order) patch.sort_order = Number(order);
    if (modes.join() !== product.modes.join()) patch.modes = modes;
    if (card !== (product.preview.card ?? "") || hero !== (product.preview.hero ?? ""))
      patch.preview = { ...(card ? { card } : {}), ...(hero ? { hero } : {}) };
    if (!Object.keys(patch).length) {
      setBusy(false);
      setMessage({ text: "No changes.", error: false });
      return;
    }
    try {
      await adminUpdateProduct(product.id, patch);
      setMessage({ text: "Saved. The change is in the audit log.", error: false });
      void qc.invalidateQueries({ queryKey: ["store-admin-products"] });
      void qc.invalidateQueries({ queryKey: ["store-catalog"] });
    } catch (error) {
      setMessage({ text: adminError(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{product.name}</p>
          <p className="text-xs text-muted-foreground">
            {product.id} · {product.rarity} · {product.purchases} sold ·{" "}
            {formatUsd(product.revenue_cents)}
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-semibold",
            product.available
              ? "bg-emerald-500/15 text-emerald-300"
              : "bg-muted text-muted-foreground",
          )}
        >
          {product.available ? "On sale" : product.visible ? "Shown, not for sale" : "Hidden"}
        </span>
      </div>
      {product.release_blocker ? (
        <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-xs">
          Release blocker: {product.release_blocker}
        </p>
      ) : null}
      <Field label="Name">
        <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description">
        <textarea
          value={description}
          maxLength={400}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price (USD)">
          <Input value={price} inputMode="decimal" onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Display order">
          <Input value={order} inputMode="numeric" onChange={(e) => setOrder(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <Check label="Visible" checked={visible} onChange={setVisible} />
        <Check
          label="For sale"
          checked={available}
          onChange={setAvailable}
          disabled={Boolean(product.release_blocker) || !product.cosmetic_active}
        />
        <Check label="Featured" checked={featured} onChange={setFeatured} />
      </div>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 text-xs text-muted-foreground">Modes</legend>
        {(["duel", "bomb", "br"] as const).map((m) => (
          <Check
            key={m}
            label={MODE_LABEL[m]}
            checked={modes.includes(m)}
            onChange={(on) =>
              setModes((list) =>
                on
                  ? (["duel", "bomb", "br"] as const).filter((x) => x === m || list.includes(x))
                  : list.filter((x) => x !== m),
              )
            }
          />
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Card preview">
          <Input value={card} onChange={(e) => setCard(e.target.value)} />
        </Field>
        <Field label="Hero preview">
          <Input value={hero} onChange={(e) => setHero(e.target.value)} />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy}>
          Save
        </Button>
        {message ? (
          <p
            className={cn("text-xs", message.error ? "text-destructive" : "text-muted-foreground")}
            role="status"
          >
            {message.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Check({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={cn("inline-flex items-center gap-2", disabled && "opacity-50")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#8b35ec]"
      />
      {label}
    </label>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1 font-semibold tabular-nums",
          tone === "ok" && "text-emerald-300",
          tone === "bad" && "text-destructive",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <caption className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">
          {title}
        </caption>
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                {r.map((c, j) => (
                  <td key={j} className="max-w-[20rem] truncate px-3 py-2 tabular-nums">
                    {c}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={head.length} className="px-3 py-3 text-muted-foreground">
                Nothing yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
