import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { brTakeoff } from "./takeoff.functions";

/** The battle royale needs a mouse and keyboard: phones and tablets never ask. */
const DESKTOP = "(any-pointer:fine) and (any-hover:hover)";

/**
 * The open battle royale match's countdown for the site (the mode card, the header badge):
 * `{ seconds }` to take-off while a match the next player would join counts down, else null (none,
 * or it has taken off and nobody can join it). Desktop pages ask the server every 10 s while a
 * countdown shows (a late joiner can put the clock back to 1:00) and every 30 s otherwise, only
 * while the page is visible, and count the seconds down themselves between answers.
 */
export function useBrTakeoff(enabled = true): { seconds: number } | null {
  const read = useServerFn(brTakeoff);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(matchMedia(DESKTOP).matches), []);
  const query = useQuery({
    queryKey: ["br-takeoff"],
    queryFn: () => read(),
    enabled: desktop && enabled,
    staleTime: 8_000,
    refetchInterval: (q) => (q.state.data ? 10_000 : 30_000),
    retry: false,
  });
  const data = enabled ? query.data : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!data) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [data]);
  if (!data) return null;
  const seconds = Math.ceil((data.takeoffIn - (now - query.dataUpdatedAt)) / 1000);
  return seconds > 0 ? { seconds } : null;
}

/** 72 → "1:12". */
export function takeoffClock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
