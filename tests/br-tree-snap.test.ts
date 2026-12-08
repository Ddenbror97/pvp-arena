import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fadeEnd,
  fadeShare,
  TREE_SNAP,
  VEGETATION_VIEW,
  type TreeFade,
} from "@/lib/fps/br/vegetation-renderer";

/**
 * Through a scope the trees change form at one distance, with no cross-fade (owner, 2026-12-08:
 * "scoping in on this tree model looks weird, like a fishing net").
 */
const { detailDistance: D, nearDistance: N, fade } = VEGETATION_VIEW;
const mid = (d: number) => d * (1 + fade / 2);
const FADES: Record<"detail" | "light" | "far", TreeFade> = {
  detail: { in: null, out: [mid(D), fadeEnd(D)] },
  light: { in: [D, mid(D)], out: [mid(N), fadeEnd(N)] },
  far: { in: [N, mid(N)], out: null },
};
const drawn = (f: TreeFade, d: number, snap: number) => {
  const [a, b] = fadeShare(f, d, snap);
  return Math.max(0, b - a);
};

describe("tree forms through a scope", () => {
  it("draws one form of a tree, whole, at every distance: never two dithered", () => {
    for (let d = 1; d < 300; d += 0.05) {
      const shares = Object.values(FADES).map((f) => drawn(f, d, 1));
      // Each form all or nothing (but within a centimetre of a switch).
      const partial = shares.filter((s) => s > 1e-6 && s < 1 - 1e-6);
      const atSwitch = [mid(D), mid(N)].some((m) => Math.abs(d - m) < 0.011);
      if (!atSwitch) {
        expect(partial, `${d}`).toEqual([]);
        expect(
          shares.filter((s) => s === 1),
          `${d}`,
        ).toHaveLength(1);
      }
    }
  });

  it("switches where the farther form was whole and the nearer one began to go", () => {
    expect(drawn(FADES.detail, mid(D) - 0.02, 1)).toBe(1);
    expect(drawn(FADES.light, mid(D) - 0.02, 1)).toBe(0);
    expect(drawn(FADES.detail, mid(D) + 0.02, 1)).toBe(0);
    expect(drawn(FADES.light, mid(D) + 0.02, 1)).toBe(1);
    expect(drawn(FADES.light, mid(N) - 0.02, 1)).toBe(1);
    expect(drawn(FADES.far, mid(N) + 0.02, 1)).toBe(1);
    expect(drawn(FADES.light, mid(N) + 0.02, 1)).toBe(0);
  });

  it("cross-fades as before without a scope", () => {
    const d = (N + mid(N)) / 2;
    expect(drawn(FADES.far, d, 0)).toBeCloseTo(0.5, 6);
    expect(drawn(FADES.light, d, 0)).toBe(1);
  });

  it("runs the same sums in the shader, the switch set by the arena each frame", () => {
    expect(TREE_SNAP.value).toBe(0);
    const src = readFileSync("src/lib/fps/br/vegetation-renderer.ts", "utf8");
    expect(src).toContain('shader.uniforms["uTreeSnap"] = TREE_SNAP;');
    expect(src).toContain("uniform float uTreeSnap;");
    const arena = readFileSync("src/lib/fps/br/br-arena.ts", "utf8");
    expect(arena).toContain("TREE_SNAP.value = 0;");
    expect(arena).toContain("TREE_SNAP.value = scopeUp ? 1 : 0;");
  });
});
