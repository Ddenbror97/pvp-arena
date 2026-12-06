import * as THREE from "three";

/**
 * Interiors that differ from house to house (owner, 2026-11-15: "audit all buildings that dont
 * have any color/design inside the house? example colors on the walls and wood on the floor?
 * many houses looks the same in the interior. use diffrent colors or design"). Hundreds of
 * placements share one model each (467 houses, 447 bungalows), so their rooms were identical:
 * pale walls, one flat brown floor, dark ceilings. The near LOD's interior surfaces (prepared
 * by art/blender/br/interior_style.mjs: materials "Interior walls and ceiling" and "Access
 * floor and steps") are painted here per placement, from a hash of where it stands: a wall
 * colour (some homes papered in stripes), a floor of planks in one of several woods, tiles or
 * carpet, a light ceiling, Deterministic, no textures, no extra draws.
 */
export const INTERIOR_WALLS = "Interior walls and ceiling";
export const INTERIOR_FLOORS = "Access floor and steps";

export type InteriorKind =
  "home" | "shop" | "office" | "works" | "hall" | "loft" | "modern" | "heritage" | "rustic";

/**
 * The fifty new town buildings' rooms (2026-11-29, owner: "diffrent color/interiors on those
 * new 50 buildings"): four finishes no older house has. Lofts: bare or painted brick, wide
 * reclaimed planks or polished concrete, a grey ceiling. Modern: white and grey walls with an
 * accent wall in some rooms, long light-oak boards, large tiles or polished concrete, a shadow
 * gap for a skirting. Heritage: deep colours, a small lattice paper above a panelled wainscot,
 * chevron parquet, patterned cement tiles or a deep carpet. Rustic: board walls (bare or
 * painted) or limewash in earth colours, wide planks, terracotta squares or stone flags, a
 * boarded ceiling. Each kind is one more program for the walls and one for the floors,
 * compiled at load with the rest.
 */
const NEW_KINDS = new Set<InteriorKind>(["loft", "modern", "heritage", "rustic"]);

/** The buildings whose rooms are painted, and how. */
export const INTERIOR_STYLE: Record<string, InteriorKind> = {
  house: "home",
  "rural-house": "home",
  cabin: "home",
  "rural-wood-1": "home",
  "rural-wood-4": "home",
  "rural-mobile-home": "home",
  "rural-trailer": "home",
  bungalow: "home",
  townhouse: "home",
  apartment: "home",
  // The rebuilt towns' houses (2026-11-27): their rooms painted per placement.
  "cr-adobe-courtyard": "home",
  "cr-barn-lofts": "home",
  "cr-desert-modern": "home",
  "cr-feed-store": "home",
  "cr-foursquare": "home",
  "cr-hacienda": "home",
  "cr-mission-house": "home",
  "cr-motor-court": "home",
  "cr-pueblo-terraces": "home",
  "cr-ranch-two": "home",
  "cr-stucco-duplex": "home",
  "cr-trading-post": "home",
  "mh-block-flats": "home",
  "mh-company-house": "home",
  "mh-container-flats": "home",
  "mh-corner-tavern": "home",
  "mh-dutch-duplex": "home",
  "mh-foreman-house": "home",
  "mh-gambrel-house": "home",
  "mh-garage-flats": "home",
  "mh-mill-lofts": "home",
  "mh-sawtooth-works": "home",
  "mh-tenement": "home",
  "mh-worker-row": "home",
  "ns-brick-walkup": "home",
  "ns-colonial": "home",
  "ns-corner-store": "home",
  "ns-cottage-tower": "home",
  "ns-fourplex": "home",
  "ns-garden-apartments": "home",
  "ns-main-street": "home",
  "ns-mansard-flats": "home",
  "ns-rowhouses": "home",
  "ns-saltbox": "home",
  "ns-triple-decker": "home",
  "ns-victorian": "home",
  "rw-boathouse": "home",
  "rw-cabin-duplex": "home",
  "rw-chalet": "home",
  "rw-craftsman": "home",
  "rw-log-house": "home",
  "rw-lookout-house": "home",
  "rw-mercantile": "home",
  "rw-mill-row": "home",
  "rw-river-flats": "home",
  "rw-split-modern": "home",
  "rw-stone-cottage": "home",
  "rw-timber-lodge": "home",
  // The fifty infill buildings (2026-11-29, designs_infill.py), each town's new ones in more
  // than one of the four new finishes.
  "mh-brewery": "loft",
  "mh-pumphouse-flats": "loft",
  "mh-steel-lofts": "loft",
  "mh-union-hall": "loft",
  "ns-firehouse-lofts": "loft",
  "rw-sawyer-flats": "loft",
  "nf-garage-duplex": "modern",
  "nf-gallery-flats": "modern",
  "nf-modern-box": "modern",
  "nf-split-level": "modern",
  "ns-glass-townhouses": "modern",
  "rw-black-barnhouse": "modern",
  "rw-glass-cabin": "modern",
  "cr-diner-flats": "heritage",
  "cr-spanish-revival": "heritage",
  "mh-bakery-row": "heritage",
  "mh-boarding-house": "heritage",
  "nf-colonial-revival": "heritage",
  "nf-corner-cafe": "heritage",
  "ns-bank-flats": "heritage",
  "ns-deco-hotel": "heritage",
  "ns-federal-house": "heritage",
  "ns-shingle-cottage": "heritage",
  "cr-casita-mirador": "rustic",
  "cr-courtyard-flats": "rustic",
  "cr-stone-ranch": "rustic",
  "cr-territorial": "rustic",
  "rw-a-frame": "rustic",
  "rw-fisher-house": "rustic",
  "rw-river-inn": "rustic",
  // La Shopping (2026-11-29, designs_lashopping.py): the mall's shops and stores; round it, its
  // city buildings in the finishes the infill's have.
  "la-shopping-mall": "shop",
  "ls-boutique-hotel": "heritage",
  "ls-clinic": "office",
  "ls-corner-cafe": "rustic",
  "ls-office": "office",
  "ls-residences": "modern",
  "ls-shops-red": "loft",
  "ls-shops-teal": "heritage",
  "ls-townhouses": "modern",
  // The towns' dead space built on (2026-11-29, designs_more.py): eighteen designs in the same
  // finishes, a few of them halls, works or offices by what they are.
  "mh-court-tenement": "heritage",
  "mh-clock-hall": "office",
  "mh-owners-villa": "heritage",
  "mh-print-works": "works",
  "mh-chapel-lofts": "loft",
  "mh-dock-flats": "loft",
  "rw-porch-farmhouse": "rustic",
  "rw-ranger-station": "office",
  "rw-sunroom-cottage": "heritage",
  "rw-timber-rows": "rustic",
  "rw-tannery-loft": "loft",
  "rw-boat-builders": "works",
  "nf-cape-cod": "heritage",
  "nf-tudor-house": "heritage",
  "nf-prairie-house": "modern",
  "nf-court-condos": "modern",
  "nf-mid-century": "modern",
  "nf-corner-pharmacy": "shop",
  "brick-shop": "shop",
  "rural-store-1": "shop",
  "rural-store-5": "shop",
  "rural-diner": "shop",
  "strip-mall": "shop",
  "car-showroom": "shop",
  // The school (own build, 2026-11-29; owner: "colors to the inside"): each school's rooms
  // painted as a home's are, one of the bright colours over a two-tone dado.
  school: "home",
  "fire-station": "office",
  "police-station": "office",
  "ind-office-trailer": "office",
  // (2026-11-22, owner: "audit missing buildings with no colors on the walls or floor": the
  // halls, sheds and churches below kept the liners' flat pale grey walls and floors.)
  "factory-hall": "works",
  "ind-smith": "works",
  "ind-warehouse-1": "works",
  "ind-warehouse-3": "works",
  "ind-warehouse-4": "works",
  "ind-warehouse-5": "works",
  "ind-building-1": "works",
  "ind-terminal": "works",
  "ind-factory": "works",
  "ind-generic-2": "works",
  "rural-quonset": "works",
  "hangar-j": "works",
  "brick-substation": "works",
  "rail-depot": "works",
  barn: "works",
  church: "hall",
  chapel: "hall",
  conservatory: "hall",
  // The Central Hospital quarter (2026-12-05): clinics and offices, flats, shops, works.
  // (The clinics and offices in the homes' colours, furnished as offices (furnish.ts FURNISH_AS):
  // the offices' pale walls and grey carpet read as "grey inside. no colors on floor or wall"
  // (owner, 2026-12-05).)
  "hq-specialist-centre": "home",
  "hq-outpatient-clinic": "home",
  "hq-imaging-centre": "home",
  "hq-dental-eye-clinic": "home",
  "hq-rehab-centre": "home",
  "hq-admin-tower": "home",
  "hq-records-office": "home",
  "hq-ambulance-station": "home",
  "hq-training-centre": "home",
  "hq-loggia-flats": "modern",
  "hq-stepped-terraces": "modern",
  "hq-slat-villa": "modern",
  "hq-staff-galleries": "modern",
  "hq-sawtooth-rowhouses": "modern",
  "hq-gable-flats": "home",
  "hq-corner-flats": "home",
  "hq-hill-flats": "home",
  "hq-black-gable-house": "home",
  "hq-bakery-flats": "home",
  "hq-pharmacy": "shop",
  "hq-square-cafe": "shop",
  "hq-corner-store": "shop",
  "hq-cycle-workshop": "shop",
  "hq-florist": "shop",
  "hq-minimarket": "shop",
  "hq-hill-restaurant": "shop",
  "hq-works-depot": "works",
  "hq-pump-house": "works",
  "hq-estates-garage": "works",
  // The ring's colourways (2026-12-05): as the designs they repaint.
  "hq-gable-flats-sage": "home",
  "hq-hill-flats-brick": "home",
  "hq-loggia-flats-ochre": "modern",
  "hq-sawtooth-rowhouses-terra": "modern",
  "hq-white-gable-house": "home",
  "hq-square-cafe-blue": "shop",
};

/** sRGB palettes (converted to linear in the shader), picked by the placement's hash. */
const WALLS: Record<InteriorKind, number[][]> = {
  home: [
    [0.96, 0.9, 0.76], // cream
    [0.66, 0.78, 0.66], // sage
    [0.7, 0.8, 0.92], // sky blue
    [0.97, 0.78, 0.64], // peach
    [0.86, 0.62, 0.6], // dusty rose
    [0.8, 0.74, 0.9], // lavender
    [0.96, 0.86, 0.56], // ochre
    [0.56, 0.66, 0.76], // slate blue
    [0.84, 0.9, 0.68], // pistachio
    [0.93, 0.93, 0.9], // white
    [0.72, 0.6, 0.5], // tan
    [0.6, 0.74, 0.74], // teal grey
  ],
  shop: [
    [0.95, 0.95, 0.93],
    [0.86, 0.88, 0.88],
    [0.95, 0.9, 0.78],
    [0.76, 0.88, 0.8],
    [0.9, 0.82, 0.7],
    [0.82, 0.86, 0.92],
  ],
  office: [
    [0.9, 0.9, 0.88],
    [0.78, 0.82, 0.86],
    [0.86, 0.84, 0.78],
    [0.74, 0.8, 0.76],
  ],
  // Painted works walls (a darker dado band below 1.2 m, works.dado).
  works: [
    [0.7, 0.8, 0.68], // works green
    [0.9, 0.86, 0.7], // cream
    [0.66, 0.74, 0.82], // blue grey
    [0.92, 0.84, 0.52], // safety yellow, faded
    [0.78, 0.6, 0.5], // brick red wash
    [0.82, 0.82, 0.8], // light grey
  ],
  // Whitewash, limewash and pale stone.
  hall: [
    [0.95, 0.93, 0.86],
    [0.9, 0.86, 0.76],
    [0.84, 0.86, 0.88],
    [0.92, 0.88, 0.8],
  ],
  // Painted brick (the bare brick: BRICK).
  loft: [
    [0.94, 0.93, 0.9], // white
    [0.78, 0.77, 0.74], // warm grey
    [0.36, 0.46, 0.4], // bottle green
    [0.32, 0.36, 0.42], // charcoal blue
    [0.86, 0.8, 0.7], // stone
  ],
  // Whites and greys (the accent walls: ACCENT).
  modern: [
    [0.96, 0.96, 0.95],
    [0.93, 0.92, 0.89],
    [0.85, 0.86, 0.86],
    [0.88, 0.85, 0.8], // greige
  ],
  // Deep heritage colours (the paper's lattice lighter, the wainscot below).
  heritage: [
    [0.5, 0.18, 0.18], // oxblood
    [0.2, 0.36, 0.28], // forest green
    [0.2, 0.26, 0.42], // navy
    [0.82, 0.64, 0.26], // mustard
    [0.42, 0.26, 0.4], // plum
    [0.22, 0.44, 0.46], // teal
    [0.62, 0.42, 0.34], // terracotta
  ],
  // Limewash in earth colours, and the painted boards.
  rustic: [
    [0.9, 0.78, 0.62], // adobe
    [0.86, 0.62, 0.5], // terracotta pink
    [0.92, 0.82, 0.56], // ochre
    [0.94, 0.9, 0.82], // lime white
    [0.66, 0.74, 0.7], // sage
    [0.62, 0.72, 0.82], // pale blue
  ],
};
/** Loft brick, modern accent walls, heritage cement tiles (sRGB). */
const BRICK = [
  [0.62, 0.3, 0.22], // red
  [0.5, 0.3, 0.24], // brown
  [0.7, 0.42, 0.3], // orange
  [0.44, 0.26, 0.26], // purple brown
];
const ACCENT = [
  [0.24, 0.25, 0.27], // charcoal
  [0.26, 0.38, 0.32], // deep green
  [0.7, 0.42, 0.32], // terracotta
  [0.2, 0.28, 0.42], // navy
  [0.8, 0.62, 0.3], // ochre
];
const CEMENT = [
  [0.9, 0.86, 0.76], // cream
  [0.66, 0.34, 0.26], // terracotta
  [0.2, 0.28, 0.42], // navy
  [0.16, 0.16, 0.16], // black
  [0.3, 0.46, 0.38], // green
];
/** Modern large tiles; rustic terracotta squares (sRGB). */
const SLABS = [
  [0.78, 0.78, 0.76], // light grey
  [0.82, 0.76, 0.66], // limestone
  [0.34, 0.35, 0.36], // anthracite
];
const TERRACOTTA = [
  [0.74, 0.44, 0.3],
  [0.66, 0.38, 0.26],
  [0.8, 0.54, 0.36],
];
/** The terracotta squares' mean colour (linear), what a floor of them averages to from afar. */
const TERRA_MEAN = `vec3(${[0, 1, 2]
  .map((k) => (TERRACOTTA.reduce((t, c) => t + c[k]! ** 2.2, 0) / TERRACOTTA.length).toFixed(4))
  .join(", ")})`;
/** Works floors: concrete and painted epoxy; hall floors: stone flags. */
const CONCRETE = [
  [0.58, 0.58, 0.56],
  [0.5, 0.52, 0.5],
  [0.42, 0.56, 0.46], // green epoxy
  [0.62, 0.56, 0.44], // ochre epoxy
  [0.54, 0.4, 0.36], // oxide red
];
const STONE = [
  [0.74, 0.68, 0.56], // sandstone
  [0.6, 0.6, 0.58], // grey slate
  [0.7, 0.62, 0.52],
  [0.8, 0.76, 0.68],
];
/** Floor woods (planks), tile colours, carpets. */
const WOODS = [
  [0.66, 0.46, 0.28], // oak
  [0.42, 0.28, 0.18], // walnut
  [0.8, 0.62, 0.42], // pine
  [0.6, 0.56, 0.5], // grey-washed
  [0.58, 0.33, 0.22], // cherry
  [0.74, 0.58, 0.4], // ash
];
const TILES = [
  [0.92, 0.91, 0.88],
  [0.78, 0.5, 0.38], // terracotta
  [0.7, 0.72, 0.74],
  [0.86, 0.8, 0.66],
];
const CARPETS = [
  [0.48, 0.16, 0.18], // burgundy
  [0.2, 0.26, 0.42], // navy
  [0.76, 0.7, 0.58], // beige
  [0.3, 0.42, 0.3], // green
  [0.5, 0.48, 0.46], // grey
];
/** Share of floors that are planks, tiles (the rest carpet), by kind. */
const FLOOR_MIX: Record<InteriorKind, [number, number]> = {
  home: [0.6, 0.82],
  shop: [0.25, 0.9],
  office: [0.2, 0.5],
  works: [0, 0],
  hall: [0, 0],
  // (The new kinds pick their own floors: NEW_FLOORS.)
  loft: [0, 0],
  modern: [0, 0],
  heritage: [0, 0],
  rustic: [0, 0],
};

const glslList = (name: string, list: number[][]) =>
  `vec3 ${name}(float i) {\n` +
  list
    .map(
      (c, k) =>
        `  ${k ? "else " : ""}${k < list.length - 1 ? `if (i < ${(k + 0.5).toFixed(1)}) ` : ""}return pow(vec3(${c.map((v) => v.toFixed(3)).join(", ")}), vec3(2.2));`,
    )
    .join("\n") +
  "\n}\n";

/** The new kinds' helpers and colour lists (fragment shader, after brHash). */
const NEW_COMMON = `
        ${glslList("brBrick", BRICK)}
        ${glslList("brAccent", ACCENT)}
        ${glslList("brCement", CEMENT)}
        ${glslList("brSlab", SLABS)}
        ${glslList("brTerra", TERRACOTTA)}
        // 1 on the joint lines (half-width w, in cells) of t, antialiased; lines finer than a
        // pixel fade to nothing, so a pattern seen from afar does not shimmer.
        float brInLine(float t, float w) {
          float f = abs(fract(t + 0.5) - 0.5);
          float aa = max(fwidth(t), 1.0e-4);
          return (1.0 - smoothstep(w, w + aa, f)) * clamp(1.0 - aa * 2.0, 0.0, 1.0);
        }
        // A cell's random shade h, evened out to the mean where the cells (c: the coordinate in
        // cells across their narrow side) are under a pixel or two: a random shade per sub-pixel
        // cell is noise that changes with every step.
        float brTone(float h, float c) { return mix(0.5, h, clamp(1.5 - fwidth(c) * 3.0, 0.0, 1.0)); }
        // A grain's sine (phase p, radians) likewise, gone where its period is under a few pixels.
        float brGrain(float p) { return sin(p) * clamp(1.5 - fwidth(p) * 0.48, 0.0, 1.0); }
        float brInNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(brHash(i), brHash(i + vec2(1.0, 0.0)), f.x), mix(brHash(i + vec2(0.0, 1.0)), brHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`;

/** The new kinds' floors (`uv` along the room, `s` the placement's picks). */
const NEW_FLOORS: Partial<Record<InteriorKind, string>> = {
  loft: `if (true) {
              if (s.x < 0.55) {
                // Wide reclaimed planks, 0.24 m, in long lengths, dark and uneven.
                float row = floor(uv.y / 0.24);
                float u = uv.x + brHash(vec2(row, 5.3)) * 6.0;
                float seg = floor(u / 2.4);
                vec3 wood = brWood(floor(fract(s.z * 3.7) * ${WOODS.length}.0)) * 0.78;
                float shade = 0.76 + 0.36 * brTone(brHash(vec2(row, seg)), uv.y / 0.24);
                float grain = 0.93 + 0.07 * brGrain(u * 23.0 + brHash(vec2(row, seg + 3.0)) * 6.0);
                float seam = max(brInLine(uv.y / 0.24, 0.02), brInLine(u / 2.4, 0.004));
                diffuseColor.rgb = wood * shade * grain * mix(1.0, 0.4, seam);
              } else {
                // Polished concrete: soft clouds, a saw cut every 4 m.
                vec3 c = brConcrete(floor(s.z * 2.0)) * 1.1;
                float cloud = 0.88 + 0.16 * brInNoise(uv * 0.8) + 0.06 * (brTone(brInNoise(uv * 5.0), uv.y * 5.0) - 0.5);
                float cut = max(brInLine(uv.x / 4.0, 0.0015), brInLine(uv.y / 4.0, 0.0015));
                diffuseColor.rgb = c * cloud * mix(1.0, 0.6, cut);
              }
            }`,
  modern: `if (true) {
              if (s.x < 0.4) {
                // Long light-oak boards, 0.2 m by 2.2 m, staggered by thirds.
                float row = floor(uv.y / 0.2);
                float u = uv.x + mod(row, 3.0) * 0.73;
                float seg = floor(u / 2.2);
                vec3 wood = brWood(s.z < 0.5 ? 5.0 : 2.0) * 1.05;
                float shade = 0.9 + 0.16 * brTone(brHash(vec2(row, seg)), uv.y / 0.2);
                float grain = 0.95 + 0.05 * brGrain(u * 31.0 + brHash(vec2(row, seg + 5.0)) * 6.0);
                float seam = max(brInLine(uv.y / 0.2, 0.012), brInLine(u / 2.2, 0.002));
                diffuseColor.rgb = wood * shade * grain * mix(1.0, 0.55, seam);
              } else if (s.x < 0.78) {
                // Large tiles 1.2 m by 0.6 m, half-bond, a fine joint.
                vec2 t = vec2(uv.x / 1.2 + 0.5 * mod(floor(uv.y / 0.6), 2.0), uv.y / 0.6);
                float j = max(brInLine(t.x, 0.003), brInLine(t.y, 0.006));
                vec3 a = brSlab(floor(s.z * ${SLABS.length}.0));
                vec3 tile = a * (0.95 + 0.06 * brTone(brHash(floor(t)), t.y)) * (0.96 + 0.05 * brInNoise(uv * 3.0));
                diffuseColor.rgb = mix(tile, a * 0.55, j);
              } else {
                // Pale polished concrete, seamless.
                vec3 c = pow(vec3(0.7, 0.69, 0.66), vec3(2.2));
                diffuseColor.rgb = c * (0.9 + 0.12 * brInNoise(uv * 0.7) + 0.05 * (brTone(brInNoise(uv * 4.0), uv.y * 4.0) - 0.5));
              }
            }`,
  heritage: `if (true) {
              if (s.x < 0.5) {
                // Chevron parquet: columns 0.42 m wide, blocks 9 cm laid at 45 degrees, each
                // column the other way.
                float cw = 0.42;
                float c = floor(uv.x / cw);
                float a = fract(uv.x / cw) * cw;
                float v = uv.y + (mod(c, 2.0) < 1.0 ? a : -a);
                float row = floor(v / 0.09);
                vec3 wood = brWood(floor(s.z * ${WOODS.length}.0));
                float shade = 0.8 + 0.3 * brTone(brHash(vec2(row, c)), v / 0.09);
                float seam = max(brInLine(v / 0.09, 0.03), brInLine(uv.x / cw, 0.008));
                diffuseColor.rgb = wood * shade * mix(1.0, 0.45, seam);
              } else if (s.x < 0.82) {
                // Cement tiles, 0.2 m: a diamond in a ring, a third colour in the corners.
                vec2 t = uv / 0.2;
                vec2 f = fract(t) - 0.5;
                float d = abs(f.x) + abs(f.y);
                float aa = max(fwidth(d), 1.0e-4);
                float k = floor(s.z * 4.0);
                vec3 ground = brCement(0.0);
                vec3 a = brCement(mod(k, 4.0) + 1.0);
                vec3 b = brCement(mod(k + 2.0, 4.0) + 1.0);
                vec3 tile = mix(a, ground, smoothstep(0.2 - aa, 0.2 + aa, d));
                tile = mix(tile, b, smoothstep(0.3 - aa, 0.3 + aa, d) - smoothstep(0.36 - aa, 0.36 + aa, d));
                tile = mix(tile, a, smoothstep(0.78 - aa, 0.78 + aa, d));
                // Seen from afar: the tile's average.
                float fine = clamp(1.6 - fwidth(t.x) * 3.0, 0.0, 1.0);
                tile = mix((a * 0.3 + ground * 0.55 + b * 0.15), tile, fine);
                float g = max(brInLine(t.x, 0.02), brInLine(t.y, 0.02));
                diffuseColor.rgb = mix(tile * (0.94 + 0.08 * brTone(brHash(floor(t)), t.y)), pow(vec3(0.55), vec3(2.2)), g);
              } else {
                // A deep carpet.
                vec3 c = brCarpet(floor(fract(s.z * 3.1) * 2.0)) * 0.9;
                diffuseColor.rgb = c * (0.92 + 0.08 * brTone(brInNoise(vBrInWorld.xz * 9.0), vBrInWorld.z * 9.0));
              }
            }`,
  rustic: `if (true) {
              if (s.x < 0.5) {
                // Wide pine or oak planks, 0.25 m, long, dark gaps between.
                float row = floor(uv.y / 0.25);
                float u = uv.x + brHash(vec2(row, 1.7)) * 5.0;
                float seg = floor(u / 3.0);
                vec3 wood = brWood(s.z < 0.5 ? 2.0 : 0.0);
                float shade = 0.8 + 0.3 * brTone(brHash(vec2(row, seg)), uv.y / 0.25);
                float grain = 0.92 + 0.08 * brGrain(u * 19.0 + brHash(vec2(row, seg + 2.0)) * 6.0);
                float seam = max(brInLine(uv.y / 0.25, 0.02), brInLine(u / 3.0, 0.003));
                diffuseColor.rgb = wood * shade * grain * mix(1.0, 0.35, seam);
              } else if (s.x < 0.8) {
                // Terracotta squares, 0.3 m, wide grout, each its own shade.
                vec2 t = uv / 0.3;
                float g = max(brInLine(t.x, 0.04), brInLine(t.y, 0.04));
                vec3 a = mix(${TERRA_MEAN}, brTerra(floor(brHash(floor(t)) * ${TERRACOTTA.length}.0)),
                  clamp(1.5 - fwidth(t.y) * 3.0, 0.0, 1.0));
                diffuseColor.rgb = mix(a * (0.9 + 0.12 * brInNoise(uv * 6.0)), pow(vec3(0.62, 0.58, 0.52), vec3(2.2)), g);
              } else {
                // Stone flags, 0.6 m by 0.9 m, in courses.
                float row = floor(uv.y / 0.6);
                float u = uv.x + 0.45 * mod(row, 2.0);
                vec2 cell = vec2(floor(u / 0.9), row);
                float joint = max(brInLine(u / 0.9, 0.012), brInLine(uv.y / 0.6, 0.02));
                vec3 st = brStone(floor(s.z * ${STONE.length}.0));
                diffuseColor.rgb = st * (0.84 + 0.22 * brTone(brHash(cell), uv.y / 0.6)) * mix(1.0, 0.55, joint);
              }
            }`,
};

/** The new kinds' ceilings (null: the light one every room has). */
const NEW_CEILINGS: Partial<Record<InteriorKind, string>> = {
  loft: `pow(vec3(0.6, 0.6, 0.6), vec3(2.2)) * (0.92 + 0.08 * brInNoise(vBrInWorld.xz * 1.5))`,
  modern: `pow(vec3(0.95, 0.95, 0.94), vec3(2.2))`,
  heritage: `pow(vec3(0.93, 0.9, 0.82), vec3(2.2))`,
  // Boarded: pine boards 0.16 m.
  rustic: `brWood(2.0) * (0.86 + 0.2 * brTone(brHash(vec2(floor(vBrInWorld.x / 0.16), 0.0)), vBrInWorld.x / 0.16)) * (1.0 - 0.5 * brInLine(vBrInWorld.x / 0.16, 0.04))`,
};

/** The new kinds' walls, after the wall's paint is picked; `paintK` how much of it is paint. */
const NEW_WALLS: Partial<Record<InteriorKind, string>> = {
  loft: `{
              float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
              float cy = vBrInWorld.y / 0.075;
              float course = floor(cy);
              float bu = along / 0.225 + 0.5 * mod(course, 2.0);
              vec2 cell = vec2(floor(bu), course);
              float joint = max(brInLine(cy, 0.07), brInLine(bu, 0.025));
              // Each brick's shade, evened out where a brick is under a pixel or two (a random
              // shade per sub-pixel cell is noise that changes with every step).
              float tone = brTone(brHash(cell), cy);
              // Bare brick on the walls facing one way in most lofts, on every wall in some;
              // the rest painted brick.
              if (s.y < 0.3 || (s.y < 0.8 && (abs(n.x) > abs(n.z)) == (s.w < 0.5))) {
                vec3 brick = brBrick(floor(s.z * ${BRICK.length}.0)) * (0.76 + 0.36 * tone);
                wall = mix(brick, pow(vec3(0.66, 0.63, 0.58), vec3(2.2)), joint);
                paintK = 0.0;
              } else {
                wall *= (0.94 + 0.06 * tone) * (1.0 - 0.18 * joint);
              }
            }`,
  modern: `{
              // An accent wall: the walls facing one way on every other storey, in most houses.
              float storey = floor((vBrInWorld.y - vBrInBase) / 3.0);
              if (s.y < 0.75 && (abs(n.x) > abs(n.z)) == (mod(storey + floor(s.z * 5.0), 2.0) < 1.0))
                wall = brAccent(floor(fract(s.w * 5.7) * ${ACCENT.length}.0));
              paintK = 0.6;
            }`,
  heritage: `{
              // A small lattice paper on most walls: diamonds 0.16 m, a dot in each, lighter
              // than the ground; plain deep paint on the rest.
              if (s.y < 0.75) {
                float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
                vec2 p = vec2(along, vBrInWorld.y) / 0.16;
                vec2 q = vec2(p.x + p.y, p.x - p.y);
                float lat = max(brInLine(q.x, 0.035), brInLine(q.y, 0.035));
                vec2 c = fract(q) - 0.5;
                float r = length(c);
                float aa = max(fwidth(r), 1.0e-4);
                float dotm = (1.0 - smoothstep(0.1 - aa, 0.1 + aa, r)) * clamp(1.5 - fwidth(q.x) * 3.0, 0.0, 1.0);
                vec3 motif = mix(wall, pow(vec3(0.9, 0.82, 0.62), vec3(2.2)), 0.4);
                wall = mix(wall, motif, max(lat, dotm));
              }
              paintK = 0.8;
            }`,
  rustic: `{
              float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
              if (s.y < 0.55) {
                // Board walls, 0.15 m, bare or painted, a dark gap between.
                float b = along / 0.15;
                float gap = brInLine(b, 0.05);
                float shade = 0.84 + 0.24 * brTone(brHash(vec2(floor(b), floor(s.z * 9.0))), b);
                vec3 board = s.w < 0.5 ? brWood(s.z < 0.5 ? 2.0 : 5.0) : wall;
                wall = board * shade * (1.0 - 0.6 * gap);
                paintK = s.w < 0.5 ? 0.0 : 0.6;
              } else {
                // Limewash: cloudy, trowelled.
                vec2 lw = vec2(along, vBrInWorld.y);
                wall *= 0.9 + 0.1 * brInNoise(lw * 2.2)
                  + 0.05 * (brTone(brInNoise(lw * 9.0), lw.x * 9.0) - 0.5);
              }
            }`,
};

const patched = new WeakSet<THREE.Material>();

/**
 * What the rooms' paint needs beyond the placement (owner, 2026-11-28: "two-tone painted walls,
 * green lower walls with aged cream upper walls, blue lower walls in institutional buildings,
 * damaged plaster, baseboards, dirt and wear around corners"): the model's floor levels (m above
 * its origin, lowest first), so a wall knows how high above its floor a point is, and the wear
 * mask the outside walls use (building-weather.ts), with the attribute that carries the
 * placement's origin.
 */
export type InteriorWear = {
  floors: number[];
  mask: { value: THREE.Texture };
  origin: string;
};
/** Floor levels a model's walls are told of (taller buildings: the lowest ones). */
export const INTERIOR_FLOOR_LEVELS = 8;
/** The lower wall's height (m), its capping line's, the skirting board's. */
export const DADO = { top: 1.05, line: 0.035, skirting: 0.09 } as const;
/** Bare plaster where the paint is gone (sRGB). */
const PLASTER = [0.78, 0.74, 0.66];

/**
 * A model's floor levels (m above its origin, lowest first): where its floor materials have at
 * least `least` m² facing up at one height.
 */
export function floorLevels(model: THREE.Object3D, least = 4): number[] {
  const area = new Map<number, number>();
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const name = mesh.material.name;
    if (name !== INTERIOR_FLOORS && !name.startsWith(FLOOR_FINISH)) return;
    const position = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.getIndex();
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const at = (k: number, v: THREE.Vector3) =>
        v
          .fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
          .applyMatrix4(mesh.matrixWorld);
      at(0, a);
      at(1, b);
      at(2, c);
      n.crossVectors(b.sub(a), c.sub(a));
      const twice = n.length();
      if (twice < 1e-6 || Math.abs(n.y) / twice < 0.95) continue;
      const level = Math.round(a.y * 10);
      area.set(level, (area.get(level) ?? 0) + twice / 2);
    }
  });
  const levels: number[] = [];
  for (const level of [...area.keys()].sort((x, y) => x - y)) {
    // (With its neighbours a tenth either side: a floor that falls between two.)
    const sum = (area.get(level) ?? 0) + (area.get(level - 1) ?? 0) + (area.get(level + 1) ?? 0);
    if (sum < least) continue;
    if (levels.length && level / 10 - levels.at(-1)! < 0.5) continue;
    levels.push(level / 10);
  }
  return levels;
}

/**
 * A room seen from outside its building stands in its building's shade (owner, 2026-11-30:
 * "player approaches any building and the building quickly change design outside/inside super
 * fast"; and then: "The inside of buildings still "lights up" on the inside of the buildings
 * while driving a car and getting close").
 *
 * Nothing casts a shadow indoors, so a room's walls stood in the full sun and showed through
 * its windows as bright as a lamp, each house's in its own paint (interior-style's pick): from
 * 100 m a lavender room's windows were lilac squares brighter than the wall round them, a tan
 * room's dark. A building's middle and far LODs are one picture for every house of its model,
 * so their windows could match one room at most, and each house's windows changed colour the
 * moment its near LOD took over. A real room is a tenth as bright as the street outside it and
 * reads as dark glass from across the road, and from the pavement in front of it.
 *
 * So a room's surfaces are at `level` of their light whenever the eye is outside its building:
 * more than `door` m from the box round its rooms (the model's own frame, so a turned or
 * scaled placement alike). They come up to full light over that last stretch to the door, and
 * are lit throughout inside. From the street, at any distance and any speed, a room looks as
 * the pictures of its building show it (the studio photographs from far off: scripts/br/
 * facades), and nothing changes until the eye is at its door. (It faded up with the distance
 * before, from 90 m to 45 m of a house: driving in, every house's rooms lit up in a second.)
 * Only buildings no wider than `across` of their class's near ring from corner to corner: a
 * hangar, a factory hall or the mall is lit to its far end, from outside too (its pictures were
 * taken so). Nobody is hidden by it: a player is lit as anywhere, the room behind them darker,
 * the same at every setting.
 */
export const ROOM_SHADE = { level: 0.25, door: 2, across: 0.3 } as const;
/** A model's rooms (min and max of their box, in the model's frame), shared by its materials. */
export type RoomShade = { min: { value: THREE.Vector3 }; max: { value: THREE.Vector3 } };
/** No shade: a box round everything, so the eye is always in it. */
const NO_SHADE: RoomShade = {
  min: { value: new THREE.Vector3(-1e9, -1e9, -1e9) },
  max: { value: new THREE.Vector3(1e9, 1e9, 1e9) },
};
const isRoom = (m: THREE.Material | THREE.Material[]) =>
  !Array.isArray(m) && (m.name === INTERIOR_WALLS || m.name === INTERIOR_FLOORS);
/**
 * The shade of a near LOD's rooms (`scene`: its world matrices up to date, at the model's
 * origin), for a model of a class whose near ring is `ring` m in the game.
 */
export function roomShade(scene: THREE.Object3D, ring: number): RoomShade {
  const all = new THREE.Box3().setFromObject(scene);
  const size = all.getSize(new THREE.Vector3());
  // Its rooms' floor plan (some models' rooms are only their floors), ground to roof.
  const rooms = new THREE.Box3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && isRoom(mesh.material)) rooms.expandByObject(mesh);
  });
  if (rooms.isEmpty() || Math.hypot(size.x, size.z) > ROOM_SHADE.across * ring)
    return {
      min: { value: NO_SHADE.min.value.clone() },
      max: { value: NO_SHADE.max.value.clone() },
    };
  rooms.min.y = all.min.y;
  rooms.max.y = all.max.y;
  return { min: { value: rooms.min }, max: { value: rooms.max } };
}
/**
 * How far (m) an eye at `eye` is outside a placement's rooms, as the rooms' vertex shader works
 * it out: `place` the mesh's world matrix (an instance's: placement × its mesh's matrix in the
 * model), `unlocal` the inverse of its mesh's matrix in the model.
 */
export function outsideRooms(
  eye: THREE.Vector3,
  place: THREE.Matrix4,
  unlocal: THREE.Matrix4,
  shade: RoomShade,
) {
  const p = place.clone().multiply(unlocal).elements;
  const rel = eye.clone().sub(new THREE.Vector3(p[12], p[13], p[14]));
  const col = (i: number) => new THREE.Vector3(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
  const cam = new THREE.Vector3(
    rel.dot(col(0)) / col(0).lengthSq(),
    rel.dot(col(1)) / col(1).lengthSq(),
    rel.dot(col(2)) / col(2).lengthSq(),
  );
  const near = cam.clone().clamp(shade.min.value, shade.max.value).sub(cam);
  return near
    .applyMatrix3(new THREE.Matrix3().setFromMatrix4(place.clone().multiply(unlocal)))
    .length();
}
/** The share of its light a room has with the eye `out` m outside it (the shader's). */
export function roomLight(out: number) {
  const t = Math.min(1, Math.max(0, out / ROOM_SHADE.door));
  return 1 + (ROOM_SHADE.level - 1) * t * t * (3 - 2 * t);
}

/** The vertex shader's sum for ROOM_SHADE: how far (m) the eye is outside the rooms. */
const OUTSIDE_ROOMS = `
          mat4 brPlace = modelMatrix;
          #ifdef USE_INSTANCING
            brPlace = brPlace * instanceMatrix;
          #endif
          brPlace = brPlace * uBrInUnlocal;
          vec3 brRel = cameraPosition - brPlace[3].xyz;
          vec3 brCam = vec3(dot(brRel, brPlace[0].xyz) / dot(brPlace[0].xyz, brPlace[0].xyz), dot(brRel, brPlace[1].xyz) / dot(brPlace[1].xyz, brPlace[1].xyz), dot(brRel, brPlace[2].xyz) / dot(brPlace[2].xyz, brPlace[2].xyz));
          vBrInOut = length(mat3(brPlace) * (clamp(brCam, uBrInBoxMin, uBrInBoxMax) - brCam));`;
const roomPatched = new WeakSet<THREE.Material>();
/**
 * A room's surfaces in a building's other materials, shaded as its rooms are (ROOM_SHADE): the
 * faces art/blender/br/room_surfaces.mjs marked (vertex attribute `_room`, 1), their own colours
 * and textures kept. The older procedural buildings (dress-v1) build their rooms' ceilings and
 * some of their walls in the facade's paint, render and concrete (owner, 2026-11-30: "arena
 * nighberhood buildinds have this issue with the inside lights up when running close to the
 * propertys": every storey a lit beige ceiling over a dark room, looking up through the windows).
 * A material with no such faces is left as it is (a missing attribute reads 0).
 */
export function applyRoomShade(
  material: THREE.MeshStandardMaterial,
  shade: RoomShade | null,
  unlocal: THREE.Matrix4,
) {
  if (roomPatched.has(material) || patched.has(material)) return;
  roomPatched.add(material);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms["uBrInBoxMin"] = (shade ?? NO_SHADE).min;
    shader.uniforms["uBrInBoxMax"] = (shade ?? NO_SHADE).max;
    shader.uniforms["uBrInUnlocal"] = { value: unlocal };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute float _room;\nvarying float vBrRoom;\nvarying float vBrInOut;\nuniform vec3 uBrInBoxMin;\nuniform vec3 uBrInBoxMax;\nuniform mat4 uBrInUnlocal;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vBrRoom = _room;${OUTSIDE_ROOMS}
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vBrRoom;\nvarying float vBrInOut;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `// A room's surface seen from outside its building, in its shade (ROOM_SHADE).
        diffuseColor.rgb *= mix(1.0, ${ROOM_SHADE.level.toFixed(2)}, step(0.5, vBrRoom) * smoothstep(0.0, ${ROOM_SHADE.door.toFixed(1)}, vBrInOut));
        #include <emissivemap_fragment>`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key.call(material)}|br-room-shade-v1`;
  material.needsUpdate = true;
}

/** Patch an interior material of a near LOD (once, before its first use). */
export function applyInteriorStyle(
  material: THREE.MeshStandardMaterial,
  kind: InteriorKind,
  wear: InteriorWear | null = null,
  /** Its model's rooms (roomShade: shared by the model's materials); none: lit from anywhere. */
  shade: RoomShade | null = null,
  /** The inverse of its mesh's matrix in the model (the rooms' box is in the model's frame). */
  unlocal: THREE.Matrix4 | null = null,
) {
  if (patched.has(material)) return;
  const floors = material.name === INTERIOR_FLOORS;
  if (!floors && material.name !== INTERIOR_WALLS) return;
  patched.add(material);
  const walls = WALLS[kind];
  const [planks, tiles] = FLOOR_MIX[kind];
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms["uBrInBoxMin"] = (shade ?? NO_SHADE).min;
    shader.uniforms["uBrInBoxMax"] = (shade ?? NO_SHADE).max;
    shader.uniforms["uBrInUnlocal"] = { value: unlocal ?? new THREE.Matrix4() };
    if (wear) {
      const levels = wear.floors.slice(0, INTERIOR_FLOOR_LEVELS);
      while (levels.length < INTERIOR_FLOOR_LEVELS) levels.push(1e6);
      shader.uniforms["uBrInFloors"] = { value: levels };
      shader.uniforms["uBrInMask"] = wear.mask;
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vBrInWorld;\nvarying vec4 vBrInSeed;\nvarying float vBrInBase;\nvarying float vBrInOut;\nuniform vec3 uBrInBoxMin;\nuniform vec3 uBrInBoxMax;\nuniform mat4 uBrInUnlocal;${wear ? `\nattribute vec3 ${wear.origin};\nvarying float vBrInGround;` : ""}`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 brW = vec4(transformed, 1.0);
          vec4 brO = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            brW = instanceMatrix * brW;
            brO = instanceMatrix * brO;
          #endif
          vBrInWorld = (modelMatrix * brW).xyz;
          vec3 o = (modelMatrix * brO).xyz;
          vBrInBase = o.y;
          ${
            wear
              ? `// The placement's own origin (the mesh's is anywhere in the model).
          vec4 brP = vec4(${wear.origin}, 1.0);
          #ifdef USE_INSTANCING
            brP = instanceMatrix * brP;
          #endif
          vBrInGround = (modelMatrix * brP).y;`
              : ""
          }
          // How far the eye is outside the rooms (ROOM_SHADE; outsideRooms is this on the CPU):
          // in the model's own frame, back to metres in the world's.${OUTSIDE_ROOMS}
          // Four independent picks from where the building stands.
          vBrInSeed = fract(sin(vec4(dot(floor(o.xz), vec2(12.9898, 78.233)), dot(floor(o.xz), vec2(39.346, 11.135)), dot(floor(o.xz), vec2(73.156, 52.235)), dot(floor(o.xz), vec2(27.42, 91.71)))) * 43758.5453);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBrInWorld;
        varying vec4 vBrInSeed;
        varying float vBrInBase;
        varying float vBrInOut;
        ${
          wear
            ? `varying float vBrInGround;
        uniform float uBrInFloors[${INTERIOR_FLOOR_LEVELS}];
        uniform sampler2D uBrInMask;
        // Height above the floor under a point (m); 99 where the model has none below it.
        float brAboveFloor(float y) {
          float under = -1.0e6;
          for (int i = 0; i < ${INTERIOR_FLOOR_LEVELS}; i++) if (uBrInFloors[i] <= y + 0.06) under = max(under, uBrInFloors[i]);
          return under < -1.0e5 ? 99.0 : y - under;
        }`
            : ""
        }
        ${glslList("brWall", walls)}
        ${glslList("brWood", WOODS)}
        ${glslList("brTile", TILES)}
        ${glslList("brCarpet", CARPETS)}
        ${glslList("brConcrete", CONCRETE)}
        ${glslList("brStone", STONE)}
        float brHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }${NEW_KINDS.has(kind) ? NEW_COMMON : ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          // (A little light of its own: the rooms' bounce light, so a wall turned from the sun
          // keeps its colour instead of going near black.)
          vec3 n = normalize(cross(dFdx(vBrInWorld), dFdy(vBrInWorld)));
          vec4 s = vBrInSeed;
          bool isFlat = abs(n.y) > 0.7;
          bool below = vBrInWorld.y < cameraPosition.y;
          ${
            floors
              ? `
          if (isFlat && below) {
            // Along x or along z.
            vec2 uv = s.y < 0.5 ? vBrInWorld.xz : vBrInWorld.zx;
            ${
              kind === "works"
                ? `if (true) {
              // Cast slabs 3 m square with saw cuts, mottled; a yellow lane line on some.
              vec2 t = uv / 3.0;
              vec2 f = fract(t);
              float cut = step(0.006, f.x) * step(0.006, f.y);
              vec3 c = brConcrete(floor(s.z * ${CONCRETE.length}.0));
              float mott = 0.88 + 0.12 * brHash(floor(uv * 1.7)) + 0.06 * (brHash(floor(uv * 9.0)) - 0.5);
              vec3 col = c * mott * mix(0.62, 1.0, cut);
              float lane = s.x < 0.5 ? step(abs(fract(uv.x / 9.0) - 0.5) * 9.0, 0.06) : 0.0;
              diffuseColor.rgb = mix(col, pow(vec3(0.88, 0.72, 0.18), vec3(2.2)), lane);
            }`
                : kind === "hall"
                  ? `if (true) {
              // Stone flags 0.6 m by 0.9 m, laid in courses, each its own shade.
              float row = floor(uv.y / 0.6);
              float u = uv.x + 0.45 * mod(row, 2.0);
              vec2 cell = vec2(floor(u / 0.9), row);
              float gu = fract(u / 0.9), gv = fract(uv.y / 0.6);
              float joint = step(0.02, gu) * step(0.03, gv);
              vec3 st = brStone(floor(s.z * ${STONE.length}.0));
              diffuseColor.rgb = st * (0.84 + 0.22 * brHash(cell)) * mix(0.55, 1.0, joint);
            }`
                  : (NEW_FLOORS[kind] ?? `if (s.x < ${planks.toFixed(2)}) {`)
            }
            ${kind === "works" || kind === "hall" || NEW_FLOORS[kind] ? "else if (false) {" : ""}
              float row = floor(uv.y / 0.17);
              float u = uv.x + brHash(vec2(row, 3.1)) * 4.0;
              float seg = floor(u / 1.35);
              vec3 wood = brWood(floor(s.z * ${WOODS.length}.0));
              float shade = 0.82 + 0.3 * brHash(vec2(row, seg));
              float grain = 0.94 + 0.06 * sin(u * 37.0 + brHash(vec2(row, seg + 7.0)) * 6.0);
              float gv = fract(uv.y / 0.17), gu = fract(u / 1.35);
              float seam = step(0.04, gv) * step(0.012, gu);
              diffuseColor.rgb = wood * shade * grain * mix(0.45, 1.0, seam);
            } else if (s.x < ${tiles.toFixed(2)}) {
              vec2 t = uv / 0.45;
              vec2 f = fract(t);
              float grout = step(0.03, f.x) * step(0.03, f.y) * step(f.x, 0.97) * step(f.y, 0.97);
              vec3 a = brTile(floor(s.z * ${TILES.length}.0));
              // Some floors chequered black and white.
              vec3 b = s.w < 0.35 ? pow(vec3(0.16), vec3(2.2)) : a * 0.9;
              float chk = mod(floor(t.x) + floor(t.y), 2.0);
              vec3 tile = s.w < 0.35 && mod(floor(s.z * 7.0), 2.0) < 1.0 ? mix(pow(vec3(0.92), vec3(2.2)), b, chk) : mix(a, a * 0.93, chk);
              diffuseColor.rgb = mix(pow(vec3(0.5), vec3(2.2)), tile * (0.95 + 0.05 * brHash(floor(t))), grout);
            } else {
              vec3 c = brCarpet(floor(s.z * ${CARPETS.length}.0));
              diffuseColor.rgb = c * (0.9 + 0.1 * brHash(floor(vBrInWorld.xz * 40.0)));
            }
          } else if (isFlat) {
            diffuseColor.rgb = ${NEW_CEILINGS[kind] ?? "pow(vec3(0.92, 0.91, 0.88), vec3(2.2))"};
          } else {
            // Stair risers and slab edges: dark wood.
            diffuseColor.rgb = brWood(floor(s.z * ${WOODS.length}.0)) * 0.6;
          }
          ${
            wear
              ? `if (isFlat && below) {
            // Walked on: worn paler along some paths, grimy in drifts.
            vec4 wm = texture2D(uBrInMask, vBrInWorld.xz / 4.3 + s.xy * 5.0);
            float used = 0.35 + 0.65 * s.w;
            diffuseColor.rgb *= 1.0 - used * 0.38 * smoothstep(0.45, 0.8, wm.a);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.2 + 0.01, used * 0.3 * smoothstep(0.55, 0.85, wm.r));
          }`
              : ""
          }`
              : `
          if (isFlat && !below) {
            diffuseColor.rgb = ${NEW_CEILINGS[kind] ?? "pow(vec3(0.93, 0.92, 0.9), vec3(2.2))"};
          } else if (!isFlat) {
            vec3 wall = brWall(floor(s.w * ${walls.length}.0));${
              NEW_WALLS[kind]
                ? `
            float paintK = 1.0;
            ${NEW_WALLS[kind]}`
                : ""
            }
            // Some homes papered: soft vertical stripes along the wall.
            ${
              kind === "home"
                ? `if (s.y > 0.72) {
              float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
              wall *= 0.9 + 0.1 * step(0.5, fract(along / 0.22));
            }`
                : ""
            }
            ${
              kind === "works"
                ? `// A darker dado band below 1.2 m, a line on its top.
            float h = vBrInWorld.y - vBrInBase;
            float hk = mod(h, 4.2);
            float hkAa = max(0.5 * fwidth(vBrInWorld.y), 1.0e-4);
            wall *= mix(mix(0.62, 1.0, smoothstep(1.2 - hkAa, 1.2 + hkAa, hk)), 0.4, smoothstep(1.2 - hkAa, 1.2 + hkAa, hk) - smoothstep(1.27 - hkAa, 1.27 + hkAa, hk));`
                : ""
            }
            ${
              wear
                ? `{
              float hh = brAboveFloor(vBrInWorld.y - vBrInGround);
              // Half a pixel of height on the wall here (the smooth edges below); the world
              // height's, as hh jumps where a floor level starts.
              float hhAa = max(0.5 * fwidth(vBrInWorld.y), 1.0e-4);
              float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
              vec4 wm = texture2D(uBrInMask, vec2(along, vBrInWorld.y) / 3.7 + s.xy * 7.0);
              // How kept the place is: some homes fresh, most lived in, some long empty.
              float worn = ${kind === "modern" ? "0.1 + 0.35 * s.x" : "0.25 + 0.75 * s.x"};
              ${
                kind === "heritage"
                  ? `// A panelled wainscot to 0.95 m: stiles every 0.6 m, a rail on top; stained
              // dark or painted cream. (No paint to lose.)
              if (hh < 0.98) {
                vec3 panel = s.w < 0.5 ? brWood(floor(s.z * ${WOODS.length}.0)) * 0.7 : pow(vec3(0.9, 0.86, 0.76), vec3(2.2));
                float stile = brInLine(along / 0.6, 0.05);
                float inset = brInLine(along / 0.6, 0.11) * (1.0 - stile);
                wall = hh > 0.9 ? panel * 0.72 : panel * (1.0 - 0.22 * stile - 0.12 * inset);
                paintK = 0.0;
              }`
                  : ""
              }
              ${
                kind === "works" || NEW_KINDS.has(kind)
                  ? ""
                  : `// Two-tone: a deeper colour to the dado, the wall's own above it lightened toward
              // cream, a line between. Every office and hall; ${kind === "home" ? "two homes in three" : "most shops"}.
              if (hh < 90.0 && ${kind === "home" ? "s.y < 0.66" : kind === "shop" ? "s.y < 0.8" : "true"}) {
                vec3 lower = brWall(floor(fract(s.w * 7.31) * ${walls.length}.0)) * ${kind === "office" || kind === "hall" ? "vec3(0.42, 0.56, 0.74)" : "vec3(0.5, 0.62, 0.52)"};
                vec3 upper = mix(wall, pow(vec3(0.93, 0.89, 0.78), vec3(2.2)), 0.5);
                float top = ${DADO.top.toFixed(2)};
                // Edges a pixel soft (hhAa): hard steps on these thin lines crawled and
                // flickered when seen across a room or through a window from outside.
                float onLine = smoothstep(top - hhAa, top + hhAa, hh) - smoothstep(top + ${DADO.line.toFixed(3)} - hhAa, top + ${DADO.line.toFixed(3)} + hhAa, hh);
                wall = mix(mix(lower, upper, smoothstep(top - hhAa, top + hhAa, hh)), lower * 0.55, onLine);
              }`
              }
              // The paint gone in patches to the plaster, more of it low on the wall where the
              // damp gets in; a shadow line round each patch.
              float pm = (wm.r * 0.8 + wm.b * 0.2 + 0.07 * (1.0 - smoothstep(0.0, 1.4, hh)))${NEW_KINDS.has(kind) ? " * paintK" : ""};
              float edge = 0.92 - 0.2 * worn;
              float gone = smoothstep(edge, edge + 0.03, pm);
              float rim = smoothstep(edge - 0.04, edge, pm) - gone;
              wall = mix(wall * (1.0 - 0.22 * rim), pow(vec3(${PLASTER.join(", ")}), vec3(2.2)) * (0.9 + 0.2 * wm.b), gone);
              // Grime: in drifts, and up from the floor.
              wall *= 1.0 - worn * 0.3 * smoothstep(0.5, 0.85, wm.a);
              wall *= mix(1.0 - 0.35 * worn, 1.0, smoothstep(0.0, 0.55, hh));
              // The skirting board.
              ${
                kind === "modern"
                  ? `// A shadow gap for a skirting.
              wall = mix(wall, pow(vec3(0.12), vec3(2.2)), 1.0 - smoothstep(0.03 - hhAa, 0.03 + hhAa, hh));`
                  : `wall = mix(wall, brWood(floor(s.z * ${WOODS.length}.0)) * 0.45, 1.0 - smoothstep(${DADO.skirting.toFixed(2)} - hhAa, ${DADO.skirting.toFixed(2)} + hhAa, hh));`
              }
            }`
                : ""
            }
            diffuseColor.rgb = wall;
          }`
          }
          // A room seen from outside its building, in its shade (ROOM_SHADE).
          diffuseColor.rgb *= mix(1.0, ${ROOM_SHADE.level.toFixed(2)}, smoothstep(0.0, ${ROOM_SHADE.door.toFixed(1)}, vBrInOut));
          totalEmissiveRadiance += diffuseColor.rgb * 0.14;
        }`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () =>
    `${key.call(material)}|br-interior-v5-${floors ? "f" : "w"}-${kind}-${wear ? "w" : "p"}`;
  material.needsUpdate = true;
}

/**
 * Floors with a finish (owner, 2026-11-27: "add klinkers och golv saknas. leta efter fler
 * lägeheter som saknar" — the apartment blocks' stairwells, corridors and stairs, and the
 * towers' flats, had plain flat floors). Materials "Floor finish: <kind>"
 * (art/blender/br/floor_finish.mjs) are drawn with a pattern over the triangles' own colour:
 * klinker (ceramic floor tiles, a colour and size per building), tiles (small bathroom tiles),
 * planks, marble slabs, carpet and decking. No textures, no extra draws.
 */
export const FLOOR_FINISH = "Floor finish: ";
export type FloorFinish = "klinker" | "tiles" | "planks" | "marble" | "carpet" | "deck";
const FINISHES = new Set<FloorFinish>(["klinker", "tiles", "planks", "marble", "carpet", "deck"]);
/** Klinker colours (sRGB), picked per building. */
const KLINKER = [
  [0.72, 0.42, 0.3], // terracotta
  [0.62, 0.62, 0.6], // grey
  [0.82, 0.76, 0.64], // beige
  [0.34, 0.34, 0.35], // anthracite
  [0.88, 0.87, 0.84], // off-white
  [0.74, 0.62, 0.48], // sand
];
const finished = new WeakSet<THREE.Material>();

/** The finish a material is named for, or null. */
export function floorFinishOf(material: THREE.Material): FloorFinish | null {
  if (!material.name.startsWith(FLOOR_FINISH)) return null;
  const kind = material.name.slice(FLOOR_FINISH.length) as FloorFinish;
  return FINISHES.has(kind) ? kind : null;
}

/** Patch a floor-finish material (once, before its first use). */
export function applyFloorFinish(material: THREE.MeshStandardMaterial) {
  const kind = floorFinishOf(material);
  if (!kind || finished.has(material)) return;
  finished.add(material);
  material.vertexColors = true;
  const previous = material.onBeforeCompile;
  // The grout, seam or gap line of width w (m) at the edges of cells `size` apart, antialiased.
  const pattern: Record<FloorFinish, string> = {
    klinker: `
            float size = s.y < 0.6 ? 0.3 : 0.2;
            vec2 t = uv / size;
            vec2 cell = floor(t);
            base = brKlinker(floor(s.z * ${KLINKER.length}.0)) * (0.92 + 0.1 * brFfHash(cell));
            float g = brFfLine(t, 0.012 / size);
            col = mix(base, pow(vec3(0.42, 0.41, 0.39), vec3(2.2)), g);`,
    tiles: `
            vec2 t = uv / 0.15;
            float g = brFfLine(t, 0.004 / 0.15);
            col = mix(base * (0.95 + 0.06 * brFfHash(floor(t))), base * 1.12 + 0.02, g);`,
    planks: `
            float row = floor(uv.y / 0.17);
            float u = uv.x + brFfHash(vec2(row, 3.1)) * 4.0;
            float seg = floor(u / 1.35);
            float shade = 0.84 + 0.26 * brFfHash(vec2(row, seg));
            float grain = 0.95 + 0.05 * sin(u * 37.0 + brFfHash(vec2(row, seg + 7.0)) * 6.0);
            float g = max(brFfLine(vec2(0.5, uv.y / 0.17), 0.004 / 0.17), brFfLine(vec2(u / 1.35, 0.5), 0.003 / 1.35));
            col = mix(base * shade * grain, base * 0.45, g);`,
    marble: `
            vec2 t = uv / 0.8;
            float vein = smoothstep(0.92, 1.0, sin((uv.x + 0.6 * uv.y) * 3.1 + 2.0 * sin(uv.y * 1.7 + brFfHash(floor(t)) * 6.0)));
            float g = brFfLine(t, 0.003 / 0.8);
            col = mix(base * (0.96 + 0.05 * brFfHash(floor(t))) * (1.0 - 0.12 * vein), base * 0.7, g);`,
    carpet: `
            col = base * (0.9 + 0.1 * brFfHash(floor(uv * 40.0)));`,
    deck: `
            float row = floor(uv.y / 0.14);
            float g = brFfLine(vec2(0.5, uv.y / 0.14), 0.008 / 0.14);
            col = mix(base * (0.86 + 0.22 * brFfHash(vec2(row, floor((uv.x + row * 0.7) / 2.4)))), base * 0.3, g);`,
  };
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vBrFfWorld;\nvarying vec4 vBrFfSeed;",
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 w = vec4(transformed, 1.0);
          vec4 o = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            w = instanceMatrix * w;
            o = instanceMatrix * o;
          #endif
          vBrFfWorld = (modelMatrix * w).xyz;
          vec2 c = floor((modelMatrix * o).xz);
          vBrFfSeed = fract(sin(vec4(dot(c, vec2(12.9898, 78.233)), dot(c, vec2(39.346, 11.135)), dot(c, vec2(73.156, 52.235)), dot(c, vec2(27.42, 91.71)))) * 43758.5453);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBrFfWorld;
        varying vec4 vBrFfSeed;
        ${glslList("brKlinker", KLINKER)}
        float brFfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // 1 on a line of half-width w (in cells) at the cells' edges, antialiased.
        float brFfLine(vec2 t, float w) {
          vec2 f = abs(fract(t + 0.5) - 0.5);
          vec2 aa = fwidth(t);
          vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + aa, f);
          // Lines finer than a pixel fade to their share of the cell.
          vec2 fade = clamp(1.0 - aa * 2.0, 0.0, 1.0);
          return max(l.x * fade.x, l.y * fade.y);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 n = normalize(cross(dFdx(vBrFfWorld), dFdy(vBrFfWorld)));
          vec4 s = vBrFfSeed;
          vec3 base = diffuseColor.rgb;
          vec3 col = base;
          vec2 uv = s.x < 0.5 ? vBrFfWorld.xz : vBrFfWorld.zx;
          if (abs(n.y) > 0.7) {${pattern[kind]}
          } else {
            // Stair risers and slab edges: the floor's colour, a little darker.
            ${kind === "klinker" ? "base = brKlinker(floor(s.z * " + KLINKER.length + ".0));" : ""}
            col = base * 0.86;
          }
          diffuseColor.rgb = col;
        }`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key.call(material)}|br-floor-finish-v1-${kind}`;
  material.needsUpdate = true;
}
