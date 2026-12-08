import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rootHead } from "@/lib/seo/root-head";
import { warmScope } from "@/lib/warm-policy";

/**
 * What a page fetches that the visitor did not ask for (site cleanup, 2026-11-13). Before it,
 * every page load, a legal page or a guide included, pulled 3 MB of poker and pool art and ran
 * 17 lobby reads four seconds after it loaded, and a match did the same while it was starting.
 */
describe("idle warm-up scope", () => {
  it("warms everything on lobby and account pages", () => {
    for (const path of [
      "/",
      "/coinflip",
      "/roulette",
      "/slott",
      "/slott/12",
      "/poker",
      "/8-ball-pool",
    ])
      expect(warmScope(path), path).toBe("all");
    for (const path of [
      "/fps-duel",
      "/leaderboards",
      "/prestige",
      "/rewards",
      "/store",
      "/wallet",
      "/profile",
      "/auth",
    ])
      expect(warmScope(path), path).toBe("all");
    expect(warmScope("/invite/abc")).toBe("all");
  });

  it("warms only route code on reading pages", () => {
    for (const path of [
      "/guides",
      "/guides/provably-fair-explained",
      "/guides/topics/poker",
      "/terms",
      "/privacy",
      "/responsible-gambling",
      "/editorial",
      "/about",
      "/how-it-works",
      "/fairness",
      "/fps-graphics-guide",
      "/fps-1v1",
    ])
      expect(warmScope(path), path).toBe("code");
  });

  it("warms nothing inside a match or at a table", () => {
    for (const path of [
      "/fps/41",
      "/fps-bomb",
      "/fps-br",
      "/fps-br/",
      "/poker/7",
      "/pool/9",
      "/pool/practice",
    ])
      expect(warmScope(path), path).toBe("none");
  });

  it("warms only route code on a phone or tablet, wherever a computer warms everything", () => {
    // Engineering audit 2026-12-07: about 1.5 MB of art, tables and lobby reads per first lobby
    // visit, on a data plan.
    for (const path of [
      "/",
      "/jackpot",
      "/coinflip",
      "/poker",
      "/8-ball-pool",
      "/store",
      "/wallet",
    ])
      expect(warmScope(path, true), path).toBe("code");
    expect(warmScope("/guides/x", true)).toBe("code");
    for (const path of ["/fps-br", "/poker/7", "/pool/9"])
      expect(warmScope(path, true)).toBe("none");
  });

  it("starts no game art with a page's code on a phone", () => {
    // The phone's code-only warm-up loads the pool and slot code; their art waits for the page.
    expect(readFileSync("src/lib/pool/table-paint.ts", "utf8")).toContain(
      "if (warmsArtEarly()) void whenTableArt();",
    );
    expect(readFileSync("src/components/slott/Reels.tsx", "utf8")).toContain(
      "if (warmsArtEarly()) warmSlotStage();",
    );
    expect(readFileSync("src/components/pool/PoolTable.tsx", "utf8")).toContain("whenTableArt()");
    expect(readFileSync("src/routes/slott.tsx", "utf8")).toContain("href: SLOT_STAGE");
  });

  it("leaves the dealer's frames to the poker lobby, not every page's warm-up", () => {
    const paint = readFileSync("src/lib/first-paint.ts", "utf8");
    const poker = paint.slice(paint.indexOf('if (path === "/poker")'));
    expect(poker.slice(0, poker.indexOf("return;"))).not.toContain("warmDealer");
    expect(readFileSync("src/components/poker/PokerLobby.tsx", "utf8")).toContain("warmDealer();");
    expect(readFileSync("src/components/poker/TableScreen.tsx", "utf8")).toContain("warmDealer();");
  });

  it("is what the router's idle warm-up asks before fetching", () => {
    const router = readFileSync("src/router.tsx", "utf8");
    expect(router).toContain("warmScope(window.location.pathname, touchOnly)");
    expect(router).toContain(
      'const touchOnly = !matchMedia("(any-pointer:fine) and (any-hover:hover)").matches;',
    );
    expect(router.indexOf('scope === "none"')).toBeLessThan(router.indexOf("loadRouteChunk"));
    expect(router.indexOf('scope !== "all"')).toBeLessThan(
      router.indexOf("prefetchGamePage(queryClient"),
    );
  });
});

describe("document head", () => {
  it("preloads the two text faces the page waits for, ahead of the route's scripts", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain('"../fonts/manrope-latin.woff2?url"');
    expect(root).toContain('"../fonts/unbounded-latin.woff2?url"');
    const shell = root.slice(root.indexOf("function RootShell"));
    const faces = shell.indexOf("TEXT_FACES.map");
    expect(faces).toBeGreaterThan(0);
    expect(shell.slice(faces, shell.indexOf("<HeadContent />"))).toMatch(
      /rel="preload"\s+as="font"\s+type="font\/woff2"\s+href=\{href\}\s+crossOrigin="anonymous"/,
    );
    expect(faces).toBeLessThan(shell.indexOf("<HeadContent />"));
  });

  it("preloads no game art from the root: the slot route preloads its own backdrop", () => {
    const head = rootHead(false, "/app.css");
    expect(head.links.filter((link) => link.rel === "preload")).toEqual([]);
    expect(readFileSync("src/routes/__root.tsx", "utf8")).not.toContain("SLOT_STAGE");
    expect(readFileSync("src/routes/slott.tsx", "utf8")).toContain("href: SLOT_STAGE");
  });
});
