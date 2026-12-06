import { useSyncExternalStore } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { StorePage } from "@/components/store/StorePage";
import { StoreSkeleton } from "@/components/store/StoreSkeleton";

/**
 * `tab`: featured | character_skin | weapon_skin | parachute_skin | backpack_skin | locker
 * (unknown: Featured). Checked by hand: a zod schema here sat in every page's entry chunk,
 * because route options are not code-split (frontend audit 2026-12-06).
 */
function search(raw: Record<string, unknown>): { tab?: string | undefined } {
  const tab = raw["tab"];
  return { tab: typeof tab === "string" && tab.length <= 40 ? tab : undefined };
}

export const Route = createFileRoute("/store")({
  ssr: false,
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: StoreSkeleton,
  validateSearch: search,
  head: () => ({
    meta: [
      { title: "Store — PVPspinArena" },
      { name: "robots", content: "noindex, follow" },
      {
        name: "description",
        content:
          "PvPStrike character, weapon and parachute skins for 1v1, 5v5 and Battle Royale. Cosmetic only, paid from your wallet balance.",
      },
      { property: "og:title", content: "Store — PVPspinArena" },
      {
        property: "og:description",
        content: "PvPStrike character, weapon and parachute skins, and your Locker.",
      },
    ],
  }),
  component: DesktopStore,
});

// Match the desktop navigation breakpoint.
const desktopQuery = "(min-width: 64rem) and (any-pointer: fine)";

function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function DesktopStore() {
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );
  if (desktop) return <StorePage />;

  return (
    <section className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold">Store is available on desktop</h1>
      <Link to="/" className="mt-4 inline-flex min-h-11 items-center text-primary-soft underline">
        Back to PvPStrike
      </Link>
    </section>
  );
}
