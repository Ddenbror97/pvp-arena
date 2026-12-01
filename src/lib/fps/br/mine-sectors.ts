import { S, SEG, type MineVoids } from "./mine";
import { MINE_PORTALS, MINE_SECTORS, MINE_TUNNELS } from "./mine-layout";

/**
 * Iron Peak Mines' visibility graph (owner's spec §14.3): the sectors (mine-layout.ts
 * MINE_SECTORS) and the openings between them (where a sector's voids meet another's), each
 * a sphere round the opening. The renderer walks it from the camera's sector through the
 * openings in view (mine-renderer.ts): deterministic, no GPU queries, and conservative (an
 * opening is passed whenever its sphere is in the frustum).
 *
 * No three.js (tests).
 */

export type MineOpening = { a: number; b: number; x: number; y: number; z: number; r: number };

export type MineSectorGraph = {
  openings: MineOpening[];
  /** Openings by sector. */
  bySector: MineOpening[][];
  /** Sectors open to the sky (a portal's cutting, the service shaft). */
  open: Set<number>;
  /** Each open sector's way out (the mouth, or the shaft's collar). */
  mouths: Map<number, { x: number; y: number; z: number }>;
};

const OPEN_SECTORS: Record<string, "Q" | "A" | "B" | "C"> = {
  "q-portal": "Q",
  "a-portal": "A",
  "b-portal": "B",
  "c-shaft": "C",
};

/** Openings of the same two sectors this much nearer than their radii are one (m). */
const MERGE_M = 4;

/** Grows sphere a to enclose sphere b. */
function enclose(a: MineOpening, b: MineOpening) {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (d + b.r <= a.r) return;
  if (d + a.r <= b.r) {
    a.x = b.x;
    a.y = b.y;
    a.z = b.z;
    a.r = b.r;
    return;
  }
  const r = (d + a.r + b.r) / 2,
    k = (r - a.r) / d;
  a.x += (b.x - a.x) * k;
  a.y += (b.y - a.y) * k;
  a.z += (b.z - a.z) * k;
  a.r = r;
}

export function mineSectorGraph(m: MineVoids): MineSectorGraph {
  const n = MINE_SECTORS.length;
  const segs = m.segs;
  // A pair of sectors can meet in more than one place (T10 and the personnel and storage
  // rooms): one opening a place, the widest where several segments meet at one.
  const found = new Map<string, MineOpening[]>();
  for (let i = 0; i < m.count; i++) {
    const oi = i * SEG;
    const si = segs[oi + S.sector]!;
    for (let j = i + 1; j < m.count; j++) {
      const oj = j * SEG;
      const sj = segs[oj + S.sector]!;
      if (si === sj) continue;
      // Their plan boxes (with the widths) must touch.
      const wi = Math.max(segs[oi + S.wa]!, segs[oi + S.wb]!),
        wj = Math.max(segs[oj + S.wa]!, segs[oj + S.wb]!);
      if (
        Math.min(segs[oi + S.ax]!, segs[oi + S.bx]!) - wi >
          Math.max(segs[oj + S.ax]!, segs[oj + S.bx]!) + wj ||
        Math.max(segs[oi + S.ax]!, segs[oi + S.bx]!) + wi <
          Math.min(segs[oj + S.ax]!, segs[oj + S.bx]!) - wj ||
        Math.min(segs[oi + S.az]!, segs[oi + S.bz]!) - wi >
          Math.max(segs[oj + S.az]!, segs[oj + S.bz]!) + wj ||
        Math.max(segs[oi + S.az]!, segs[oi + S.bz]!) + wi <
          Math.min(segs[oj + S.az]!, segs[oj + S.bz]!) - wj
      )
        continue;
      const key = si < sj ? `${si}-${sj}` : `${sj}-${si}`;
      // Closest points of the two centre lines on the plan (sampled: segments are short, or a
      // chamber's single one).
      let best = Infinity,
        bx = 0,
        bz = 0,
        by = 0;
      for (let a = 0; a <= 1; a += 0.125) {
        const px = segs[oi + S.ax]! + (segs[oi + S.bx]! - segs[oi + S.ax]!) * a,
          pz = segs[oi + S.az]! + (segs[oi + S.bz]! - segs[oi + S.az]!) * a,
          py = segs[oi + S.ya]! + (segs[oi + S.yb]! - segs[oi + S.ya]!) * a;
        for (let b = 0; b <= 1; b += 0.125) {
          const qx = segs[oj + S.ax]! + (segs[oj + S.bx]! - segs[oj + S.ax]!) * b,
            qz = segs[oj + S.az]! + (segs[oj + S.bz]! - segs[oj + S.az]!) * b,
            qy = segs[oj + S.ya]! + (segs[oj + S.yb]! - segs[oj + S.ya]!) * b;
          const d = Math.hypot(px - qx, pz - qz);
          // Different levels do not meet (unless one is a shaft that spans them).
          const ih = Math.max(segs[oi + S.ha]!, segs[oi + S.hb]!),
            jh = Math.max(segs[oj + S.ha]!, segs[oj + S.hb]!);
          if (py > qy + jh || qy > py + ih) continue;
          if (d < best) {
            best = d;
            bx = (px + qx) / 2;
            bz = (pz + qz) / 2;
            by = Math.max(py, qy);
          }
        }
      }
      const reach =
        Math.max(segs[oi + S.wa]!, segs[oi + S.wb]!) + Math.max(segs[oj + S.wa]!, segs[oj + S.wb]!);
      if (best > reach) continue;
      const h = Math.min(Math.max(segs[oi + S.ha]!, segs[oj + S.ha]!), 12);
      const r = Math.hypot(Math.min(segs[oi + S.wa]!, segs[oj + S.wa]!) + 1, h / 2 + 1);
      const opening: MineOpening = {
        a: Math.min(si, sj),
        b: Math.max(si, sj),
        x: bx,
        y: by + h / 2,
        z: bz,
        r,
      };
      const list = found.get(key) ?? [];
      found.set(key, list);
      list.push(opening);
    }
  }
  // Each place two sectors meet: the sphere round all its contacts (a tunnel that runs into a
  // chamber touches it along its last metres; the opening is somewhere along them).
  const openings: MineOpening[] = [];
  for (const list of found.values()) {
    const merged: MineOpening[] = [];
    for (const o of list) {
      const into = merged.find(
        (q) => Math.hypot(q.x - o.x, q.y - o.y, q.z - o.z) < q.r + o.r + MERGE_M,
      );
      if (!into) {
        merged.push({ ...o });
        continue;
      }
      enclose(into, o);
      // It may now reach another (merge them, until none does).
      for (let k = merged.length - 1; k >= 0; k--) {
        const q = merged[k]!;
        if (q === into) continue;
        if (Math.hypot(q.x - into.x, q.y - into.y, q.z - into.z) < q.r + into.r + MERGE_M) {
          enclose(into, q);
          merged.splice(k, 1);
        }
      }
    }
    openings.push(...merged);
  }
  const bySector: MineOpening[][] = Array.from({ length: n }, () => []);
  for (const o of openings) {
    bySector[o.a]!.push(o);
    bySector[o.b]!.push(o);
  }
  const open = new Set<number>(),
    mouths = new Map<number, { x: number; y: number; z: number }>();
  for (const [sector, id] of Object.entries(OPEN_SECTORS)) {
    const s = MINE_SECTORS.indexOf(sector as (typeof MINE_SECTORS)[number]);
    const p = MINE_PORTALS.find((q) => q.id === id)!;
    open.add(s);
    mouths.set(s, { x: p.x, y: p.floor + (id === "C" ? 18 : p.height / 2), z: p.z });
  }
  // (Every sector must be reachable: a tunnel without an opening would never draw.)
  void MINE_TUNNELS;
  return { openings, bySector, open, mouths };
}
