import { eyeHeight, stanceAmount } from "./map";
import { PRONE_BODY } from "./br/prone";

type VolumePose = {
  x: number;
  y: number;
  z: number;
  crouched?: boolean;
  stance?: number;
  /** Swimming (BR): `y` is the water's surface and the body lies in it (swim-stroke.ts). */
  swim?: boolean;
  /** Lying prone (BR, br/prone.ts) facing `yaw`: the body lies behind its point. */
  prone?: boolean;
  yaw?: number;
};

type Box = {
  center: { x: number; y: number; z: number };
  size: { x: number; y: number; z: number };
};
/**
 * The four zones a bullet can hit. `frame`, on a body lying prone, is the body's own frame: the
 * boxes are then in it (x across the body, z along the way it faces, from its point), turned
 * `yaw` about `(x, z)`; the ray is taken into that frame (localRay) instead of the boxes out.
 */
export type CombatVolumes = {
  head: Box;
  chest: Box;
  stomach: Box;
  legs: Box;
  frame?: { x: number; z: number; yaw: number };
};

/** A world point or direction's x/z in a prone body's frame (`about` 0 for a direction). */
export function intoFrame(
  frame: { x: number; z: number; yaw: number },
  v: { x: number; y: number; z: number },
  about: 0 | 1,
) {
  const dx = v.x - frame.x * about,
    dz = v.z - frame.z * about;
  const sin = Math.sin(frame.yaw),
    cos = Math.cos(frame.yaw);
  // Across (the body's right) and along (the way it faces: −sin, −cos).
  return { x: dx * cos - dz * sin, y: v.y, z: -dx * sin - dz * cos };
}

/** A zone's middle in the world (a hit's point for the marker and the blood). */
export function zoneCentre(v: CombatVolumes, zone: "head" | "chest" | "stomach" | "legs") {
  const c = v[zone].center;
  if (!v.frame) return c;
  const sin = Math.sin(v.frame.yaw),
    cos = Math.cos(v.frame.yaw);
  return { x: v.frame.x + c.x * cos - c.z * sin, y: c.y, z: v.frame.z - c.x * sin - c.z * cos };
}

/**
 * A body lying prone, as it is drawn (authored-character.ts, from PRONE_BODY): the head over the
 * body's point, the chest, the stomach and the legs behind it along the ground. `legs` false:
 * there is a wall where the legs would lie (combat.ts asks the world), and they are drawn up
 * under the stomach (nothing of a body is hit through a wall it lies against).
 */
export function proneVolumes(player: VolumePose, legs = true): CombatVolumes {
  const b = PRONE_BODY;
  const along = (z: { span: readonly [number, number]; height: number; width: number }): Box => ({
    center: { x: 0, y: player.y + z.height / 2, z: (z.span[0] + z.span[1]) / 2 },
    size: { x: z.width, y: z.height, z: z.span[1] - z.span[0] },
  });
  return {
    head: {
      center: { x: 0, y: player.y + b.head.y, z: b.head.at },
      size: { x: b.head.size, y: b.head.size, z: b.head.size },
    },
    chest: along(b.chest),
    stomach: along(b.stomach),
    legs: along(legs ? b.legs : { ...b.legs, span: b.stomach.span }),
    frame: { x: player.x, z: player.z, yaw: player.yaw ?? 0 },
  };
}

/**
 * A swimmer as drawn (swim-stroke.ts): the head just above the surface at the player's position,
 * the shoulders and upper back at the surface around it, the rest under water. No facing: the
 * boxes cover the upper body whichever way the swimmer lies; trailing legs are under water.
 */
export const SWIM_VOLUME = {
  head: 0.27,
  chest: [-0.3, 0.12],
  stomach: [-0.7, -0.3],
  legs: [-1.3, -0.7],
  width: 0.9,
} as const;

/** Shared combat envelope: positions are relative to server-owned feet coordinates. */
export function playerVolumes(player: VolumePose) {
  const stance = stanceAmount(player);
  const top = 1.4 * (1 - stance) + 0.8 * stance;
  return {
    head: {
      center: { x: player.x, y: player.y + eyeHeight(player), z: player.z },
      size: { x: 0.4, y: 0.4, z: 0.4 },
    },
    // Include the boots: the old body box started 15–20 cm above the feet.
    body: {
      center: { x: player.x, y: player.y + top / 2, z: player.z },
      size: { x: 0.7, y: top, z: 0.7 },
    },
  };
}

export function combatVolumes(player: VolumePose) {
  if (player.swim) {
    const box = ([low, high]: readonly [number, number]) => ({
      center: { x: player.x, y: player.y + (low + high) / 2, z: player.z },
      size: { x: SWIM_VOLUME.width, y: high - low, z: SWIM_VOLUME.width },
    });
    return {
      head: {
        center: { x: player.x, y: player.y + SWIM_VOLUME.head, z: player.z },
        size: { x: 0.4, y: 0.4, z: 0.4 },
      },
      chest: box(SWIM_VOLUME.chest),
      stomach: box(SWIM_VOLUME.stomach),
      legs: box(SWIM_VOLUME.legs),
    };
  }
  const stance = stanceAmount(player);
  const base = playerVolumes(player),
    legsTop = 0.6 * (1 - stance) + 0.3 * stance,
    stomachTop = 0.94 * (1 - stance) + 0.53 * stance,
    top = 1.4 * (1 - stance) + 0.8 * stance;
  const zone = (low: number, high: number) => ({
    center: { x: player.x, y: player.y + (low + high) / 2, z: player.z },
    size: { x: 0.7, y: high - low, z: 0.7 },
  });
  return {
    head: base.head,
    chest: zone(stomachTop, top),
    stomach: zone(legsTop, stomachTop),
    legs: zone(0, legsTop),
  };
}

/** The battle royale's: lying prone the body's own boxes, else the shared ones. */
export const brCombatVolumes = (player: VolumePose, legs = true): CombatVolumes =>
  player.prone ? proneVolumes(player, legs) : combatVolumes(player);
