import { STRIKE_SHOWCASE } from "@/lib/fps/showcase";
import { HOME_HERO_POSTER, HOME_HERO_VIDEO, HOME_HERO_VIDEO_MEDIA } from "@/lib/fps/home-hero";
import { indexableHead } from "./indexable-head";

export const FPS_LOBBY_TITLE = "Free Browser FPS Game – 1v1, 5v5 & Battle Royale | PvPStrike";
export const FPS_LOBBY_DESCRIPTION =
  "Play PvPStrike 1v1 duels and 5v5 Bomb Defusal, or drop into Browser Royale on the Project Island map. Free browser FPS games with no download needed.";

/** Complete metadata for the sole public FPS lobby at /. */
export function fpsLobbyHead() {
  return indexableHead({
    path: "/",
    title: FPS_LOBBY_TITLE,
    description: FPS_LOBBY_DESCRIPTION,
    site: true,
    extraLinks: [
      {
        rel: "preload",
        as: "image",
        href: STRIKE_SHOWCASE,
        media: "(max-width: 767px), (hover: none)",
        type: "image/webp",
        fetchPriority: "high",
      },
      {
        rel: "preload",
        as: "image",
        href: HOME_HERO_POSTER,
        type: "image/webp",
        media: "(min-width: 768px) and (hover: hover)",
        fetchPriority: "high",
      },
      {
        rel: "preload",
        as: "fetch",
        href: HOME_HERO_VIDEO,
        type: "video/mp4",
        media: HOME_HERO_VIDEO_MEDIA,
        crossOrigin: "anonymous",
        fetchPriority: "high",
      },
      {
        rel: "preload",
        as: "image",
        href: "/store/skins/sakura_rogue-promo.webp",
        type: "image/webp",
        media: "(min-width: 768px) and (hover: hover)",
      },
    ],
  });
}
