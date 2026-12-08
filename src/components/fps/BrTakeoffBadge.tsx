import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { isMatchPath } from "@/lib/match-route";
import { warmBrLoadingImage } from "@/lib/fps/br/loading";
import { takeoffClock, useBrTakeoff } from "@/lib/fps/br/use-takeoff";

/** Space kept between the header's menu and the badge (px). */
const CLEAR_PX = 16;

/**
 * The header's "Battle royale takes off in 1:12" (owner, 2026-12-07; no head count): the
 * people browsing the rest of the site are the likeliest second player, and this reaches them in
 * the two minutes that matter. Shown only while a match counts down (gone at take-off, when
 * nobody can join it), on desktop, from 1280 px. The menu and the wallet beside it change width
 * (signed in or not, the balance), so the badge measures the room it has: the whole line, else
 * "Royale 1:12", else nothing; a resized window tries the whole line again.
 */
export function BrTakeoffBadge() {
  // The header stays mounted, hidden, in a match and at a poker table: no asking there.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const takeoff = useBrTakeoff(!isMatchPath(pathname) && !/^\/poker\/[^/]+\/?$/.test(pathname));
  const ref = useRef<HTMLAnchorElement>(null);
  const [fit, setFit] = useState<"long" | "short" | "none">("long");
  useEffect(() => {
    const retry = () => setFit("long");
    addEventListener("resize", retry);
    return () => removeEventListener("resize", retry);
  }, []);
  // Each second (the clock) and on each change of the line: a step down while it would touch the
  // menu, before the browser paints, so the line that does not fit is never seen. The wallet
  // beside it settling its width is caught on the next second.
  const seconds = takeoff?.seconds;
  useLayoutEffect(() => {
    const badge = ref.current;
    if (!badge || fit === "none" || badge.offsetParent === null) return;
    const nav = badge.closest("header")?.querySelector("nav");
    if (!nav || nav.offsetParent === null) return;
    let menuRight = 0;
    for (const link of nav.querySelectorAll("a")) {
      const box = link.getBoundingClientRect();
      if (box.width) menuRight = Math.max(menuRight, box.right);
    }
    if (badge.getBoundingClientRect().left - menuRight < CLEAR_PX)
      setFit(fit === "long" ? "short" : "none");
  }, [fit, seconds]);
  if (!takeoff || fit === "none") return null;
  const clock = takeoffClock(takeoff.seconds);
  return (
    <Link
      ref={ref}
      to="/fps-br"
      className="hidden h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#aa64df80] bg-[#130d22df] px-3 text-[12.5px] whitespace-nowrap text-[#e5ccf5] transition-colors hover:border-[#e0a5ff] hover:text-white min-[1280px]:inline-flex"
      aria-label={`Battle royale takes off in ${clock}. Join.`}
      onPointerEnter={warmBrLoadingImage}
      onFocus={warmBrLoadingImage}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399] motion-safe:animate-pulse"
      />
      <span aria-hidden>{fit === "long" ? "Battle royale takes off in" : "Royale"}</span>
      <b aria-hidden className="font-semibold text-white tabular-nums">
        {clock}
      </b>
    </Link>
  );
}
