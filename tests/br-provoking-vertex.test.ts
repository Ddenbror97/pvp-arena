import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { patchFade } from "@/lib/fps/br/lod-fade";
import { provokeByFirstVertex } from "@/lib/fps/br/provoking-vertex";
import { createVegetation } from "@/lib/fps/br/vegetation-renderer";

const FIRST = 0x8e4d,
  LAST = 0x8e4e;

/** A renderer as far as the rule needs one: its canvas' events and its context's extension. */
function fakeRenderer(supported: boolean) {
  const listeners = new Map<string, Array<() => void>>();
  const calls: number[] = [];
  const ext = {
    FIRST_VERTEX_CONVENTION_WEBGL: FIRST,
    LAST_VERTEX_CONVENTION_WEBGL: LAST,
    provokingVertexWEBGL: (mode: number) => void calls.push(mode),
  };
  const getExtension = vi.fn((name: string) =>
    supported && name === "WEBGL_provoking_vertex" ? ext : null,
  );
  const renderer = {
    getContext: () => ({ getExtension }),
    domElement: {
      addEventListener: (type: string, f: () => void) =>
        void listeners.set(type, [...(listeners.get(type) ?? []), f]),
      removeEventListener: (type: string, f: () => void) =>
        void listeners.set(
          type,
          (listeners.get(type) ?? []).filter((g) => g !== f),
        ),
    },
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    calls,
    getExtension,
    fire: (type: string) => listeners.get(type)?.forEach((f) => f()),
  };
}

describe("flat varyings take the first vertex (provoking-vertex.ts)", () => {
  it("asks for the first-vertex rule where the browser has the extension", () => {
    const r = fakeRenderer(true);
    expect(provokeByFirstVertex(r.renderer).set).toBe(true);
    expect(r.calls).toEqual([FIRST]);
  });

  it("draws as before where it has not", () => {
    const r = fakeRenderer(false);
    expect(provokeByFirstVertex(r.renderer).set).toBe(false);
    expect(r.calls).toEqual([]);
  });

  it("asks again when a lost context comes back (a new context starts at WebGL's rule)", () => {
    const r = fakeRenderer(true);
    provokeByFirstVertex(r.renderer);
    r.fire("webglcontextrestored");
    expect(r.calls).toEqual([FIRST, FIRST]);
    // (The extension is asked for anew: the old context's object is dead.)
    expect(r.getExtension).toHaveBeenCalledTimes(2);
  });

  it("listens to nothing once the renderer is disposed of", () => {
    const r = fakeRenderer(true);
    provokeByFirstVertex(r.renderer).dispose();
    r.fire("webglcontextrestored");
    expect(r.calls).toEqual([FIRST]);
  });
});

/**
 * With the first-vertex rule a `flat` varying is its triangle's first vertex's value, not its
 * last's. That is the same picture only while every vertex of a triangle gives it the same
 * value: worked out from the instance's own attributes, the draw's number and uniforms, never
 * from the vertex's own position, normal, UV or colour. Each `flat` varying in the game is
 * listed here with the shaders that declare it; a new one fails until it is listed and checked.
 */
const root = path.resolve(__dirname, "..");
const sources = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return sources(at);
    return /\.tsx?$/.test(e.name) ? [at] : [];
  });
const standard = () =>
  ({
    uniforms: {},
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  }) as unknown as THREE.WebGLProgramParametersWithUniforms;

/** What a vertex has of its own (three's attributes and what its shader chunks make of them). */
const PER_VERTEX =
  /^(position|normal|uv\d?|color|tangent|skinIndex|skinWeight|morphTarget\w*|transformed|objectNormal|objectTangent|transformedNormal|transformedTangent|mvPosition|worldPosition|gl_Position|gl_VertexID|v[A-Z]\w*)$/;

/**
 * Everything `name` is worked out from in a vertex shader: the words of every assignment to it
 * (whole or by component), and of every assignment to each of those, and so on.
 */
function madeFrom(glsl: string, name: string): Set<string> {
  const seen = new Set<string>();
  const walk = (word: string) => {
    if (seen.has(word)) return;
    seen.add(word);
    const assigned = new RegExp(`(?<![\\w.])${word}(?:\\.[xyzwrgba]+)?\\s*=(?!=)([^;]*);`, "g");
    for (const m of glsl.matchAll(assigned))
      for (const w of m[1]!.match(/[A-Za-z_]\w*/g) ?? []) walk(w);
  };
  walk(name);
  seen.delete(name);
  return seen;
}

describe("every flat varying is the same at all of a triangle's vertices", () => {
  it("the game's flat varyings are the trees' and the LOD fade's", () => {
    const declared = new Map<string, string[]>();
    for (const file of sources("src")) {
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const m of text.matchAll(/\bflat\s+(?:varying|in|out)\s+\w+\s+(\w+)\s*;/g))
        declared.set(m[1]!, [
          ...new Set([...(declared.get(m[1]!) ?? []), file.split(path.sep).join("/")]),
        ]);
    }
    expect(Object.fromEntries([...declared].sort(([a], [b]) => a.localeCompare(b)))).toEqual({
      vBrFade: ["src/lib/fps/br/lod-fade.ts"],
      vTreeFade: ["src/lib/fps/br/vegetation-renderer.ts"],
      vTreeFoot: ["src/lib/fps/br/vegetation-renderer.ts"],
    });
  });

  it("a tree's share of the dither and its foot come from its instance (all three forms)", () => {
    const veg = createVegetation({} as never, null);
    let shaders = 0;
    veg.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of ([] as THREE.Material[]).concat(mesh.material)) {
        const shader = standard();
        material.onBeforeCompile(shader, null as never);
        shaders++;
        for (const name of ["vTreeFade", "vTreeFoot"]) {
          expect(shader.vertexShader, mesh.name).toMatch(new RegExp(`flat varying \\w+ ${name};`));
          const from = madeFrom(shader.vertexShader, name);
          // (Worked out from the tree's place, and nothing of the vertex's own.)
          expect(from.has("aTreeA"), `${mesh.name} ${name}: ${[...from]}`).toBe(true);
          for (const w of from) expect(w, `${mesh.name} ${name}`).not.toMatch(PER_VERTEX);
        }
        // (The distance the share is worked out from is the foot's.)
        expect(shader.vertexShader).toContain(
          "float treeDistance = distance(aTreeA.xyz, uTreeCamera);",
        );
      }
    });
    // Five species in three forms.
    expect(shaders).toBeGreaterThanOrEqual(15);
    veg.dispose();
  });

  it("a placement's fade comes from its instance or its place in the batch", () => {
    const shader = standard();
    patchFade(shader, { value: 0 });
    const from = madeFrom(shader.vertexShader, "vBrFade");
    for (const w of ["_fade", "_fadeAt", "gl_DrawID", "uBrFadeIds", "uBrFadeView"])
      expect(from.has(w), `${w} in ${[...from]}`).toBe(true);
    for (const w of from) expect(w).not.toMatch(PER_VERTEX);
  });

  it("the check itself tells a varying made from the vertex", () => {
    const glsl = `float lift = position.y * 2.0; vBad = vec2(lift, aTreeA.w);`;
    expect([...madeFrom(glsl, "vBad")].some((w) => PER_VERTEX.test(w))).toBe(true);
  });
});
