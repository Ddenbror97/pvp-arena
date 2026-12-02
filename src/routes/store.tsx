import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { StorePage } from "@/components/store/StorePage";
import { StoreSkeleton } from "@/components/store/StoreSkeleton";

const search = z.object({
  /** featured | character_skin | locker (unknown values show Featured). */
  tab: z.string().max(40).optional().catch(undefined),
  /** A product to open in the 3D preview. */
  inspect: z.string().max(40).optional().catch(undefined),
});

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
          "Premium PvPStrike character skins for 1v1, 5v5 and Battle Royale. Cosmetic only, paid from your wallet balance.",
      },
      { property: "og:title", content: "Store — PVPspinArena" },
      {
        property: "og:description",
        content: "Premium PvPStrike character skins and your Locker.",
      },
    ],
  }),
  component: StorePage,
});
