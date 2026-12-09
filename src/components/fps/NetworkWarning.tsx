/**
 * "Unstable connection" (owner, 2026-12-09), the same in the 1v1, Defuse the Bomb and the
 * battle royale: game data is reaching this page late and in bursts while the page itself runs
 * on time (network.ts ConnectionWatch), so teleporting and drag-back are the network, not the
 * game. Each mode places it with its own class (duel.css .net-warning).
 */
export function NetworkWarning({ className = "" }: { className?: string }) {
  return (
    <div className={`net-warning ${className}`.trim()} role="status">
      <b>Unstable connection</b>
      <small>Game data is arriving late. Check your Wi-Fi or other downloads.</small>
    </div>
  );
}
