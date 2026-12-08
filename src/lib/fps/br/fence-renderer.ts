import * as THREE from "three";
import { isWall, type FenceSet } from "./fences";

/**
 * The rail fences breaking (fences.ts): a broken section's placement is hidden in the props
 * renderer (`gone`), and a break seen happening throws its rails as a few planks and splinters
 * that tumble to the ground, lie there a moment and sink out of sight (one instanced draw,
 * reused; opaque, so nothing sorts or blends).
 */
export function createFenceRenderer(
  scene: THREE.Scene,
  set: FenceSet,
  gone: (placement: number) => void,
) {
  const n = set.count;
  const broken = new Uint8Array(n);
  const POOL = 320;
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const pieces = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, POOL);
  // Each piece its fence's colour: the rails' weathered grey, the lots' boards' dark brown
  // (the colours made now, so the draw compiled up front is the one used).
  const RAIL = new THREE.Color(0x8a7a66),
    BOARD = new THREE.Color(0x5e432f);
  for (let i = 0; i < POOL; i++) pieces.setColorAt(i, RAIL);
  pieces.name = "br-fence-pieces";
  pieces.frustumCulled = false;
  pieces.count = 0;
  // (Not drawn at all while nothing flies: no empty draw call every frame.)
  pieces.visible = false;
  pieces.castShadow = false;
  scene.add(pieces);
  type Piece = {
    p: THREE.Vector3;
    v: THREE.Vector3;
    r: THREE.Euler;
    w: THREE.Vector3;
    size: THREE.Vector3;
    floor: number;
    t: number;
    rest: boolean;
    board: boolean;
  };
  const live: Piece[] = [];
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler(),
    s = new THREE.Vector3();
  const LIE = 4,
    SINK = 1.5;
  function burst(id: number) {
    const b = set.boxes,
      o = id * 6;
    const x0 = b[o]!,
      y0 = b[o + 1]!,
      z0 = b[o + 2]!,
      x1 = b[o + 3]!,
      z1 = b[o + 5]!;
    const alongX = x1 - x0 > z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    // A rail fence's three rails in two or three planks each, then splinters; a wall of boards
    // its boards (a dozen of them), then splinters.
    const board = isWall(set, id);
    for (let k = 0; k < 22 && live.length < POOL; k++) {
      const plank = k < (board ? 12 : 7);
      const a = Math.random();
      const h = plank ? [0.25, 0.65, 1.05][k % 3]! : Math.random() * 1.1;
      const p = new THREE.Vector3(
        alongX ? x0 + len * a : (x0 + x1) / 2,
        y0 + h,
        alongX ? (z0 + z1) / 2 : z0 + len * a,
      );
      const out = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 2.2);
      const l = plank
        ? board
          ? 0.6 + Math.random() * 0.4
          : 0.45 + Math.random() * 0.5
        : 0.08 + Math.random() * 0.22;
      live.push({
        p,
        v: new THREE.Vector3(
          alongX ? (Math.random() - 0.5) * 1.2 : out,
          1 + Math.random() * 2.4,
          alongX ? out : (Math.random() - 0.5) * 1.2,
        ),
        r: new THREE.Euler(0, alongX ? 0 : Math.PI / 2, 0),
        w: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 10,
        ),
        size: new THREE.Vector3(
          l,
          plank ? (board ? 0.025 : 0.09) : 0.03,
          plank ? (board ? 0.12 : 0.035) : 0.025,
        ),
        floor: y0 + 0.02,
        t: 0,
        rest: false,
        board,
      });
    }
  }
  return {
    broken,
    /** The pieces' draw (compiled up front: never mid-fight). */
    mesh: pieces,
    /** Mark sections broken (`fx`: with planks and the sound, for breaks seen happening). */
    apply(ids: readonly number[], fx: boolean, sound?: (at: [number, number, number]) => void) {
      for (const id of ids) {
        if (id < 0 || id >= n || broken[id]) continue;
        broken[id] = 1;
        gone(set.placement[id]!);
        if (!fx) continue;
        burst(id);
        const b = set.boxes,
          o = id * 6;
        sound?.([
          (b[o]! + b[o + 3]!) / 2,
          (b[o + 1]! + b[o + 4]!) / 2,
          (b[o + 2]! + b[o + 5]!) / 2,
        ]);
      }
    },
    update(dtMs: number) {
      if (!live.length) {
        pieces.count = 0;
        pieces.visible = false;
        return;
      }
      pieces.visible = true;
      const dt = Math.min(0.05, dtMs / 1000);
      let k = 0;
      for (const p of live) {
        p.t += dt;
        if (!p.rest) {
          p.v.y -= 9.8 * dt;
          p.p.addScaledVector(p.v, dt);
          p.r.x += p.w.x * dt;
          p.r.y += p.w.y * dt;
          p.r.z += p.w.z * dt;
          // On the ground: lie flat along the way it fell.
          if (p.p.y <= p.floor + p.size.y / 2) {
            p.p.y = p.floor + p.size.y / 2;
            p.r.x = 0;
            p.r.z = 0;
            p.rest = true;
          }
        }
        // After a while it sinks into the grass (no fade: an opaque piece never blends).
        if (p.t > LIE) p.p.y -= (dt * (p.size.y + 0.05)) / SINK;
        if (p.t > LIE + SINK) continue;
        live[k++] = p;
      }
      live.length = k;
      for (let i = 0; i < live.length; i++) {
        const p = live[i]!;
        q.setFromEuler(e.copy(p.r));
        pieces.setMatrixAt(i, m.compose(p.p, q, s.copy(p.size)));
        pieces.setColorAt(i, p.board ? BOARD : RAIL);
      }
      pieces.count = live.length;
      pieces.instanceMatrix.clearUpdateRanges();
      pieces.instanceMatrix.addUpdateRange(0, live.length * 16);
      pieces.instanceMatrix.needsUpdate = true;
      const colours = pieces.instanceColor!;
      colours.clearUpdateRanges();
      colours.addUpdateRange(0, live.length * 3);
      colours.needsUpdate = true;
    },
    dispose() {
      scene.remove(pieces);
      pieces.geometry.dispose();
      material.dispose();
    },
  };
}
