import { createServerFn } from "@tanstack/react-start";
import { brRuntime } from "./runtime";

/** The battle royale match the next player would join, while it counts down: ms to take-off. */
export type BrTakeoff = { takeoffIn: number };

/**
 * One answer from the match server serves every page asking within this long, per server
 * isolate: each open page asks every 10–30 s, and the lobby is a single Durable Object. Only the
 * settled answer is kept (never a pending request, which belongs to the request that made it).
 */
const SHARE_MS = 5_000;
/** A reported take-off further away than this is not believed (the countdown is ≤ 4 min). */
const LONGEST_MS = 10 * 60_000;
let shared: { at: number; takeoffAt: number | null } | null = null;

async function readTakeoff() {
  try {
    const r = await brRuntime();
    // Internal routes take POST only (room-kit.ts authorized).
    const res = await fetch(`${r.origin}/internal/br/status`, {
      method: "POST",
      headers: { Authorization: `Bearer ${r.secret}` },
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return null;
    const { next } = (await res.json()) as { next?: { takeoffIn?: unknown } | null };
    if (!next || typeof next.takeoffIn !== "number") return null;
    if (!(next.takeoffIn > 0) || !(next.takeoffIn <= LONGEST_MS)) return null;
    return Date.now() + next.takeoffIn;
  } catch {
    // Not configured (local development) or the match server is unreachable: nothing to show.
    return null;
  }
}

/**
 * The site's "Battle royale takes off in 1:12" (the mode card, the header badge): how long until
 * the plane of the match the next player would join takes off, or null when no match counts down
 * (nobody waiting, or it has taken off: then nobody can join it). Public, and only the time: not
 * who, nor how many (owner, 2026-12-07: no head count).
 */
export const brTakeoff = createServerFn({ method: "GET" }).handler(
  async (): Promise<BrTakeoff | null> => {
    if (!shared || Date.now() - shared.at >= SHARE_MS)
      shared = { at: Date.now(), takeoffAt: await readTakeoff() };
    const takeoffIn = shared.takeoffAt === null ? 0 : shared.takeoffAt - Date.now();
    return takeoffIn > 0 ? { takeoffIn } : null;
  },
);

/** Test hook: forget the shared answer. */
export function forgetBrTakeoff() {
  shared = null;
}
