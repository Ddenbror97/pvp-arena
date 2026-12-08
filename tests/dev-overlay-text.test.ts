import { describe, expect, it } from "vitest";
import { DevOverlay, smoothness } from "@/lib/fps/br/dev-overlay";

// Owner, 2026-12-07: the F3 window in plain words, not abbreviations.
describe("F3 performance window", () => {
  it("labels every line in plain words", () => {
    const parent = { appendChild: () => {} } as unknown as HTMLElement;
    const g = globalThis as { document?: unknown };
    const had = g.document;
    g.document = { createElement: () => ({ style: {}, remove() {} }) };
    try {
      const o = new DevOverlay(parent, false);
      for (let i = 0; i < 100; i++)
        o.frame({
          frameMs: i === 50 ? 40 : 10,
          simMs: 0.2,
          gpuMs: 9.6,
          calls: 280,
          triangles: 1.6e6,
          entities: 24,
          pixelRatio: 1.25,
          rows: [["Mouse", "84 Hz, on screen 12 ms after you move"]],
        });
      const text = o.text();
      for (const want of [
        "Frame rate",
        "Slowest 1%",
        "Hitches       1 frame over 33 ms",
        "Graphics card 9.6 ms per frame (the limit)",
        "Game logic    0.2 ms per frame",
        "Scene         280 draw calls, 1.6 M triangles",
        "Players drawn 24",
        "Resolution    125 % of the window",
        "Mouse         84 Hz, on screen 12 ms after you move",
      ])
        expect(text).toContain(want);
      for (const jargon of ["p95", "p99", "tris", "sim ", "rtt", "cosmetic", ">33"])
        expect(text).not.toContain(jargon);
    } finally {
      g.document = had;
    }
  });
  it("says how it feels from the slowest frames", () => {
    expect(smoothness(60)).toBe("smooth");
    expect(smoothness(40)).toBe("some stutter");
    expect(smoothness(20)).toBe("choppy");
  });
});
