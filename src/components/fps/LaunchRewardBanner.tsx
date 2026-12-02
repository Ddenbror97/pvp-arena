import { useEffect, useState } from "react";
import { ArrowRight, Trophy } from "lucide-react";
import {
  LAUNCH_REWARD,
  launchRewardDate,
  launchRewardPhase,
  type LaunchRewardPhase,
} from "@/lib/fps/launch-reward";

/**
 * The homepage's launch reward announcement (owner, 2026-12-02, under the PvPStrike facts): win a
 * battle royale match during the event and Sakura Rogue unlocks. Hidden once the event is over.
 */
export function LaunchRewardBanner({ onPlay }: { onPlay: () => void }) {
  // (The phase is worked out after mount: server and browser clocks must not disagree in markup.)
  const [phase, setPhase] = useState<LaunchRewardPhase | null>(null);
  useEffect(() => setPhase(launchRewardPhase()), []);
  if (phase === null || phase === "ended") return null;
  const starts = launchRewardDate(LAUNCH_REWARD.startsAt),
    ends = launchRewardDate(LAUNCH_REWARD.endsAt);
  return (
    <section className="strike-reward" aria-labelledby="strike-reward-title">
      <div className="strike-reward-art" aria-hidden>
        <img src="/store/skins/sakura_rogue-portrait.webp" alt="" width={240} height={300} />
      </div>
      <div className="strike-reward-body">
        <span className="strike-reward-tag">
          <Trophy aria-hidden />
          Founder&apos;s Legacy · {phase === "soon" ? `Starts ${starts}` : `Until ${ends}`}
        </span>
        <h2 id="strike-reward-title">Win a Battle Royale, get {LAUNCH_REWARD.name}</h2>
        <p>
          Win one Battle Royale match from {starts} to {ends} and unlock the Founder Exclusive
          character, yours for good. Never sold in the Store.
        </p>
        <button type="button" onClick={onPlay}>
          Play Battle Royale <ArrowRight aria-hidden />
        </button>
      </div>
    </section>
  );
}
