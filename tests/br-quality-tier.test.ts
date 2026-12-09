import { afterEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import {
  chooseBrTier,
  BALANCED_CAP,
  LOW_CAP,
  PROBE_BALANCED_MS,
  PROBE_LOW_MS,
  recordBrSession,
  tierFromGpuName,
  STANDARD_CAP,
  dedicatedGpu,
  gpuFellBackFrom,
  gpuLabel,
  integratedGpu,
  tierPixelRatio,
} from "../src/lib/fps/br/quality-tier";
import {
  setTextureQuality,
  worldAnisotropy,
  worldTextureScale,
  worldTextureSize,
} from "../src/lib/fps/br/texture-quality";

const renderer = (max: number) =>
  ({ capabilities: { getMaxAnisotropy: () => max } }) as unknown as THREE.WebGLRenderer;
const now = Date.UTC(2026, 10, 9);
const base = { override: null, learnt: null, gpu: "", probeMs: null, now };

describe("BR hardware tier (2026-11-09: a 2015 laptop should play)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setTextureQuality(renderer(16));
  });

  it("names integrated and old mobile GPUs low, modern ones standard", () => {
    for (const gpu of [
      "ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) Iris(R) Plus Graphics 640 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (AMD, AMD Radeon(TM) R5 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (AMD, AMD Radeon(TM) Vega 3 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      // Intel UHD without a model number (the owner's laptop's 0x46A3): low since 2026-11-24
      // (the performance audit: balanced missed 30 fps there on the GPU alone).
      "ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce 940MX Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce GT 730 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce MX150 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "Mali-G72",
      "Adreno (TM) 630",
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
    ])
      expect(tierFromGpuName(gpu), gpu).toBe("low");
    // Integrated graphics fast enough for anti-aliasing at 900p.
    for (const gpu of [
      "ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ])
      expect(tierFromGpuName(gpu), gpu).toBe("balanced");
    for (const gpu of [
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 2050 (0x000025AD) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce GTX 970 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Apple, Apple M1 Pro, OpenGL 4.1)",
    ])
      expect(tierFromGpuName(gpu), gpu).toBe("standard");
    // Names that say nothing are left to the probe.
    expect(tierFromGpuName("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)")).toBeNull();
    expect(tierFromGpuName("")).toBeNull();
  });

  it("decides by override, then a recent slow session, then the name, then the probe", () => {
    const hd = "Intel(R) HD Graphics 520",
      rtx = "NVIDIA GeForce RTX 2050";
    expect(chooseBrTier({ ...base, gpu: hd, override: "standard" })).toEqual({
      tier: "standard",
      reason: "override",
    });
    expect(chooseBrTier({ ...base, gpu: rtx, override: "low" }).tier).toBe("low");
    expect(chooseBrTier({ ...base, gpu: rtx, override: "ultra" }).reason).toBe("gpu name");
    // A slow standard session demotes a GPU the name does not vouch for, for two weeks; a GPU
    // known to be fast is never demoted (a slow session there was not the GPU).
    const learnt = { tier: "low" as const, at: now - 3 * 86_400_000 };
    const plain = "AMD Radeon(TM) Graphics";
    expect(chooseBrTier({ ...base, gpu: plain, learnt })).toEqual({
      tier: "low",
      reason: "slow last session",
    });
    expect(chooseBrTier({ ...base, gpu: rtx, learnt })).toEqual({
      tier: "standard",
      reason: "gpu name",
    });
    expect(
      chooseBrTier({ ...base, gpu: plain, learnt: { tier: "low", at: now - 15 * 86_400_000 } })
        .tier,
    ).toBe("standard");
    expect(chooseBrTier({ ...base, gpu: hd }).tier).toBe("low");
    // Unknown name: the fill-rate probe decides; nothing known at all: standard.
    const unknown = "AMD Radeon(TM) Graphics";
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs: PROBE_LOW_MS + 1 }).tier).toBe("low");
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs: PROBE_LOW_MS - 1 }).tier).toBe(
      "balanced",
    );
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs: PROBE_BALANCED_MS - 1 }).tier).toBe(
      "standard",
    );
    // A slow session only ever lowers the tier, one step at a time.
    const vega = "AMD Radeon(TM) Vega 8 Graphics";
    expect(chooseBrTier({ ...base, gpu: vega }).tier).toBe("balanced");
    expect(chooseBrTier({ ...base, gpu: vega, learnt: { tier: "low", at: now } }).tier).toBe("low");
    // Intel UHD (no model number) starts low; a learnt tier never raises it.
    const uhd = "Intel(R) UHD Graphics";
    expect(chooseBrTier({ ...base, gpu: uhd })).toEqual({ tier: "low", reason: "gpu name" });
    expect(chooseBrTier({ ...base, gpu: uhd, learnt: { tier: "balanced", at: now } }).tier).toBe(
      "low",
    );
    expect(chooseBrTier({ ...base, gpu: hd, learnt: { tier: "balanced", at: now } }).tier).toBe(
      "low",
    );
    expect(chooseBrTier({ ...base, gpu: hd, override: "balanced" }).tier).toBe("balanced");
    expect(chooseBrTier(base)).toEqual({ tier: "standard", reason: "default" });
  });

  it("draws 1080p in full on the standard tier and caps the low tier at 720p", () => {
    // A 1080p screen at 100 % and at 125 % Windows scaling: every device pixel.
    expect(tierPixelRatio("standard", 1920, 1080, 1, 1)).toBe(1);
    const scaled = tierPixelRatio("standard", 1536, 864, 1.25, 1);
    expect(scaled).toBe(1.25);
    // 1440p: about 1080p's worth of pixels; the budget's scale applies on top.
    const qhd = tierPixelRatio("standard", 2560, 1440, 1, 1);
    expect(2560 * 1440 * qhd * qhd).toBeCloseTo(STANDARD_CAP.pixels, -2);
    expect(tierPixelRatio("standard", 1920, 1080, 1, 0.8)).toBeCloseTo(0.8);
    const low = tierPixelRatio("low", 1920, 1080, 1.25, 1);
    expect(1920 * 1080 * low * low).toBeLessThanOrEqual(LOW_CAP.pixels + 1);
    // A small window is not scaled up, and the budget's scale still applies.
    expect(tierPixelRatio("low", 800, 450, 2, 1)).toBe(1);
    expect(tierPixelRatio("low", 800, 450, 2, 0.7)).toBeCloseTo(0.7);
  });

  it("halves world textures and limits anisotropy on the low tier only", () => {
    setTextureQuality(renderer(16));
    expect(worldTextureScale()).toBe(1);
    expect(worldAnisotropy()).toBe(16);
    expect(worldTextureSize(1024, 1024)).toEqual([1024, 1024]);
    setTextureQuality(renderer(16), "low");
    expect(worldAnisotropy()).toBe(4);
    expect(worldTextureSize(1024, 1024)).toEqual([512, 512]);
    expect(worldTextureSize(4096, 1264)).toEqual([2048, 632]);
    // Small textures stay: halving them saves little and blurs a lot.
    expect(worldTextureSize(256, 128)).toEqual([256, 128]);
  });

  it("remembers a standard session that sat at the budget's floor, and nothing else", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    recordBrSession("standard", 5, 600); // a few slow seconds
    recordBrSession("standard", 40, 50); // too short a session to judge
    recordBrSession("low", 300, 600); // already low
    expect(store.size).toBe(0);
    recordBrSession("standard", 200, 600);
    expect(JSON.parse(store.get("br-tier-learnt-v2")!).tier).toBe("balanced");
    recordBrSession("balanced", 200, 600);
    expect(JSON.parse(store.get("br-tier-learnt-v2")!).tier).toBe("low");
  });

  it("gives the balanced tier anti-aliasing's 900p budget and memory-dependent textures", () => {
    const r = tierPixelRatio("balanced", 1920, 1080, 1, 1);
    expect(1920 * 1080 * r * r).toBeCloseTo(BALANCED_CAP.pixels, -2);
    expect(r).toBeGreaterThan(tierPixelRatio("low", 1920, 1080, 1, 1));
    vi.stubGlobal("navigator", { deviceMemory: 8 });
    setTextureQuality(renderer(16), "balanced");
    expect(worldTextureScale()).toBe(1);
    expect(worldAnisotropy()).toBe(8);
    vi.stubGlobal("navigator", { deviceMemory: 4 });
    setTextureQuality(renderer(16), "balanced");
    expect(worldTextureScale()).toBe(0.5);
  });

  it("names the GPU for the settings and knows integrated graphics", () => {
    const uhd = "ANGLE (Intel, Intel(R) UHD Graphics (0x00009A60) Direct3D11 vs_5_0 ps_5_0, D3D11)";
    const rtx =
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 2050 (0x000025AD) Direct3D11 vs_5_0 ps_5_0, D3D11)";
    expect(gpuLabel(uhd)).toBe("Intel(R) UHD Graphics");
    expect(gpuLabel(rtx)).toBe("NVIDIA GeForce RTX 2050");
    expect(gpuLabel("Apple M2")).toBe("Apple M2");
    expect(integratedGpu(uhd)).toBe(true);
    expect(integratedGpu("AMD Radeon(TM) Vega 8 Graphics")).toBe(true);
    expect(integratedGpu(rtx)).toBe(false);
    expect(integratedGpu("AMD Radeon RX 6600")).toBe(false);
    expect(integratedGpu("Intel(R) Arc(TM) A750 Graphics")).toBe(false);
  });

  it("remembers the dedicated card and says when the browser has stopped using it", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const uhd = "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A7A8) Direct3D11 vs_5_0 ps_5_0, D3D11)";
    const rtx2050 =
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 2050 (0x000025AD) Direct3D11 vs_5_0 ps_5_0, D3D11)";
    const software =
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";
    expect(dedicatedGpu(gpuLabel(rtx2050))).toBe(true);
    expect(dedicatedGpu(gpuLabel(uhd))).toBe(false);
    expect(dedicatedGpu(gpuLabel(software))).toBe(false);
    // Never on a dedicated card: nothing to say.
    expect(gpuFellBackFrom(uhd)).toBeNull();
    // On the card: remembered, nothing to say.
    expect(gpuFellBackFrom(rtx2050)).toBeNull();
    // After the browser's graphics crashed (owner, 2026-11-15): built-in or software drawing.
    expect(gpuFellBackFrom(uhd)).toBe(gpuLabel(rtx2050));
    expect(gpuFellBackFrom(software)).toBe(gpuLabel(rtx2050));
    // Back on the card after the browser restarted.
    expect(gpuFellBackFrom(rtx2050)).toBeNull();
    // A browser that hides its GPU says nothing either way.
    expect(gpuFellBackFrom("")).toBeNull();
  });
});

describe("graphics presets (owner, 2026-12-09: Auto + Low/Medium/High)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const memoryStore = () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    return store;
  };
  const rtx = "ANGLE (NVIDIA, NVIDIA GeForce RTX 2050 (0x25A9) Direct3D11 vs_5_0 ps_5_0, D3D11)";
  const unknown = "ANGLE (Vendor, Mystery GPU 9000 Direct3D11)";
  const uhd = "ANGLE (Intel, Intel(R) UHD Graphics (0x46A3) Direct3D11 vs_5_0 ps_5_0, D3D11)";
  const vega = "ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0)";

  it("names the tiers Low, Medium and High", async () => {
    const { tierLabel } = await import("../src/lib/fps/br/quality-tier");
    expect(["low", "balanced", "standard"].map((t) => tierLabel(t as "low"))).toEqual([
      "Low",
      "Medium",
      "High",
    ]);
  });

  it("keeps the player's choice until Auto is picked again, from the next match", async () => {
    const store = memoryStore();
    vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
    // No WebGL here: the name is empty and Auto is High by default.
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    const q = await import("../src/lib/fps/br/quality-tier");
    expect(q.readBrGraphicsChoice()).toBe("auto");
    expect(q.detectBrTier()).toMatchObject({ tier: "standard", choice: "auto" });
    q.setBrGraphicsChoice("low");
    expect(store.get("br-graphics")).toBe("low");
    // The match being played keeps what it started with…
    expect(q.detectBrTier().tier).toBe("standard");
    // …the next one takes the choice, and still knows what Auto would pick.
    q.refreshBrTier();
    const info = q.detectBrTier();
    expect(info).toMatchObject({ tier: "low", reason: "override", choice: "low" });
    expect(info.auto).toEqual({ tier: "standard", reason: "default" });
    // Picking Low never thins the grass below what Auto would draw.
    expect(q.fairGrassTier(info)).toBe("standard");
    q.setBrGraphicsChoice("auto");
    expect(store.has("br-graphics")).toBe(false);
    q.refreshBrTier();
    expect(q.detectBrTier()).toMatchObject({ tier: "standard", choice: "auto" });
    store.set("br-graphics", "ultra");
    expect(q.readBrGraphicsChoice()).toBe("auto");
  });

  it("weighs the speed test by the screen: a small laptop screen needs half the GPU", () => {
    const probeMs = PROBE_BALANCED_MS + 2; // Medium at 1080p
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs, screenPixels: 1920 * 1080 }).tier).toBe(
      "balanced",
    );
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs, screenPixels: 1366 * 768 }).tier).toBe(
      "standard",
    );
    // A 1440p screen draws at most the High pixel budget: the same as 1080p.
    expect(chooseBrTier({ ...base, gpu: unknown, probeMs, screenPixels: 2560 * 1440 }).tier).toBe(
      "balanced",
    );
  });

  it("limits Auto by the computer's memory and processor, never a GPU named fast", () => {
    expect(chooseBrTier({ ...base, memoryGb: 2 })).toEqual({ tier: "low", reason: "memory" });
    expect(chooseBrTier({ ...base, memoryGb: 4 })).toEqual({ tier: "balanced", reason: "memory" });
    expect(chooseBrTier({ ...base, threads: 2 })).toEqual({
      tier: "balanced",
      reason: "processor",
    });
    expect(chooseBrTier({ ...base, memoryGb: 8, threads: 8 }).tier).toBe("standard");
    expect(chooseBrTier({ ...base, gpu: rtx, memoryGb: 2, threads: 2 }).tier).toBe("standard");
    // Already low by name: stays low, for its own reason.
    expect(chooseBrTier({ ...base, gpu: uhd, memoryGb: 2 })).toEqual({
      tier: "low",
      reason: "gpu name",
    });
  });

  it("raises a probed tier, or a GPU named Medium, after matches with room to spare", () => {
    const at = now - 86_400_000;
    const promoted = (gpu: string, tier: "balanced" | "standard") => ({
      tier,
      gpu: gpuLabel(gpu),
      at,
    });
    const slow = { ...base, gpu: unknown, probeMs: PROBE_LOW_MS + 1 };
    expect(chooseBrTier(slow).tier).toBe("low");
    expect(chooseBrTier({ ...slow, promoted: promoted(unknown, "balanced") })).toEqual({
      tier: "balanced",
      reason: "fast last sessions",
    });
    // Another GPU's record (the browser fell back to the built-in chip) does not count.
    expect(chooseBrTier({ ...slow, promoted: promoted(rtx, "balanced") }).tier).toBe("low");
    // A demotion within its 14 days wins: no going back and forth.
    expect(
      chooseBrTier({
        ...slow,
        promoted: promoted(unknown, "balanced"),
        learnt: { tier: "low", at: now - 3 * 86_400_000 },
      }).tier,
    ).toBe("low");
    // A GPU named low (Intel UHD: measured, it needs Low) is never raised.
    expect(chooseBrTier({ ...base, gpu: uhd, promoted: promoted(uhd, "balanced") }).tier).toBe(
      "low",
    );
    // Vega 8, Medium by name, can earn High.
    expect(chooseBrTier({ ...base, gpu: vega, promoted: promoted(vega, "standard") }).tier).toBe(
      "standard",
    );
  });

  it("records a raise only for long, smooth sessions, and drops it on a slow one", () => {
    const store = memoryStore();
    const gpu = unknown;
    recordBrSession("low", 0, 300, 200, gpu); // 67 % roomy: not enough
    recordBrSession("low", 0, 90, 90, gpu); // too short
    recordBrSession("low", 2, 300, 290, gpu); // touched the floor
    recordBrSession("low", 0, 300, 290, ""); // no GPU timer, no name
    recordBrSession("standard", 0, 600, 600, gpu); // nothing above High
    expect(store.size).toBe(0);
    recordBrSession("low", 0, 300, 290, gpu);
    expect(JSON.parse(store.get("br-tier-promoted")!)).toMatchObject({
      tier: "balanced",
      gpu: gpuLabel(gpu),
    });
    // A slow session afterwards: lowered, and the raise is gone.
    recordBrSession("balanced", 200, 600, 0, gpu);
    expect(store.has("br-tier-promoted")).toBe(false);
    expect(JSON.parse(store.get("br-tier-learnt-v2")!).tier).toBe("low");
    // And within the 14 days nothing raises it again.
    recordBrSession("low", 0, 300, 290, gpu);
    expect(store.has("br-tier-promoted")).toBe(false);
  });
});
