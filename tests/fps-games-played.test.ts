import { afterEach, describe, expect, it, vi } from "vitest";
import { duelOutcome, GamesPlayed } from "../workers/fps/games-played";

/** The rooms' games-played log (workers/fps/games-played.ts, migration 20261214230000). */
const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service" };
const noSleep = () => Promise.resolve();
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

function fakeFetch(statuses: number[] = []) {
  const bodies: { p_rows: Record<string, unknown>[] }[] = [];
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response(null, { status: statuses.shift() ?? 204 });
  });
  vi.stubGlobal("fetch", fn);
  return { fn, bodies };
}

afterEach(() => vi.unstubAllGlobals());

describe("GamesPlayed", () => {
  it("reports the start, later joiners and the first end, each with the whole game", async () => {
    const { bodies } = fakeFetch();
    const g = new GamesPlayed("bomb", noSleep);
    g.begin("room#a", "room", true, [U1], 1000);
    await g.flush(env);
    g.join(U1); // A reconnect: nothing new to send.
    await g.flush(env);
    g.join(U2);
    await g.flush(env);
    g.end("abandoned", "abandoned", 5000);
    g.end("completed", "completed", 6000); // Ignored: the first end stands.
    await g.flush(env);
    expect(bodies).toHaveLength(3);
    expect(bodies[0]!.p_rows).toEqual([
      { mode: "bomb", game: "room#a", room: "room", practice: true, startedAt: 1000, humans: [U1] },
    ]);
    expect(bodies[1]!.p_rows[0]!.humans).toEqual([U1, U2]);
    expect(bodies[2]!.p_rows[0]).toMatchObject({
      humans: [U1, U2],
      outcome: "abandoned",
      reason: "abandoned",
      endedAt: 5000,
    });
    expect(g.game).toBeNull();
    expect(g.unsent()).toEqual([]);
  });

  it("keeps a failed report and sends it with the next change, after bounded retries", async () => {
    const { fn, bodies } = fakeFetch([500, 500, 500]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const g = new GamesPlayed("br", noSleep);
    g.begin("m1", "m1", true, [U1], 1000);
    await g.flush(env);
    expect(fn).toHaveBeenCalledTimes(3); // One try and two retries, then it waits.
    expect(warn).toHaveBeenCalledOnce();
    expect(g.unsent()).toHaveLength(1);
    g.end("completed", "completed", 9000);
    await g.flush(env);
    expect(g.unsent()).toEqual([]);
    expect(bodies.at(-1)!.p_rows).toEqual([
      expect.objectContaining({ game: "m1", startedAt: 1000, outcome: "completed" }),
    ]);
    warn.mockRestore();
  });

  it("a new game while one is open ends that one; a resumed game only adds players", async () => {
    const { bodies } = fakeFetch();
    const g = new GamesPlayed("duel", noSleep);
    g.begin("m1", "m1", false, [U1], 1000);
    g.begin("m1", "m1", false, [U1, U2], 2000);
    g.begin("m2", "m2", false, [U2], 3000);
    await g.flush(env);
    const rows = bodies.flatMap((b) => b.p_rows);
    expect(rows.find((r) => r.game === "m1")).toMatchObject({
      startedAt: 1000,
      humans: [U1, U2],
      outcome: "abandoned",
      reason: "replaced",
    });
    expect(rows.find((r) => r.game === "m2")).toMatchObject({ humans: [U2] });
    expect(g.game).toBe("m2");
  });

  it("does nothing without a database or for ids the database refuses", async () => {
    const { fn } = fakeFetch();
    const g = new GamesPlayed("duel", noSleep);
    g.begin("bad id", "r", true, [U1]);
    expect(g.game).toBeNull();
    g.begin("ok", "r", true, [U1]);
    await g.flush({});
    expect(fn).not.toHaveBeenCalled();
    expect(g.unsent()).toHaveLength(1);
  });
});

describe("duelOutcome", () => {
  it("finished only when the rounds decided it", () => {
    expect(duelOutcome("completed", "ROUNDS")).toBe("completed");
    expect(duelOutcome("cancelled", "INCONCLUSIVE")).toBe("completed");
    expect(duelOutcome("completed", "DISCONNECT")).toBe("abandoned");
    expect(duelOutcome("cancelled", "BOTH_DISCONNECTED")).toBe("abandoned");
    expect(duelOutcome("cancelled", "SERVER_RESTART")).toBe("cancelled");
    expect(duelOutcome("cancelled", "MATCH_TIMEOUT")).toBe("cancelled");
    expect(duelOutcome("cancelled", "RUNTIME_ERROR")).toBe("cancelled");
  });
});
