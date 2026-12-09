import { WORLD_HALF, WORLD_SIZE, type WorldMeta } from "./world";

/** How far past its bounds a lake's sheet is drawn and can be swum in (m; water.ts, drop.ts). */
export const LAKE_MARGIN_M = 20;
/**
 * Lakes whose water runs on further past their bounds: the Old Dam reservoir's runs 30 m past
 * its east side, and its sheet stopped on the margin's line, a straight cut down the east bank
 * (owner, 2026-12-06).
 */
export const LAKE_MARGIN_WIDE: Readonly<Record<string, number>> = { "lake-4": 45 };
export function lakeMargin(id: string): number {
  return LAKE_MARGIN_WIDE[id] ?? LAKE_MARGIN_M;
}

/** A half-plane: points with (x − px)·nx + (z − pz)·nz ≥ 0 are kept. */
export type HalfPlane = { px: number; pz: number; nx: number; nz: number };

/**
 * The lakes a dam divides, each cut to its own side of the dam's centre line (owner,
 * 2026-11-16: the Old Dam's reservoir showed as a pale sheet over the dam's downstream face).
 * A lake is drawn as a rectangle round its bounds at its own level, kept where the land cover
 * says water and the ground is under it; the reservoir's rectangle (61.5 m) reached past the
 * dam over the lower lake (30.45 m), where both hold, so its sheet stood 30 m above that lake
 * behind the dam's crest, and from above it was a hard-edged rectangle. Of the lakes whose
 * rectangles cross a dam's line, the highest keeps the upstream side and the rest the
 * downstream side; a lake alone on a dam's line keeps the side its middle is on.
 */
export function damCuts(meta: WorldMeta): Map<string, HalfPlane[]> {
  const out = new Map<string, HalfPlane[]>();
  for (const b of meta.bridges ?? []) {
    if (!b.solid) continue;
    const [ax, az] = b.a,
      [bx, bz] = b.b;
    const l = Math.hypot(bx - ax, bz - az);
    // bridges.ts bridgeSpans: `side` is the left normal of a → b, `down` the downstream sign.
    const sx = -(bz - az) / l,
      sz = (bx - ax) / l;
    const down = b.down ?? -1;
    const across = (w: WorldMeta["waterBodies"][number]) => {
      const [x0, z0, x1, z1] = w.bounds;
      let lo = Infinity,
        hi = -Infinity;
      for (const [x, z] of [
        [x0 - lakeMargin(w.id), z0 - lakeMargin(w.id)],
        [x1 + lakeMargin(w.id), z0 - lakeMargin(w.id)],
        [x0 - lakeMargin(w.id), z1 + lakeMargin(w.id)],
        [x1 + lakeMargin(w.id), z1 + lakeMargin(w.id)],
      ] as const) {
        const d = (x - ax) * sx + (z - az) * sz;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      // (Only where the rectangle also overlaps the dam's own length.)
      const along = [x0 - lakeMargin(w.id), x1 + lakeMargin(w.id)].flatMap((x) =>
        [z0 - lakeMargin(w.id), z1 + lakeMargin(w.id)].map(
          (z) => ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l,
        ),
      );
      return lo < 0 && hi > 0 && Math.max(...along) > 0 && Math.min(...along) < l;
    };
    const lakes = meta.waterBodies.filter(across);
    if (!lakes.length) continue;
    const top = Math.max(...lakes.map((w) => w.level));
    for (const w of lakes) {
      const [x0, z0, x1, z1] = w.bounds;
      const mid = ((x0 + x1) / 2 - ax) * sx + ((z0 + z1) / 2 - az) * sz;
      // Sign along `side` to keep: upstream is −down.
      const keep = lakes.length === 1 ? Math.sign(mid) || -down : w.level === top ? -down : down;
      const cuts = out.get(w.id) ?? [];
      cuts.push({ px: ax, pz: az, nx: sx * keep, nz: sz * keep });
      out.set(w.id, cuts);
    }
  }
  for (const [id, planes] of Object.entries(COAST_CUTS))
    if (meta.waterBodies.some((w) => w.id === id)) out.set(id, [...(out.get(id) ?? []), ...planes]);
  return out;
}

/**
 * Ponds by the south coast whose outline ran on down the beach into the sea (the land cover's
 * water joins the sea's there): their sheet went on at the pond's level over the falling beach,
 * a floating slab ending over the waves. Each is cut at its mouth, where a bank now closes it
 * (art/br/lake_banks.py, 2026-12-06). Keeps the pond's side: (x − px)·nx + (z − pz)·nz ≥ 0.
 */
export const COAST_CUTS: Record<string, HalfPlane[]> = {
  "lake-13": [{ px: 966, pz: 4758, nx: 0, nz: -1 }],
  "lake-15": [{ px: -584, pz: 4760, nx: 0, nz: -1 }],
};

/** Whether (x, z) is on every kept side (no cuts: everywhere). */
export function keptBy(cuts: readonly HalfPlane[] | undefined, x: number, z: number): boolean {
  if (!cuts) return true;
  // (Indexed: asked every frame and tick over a lake, drop.ts.)
  for (let k = 0; k < cuts.length; k++) {
    const h = cuts[k]!;
    if ((x - h.px) * h.nx + (z - h.pz) * h.nz < 0) return false;
  }
  return true;
}
/** The land cover's water weight a lake is drawn from (water.ts keeps its mask from 0.35). */
export const LAKE_MASK_MIN = 0.35;
/**
 * Walled water, drawn and swum from a lower weight than a lake's (2026-12-07). Blackwater's moat
 * is a ring 12 to 16 m wide between stone walls, two texels of the land cover (7.8 m) across,
 * and its blurred weight fell under LAKE_MASK_MIN a metre or two short of the walls at the
 * ring's diagonal corners: the water stopped there and the bed lay dry 3.6 m below it, a slit
 * along the wall that a swimmer sprinting into a corner dropped through (25 of 560 swims from
 * the moat's open water left it there, under its surface). Its walls hold it in, so it is kept
 * from a lower weight: from 0.3 it reaches the stone (none of the 560 drop through), and what
 * that adds beyond the walls (about 700 m2) lies under the quay's deck and the ramparts' walks,
 * out of sight but for a square metre.
 */
export const WALLED_WATER: Readonly<Record<string, number>> = { "blackwater-moat": 0.3 };
/** The weight lake `id` is drawn and swum from (water.ts, drop.ts). */
export function lakeMaskMin(id: string): number {
  return WALLED_WATER[id] ?? LAKE_MASK_MIN;
}

type Cover = { width: number; height: number; data: Uint8Array };
type LakeMask = { i0: number; j0: number; w: number; h: number; weight: Uint8Array };
type Masks = { cw: number; ch: number; lakes: Map<string, LakeMask> };
const MASKS = new WeakMap<WorldMeta, Masks>();

/**
 * The lakes' outlines as they are drawn (owner, 2026-12-06: "swimming on grass" twice by the Old
 * Dam). The water is drawn where the land cover says water (its weights blurred two texels, read
 * bilinearly and kept from LAKE_MASK_MIN, water.ts) and the ground is under the lake's level;
 * a swimmer was put in the water wherever the ground was under the level inside the lake's
 * bounds, so every hollow beside a lake lower than it (a valley past the reservoir's bank, a dip
 * between the Old Dam's two lakes, a pit by lake-1 15 m deep) was swum in, dry and green.
 * Kept per lake for its bounds and margin only (a few kilobytes): the same weights, as bytes.
 */
export function registerWaterMask(meta: WorldMeta, cover: Cover, waterId: number): void {
  const { width: cw, height: ch, data } = cover;
  const lakes = new Map<string, LakeMask>();
  const R = 2;
  for (const body of meta.waterBodies) {
    const [x0, z0, x1, z1] = body.bounds;
    const tex = (v: number, n: number) => ((v + WORLD_HALF) / WORLD_SIZE) * n;
    const i0 = Math.max(0, Math.floor(tex(x0 - lakeMargin(body.id), cw)) - 2),
      j0 = Math.max(0, Math.floor(tex(z0 - lakeMargin(body.id), ch)) - 2),
      i1 = Math.min(cw - 1, Math.ceil(tex(x1 + lakeMargin(body.id), cw)) + 2),
      j1 = Math.min(ch - 1, Math.ceil(tex(z1 + lakeMargin(body.id), ch)) + 2);
    const w = i1 - i0 + 1,
      h = j1 - j0 + 1;
    // The terrain's separable box blur (terrain.ts landCoverWeights), rows then columns, over
    // the whole map's edges (a texel's average is over the texels inside the map).
    const rows = new Float32Array(w * (h + 2 * R));
    for (let jj = 0; jj < h + 2 * R; jj++) {
      const j = j0 - R + jj;
      if (j < 0 || j >= ch) continue;
      for (let ii = 0; ii < w; ii++) {
        const i = i0 + ii;
        let s = 0,
          k = 0;
        for (let d = -R; d <= R; d++) {
          if (i + d < 0 || i + d >= cw) continue;
          s += data[j * cw + i + d] === waterId ? 1 : 0;
          k++;
        }
        rows[jj * w + ii] = s / k;
      }
    }
    const weight = new Uint8Array(w * h);
    for (let jj = 0; jj < h; jj++)
      for (let ii = 0; ii < w; ii++) {
        const j = j0 + jj;
        let s = 0,
          k = 0;
        for (let d = -R; d <= R; d++) {
          if (j + d < 0 || j + d >= ch) continue;
          s += rows[(jj + R + d) * w + ii]!;
          k++;
        }
        weight[jj * w + ii] = Math.round((s / k) * 255);
      }
    lakes.set(body.id, { i0, j0, w, h, weight });
  }
  MASKS.set(meta, { cw, ch, lakes });
}

/**
 * Whether lake `id` is drawn at (x, z) by the land cover (true where no mask is registered: a
 * tool that never built the island).
 */
export function inLakeMask(meta: WorldMeta, id: string, x: number, z: number): boolean {
  const m = MASKS.get(meta);
  const lake = m?.lakes.get(id);
  if (!m || !lake) return true;
  // Bilinear between texel centres, as a GPU reads the cover texture.
  const u = ((x + WORLD_HALF) / WORLD_SIZE) * m.cw - 0.5 - lake.i0,
    v = ((z + WORLD_HALF) / WORLD_SIZE) * m.ch - 0.5 - lake.j0;
  const i = Math.floor(u),
    j = Math.floor(v),
    fu = u - i,
    fv = v - j;
  const top = maskAt(lake, i, j) * (1 - fu) + maskAt(lake, i + 1, j) * fu,
    bottom = maskAt(lake, i, j + 1) * (1 - fu) + maskAt(lake, i + 1, j + 1) * fu;
  return (top * (1 - fv) + bottom * fv) / 255 >= lakeMaskMin(id);
}
/** A lake mask's texel (0 outside it). (A function of its own, not a closure made per call.) */
function maskAt(lake: LakeMask, a: number, b: number) {
  return a < 0 || b < 0 || a >= lake.w || b >= lake.h ? 0 : lake.weight[b * lake.w + a]!;
}
