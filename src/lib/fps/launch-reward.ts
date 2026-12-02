/**
 * Founder's Legacy launch reward (owner, 2026-12-02): win one battle royale match between Sunday
 * 6 December 2026 and 90 days later and Sakura Rogue is yours for good. The server grants it
 * (supabase/migrations/20261202160000_br_launch_reward_sakura_rogue.sql, reward_campaigns); these
 * times only decide what the site says, and must match the campaign row.
 */
export const LAUNCH_REWARD = {
  skin: "sakura_rogue",
  name: "Sakura Rogue",
  /** 00:00 in São Paulo (UTC-3) on Sunday 6 December 2026. */
  startsAt: Date.parse("2026-12-06T03:00:00Z"),
  /** 90 days later. */
  endsAt: Date.parse("2027-03-06T03:00:00Z"),
} as const;

export type LaunchRewardPhase = "soon" | "live" | "ended";

export function launchRewardPhase(now = Date.now()): LaunchRewardPhase {
  if (now < LAUNCH_REWARD.startsAt) return "soon";
  return now < LAUNCH_REWARD.endsAt ? "live" : "ended";
}

/** "Dec 6", "Mar 6" (the campaign's own dates, in São Paulo time). */
export function launchRewardDate(at: number) {
  return new Date(at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/Sao_Paulo",
  });
}

const DAY = 86_400_000;

/** Whole days the event lasts (90). */
export const LAUNCH_REWARD_DAYS = Math.round((LAUNCH_REWARD.endsAt - LAUNCH_REWARD.startsAt) / DAY);

/** Days left while it runs, counted up ("ends in 90 days" on its first day, 1 on its last). */
export function launchRewardDaysLeft(now = Date.now()) {
  return Math.max(0, Math.ceil((LAUNCH_REWARD.endsAt - now) / DAY));
}
