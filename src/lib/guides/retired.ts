import removed20261115 from "../../../docs/seo/review-removals-2026-11-15.json";
import removed20261118 from "../../../docs/seo/review-removals-2026-11-18.json";
import removed20261129 from "../../../docs/seo/relevance-removals-2026-11-29.json";
import removedSlots20261129 from "../../../docs/seo/slot-removals-2026-11-29.json";

/**
 * Guide URLs that no longer exist, answered before the app renders.
 *
 * MOVED: a retired slug whose topic lives on under another guide (301). Only a page that
 * answers the same question goes here; an unrelated target reads to Google as a soft 404.
 * GONE: deleted on purpose with no equivalent (410, so it leaves the index sooner than a 404).
 */
const MOVES: Record<string, string> = {
  "best-crypto-wallet-for-gambling-2026": "best-crypto-wallet-for-gambling",
  // Old slugs Search Console still showed impressions for on 2026-11-18.
  "beginners-luck": "gambling-superstitions",
  "blinds-and-antes-poker": "texas-holdem-rules",
  "bubble-craps": "online-craps",
  "cash-app-casino": "cash-app-bitcoin",
  "csgo-crash": "crash-gambling",
  "four-card-keno": "video-keno",
  "is-stake-legal-in-us": "crypto-casino-usa",
  "offshore-sportsbook": "sports-betting-legal-states",
  "penny-slots-las-vegas": "penny-slots-online",
  "skinport-review": "csfloat-vs-skinport",
  "crypto-wallet-for-gambling": "best-crypto-wallet-for-gambling",
  "8-ball-pool-real-money": "8-ball-pool-for-money",
  ...removed20261118.redirects,
};

/**
 * 2026-11-29: guides about products the site does not offer were removed (owner: "dont set no
 * index prefer that we remove them"). A move whose destination went with them is no longer a
 * move: the old URL is gone too, instead of redirecting to a 410.
 */
const REMOVED_20261129: ReadonlySet<string> = new Set([
  ...removed20261129.removed,
  ...removedSlots20261129.removed,
]);
export const MOVED_GUIDES: Record<string, string> = Object.fromEntries(
  Object.entries(MOVES).filter(([, to]) => !REMOVED_20261129.has(to)),
);
const MOVES_WITHOUT_A_DESTINATION = Object.entries(MOVES)
  .filter(([, to]) => REMOVED_20261129.has(to))
  .map(([from]) => from);

/** Topic pages whose guides were all removed or moved to another topic on 2026-11-29. */
export const GONE_TOPICS: ReadonlySet<string> = new Set(removed20261129.topicsRemoved);

/** Old slugs Search Console still listed that have no equivalent page (2026-11-18). */
const LEGACY_GONE = ["csgo-upgrader"];

export const GONE_GUIDES: ReadonlySet<string> = new Set(
  [
    ...removed20261115.removed,
    ...removed20261118.removed,
    ...removed20261129.removed,
    ...removedSlots20261129.removed,
    ...MOVES_WITHOUT_A_DESTINATION,
    ...LEGACY_GONE,
  ].filter((s) => !(s in MOVED_GUIDES)),
);

/** The response for a retired guide path, or null when the path is not one. */
export function retiredGuideResponse(url: URL): Response | null {
  const topic = /^\/guides\/topics\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (topic) return GONE_TOPICS.has(topic[1]!) ? gone("Topic") : null;
  const m = /^\/guides\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (!m) return null;
  const slug = m[1]!;
  const next = MOVED_GUIDES[slug];
  if (next) {
    const to = new URL(url);
    to.pathname = `/guides/${next}`;
    return new Response(null, { status: 301, headers: { location: to.toString() } });
  }
  return GONE_GUIDES.has(slug) ? gone("Guide") : null;
}

function gone(what: "Guide" | "Topic"): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${what} removed | PVPspinArena</title></head><body><h1>This ${what.toLowerCase()} was removed</h1><p>It is no longer published. <a href="/guides">Browse the guides</a>.</p></body></html>`,
    {
      status: 410,
      headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
    },
  );
}
