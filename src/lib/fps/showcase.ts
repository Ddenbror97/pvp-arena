import showcase from "@/assets/fps/arena-showcase.webp";
import { HOME_HERO_POSTER } from "./home-hero";
export const STRIKE_SHOWCASE = showcase;

/** The same URL is used by document preload, navigation intent and the image. */
export function warmStrikeShowcase() {
  if (typeof document === "undefined" || document.querySelector("link[data-strike-showcase]"))
    return;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = matchMedia("(min-width: 768px) and (hover: hover)").matches
    ? HOME_HERO_POSTER
    : showcase;
  link.type = "image/webp";
  link.dataset["strikeShowcase"] = "";
  document.head.appendChild(link);
}
