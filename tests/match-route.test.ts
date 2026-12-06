import { describe, expect, it } from "vitest";
import { isMatchPath } from "@/lib/match-route";

describe("isMatchPath (background polls pause in a match)", () => {
  it("is true on the match pages", () => {
    for (const p of ["/fps/abc-123", "/fps/abc-123/", "/fps-br", "/fps-br/", "/fps-bomb"])
      expect(isMatchPath(p), p).toBe(true);
  });
  it("is false on the lobby and other pages", () => {
    for (const p of ["/", "/fps", "/fps/", "/fps-lobby", "/store", "/fps/abc/stats", "/pool"])
      expect(isMatchPath(p), p).toBe(false);
  });
});
