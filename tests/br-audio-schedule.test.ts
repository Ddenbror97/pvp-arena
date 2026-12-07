import { afterEach, describe, expect, it, vi } from "vitest";
import { createAircraftAudio, type AircraftSound } from "@/lib/fps/br/aircraft-audio";
import { placeParam } from "@/lib/fps/br/audio-schedule";
import { createBrAudio } from "@/lib/fps/br/br-audio";

afterEach(() => vi.unstubAllGlobals());

/**
 * An AudioParam's schedule as Chromium keeps it (audio_param_handler.cc InsertEvent, read at
 * Chrome 158, the owner's): setting `.value` is an event at the context's clock; putting an
 * event in first drops those the clock has passed; no event takes the place of another at its
 * own time; and the new one is held against every earlier event, back to the first that is
 * before it. `read` counts the events looked at: what the main thread pays.
 *
 * So while the clock runs a schedule stays short by itself, and while it stands still (a
 * suspended context: a page that has had no click or key yet) every write is kept and each
 * new one looks at all of them.
 */
class ScheduledParam {
  events: number[] = [];
  read = 0;
  calls = 0;
  private held = 0;
  constructor(private readonly clock: () => number) {}
  get value() {
    return this.held;
  }
  set value(v: number) {
    this.held = v;
    this.put(this.clock());
  }
  setTargetAtTime = (_v: number, t: number) => void this.put(t);
  setValueAtTime = (_v: number, t: number) => void this.put(t);
  cancelScheduledValues = (t: number) => {
    this.calls++;
    this.events = this.events.filter((e) => e < t);
  };
  private put(t: number) {
    this.calls++;
    const now = this.clock();
    // Passed: every event whose next one is already behind the clock (one is always left).
    let passed = 0;
    for (let i = 0; i + 1 < this.events.length; i++) {
      this.read++;
      if (this.events[i + 1]! >= now) break;
      passed++;
    }
    this.events.splice(0, passed);
    // Held against the earlier ones, from the last back to the first before it.
    let at = this.events.length;
    for (let i = this.events.length - 1; i >= 0; i--) {
      this.read++;
      if (this.events[i]! < t) break;
      if (this.events[i]! > t) at = i;
    }
    this.events.splice(at, 0, t);
  }
}

describe("parameters written every frame keep a short schedule (audio-schedule.ts)", () => {
  it("a plain write a frame is what grows while the context's clock stands still", () => {
    // A suspended context: its clock is where it stopped (here, never started).
    const p = new ScheduledParam(() => 0);
    for (let frame = 0; frame < 1000; frame++) p.value = frame;
    expect(p.events).toHaveLength(1000);
    // Each write looked at every write before it: 0 + 1 + … + 999 at the least.
    expect(p.read).toBeGreaterThanOrEqual((999 * 1000) / 2);
  });

  it("and does not while it runs: the browser drops what the clock has passed", () => {
    let now = 0;
    const p = new ScheduledParam(() => now);
    for (let frame = 0; frame < 1000; frame++) {
      now = frame / 144;
      p.value = frame;
    }
    expect(p.events.length).toBeLessThanOrEqual(2);
    expect(p.read).toBeLessThan(3 * 1000);
  });

  it("placeParam leaves one event however long it is written for, the clock standing", () => {
    const p = new ScheduledParam(() => 0);
    const last = new Float64Array(1).fill(NaN);
    for (let frame = 0; frame < 1000; frame++) {
      placeParam(p as unknown as AudioParam, last, 0, frame * 0.25);
    }
    expect(p.events).toHaveLength(1);
    expect(p.read).toBe(0);
    expect(p.value).toBe(999 * 0.25);
  });

  it("and writes nothing at all while the value stands", () => {
    const p = new ScheduledParam(() => 1);
    const last = new Float64Array(2).fill(NaN);
    placeParam(p as unknown as AudioParam, last, 1, 7);
    const calls = p.calls;
    for (let frame = 0; frame < 100; frame++) placeParam(p as unknown as AudioParam, last, 1, 7);
    expect(p.calls).toBe(calls);
    // (Each parameter has its own slot: the same value in another is still written.)
    const q = new ScheduledParam(() => 1);
    placeParam(q as unknown as AudioParam, last, 0, 7);
    expect(q.value).toBe(7);
  });
});

describe("the aircraft's sound out of hearing", () => {
  const rig = () => {
    let now = 10;
    const params: ScheduledParam[] = [];
    const parameter = () => {
      const p = new ScheduledParam(() => now);
      params.push(p);
      return p;
    };
    const node = () => ({ connect: (n: unknown) => n, disconnect: vi.fn() });
    const gains: Array<{ gain: ScheduledParam }> = [];
    const context = {
      state: "running",
      get currentTime() {
        return now;
      },
      createGain: () => {
        const g = { ...node(), gain: parameter() };
        gains.push(g);
        return g;
      },
      createBiquadFilter: () => ({ ...node(), frequency: parameter() }),
      createPanner: () => ({
        ...node(),
        positionX: parameter(),
        positionY: parameter(),
        positionZ: parameter(),
      }),
      createBufferSource: () => ({
        ...node(),
        buffer: null,
        playbackRate: parameter(),
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        start: vi.fn(),
        stop: vi.fn(),
      }),
    };
    const audio = createAircraftAudio(
      context as unknown as AudioContext,
      {} as AudioNode,
      () => ({}) as AudioBuffer,
    );
    return {
      audio,
      params,
      // (createAircraftAudio makes its master gain first, then the bus.)
      bus: () => gains[1]!.gain,
      tick: (frame: number) => void (now = 10 + frame / 144),
    };
  };
  const here = { x: 0, y: 0, z: 0, yaw: 0 };
  const parked: AircraftSound = {
    x: 20,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    engine: "off",
    startAt: 0,
    rpm: 0,
    grounded: true,
    destroyed: false,
  };

  it("fades its bus once, not every frame of a match with no aircraft near", () => {
    const { audio, bus, params, tick } = rig();
    // (What making the voice's nodes set: the master's level, the cabin's filter.)
    const made = params.reduce((n, p) => n + p.calls, 0);
    // Twenty seconds at 144 frames a second, no aircraft anywhere.
    for (let frame = 0; frame < 2880; frame++) {
      tick(frame);
      audio.update(null, false, here, 100_000 + frame * 7, 1000 + frame * 7);
    }
    expect(bus().calls).toBe(1);
    // Nothing else is asked of any parameter either.
    expect(params.reduce((n, p) => n + p.calls, 0)).toBe(made + 1);
  });

  it("fades it again each time an aircraft goes out of hearing", () => {
    const { audio, bus, tick } = rig();
    let frame = 0;
    const run = (a: AircraftSound | null, frames: number) => {
      for (let k = 0; k < frames; k++, frame++) {
        tick(frame);
        audio.update(a, false, here, 100_000 + frame * 7, 1000 + frame * 7);
      }
    };
    run(null, 200);
    expect(bus().calls).toBe(1);
    // In hearing: its level is asked for each frame, as it is heard.
    run(parked, 10);
    expect(bus().calls).toBe(1 + 10);
    run(null, 300);
    expect(bus().calls).toBe(1 + 10 + 1);
  });
});

describe("the listener's place, sent every frame", () => {
  it("holds nine events after a minute of turning and walking with the clock standing", () => {
    // (The page of somebody who has not clicked yet: the context is suspended at its start.)
    const now = 0;
    const listener = Object.fromEntries(
      [
        "positionX",
        "positionY",
        "positionZ",
        "forwardX",
        "forwardY",
        "forwardZ",
        "upX",
        "upY",
        "upZ",
      ].map((k) => [k, new ScheduledParam(() => now)]),
    ) as Record<string, ScheduledParam>;
    const param = () => new ScheduledParam(() => now);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, arrayBuffer: async () => new ArrayBuffer(1) })),
    );
    vi.stubGlobal(
      "AudioContext",
      class {
        sampleRate = 48000;
        state = "running";
        destination = {};
        listener = listener;
        get currentTime() {
          return now;
        }
        close = vi.fn();
        decodeAudioData = async () => ({
          sampleRate: 48000,
          getChannelData: () => new Float32Array(32),
        });
        createBuffer = (_channels: number, length: number) => ({
          copyToChannel: vi.fn(),
          getChannelData: () => new Float32Array(length),
        });
        createGain = () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() });
        createDynamicsCompressor = () => ({
          threshold: param(),
          ratio: param(),
          knee: param(),
          attack: param(),
          release: param(),
          connect: vi.fn(),
        });
      },
    );
    const audio = createBrAudio("https://example.test/");
    audio.unlock();
    // A minute at 144 frames a second: walking north-east, turning, looking up and down.
    for (let frame = 0; frame < 8640; frame++) {
      const yaw = frame * 0.01,
        pitch = 0.4 * Math.sin(frame * 0.02);
      audio.setListener(
        frame * 0.03,
        1.6,
        -frame * 0.02,
        yaw,
        -Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        -Math.cos(yaw) * Math.cos(pitch),
      );
    }
    const all = Object.values(listener);
    expect(all.map((p) => p.events.length)).toEqual(all.map(() => 1));
    expect(all.reduce((n, p) => n + p.read, 0)).toBe(0);
    // Where the camera is, as last sent.
    expect(listener["positionX"]!.value).toBeCloseTo(8639 * 0.03, 6);
    // Standing still, looking one way: nothing is sent.
    const calls = all.reduce((n, p) => n + p.calls, 0);
    for (let k = 0; k < 500; k++) audio.setListener(1, 1.6, 2, 0.5);
    const moved = all.reduce((n, p) => n + p.calls, 0) - calls;
    for (let k = 0; k < 500; k++) audio.setListener(1, 1.6, 2, 0.5);
    expect(all.reduce((n, p) => n + p.calls, 0) - calls).toBe(moved);
    audio.dispose();
  });
});
