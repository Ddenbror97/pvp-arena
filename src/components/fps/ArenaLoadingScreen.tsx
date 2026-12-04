import { STRIKE_LOADING_IMAGE } from "@/lib/fps/loading";

export function ArenaLoadingScreen({
  progress,
  label,
  error,
  mapName = "Dustfront",
  modeName,
  image = STRIKE_LOADING_IMAGE,
  showStep = false,
  mineEntrance = false,
}: {
  progress: number;
  label: string;
  error: string | null;
  /** The match map's display name. */
  mapName?: string;
  modeName?: string;
  /** The match map's loading art (maps/loading-screens.ts); null while the map is unknown. */
  image?: string | null;
  /** Shown with the error: try again (the server was unreachable). */
  onRetry?: (() => void) | undefined;
  /** The retry button's words. */
  retryLabel?: string | undefined;
  /** Show the current step under the title, each new one fading in (battle royale). */
  showStep?: boolean;
  /** Label the quarry entrance on Project Island's loading map. */
  mineEntrance?: boolean;
}) {
  const percent = Math.max(0, Math.min(100, progress));
  return (
    <section
      className={`duel-loading-screen${mineEntrance ? " duel-loading-screen--map-anchors" : ""}`}
      aria-label={`Preparing ${modeName || "PvPStrike"} match`}
      aria-busy={percent < 100}
    >
      {image && (
        <img
          className="duel-loading-image"
          src={image}
          width={1672}
          height={941}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
      )}
      <div className="duel-loading-shade" aria-hidden />
      {mineEntrance && image && (
        <div className="duel-loading-map-anchors" aria-hidden="true">
          <div className="duel-loading-mine">
            <span className="duel-loading-mine-copy">
              <strong>Iron Peak Mines</strong>
              <span>Quarry entrance</span>
            </span>
            <span className="duel-loading-mine-rule" />
            <span className="duel-loading-mine-dot" />
          </div>
        </div>
      )}
      <div className="duel-loading-content">
        <div className="duel-loading-heading">
          <div>
            {!modeName && <span className="duel-loading-kicker">PVPSTRIKE</span>}
            <h1>{mapName}</h1>
            {modeName && <p className="duel-loading-mode">{modeName}</p>}
          </div>
        </div>
        <div className="duel-loading-status">
          {showStep ? (
            // (Keyed by the words: each step fades in as the last one is replaced.)
            <span role="status" key={label} className="duel-loading-step">
              {label}
            </span>
          ) : (
            <span role="status" className={modeName ? "sr-only" : undefined}>
              {label}
            </span>
          )}
          <span>{percent}%</span>
        </div>
        <div
          className="duel-loading-track"
          role="progressbar"
          aria-label="Arena preparation"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${label} — ${percent}%`}
        >
          <div style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
        {error && (
          <p className="duel-loading-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
