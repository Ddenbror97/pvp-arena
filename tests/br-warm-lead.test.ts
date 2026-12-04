import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Placement } from "@/lib/fps/br/layout";
import { createProps, type ModelManifest } from "@/lib/fps/br/props-renderer";

/**
 * Final render audit, 2026-12-03 (owner: "use velocity-aware or predictive preparation",
 * "ensure LODs are ready before they become visible"): a building's near LOD's textures go up
 * as long before the camera reaches its ring in a car as on foot (props-renderer.ts WARM_LEAD).
 * Only when they go up changes: which LOD is drawn, and where, is the same.
 */
describe("the textures ahead of a moving camera", () => {
  let clock = 0;
  beforeAll(() => {
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterAll(() => vi.restoreAllMocks());

  const manifest: ModelManifest = {
    models: {
      // A house as the game has it: rings [100, 600, 4000], its near LOD textured.
      house: {
        class: "building",
        ring: "dwelling",
        size: [10, 8, 10],
        lods: [0, 1, 2].map((k) => ({ file: `/models/house.lod${k}.glb`, tris: 12 })),
      },
    },
  };
  /** The near LOD's picture (the one whose upload is watched). */
  const picture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const loader = {
    loadAsync: async (file: string) => {
      const scene = new THREE.Group();
      const box = new THREE.BoxGeometry(10, 8, 10);
      box.translate(0, 4, 0);
      const near = file.endsWith(".lod0.glb");
      scene.add(
        new THREE.Mesh(box, new THREE.MeshStandardMaterial({ map: near ? picture : null })),
      );
      return { scene };
    },
  } as unknown as GLTFLoader;
  // One house at the origin, the rest kilometres away (none batched: 40 placements).
  const places: Placement[] = [];
  for (let k = 0; k < 40; k++)
    places.push({ model: "house", x: k * 5000, y: 0, z: 0, turn: 0, poi: "t" } as Placement);
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 20000);
  const at = (d: number) => {
    camera.position.set(0, 1.6, d);
    camera.lookAt(0, 1.6, 0);
    camera.updateMatrixWorld(true);
  };

  /** How far from the house the camera was when its near LOD's picture went up. */
  const warmedAt = async (speed: number, warmLead?: number) => {
    const props = createProps(places, manifest, loader, {
      preload: true,
      ...(warmLead === undefined ? {} : { warmLead }),
    });
    await props.ready;
    props.setViewCut(false);
    let uploaded = -1,
      d = 700;
    const renderer = {
      initTexture: (t: THREE.Texture) => {
        if (t === picture && uploaded < 0) uploaded = d;
      },
    } as unknown as THREE.WebGLRenderer;
    at(d);
    props.update(camera, true);
    props.warm(renderer);
    // Toward it at `speed`, a frame every 1/60 s, as the match does: the pass, then the
    // textures ahead (2 ms a frame).
    while (d > 0 && uploaded < 0) {
      clock += 1000 / 60;
      d -= speed / 60;
      at(d);
      props.update(camera);
      props.warm(renderer);
    }
    props.dispose();
    return uploaded;
  };

  it("goes up a few seconds ahead at any speed, not only on foot", async () => {
    /** Seconds between the upload and the camera reaching the ring (100 m). */
    const lead = (speed: number, uploaded: number) => (uploaded - 100) / speed;
    // Without the lead (WARM_AHEAD alone: 1.7 × the ring, 170 m, give or take a pass's 8 m):
    // 11 s before the ring on foot, but 2 s in a car at 33 m/s and 1.2 s at the plane's 59.
    expect(lead(6.5, await warmedAt(6.5, 0))).toBeGreaterThan(9);
    expect(lead(33, await warmedAt(33, 0))).toBeLessThan(2.2);
    expect(lead(59, await warmedAt(59, 0))).toBeLessThan(1.3);
    // With it, also from where the camera will be 3 s on: 5 s in the car, 4 s in the plane.
    expect(lead(6.5, await warmedAt(6.5))).toBeGreaterThan(12);
    expect(lead(33, await warmedAt(33))).toBeGreaterThan(4.5);
    expect(lead(59, await warmedAt(59))).toBeGreaterThan(4);
  });

  it("changes nothing about which LOD is drawn where", async () => {
    // Stopped short of the ring in either case: the middle LOD, lead or none.
    for (const lead of [0, undefined]) {
      const props = createProps(places, manifest, loader, {
        preload: true,
        ...(lead === undefined ? {} : { warmLead: lead }),
      });
      await props.ready;
      props.setViewCut(false);
      let d = 400;
      at(d);
      props.update(camera, true);
      while (d > 120) {
        clock += 1000 / 60;
        d -= 33 / 60;
        at(d);
        props.update(camera);
      }
      expect(props.levelOf(0), String(lead)).toBe(1);
      while (d > 80) {
        clock += 1000 / 60;
        d -= 33 / 60;
        at(d);
        props.update(camera);
      }
      expect(props.levelOf(0), String(lead)).toBe(0);
      props.dispose();
    }
  });
});
