import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The server handler as the site runs it, without the browser transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ handler: (handler: unknown) => handler }),
  useServerFn: (fn: unknown) => fn,
}));
const secret = "server-runtime-secret-".repeat(3);
vi.mock("@/lib/worker-env", () => ({
  workerEnv: (key: string) =>
    key === "FPS_RUNTIME_ORIGIN"
      ? "https://runtime.test"
      : key === "FPS_BR_RUNTIME_ORIGIN"
        ? undefined
        : "server-runtime-secret-".repeat(3),
}));
import { brTakeoff, forgetBrTakeoff } from "../src/lib/fps/br/takeoff.functions";
import { takeoffClock } from "../src/lib/fps/br/use-takeoff";

const read = brTakeoff as unknown as () => Promise<{ takeoffIn: number } | null>;
const answer = (body: unknown, status = 200) =>
  vi.fn().mockImplementation(() => Promise.resolve(Response.json(body, { status })));

beforeEach(() => forgetBrTakeoff());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the site's battle royale take-off line (owner, 2026-12-07)", () => {
  it("asks the match server's lobby with the secret and passes on only the time", async () => {
    const fetch = answer({ next: { takeoffIn: 72_000 } });
    vi.stubGlobal("fetch", fetch);
    const r = await read();
    expect(fetch).toHaveBeenCalledWith(
      "https://runtime.test/internal/br/status",
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
      }),
    );
    expect(r).not.toBeNull();
    expect(Object.keys(r!)).toEqual(["takeoffIn"]);
    expect(r!.takeoffIn).toBeGreaterThan(71_000);
    expect(r!.takeoffIn).toBeLessThanOrEqual(72_000);
  });

  it("shares one answer for five seconds, counting it down meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000_000);
    const fetch = answer({ next: { takeoffIn: 72_000 } });
    vi.stubGlobal("fetch", fetch);
    expect((await read())!.takeoffIn).toBe(72_000);
    vi.setSystemTime(1_004_000);
    expect((await read())!.takeoffIn).toBe(68_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_005_000);
    await read();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shows nothing when no match counts down, the answer is odd, or the server is away", async () => {
    for (const body of [
      { next: null },
      { next: { takeoffIn: -5 } },
      { next: { takeoffIn: 3_600_000 } },
      { next: { takeoffIn: "5000" } },
      { nope: true },
    ]) {
      forgetBrTakeoff();
      vi.stubGlobal("fetch", answer(body));
      expect(await read()).toBeNull();
    }
    forgetBrTakeoff();
    vi.stubGlobal("fetch", answer({ error: "FORBIDDEN" }, 403));
    expect(await read()).toBeNull();
    forgetBrTakeoff();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("unreachable")));
    expect(await read()).toBeNull();
  });

  it("shows the clock as minutes and seconds", () => {
    expect(takeoffClock(72)).toBe("1:12");
    expect(takeoffClock(5)).toBe("0:05");
    expect(takeoffClock(120)).toBe("2:00");
  });
});
