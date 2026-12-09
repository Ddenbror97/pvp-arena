import { skipWhileEmpty } from "../empty-pool";
import * as THREE from "three";
import { setInstanceMatrix } from "../matrix-floats";

/**
 * What moves on its own, marked for the steadying pass's edge hold (scene-target.ts
 * STEADY.edge; owner, 2026-12-06: "edges of the specific items that flimmer when character is
 * walking, looking around").
 *
 * The edge hold keeps, at an edge of the standing world, the mean of what the last frames drew
 * there: it finds where each point was a frame ago from its depth and the two cameras, which
 * is true of a building and false of a player, a car or a canopy. Held like a wall, a player
 * three pixels wide walking across a field 150 m off would be drawn at half his contrast, his
 * leading edge always a few frames behind. So nothing that moves is held: each mover gets a
 * box here, drawn after everything else in the scene pass, that writes an alpha of nothing
 * where it stands in front of what was drawn (its colour blend keeps the picture as it is; the
 * depth test keeps a mover behind a wall from marking the wall). The steadying pass reads the
 * scene's alpha with the colours it reads anyway: where it is nothing the pixel is shown by
 * the pass's older rules and keeps no past, so nothing of a mover is carried into the frames
 * after it.
 *
 * One draw call for all of them, and a few pixels' worth of blending each: no shader of the
 * players, vehicles or canopies changes, and nothing is compiled for a new skin or vehicle.
 * A mover wholly nearer than the pass reaches (6 m on foot, 80 m aloft: nearer than that every
 * pixel is shown as drawn, marked or not) gets no box, so the one that would fill a third of
 * the screen, a squad-mate at arm's length, is never drawn.
 *
 * A box is a little larger than what it marks. The edges of the world inside it are then shown
 * as they were before the hold (a little less steady), which only ever happens beside a mover
 * that is itself in view there.
 *
 * Marked by br-arena.ts each frame: the other players (markPlayers), the vehicles that move
 * (vehicle-renderer.ts), the grenades thrown (nade-renderer.ts), the airfield's aircraft, the
 * drop plane and the crates on their way down. Anything new that moves on its own and is
 * small or far wants a box too: unmarked, it is held wherever it passes over a surface as
 * near as itself (a thing rolling over the ground), and drawn faint for it.
 *
 * Not marked: what moves slowly for its size or for a moment (the grass in the wind, the sea, a
 * door swinging, a rope). The hold acts only where a thing is drawn over what was as near a
 * frame ago (itself, mostly) and lets go the frame it has moved on, so these keep their look
 * (the grass was measured: scene-target.ts "The edge hold").
 */
export type MoverMask = {
  /**
   * Start a frame's boxes (the last frame's are dropped). With the camera's place and how near
   * the steadying pass reaches this frame (m), a box wholly nearer than that is left out.
   */
  begin: (eye?: { x: number; y: number; z: number }, nearest?: number) => void;
  /**
   * A box round something that moves: its centre, its size (m: across, up, along) and its turn
   * about the vertical (rad). Boxes past the mask's room are left out (the nearest come first
   * in every caller: players by distance).
   */
  add: (x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number) => void;
  /** The frame's boxes are in: drawn with the scene from now on. */
  end: () => void;
  /** How many boxes this frame has (tools, tests). */
  count: () => number;
  dispose: () => void;
};

/** The marks' room: 99 other players, the vehicles, 24 grenades, the aircraft, the crates. */
export const MOVER_ROOM = 256;

/**
 * A player's box (m): across and along `w` (a rifle held out, an arm swung), `h` tall standing
 * from the feet; under a canopy, one box for the flier, the lines and the wing as it swings:
 * `chute` (across, up, along, and how far over the feet its middle is); `sprawl` for a body
 * that lies out from its point whichever way (falling flat through the air, swimming, or
 * going down when killed: upright at first, then its length behind it). A killed player is a
 * mover for `settleMs` from when he is first drawn dead: after that he lies still, a part of
 * the standing world like the ground under him.
 */
export const PLAYER_BOX = {
  w: 1.3,
  h: 2.05,
  chute: { w: 11, h: 10.5, d: 7, up: 4.95 },
  sprawl: { w: 4.4, h: 2.8, up: 0.55 },
  settleMs: 3000,
} as const;

/** A player as the match draws him this frame, as far as his box needs (br-arena.ts). */
export type MovingPlayer = {
  seat: number;
  /** His feet. */
  pos: { x: number; y: number; z: number };
  yaw: number;
  /** drop.ts's phases, or "dead". */
  phase: string;
  crouched: boolean;
  /** 0 on the feet … 1 lying prone (prone.ts). */
  prone: number;
  /** Not drawn (the player you watch through the eyes of). */
  occluded: boolean;
};

/**
 * The other players' boxes for a frame: every one that is drawn, but those sitting in the drop
 * plane (not drawn) and the killed once they lie still (`deathAt`: when each was first drawn
 * dead, on `now`'s clock; a body first seen dead from afar has none and lies at once).
 */
export function markPlayers(
  mask: Pick<MoverMask, "add">,
  players: readonly MovingPlayer[],
  now: number,
  deathAt: ReadonlyMap<number, number>,
) {
  const B = PLAYER_BOX;
  for (const o of players) {
    if (o.occluded || o.phase === "plane") continue;
    if (o.phase === "parachute") {
      mask.add(o.pos.x, o.pos.y + B.chute.up, o.pos.z, B.chute.w, B.chute.h, B.chute.d, o.yaw);
      continue;
    }
    const dead = o.phase === "dead";
    if (dead && now - (deathAt.get(o.seat) ?? -Infinity) > B.settleMs) continue;
    // Lying out from its point whichever way: going down, flat through the air, swimming.
    if (dead || o.phase === "freefall" || o.phase === "swim") {
      mask.add(o.pos.x, o.pos.y + B.sprawl.up, o.pos.z, B.sprawl.w, B.sprawl.h, B.sprawl.w);
      continue;
    }
    // (Lying prone: as long as tall.)
    const flat = o.prone > 0.5;
    const h = flat ? 1 : o.crouched ? 1.55 : B.h;
    const w = flat ? 2.4 : B.w;
    mask.add(o.pos.x, o.pos.y + h / 2 - 0.05, o.pos.z, w, h, w);
  }
}

export function createMoverMask(scene: THREE.Scene, room = MOVER_ROOM): MoverMask {
  const material = new THREE.MeshBasicMaterial({
    name: "br-mover-mask",
    // The picture kept (0 × the box + 1 × what is there), its alpha set to nothing.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.ZeroFactor,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, room);
  mesh.name = "br-mover-mask";
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // (Boxes anywhere on the island: never culled as one, and after everything else, so no
  // pane or smoke drawn over a mover gives its pixels an alpha again.)
  mesh.frustumCulled = false;
  skipWhileEmpty(mesh);
  mesh.renderOrder = 1e9;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  const matrix = new THREE.Matrix4(),
    at = new THREE.Vector3(),
    turn = new THREE.Quaternion(),
    size = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  // (The camera, and how near the pass reaches: 0 keeps every box.)
  let ex = 0,
    ey = 0,
    ez = 0,
    reach = 0;
  return {
    begin(eye, nearest = 0) {
      n = 0;
      reach = eye ? nearest : 0;
      if (eye) {
        ex = eye.x;
        ey = eye.y;
        ez = eye.z;
      }
    },
    add(x, y, z, w, h, d, yaw = 0) {
      if (n >= room) return;
      // (Its farthest corner nearer than the pass reaches: as drawn with or without a mark.)
      if (reach > 0 && Math.hypot(x - ex, y - ey, z - ez) + 0.5 * Math.hypot(w, h, d) < reach)
        return;
      matrix.compose(at.set(x, y, z), turn.setFromAxisAngle(up, yaw), size.set(w, h, d));
      setInstanceMatrix(mesh, n++, matrix);
    },
    end() {
      mesh.count = n;
      // (Only the boxes in use are sent: a few hundred bytes a frame.)
      mesh.instanceMatrix.clearUpdateRanges();
      if (n) {
        mesh.instanceMatrix.addUpdateRange(0, n * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    count: () => n,
    dispose() {
      scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
