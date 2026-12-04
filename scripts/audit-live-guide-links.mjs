// Crawl the published sitemap, then check every distinct first-party link in its HTML.
// Usage: node scripts/audit-live-guide-links.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const origin = "https://pvpspinarena.com";
const response = await fetch(`${origin}/sitemap.xml`);
if (!response.ok) throw new Error(`Sitemap: ${response.status}`);
const sitemap = await response.text();
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((m) => m[1].replaceAll("&amp;", "&"))
  .filter((url) => url.startsWith(origin));
const sources = new Map();
const pageErrors = [];

async function pool(items, work, size = 6) {
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

await pool(pages, async (page) => {
  try {
    const res = await fetch(page, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      pageErrors.push({ page, status: res.status });
      return;
    }
    const html = await res.text();
    for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
      const href = m[1].replaceAll("&amp;", "&");
      if (/^(?:#|mailto:|tel:|javascript:)/i.test(href)) continue;
      const url = new URL(href, page);
      if (url.origin !== origin) continue;
      url.hash = "";
      const dest = url.toString();
      const from = sources.get(dest) ?? new Set();
      from.add(page);
      sources.set(dest, from);
    }
  } catch (e) {
    pageErrors.push({ page, error: String(e) });
  }
});

const targets = [...sources.keys()];
const bad = [];
const redirects = [];
await pool(targets, async (target) => {
  try {
    const res = await fetch(target, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    const item = { target, status: res.status, from: [...sources.get(target)] };
    if (res.status >= 400) bad.push(item);
    else if (res.status >= 300) redirects.push({ ...item, location: res.headers.get("location") });
  } catch (e) {
    bad.push({ target, error: String(e), from: [...sources.get(target)] });
  }
});

const report = { pages: pages.length, targets: targets.length, pageErrors, bad, redirects };
mkdirSync(".wrangler/guide-audit", { recursive: true });
writeFileSync(".wrangler/guide-audit/live-links.json", JSON.stringify(report, null, 2));
console.log(
  `${pages.length} sitemap pages; ${targets.length} internal targets; ${pageErrors.length} page errors; ${bad.length} bad targets; ${redirects.length} redirects`,
);
for (const item of [...pageErrors, ...bad, ...redirects]) console.log(JSON.stringify(item));
if (pageErrors.length || bad.length || redirects.length) process.exitCode = 1;
