import { mineAlong } from "./mine-props";

/**
 * Iron Peak Mines' signs (owner's spec §13: directional signs in the tunnels, room identifiers,
 * level markings): boards hung from the roof of a tunnel (or on a post in a tall room), one face
 * for each way along it. A face names where its way leads (with an arrow toward `to`: ahead,
 * left or right as the reader faces) or the room it stands in (L1 the lower level, L2 the
 * upper). Drawn by mine-renderer.ts; nothing collides with them (they hang over heads).
 *
 * No three.js (tests).
 */

export type MineSignFace = {
  title: string;
  sub?: string;
  /** Where the way leads (x, z): the arrow points there. None: a room's plate. */
  to?: [number, number];
  tone: "room" | "way" | "warn";
};

export type MineSign = {
  /** The board's centre. */
  x: number;
  y: number;
  z: number;
  /** Along the tunnel (unit): the `fwd` face is read walking this way, `back` the other. */
  ux: number;
  uz: number;
  /** The roof over it (the hangers' top), or null: on a post from the floor. */
  roof: number | null;
  floor: number;
  fwd: MineSignFace | null;
  back: MineSignFace | null;
};

/** A board's size (m). */
export const SIGN_W = 1.6,
  SIGN_H = 0.4;

const JUNCTION: [number, number] = [985, -3705];
const MAIN_HALL: [number, number] = [330, -3810];

export function mineSigns(): MineSign[] {
  const out: MineSign[] = [];
  const at = (id: string, s: number, fwd: MineSignFace | null, back: MineSignFace | null) => {
    const a = mineAlong(id, s);
    // A tall room's board on a post; a tunnel's hung under its roof, over heads.
    const post = a.crown > 6.5;
    out.push({
      x: +a.x.toFixed(2),
      y: +(a.floor + (post ? 2.3 : Math.min(a.crown - 0.9, 2.9))).toFixed(2),
      z: +a.z.toFixed(2),
      ux: a.ux,
      uz: a.uz,
      roof: post ? null : +(a.floor + a.crown).toFixed(2),
      floor: +a.floor.toFixed(2),
      fwd,
      back,
    });
  };
  const way = (title: string, sub: string | undefined, to?: [number, number]): MineSignFace => ({
    title,
    ...(sub ? { sub } : {}),
    ...(to ? { to } : {}),
    tone: "way",
  });
  const room = (title: string, sub?: string): MineSignFace => ({
    title,
    ...(sub ? { sub } : {}),
    tone: "room",
  });
  // ---- Level 1: the quarry portal, the rail tunnel, the junction.
  at(
    "t1-q",
    62,
    way("JUNCTION · MAIN HALL", "T1 · L1", JUNCTION),
    way("EXIT Q", "REDSTONE QUARRY", [2612, -3525]),
  );
  at(
    "t1-mid",
    150,
    way("RAIL MAINTENANCE", "L1-02", [1895, -3593]),
    way("RAIL MAINTENANCE", "L1-02", [1895, -3593]),
  );
  at(
    "t1-west",
    -40,
    way("RAIL JUNCTION", "MAIN HALL · WORKSHOP · UPPER MINE", JUNCTION),
    way("EXIT Q", "T1 · REDSTONE QUARRY", [1300, -3696]),
  );
  at(
    "junction",
    47,
    room("L1-03 RAIL JUNCTION", "T2 MAIN HALL · T7 UPPER MINE"),
    way("EXIT Q", "T1 · T3 FLOODED CAVE", [1100, -3703]),
  );
  at(
    "t3",
    20,
    way("FLOODED CAVE · WORKSHOP", "T3 · EXIT B", [805, -3527]),
    way("RAIL JUNCTION", "T1 EXIT Q · T2 MAIN HALL", JUNCTION),
  );
  at(
    "flooded",
    6,
    room("L1-05 PUMP STATION", "OLD SHAFT LADDER TO L2"),
    way("RAIL JUNCTION", "T3", [900, -3530]),
  );
  // ---- The main hall and the workshop.
  at(
    "main-hall",
    6,
    room("L1-04 MAIN HALL", "GALLERY · T8 UPPER MINE · T10 EXIT C"),
    way("RAIL JUNCTION", "T2 · EXIT Q", [372, -3810]),
  );
  at(
    "workshop",
    3,
    room("L1-06 WORKSHOP", "T6 EXIT B · T5 MAIN HALL"),
    way("FLOODED CAVE", "T4", [190, -3606]),
  );
  at(
    "workshop",
    43,
    way("EXIT B", "T6 · PINE RIDGE", [60, -3590]),
    room("L1-06 WORKSHOP", "T4 FLOODED CAVE · T5 MAIN HALL"),
  );
  at("collapsed", 20, { title: "DANGER · ROOF FALL", sub: "CRAWL ONLY", tone: "warn" }, null);
  // ---- Up to level 2: the incline, the upper mine, the drifts.
  at(
    "t7",
    8,
    way("UPPER MINE", "T7 INCLINE UP TO L2", [900, -3690]),
    way("RAIL JUNCTION", "DOWN TO L1", JUNCTION),
  );
  at(
    "upper-mine",
    4,
    room("L2-01 UPPER MINE", "T9 EXIT A · T8 MAIN HALL"),
    way("T7 INCLINE", "DOWN TO L1", [640, -3615]),
  );
  at(
    "upper-mine",
    66,
    way("EXIT A", "T9 · PINE RIDGE", [500, -3640]),
    room("L2-01 UPPER MINE", "T7 INCLINE DOWN TO L1"),
  );
  at(
    "t8",
    6,
    way("UPPER MINE", "T8 · L2", [380, -3770]),
    way("MAIN HALL GALLERY", "L1", MAIN_HALL),
  );
  at(
    "t10",
    6,
    way("PERSONNEL · POWER STATION", "T10 · EXIT C", [250, -3797]),
    way("MAIN HALL GALLERY", "L1", MAIN_HALL),
  );
  at("personnel", 2, room("L2-02 PERSONNEL"), null);
  at("storage", 2, room("L2-02 STORES"), null);
  at(
    "ventilation",
    52,
    way("EXIT C", "T11 · SERVICE SHAFT", [-100, -3710]),
    room("L2-03 VENTILATION & POWER", "T10 MAIN HALL"),
  );
  return out;
}

/** The arrow a face shows its reader (facing `fx, fz`): toward its `to`, or none. */
export function signArrow(
  face: MineSignFace,
  x: number,
  z: number,
  fx: number,
  fz: number,
): "up" | "left" | "right" | null {
  if (!face.to) return null;
  const dx = face.to[0] - x,
    dz = face.to[1] - z;
  const d = Math.hypot(dx, dz) || 1;
  if ((fx * dx + fz * dz) / d > Math.cos((40 * Math.PI) / 180)) return "up";
  // The reader's right: (−fz, fx) in this world (x east, z south, looking along f).
  return -fz * dx + fx * dz > 0 ? "right" : "left";
}
