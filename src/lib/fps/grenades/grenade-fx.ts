/**
 * How an HE blast and a fire look, in 1v1, 5v5 (grenade-world-view.ts) and the battle royale
 * (br/nade-renderer.ts): sprites pushed into the two instanced draws every grenade effect
 * shares (soft: smoke, dust, debris, scorch; glow: flames, flash, sparks, embers). Nothing here
 * adds a draw, a light or a shader: the cost is the sprites, capped by each draw's capacity.
 *
 * 2026-11-30 (owner: the explosion and the fire "look too cartoon"; research: CS2's HE "blows up
 * the dust around it", molotov fire spreads over the floor and gives off black smoke; a real
 * grenade's blast is a dark grey column over a skirt of brown dust, not an orange ball):
 *
 * - HE: a flash for a few frames and a fireball smothered at once, fragments and sparks out
 *   fast, clods of earth thrown up and falling back, a tan dust skirt rolling out along the
 *   ground, a dark grey column of billows climbing and spreading for about four seconds, and a
 *   scorch mark left on the floor.
 * - Fire: many narrow tongues a cell (white-yellow at the root, orange, deep red at the tips,
 *   each flickering, taller at the middle where the fuel pooled), low licks, a faint warm glow
 *   on the floor, black smoke rising and drifting off, embers, the floor scorched where it has
 *   burnt; each cell flares as it catches and dies down at its own moment at the end.
 *
 * The billows (mode 3) are lit from above in the sprite shader; flames fade at the lens.
 */
import { GRENADES } from "./rules";
import { puffRadius, smokePhase } from "./effects";
import type { makeSprites } from "./grenade-world-view";

type Sprites = ReturnType<typeof makeSprites>;

/** How long a blast's billows and debris draw (s), and its scorch mark (s). */
export const BLAST_S = 4.6;
export const SCORCH_S = 14;
/** How long a burnt fire's scorch stays (ms after it burnt out). */
export const FIRE_SCORCH_MS = 9000;
/** Sprites at most one fire pushes (soft, glow): what a caller sizes its draws by. */
export const FIRE_SPRITES = {
  soft: GRENADES.fire.maxCells + 40,
  glow: GRENADES.fire.maxCells * 4 + GRENADES.fire.maxCells / 2 + 20,
};
export const BLAST_SPRITES = { soft: 82, glow: 40 };

const hash = (x: number) => {
  const s = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * An HE blast `age` s after it went off, at the grenade's centre (x, y, z). Draws nothing after
 * SCORCH_S.
 */
export function drawBlast(
  soft: Sprites,
  glow: Sprites,
  x: number,
  y: number,
  z: number,
  seed: number,
  age: number,
) {
  if (age < 0 || age > SCORCH_S) return;
  const g = y - 0.06;
  // The scorch mark first (under the dust in the same draw).
  soft.push(
    x,
    g,
    z,
    2.5,
    0.66 * smooth(0, 0.08, age) * (1 - smooth(SCORCH_S - 4, SCORCH_S, age)),
    seed,
    2,
    0.05,
    0.045,
    0.04,
  );
  if (age > BLAST_S) return;
  // Flash: a few frames.
  if (age < 0.08)
    glow.push(x, g + 0.4, z, 1.5 + age * 12, 1.6 * (1 - age / 0.08), seed, 0, 1, 0.84, 0.6);
  // Fireball: small and brief, smothered by the dust at once.
  if (age < 0.26) {
    const k = (1 - age / 0.26) ** 1.5;
    for (let j = 0; j < 5; j++) {
      const a = j * 1.2566 + seed,
        r = (0.25 + age * 2.4) * 0.6;
      glow.push(
        x + Math.cos(a) * r,
        g + 0.35 + age * 1.8 + (j % 2) * 0.2,
        z + Math.sin(a) * r,
        0.9 + age * 3.2,
        0.95 * k,
        seed + j,
        0,
        1,
        0.5,
        0.15,
      );
    }
  }
  // Fragments: short, fast sparks.
  if (age < 0.6)
    for (let j = 0; j < 28; j++) {
      const life = 0.25 + hash(seed + j * 1.7) * 0.35;
      if (age > life) continue;
      const a = hash(seed + j) * Math.PI * 2,
        up = 1.5 + hash(seed + j * 2.3) * 8,
        out = 6 + hash(seed + j * 4.1) * 12;
      const yy = g + 0.15 + up * age - 4.9 * age * age;
      if (yy < g) continue;
      glow.push(
        x + Math.cos(a) * out * age,
        yy,
        z + Math.sin(a) * out * age,
        0.05,
        1.2 * (1 - age / life),
        j,
        0,
        1,
        0.78,
        0.42,
      );
    }
  // Clods of earth thrown up, falling back.
  if (age < 1.6)
    for (let j = 0; j < 16; j++) {
      const a = hash(seed * 1.3 + j * 3.3) * Math.PI * 2,
        up = 3 + hash(seed + j * 5.1) * 6,
        out = 1.5 + hash(seed + j * 6.7) * 4.5;
      const yy = g + 0.1 + up * age - 4.9 * age * age;
      if (yy < g) continue;
      soft.push(
        x + Math.cos(a) * out * age,
        yy,
        z + Math.sin(a) * out * age,
        0.08 + hash(seed + j * 7.9) * 0.1,
        0.95,
        seed + j,
        0,
        0.14,
        0.12,
        0.1,
      );
    }
  // Dust: a tan skirt rolling out along the ground, and a dense burst at the middle.
  // (Thin enough to see a player through after the first second: it is not a smoke.)
  const dust = smooth(0, 0.04, age) * (1 - smooth(1.1, 3.8, age));
  for (let j = 0; j < 20; j++) {
    const h = hash(seed * 2.1 + j * 1.9);
    const a = ((j + (h - 0.5) * 0.6) / 20) * Math.PI * 2,
      r = (2 + h * 2.6) * (1 - Math.exp(-age * 3.2)) + age * 0.25;
    soft.push(
      x + Math.cos(a) * r,
      g + 0.2 + hash(seed + j * 8.3) * 0.35 + age * 0.18,
      z + Math.sin(a) * r,
      0.9 + h * 0.5 + age * 1.3 + r * 0.25,
      0.48 * dust,
      seed + 40 + j,
      4,
      0.6,
      0.52,
      0.41,
    );
  }
  for (let j = 0; j < 6; j++) {
    const a = j * 1.047 + seed * 0.7,
      r = 0.6 * (1 - Math.exp(-age * 4));
    soft.push(
      x + Math.cos(a) * r,
      g + 0.5 + age * 0.4,
      z + Math.sin(a) * r,
      1.4 + age * 1.6,
      0.7 * dust,
      seed + 60 + j,
      4,
      0.5,
      0.43,
      0.34,
    );
  }
  // The column: dark grey billows climbing, browner at the foot where the dust is in it,
  // and a head of bigger ones spreading over it, lighter on top.
  const smoke = smooth(0, 0.06, age) * (1 - smooth(2, 4.6, age));
  const top = 3.4 * (1 - Math.exp(-age * 1.9)) + age * 0.3;
  for (let j = 0; j < 22; j++) {
    const f = j / 21,
      h = hash(seed * 3.7 + j * 2.9);
    const rise = (0.3 + f * 0.85) * top;
    const a = hash(seed + j * 9.1) * Math.PI * 2,
      lateral = (0.15 + 0.35 * h) * (1 + age * 0.3);
    const shade = 0.2 + f * 0.06 + (hash(j * 3.3 + seed) - 0.5) * 0.05;
    soft.push(
      x + Math.cos(a) * lateral,
      g + 0.35 + rise,
      z + Math.sin(a) * lateral,
      0.9 + f * 0.4 + age * 0.45,
      0.85 * smoke,
      seed + 80 + j,
      3,
      shade + (1 - f) * 0.08,
      shade * 0.97 + (1 - f) * 0.05,
      shade * 0.93,
    );
  }
  for (let j = 0; j < 14; j++) {
    const h = hash(seed * 5.3 + j * 1.7);
    const a = (j / 14) * Math.PI * 2 + h,
      lateral = (0.35 + 0.55 * h) * (0.6 + age * 0.35);
    const shade = 0.25 + (hash(j * 7.7 + seed) - 0.5) * 0.06;
    soft.push(
      x + Math.cos(a) * lateral,
      g + 0.35 + top * (0.95 + hash(j * 2.2 + seed) * 0.15),
      z + Math.sin(a) * lateral,
      1.1 + h * 0.5 + age * 0.6,
      0.85 * smoke,
      seed + 120 + j,
      3,
      shade,
      shade * 0.98,
      shade * 0.95,
    );
  }
}

/** A fire as drawn: its cells, how long since it burst, and which cells burn. */
export type FireView = {
  id: number;
  /** [x, y, z, delayMs, …]: floor point and when it catches (ms after the burst). */
  cells: ArrayLike<number>;
  /** ms since the burst. */
  age: number;
  /** Cell i is alight (caught and not put out); unused after the fire burnt out. */
  lit: (i: number) => boolean;
  /** The eye: far off, fewer and broader flames (the same fire, less overdraw). */
  eye?: { x: number; y: number; z: number };
};
/** Beyond this (m) a cell draws one broader tongue and no lick or low glow. */
const FIRE_LOD_M = 22;

/**
 * A fire `f.age` ms after it burst, flickering on `t` (s, the sprites' clock). After it burnt
 * out (age ≥ durationMs), its scorch alone, fading over FIRE_SCORCH_MS.
 */
export function drawFire(soft: Sprites, glow: Sprites, f: FireView, t: number) {
  const D = GRENADES.fire.durationMs;
  const cells = f.cells,
    n = cells.length / 4,
    age = f.age;
  if (age < 0 || age > D + FIRE_SCORCH_MS) return;
  // Scorch: the floor blackens where it has burnt (and stays a while after).
  const after = 1 - smooth(D, D + FIRE_SCORCH_MS, age);
  for (let i = 0; i < n; i++) {
    const burnt = age - cells[i * 4 + 3]!;
    if (burnt <= 0) continue;
    const h = hash(f.id * 7.7 + i * 1.31);
    soft.push(
      cells[i * 4]! + (h - 0.5) * 0.2,
      cells[i * 4 + 1]!,
      cells[i * 4 + 2]! + (hash(h * 41.3) - 0.5) * 0.2,
      1.05 + h * 0.3,
      0.52 * smooth(0, 1800, burnt) * after,
      f.id + i,
      2,
      0.05,
      0.045,
      0.04,
    );
  }
  if (age >= D) return;
  let lit = 0;
  for (let i = 0; i < n; i++) {
    if (!f.lit(i)) continue;
    const x = cells[i * 4]!,
      y = cells[i * 4 + 1]!,
      z = cells[i * 4 + 2]!,
      delay = cells[i * 4 + 3]!;
    const local = age - delay;
    const h = hash(f.id * 13.1 + i * 3.7),
      h2 = hash(h * 91.7 + 3.1),
      h3 = hash(h * 57.3 + 8.9);
    // Catching (with a flare), and dying down at its own moment over the last second and a half.
    const k = smooth(0, 400, local) * (1 - clamp01((age - (D - 1500 + h2 * 900)) / 600));
    if (k <= 0.01) continue;
    lit++;
    const flare = 1 + 0.5 * Math.exp(-local / 220);
    const core = 1 - clamp01(delay / 2000);
    // Fuel: patches burn high, others low (smooth over the floor, each fire its own).
    const fuel = 0.55 + 0.45 * Math.sin(x * 1.3 + f.id) * Math.sin(z * 1.1 - f.id * 0.7);
    const flick = 0.8 + 0.13 * Math.sin(t * 8.3 + h * 40) + 0.09 * Math.sin(t * 14.7 + h2 * 31);
    // Most low, a few tall tongues (taller towards the middle, where it pooled).
    const tall = (0.38 + 0.6 * h3 * fuel + (h3 > 0.85 ? 0.6 : 0) + 0.35 * core) * flick * flare * k;
    const seed = (f.id * 13 + i * 3.7) % 89;
    const far = f.eye
      ? (f.eye.x - x) ** 2 + (f.eye.y - y) ** 2 + (f.eye.z - z) ** 2 > FIRE_LOD_M ** 2
      : false;
    if (far) {
      glow.push(x, y, z, (tall * 1.15) / 1.25, Math.min(1, k * 1.4), seed, 1, 0.7, 0.14, 0.03);
      if (i % 2 === 0) glow.push(x, y + 0.02, z, 1.6, 0.1 * k * flick, seed, 2, 1, 0.42, 0.12);
      continue;
    }
    // A tongue (two where it burns high), jittered within the cell; a low, wide lick; a
    // glow low over it that runs the flames together into one burning floor.
    for (let j = 0; j < (fuel > 0.5 ? 2 : 1); j++) {
      const hj = hash(h * 13 + j * 5.3);
      glow.push(
        x + (hj - 0.5) * 0.55,
        y,
        z + (hash(h * 29 + j * 7.9) - 0.5) * 0.55,
        (tall * (j ? 0.55 + 0.3 * hj : 1)) / 1.25,
        Math.min(1, k * 1.4),
        seed + j * 17,
        1,
        0.7,
        0.14,
        0.03,
      );
    }
    glow.push(
      x + (h2 - 0.5) * 0.45,
      y,
      z + (h3 - 0.5) * 0.45,
      (0.32 + 0.14 * flick) * (0.6 + 0.4 * fuel),
      0.9 * k,
      seed + 41,
      1,
      0.9,
      0.26,
      0.05,
    );
    glow.push(x, y + 0.18, z, 0.8 + 0.3 * fuel, 0.22 * k * flick, seed + 7, 0, 1, 0.4, 0.08);
    // A faint warm light on the floor (every other cell: they overlap).
    if (i % 2 === 0) glow.push(x, y + 0.02, z, 1.6, 0.1 * k * flick, seed, 2, 1, 0.42, 0.12);
  }
  if (!lit) return;
  const life = 1 - smooth(D - 1500, D, age);
  const spread = Math.min(1, lit / 24);
  // Black smoke rising from random burning cells and drifting off with the wind (each fire's
  // own direction), lighter as it thins.
  const wind = hash(f.id * 0.37 + 0.5) * Math.PI * 2,
    wx = Math.cos(wind),
    wz = Math.sin(wind);
  const SMOKE = 34;
  for (let j = 0; j < SMOKE * spread; j++) {
    const span = 3.4 + hash(f.id + j * 1.7) * 1.4;
    const cyc = t / span + hash(f.id * 3.1 + j * 2.3);
    const ph = cyc - Math.floor(cyc);
    const i = Math.floor(hash(j * 7.13 + Math.floor(cyc) * 3.31 + f.id) * n);
    if (!f.lit(i)) continue;
    const drift = ph * ph * 2;
    const sway = (hash(j * 4.4 + Math.floor(cyc)) - 0.5) * 0.6 * ph;
    const shade = 0.07 + ph * 0.14;
    soft.push(
      cells[i * 4]! + wx * drift + sway,
      cells[i * 4 + 1]! + 0.85 + ph * (3 + hash(j * 5.9) * 1.4),
      cells[i * 4 + 2]! + wz * drift - sway,
      0.7 + ph * 2.3,
      0.34 * Math.min(1, ph / 0.15) * Math.pow(1 - ph, 1.3) * life,
      f.id * 5 + j,
      4,
      shade,
      shade * 0.96,
      shade * 0.92,
    );
  }
  // Embers flicking up out of it.
  for (let j = 0; j < 20; j++) {
    const span = 1.2 + hash(f.id * 1.9 + j) * 0.8;
    const cyc = t / span + hash(f.id + j * 3.7);
    const ph = cyc - Math.floor(cyc);
    const i = Math.floor(hash(j * 9.7 + Math.floor(cyc) * 1.37 + f.id * 0.3) * n);
    if (!f.lit(i)) continue;
    const a = hash(j * 2.1 + Math.floor(cyc)) * Math.PI * 2;
    glow.push(
      cells[i * 4]! + Math.cos(a) * ph * 0.6 + Math.sin(t * 3 + j) * 0.08,
      cells[i * 4 + 1]! + 0.2 + ph * (2.2 + hash(j * 3.3) * 1.5),
      cells[i * 4 + 2]! + Math.sin(a) * ph * 0.6,
      0.035 + hash(j * 6.1) * 0.03,
      (1 - ph) * (0.6 + 0.4 * Math.sin(t * 20 + j * 2.7)) * life,
      j,
      0,
      1,
      0.55,
      0.15,
    );
  }
}

/** Within this far of a puff's edge the eye counts as near a smoke cloud. */
export const SMOKE_NEAR_M = 6;
const SMOKE_JET = 18,
  SMOKE_WISPS = 12;
/** Sprites at most one smoke cloud pushes (soft). */
export const SMOKE_SPRITES = 3 * GRENADES.smoke.maxPuffs + SMOKE_JET + SMOKE_WISPS;

/**
 * A smoke cloud at server time `now`, flickering on `t` (s): what the eye sees of it (how much
 * of the in-smoke veil, and whether it is near the cloud). 2026-11-30 (owner: "more realistic /
 * csgo, warzone"; "the smoke effect should grow with the sound"):
 *
 * - The body: the puffs the server's sight test uses (effects.ts smokePhase, puffRadius), two
 *   sprites each a little larger than the puff, so the cloud never looks smaller than what it
 *   blocks; now lit from above (mode 5: lighter over each lump's top, darker beneath and lower
 *   down), as CS2's lit volumetric smoke and Warzone's white screens read, instead of flat grey.
 * - The can pouring it out while it hisses (the owner's recording, played as it pops): a jet
 *   of fresh white smoke spinning out of it, gone as the hiss stops and the cloud is full.
 * - Wisps: faint billows curling off the edge and drifting with each cloud's own wind, rising
 *   a little (the edge semi-transparent, as CS:GO's was; Warzone's screens "stretch with the
 *   wind"). Drawn only: the sight test is the body's.
 */
export function drawSmoke(
  soft: Sprites,
  smoke: { id: number; at: number; puffs: ArrayLike<number> },
  now: number,
  t: number,
  eye: { x: number; y: number; z: number } | null,
): { veil: number; near: boolean } {
  const S = GRENADES.smoke;
  const phase = smokePhase({ at: smoke.at, puffs: smoke.puffs as number[] }, now);
  let veil = 0,
    near = false;
  if (phase.age < 0 || phase.over) return { veil, near };
  const p = smoke.puffs,
    id = smoke.id;
  const ground = p[1]! - S.spacing * 0.55;
  for (let i = 0; i < phase.count; i++) {
    const r = puffRadius(i, phase.total, phase.age, phase.fade);
    if (r <= 0.02) continue;
    const x = p[i * 3]!,
      y = p[i * 3 + 1]!,
      z = p[i * 3 + 2]!;
    // A puff just out of the can is drawn faint and already near its size (swelling in place,
    // not a small dense ball in the air); never smaller than the puff the sight test uses.
    const full = S.puff * (1 - 0.35 * phase.fade),
      f = r / full;
    // Thinner towards the edge, which the sight test sees through too (it blocks once a line
    // has crossed blockDepth of puff).
    const alpha = phase.density * (1 - 0.25 * (i / phase.total) ** 2);
    // Darker low down, lighter on top, the shadows a little cool.
    const shade = 0.52 + 0.38 * clamp01((y - ground) / S.height);
    const seed = (id * 31 + i * 7.13) % 97;
    for (let k = 0; k < 2; k++)
      soft.push(
        x + (hash(seed + k * 3.1) - 0.5) * 0.35,
        y + (hash(seed + k * 5.7) - 0.5) * 0.25,
        z + (hash(seed + k * 9.3) - 0.5) * 0.35,
        // A little larger than the puff (never smaller: the cloud never looks smaller than
        // what the server's sight test blocks), some larger still: a lumpy outline.
        full * 2.9 * (0.55 + 0.45 * f) * (1 + 0.25 * hash(seed + k * 2.2)),
        alpha * 0.72 * Math.min(1, f * 1.3),
        seed + k,
        5,
        shade * 0.97,
        shade * 0.99,
        shade * 1.04,
      );
    // Billows heaped on the top: an uneven crown above what blocks sight (over any head).
    const up = (y - ground) / S.height;
    if (up > 0.62 && hash(seed * 1.9) > 0.45)
      soft.push(
        x + (hash(seed * 2.7) - 0.5) * 0.5,
        y + r * (0.45 + 0.4 * hash(seed * 3.9)),
        z + (hash(seed * 4.3) - 0.5) * 0.5,
        r * 2.3 * (0.8 + 0.4 * hash(seed * 5.1)),
        alpha * 0.5,
        seed + 3,
        5,
        0.9,
        0.91,
        0.94,
      );
    if (eye) {
      const dx = eye.x - x,
        dy = eye.y - y,
        dz = eye.z - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      // The veil thickens over the outer third of each puff instead of all at once at its
      // edge (no step of half the cloud's density as you cross it, no flicker where a swelling
      // puff's edge passes back and forth over the eye).
      if (d2 < r * r) veil += 0.5 * phase.density * Math.min(1, (1 - Math.sqrt(d2) / r) / 0.35);
      if (d2 < (r + SMOKE_NEAR_M) ** 2) near = true;
    }
  }
  // The can pouring it out, spinning, while it hisses.
  const hiss = 1 - smooth(S.expandMs - 500, S.expandMs, phase.age);
  if (hiss > 0)
    for (let j = 0; j < SMOKE_JET; j++) {
      const c = t * 1.7 + j / SMOKE_JET + id * 0.13;
      const ph = c - Math.floor(c);
      const a = t * 2.6 + j * 0.9 + id,
        reach = ph * (1.1 + 0.6 * hash(id + j * 1.3));
      soft.push(
        p[0]! + Math.cos(a) * reach,
        ground + 0.1 + ph * 0.35 + ph * ph * 0.9,
        p[2]! + Math.sin(a) * reach,
        0.45 + ph * 1.4,
        0.75 * Math.pow(1 - ph, 1.2) * hiss * Math.min(1, phase.age / 120),
        id * 3 + j,
        5,
        0.9,
        0.9,
        0.92,
      );
    }
  // Wisps off the edge, drifting with this cloud's wind and rising a little.
  const wind = hash(id * 0.71 + 0.3) * Math.PI * 2,
    wx = Math.cos(wind),
    wz = Math.sin(wind);
  const outer = Math.floor(phase.total * 0.6);
  for (let j = 0; j < SMOKE_WISPS && phase.total > 0; j++) {
    const c = t / (8 + hash(id + j) * 4) + hash(id * 2.3 + j * 1.7);
    const ph = c - Math.floor(c);
    const i = outer + Math.floor(hash(j * 5.3 + Math.floor(c) * 2.9 + id) * (phase.total - outer));
    const r = puffRadius(i, phase.total, phase.age, phase.fade);
    if (i >= phase.count || r <= 0.2) continue;
    const shade = 0.78 + 0.1 * hash(j + id);
    soft.push(
      p[i * 3]! + wx * ph * 1.8 + (hash(j * 3.1) - 0.5) * 0.6,
      p[i * 3 + 1]! + ph * 0.7,
      p[i * 3 + 2]! + wz * ph * 1.8 + (hash(j * 4.7) - 0.5) * 0.6,
      1.3 + ph * 1.5,
      0.24 * Math.sin(Math.PI * ph) * phase.density,
      id * 7 + j,
      5,
      shade,
      shade,
      shade * 1.03,
    );
  }
  return { veil, near };
}
