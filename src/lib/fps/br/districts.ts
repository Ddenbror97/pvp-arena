import type { WorldMeta } from "./world";

/**
 * The island's districts (world polish, 2026-11-29): what each named place is built like, for
 * the buildings' paint and wear (building-weather.ts) and the house lots' fences and walls
 * (layout.ts yards). Pure data and lookups, shared by the renderer and the server's layout.
 */

/** A district reaches this far past its place's radius (share of the radius). */
export const DISTRICT_REACH = 1.12;

export type District = {
  /** Its walls' paints (sRGB). */
  paints: number[][];
  /** Share of the light, plain walls painted (the rest keep the model's own colour). */
  repaint: number;
  /** How worn its buildings are (0 new … 1 derelict), about which each placement varies. */
  age: number;
  /** Moss and damp (0 … 1). */
  damp: number;
  /** What shows where the paint is gone: 0 plaster or bare wood, 1 brick. */
  brick: number;
  /** How much of the paint has gone (0 none … 3 a lot). */
  peel: 0 | 1 | 2 | 3;
};

/**
 * The island's districts. Each named place is one by its kind (KIND) or its id (PLACE); the
 * open country between them is "rural". Muted, sun-faded colours: nothing saturated.
 */
export const DISTRICTS: Record<string, District> = {
  // Farms, cabins and compounds: old wood, faded paint.
  rural: {
    paints: [
      [0.48, 0.2, 0.16], // barn red
      [0.3, 0.4, 0.31], // dark green
      [0.72, 0.6, 0.36], // ochre
      [0.82, 0.8, 0.72], // dirty white
      [0.42, 0.5, 0.55], // grey blue
      [0.42, 0.31, 0.22], // brown
      [0.36, 0.56, 0.54], // weathered turquoise
      [0.8, 0.72, 0.45], // faded yellow
    ],
    repaint: 0.55,
    age: 0.75,
    damp: 0.4,
    brick: 0,
    peel: 3,
  },
  // Northstar: clapboard houses in muted colours.
  residential: {
    paints: [
      [0.45, 0.55, 0.66], // desaturated blue
      [0.56, 0.64, 0.5], // sage
      [0.87, 0.82, 0.68], // cream
      [0.84, 0.76, 0.5], // aged yellow
      [0.6, 0.3, 0.25], // muted brick red
      [0.66, 0.66, 0.62], // dove grey
      [0.42, 0.62, 0.6], // weathered turquoise
      [0.72, 0.47, 0.36], // faded terracotta
    ],
    repaint: 0.62,
    age: 0.5,
    damp: 0.25,
    brick: 0,
    peel: 2,
  },
  // Millhaven, the works, the quarry, the yards: dark greens and blues, rust.
  industrial: {
    paints: [
      [0.27, 0.38, 0.33], // dark green
      [0.3, 0.42, 0.52], // industrial blue
      [0.5, 0.28, 0.18], // rust
      [0.5, 0.5, 0.48], // grey
      [0.66, 0.55, 0.3], // ochre
      [0.3, 0.46, 0.48], // teal
      [0.75, 0.74, 0.68], // off-white
      [0.52, 0.27, 0.2], // brick
    ],
    repaint: 0.58,
    age: 0.8,
    damp: 0.3,
    brick: 1,
    peel: 3,
  },
  // Crossroads: adobe, stucco and tile, dry.
  adobe: {
    paints: [
      [0.74, 0.45, 0.32], // terracotta
      [0.8, 0.68, 0.5], // sandstone
      [0.84, 0.76, 0.62], // beige
      [0.85, 0.72, 0.42], // aged yellow plaster
      [0.78, 0.56, 0.5], // dusty pink
      [0.4, 0.62, 0.6], // turquoise
      [0.88, 0.84, 0.74], // off-white
      [0.62, 0.36, 0.24], // red ochre
    ],
    repaint: 0.62,
    age: 0.55,
    damp: 0.03,
    brick: 0,
    peel: 2,
  },
  // Bayview, the cove, the island villages: whitewash and pastels, kept up.
  coastal: {
    paints: [
      [0.9, 0.89, 0.84], // whitewash
      [0.9, 0.85, 0.7], // cream
      [0.62, 0.74, 0.82], // pale blue
      [0.9, 0.82, 0.55], // pastel yellow
      [0.86, 0.6, 0.5], // salmon
      [0.6, 0.78, 0.7], // seafoam
      [0.82, 0.74, 0.6], // sand
      [0.86, 0.7, 0.68], // pale pink
    ],
    repaint: 0.3,
    age: 0.38,
    damp: 0.18,
    brick: 0,
    peel: 1,
  },
  // Downtown, the stadium quarter, the suburbs: brick and plaster, mixed.
  urban: {
    paints: [
      [0.8, 0.78, 0.72], // dirty off-white
      [0.6, 0.6, 0.58], // concrete grey
      [0.76, 0.68, 0.55], // beige
      [0.58, 0.3, 0.26], // muted red
      [0.46, 0.54, 0.62], // blue grey
      [0.75, 0.63, 0.4], // ochre
      [0.46, 0.5, 0.38], // olive
      [0.7, 0.46, 0.36], // terracotta
    ],
    repaint: 0.5,
    age: 0.58,
    damp: 0.22,
    brick: 1,
    peel: 2,
  },
  // The base and the prison: olive, field grey, concrete.
  military: {
    paints: [
      [0.36, 0.4, 0.26], // olive
      [0.44, 0.5, 0.38], // faded military green
      [0.58, 0.58, 0.54], // concrete
      [0.7, 0.64, 0.48], // sand
      [0.34, 0.38, 0.27], // dark olive
      [0.5, 0.55, 0.5], // grey green
      [0.62, 0.58, 0.42], // khaki
      [0.42, 0.45, 0.42], // field grey
    ],
    repaint: 0.5,
    age: 0.65,
    damp: 0.28,
    brick: 0,
    peel: 2,
  },
  // The hospital, the airfield, the superstore: pale and plain, maintained.
  institutional: {
    paints: [
      [0.85, 0.84, 0.8], // off-white
      [0.68, 0.76, 0.82], // pale blue
      [0.82, 0.76, 0.64], // beige
      [0.7, 0.78, 0.7], // pale green
      [0.7, 0.7, 0.68], // grey
      [0.88, 0.83, 0.7], // cream
      [0.82, 0.72, 0.5], // light ochre
      [0.56, 0.64, 0.7], // blue grey
    ],
    repaint: 0.35,
    age: 0.38,
    damp: 0.14,
    brick: 0,
    peel: 1,
  },
  // Riverwood and the cabins in the trees: brown wood, dark paint, moss.
  forest: {
    paints: [
      [0.4, 0.29, 0.2], // brown
      [0.29, 0.39, 0.3], // dark green
      [0.46, 0.2, 0.16], // barn red
      [0.5, 0.48, 0.44], // grey wood
      [0.66, 0.54, 0.32], // ochre
      [0.36, 0.44, 0.5], // slate blue
      [0.8, 0.76, 0.64], // cream
      [0.38, 0.42, 0.28], // moss green
    ],
    repaint: 0.5,
    age: 0.7,
    damp: 0.8,
    brick: 0,
    peel: 3,
  },
  // The ruins and the fortress: stone as it is, old and green.
  ruins: {
    paints: [[0.6, 0.58, 0.52]],
    repaint: 0,
    age: 0.9,
    damp: 0.85,
    brick: 0,
    peel: 0,
  },
};
export const DISTRICT_IDS = Object.keys(DISTRICTS);

const KIND: Record<string, string> = {
  "town-large": "residential",
  town: "urban",
  "town-industrial": "industrial",
  commercial: "adobe",
  mountain: "forest",
  "forest-compounds": "forest",
  quarry: "industrial",
  hospital: "institutional",
  dam: "industrial",
  cabins: "forest",
  prison: "military",
  military: "military",
  industrial: "industrial",
  superstore: "institutional",
  airfield: "institutional",
  residential: "urban",
  downtown: "urban",
  park: "urban",
  stadium: "urban",
  ruins: "ruins",
  fortress: "ruins",
};
const PLACE: Record<string, string> = {
  bayview: "coastal",
  "fishers-cove": "coastal",
  "island-village": "coastal",
  "west-point": "coastal",
  eastport: "coastal",
  riverwood: "forest",
};

/** The district of a named place. */
export function districtOf(poi: { id: string; kind: string }): string {
  return PLACE[poi.id] ?? KIND[poi.kind] ?? "rural";
}

/** The district at a point: the place it lies deepest inside, or the open country. */
export function districtAt(meta: Pick<WorldMeta, "pois">, x: number, z: number): string {
  let best: number = DISTRICT_REACH,
    found = "rural";
  for (const p of meta.pois) {
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < best) {
      best = d;
      found = districtOf(p);
    }
  }
  return found;
}
