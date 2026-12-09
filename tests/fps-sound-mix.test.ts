import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SOUND_MIX,
  SOUND_GROUPS,
  SOUND_SLIDERS,
  readStrikeSettings,
} from "../src/lib/fps/settings";
import { combatSoundGroup } from "../src/lib/fps/audio";
import { brSoundGroup, createBrAudio } from "../src/lib/fps/br/br-audio";
import { VEHICLE_SAMPLES } from "../src/lib/fps/br/vehicle-audio";
import { AIRCRAFT_SAMPLES } from "../src/lib/fps/br/aircraft-audio";

/**
 * Esc → Audio (owner, 2026-12-09: "more sound settings … make sure each game have correct sound
 * setting since the 3 games is slightly different"): a level per kind of sound, each mode
 * listing the kinds it plays, and each engine putting every sound on its kind's level.
 */
describe("sound levels", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads each level from storage, clamped, the default where missing", () => {
    const store = new Map([
      ["strike-settings", JSON.stringify({ volume: 0.5, mix: { weapons: 0.4, ambience: 7 } })],
    ]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null });
    const s = readStrikeSettings();
    expect(s.volume).toBe(0.5);
    expect(s.mix).toEqual({ ...DEFAULT_SOUND_MIX, weapons: 0.4, ambience: 1 });
    store.set("strike-settings", "{}");
    expect(readStrikeSettings().mix).toEqual(DEFAULT_SOUND_MIX);
  });

  it("lists only the kinds of sound each mode plays", () => {
    const groups = (mode: keyof typeof SOUND_SLIDERS) => SOUND_SLIDERS[mode].map((s) => s.group);
    expect(groups("duel")).toEqual(["weapons", "footsteps", "feedback"]);
    expect(groups("bomb")).toEqual(["weapons", "footsteps", "feedback", "objective", "voice"]);
    expect(groups("br")).toEqual(["weapons", "footsteps", "feedback", "vehicles", "ambience"]);
    for (const mode of ["duel", "bomb", "br"] as const) {
      expect(new Set(groups(mode)).size).toBe(groups(mode).length);
      for (const s of SOUND_SLIDERS[mode]) {
        expect(SOUND_GROUPS).toContain(s.group);
        expect(s.label.length).toBeGreaterThan(3);
        expect(s.detail.length).toBeGreaterThan(10);
      }
    }
  });

  it("puts every 1v1 and Defuse the Bomb sound on its level", () => {
    expect(combatSoundGroup("rifleA")).toBe("weapons");
    expect(combatSoundGroup("awpReloadEmpty")).toBe("weapons");
    expect(combatSoundGroup("knifeSlash")).toBe("weapons");
    expect(combatSoundGroup("casing")).toBe("weapons");
    expect(combatSoundGroup("step2-metal")).toBe("footsteps");
    expect(combatSoundGroup("hitMarker")).toBe("feedback");
    expect(combatSoundGroup("shotAt")).toBe("feedback");
    expect(combatSoundGroup("hurt-head-1")).toBe("feedback");
    expect(combatSoundGroup("elimination")).toBe("feedback");
    expect(combatSoundGroup("beep")).toBe("objective");
    expect(combatSoundGroup("c4KeyRecorded2")).toBe("objective");
    expect(combatSoundGroup("c4Explosion")).toBe("objective");
    expect(combatSoundGroup("explosion")).toBe("objective");
    expect(combatSoundGroup("voiceBombPlanted")).toBe("voice");
    expect(combatSoundGroup("voiceTPlanting")).toBe("voice");
  });

  it("puts every battle royale sound on its level", () => {
    for (const key of ["ak47", "m4-s", "reload-awp-empty", "bolt", "boom", "knifeStab"])
      expect(brSoundGroup(key)).toBe("weapons");
    for (const key of ["step1-grass", "ladderSteps", "crawl", "door", "glass", "swim", "pk-shake"])
      expect(brSoundGroup(key)).toBe("footsteps");
    for (const key of ["hitMarker", "shotAt", "pickup", "tabletLoot"])
      expect(brSoundGroup(key)).toBe("feedback");
    for (const key of ["airplane", "captain", "parachute", "wind"])
      expect(brSoundGroup(key)).toBe("vehicles");
    for (const key of [...Object.keys(VEHICLE_SAMPLES), ...Object.keys(AIRCRAFT_SAMPLES)])
      expect(brSoundGroup(key)).toBe("vehicles");
    for (const key of ["forest", "snow", "jungle", "waves", "seagulls", "mine", "mine-drip2"])
      expect(brSoundGroup(key)).toBe("ambience");
  });
});

type Node = { kind: string; out: Node[]; gain?: { value: number } };
function fakeContext() {
  const made: Node[] = [];
  const param = (value = 0) => ({
    value,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = (kind: string, extra: Record<string, unknown> = {}): Node => {
    const n = {
      kind,
      out: [] as Node[],
      disconnect: vi.fn(),
      connect(to: Node) {
        n.out.push(to);
        return to;
      },
      ...extra,
    };
    made.push(n);
    return n;
  };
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
    ].map((k) => [k, param()]),
  );
  const ctx = {
    currentTime: 10,
    sampleRate: 48000,
    state: "running",
    destination: { kind: "destination", out: [] },
    listener,
    close: vi.fn(),
    resume: vi.fn(),
    decodeAudioData: async () => ({
      sampleRate: 48000,
      duration: 2,
      length: 96000,
      getChannelData: () => new Float32Array(64),
    }),
    createBuffer: (_c: number, length: number) => ({
      duration: 1,
      length,
      copyToChannel: vi.fn(),
      getChannelData: () => new Float32Array(length),
    }),
    createGain: () => node("gain", { gain: param(1) }),
    createDynamicsCompressor: () =>
      node("compressor", { threshold: param(), ratio: param(), knee: param() }),
    createBiquadFilter: () => node("filter", { type: "", frequency: param(20000), Q: param() }),
    createPanner: () =>
      node("panner", {
        positionX: param(),
        positionY: param(),
        positionZ: param(),
      }),
    createConvolver: () => node("convolver", { buffer: null, normalize: true }),
    createOscillator: () =>
      node("osc", { frequency: param(), type: "", start: vi.fn(), stop: vi.fn() }),
    createBufferSource: () =>
      node("source", {
        buffer: null,
        loop: false,
        playbackRate: param(1),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      }),
  };
  return { ctx, made };
}

describe("battle royale engine levels", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function brAudio() {
    const fake = fakeContext();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })),
    );
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor() {
          return fake.ctx;
        }
      },
    );
    const audio = createBrAudio("https://example.test/");
    audio.unlock();
    await audio.prepare();
    audio.setListener(0, 1.6, 0, 0);
    return { audio, ...fake };
  }

  it("plays each kind through its own level, which the setting sets", async () => {
    const { audio, made } = await brAudio();
    const master = made.find((n) => n.kind === "gain")!;
    // The seven levels, each straight into the master (made first; the mine's reverberation
    // return goes into the master too, after them).
    const levels = made
      .filter((n) => n.kind === "gain" && n.out[0] === master)
      .slice(0, SOUND_GROUPS.length);
    expect(levels).toHaveLength(SOUND_GROUPS.length);
    audio.setMix({ ...DEFAULT_SOUND_MIX, footsteps: 0.3, weapons: 0.8 });
    expect(levels.map((n) => n.gain!.value).sort()).toEqual([0.3, 0.8, 1, 1, 1, 1, 1]);
    const footsteps = levels.find((n) => n.gain!.value === 0.3)!;
    const weapons = levels.find((n) => n.gain!.value === 0.8)!;
    const before = made.length;
    audio.step("concrete", [3, 0, 0], "run");
    const step = made.slice(before).find((n) => n.kind === "panner")!;
    expect(step.out).toContain(footsteps);
    const beforeShot = made.length;
    audio.shot("ak47", false, [20, 1, 0], 200);
    const shot = made.slice(beforeShot).find((n) => n.kind === "panner")!;
    expect(shot.out).toContain(weapons);
  });

  it("follows the site's mute and the master volume", async () => {
    const { audio, made } = await brAudio();
    const master = made.find((n) => n.kind === "gain")!;
    audio.setVolume(0.5);
    expect(master.gain!.value).toBeCloseTo(0.3);
    audio.setMuted(true);
    expect(master.gain!.value).toBe(0);
    audio.setVolume(1);
    expect(master.gain!.value).toBe(0);
    audio.setMuted(false);
    expect(master.gain!.value).toBeCloseTo(0.6);
  });
});
