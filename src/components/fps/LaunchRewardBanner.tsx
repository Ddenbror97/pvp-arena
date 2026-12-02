import { useEffect, useState } from "react";
import { ArrowRight, Trophy } from "lucide-react";
import {
  LAUNCH_REWARD,
  LAUNCH_REWARD_DAYS,
  launchRewardDate,
  launchRewardDaysLeft,
  launchRewardPhase,
  type LaunchRewardPhase,
} from "@/lib/fps/launch-reward";

/**
 * The homepage's launch reward announcement (owner, 2026-12-02, under the PvPStrike facts): win a
 * battle royale match during the event and Sakura Rogue unlocks. Open, no panel (owner: "less
 * windows"): the character herself in a ready stance with an AWP and a SPAS-12 on her back (a
 * real render, scripts/store/render-previews.mjs), the countdown in days, one button. Hidden once
 * the event is over.
 */
export function LaunchRewardBanner({ onPlay }: { onPlay: () => void }) {
  // (The phase is worked out after mount: server and browser clocks must not disagree in markup.)
  const [phase, setPhase] = useState<LaunchRewardPhase | null>(null);
  useEffect(() => setPhase(launchRewardPhase()), []);
  if (phase === null || phase === "ended") return null;
  const when =
    phase === "soon"
      ? `Starts ${launchRewardDate(LAUNCH_REWARD.startsAt)}, ends ${LAUNCH_REWARD_DAYS} days later`
      : `Ends in ${launchRewardDaysLeft()} days`;
  return (
    <section className="strike-reward" aria-labelledby="strike-reward-title">
      <img
        className="strike-reward-art"
        src="/store/skins/sakura_rogue-promo.webp"
        alt=""
        width={360}
        height={440}
        loading="lazy"
        decoding="async"
      />
      <span className="strike-reward-tag">
        <Trophy aria-hidden />
        Founder&apos;s Legacy
      </span>
      <h2 id="strike-reward-title">
        Win a Battle Royale, get <span>{LAUNCH_REWARD.name}</span>
      </h2>
      <p>
        <strong>{when}</strong> · yours for good, never sold in the Store.
      </p>
      <button type="button" onClick={onPlay}>
        Play Battle Royale <ArrowRight aria-hidden />
      </button>
    </section>
  );
}
