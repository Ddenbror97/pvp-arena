import { expect, it, vi } from "vitest";
import { createAircraftAudio, outsideLevel, type AircraftSound } from "@/lib/fps/br/aircraft-audio";

it("keeps the takeoff recording running in flight, without adding a driving loop", () => {
  const parameter = () => ({ value: 0, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() });
  const node = () => ({ connect: (n: unknown) => n, disconnect: vi.fn() });
  const sources: Array<ReturnType<typeof source>> = [];
  const source = () => ({
    ...node(),
    buffer: null,
    playbackRate: parameter(),
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    start: vi.fn(),
    stop: vi.fn(),
  });
  const context = {
    state: "running",
    currentTime: 10,
    createGain: () => ({ ...node(), gain: parameter() }),
    createBiquadFilter: () => ({ ...node(), frequency: parameter() }),
    createPanner: () => ({
      ...node(),
      positionX: parameter(),
      positionY: parameter(),
      positionZ: parameter(),
    }),
    createBufferSource: () => {
      const s = source();
      sources.push(s);
      return s;
    },
  };
  const buffer = vi.fn((key: string) => {
    void key;
    return {} as AudioBuffer;
  });
  const audio = createAircraftAudio(context as unknown as AudioContext, {} as AudioNode, buffer);
  const a: AircraftSound = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: -30,
    engine: "running",
    startAt: 0,
    rpm: 1,
    grounded: true,
    destroyed: false,
  };
  audio.update(a, true, { x: 0, y: 0, z: 0, yaw: 0 }, 100_000, 1000);
  a.grounded = false;
  a.y = 200;
  for (let i = 0; i < 60; i++)
    audio.update(a, true, { x: 0, y: 200, z: 0, yaw: 0 }, 101_000 + i * 100, 2000 + i * 100);
  // A missing snapshot, or a suspended browser tab, must not restart the engine.
  audio.update(null, true, { x: 0, y: 200, z: 0, yaw: 0 }, 108000, 8100);
  audio.update(a, true, { x: 0, y: 200, z: 0, yaw: 0 }, 108100, 8200);
  context.state = "suspended";
  audio.update(a, true, { x: 0, y: 200, z: 0, yaw: 0 }, 109000, 9100);
  context.state = "running";
  audio.update(a, true, { x: 0, y: 200, z: 0, yaw: 0 }, 110000, 10100);
  expect(buffer.mock.calls.map((c) => c[0])).toEqual(["planeRoll"]);
  expect(sources).toHaveLength(1);
  expect(sources[0]!.loop).toBe(true);
  expect(sources[0]!.loopEnd).toBe(7.65);
  expect(sources[0]!.start).toHaveBeenCalledOnce();
  expect(sources[0]!.stop).not.toHaveBeenCalled();
  audio.dispose();
  expect(sources[0]!.stop).toHaveBeenCalledOnce();
});

it("is loud near the aircraft and falls away with the distance outside", () => {
  // Overhead louder than the old linear law's full level; a fifth at 100 m, a twentieth at 400 m.
  expect(outsideLevel(10)).toBeGreaterThan(1);
  expect(outsideLevel(100) / outsideLevel(10)).toBeLessThan(0.3);
  expect(outsideLevel(400) / outsideLevel(10)).toBeLessThan(0.07);
  expect(outsideLevel(1000)).toBeGreaterThan(0.01);
  for (let d = 30; d < 1400; d += 50) expect(outsideLevel(d + 50)).toBeLessThan(outsideLevel(d));
});
