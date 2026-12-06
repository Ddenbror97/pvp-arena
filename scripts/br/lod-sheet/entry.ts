/**
 * LOD sheet: one model's near LOD beside its coarser LODs before and after a revision
 * (art/blender/br/match_prop_lods.mjs), same camera and light, the facade atlas lent as in the
 * game. Driven by capture.mjs.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

type Lod = { file: string; tris: number };
type Manifest = {
  facades?: { atlas: string };
  models: Record<string, { size: number[]; lods: Lod[] }>;
};
declare global {
  interface Window {
    sheet: {
      ready: Promise<unknown>;
      show: (id: string, angle: number, cols: number, label: boolean) => Promise<string[]>;
    };
  }
}

const q = new URLSearchParams(location.search);
const W = Number(q.get("w") ?? 1500),
  H = Number(q.get("h") ?? 340);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const load = (u: string) => fetch(u).then((r) => r.json() as Promise<Manifest>);
const ready = Promise.all([load(q.get("before")!), load(q.get("after")!)]);
let atlas: THREE.Texture | null = null;

function stage() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fb8cc);
  scene.add(new THREE.HemisphereLight(0xc9dcf0, 0x5a5040, 1.2));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.set(-0.55, 0.62, 0.45);
  scene.add(sun);
  return scene;
}

window.sheet = {
  ready,
  async show(id, angle, cols) {
    const [before, after] = await ready;
    if (!atlas && before.facades) {
      atlas = await new THREE.TextureLoader().loadAsync(before.facades.atlas);
      atlas.flipY = false;
      atlas.colorSpace = THREE.SRGBColorSpace;
    }
    const b = before.models[id]!,
      a = after.models[id]!;
    // near | before 1 | after 1 | before 2 | after 2
    const files = [b.lods[0]!];
    for (let l = 1; l < b.lods.length; l++) files.push(b.lods[l]!, a.lods[l]!);
    const shown = files.slice(0, cols);
    const [sx, sy, sz] = b.size as [number, number, number];
    const span = Math.max(sx, sy, sz, 1.2);
    const persp = new THREE.PerspectiveCamera(36, W / cols / H, 0.05, 5000);
    const d = span * 1.55;
    const ang = 0.7 + angle;
    persp.position.set(Math.sin(ang) * d, sy * 0.5 + d * 0.32, Math.cos(ang) * d);
    persp.lookAt(0, sy * 0.42, 0);
    for (const [i, lod] of shown.entries()) {
      const scene = stage();
      const gltf = await loader.loadAsync(lod.file);
      gltf.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && m.name === "facade" && atlas) {
          m.map = atlas;
          m.needsUpdate = true;
        }
      });
      scene.add(gltf.scene);
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(span * 6, span * 6),
        new THREE.MeshStandardMaterial({ color: 0x6f6a5c, roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.01;
      scene.add(ground);
      renderer.setViewport((i * W) / cols, 0, W / cols, H);
      renderer.setScissor((i * W) / cols, 0, W / cols, H);
      renderer.render(scene, persp);
    }
    return shown.map((l) => `${l.file.split("/").pop()} ${l.tris}`);
  },
};
