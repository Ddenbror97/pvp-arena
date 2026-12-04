# Internal links after guide removals — 4 December 2026

## Scope and result

- Audited all 562 published guide objects and 11 published topic hubs against the current catalog, 659 gone guide slugs and 11 moved guide slugs. The existing guide audit found no broken body, CTA, related, topic or hub links.
- Extended that audit to static guide URLs in 819 application source files and 26 literal links or route parameters. It now reports invalid links with file and line and exits nonzero when an issue is found. No invalid application links were found.
- Crawled all 590 URLs in the production sitemap and checked all 615 distinct first-party destinations in their rendered HTML. There were no page failures, 4xx targets or redirects. The crawl report is written to `.wrangler/guide-audit/live-links.json`.

The live crawl covers public sitemap pages. Authenticated and unlisted pages were checked in source where their guide URLs are literal. Runtime links built from user or server data are outside this static check.

## Contextual links added

Four guides had no incoming link in another article's body, although they were already reachable through topic, related or A–Z navigation. We added links where the reader's task naturally continues:

| From | To | Reason |
| --- | --- | --- |
| Smart contract casinos | Decentralized casino custody | Separates verifiable outcomes from custody and governance. |
| Roulette odds chart | Roulette calculator | Gives worked arithmetic for the wheel types in the chart. |
| 8-ball pool hub | 8 Ball Pool unblocked | Clarifies browser access versus network permission. |
| Battle Royale for money | Browser Royale anti-cheat | Explains current free-match validation without implying that cash BR has launched. |

The other 20 guides with no article-body inbound link remain accessible from the guide hub and related cards. We did not add links on the basis of a quota or loose keyword overlap.

## Repeat checks

Run `npm run check:guides` and `npm run audit:guides` for catalog and source validation. Run `node scripts/audit-live-guide-links.mjs` to crawl production. The live script fails if a sitemap page or first-party target fails or redirects.
