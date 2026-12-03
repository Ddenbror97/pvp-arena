import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { trackPrestigePage, type PrestigeState } from "@/lib/prestige/api";
import { equippedAssets, usePrestige } from "./PrestigeProvider";
import { PrestigeHero } from "./PrestigeHero";
import { PrestigeTimeline } from "./PrestigeTimeline";
import { CosmeticCollection } from "./CosmeticCollection";
import { Button } from "@/components/ui/button";
import { readAuthHint } from "@/lib/auth-hint";
import { PrestigeSkeleton } from "./PrestigeSkeleton";
import { RewardsShell } from "./RewardsShell";

export function PrestigePage() {
  const { profile, userId, ready } = useAuth();
  const { state, loading, error, reload } = usePrestige({ guest: true });
  const qc = useQueryClient();

  useEffect(() => {
    if (userId) void trackPrestigePage();
  }, [userId]);

  if (loading && !state)
    return (
      <RewardsShell>
        <PrestigeSkeleton signedIn={ready ? Boolean(userId) : readAuthHint()} />
      </RewardsShell>
    );
  if (error || !state) {
    return (
      <RewardsShell>
        <div className="rounded-2xl border border-border bg-card px-6 py-10 text-center">
          <h2 className="font-display text-xl">Rewards temporarily unavailable</h2>
          <p className="mt-2 text-sm text-muted-foreground">We couldn't load your progression.</p>
          <Button type="button" className="mt-5 min-h-11" onClick={reload}>
            Try again
          </Button>
        </div>
      </RewardsShell>
    );
  }

  const assets = equippedAssets(state);

  function onChange(next: PrestigeState) {
    qc.setQueryData(["prestige", userId], next);
    void qc.invalidateQueries({ queryKey: ["prestige-identities"] });
    void qc.invalidateQueries({ queryKey: ["wallet"] });
  }

  return (
    <RewardsShell>
      <div id="rewards-overview" className="scroll-mt-24">
        <PrestigeHero
          state={state}
          avatar={profile?.avatar_url}
          name={profile?.username}
          frame={assets.frame}
          crown={assets.crown}
        />
      </div>
      <div id="rewards-roadmap" className="scroll-mt-24">
        <PrestigeTimeline state={state} />
      </div>
      <CosmeticCollection
        state={state}
        avatar={profile?.avatar_url}
        name={profile?.username}
        frame={assets.frame}
        crown={assets.crown}
        onChange={onChange}
      />
    </RewardsShell>
  );
}
