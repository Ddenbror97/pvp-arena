import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { batchable, buildBatches } from "../src/lib/fps/br/props-batch";
import { brResolutionScale } from "../src/lib/fps/br/br-settings";
import {
  AIR_FLAT,
  AIR_VIEW,
  createProps,
  LOD_HYSTERESIS,
  RINGS,
  type ModelManifest,
} from "../src/lib/fps/br/props-renderer";
import type { Placement } from "../src/lib/fps/br/layout";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/** A far-LOD-like mesh: quantised int16 positions, uint8 colours, its node transform apart. */
function farLod(material: THREE.Material, size = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true),
  );
  g.setAttribute(
    "color",
    new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]), 3, true),
  );
  g.setIndex([0, 1, 2]);
  const mesh = new THREE.InstancedMesh(g, material, 4);
  const local = new THREE.Matrix4().makeScale(size, size, size);
  return { mesh, local };
}
const flat = () =>
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });

describe("BR render performance (2026-11-09 real-GPU benchmark)", () => {
  it("keeps full resolution at the budget's first step and lowers it one step later", () => {
    expect(brResolutionScale(1)).toBe(1);
    expect(brResolutionScale(0.9)).toBe(1);
    expect(brResolutionScale(0.8)).toBeCloseTo(0.9);
    expect(brResolutionScale(0.6)).toBeCloseTo(0.7);
  });

  it("batches only opaque, untextured standard materials", () => {
    expect(batchable(flat())).toBe(true);
    const textured = flat();
    textured.map = new THREE.Texture();
    expect(batchable(textured)).toBe(false);
    expect(batchable(Object.assign(flat(), { transparent: true }))).toBe(false);
    const glowing = flat();
    glowing.emissive.set(0xffffff);
    expect(batchable(glowing)).toBe(false);
    expect(batchable(new THREE.MeshPhysicalMaterial())).toBe(false);
    expect(batchable([flat(), flat()])).toBe(false);
  });

  it("groups far LODs by material into one batch with the node transform baked in", () => {
    const a = farLod(flat(), 2),
      b = farLod(flat(), 3),
      single = farLod(Object.assign(flat(), { side: THREE.DoubleSide }));
    const members = [
      { ...a, placements: 10, model: "house" },
      { ...b, placements: 10, model: "house" }, // the same model's other far LOD
      { ...single, placements: 5, model: "shed" }, // alone in its group: stays instanced
    ];
    const batches = buildBatches(members);
    expect(batches).toHaveLength(1);
    const [batch] = batches;
    expect(batch!.members).toEqual([0, 1]);
    expect(batch!.geometry[2]).toBe(-1);
    // One model's LODs share their placements: room for 10 instances, not 20.
    expect(batch!.mesh.maxInstanceCount).toBe(10);
    // Positions dequantised (normalized int16) and scaled by each member's node transform.
    const box = new THREE.Box3();
    batch!.mesh.getBoundingBoxAt(batch!.geometry[1]!, box);
    expect(box.max.x).toBeCloseTo(3, 3);
    batch!.mesh.getBoundingBoxAt(batch!.geometry[0]!, box);
    expect(box.max.x).toBeCloseTo(2, 3);
    // Colours carried as floats; the batch does not cull or sort per instance (no per-frame walk).
    const color = batch!.mesh.geometry.getAttribute("color");
    expect(color.normalized).toBe(false);
    expect(color.getX(0)).toBeCloseTo(1);
    expect(batch!.mesh.perObjectFrustumCulled).toBe(false);
    expect(batch!.mesh.sortObjects).toBe(false);
    batch!.mesh.dispose();
  });
});

describe("BR props are culled against the view (performance audit 2026-11-14)", () => {
  /** A loader whose every file is one box of `size` metres, offset from the model's origin. */
  const boxLoader = (size: number, offset: number) =>
    ({
      loadAsync: async () => {
        const scene = new THREE.Group();
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(size, size, size),
          new THREE.MeshStandardMaterial(),
        );
        mesh.position.set(offset, 0, 0);
        scene.add(mesh);
        return { scene };
      },
    }) as unknown as GLTFLoader;
  const manifest = (ids: string[]): ModelManifest => ({
    models: Object.fromEntries(
      ids.map((id) => [
        id,
        {
          class: "prop",
          size: [2, 2, 2],
          lods: [0, 1, 2].map((l) => ({ file: `/${id}.lod${l}.glb`, tris: 12 })),
        },
      ]),
    ),
  });
  const place = (model: string, x: number, y: number, z: number): Placement => ({
    model,
    x,
    y,
    z,
    turn: 1,
    poi: "test",
  });
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
  const frustum = new THREE.Frustum();
  const look = (x: number, y: number, z: number) => {
    camera.position.set(0, 1.7, 0);
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld(true);
    frustum.setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  };
  const drawn = (props: ReturnType<typeof createProps>) =>
    (props.root.children as THREE.InstancedMesh[]).filter(
      (m) => m.isInstancedMesh && m.visible && m.count > 0,
    );

  it("draws a model whose instances are all behind the view not at all", async () => {
    // "yard": a cluster 60 m east; "lamp": a ring round the camera.
    const placements = [
      ...Array.from({ length: 12 }, (_, i) => place("yard", 60 + (i % 4) * 3, 0, (i >> 2) * 3)),
      ...Array.from({ length: 12 }, (_, i) =>
        place("lamp", Math.cos(i / 2) * 40, 0, Math.sin(i / 2) * 40),
      ),
    ];
    const props = createProps(placements, manifest(["yard", "lamp"]), boxLoader(2, 0), {
      preload: true,
    });
    await props.ready;
    look(-100, 1.7, 0); // west: the yard is behind
    props.update(camera, true);
    const seen = (id: string) =>
      drawn(props)
        .filter((m) => m.name.startsWith(id))
        .some((m) => m.frustumCulled && frustum.intersectsObject(m));
    // Selected by distance (its LOD is chosen, its textures warmed) and not drawn: behind the
    // view. (Until 2026-12-01 its mesh held the instances and was culled by its sphere; since
    // the view cut, view-guard.ts, the instances behind the view are not in the mesh at all.)
    expect(props.levelOf(0)).toBeGreaterThanOrEqual(0);
    expect(drawn(props).some((m) => m.name.startsWith("yard"))).toBe(false);
    expect(seen("yard")).toBe(false);
    expect(seen("lamp")).toBe(true);
    // Of the ring round the camera, the lamps behind it are left out too.
    const lamps = drawn(props)
      .filter((m) => m.name.startsWith("lamp"))
      .reduce((n, m) => Math.max(n, m.count), 0);
    expect(lamps).toBeGreaterThan(0);
    expect(lamps).toBeLessThan(12);
    look(100, 1.7, 0); // east: the yard is ahead
    props.update(camera); // (every frame in the game: the view has left its guard)
    expect(seen("yard")).toBe(true);
    props.dispose();
  });

  it("preload far: Ready without the near LODs, streamed after it nearest first, compiled before drawn (audit H2)", async () => {
    const asked: string[] = [];
    const base = boxLoader(2, 0);
    const loader = {
      loadAsync: async (file: string) => {
        asked.push(file);
        return base.loadAsync(file);
      },
    } as unknown as GLTFLoader;
    const props = createProps(
      [place("near", 10, 0, 0), place("far", 900, 0, 0)],
      manifest(["near", "far"]),
      loader,
      { preload: "far" },
    );
    await props.ready;
    expect(asked.filter((f) => f.includes(".lod0.")).length).toBe(0);
    expect(props.stats().loadedFiles).toBe(4);
    look(1, 0, 0);
    // (The view asks for the near LOD by it at once; it is not drawn until compiled.)
    props.update(camera, true);
    const compiled: THREE.Object3D[] = [];
    const renderer = {
      compileAsync: async (o: THREE.Object3D) => void compiled.push(o),
    } as unknown as THREE.WebGLRenderer;
    await props.stream(renderer, camera, new THREE.Scene());
    // Both near LODs, the one by the camera first, each compiled.
    expect(asked.filter((f) => f.includes(".lod0."))).toEqual(["/near.lod0.glb", "/far.lod0.glb"]);
    expect(props.stats().loadedFiles).toBe(6);
    expect(compiled.length).toBeGreaterThanOrEqual(2);
    props.dispose();
  });
  it("streams each near LOD in one compile and lets them go live one at a time, after frames in time (staged-loading audit)", async () => {
    // The page's frames, run by hand: each callback asked for is called at the time given.
    let asked: Array<(t: number) => void> = [];
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => asked.push(cb));
    vi.stubGlobal("document", { hidden: false });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const frame = async (t: number) => {
      const now = asked;
      asked = [];
      for (const cb of now) cb(t);
      for (let i = 0; i < 4; i++) await settle();
    };
    try {
      // Three meshes a file, so a compile a mesh and one a LOD differ.
      const threeBoxes = {
        loadAsync: async () => {
          const scene = new THREE.Group();
          for (let k = 0; k < 3; k++)
            scene.add(
              new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()),
            );
          return { scene };
        },
      } as unknown as GLTFLoader;
      const props = createProps(
        [place("a", 10, 0, 0), place("b", 20, 0, 0), place("c", 30, 0, 0)],
        manifest(["a", "b", "c"]),
        threeBoxes,
        { preload: "far" },
      );
      await props.ready;
      const before = props.stats().loadedFiles;
      look(1, 0, 0);
      props.update(camera, true);
      const compiled: THREE.Object3D[] = [];
      // The scene three compiles against: its lights among many other objects, one switched
      // off and one inside a hidden group.
      const scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight(),
        off = new THREE.PointLight(),
        boxed = new THREE.PointLight(),
        box = new THREE.Group();
      off.visible = false;
      box.visible = false;
      box.add(boxed);
      scene.add(sun, off, box);
      for (let i = 0; i < 200; i++) scene.add(new THREE.Mesh());
      const walks = vi.spyOn(scene, "traverse");
      /** What three's own walk for the lights (traverseVisible) meets during each compile. */
      const met: THREE.Object3D[][] = [];
      const renderer = {
        compileAsync: async (o: THREE.Object3D, _c: THREE.Camera, target: THREE.Scene) => {
          const seen: THREE.Object3D[] = [];
          target.traverseVisible((x) => void seen.push(x));
          met.push(seen);
          compiled.push(o);
        },
      } as unknown as THREE.WebGLRenderer;
      let done = false;
      void props.stream(renderer, camera, scene).then(() => (done = true));
      for (let i = 0; i < 4; i++) await settle();
      // One compile a near LOD (and one more for its fading twins where it fades), each over
      // all three of that LOD's meshes: not one a mesh.
      expect([3, 6]).toContain(compiled.length);
      // Each compile met the scene's shown lights and nothing else of it (three walks every
      // visible object for them otherwise), from one walk of the scene for all of them; and
      // the scene's own walk is its own again afterwards.
      for (const seen of met) expect(seen).toEqual([sun]);
      expect(walks).toHaveBeenCalledTimes(1);
      expect(Object.hasOwn(scene, "traverseVisible")).toBe(false);
      const whole: THREE.Object3D[] = [];
      scene.traverseVisible((x) => void whole.push(x));
      expect(whole).toHaveLength(202);
      for (const o of compiled) {
        const seen: THREE.Object3D[] = [];
        o.traverse((m) => void seen.push(m));
        expect((o as THREE.Mesh).isMesh).toBeFalsy();
        expect(seen).toHaveLength(3);
        expect(seen.every((m) => (m as THREE.InstancedMesh).isInstancedMesh)).toBe(true);
        // Waiting for its compile and its turn it is no part of the draw: it has no instance,
        // and three's own cull would let it through (a sphere of radius -1 round the origin
        // passes whenever the origin is a metre inside the view), buffers, programs and all.
        const toOrigin = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);
        toOrigin.position.set(0, 0, 50);
        toOrigin.lookAt(0, 0, 0);
        toOrigin.updateMatrixWorld();
        toOrigin.updateProjectionMatrix();
        const view = new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(
            toOrigin.projectionMatrix,
            toOrigin.matrixWorldInverse,
          ),
        );
        for (const m of seen as THREE.InstancedMesh[]) {
          expect(m.count).toBe(0);
          expect(view.intersectsObject(m)).toBe(true);
          expect(m.visible).toBe(false);
        }
      }
      // None is live before a frame is drawn; then one each time a frame comes in time after
      // the one before it (two frames a turn). (Frame times on the page's clock.)
      const T = performance.now();
      expect(props.stats().loadedFiles).toBe(before);
      await frame(T);
      expect(props.stats().loadedFiles).toBe(before);
      await frame(T + 16);
      expect(props.stats().loadedFiles).toBe(before + 1);
      // It is drawn from that moment, with no pass over the island asked for: its own model
      // was selected again, and the two still waiting are not in the draw.
      const lods = new Map<THREE.Object3D, THREE.InstancedMesh[]>();
      for (const o of compiled) {
        const meshes: THREE.InstancedMesh[] = [];
        o.traverse((m) => void meshes.push(m as THREE.InstancedMesh));
        lods.set(meshes[0]!, meshes);
      }
      const drawn = [...lods.values()].filter((ms) => ms.every((m) => m.visible && m.count === 1));
      const waiting = [...lods.values()].filter((ms) => ms.every((m) => !m.visible && !m.count));
      expect(lods.size).toBe(3);
      expect(drawn).toHaveLength(1);
      expect(waiting).toHaveLength(2);
      // The next turn: a slow frame (90 ms after the one before) does not count.
      await frame(T + 32);
      await frame(T + 122);
      expect(props.stats().loadedFiles).toBe(before + 1);
      await frame(T + 138);
      expect(props.stats().loadedFiles).toBe(before + 2);
      // A hidden page draws nothing: the rest go live at once.
      vi.stubGlobal("document", { hidden: true });
      await frame(T + 154);
      for (let i = 0; i < 8; i++) await settle();
      expect(props.stats().loadedFiles).toBe(before + 3);
      expect(done).toBe(true);
      props.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("streams what is far from the view at a calm pace, and what the view is near at once (final optimisation pass)", async () => {
    let asked: Array<(t: number) => void> = [];
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => asked.push(cb));
    vi.stubGlobal("document", { hidden: false });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const frame = async (t: number) => {
      const now = asked;
      asked = [];
      for (const cb of now) cb(t);
      for (let i = 0; i < 4; i++) await settle();
    };
    try {
      // Three models 3 km from the view: nothing there is waited for.
      const props = createProps(
        [place("a", 3000, 0, 0), place("b", 3010, 0, 0), place("c", 3020, 0, 0)],
        manifest(["a", "b", "c"]),
        boxLoader(1, 0),
        { preload: "far" },
      );
      await props.ready;
      const before = props.stats().loadedFiles;
      look(1, 0, 0);
      props.update(camera, true);
      const renderer = { compileAsync: async () => {} } as unknown as THREE.WebGLRenderer;
      void props.stream(renderer, camera, new THREE.Scene());
      for (let i = 0; i < 4; i++) await settle();
      // The first goes live as any does: two frames in time.
      let t = performance.now();
      await frame(t);
      await frame((t += 7));
      expect(props.stats().loadedFiles).toBe(before + 1);
      // The next not on the frames straight after it, however smooth (a 144 Hz screen's)…
      const went = performance.now();
      for (let i = 0; i < 4; i++) await frame((t += 7));
      expect(t - went).toBeLessThan(50);
      expect(props.stats().loadedFiles).toBe(before + 1);
      // … but once 60 ms have gone by since the one before.
      await frame((t = went + 64));
      await frame((t += 7));
      expect(props.stats().loadedFiles).toBe(before + 2);
      // The view comes to the last one's door: wanted now, live on the next frames in time.
      camera.position.set(3020, 1.7, 5);
      camera.updateMatrixWorld(true);
      props.update(camera, true);
      await frame((t += 7));
      await frame((t += 7));
      expect(performance.now() - went).toBeLessThan(120);
      expect(props.stats().loadedFiles).toBe(before + 3);
      props.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps every drawn instance inside its mesh's cull sphere, geometry and turn included", async () => {
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
    const placements = Array.from({ length: 300 }, (_, i) =>
      place(i % 3 ? "a" : "b", (random() - 0.5) * 1800, random() * 80, (random() - 0.5) * 1800),
    ).map((p, i) => ({ ...p, turn: i % 4 }));
    // The geometry stands 9 m off the model's origin: the sphere must cover it at every turn.
    const props = createProps(placements, manifest(["a", "b"]), boxLoader(4, 9), { preload: true });
    await props.ready;
    look(0, 0, -100);
    props.update(camera, true);
    const corner = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    let checked = 0;
    for (const mesh of drawn(props)) {
      const sphere = mesh.boundingSphere!;
      expect(sphere.radius).toBeGreaterThan(0);
      const box = mesh.geometry.boundingBox!;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        for (const [x, y, z] of [
          [box.min.x, box.min.y, box.min.z],
          [box.max.x, box.max.y, box.max.z],
          [box.min.x, box.max.y, box.max.z],
          [box.max.x, box.min.y, box.min.z],
        ] as const) {
          corner.set(x, y, z).applyMatrix4(matrix);
          expect(corner.distanceTo(sphere.center)).toBeLessThanOrEqual(sphere.radius + 1e-6);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
    props.dispose();
  });
});

describe("BR props follow the camera up and down (owner, 2026-11-14: houses from the parachute)", () => {
  const loader = {
    loadAsync: async () => {
      const scene = new THREE.Group();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(8, 6, 8), new THREE.MeshStandardMaterial()));
      return { scene };
    },
  } as unknown as GLTFLoader;
  const manifest = (cls: string): ModelManifest => ({
    models: {
      house: {
        class: cls,
        size: [8, 6, 8],
        lods: [0, 1, 2].map((l) => ({ file: `/house.lod${l}.glb`, tris: 12 })),
      },
    },
  });
  // (More than BATCH_MAX_PLACEMENTS, so the far LOD is an instanced mesh here, not a batch.)
  const N = 36;
  const town = (): Placement[] =>
    Array.from({ length: N }, (_, i) => ({
      model: "house",
      x: ((i % 6) - 2.5) * 8,
      y: 0,
      z: (Math.floor(i / 6) - 2.5) * 8,
      turn: 0,
      poi: "test",
    }));
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 9000);
  /** Stand at a point, looking at the town: only what can be in view is drawn (view-guard.ts). */
  const at = (x: number, y: number, z: number) => {
    camera.position.set(x, y, z);
    camera.lookAt(0, 3, 0);
    camera.updateMatrixWorld(true);
  };
  /** Instances drawn per LOD (0, 1, 2). */
  const drawn = (props: ReturnType<typeof createProps>) =>
    [0, 1, 2].map((l) =>
      (props.root.children as THREE.InstancedMesh[])
        .filter((m) => m.name === `house.lod${l}` && m.visible)
        .reduce((n, m) => n + m.count, 0),
    );
  /** Frames of the spread reselect, as the game calls it. */
  const frames = (props: ReturnType<typeof createProps>, n = 30) => {
    for (let i = 0; i < n; i++) props.update(camera);
  };

  it("holds a LOD past its ring on the way out and takes the finer one at the ring on the way in", async () => {
    // Houses on one spot (more than a batch takes, see N): `prop` is near to 70 m, middle to 250 m.
    const one: Placement[] = Array.from({ length: N }, () => ({
      model: "house",
      x: 0,
      y: 0,
      z: 0,
      turn: 0 as const,
      poi: "test",
    }));
    const props = createProps(one, manifest("prop"), loader, { preload: true });
    await props.ready;
    const from = (d: number) => {
      at(d, 0, 0);
      props.update(camera, true);
      return drawn(props).indexOf(N);
    };
    // (Each step is over the 8 m a reselect waits for.)
    expect(from(60)).toBe(0);
    expect(70 * LOD_HYSTERESIS).toBeGreaterThan(74);
    expect(from(74)).toBe(0); // past the ring, inside the margin: held
    expect(from(84)).toBe(1);
    expect(from(72)).toBe(1); // back inside the margin: no flip
    expect(from(60)).toBe(0); // inside the ring on the way in
    expect(from(200)).toBe(1); // well past the margin: the near LOD is not held that far
    expect(from(250 * LOD_HYSTERESIS - 1)).toBe(1);
    expect(from(250 * LOD_HYSTERESIS + 9)).toBe(2);
    // The far ring is not stretched: the model ends where it always did.
    expect(from(990)).toBe(2);
    expect(from(1001)).toBe(-1);
    props.dispose();
  });

  it("reselects on a fall straight down, not only on sideways movement", async () => {
    // `prop`: near to 70 m, middle to 250 m, far to 1000 m, the same at every view distance.
    const props = createProps(town(), manifest("prop"), loader, { preload: true });
    await props.ready;
    at(0, 1200, 0);
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, 0, 0]); // out of range from 1.2 km up
    // Down in steps shorter than a jump, never moving sideways.
    for (let y = 1100; y >= 600; y -= 100) {
      at(0, y, 0);
      frames(props);
    }
    expect(drawn(props)).toEqual([0, 0, N]);
    for (let y = 500; y >= 200; y -= 100) {
      at(0, y, 0);
      frames(props);
    }
    expect(drawn(props)).toEqual([0, N, 0]);
    at(0, 100, 0);
    frames(props);
    at(0, 30, 0);
    frames(props);
    expect(drawn(props)).toEqual([N, 0, 0]);
    // And back up (a lift, a rope): the same in the other direction.
    at(0, 120, 0);
    frames(props);
    expect(drawn(props)).toEqual([0, N, 0]);
    props.dispose();
  });

  it("finishes a pass at once after a long drop, as after a teleport", async () => {
    const props = createProps(town(), manifest("prop"), loader, { preload: true });
    await props.ready;
    at(0, 900, 0);
    props.update(camera, true);
    at(0, 10, 0);
    props.update(camera); // one frame
    expect(drawn(props)).toEqual([N, 0, 0]);
    props.dispose();
  });

  it("hands houses to their far LOD at the same distance from the air as on foot", async () => {
    // `dwelling`: near to 100 m, middle to 600 m, far to 4 km. Until 2026-11-23 the middle LOD
    // was kept twice as far from the air (AIR_VIEW.reach 2), because a far LOD was one flat
    // colour, "a pale dot, not a house". A far LOD is the near model's five views now
    // (build_facades.mjs --far): from the canopy the two read the same, and the middle one's
    // geometry is what sparkles there. A third of a million triangles less over Northstar.
    expect(AIR_VIEW.reach).toBe(1);
    const ring = RINGS["dwelling"]!;
    const far = ring[1] * 1.5; // past the middle ring
    const props = createProps(town(), manifest("dwelling"), loader, {
      preload: true,
      ground: () => 0,
    });
    await props.ready;
    at(far, 1.7, 0); // on foot
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, 0, N]);
    at(far * 0.8, far * 0.6, 0); // the same distance, 540 m up
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, 0, N]);
    // Inside the middle ring it is the middle LOD from any height.
    at(ring[1] * 0.8 * 0.8, ring[1] * 0.8 * 0.6, 0);
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, N, 0]);
    // Never past the far ring, and props that are cover keep their rings in the air.
    const cover = createProps(town(), manifest("prop"), loader, { preload: true, ground: () => 0 });
    await cover.ready;
    at(300, 400, 0); // 500 m: past `prop`'s middle ring of 250 m
    cover.update(camera, true);
    expect(
      (cover.root.children as THREE.InstancedMesh[])
        .filter((m) => m.name === "house.lod1" && m.visible)
        .reduce((n, m) => n + m.count, 0),
    ).toBe(0);
    props.dispose();
    cover.dispose();
  });

  it("hands a block of storeys to its far LOD early from the air, and only from the air", async () => {
    // `building`: near to 220 m, middle to 800 m. A storey marked `air: "far"`, 500 m off.
    const storeys: ModelManifest = {
      models: { house: { ...manifest("building").models["house"]!, air: "far" } },
    };
    const props = createProps(town(), storeys, loader, { preload: true, ground: () => 0 });
    await props.ready;
    at(500, 1.7, 0); // on foot: the middle LOD, as ever
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, N, 0]);
    at(400, 300, 0); // the same distance from 300 m up: its flat far LOD
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, 0, N]);
    at(200, 180, 0); // inside AIR_FLAT.mid the middle LOD is back
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, N, 0]);
    // On the roof of the tallest tower (under AIR_FLAT.from) nothing changes.
    at(500, AIR_FLAT.from - 10, 0);
    props.update(camera, true);
    expect(drawn(props)).toEqual([0, N, 0]);
    // A building without the mark keeps its middle LOD from the air.
    const plain = createProps(town(), manifest("building"), loader, {
      preload: true,
      ground: () => 0,
    });
    await plain.ready;
    at(400, 300, 0);
    plain.update(camera, true);
    expect(drawn(plain)).toEqual([0, N, 0]);
    props.dispose();
    plain.dispose();
  });
});
