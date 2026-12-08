/**
 * How much the idle warm-up (router.tsx) fetches ahead of a click, by the page the visitor is on.
 *
 * - "all": lobby and account pages on a computer. Route code, lobby data and game art, so the
 *   next game opens filled in.
 * - "code": reading pages (guides, legal, about, fairness). Only the route code. A reader who
 *   never opens a game does not download game art or run the lobby reads; hovering or touching
 *   a game link in the header fetches that game's data and art (SiteHeader).
 * - "none": inside a match or at a table. Nothing may compete with the game for the network or
 *   the main thread, and the header is hidden there.
 */
export type WarmScope = "all" | "code" | "none";

/**
 * A computer: a fine pointer that hovers. Art that a page's code starts fetching the moment the
 * code loads (the pool table, the slot stage) waits on anything else for the page itself, since
 * the idle warm-up loads that code on phones too (`warmScope` "code").
 */
export function warmsArtEarly(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof matchMedia === "function" &&
    matchMedia("(any-pointer:fine) and (any-hover:hover)").matches
  );
}

const IN_MATCH = [
  /^\/fps\/[^/]+\/?$/,
  /^\/fps-(bomb|br)\/?$/,
  /^\/poker\/[^/]+\/?$/,
  /^\/pool\/[^/]+\/?$/,
];

const READING =
  /^\/(guides|terms|privacy|responsible-gambling|editorial|about|how-it-works|fairness|fps-graphics-guide|fps-1v1)(\/|$)/;

/**
 * `touchOnly`: a phone or tablet (no fine pointer that hovers). There a lobby page warms only
 * route code too (engineering audit 2026-12-07): the art, the tables behind the lobbies and the
 * six lobby reads came to about 1.5 MB on every first lobby visit, paid from a data plan for
 * pages the player may never open. A touch on a header link still warms that one game's data
 * and art first (SiteHeader), and every page loads its own art when it opens.
 */
export function warmScope(pathname: string, touchOnly = false): WarmScope {
  if (IN_MATCH.some((route) => route.test(pathname))) return "none";
  if (READING.test(pathname) || touchOnly) return "code";
  return "all";
}
