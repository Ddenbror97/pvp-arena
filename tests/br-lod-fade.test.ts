import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Placement } from "@/lib/fps/br/layout";
import {
  fadeCode,
  fadeTexture,
  fadeThreshold,
  LOD_FADE,
  patchFade,
  pinFade,
} from "@/lib/fps/br/lod-fade";
import { createPaneRenderer } from "@/lib/fps/br/pane-renderer";
import { islandPanes, paneOwners } from "@/lib/fps/br/panes";
import { createProps, type ModelManifest } from "@/lib/fps/br/props-renderer";

/**
 * Final render audit, 2026-12-03 (owner: at speed "buildings flashing between different visual
 * states", "interior surfaces or objects flickering through windows or doors"): a building
 * changes LOD over LOD_FADE.seconds, its old and new LODs drawn over complementary shares of
 * the pixels, and never twice or not at all (lod-fade.ts).
 */
describe("a change of LOD cross-fades", () => {
  let clock = 0;
  beforeAll(() => {
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterAll(() => vi.restoreAllMocks());
  const later = (seconds: number) => (clock += seconds * 1000);

  const lods = (id: string) =>
    [0, 1, 2].map((k) => ({ file: `/models/${id}.lod${k}.glb`, tris: 12 }));
  const manifest: ModelManifest = {
    models: {
      // Rings as the game has them: dwelling [100, 600, 4000], furniture [25, 50, 110].
      house: { class: "building", ring: "dwelling", size: [10, 8, 10], lods: lods("house") },
      chair: { class: "prop", ring: "furniture", size: [1, 1, 1], lods: lods("chair") },
      lamp: { class: "prop", ring: "prop", size: [0.4, 4, 0.4], lods: lods("lamp") },
    },
  };
  /** Each LOD a box of its model's size, in a material of its own. */
  const loader = {
    loadAsync: async (file: string) => {
      const scene = new THREE.Group();
      const name = file.split("/").pop()!;
      const [w, h, d] = manifest.models[name.split(".")[0]!]!.size as [number, number, number];
      const box = new THREE.BoxGeometry(w, h, d);
      box.translate(0, h / 2, 0);
      scene.add(
        new THREE.Mesh(
          box,
          new THREE.MeshStandardMaterial({ name, color: 0x808080 + name.length }),
        ),
      );
      return { scene };
    },
  } as unknown as GLTFLoader;
  // Forty of each (none batched: props-batch.ts takes models placed 32 times at most), all
  // but the first kilometres away.
  const places: Placement[] = [];
  for (const model of ["house", "chair", "lamp"])
    for (let k = 0; k < 40; k++)
      places.push({ model, x: k * 5000, y: 0, z: 0, turn: 0, poi: "t" } as Placement);
  const house = 0,
    chair = 40,
    lamp = 80;
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 20000);
  /** The camera `d` m south of the origin, looking at it. */
  const at = (d: number) => {
    camera.position.set(0, 1.6, d);
    camera.lookAt(0, 1.6, 0);
    camera.updateMatrixWorld(true);
  };
  /** A renderer that compiles nothing (the twins' compile is the GPU's business). */
  const compiler = { compileAsync: async () => {} } as unknown as THREE.WebGLRenderer;
  const make = async (compiled = true) => {
    const props = createProps(places, manifest, loader, { preload: true });
    await props.ready;
    props.setViewCut(false);
    // (The fades start once their shaders are compiled.)
    if (compiled) await props.compileFades(compiler, camera, new THREE.Scene());
    const mesh = (id: string, level: number) =>
      props.root.children.find((o) => o.name === `${id}.lod${level}`) as THREE.InstancedMesh;
    /** The codes LOD `level` of model `id` draws the first placement with (none: not drawn). */
    const drawn = (id: string, level: number) => {
      const m = mesh(id, level);
      const codes: number[] = [];
      const p = new THREE.Vector3();
      const matrix = new THREE.Matrix4();
      const fade = m.geometry.getAttribute("_fade") as THREE.InstancedBufferAttribute | undefined;
      for (let k = 0; k < m.count; k++) {
        m.getMatrixAt(k, matrix);
        p.setFromMatrixPosition(matrix);
        if (Math.abs(p.x) < 1) codes.push(fade ? fade.getX(k) : 0);
      }
      return codes;
    };
    const fading = (id: string, level: number) =>
      (mesh(id, level).material as THREE.Material).customProgramCacheKey().includes("br-lod-fade");
    /** The pins LOD `level` of model `id` draws the first placement with. */
    const pins = (id: string, level: number) => {
      const m = mesh(id, level);
      const out: number[][] = [];
      const p = new THREE.Vector3();
      const matrix = new THREE.Matrix4();
      const at = m.geometry.getAttribute("_fadeAt") as THREE.InstancedBufferAttribute;
      for (let k = 0; k < m.count; k++) {
        m.getMatrixAt(k, matrix);
        p.setFromMatrixPosition(matrix);
        if (Math.abs(p.x) < 1) out.push([at.getX(k), at.getY(k), at.getZ(k), at.getW(k)]);
      }
      return out;
    };
    return { props, drawn, fading, pins };
  };

  it("draws a building in its old and new LOD over complementary shares, then the new one whole", async () => {
    const { props, drawn, fading, pins } = await make();
    at(150);
    props.update(camera, true);
    expect(drawn("house", 1)).toEqual([0]);
    expect(drawn("house", 0)).toEqual([]);
    // Into the near ring: both, the near LOD coming in and the middle one going.
    later(0.016);
    at(98);
    props.update(camera);
    const [code] = drawn("house", 0);
    expect(code).toBeGreaterThan(0);
    expect(drawn("house", 1)).toEqual([-code!]);
    expect(code).toBeCloseTo(fadeCode(props.fadeClock.value, true), 3);
    expect(fading("house", 0) && fading("house", 1)).toBe(true);
    // Both pinned alike, where the house is nearest the eye: its south wall at eye height.
    const [pin] = pins("house", 0);
    expect(pins("house", 1)).toEqual([pin]);
    expect(pin![0]).toBeCloseTo(0, 5);
    expect(pin![1]).toBeCloseTo(1.6, 5);
    expect(pin![2]).toBeCloseTo(5, 5);
    expect(pin![3]).toBeCloseTo(93, 3);
    // Halfway: still both (nothing to select again: the shader works out how far it has got).
    later(LOD_FADE.seconds / 2);
    props.update(camera);
    expect(drawn("house", 0)).toEqual([code]);
    expect(drawn("house", 1)).toEqual([-code!]);
    // Over: the middle LOD is not drawn, the near one whole, on the materials' own shaders.
    later(LOD_FADE.seconds / 2 + 0.02);
    props.update(camera);
    expect(drawn("house", 0)).toEqual([0]);
    expect(drawn("house", 1)).toEqual([]);
    expect(fading("house", 0) || fading("house", 1)).toBe(false);
    expect(props.stats().fades).toBe(0);
    props.dispose();
  });

  it("goes back from where a fade had got to, never in a jump", async () => {
    const { props, drawn } = await make();
    at(150);
    props.update(camera, true);
    later(0.016);
    at(98);
    props.update(camera);
    const [toNear] = drawn("house", 0);
    // A quarter of the way, back out past the ring's margin (108 m).
    later(LOD_FADE.seconds / 4);
    at(120);
    props.update(camera);
    const [toMiddle] = drawn("house", 1);
    expect(toMiddle).toBeGreaterThan(0);
    expect(drawn("house", 0)).toEqual([-toMiddle!]);
    // The middle LOD was over three quarters of the pixels: it goes on from there.
    const progress = (props.fadeClock.value - (toMiddle! - 1)) / LOD_FADE.seconds;
    expect(progress).toBeCloseTo(0.75, 3);
    expect(toNear).not.toBe(toMiddle);
    props.dispose();
  });

  it("changes at once for a still capture, a jump, and a building's far proxy", async () => {
    const { props, drawn } = await make();
    at(150);
    props.update(camera, true);
    later(0.016);
    at(98);
    props.update(camera, true);
    expect(drawn("house", 0)).toEqual([0]);
    expect(drawn("house", 1)).toEqual([]);
    // A jump (more than 150 m): at once.
    later(1);
    at(700);
    props.update(camera);
    expect(drawn("house", 2)).toEqual([0]);
    expect(drawn("house", 0)).toEqual([]);
    // The far ring is the proxy's handover (far-buildings.ts): unchanged, no fade.
    later(1);
    at(3900);
    props.update(camera, true);
    later(1);
    at(4200);
    props.update(camera);
    later(0.016);
    at(4180);
    props.update(camera);
    expect(drawn("house", 2)).toEqual([]);
    expect(props.proxyShown(house)).toBe(true);
    props.dispose();
  });

  it("fades furniture in and out at its far ring, as seen through a window", async () => {
    const { props, drawn } = await make();
    at(120);
    props.update(camera, true);
    expect(drawn("chair", 2)).toEqual([]);
    later(0.016);
    at(105);
    props.update(camera);
    const [incoming] = drawn("chair", 2);
    expect(incoming).toBeGreaterThan(0);
    later(LOD_FADE.seconds + 0.02);
    props.update(camera);
    expect(drawn("chair", 2)).toEqual([0]);
    later(0.016);
    at(113.5);
    props.update(camera);
    const [outgoing] = drawn("chair", 2);
    expect(outgoing).toBeLessThan(0);
    later(LOD_FADE.seconds + 0.02);
    props.update(camera);
    expect(drawn("chair", 2)).toEqual([]);
    props.dispose();
  });

  it("changes at once until the fading shaders are compiled", async () => {
    const { props, drawn } = await make(false);
    at(150);
    props.update(camera, true);
    later(0.016);
    at(98);
    props.update(camera);
    expect(drawn("house", 0)).toEqual([0]);
    expect(drawn("house", 1)).toEqual([]);
    props.dispose();
  });

  it("fades the props too: a rock, a wreck, a lamp on a field (map LOD audit 2026-12-06)", async () => {
    const { props, drawn, fading } = await make();
    at(80);
    props.update(camera, true);
    expect(drawn("lamp", 1)).toEqual([0]);
    later(0.016);
    at(66);
    props.update(camera);
    // Both LODs drawn while it changes: the near one coming in, the middle one going.
    const [incoming] = drawn("lamp", 0);
    const [outgoing] = drawn("lamp", 1);
    expect(incoming).toBeGreaterThan(0);
    expect(outgoing).toBeLessThan(0);
    expect(fading("lamp", 0)).toBe(true);
    later(LOD_FADE.seconds + 0.02);
    props.update(camera);
    expect(drawn("lamp", 0)).toEqual([0]);
    expect(drawn("lamp", 1)).toEqual([]);
    void lamp;
    props.dispose();
  });

  it("fades a prop in and out at its far ring", async () => {
    const { props, drawn } = await make();
    at(1100);
    props.update(camera, true);
    expect(drawn("lamp", 2)).toEqual([]);
    later(0.016);
    at(990);
    props.update(camera);
    const [incoming] = drawn("lamp", 2);
    expect(incoming).toBeGreaterThan(0);
    later(LOD_FADE.seconds + 0.02);
    props.update(camera);
    expect(drawn("lamp", 2)).toEqual([0]);
    props.dispose();
  });

  it("keeps the windows' panes with the near LOD while it fades out", async () => {
    const { props } = await make();
    at(50);
    props.update(camera, true);
    expect(props.nearDrawn(house)).toBe(true);
    expect(props.paneFade(house, false)).toBe(0);
    later(0.016);
    at(130);
    props.update(camera);
    // Going: still drawn, its panes fading out with it; the planned panes stay (middle LOD).
    expect(props.levelOf(house)).toBe(1);
    expect(props.nearDrawn(house)).toBe(true);
    expect(props.paneFade(house, false)).toBeLessThan(0);
    expect(props.paneFade(house, true)).toBe(0);
    expect(props.closeDrawn(house)).toBe(true);
    const changes = props.lodChanges();
    later(LOD_FADE.seconds + 0.02);
    props.update(camera);
    expect(props.nearDrawn(house)).toBe(false);
    expect(props.paneFade(house, false)).toBe(0);
    // (And the panes are told: the count moved when the fade ended.)
    expect(props.lodChanges()).toBeGreaterThan(changes);
    void chair;
    props.dispose();
  });
});

describe("the fade's two halves", () => {
  /** The fragment shader's cut (lod-fade.ts patchFade), in double precision. */
  const draws = (
    x: number,
    y: number,
    code: number,
    now: number,
    pin: [number, number, number] = [0, 0, 1],
  ) => {
    const t = Math.min(1, Math.max(0, (now - Math.abs(code) + 1) / LOD_FADE.seconds));
    const d = fadeThreshold(Math.floor((x - pin[0]) * pin[2]), Math.floor((y - pin[1]) * pin[2]));
    return !(code > 0 ? d >= t : d < t);
  };

  it("covers every pixel exactly once at every point of the fade", () => {
    for (const pin of [
      [0, 0, 1],
      [313.37, -41.2, 1],
      [57.5, 960.25, 0.61],
      [-12, 8.75, 2.3],
    ] as Array<[number, number, number]>)
      for (const t of [0, 0.1, 0.37, 0.5, 0.9, 1]) {
        const now = t * LOD_FADE.seconds;
        let incoming = 0;
        for (let y = 0.5; y < 64; y++)
          for (let x = 0.5; x < 64; x++) {
            const inDraws = draws(x, y, fadeCode(0, true), now, pin),
              outDraws = draws(x, y, fadeCode(0, false), now, pin);
            expect(inDraws !== outDraws).toBe(true);
            if (inDraws) incoming++;
          }
        // An even share: the threshold is spread over 0–1.
        expect(incoming / 4096).toBeCloseTo(t, 1);
      }
  });

  it("changes each point of a building once as it crosses the screen, pinned to it", () => {
    // A wall 100 m off, square to the view, seen from a car going `across` it and `toward` it
    // (m/s) over a fade, 60 frames a second, a 1000 px focal length. How many times, on
    // average, a point of the wall goes from one LOD to the other.
    const changes = (across: number, toward: number, pinned: boolean) => {
      const f = 1000,
        frames = Math.ceil(LOD_FADE.seconds * 60) + 2;
      let count = 0,
        points = 0;
      for (let u = -20; u <= 20; u += 0.013) {
        let was: boolean | null = null;
        points++;
        for (let k = 0; k <= frames; k++) {
          const x = (across * k) / 60,
            z = 100 - (toward * k) / 60;
          // (Where the point is on screen, not the pixel it falls in: what is measured is
          // whether the pattern holds to the wall. Drawn, it moves in whole pixels, as a
          // texture drawn without filtering would.)
          const px = 960 + (f * (u - x)) / z;
          // The pin: the wall's point nearest the eye as the fade began.
          const pin: [number, number, number] = [960 - (f * x) / z, 0, Math.hypot(x, z) / 100];
          const on = draws(px, 0.5, fadeCode(0, true), k / 60, pinned ? pin : undefined);
          if (was !== null && on !== was) count++;
          was = on;
        }
      }
      return count / points;
    };
    // Coming straight at it: once. Across it too, the wall's far ends drift a fraction of a
    // cell (pinned by distance, which turning the view leaves alone, not by depth). On the
    // screen's own pattern, back and forth from LOD to LOD all through the fade.
    expect(changes(0, 30, true)).toBeLessThan(1.01);
    expect(changes(30, 10, true)).toBeLessThan(1.5);
    expect(changes(0, 30, false)).toBeGreaterThan(6);
    expect(changes(30, 10, false)).toBeGreaterThan(6);
  });

  it("pins a fade to the point of the turned box nearest the eye, or not at all from inside it", () => {
    const out = new Float32Array(8);
    const box = new THREE.Box3(new THREE.Vector3(-5, 0, -2), new THREE.Vector3(5, 30, 2));
    // A quarter turn: the 10 m side runs north–south.
    pinFade(out, 0, new THREE.Vector3(100, 50, 3), { x: 10, y: 4, z: 0, turn: 1 }, box);
    expect([...out.slice(0, 4)].map((v) => +v.toFixed(3))).toEqual([
      12,
      34,
      3,
      +Math.hypot(88, 16, 0).toFixed(3),
    ]);
    pinFade(out, 4, new THREE.Vector3(10.5, 6, 1), { x: 10, y: 4, z: 0, turn: 1 }, box);
    expect([...out.slice(4)]).toEqual([0, 0, 0, 0]);
  });

  it("keeps a batched instance's code and pin side by side", () => {
    const texture = fadeTexture(10);
    expect(texture.image.width % 2).toBe(0);
    expect(texture.image.width * texture.image.height).toBeGreaterThanOrEqual(20);
    texture.dispose();
  });

  it("is the same cut in both LODs' shaders, after everything else, from the same pin", () => {
    const material = new THREE.MeshStandardMaterial();
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    patchFade(shader, { value: 0 });
    expect(shader.vertexShader).toContain("brAt = _fadeAt;");
    expect(shader.vertexShader).toContain("getIndirectIndex( gl_DrawID )");
    // (The pin worked out to the same bits in every program: invariant.)
    expect(shader.vertexShader).toContain("invariant flat varying vec4 vBrFade;");
    const cut = shader.fragmentShader.indexOf("discard;");
    expect(cut).toBeGreaterThan(shader.fragmentShader.indexOf("#include <dithering_fragment>"));
    expect(shader.fragmentShader).toContain(
      "if ( vBrFade.x > 0.0 ? brFadeD >= brFadeT : brFadeD < brFadeT ) discard;",
    );
    material.dispose();
  });
});

describe("the windows' panes", () => {
  it("carry their building's fade, and only the codes go up when nothing else changed", () => {
    const places = [
      { model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" },
      { model: "house", x: 40, y: 0, z: 0, turn: 0, poi: "t" },
    ] as Placement[];
    const set = islandPanes(places);
    const scene = new THREE.Scene();
    const near = new Set<number>([0, 1]);
    const codes = new Map<number, number>();
    let changes = 0;
    const panes = createPaneRenderer(
      scene,
      set,
      (i) => near.has(i),
      { owner: paneOwners(places), drawn: () => true },
      () => changes,
      {
        clock: { value: 0 },
        code: (i, close) => (close ? 0 : (codes.get(i) ?? 0)),
        pin: (i, out, at) => out.set([i * 40, 1, 5, 50], at),
      },
    );
    const windows = scene.children.find(
      (o) => o.name === "br-panes-windows",
    ) as THREE.InstancedMesh;
    panes.update(16);
    panes.follow();
    const fade = windows.geometry.getAttribute("_fade") as THREE.InstancedBufferAttribute;
    expect(windows.count).toBeGreaterThan(0);
    expect([...fade.array.slice(0, windows.count)].every((c) => c === 0)).toBe(true);
    const matrices = windows.instanceMatrix.version;
    // The second house starts fading out of its near LOD: its panes' codes, nothing else.
    codes.set(1, fadeCode(3, false));
    changes++;
    panes.follow();
    expect(windows.instanceMatrix.version).toBe(matrices);
    const each = set.placement.filter((p) => p === 0).length;
    expect([...fade.array.slice(0, each)].every((c) => c === 0)).toBe(true);
    expect([...fade.array.slice(each, windows.count)].every((c) => c === fadeCode(3, false))).toBe(
      true,
    );
    // Pinned where their building's LODs are.
    const pins = windows.geometry.getAttribute("_fadeAt") as THREE.InstancedBufferAttribute;
    for (let k = each; k < windows.count; k++)
      expect([pins.getX(k), pins.getY(k), pins.getZ(k), pins.getW(k)]).toEqual([40, 1, 5, 50]);
    panes.dispose();
  });
});
