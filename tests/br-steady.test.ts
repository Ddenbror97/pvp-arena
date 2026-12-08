import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createSceneTarget, STEADY, STEADY_LITE, steadyWanted } from "@/lib/fps/br/scene-target";

/**
 * The steadying pass (2026-11-23; owner: "blinking/flicker … in the airplane/parachute", "the
 * render should be like call of duty no matter of what distance or attitude"): each frame
 * blended with the last one, moved to where it now belongs, where the two disagree. No GPU
 * here: a renderer that records what it is asked to draw, and the pass's arithmetic redone in
 * doubles.
 */
type Drawn = { target: THREE.WebGLRenderTarget | null; material: THREE.ShaderMaterial };
function fakeRenderer(width = 320, height = 180) {
  const drawn: Drawn[] = [];
  let bound: THREE.WebGLRenderTarget | null = null;
  const size = { width, height };
  const renderer = {
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(size.width, size.height),
    getRenderTarget: () => bound,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      bound = t;
    },
    render: (scene: THREE.Scene) =>
      drawn.push({
        target: bound,
        material: (scene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial,
      }),
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, drawn, size, bound: () => bound };
}
const eye = (x: number, y: number, z: number, lookX = 0, lookY = 0, lookZ = -1000) => {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 14000);
  // As the renderer leaves it under a reversed depth buffer.
  (camera as unknown as { _reversedDepth: boolean })._reversedDepth = true;
  camera.updateProjectionMatrix();
  camera.position.set(x, y, z);
  camera.lookAt(lookX, lookY, lookZ);
  camera.updateMatrixWorld(true);
  return camera;
};

describe("the steadying pass", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("can be switched off by the player, and is on otherwise", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    expect(steadyWanted()).toBe(true);
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k === "br-steady" ? "off" : null),
    });
    expect(steadyWanted()).toBe(false);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(steadyWanted()).toBe(true);
  });

  it("costs nothing until it is asked for: one pass a frame, no depth resolve, no buffers", () => {
    const { renderer, drawn, bound } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const scene = bound()!;
    expect(scene.samples).toBe(4);
    expect(scene.resolveDepthBuffer).toBe(false);
    for (let f = 0; f < 3; f++) target.present(0.4);
    expect(drawn.map((d) => d.material.name)).toEqual(["br-present", "br-present", "br-present"]);
    expect(drawn.every((d) => d.target === null)).toBe(true);
    expect(drawn[0]!.material.uniforms["tScene"]!.value).toBe(scene.texture);
    expect(scene.resolveDepthBuffer).toBe(false);
    expect(target.steadied()).toBe(false);
    // The scene target is bound again for the next frame.
    expect(bound()).toBe(scene);
    target.dispose();
  });

  it("starts over three frames: the depth resolve, a frame to remember, then the blend", () => {
    const { renderer, drawn, bound } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const scene = bound()!;
    const camera = eye(0, 400, 0);
    const steady = { camera, strength: STEADY.strength };
    // 1: its depth was not resolved (nobody had asked): shown as drawn, the resolve turned on.
    target.present(0.4, steady);
    expect(drawn.map((d) => d.material.name)).toEqual(["br-present"]);
    expect(scene.resolveDepthBuffer).toBe(true);
    expect(target.steadied()).toBe(false);
    // 2: nothing remembered yet: this frame goes into a history buffer unblended.
    drawn.length = 0;
    target.present(0.4, steady);
    expect(drawn.map((d) => d.material.name)).toEqual(["br-steady", "br-present"]);
    expect(drawn[0]!.material.uniforms["uStrength"]!.value).toBe(0);
    expect(target.steadied()).toBe(false);
    const first = drawn[0]!.target!;
    expect(first).not.toBe(scene);
    expect(first.texture.type).toBe(THREE.HalfFloatType);
    expect([first.width, first.height]).toEqual([320, 180]);
    // What is shown is what the pass wrote.
    expect(drawn[1]!.material.uniforms["tScene"]!.value).toBe(first.texture);
    // 3: blended with frame 2, written to the other buffer.
    drawn.length = 0;
    target.present(0.4, steady);
    const pass = drawn[0]!;
    expect(pass.material.uniforms["uStrength"]!.value).toBe(STEADY.strength);
    expect(pass.material.uniforms["tHistory"]!.value).toBe(first.texture);
    expect(pass.target).not.toBe(first);
    expect(drawn[1]!.material.uniforms["tScene"]!.value).toBe(pass.target!.texture);
    expect(target.steadied()).toBe(true);
    // 4: and back to the first.
    drawn.length = 0;
    target.present(0.4, steady);
    expect(drawn[0]!.target).toBe(first);
    expect(drawn[0]!.material.uniforms["tHistory"]!.value).toBe(pass.target!.texture);
    target.dispose();
  });

  it("stops at once when no longer asked for, forgets, and frees its buffers after a while", () => {
    const { renderer, drawn, bound } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const scene = bound()!;
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    for (let f = 0; f < 4; f++) target.present(0, steady);
    const buffers = new Set(
      drawn.filter((d) => d.material.name === "br-steady").map((d) => d.target!),
    );
    expect(buffers.size).toBe(2);
    let freed = 0;
    for (const b of buffers) b.addEventListener("dispose", () => freed++);
    // Landed: this frame as drawn, the resolve off for the next.
    drawn.length = 0;
    target.present(0, null);
    expect(drawn.map((d) => d.material.name)).toEqual(["br-present"]);
    expect(drawn[0]!.material.uniforms["tScene"]!.value).toBe(scene.texture);
    expect(scene.resolveDepthBuffer).toBe(false);
    expect(target.steadied()).toBe(false);
    // Asked again soon: the buffers are still there, but what they hold is not the last frame.
    target.present(0, steady); // (the resolve again)
    drawn.length = 0;
    target.present(0, steady);
    expect(drawn[0]!.material.uniforms["uStrength"]!.value).toBe(0);
    expect(freed).toBe(0);
    // Not asked for ten seconds: freed.
    for (let f = 0; f <= STEADY.idleFrames; f++) target.present(0, null);
    expect(freed).toBe(2);
    // A strength of nothing is not asking.
    drawn.length = 0;
    target.present(0, { camera: steady.camera, strength: 0 });
    expect(drawn.map((d) => d.material.name)).toEqual(["br-present"]);
    expect(scene.resolveDepthBuffer).toBe(false);
    target.dispose();
  });

  it("carries nothing across a change of size", () => {
    const { renderer, drawn, size } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    for (let f = 0; f < 3; f++) target.present(0, steady);
    expect(target.steadied()).toBe(true);
    size.width = 640;
    size.height = 360;
    target.resize();
    drawn.length = 0;
    target.present(0, steady);
    expect(drawn[0]!.material.uniforms["uStrength"]!.value).toBe(0);
    expect([drawn[0]!.target!.width, drawn[0]!.target!.height]).toEqual([640, 360]);
    expect(drawn[0]!.material.uniforms["uTexel"]!.value.x).toBeCloseTo(1 / 640);
    target.dispose();
  });

  it("the low tier's 2× MSAA under FXAA: two samples, the depth resolved for the hold, FXAA shown", () => {
    // 2026-12-07, owner on Intel UHD: the white window frames still flickered. A frame 2–3
    // pixels wide crawls at its outline; FXAA and the edge hold do not take that out, two
    // samples do (br-arena.ts lowTierAa).
    const { renderer, drawn, bound } = fakeRenderer();
    const target = createSceneTarget(renderer, 2, { fxaa: true });
    const scene = bound()!;
    expect(scene.samples).toBe(2);
    const foot = { camera: eye(0, 1.7, 0), strength: STEADY.strength, ...STEADY.foot, lite: true };
    // As on foot: the first frame turns the resolve on, the third is held.
    for (let f = 0; f < 3; f++) {
      target.steady(foot);
      target.present(0, null, true);
    }
    expect(scene.resolveDepthBuffer).toBe(true);
    expect(target.steadied()).toBe(true);
    expect(
      drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material.defines,
    ).toHaveProperty("STEADY_EDGE");
    // The present pass reads between pixels, as FXAA does.
    const present = drawn.at(-1)!.material;
    expect(present.name).toBe("br-present");
    expect(present.defines).toHaveProperty("FXAA");
    expect(scene.texture.minFilter).toBe(THREE.LinearFilter);
    // And the game's low tier picks it unless told otherwise (localStorage "br-low-aa").
    const arena = readFileSync("src/lib/fps/br/br-arena.ts", "utf8");
    expect(arena).toContain('lowTierAa("br-low-aa", "msaa2fxaa")');
    expect(arena).toContain('lowAa === "msaa2" || lowAa === "msaa2fxaa" ? 2');
    expect(arena).toContain('fxaa: lowAa === "fxaa" || lowAa === "msaa2fxaa"');
    target.dispose();
  });

  it("needs no resolve on a target without samples: its depth is drawn into the texture", () => {
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 0);
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    target.present(0, steady);
    expect(drawn.map((d) => d.material.name)).toEqual(["br-steady", "br-present"]);
    target.present(0, steady);
    expect(target.steadied()).toBe(true);
    target.dispose();
  });

  it("finds where a point of the island was on the screen a frame ago", () => {
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    // The plane: 3.7 m a frame, 800 m up, kilometres from the origin, turning a little.
    const before = eye(5200.3, 800, -3100.7, 5000, 0, -4000);
    const now = eye(5200.3, 800, -3104.4, 5003, 0, -4000);
    target.present(0, { camera: before, strength: 1 });
    target.present(0, { camera: before, strength: 1 });
    drawn.length = 0;
    target.present(0, { camera: now, strength: 1 });
    const u = drawn[0]!.material.uniforms;
    const lens = u["uLens"]!.value as THREE.Vector4;
    const reproject = (u["uReproject"]!.value as THREE.Matrix4).clone();
    // (As the GPU has it: single precision.)
    reproject.fromArray(Array.from(new Float32Array(reproject.elements)));
    for (const world of [
      new THREE.Vector3(5000, 12, -4000), // a roof in the town ahead
      new THREE.Vector3(5150, 30, -3600), // a hill nearer by
      new THREE.Vector3(4000, 0, -9000), // the far shore
    ]) {
      // What the pass has for this pixel: where it is on the screen, and its depth.
      const clip = new THREE.Vector4(world.x, world.y, world.z, 1)
        .applyMatrix4(now.matrixWorldInverse)
        .applyMatrix4(now.projectionMatrix);
      const ndc = new THREE.Vector2(clip.x / clip.w, clip.y / clip.w);
      const depth = Math.fround(clip.z / clip.w); // reversed: near 1, far 0
      expect(depth).toBeGreaterThan(0);
      expect(depth).toBeLessThan(0.01);
      // The shader's arithmetic.
      const dist = (lens.z * lens.w) / (depth * (lens.w - lens.z) + lens.z);
      expect(dist / clip.w).toBeCloseTo(1, 4);
      const was = new THREE.Vector4(
        ndc.x * lens.x * dist,
        ndc.y * lens.y * dist,
        -dist,
        1,
      ).applyMatrix4(reproject);
      // Against the truth: the point through the previous camera.
      const truth = new THREE.Vector4(world.x, world.y, world.z, 1)
        .applyMatrix4(before.matrixWorldInverse)
        .applyMatrix4(before.projectionMatrix);
      // Within a twentieth of a pixel at 1080p, and its distance from that camera for the
      // surface test.
      expect(Math.abs(was.x / was.w - truth.x / truth.w) * 960).toBeLessThan(0.05);
      expect(Math.abs(was.y / was.w - truth.y / truth.w) * 540).toBeLessThan(0.05);
      expect(was.w / truth.w).toBeCloseTo(1, 3);
      // And it did move on the screen: the camera did.
      expect(
        Math.hypot((ndc.x - was.x / was.w) * 960, (ndc.y - was.y / was.w) * 540),
      ).toBeGreaterThan(0.3);
    }
    target.dispose();
  });

  it("blends only what jumped, only far off, and only the same surface", () => {
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    target.present(0, steady);
    target.present(0, steady);
    const fragment = drawn.find((d) => d.material.name === "br-steady")!.material.fragmentShader;
    // A pixel that kept its colour is shown as drawn: the picture stays sharp.
    expect(STEADY.from).toBeLessThan(STEADY.to);
    expect(STEADY.to).toBeLessThanOrEqual(0.1);
    expect(fragment).toContain("float jump = smoothstep(uJump.x, uJump.y, g);");
    // Nothing near the camera: the aircraft you sit in, your canopy, yourself.
    expect(STEADY.near).toBeGreaterThanOrEqual(60);
    expect(STEADY.far).toBeGreaterThan(STEADY.near);
    expect(fragment).toContain("smoothstep(uRange.x, uRange.y, dist)");
    // The last frame counts only where it showed a surface about as far away.
    expect(fragment).toContain("STEADY_DEPTH * was.w");
    // Clamped to the colours round the pixel now, and each frame keeps its distances.
    expect(fragment).toContain("clamp(squash(before(tHistory, uv)), lo, hi)");
    expect(fragment).toContain("steadyOut = vec4(swell(c), dist);");
    // The jump is measured against the frame before as it was drawn, not the blended picture
    // (a blended storey band locked in until it was wider than the clamp, top first: the
    // Downtown "waterfall", owner 2026-11-24).
    expect(fragment).toContain("before(tDrawn, uv)");
    expect(fragment).toContain("abs(sqrt(c) - sqrt(was0))");
    expect(fragment).toContain("drawnOut = vec4(c, 1.0);");
    // Most of the old frame where it applies, never all of it.
    expect(STEADY.strength).toBeGreaterThan(0.7);
    expect(STEADY.strength).toBeLessThan(0.95);
    target.dispose();
  });

  it("keeps the frame as drawn beside the blended one, and measures jumps against it", () => {
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    target.present(0, steady);
    target.present(0, steady);
    const pass = drawn.filter((d) => d.material.name === "br-steady").at(-1)!
      .material as THREE.ShaderMaterial;
    expect(pass.glslVersion).toBe(THREE.GLSL3);
    const history = pass.uniforms["tHistory"]!.value as THREE.Texture;
    const asDrawn = pass.uniforms["tDrawn"]!.value as THREE.Texture;
    expect(history).toBeTruthy();
    expect(asDrawn).toBeTruthy();
    expect(asDrawn).not.toBe(history);
    expect(pass.fragmentShader).toContain("layout(location = 1) out highp vec4 drawnOut;");
    target.dispose();
  });
  it("from the air: STEADY's range, its jumps, no cap", () => {
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const steady = { camera: eye(0, 400, 0), strength: STEADY.strength };
    for (let f = 0; f < 3; f++) target.present(0, steady);
    const pass = drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material;
    const r = pass.uniforms["uRange"]!.value as THREE.Vector4;
    expect([r.x, r.y]).toEqual([STEADY.near, STEADY.far]);
    expect(r.w).toBeLessThanOrEqual(r.z);
    const j = pass.uniforms["uJump"]!.value as THREE.Vector2;
    expect([j.x, j.y]).toEqual([STEADY.from, STEADY.to]);
    target.dispose();
  });

  it("on foot: blended before the weapon, from a few metres, the shimmer only, the weapon laid over", () => {
    // Owner, 2026-11-24, the airfield's apron from eye height: "blurry and flicker".
    const { renderer, drawn, bound } = fakeRenderer();
    const target = createSceneTarget(renderer, 4);
    const scene = bound()!;
    const foot = { camera: eye(0, 1.7, 0), strength: STEADY.strength, ...STEADY.foot };
    for (let f = 0; f < 3; f++) {
      target.steady(foot);
      // The weapon pass draws into the scene target between the two.
      expect(bound()).toBe(scene);
      target.present(0.4, null, true);
    }
    const pass = drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material;
    const r = pass.uniforms["uRange"]!.value as THREE.Vector4;
    expect(STEADY.foot.near).toBeGreaterThanOrEqual(5);
    expect(STEADY.foot.far).toBeGreaterThan(STEADY.foot.near);
    expect([r.x, r.y, r.z, r.w]).toEqual([
      STEADY.foot.near,
      STEADY.foot.far,
      STEADY.foot.capFrom,
      STEADY.foot.capTo,
    ]);
    // Big jumps (a tracer, a flash, a player stepping out) are shown as drawn.
    expect(STEADY.foot.capTo).toBeGreaterThan(STEADY.foot.capFrom);
    expect(STEADY.foot.capTo).toBeLessThanOrEqual(0.4);
    expect(pass.fragmentShader).toContain("jump *= 1.0 - smoothstep(uRange.z, uRange.w, g);");
    // One blend a frame (from the second: the first turns the depth resolve on), and the
    // present pass shows it with the weapon over it.
    expect(drawn.filter((d) => d.material.name === "br-steady")).toHaveLength(2);
    const present = drawn.at(-1)!.material;
    expect(present.name).toBe("br-present");
    expect(target.steadied()).toBe(true);
    expect(present.uniforms["uOverlay"]!.value).toBe(1);
    expect(present.uniforms["tOverlay"]!.value).toBe(scene.texture);
    expect(present.uniforms["tScene"]!.value).not.toBe(scene.texture);
    // The weapon: where its pass left a depth, or changed the colour (its flash writes none).
    expect(present.fragmentShader).toContain("texture2D(tOverlayDepth, uv).r > 0.0");
    expect(present.fragmentShader).toContain("uOverlay > 0.5 && overlaid(uv)");
    // With no weapon drawn, the blend alone.
    target.steady(foot);
    target.present(0.4, null, false);
    expect(drawn.at(-1)!.material.uniforms["uOverlay"]!.value).toBe(0);
    target.dispose();
  });
  it("lite (the low tier): the drawn frame kept as its brightness, the cross, no clear", () => {
    // Release audit 2026-11-24, Intel UHD at 720p: the full pass 1.3–1.6 ms (2.0–2.4 ms with
    // the clear it had), most of it its writes; the lite one 0.8–1.1 ms, holding the
    // buildings' flicker as well, and a player crossing the view as drawn.
    const { renderer, drawn, bound } = fakeRenderer();
    const clears: boolean[] = [];
    const r = renderer as unknown as { autoClear: boolean; render: (s: THREE.Scene) => void };
    r.autoClear = true;
    const render = r.render;
    r.render = (scene) => {
      clears.push(r.autoClear);
      render(scene);
    };
    const target = createSceneTarget(renderer, 0, { fxaa: true });
    const scene = bound()!;
    const foot = { camera: eye(0, 1.7, 0), strength: STEADY.strength, ...STEADY.foot, lite: true };
    for (let f = 0; f < 3; f++) {
      target.steady(foot);
      target.present(0, null, true);
    }
    expect(STEADY_LITE).toEqual({ slim: true, cross: true, edge: true });
    const passes = drawn.filter((d) => d.material.name === "br-steady");
    expect(passes).toHaveLength(3);
    const pass = passes.at(-1)!.material;
    expect(Object.keys(pass.defines ?? {}).sort()).toEqual([
      "STEADY_CROSS",
      "STEADY_EDGE",
      "STEADY_SLIM",
    ]);
    // Two pictures still (the distances kept, the same surface checked), the second a single
    // half float: the drawn frame's brightness.
    const history = passes.at(-1)!.target!;
    expect(history.textures).toHaveLength(2);
    expect(history.textures[0]!.format).toBe(THREE.RGBAFormat);
    expect(history.textures[1]!.format).toBe(THREE.RedFormat);
    expect(history.texture.type).toBe(THREE.HalfFloatType);
    expect(pass.fragmentShader).toContain("drawnOut = vec4(lumaNow);");
    expect(pass.fragmentShader).toContain("float g = abs(lumaNow - texture2D(tDrawn, uv).r);");
    expect(pass.fragmentShader).toContain("STEADY_DEPTH * was.w");
    // The pass writes every pixel: no clear before it (the present pass is as before).
    const steadyClears = drawn
      .map((d, i) => [d.material.name, clears[i]] as const)
      .filter(([n]) => n === "br-steady");
    expect(steadyClears.every(([, c]) => c === false)).toBe(true);
    expect(r.autoClear).toBe(true);
    // The present pass finds the weapon by that brightness, decided once a pixel under FXAA.
    const present = drawn.at(-1)!.material;
    expect(present.uniforms["uUnderLuma"]!.value).toBe(1);
    expect(present.uniforms["tUnder"]!.value).toBe(history.textures[1]);
    expect(present.uniforms["tOverlay"]!.value).toBe(scene.texture);
    expect(present.fragmentShader).toContain("overHere = uOverlay > 0.5 && overlaid(vUv);");
    expect(target.steadied()).toBe(true);
    // The full pass again (a tier never switches, but a tool may): two full pictures.
    target.steady({ ...foot, lite: false });
    target.steady({ ...foot, lite: false });
    target.present(0, null, false);
    const full = drawn.filter((d) => d.material.name === "br-steady").at(-1)!;
    expect(full.target!.textures[1]!.format).toBe(THREE.RGBAFormat);
    expect(Object.keys(full.material.defines ?? {})).toEqual([]);
    expect(drawn.at(-1)!.material.uniforms["uUnderLuma"]!.value).toBe(0);
    target.dispose();
  });

  it("the edge hold (lite): the standing world's edges keep their past every frame", () => {
    // Owner on Intel UHD, 2026-12-06: "edges of the specific items that flimmer when character
    // is walking, looking around … it must be a pattern since its on the entire map". Without
    // MSAA a window frame or a roof line was a jump over the on-foot cap, shown as drawn; and
    // a jump is held for its one frame, a crawling edge changes for several.
    const { renderer, drawn } = fakeRenderer();
    const target = createSceneTarget(renderer, 0, { fxaa: true });
    const foot = { camera: eye(0, 1.7, 0), strength: STEADY.strength, ...STEADY.foot, lite: true };
    for (let f = 0; f < 3; f++) {
      target.steady(foot);
      target.present(0, null, true);
    }
    const pass = drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material;
    const f = pass.fragmentShader;
    expect(pass.defines).toHaveProperty("STEADY_EDGE");
    // An edge: where the depth does not run on in a plane, from the five taps read anyway.
    expect(f).toContain("abs(dE + dW - 2.0 * d) + abs(dN + dS - 2.0 * d)");
    expect(f.match(/texture2D\(tDepth,/g)).toHaveLength(5);
    // Held whatever the jump: the larger of the shimmer rule's share and the hold's.
    expect(f).toContain("float hold = edge * still * max(uEdge.x * same, uEdge.w * behind);");
    expect(f).toContain("share = max(share, hold);");
    expect(f).toContain("c = mix(c, h, share * reach);");
    // Its past: most of it over the same surface as a frame ago (tighter than the blend's own
    // check), and less of it over what stood behind then. A window's bar or a roof's edge is
    // drawn, as the view moves, where a frame ago it was not: shown at once it blinked in at
    // its full contrast (owner, 2026-12-06, after the hold over the same surface alone:
    // "still ALOT of buildings windows that flimmer"). Never what stood in front (a thing gone
    // from there), and a mover's past, kept as a distance under nothing, is neither.
    expect(f).toContain("float further = texture2D(tHistory, uv).a - was.w;");
    expect(f).toContain("behind = step(0.0, further);");
    expect(f).toContain("float same = valid * (1.0 - smoothstep(tight, 2.0 * tight, off));");
    // (The pass's own rule still asks for the same surface: only the hold takes the other.)
    expect(f).toContain("if (valid > 0.5 || hold > 0.0) {");
    expect(f).toMatch(/if \(valid > 0\.5\) \{\s+#ifdef STEADY_SLIM/);
    // Nothing that moves (the scene's alpha: mover-mask.ts). No rule of its own for a new
    // light: the clamp to the colours round the pixel lets one through, and such a rule washed
    // out the dark panes of a town seen from under the canopy.
    expect(f).not.toContain("flare");
    expect(f).toContain("float moves = step(here.a, 0.0);");
    expect(f).toContain(
      "still = step(STEADY_STILL, min(still, min(min(nM.a, sM.a), min(eM.a, wM.a))));",
    );
    expect(STEADY.edge.sameShare).toBeLessThan(STEADY.depth);
    // What moves keeps no past: the next frame finds nothing of it to hold or to blend.
    expect(f).toContain("steadyOut = vec4(swell(c), moves > 0.5 ? -dist : dist);");
    // Most of the past, never all of it; none before there is a frame to remember.
    const u = pass.uniforms["uEdge"]!.value as THREE.Vector4;
    expect(u.x).toBe(STEADY.edge.strength);
    // What stood behind: less of it than of the same surface, so what newly appears is seen
    // from its first frame (a quarter of it at least), and is all there within a few.
    expect(u.w).toBe(STEADY.edge.behind);
    expect(STEADY.edge.behind).toBeLessThan(STEADY.edge.strength);
    expect(STEADY.edge.behind).toBeLessThanOrEqual(0.8);
    expect(STEADY.edge.strength).toBeGreaterThan(STEADY.strength);
    expect(STEADY.edge.strength).toBeLessThanOrEqual(0.96);
    expect([u.y, u.z]).toEqual([STEADY.edge.from, STEADY.edge.to]);
    const first = drawn.filter((d) => d.material.name === "br-steady");
    expect(first).toHaveLength(3);
    // A pass may ask for less of it, or none (`hold`): less, or none, of both shares.
    const edgeNow = () =>
      drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material.uniforms["uEdge"]!
        .value as THREE.Vector4;
    target.steady({ ...foot, hold: STEADY.edge.strength / 2 });
    expect(edgeNow().x).toBeCloseTo(STEADY.edge.strength / 2, 9);
    expect(edgeNow().w).toBeCloseTo(STEADY.edge.behind / 2, 9);
    target.steady({ ...foot, hold: 0 });
    expect([edgeNow().x, edgeNow().w]).toEqual([0, 0]);
    target.dispose();
    // The full pass (the high tier, 4× MSAA) is as it was: no edge hold compiled into it.
    const high = fakeRenderer();
    const full = createSceneTarget(high.renderer, 4);
    const on = { camera: eye(0, 1.7, 0), strength: STEADY.strength, ...STEADY.foot };
    for (let i = 0; i < 3; i++) {
      full.steady(on);
      full.present(0.4, null, true);
    }
    expect(
      Object.keys(
        high.drawn.filter((d) => d.material.name === "br-steady").at(-1)!.material.defines ?? {},
      ),
    ).toEqual([]);
    full.dispose();
  });

  it("the edge measure: nothing on a plane, the step's share of the distance at a break", () => {
    // The pass's arithmetic in doubles. Reversed depth as the renderer writes it:
    // d = near (far / z − 1) / (far − near), so d + near / (far − near) runs as 1 / z, which
    // is even steps across the screen on any plane.
    const near = 0.1,
      far = 14000;
    const depth = (z: number) => (near * (far / z - 1)) / (far - near);
    const measure = (zW: number, z: number, zE: number) =>
      Math.abs(depth(zE) + depth(zW) - 2 * depth(z)) / (depth(z) + near / (far - near));
    const edge = (k: number) => {
      const t = Math.min(
        1,
        Math.max(0, (k - STEADY.edge.from) / (STEADY.edge.to - STEADY.edge.from)),
      );
      return t * t * (3 - 2 * t);
    };
    // A wall seen at a slant, 50 m off: 1 / z in even steps from pixel to pixel.
    const slant = (i: number) => 1 / (1 / 50 + i * 2e-5);
    expect(measure(slant(-1), slant(0), slant(1))).toBeLessThan(1e-9);
    expect(edge(measure(slant(-1), slant(0), slant(1)))).toBe(0);
    // A window frame 5 cm proud of its pane at 50 m: a thousandth of the distance, an edge.
    expect(measure(50, 50, 50.05)).toBeCloseTo(0.001, 4);
    expect(edge(measure(50, 50, 50.05))).toBe(1);
    // A roof against the sky (the far plane), from either side of the line: an edge.
    expect(edge(measure(120, 120, far))).toBe(1);
    expect(edge(measure(120, far, far))).toBe(1);
    // A crease of a few millimetres at the same range is not.
    expect(edge(measure(50, 50, 50.004))).toBe(0);
  });
});
