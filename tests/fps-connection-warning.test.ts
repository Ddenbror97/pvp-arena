import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionWatch, NET_CHECK_MS } from "../src/lib/fps/network";
import { openMatchSocket } from "../src/lib/fps/match-socket";

/**
 * "Unstable connection" (owner, 2026-12-09): game data reaching the page late, in bursts,
 * while the page itself ran on time. A busy or hidden page is never the network.
 */
describe("connection watch", () => {
  /** Frames every `every` ms and on-time checks between `from` and `to`. */
  function play(w: ConnectionWatch, from: number, to: number, every = 66) {
    let shown = false;
    for (let t = from; t < to; t += 2) {
      if ((t - from) % every === 0) w.frame(t);
      if ((t - from) % NET_CHECK_MS === 0) shown = w.check(t, true);
    }
    return shown;
  }

  it("stays quiet while snapshots arrive steadily", () => {
    const w = new ConnectionWatch();
    expect(play(w, 0, 60_000)).toBe(false);
  });

  it("warns after two late bursts in 20 s, and clears 10 s after the last", () => {
    const w = new ConnectionWatch();
    play(w, 0, 5_000);
    // 600 ms with nothing while the page checked on time, then the frames at once.
    for (let t = 5_000; t <= 5_600; t += NET_CHECK_MS) expect(w.check(t, true)).toBe(false);
    w.frame(5_600);
    expect(w.check(5_600, true)).toBe(false); // one hiccup is not enough
    play(w, 5_600, 9_000);
    for (let t = 9_000; t <= 9_600; t += NET_CHECK_MS) w.check(t, true);
    w.frame(9_600);
    expect(w.check(9_600, true)).toBe(true);
    expect(play(w, 9_600, 19_000)).toBe(true);
    expect(play(w, 19_600, 25_000)).toBe(false);
  });

  it("warns at once for a stall of a second or more, and while nothing arrives", () => {
    const w = new ConnectionWatch();
    play(w, 0, 3_000);
    let during = false;
    for (let t = 3_000; t <= 4_800; t += NET_CHECK_MS) during = w.check(t, true);
    expect(during).toBe(true); // 1.8 s with nothing: shown while it lasts
    w.frame(4_800);
    expect(w.check(4_800, true)).toBe(true);
  });

  it("does not blame the network for a busy page or a hidden tab", () => {
    const w = new ConnectionWatch();
    play(w, 0, 3_000);
    // A 900 ms long frame: the page's own check ran late, the frames waited for it.
    w.check(3_900, true);
    w.frame(3_900);
    expect(w.check(3_901, true)).toBe(false);
    // The same order the other way round (the frames' task ran before the check's).
    play(w, 3_902, 6_000);
    w.frame(6_900);
    expect(w.check(6_900, true)).toBe(false);
    play(w, 6_902, 9_000);
    // A background tab: no warning, and nothing counted when it comes back.
    for (let t = 9_000; t < 15_000; t += 1000) expect(w.check(t, false)).toBe(false);
    w.frame(15_000);
    expect(w.check(15_000, true)).toBe(false);
    expect(play(w, 15_000, 20_000)).toBe(false);
  });

  it("does not count a new socket's first frame as a gap", () => {
    const w = new ConnectionWatch();
    play(w, 0, 2_000);
    for (let t = 2_000; t < 5_000; t += NET_CHECK_MS) w.check(t, true);
    w.restart();
    w.frame(5_000);
    expect(play(w, 5_000, 20_000)).toBe(false);
  });
});

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send() {}
  close() {
    this.readyState = 3;
  }
}

describe("match socket warning", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    FakeSocket.all = [];
    vi.stubGlobal("WebSocket", FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("tells the mode when game data turns bursty, and stops with the socket", async () => {
    const said: boolean[] = [];
    openMatchSocket<{ url: string }>({
      ref: { current: null },
      connecting: () => {},
      admit: async () => ({ url: "wss://room.test/socket" }),
      address: (t) => t.url,
      maxFrame: 1000,
      frame: () => {},
      closed: () => 60_000,
      admitFailed: () => null,
      unstable: (on) => void said.push(on),
    });
    await vi.advanceTimersByTimeAsync(0);
    const ws = FakeSocket.all[0]!;
    ws.readyState = 1;
    ws.onopen!();
    const snapshot = () => ws.onmessage!({ data: JSON.stringify({ v: 1, type: "br-snapshot" }) });
    for (let i = 0; i < 60; i++) {
      snapshot();
      await vi.advanceTimersByTimeAsync(66);
    }
    expect(said).toEqual([]);
    // Two 700 ms silences, each ended by a burst: the network.
    for (let k = 0; k < 2; k++) {
      await vi.advanceTimersByTimeAsync(700);
      for (let i = 0; i < 10; i++) snapshot();
      await vi.advanceTimersByTimeAsync(NET_CHECK_MS);
    }
    expect(said).toEqual([true]);
    ws.readyState = 3;
    ws.onclose!({ code: 1006, reason: "" });
    expect(said).toEqual([true, false]);
  });
});
