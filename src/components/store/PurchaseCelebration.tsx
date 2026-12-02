import { Celebration } from "@/components/jackpot/Celebration";
import "./purchase-success.css";

/** A purchase result on the Store itself, after the item dialog closes. */
export function PurchaseCelebration({ category }: { category: string }) {
  return (
    <div
      className="store-purchase-celebration pointer-events-none fixed inset-0 z-[60] grid place-items-center"
      role="status"
      aria-live="polite"
    >
      <Celebration />
      <div className="store-purchase-flash" aria-hidden />
      <div className="store-purchase-ring" aria-hidden />
      <div className="store-purchase-ring store-purchase-ring-second" aria-hidden />
      <div className="store-purchase-copy">
        <strong>Purchase successful</strong>
        <span>{category}</span>
      </div>
    </div>
  );
}
