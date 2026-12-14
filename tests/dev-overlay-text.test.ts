import { describe, expect, it } from "vitest";
import { DevOverlay, fpsColor } from "@/lib/fps/br/dev-overlay";
import { DEFAULT_BR_SETTINGS, rebind } from "@/lib/fps/br/br-settings";

// Owner, 2026-12-14: the F3 window shows only the frame rate, as bare text at the top of the
// screen; green at 100 FPS and up, yellow under 100, red under 50.
describe("FPS window", () => {
  const withDom = (run: (o: DevOverlay) => void) => {
    const parent = { appendChild: () => {} } as unknown as HTMLElement;
    const g = globalThis as { document?: unknown };
    const had = g.document;
    g.document = { createElement: () => ({ style: {}, remove() {} }) };
    try {
      run(new DevOverlay(parent, true));
    } finally {
      g.document = had;
    }
  };
  it("shows the frame rate alone", () =>
    withDom((o) => {
      for (let i = 0; i < 200; i++) o.frame({ frameMs: 1000 / 144 }, i * 7);
      expect(o.text()).toBe("144 FPS");
    }));
  it("counts the last second, so a drop shows at once", () =>
    withDom((o) => {
      for (let i = 0; i < 200; i++) o.frame({ frameMs: 1000 / 144 }, i * 7);
      for (let i = 0; i < 50; i++) o.frame({ frameMs: 25 }, 2000 + i * 25);
      o.frame({ frameMs: 25 }, 4000);
      expect(o.text()).toBe("40 FPS");
      expect(o.element.style.color).toBe(fpsColor(40));
    }));
  it("is green from 100, yellow from 50, red below", () => {
    expect(fpsColor(100)).toBe(fpsColor(240));
    expect(fpsColor(99)).toBe(fpsColor(50));
    expect(fpsColor(49)).toBe(fpsColor(10));
    expect(new Set([fpsColor(144), fpsColor(75), fpsColor(30)]).size).toBe(3);
  });
  it("is on F3 in the battle royale until rebound", () => {
    expect(DEFAULT_BR_SETTINGS.binds.fps).toBe("F3");
    expect(rebind(DEFAULT_BR_SETTINGS.binds, "fps", "KeyP").fps).toBe("KeyP");
  });
});
