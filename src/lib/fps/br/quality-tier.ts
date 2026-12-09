/**
 * Project Island hardware tier (2026-11-09): so a 2015 laptop can play.
 *
 * The game has one render configuration and an adaptive budget (presentation.ts), but two
 * things cannot adapt after the renderer exists: canvas anti-aliasing (4× MSAA, the largest
 * single cost on integrated graphics) and how much texture memory is uploaded behind the
 * loading screen (about 670 MB at full size). So before the renderer is created the arena asks
 * for a tier:
 *
 *  - "standard": everything as before.
 *  - "balanced" (2026-11-10): for integrated graphics fast enough for it (Ryzen Vega 8 and up;
 *    Intel UHD went back to low on 2026-11-24, see BALANCED_GPU). Anti-aliasing on, a 900p
 *    pixel budget, 8× anisotropy, full-size textures where the machine has the memory; the
 *    shortest view distance to start with.
 *  - "low": no MSAA, a 720p pixel budget, the lite ground shader from the start, half-size
 *    world textures, 4× anisotropy.
 *
 * Nothing that hides or reveals a player differs between tiers (trees, bushes, rocks, buildings
 * and their draw distances are the same for everyone). Ground grass is the one thing a tier
 * draws to a different distance (grass.ts GRASS_RANGE), and it follows the higher of the chosen
 * and the automatic tier (fairGrassTier): picking a lower setting never shows a player more.
 *
 * The player sees the tiers as Low, Medium and High (tierLabel) and chooses in Settings (owner,
 * 2026-12-09: "Auto + manual"): Auto by default; Low, Medium or High is kept ("br-graphics")
 * until the player picks Auto again, and applies from the next match (anti-aliasing and the
 * texture sizes are fixed when the renderer is made). Auto is still worked out with a manual
 * choice, for Settings' recommendation.
 *
 * How Auto chooses, in order:
 *  1. a GPU known by name to be fast (STANDARD_GPU) is standard, whatever a session learnt:
 *     the low tier's blur and missing anti-aliasing are never forced on it;
 *  2. the GPU's name (integrated and old mobile chips), else a 30–100 ms fill-rate probe on
 *     the same GPU (unknown names, cached per GPU), weighed by this screen's size (a laptop's
 *     1366 × 768 is half the pixels of the 1080p the thresholds were measured at);
 *  3. what the last sessions learnt: a session that spent its time at the budget's floor
 *     lowers the tier one step for DEMOTION_DAYS; sessions with room to spare (full resolution,
 *     GPU under ROOMY_GPU_MS, 55 fps or more) raise a probed tier, or the Medium of a GPU named
 *     balanced, one step (never a GPU named low, never within DEMOTION_DAYS of a demotion);
 *  4. the computer's memory and processor (where the browser says): 2 GB or less is low, 4 GB
 *     or two threads at most balanced. Never for a GPU named fast (privacy modes report less).
 *
 * VRAM and the display's refresh rate are not available to a web page: the adaptive budget
 * (render-budget.ts) answers for them while the game runs.
 */
export type BrTier = "standard" | "balanced" | "low";
const RANK: Record<BrTier, number> = { low: 0, balanced: 1, standard: 2 };
/** What the player chose in Settings: Auto, or a tier kept until Auto is picked again. */
export type BrGraphicsChoice = "auto" | BrTier;
export type BrTierInfo = {
  tier: BrTier;
  reason: string;
  gpu: string;
  probeMs: number | null;
  /** The player's choice when this was decided ("auto" by default). */
  choice: BrGraphicsChoice;
  /** What Auto picks for this machine (the tier itself when the choice is Auto). */
  auto: { tier: BrTier; reason: string };
};

/** The names the player sees. */
export const tierLabel = (tier: BrTier) =>
  tier === "low" ? "Low" : tier === "balanced" ? "Medium" : "High";

/** The old menu's choice (2026-11-17: removed; cleared so nobody stays on it). */
const OVERRIDE_KEY = "br-tier";
/** The player's choice since 2026-12-09 (absent: Auto). */
const CHOICE_KEY = "br-graphics";
/** Sessions with room to spare: one step up, for this GPU (by name). */
const PROMOTED_KEY = "br-tier-promoted";
// v2 (2026-11-09): demotions learnt before the budget told GPU load from other slow frames
// are dropped (they left fast machines on the low tier: 720p, no anti-aliasing, for 14 days).
const LEARNT_KEY = "br-tier-learnt-v2";
const PROBE_KEY = "br-tier-probe";
const DEMOTION_DAYS = 14;
/**
 * Probe time (ms) above which a GPU is low. Measured on the owner's laptop (2026-11-09): the
 * GeForce RTX 2050 takes 2.8–3.0 ms (PROBE_REFERENCE_MS); its Intel UHD, which needs the low
 * tier (19–22 ms for the world alone at full size), is 8–10× slower in the game.
 */
export const PROBE_REFERENCE_MS = 3;
export const PROBE_LOW_MS = PROBE_REFERENCE_MS * 4;
export const PROBE_BALANCED_MS = PROBE_REFERENCE_MS * 2;
/** The screen the probe thresholds were measured for (1920 × 1080 at 1×). */
export const PROBE_SCREEN_PIXELS = 1920 * 1080;
/**
 * A session with room to spare: GPU time per frame at full resolution (ms). A step up costs
 * about twice the GPU (Low → Medium: 1.56× the pixels and anti-aliasing), so 7.5 ms still fits
 * a 60 Hz frame after it.
 */
export const ROOMY_GPU_MS = 7.5;

/** Balanced pixel budget: 1600 × 900, never above 1 device pixel per CSS pixel. */
export const BALANCED_CAP = { ratio: 1, pixels: 1_440_000 } as const;

/** Low pixel budget: 1280 × 720, never above 1 device pixel per CSS pixel. */
export const LOW_CAP = { ratio: 1, pixels: 921_600 } as const;

/**
 * GPUs that need the low tier, by the name WebGL reports. Integrated Intel before Xe, AMD's
 * pre-Ryzen and small Vega integrated chips, entry-level and old mobile GeForce, phone GPUs
 * and software renderers.
 */
const LOW_GPU = [
  /intel.*(hd graphics|uhd graphics|iris(?!.*xe)|gma|g4[15]|q4[35]|hd \d{3,4})/i,
  /radeon.*(r[2-7] graphics|hd [2-8]\d{3}|vega [368]\b)|amd.*(stoney|carrizo|kaveri|bristol)/i,
  /geforce.*(gt[ x]? ?[1-7]\d{2}m?\b|[6-9][1-4]0mx?\b|mx ?1[1-5]0|gtx? ?[4-6]\d{2}\b|\b[2-9]\d{2}m\b)/i,
  /adreno|mali|powervr|videocore|apple a\d/i,
  /swiftshader|llvmpipe|software|basic render/i,
];
/** Names that are never low, whatever the list above says (checked first). */
const STANDARD_GPU = [/\barc\b|iris.*xe|\bxe\b/i, /\brtx\b|gtx ?(9[6-9]0|1\d{3})/i, /apple m\d/i];

/**
 * Integrated graphics fast enough for anti-aliasing at 900p (checked before LOW_GPU): Ryzen's
 * Vega 8 and up.
 *
 * Intel "UHD Graphics" with no model number (the Xe-based ones since 2020) was here until the
 * production performance audit (2026-11-24, owner's laptop, UHD 0x46A3, real GPU timer
 * queries): at balanced the island alone took 22–35 ms of GPU per frame in Downtown, the
 * fields, Northstar and Forgotten Ruins, the adaptive resolution then dropped it below 720p,
 * and a fight ran at 21–23 fps; at low the same places took 8–19 ms and the client ran at
 * 39–66 fps. It now starts on the low tier with the older UHD 6xx (LOW_GPU).
 */
const BALANCED_GPU = [/radeon.*vega (8|1[01])\b/i];

export function tierFromGpuName(gpu: string): BrTier | null {
  if (!gpu) return null;
  // "Intel(R) UHD Graphics (0x9A60) Direct3D11" → without the device id and driver suffix.
  const name = gpuLabel(gpu);
  if (STANDARD_GPU.some((r) => r.test(name))) return "standard";
  if (BALANCED_GPU.some((r) => r.test(name))) return "balanced";
  if (LOW_GPU.some((r) => r.test(name))) return "low";
  return null;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const storage = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
const readJson = <T>(store: Store | null, key: string): T | null => {
  try {
    const raw = store?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const isTier = (value: unknown): value is BrTier =>
  value === "low" || value === "balanced" || value === "standard";

/** The probe time as it would be on the 1080p screen the thresholds are for. */
export function probeForScreen(probeMs: number, screenPixels?: number) {
  if (!screenPixels || !Number.isFinite(screenPixels) || screenPixels <= 0) return probeMs;
  const drawn = Math.min(screenPixels, STANDARD_CAP.pixels);
  return probeMs * Math.min(1.5, Math.max(0.5, drawn / PROBE_SCREEN_PIXELS));
}

/**
 * The tier from what is known without touching the GPU (testable): the player's choice, else
 * Auto (see the header).
 */
export function chooseBrTier(input: {
  override: string | null;
  learnt: { tier: BrTier; at: number } | null;
  /** Sessions with room to spare on this GPU (recordBrSession). */
  promoted?: { tier: BrTier; gpu: string; at: number } | null;
  gpu: string;
  probeMs: number | null;
  now: number;
  /** The pixels the game draws at most on this screen (device pixels, capped at 1.5×). */
  screenPixels?: number | undefined;
  /** navigator.deviceMemory (GB, rounded down by the browser), where the browser says. */
  memoryGb?: number | undefined;
  /** navigator.hardwareConcurrency. */
  threads?: number | undefined;
}): { tier: BrTier; reason: string } {
  if (isTier(input.override)) return { tier: input.override, reason: "override" };
  const named = tierFromGpuName(input.gpu);
  if (named === "standard") return { tier: named, reason: "gpu name" };
  const age = input.learnt ? (input.now - input.learnt.at) / 86_400_000 : Infinity;
  const demoted = !!input.learnt && isTier(input.learnt.tier) && age >= 0 && age < DEMOTION_DAYS;
  let choice: { tier: BrTier; reason: string } = named
    ? { tier: named, reason: "gpu name" }
    : input.probeMs !== null
      ? (() => {
          const ms = probeForScreen(input.probeMs, input.screenPixels);
          return {
            tier: ms > PROBE_LOW_MS ? "low" : ms > PROBE_BALANCED_MS ? "balanced" : "standard",
            reason: "probe",
          };
        })()
      : { tier: "standard", reason: "default" };
  // What a slow session learnt lowers the tier, for DEMOTION_DAYS.
  if (demoted && RANK[input.learnt!.tier] < RANK[choice.tier])
    choice = { tier: input.learnt!.tier, reason: "slow last session" };
  // Sessions with room to spare raise a probed tier, or a GPU named balanced, one step (the
  // record holds one step above the tier it was earned on). Never a GPU named low, and never
  // while a demotion stands: no going back and forth.
  const p = input.promoted;
  const raisable =
    choice.reason === "probe" || (named === "balanced" && choice.reason === "gpu name");
  if (
    p &&
    isTier(p.tier) &&
    !demoted &&
    raisable &&
    p.gpu === gpuLabel(input.gpu) &&
    RANK[p.tier] > RANK[choice.tier]
  )
    choice = { tier: p.tier, reason: "fast last sessions" };
  // The computer itself (where the browser says).
  const memory = input.memoryGb;
  const threads = input.threads;
  if (memory !== undefined && Number.isFinite(memory) && memory > 0 && memory <= 2)
    return choice.tier === "low" ? choice : { tier: "low", reason: "memory" };
  if (choice.tier === "standard") {
    if (memory !== undefined && Number.isFinite(memory) && memory > 0 && memory <= 4)
      return { tier: "balanced", reason: "memory" };
    if (threads !== undefined && Number.isFinite(threads) && threads > 0 && threads <= 2)
      return { tier: "balanced", reason: "processor" };
  }
  return choice;
}

/**
 * The tier the ground grass is drawn for (grass.ts GRASS_RANGE): the higher of the chosen and
 * the automatic one, so a lower setting never draws less grass than this machine would by
 * itself (grass can hide a lying player).
 */
export function fairGrassTier(info: Pick<BrTierInfo, "tier" | "auto">): BrTier {
  return RANK[info.auto.tier] > RANK[info.tier] ? info.auto.tier : info.tier;
}

/** Set when the choice changed or a session taught something: the next match decides again. */
let stale = false;
/** The choice where storage is unavailable (private mode), for this page load. */
let memoryChoice: BrGraphicsChoice | null = null;

/** The player's choice (Settings); Auto when none or an unknown value is saved. */
export function readBrGraphicsChoice(): BrGraphicsChoice {
  try {
    const saved = storage()?.getItem(CHOICE_KEY) ?? null;
    if (isTier(saved)) return saved;
  } catch {
    // Unreadable: as without storage.
  }
  return memoryChoice ?? "auto";
}

/**
 * Keeps the player's choice until Auto is picked again. The match being played keeps what it
 * started with; the next one (refreshBrTier) uses the new choice.
 */
export function setBrGraphicsChoice(choice: BrGraphicsChoice) {
  try {
    const store = storage();
    if (choice === "auto") store?.removeItem(CHOICE_KEY);
    else if (isTier(choice)) store?.setItem(CHOICE_KEY, choice);
  } catch {
    // Private mode: kept for this page only.
  }
  memoryChoice = isTier(choice) ? choice : "auto";
  stale = true;
}

/**
 * Fill-rate probe on a throwaway WebGL2 context with the game's power preference (so a hybrid
 * laptop answers with the GPU the game will get): 16 full passes of an 8-fetch shader over
 * 512 × 512, timed to a 1-pixel read. Returns the GPU's name and the time (null: no WebGL2).
 */
export function probeGpu(measure = true): { gpu: string; ms: number | null } {
  let gl: WebGL2RenderingContext | null = null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    gl = canvas.getContext("webgl2", {
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) return { gpu: "", ms: null };
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? "",
    );
    if (!measure) return { gpu, ms: null };
    const compile = (type: number, src: string) => {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(
      program,
      compile(
        gl.VERTEX_SHADER,
        `#version 300 es
        void main() {
          vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
          gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
        }`,
      ),
    );
    gl.attachShader(
      program,
      compile(
        gl.FRAGMENT_SHADER,
        `#version 300 es
        precision highp float;
        uniform sampler2D t;
        uniform float k;
        out vec4 o;
        void main() {
          vec2 uv = gl_FragCoord.xy / 512.0;
          vec3 c = vec3(0.0);
          for (int i = 0; i < 8; i++) {
            float f = float(i) + k;
            c += texture(t, uv * (1.0 + f * 0.37) + vec2(f * 0.13, f * 0.29)).rgb;
          }
          o = vec4(c / 8.0, 1.0);
        }`,
      ),
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return { gpu, ms: null };
    const noise = new Uint8Array(256 * 256 * 4);
    for (let i = 0, s = 12345; i < noise.length; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      noise[i] = s >>> 16;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const target = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 512);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, 512, 512);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const k = gl.getUniformLocation(program, "k");
    const px = new Uint8Array(4);
    const pass = (passes: number) => {
      const t0 = performance.now();
      for (let i = 0; i < passes; i++) {
        gl!.uniform1f(k, i);
        gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      }
      gl!.readPixels(0, 0, 1, 1, gl!.RGBA, gl!.UNSIGNED_BYTE, px);
      return performance.now() - t0;
    };
    pass(2); // compile, upload, power up
    const ms = Math.min(pass(16), pass(16), pass(16));
    return { gpu, ms };
  } catch {
    return { gpu: "", ms: null };
  } finally {
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

let detected: BrTierInfo | null = null;
/**
 * The tier for this machine (see the header), decided once and kept until refreshBrTier.
 * Never throws; "standard" without a browser.
 */
export function detectBrTier(): BrTierInfo {
  if (typeof document === "undefined") {
    const auto = { tier: "standard" as const, reason: "default" };
    return { ...auto, gpu: "", probeMs: null, choice: "auto", auto };
  }
  return (detected ??= detect());
}

/**
 * Before a battle royale match is made (BrMatch): decides again if the player changed the
 * choice or the last session taught something. A match keeps what it started with.
 */
export function refreshBrTier() {
  if (!stale) return;
  stale = false;
  detected = null;
}

/** This screen and computer, as far as the browser tells (chooseBrTier's last inputs). */
function machine() {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const memory = (nav as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory;
  const threads = nav?.hardwareConcurrency;
  let screenPixels: number | undefined;
  try {
    const ratio = Math.min(globalThis.devicePixelRatio || 1, STANDARD_CAP.ratio);
    const s = globalThis.screen;
    if (s && s.width > 0 && s.height > 0) screenPixels = s.width * s.height * ratio * ratio;
  } catch {
    // Unknown screen: the probe as measured.
  }
  return {
    screenPixels,
    memoryGb: typeof memory === "number" ? memory : undefined,
    threads: typeof threads === "number" ? threads : undefined,
  };
}

function detect(): BrTierInfo {
  const store = storage();
  // The old menu's choice (2026-11-17) is cleared; the choice lives in CHOICE_KEY since 2026-12-09.
  try {
    store?.removeItem(OVERRIDE_KEY);
  } catch {
    // Nothing stored.
  }
  const choice = readBrGraphicsChoice();
  const learnt = readJson<{ tier: BrTier; at: number }>(store, LEARNT_KEY);
  const promoted = readJson<{ tier: BrTier; gpu: string; at: number }>(store, PROMOTED_KEY);
  const cached = readJson<{ gpu: string; ms: number }>(store, PROBE_KEY);
  // The name is free; the timed probe runs once per GPU whose name decides nothing.
  let { gpu } = probeGpu(false);
  let probeMs = cached && cached.gpu === gpu ? cached.ms : null;
  if (probeMs === null && gpu !== "" && !tierFromGpuName(gpu)) {
    const probe = probeGpu(true);
    gpu = probe.gpu || gpu;
    probeMs = probe.ms;
    if (probeMs !== null)
      try {
        store?.setItem(PROBE_KEY, JSON.stringify({ gpu, ms: +probeMs.toFixed(2) }));
      } catch {
        // Private mode: probe again next time.
      }
  }
  const now = Date.now();
  const auto = chooseBrTier({ override: null, learnt, promoted, gpu, probeMs, now, ...machine() });
  const picked = choice === "auto" ? auto : { tier: choice, reason: "override" };
  return { ...picked, gpu, probeMs, choice, auto };
}

/**
 * What a session learnt, for the next one (whether the tier was Auto's or the player's: it is
 * what this machine did at that tier). A session that spent `floorSeconds` at the budget's
 * floor (resolution and ground detail already at their minimum, still slow) lowers the tier
 * one step for DEMOTION_DAYS. A session of two minutes or more that never reached the floor
 * and spent 80 % of its time with room to spare (`roomySeconds`: full resolution, the GPU
 * under ROOMY_GPU_MS, 55 fps or more) raises it one step on this GPU (chooseBrTier says where
 * that applies). Anything else records nothing.
 */
export function recordBrSession(
  tier: BrTier,
  floorSeconds: number,
  playedSeconds: number,
  roomySeconds = 0,
  gpu = "",
) {
  const store = storage();
  try {
    if (tier !== "low" && playedSeconds >= 60) {
      if (floorSeconds >= 30 && floorSeconds >= playedSeconds * 0.25) {
        // One step down: standard → balanced → low; a raise earned before no longer stands.
        const next: BrTier = tier === "standard" ? "balanced" : "low";
        store?.setItem(LEARNT_KEY, JSON.stringify({ tier: next, at: Date.now() }));
        store?.removeItem(PROMOTED_KEY);
        stale = true;
        return;
      }
    }
    if (tier === "standard" || playedSeconds < 120 || floorSeconds > 0) return;
    if (roomySeconds < playedSeconds * 0.8 || !gpu) return;
    const learnt = readJson<{ tier: BrTier; at: number }>(store, LEARNT_KEY);
    if (learnt && Date.now() - learnt.at < DEMOTION_DAYS * 86_400_000) return;
    const next: BrTier = tier === "low" ? "balanced" : "standard";
    store?.setItem(
      PROMOTED_KEY,
      JSON.stringify({ tier: next, gpu: gpuLabel(gpu), at: Date.now() }),
    );
    stale = true;
  } catch {
    // Nothing to remember it in.
  }
}

/**
 * Standard pixel budget for the island (owner, 2026-11-09: blurry, cannot see far): a 1080p
 * screen draws every pixel, a 1440p one at 0.75×. The shared cap (presentation.ts RENDER_CAP,
 * 1.5 MP) suits the 1v1/5v5 rooms, where everything is within 40 m; here a player 300 m away
 * is a few pixels tall, and drawing 1080p at 0.85× and stretching it smeared exactly that.
 * Slow GPUs still step down through the render budget.
 */
export const STANDARD_CAP = { ratio: 1.5, pixels: 2_100_000 } as const;

/** The pixel ratio for a tier: the island's standard cap or the low cap, × scale. */
export function tierPixelRatio(
  tier: BrTier,
  width: number,
  height: number,
  deviceRatio: number,
  scale: number,
) {
  const area = Math.max(1, width * height);
  const standard =
    Math.min(deviceRatio, STANDARD_CAP.ratio, Math.sqrt(STANDARD_CAP.pixels / area)) * scale;
  if (tier === "standard") return standard;
  const cap = tier === "balanced" ? BALANCED_CAP : LOW_CAP;
  const low = Math.min(deviceRatio, cap.ratio, Math.sqrt(cap.pixels / area)) * scale;
  return Math.min(standard, low);
}

/** Whether a GPU name is graphics built into the processor (a laptop may have a second GPU). */
export const integratedGpu = (gpu: string) =>
  /intel|radeon.*(graphics|vega)|amd.*(stoney|carrizo|kaveri|bristol)/i.test(gpu) &&
  !STANDARD_GPU.some((r) => r.test(gpu)) &&
  !/radeon.*(rx|pro) ?\d/i.test(gpu);

/** A GPU name for people: "ANGLE (Intel, Intel(R) UHD Graphics (0x9A60) Direct3D11 …)" → "Intel(R) UHD Graphics". */
const DEDICATED_KEY = "br-gpu-dedicated";
/** A dedicated card by name (the built-in chips' names never match). */
export const dedicatedGpu = (gpu: string) =>
  /\brtx\b|\bgtx\b|geforce|quadro|radeon (rx|pro)|\barc\b/i.test(gpu);

/**
 * The dedicated card this browser ran the game on before, when it is not on it now (owner,
 * 2026-11-15: the screen turned white in a match and "my grafics card 2050 is not detected
 * anymore, even after i … hard refreshed"). After a graphics crash a browser restarts its
 * graphics process on the built-in chip or in software, and stays there until the browser
 * itself is restarted: no page reload brings the card back. Remembering the card lets the game
 * say so. Null when the game is on a dedicated card (which is then remembered) or never was.
 */
export function gpuFellBackFrom(gpu: string): string | null {
  const label = gpuLabel(gpu);
  try {
    const store = storage();
    if (dedicatedGpu(label)) {
      store?.setItem(DEDICATED_KEY, label);
      return null;
    }
    const was = store?.getItem(DEDICATED_KEY) ?? null;
    return was && label && was !== label ? was : null;
  } catch {
    return null;
  }
}

export function gpuLabel(gpu: string) {
  const inner = /^ANGLE \((?:[^,]*, )?([^,]+)/.exec(gpu)?.[1] ?? gpu;
  return inner
    .replace(/\s*\(0x[0-9a-f]+\)/gi, "")
    .replace(/\s+(Direct3D|OpenGL|Vulkan|Metal).*$/i, "")
    .trim();
}
