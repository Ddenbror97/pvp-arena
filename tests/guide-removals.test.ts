import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDES, CLUSTER_GROUPS } from "@/content/guides";
import { BROWSER_ROYALE_PLAY_GUIDES } from "@/content/guides/browser-royale-play-guides";
import { FPS_PLAN_REUSE } from "@/content/guides/fps-topics";
import { pruneGuideAssets } from "../scripts/emit-guide-assets";
import removals from "../docs/seo/review-removals-2026-11-15.json";
import removals2 from "../docs/seo/review-removals-2026-11-18.json";
import removals3 from "../docs/seo/relevance-removals-2026-11-29.json";
import removals4 from "../docs/seo/slot-removals-2026-11-29.json";
import { GONE_GUIDES, GONE_TOPICS, MOVED_GUIDES, retiredGuideResponse } from "@/lib/guides/retired";
import { publishedTopics } from "@/lib/guides/catalog";

/** Removed since by the relevance pass (2026-11-29): no longer expected to be published. */
const later = new Set<string>([...removals3.removed, ...removals4.removed]);

describe("retired review articles", () => {
  it("removes the agreed reviews without removing the retained selection or leaving references", () => {
    expect(removals.removed).toHaveLength(163);
    expect(removals.retained).toHaveLength(40);
    const published = new Set(GUIDES.map((guide) => guide.slug));
    const references = JSON.stringify([GUIDES, CLUSTER_GROUPS, FPS_PLAN_REUSE]);
    for (const slug of removals.removed) {
      expect(published.has(slug), slug).toBe(false);
      expect(references, slug).not.toContain(slug);
    }
    for (const slug of removals.retained)
      if (!removals2.removed.includes(slug) && !later.has(slug))
        expect(published.has(slug), slug).toBe(true);
    for (const groups of Object.values(CLUSTER_GROUPS))
      for (const group of groups) expect(group.slugs.length, group.name).toBeGreaterThan(0);
  });

  it("removes retired static bodies during a rebuild while preserving current bodies and other files", () => {
    const directory = mkdtempSync(resolve(tmpdir(), "guide-prune-"));
    try {
      writeFileSync(resolve(directory, "bitz-casino-review.json"), '{"old":true}');
      writeFileSync(resolve(directory, "avia-games-review.json"), '{"current":true}');
      writeFileSync(resolve(directory, "README.md"), "not a generated article");
      pruneGuideAssets(directory, ["avia-games-review"]);
      expect(readdirSync(directory).sort()).toEqual(["README.md", "avia-games-review.json"]);
      expect(readFileSync(resolve(directory, "avia-games-review.json"), "utf8")).toBe(
        '{"current":true}',
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("removes the second review batch and answers every retired URL with a 301 or a 410", () => {
    expect(removals2.removed).toHaveLength(22);
    const published = new Set(GUIDES.map((guide) => guide.slug));
    const references = JSON.stringify([GUIDES, CLUSTER_GROUPS, FPS_PLAN_REUSE]);
    for (const slug of removals2.removed) {
      expect(published.has(slug), slug).toBe(false);
      expect(references, slug).not.toContain(`"${slug}"`);
      expect(references, slug).not.toContain(`/guides/${slug})`);
    }
    for (const slug of removals2.retained)
      if (!later.has(slug)) expect(published.has(slug), slug).toBe(true);
    for (const [from, to] of Object.entries(MOVED_GUIDES)) {
      expect(published.has(from), from).toBe(false);
      expect(published.has(to), `${from} -> ${to}`).toBe(true);
      const res = retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/${from}`))!;
      expect(res.status).toBe(301);
      expect(res.headers.get("location")).toBe(`https://pvpspinarena.com/guides/${to}`);
    }
    for (const slug of [...removals.removed, ...removals2.removed]) {
      const res = retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/${slug}`))!;
      expect([301, 410], slug).toContain(res.status);
      if (res.status === 410) expect(GONE_GUIDES.has(slug)).toBe(true);
    }
    expect(retiredGuideResponse(new URL("https://pvpspinarena.com/guides/house-edge"))).toBeNull();
    expect(
      retiredGuideResponse(new URL("https://pvpspinarena.com/guides/topics/poker")),
    ).toBeNull();
  });

  it("removes the guides about products the site does not offer, with every link to them", () => {
    expect(removals3.removed).toHaveLength(461);
    expect(removals4.guidesBefore).toBe(removals3.guidesAfter);
    // What the last removal pass left, and the guides published since (the three Browser Royale
    // play guides, 2026-12-04): nothing else has gone or come back.
    expect(GUIDES).toHaveLength(removals4.guidesAfter + BROWSER_ROYALE_PLAY_GUIDES.length);
    const published = new Set(GUIDES.map((guide) => guide.slug));
    // Every place a guide names another: related lists, topic groups, the FPS plan, and links
    // in the text (a section id may share a removed guide's name; that is not a reference).
    const named = new Set<string>([
      ...GUIDES.flatMap((guide) => guide.related),
      ...Object.values(CLUSTER_GROUPS).flatMap((groups) => groups.flatMap((g) => g.slugs)),
    ]);
    const plan = JSON.stringify(FPS_PLAN_REUSE);
    const linked = new Set<string>();
    for (const m of JSON.stringify(GUIDES).matchAll(/\/guides\/([a-z0-9-]+)[)#]/g))
      linked.add(m[1]!);
    for (const slug of removals3.removed) {
      expect(published.has(slug), slug).toBe(false);
      expect(named.has(slug), `${slug} is still in a related list or a topic group`).toBe(false);
      expect(linked.has(slug), `${slug} is still linked from a guide's text`).toBe(false);
      expect(plan.includes(`"${slug}"`), `${slug} is still in the FPS plan`).toBe(false);
      const res = retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/${slug}`))!;
      expect(res.status, slug).toBe(410);
    }
    // A move whose destination was removed answers 410 itself, not a redirect to a 410.
    for (const from of [
      "offshore-sportsbook",
      "bubble-craps",
      "four-card-keno",
      "beginners-luck",
    ]) {
      expect(from in MOVED_GUIDES, from).toBe(false);
      expect(
        retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/${from}`))!.status,
        from,
      ).toBe(410);
    }
    for (const to of Object.values(MOVED_GUIDES)) expect(published.has(to), to).toBe(true);
    // The pages moved to another topic are still published, and no group is left empty.
    for (const slugs of Object.values(removals3.reclustered))
      for (const slug of slugs) expect(published.has(slug), slug).toBe(true);
    for (const groups of Object.values(CLUSTER_GROUPS))
      for (const group of groups) expect(group.slugs.length, group.name).toBeGreaterThan(0);
  });

  it("answers the emptied topic pages with 410 and links to none of them", () => {
    const topics = new Set(publishedTopics().map((t) => t.slug));
    const text = JSON.stringify(GUIDES);
    for (const slug of removals3.topicsRemoved) {
      expect(GONE_TOPICS.has(slug)).toBe(true);
      expect(topics.has(slug), slug).toBe(false);
      expect(text.includes(`/guides/topics/${slug})`), `${slug} topic is still linked`).toBe(false);
      expect(
        retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/topics/${slug}`))!.status,
        slug,
      ).toBe(410);
    }
    for (const t of topics)
      expect(
        retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/topics/${t}`)),
        t,
      ).toBeNull();
  });

  it("lists only published guides and topics in llms.txt", () => {
    const llms = readFileSync(resolve("public/llms.txt"), "utf8");
    const topics = new Set(publishedTopics().map((t) => t.slug));
    const published = new Set(GUIDES.map((g) => g.slug));
    const listed = [...llms.matchAll(/pvpspinarena\.com\/guides\/(topics\/)?([a-z0-9-]+)/g)];
    expect(listed.length).toBeGreaterThan(0);
    for (const [, topic, slug] of listed)
      expect((topic ? topics : published).has(slug), `${topic ?? ""}${slug}`).toBe(true);
    for (const t of topics) expect(llms.includes(`/guides/topics/${t})`), t).toBe(true);
  });

  it("removes the ten short guides about slot features the site does not have", () => {
    expect(removals4.removed).toHaveLength(10);
    const published = new Set(GUIDES.map((guide) => guide.slug));
    const named = new Set<string>([
      ...GUIDES.flatMap((guide) => guide.related),
      ...Object.values(CLUSTER_GROUPS).flatMap((groups) => groups.flatMap((g) => g.slugs)),
    ]);
    const text = JSON.stringify(GUIDES);
    for (const slug of removals4.removed) {
      expect(published.has(slug), slug).toBe(false);
      expect(named.has(slug), slug).toBe(false);
      expect(text.includes(`/guides/${slug})`), `${slug} is still linked`).toBe(false);
      expect(GONE_GUIDES.has(slug), slug).toBe(true);
      expect(retiredGuideResponse(new URL(`https://pvpspinarena.com/guides/${slug}`))!.status).toBe(
        410,
      );
    }
  });
});
