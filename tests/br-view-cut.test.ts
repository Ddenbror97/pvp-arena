import { readFileSync } from "node:fs";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { createProps, type ModelManifest } from "@/lib/fps/br/props-renderer";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { createViewGuard, VIEW_GUARD } from "@/lib/fps/br/view-guard";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * The view cut (final GPU audit, 2026-12-01): buildings and props are selected by distance all
 * round the camera, and only what can be in view goes to the GPU (view-guard.ts).
 *
 * What must hold, every frame, however the view moves: nothing that can be in view is missing.
 */

/** A seeded random number in [0, 1). */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const frustumOf = (camera: THREE.Camera) =>
  new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
/**
 * Whether a ball reaches into the view: exactly, by the view's nearest point to its centre
 * (Dykstra's projections onto the six half-spaces). Three's own test, plane by plane, also
 * passes balls beside an edge or behind the camera that reach no point of the view; those
 * cannot be seen and need not be drawn.
 */
const reaches = (frustum: THREE.Frustum, ball: THREE.Sphere) => {
  const c = ball.center;
  let inside = true;
  for (const plane of frustum.planes) {
    const d = plane.distanceToPoint(c);
    if (d < -ball.radius) return false;
    if (d < 0) inside = false;
  }
  if (inside) return true;
  const x = [c.x, c.y, c.z];
  const carry = frustum.planes.map(() => [0, 0, 0]);
  for (let round = 0; round < 80; round++)
    frustum.planes.forEach((plane, i) => {
      const y = [x[0]! + carry[i]![0]!, x[1]! + carry[i]![1]!, x[2]! + carry[i]![2]!];
      const n = plane.normal;
      const d = n.x * y[0]! + n.y * y[1]! + n.z * y[2]! + plane.constant;
      const to = d < 0 ? [y[0]! - d * n.x, y[1]! - d * n.y, y[2]! - d * n.z] : y;
      carry[i] = [y[0]! - to[0]!, y[1]! - to[1]!, y[2]! - to[2]!];
      x[0] = to[0]!;
      x[1] = to[1]!;
      x[2] = to[2]!;
    });
  // (Short of the surface by a hair: the projections stop a little outside the view.)
  return Math.hypot(x[0]! - c.x, x[1]! - c.y, x[2]! - c.z) < ball.radius * 0.999 - 0.01;
};

describe("the view guard", () => {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 14000);
  const look = (x: number, y: number, z: number, yaw: number, pitch: number, roll = 0) => {
    camera.position.set(x, y, z);
    camera.rotation.set(pitch, yaw, roll, "YXZ");
    camera.updateMatrixWorld(true);
  };

  it("holds everything the view can take in while the view stays inside it", () => {
    const next = random(7);
    const ball = new THREE.Sphere();
    let held = 0,
      left = 0,
      inView = 0,
      outside = 0;
    for (let round = 0; round < 300; round++) {
      const guard = createViewGuard();
      camera.fov = 20 + next() * 80;
      camera.aspect = 1 + next() * 2;
      camera.clearViewOffset();
      if (round % 7 === 0) camera.setViewOffset(1920, 1080, 300, 200, 1280, 720);
      camera.updateProjectionMatrix();
      const x = (next() - 0.5) * 4000,
        y = next() * 300,
        z = (next() - 0.5) * 4000;
      const yaw = next() * Math.PI * 2,
        pitch = (next() - 0.5) * 2.6,
        roll = round % 5 === 0 ? (next() - 0.5) * 0.6 : 0;
      look(x, y, z, yaw, pitch, roll);
      expect(guard.holds(camera)).toBe(false); // never stood
      guard.set(camera);
      expect(guard.holds(camera)).toBe(true);
      // The balls: all round the camera, near and far, small and large.
      const balls: Array<[number, number, number, number]> = [];
      for (let k = 0; k < 400; k++) {
        const far = k % 3 === 0 ? 40 : 1500;
        balls.push([
          x + (next() - 0.5) * 2 * far,
          y + (next() - 0.5) * 0.4 * far,
          z + (next() - 0.5) * 2 * far,
          next() * (k % 4 === 0 ? 60 : 8),
        ]);
      }
      // The view moves about: a little, more, and far past the margin.
      for (let step = 0; step < 12; step++) {
        const turn = (next() - 0.5) * (step < 8 ? 0.9 : 6),
          tilt = (next() - 0.5) * (step < 8 ? 0.6 : 2),
          walk = (next() - 0.5) * (step < 8 ? 10 : 80);
        if (step % 5 === 4) {
          camera.fov = 20 + next() * 80; // aiming in and out again
          camera.updateProjectionMatrix();
        }
        look(
          x + Math.sin(yaw) * walk + (next() - 0.5) * 3,
          y + (next() - 0.5) * 3,
          z + Math.cos(yaw) * walk + (next() - 0.5) * 3,
          yaw + turn,
          Math.max(-1.5, Math.min(1.5, pitch + tilt)),
          roll,
        );
        if (!guard.holds(camera)) {
          left++;
          continue;
        }
        held++;
        const frustum = frustumOf(camera);
        for (const [bx, by, bz, r] of balls) {
          ball.center.set(bx, by, bz);
          ball.radius = r;
          if (!reaches(frustum, ball)) {
            if (!guard.has(bx, by, bz, r)) outside++;
            continue;
          }
          inView++;
          expect(guard.has(bx, by, bz, r)).toBe(true);
        }
      }
    }
    // Both happened, and often: the view staying inside its guard and leaving it; and the guard
    // does leave things out.
    expect(held).toBeGreaterThan(800);
    expect(left).toBeGreaterThan(800);
    expect(inView).toBeGreaterThan(50_000);
    expect(outside).toBeGreaterThan(100_000);
  });

  it("is left by a turn past its margin, a step back, a wider view and a long walk", () => {
    camera.fov = 75;
    camera.aspect = 16 / 9;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const guard = createViewGuard();
    const stand = () => {
      look(100, 10, -50, 0.3, -0.1);
      guard.set(camera);
    };
    stand();
    const deg = Math.PI / 180;
    // Looking about within the margin: held (and nothing stands it again).
    for (const [turn, tilt] of [
      [23, 0],
      [-23, 0],
      [0, 23],
      [0, -23],
      [12, 12],
    ] as const) {
      look(100, 10, -50, 0.3 + turn * deg, -0.1 + tilt * deg);
      expect(guard.holds(camera)).toBe(true);
    }
    expect(guard.stood()).toBe(1);
    for (const [turn, tilt] of [
      [27, 0],
      [-27, 0],
      [0, 32],
      [0, -32],
      [180, 0],
    ] as const) {
      look(100, 10, -50, 0.3 + turn * deg, -0.1 + tilt * deg);
      expect(guard.holds(camera)).toBe(false);
    }
    // Forward (the view's forward is −z turned by the yaw): inside the pyramid for as long as
    // the guard lets a walk go on; back out of it: not past the slack.
    const forward = (m: number) =>
      look(100 - Math.sin(0.3) * m, 10, -50 - Math.cos(0.3) * m, 0.3, -0.1);
    forward(VIEW_GUARD.travel - 1);
    expect(guard.holds(camera)).toBe(true);
    forward(VIEW_GUARD.travel + 1);
    expect(guard.holds(camera)).toBe(false);
    forward(-(VIEW_GUARD.back - 0.5));
    expect(guard.holds(camera)).toBe(true);
    forward(-(VIEW_GUARD.back + 1.5));
    expect(guard.holds(camera)).toBe(false);
    // Aiming in narrows the view (held); a much wider view is not inside the guard.
    look(100, 10, -50, 0.3, -0.1);
    camera.fov = 55;
    camera.updateProjectionMatrix();
    expect(guard.holds(camera)).toBe(true);
    camera.fov = 140;
    camera.updateProjectionMatrix();
    expect(guard.holds(camera)).toBe(false);
    // Through a scope the guard is stood again, round the scope's view: it holds far less.
    camera.fov = 75;
    camera.updateProjectionMatrix();
    stand();
    const left = [100 - 292.5, 10, -50 - 66.5, 5] as const; // 300 m away, 60° left of the view
    expect(guard.has(...left)).toBe(true);
    camera.fov = 15;
    camera.updateProjectionMatrix();
    expect(guard.holds(camera)).toBe(false);
    guard.set(camera);
    expect(guard.holds(camera)).toBe(true);
    expect(guard.has(...left)).toBe(false);
    expect(guard.has(100 - Math.sin(0.3) * 300, 10, -50 - Math.cos(0.3) * 300, 5)).toBe(true);
    camera.fov = 75; // the scope lowered: the wide view is not inside the scope's guard
    camera.updateProjectionMatrix();
    expect(guard.holds(camera)).toBe(false);
  });

  it("leaves out what is behind and beside the view, and nothing when it is off", () => {
    camera.fov = 75;
    camera.aspect = 16 / 9;
    camera.updateProjectionMatrix();
    const guard = createViewGuard();
    expect(guard.has(0, 0, 500, 1)).toBe(true); // not stood yet: everything
    look(0, 2, 0, 0, 0); // looking down −z
    guard.set(camera);
    expect(guard.has(0, 2, -300, 5)).toBe(true); // ahead
    expect(guard.has(0, 2, 300, 5)).toBe(false); // behind
    expect(guard.has(0, 2, 30, 40)).toBe(true); // behind, but it reaches round the camera
    expect(guard.has(-800, 2, -100, 5)).toBe(false); // far to the left, a little ahead
    expect(guard.has(-300, 2, -300, 5)).toBe(true); // 45° to the left: in view
    expect(guard.has(0, 900, -200, 5)).toBe(false); // high overhead
    guard.enable(false);
    expect(guard.holds(camera)).toBe(false); // stood again at the next frame
    guard.set(camera);
    expect(guard.holds(camera)).toBe(true);
    for (const z of [-300, 300]) expect(guard.has(0, 2, z, 5)).toBe(true);
    look(0, 2, 0, 3, 0);
    expect(guard.holds(camera)).toBe(true); // off: any view
    guard.enable(true);
    expect(guard.holds(camera)).toBe(false);
    // A view that is not a perspective: everything, as if off.
    const flat = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    flat.updateMatrixWorld(true);
    guard.set(flat);
    expect(guard.has(0, 2, 300, 5)).toBe(true);
    expect(guard.holds(flat)).toBe(true);
    expect(guard.holds(camera)).toBe(false);
  });
});

describe("buildings and props cut to the view", async () => {
  const buffer = (path: string) => {
    const b = readFileSync(path);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
  const hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  const manifest = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.models}`, "utf8"),
  ) as ModelManifest;
  const layout = buildIsland(hf, cover, meta, collision).layout;
  /** Every model a box of its own size, standing on its origin. */
  const sizeOf = (id: string) => {
    const [w, h, d] = manifest.models[id]!.size as [number, number, number];
    return [Math.max(w, 0.1), Math.max(h, 0.1), Math.max(d, 0.1)] as const;
  };
  const loader = {
    loadAsync: async (file: string) => {
      const id = file.split("/").pop()!.split(".")[0]!;
      const [w, h, d] = sizeOf(id);
      const scene = new THREE.Group();
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(0, h / 2, 0);
      scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: id })));
      return { scene };
    },
  } as unknown as GLTFLoader;
  /** How far a model reaches from its origin, as the renderer works it out for its box. */
  const reach = new Map<string, number>();
  for (const id of Object.keys(manifest.models)) {
    const [w, h, d] = sizeOf(id);
    reach.set(id, h / 2 + Math.hypot(w, h, d) / 2 + 1e-3);
  }
  const downtown = meta.pois.find((p) => p.id === "downtown")!;
  const northstar = meta.pois.find((p) => p.id === "northstar-town")!;

  // Each place a number: what is drawn is told apart by where it stands.
  const key = (x: number, y: number, z: number) =>
    `${Math.fround(x)}:${Math.fround(y)}:${Math.fround(z)}`;
  const placeOf = new Map<string, number>();
  const place = new Int32Array(layout.length);
  layout.forEach((p, i) => {
    const k = key(p.x, p.y, p.z);
    if (!placeOf.has(k)) placeOf.set(k, placeOf.size);
    place[i] = placeOf.get(k)!;
  });

  let clock = 0;
  beforeAll(() => {
    // The pass is spread over frames by the clock: every look at it costs a fixed time here.
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.006));
  });
  afterAll(() => vi.restoreAllMocks());

  const props = createProps(layout, manifest, loader, {
    preload: true,
    ground: (x, z) => hf.heightAt(x, z),
  });
  await props.ready;
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 14000);
  const view = (x: number, z: number, yaw: number, pitch = 0, up = 1.7) => {
    camera.position.set(x, hf.heightAt(x, z) + up, z);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateMatrixWorld(true);
  };
  const matrix = new THREE.Matrix4();
  /** How many instances are drawn at each place now (every mesh and batch of the renderer). */
  const drawn = () => {
    const have = new Int16Array(placeOf.size);
    let total = 0;
    const put = (e: ArrayLike<number>, at: number) => {
      const id = placeOf.get(`${e[at + 12]}:${e[at + 13]}:${e[at + 14]}`);
      expect(id).toBeDefined();
      have[id!]!++;
      total++;
    };
    for (const o of props.root.children) {
      if (!o.visible) continue;
      const batch = o as THREE.BatchedMesh;
      if (batch.isBatchedMesh) {
        for (let i = 0; i < batch.instanceCount; i++) {
          if (!batch.getVisibleAt(i)) continue;
          batch.getMatrixAt(i, matrix);
          put(matrix.elements, 0);
        }
        continue;
      }
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) continue;
      for (let i = 0; i < mesh.count; i++) put(mesh.instanceMatrix.array, i * 16);
    }
    return { have, total };
  };
  /** How many placements are selected at each place, and how many of them can be in view. */
  const ball = new THREE.Sphere();
  const wanted = () => {
    const selected = new Int16Array(placeOf.size),
      inView = new Int16Array(placeOf.size);
    const frustum = frustumOf(camera);
    let total = 0,
      seen = 0;
    layout.forEach((p, i) => {
      // (A placement changing LOD is drawn in the LOD it fades out of too: lod-fade.ts.)
      if (props.fadingFrom(i) >= 0) selected[place[i]!]!++;
      if (props.levelOf(i) < 0) return;
      selected[place[i]!]!++;
      total++;
      ball.center.set(p.x, p.y, p.z);
      ball.radius = reach.get(p.model)!;
      if (!reaches(frustum, ball)) return;
      inView[place[i]!]!++;
      seen++;
    });
    return { selected, inView, total, seen };
  };
  /**
   * This frame: everything that can be in view is drawn, and nothing that is not selected (in
   * its LOD, and in the one it is fading out of while it changes).
   */
  const check = () => {
    const { have, total } = drawn();
    const want = wanted();
    let missing = 0,
      extra = 0;
    for (let k = 0; k < have.length; k++) {
      if (have[k]! < want.inView[k]!) missing++;
      if (have[k]! > want.selected[k]!) extra++;
    }
    expect(missing).toBe(0);
    expect(extra).toBe(0);
    return { drawn: total, selected: want.total, inView: want.seen };
  };

  it("draws all that can be in view through turns, flicks, walks, aiming and a jump", () => {
    const next = random(11);
    let x = downtown.x,
      z = downtown.z,
      yaw = 0,
      pitch = 0;
    view(x, z, yaw);
    props.update(camera, true);
    const still = check();
    // It does cut: in a town well under two thirds of what is selected is drawn.
    expect(still.selected).toBeGreaterThan(3000);
    expect(still.drawn).toBeLessThan(still.selected * 0.66);
    expect(still.drawn).toBeGreaterThanOrEqual(still.inView);
    const stood = () => props.stats().guardStood;
    const before = stood();
    let frames = 0,
      drawnSum = 0,
      selectedSum = 0;
    const frame = () => {
      view(x, z, yaw, pitch);
      props.update(camera);
      const r = check();
      frames++;
      drawnSum += r.drawn;
      selectedSum += r.selected;
    };
    // A slow full turn, a fast one, and looking up and down.
    for (let f = 0; f < 90; f++, yaw += (4 * Math.PI) / 180) frame();
    for (let f = 0; f < 24; f++, yaw -= (15 * Math.PI) / 180) frame();
    for (let f = 0; f < 30; f++, pitch = Math.sin(f / 5) * 1.4) frame();
    pitch = 0;
    // Walking forward, backward and sideways across the town (the passes run meanwhile).
    for (let f = 0; f < 120; f++) {
      const way = f < 50 ? 0 : f < 85 ? Math.PI : Math.PI / 2;
      x -= Math.sin(yaw + way) * 0.45;
      z -= Math.cos(yaw + way) * 0.45;
      yaw += (next() - 0.5) * 0.08;
      frame();
    }
    // Mouse flicks: any direction from one frame to the next.
    for (let f = 0; f < 60; f++) {
      yaw = next() * Math.PI * 2;
      pitch = (next() - 0.5) * 2.4;
      frame();
    }
    pitch = 0;
    // Aiming in and out, and a wide view.
    for (const fov of [75, 40, 15, 15, 40, 75, 100, 75]) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      yaw += 0.2;
      frame();
    }
    // A jump across the island (a respawn, a spectated player) and a fall from the plane.
    x = northstar.x;
    z = northstar.z;
    frame();
    for (let f = 0; f < 20; f++, yaw += 0.3) frame();
    for (let f = 0; f < 30; f++) {
      view(x, z, yaw, -1.2, 600 - f * 19);
      props.update(camera);
      check();
      yaw += 0.21;
    }
    // The guard was stood again and again, and far from every frame.
    expect(stood() - before).toBeGreaterThan(60);
    expect(stood() - before).toBeLessThan(frames * 0.75);
    expect(drawnSum).toBeLessThan(selectedSum * 0.7);
  }, 180_000);

  it("draws what a pass with the guard as it stands would have written, in its order", () => {
    view(downtown.x, downtown.z, 0.4);
    props.update(camera, true);
    // Turns that stand the guard again, with no pass in between.
    const lists = () =>
      props.root.children
        .filter((o) => o.visible && (o as THREE.InstancedMesh).isInstancedMesh)
        .map((o) => {
          const m = o as THREE.InstancedMesh;
          return [m.name, m.count, Array.from(m.instanceMatrix.array.subarray(0, m.count * 16))];
        });
    const batched = () =>
      props.root.children
        .filter((o) => (o as THREE.BatchedMesh).isBatchedMesh)
        .map((o) => {
          const b = o as THREE.BatchedMesh;
          const on: number[] = [];
          for (let i = 0; i < b.instanceCount; i++) if (b.getVisibleAt(i)) on.push(i);
          return on;
        });
    for (const yaw of [1.1, 2.6, 4.4, 5.9, 0.9, 3.3]) {
      const stoodBefore = props.stats().guardStood;
      view(downtown.x, downtown.z, yaw);
      props.update(camera);
      expect(props.stats().guardStood).toBe(stoodBefore + 1);
      const cut = lists(),
        cutBatched = batched();
      // The same view, selected afresh.
      props.setDetailScale(1);
      props.update(camera, true);
      expect(props.stats().guardStood).toBe(stoodBefore + 1);
      expect(lists()).toEqual(cut);
      expect(batched()).toEqual(cutBatched);
    }
  });

  it("off, draws every selected placement wherever the view is, as before", () => {
    view(downtown.x, downtown.z, 0);
    props.update(camera, true);
    const on = check();
    props.setViewCut(false);
    props.update(camera);
    for (const yaw of [0, 2, 4]) {
      view(downtown.x, downtown.z, yaw);
      props.update(camera);
      const { have, total } = drawn();
      const want = wanted();
      expect(total).toBe(want.total);
      expect(Array.from(have)).toEqual(Array.from(want.selected));
    }
    expect(on.drawn).toBeLessThan(on.selected);
    props.setViewCut(true);
    props.update(camera);
    const again = check();
    expect(again.drawn).toBeLessThan(again.selected * 0.66);
  });
});
