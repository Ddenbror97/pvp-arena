import "@/components/casino-lobbies.css";
import { useEffect, useLayoutEffect, useState } from "react";
import { createFileRoute, Outlet, useMatch, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import { GameFacts } from "@/components/seo/GameFacts";
import { indexableHead } from "@/lib/seo/indexable-head";
import { CreatePanel } from "@/components/coinflip/CreatePanel";
import { OpenGames, RecentCoinflips } from "@/components/coinflip/OpenGames";
import { GameChat } from "@/components/chat/GameChat";
import { useSeedIdentities } from "@/components/prestige/PrestigeProvider";
import { cosmeticArtSrc, warmCosmeticArt } from "@/components/prestige/frames";
import { useCoinflipRealtime } from "@/lib/coinflip/api";
import { loadCoinflipPaint, useQuerySeed } from "@/lib/first-paint";

export const Route = createFileRoute("/coinflip")({
  head: () =>
    indexableHead({
      path: "/coinflip",
      title: "PvP Coinflip | 1v1 Crypto Coin Flip | PVPspinArena",
      description:
        "Play crypto Coinflip against real players. Pick your side, join the battle and verify every result with PVPspinArena's provably fair system.",
      crumb: "Coinflip",
    }),
  loader: ({ location }) => loadCoinflipPaint(location.pathname),
  component: CoinflipLayout,
});

function CoinflipLayout() {
  const child = useMatch({ from: "/coinflip/$gameId", shouldThrow: false });
  return (
    <>
      <h1 className="sr-only">Coinflip</h1>
      <div key="cf-home" className="cf-home">
        <div className="cf-home-body">
          <Lobby />
        </div>
      </div>
      <GameFacts game="coinflip" collapsible />
      {child ? <CoinflipDuel /> : null}
    </>
  );
}

function CoinflipDuel() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") navigate({ to: "/coinflip", replace: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
  const close = () => navigate({ to: "/coinflip", replace: true, resetScroll: false });
  return (
    <div className="cf-duel-pop" role="dialog" aria-modal="true" aria-labelledby="cf-duel-title">
      <button type="button" className="cf-duel-scrim" aria-label="Close coinflip" onClick={close} />
      <div className="cf-duel-card">
        <button type="button" className="cf-duel-x" aria-label="Close" onClick={close}>
          <X className="h-4 w-4" />
        </button>
        <h2 id="cf-duel-title" className="sr-only">
          Coinflip duel
        </h2>
        <div className="cf-duel-body">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function Lobby() {
  const [view, setView] = useState<"open" | "recent">("open");
  const paint = Route.useLoaderData();
  useCoinflipRealtime();
  useQuerySeed([
    [["coinflip-open"], paint.open],
    [["coinflip-live"], paint.live],
    [["coinflip-recent", 0], paint.recent],
  ]);
  useSeedIdentities(
    [
      (paint.open?.data ?? []).map((g) => g.creator_id),
      (paint.live?.data ?? []).flatMap((g) =>
        [g.creator_id, g.opponent_id].filter((id): id is string => !!id),
      ),
      (paint.chat?.data ?? []).map((m) => m.user_id),
    ],
    paint.identities,
  );
  // Decode the rims before a duel opens, so the popup does not paint a bare face first.
  useLayoutEffect(() => {
    for (const row of paint.identities?.rows ?? []) {
      const frame = cosmeticArtSrc(row.frame);
      const crown = cosmeticArtSrc(row.crown);
      if (frame) void warmCosmeticArt(frame);
      if (crown) void warmCosmeticArt(crown);
    }
  }, [paint.identities]);
  return (
    <div className="casino-layout">
      <main className="casino-main cf-main">
        <header className="casino-heading">
          <div>
            <p>HEADS OR TAILS</p>
            <h2>Coinflip</h2>
          </div>
          <span>Pick a side. Find your rival.</span>
        </header>
        <details className="cf-create-panel">
          <summary>
            Create a coinflip <span aria-hidden>+</span>
          </summary>
          <CreatePanel />
        </details>
        <div
          className="casino-tabs"
          role="tablist"
          aria-label="Coinflip games"
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next =
              event.key === "Home"
                ? "open"
                : event.key === "End"
                  ? "recent"
                  : view === "open"
                    ? "recent"
                    : "open";
            setView(next);
            event.currentTarget
              .querySelectorAll<HTMLButtonElement>("button")
              [next === "open" ? 0 : 1]?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            id="cf-open-tab"
            aria-controls="cf-games-panel"
            aria-selected={view === "open"}
            tabIndex={view === "open" ? 0 : -1}
            onClick={() => setView("open")}
          >
            Open games
          </button>
          <button
            type="button"
            role="tab"
            id="cf-recent-tab"
            aria-controls="cf-games-panel"
            aria-selected={view === "recent"}
            tabIndex={view === "recent" ? 0 : -1}
            onClick={() => setView("recent")}
          >
            Recent results
          </button>
        </div>
        <div
          id="cf-games-panel"
          role="tabpanel"
          aria-labelledby={view === "open" ? "cf-open-tab" : "cf-recent-tab"}
        >
          {view === "open" ? <OpenGames /> : <RecentCoinflips />}
        </div>
      </main>
      <GameChat gameType="coinflip" initial={paint.chat} className="casino-chat" />
    </div>
  );
}
