import projectIslandLoading from "@/assets/fps/project-island-loading-v5.webp";
import { reloadIfStale } from "@/lib/build-freshness";

/** Widescreen satellite loading art, preloaded on BR intent and displayed edge to edge. */
export const BR_LOADING_IMAGE = projectIslandLoading;

// The arena only ever runs in a browser. Without the server branch the site Worker's build
// followed this import() and carried the whole game client (2.8 MB) and three.js; with it the
// bundler drops the import from the server build and leaves the browser's untouched. The same
// guard is on the 5v5 and 1v1 renderers and on MetaMask's library (BombMatch.tsx,
// renderer-loader.ts, web3/metamask.ts): the Worker's upload went from 15.5 MB to 8.3 MB.
let arenaModule: Promise<typeof import("./br-arena")> | undefined;
/** The game client's code (br-arena.ts and three.js), downloaded once per page. */
export const loadBrArena = () =>
  (arenaModule ??= (
    import.meta.env.SSR ? Promise.reject<never>(new Error("browser only")) : import("./br-arena")
  ).catch(async (e) => {
    arenaModule = undefined;
    // (The chunk of a build that is no longer deployed: the page reloads into the new one.)
    if (await reloadIfStale()) await new Promise<never>(() => {});
    throw e;
  }));

/**
 * Battle royale intent only (lobby hover, focus or click), as the Bomb mode's loading art.
 * The game's code starts downloading too: right after a deploy, before the CDN holds it, it
 * took 20 s, the loading screen's first 20 s at 0 % (owner, 2026-12-02: "stuck at 0%").
 */
export function warmBrLoadingImage() {
  if (typeof document === "undefined") return;
  void loadBrArena().catch(() => {});
  if (document.querySelector("link[data-br-loading]")) return;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.type = "image/webp";
  link.href = BR_LOADING_IMAGE;
  link.fetchPriority = "high";
  link.dataset["brLoading"] = "";
  document.head.appendChild(link);
}
