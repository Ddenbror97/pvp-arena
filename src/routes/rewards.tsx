import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { PrestigeSkeleton } from "@/components/prestige/PrestigeSkeleton";
import { PrestigePage } from "@/components/prestige/PrestigePage";
import { RewardsShell } from "@/components/prestige/RewardsShell";

/** Rewards (formerly /prestige): levels, XP, milestone rewards, frames and crowns. */
export const Route = createFileRoute("/rewards")({
  ssr: false,
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: () => (
    <RewardsShell>
      <PrestigeSkeleton signedIn />
    </RewardsShell>
  ),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) throw redirect({ to: "/auth" });
  },
  head: () => ({
    meta: [
      { title: "Rewards — PVPspinArena" },
      { name: "robots", content: "noindex, follow" },
      {
        name: "description",
        content: "Your PVPspinArena level, XP, avatar frames, crowns, and milestone rewards.",
      },
      { property: "og:title", content: "Rewards — PVPspinArena" },
      {
        property: "og:description",
        content: "See your level, the next unlock, and the full rewards roadmap.",
      },
    ],
  }),
  component: PrestigePage,
});
