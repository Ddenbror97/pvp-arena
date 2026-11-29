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

export type InteriorKind = "home" | "shop" | "office" | "works" | "hall";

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
  "brick-shop": "shop",
  "rural-store-1": "shop",
  "rural-store-3": "shop",
  "rural-store-5": "shop",
  "rural-diner": "shop",
  "burger-joint": "shop",
  "strip-mall": "shop",
  "car-showroom": "shop",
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
};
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

/** Patch an interior material of a near LOD (once, before its first use). */
export function applyInteriorStyle(
  material: THREE.MeshStandardMaterial,
  kind: InteriorKind,
  wear: InteriorWear | null = null,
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
    if (wear) {
      const levels = wear.floors.slice(0, INTERIOR_FLOOR_LEVELS);
      while (levels.length < INTERIOR_FLOOR_LEVELS) levels.push(1e6);
      shader.uniforms["uBrInFloors"] = { value: levels };
      shader.uniforms["uBrInMask"] = wear.mask;
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vBrInWorld;\nvarying vec4 vBrInSeed;\nvarying float vBrInBase;${wear ? `\nattribute vec3 ${wear.origin};\nvarying float vBrInGround;` : ""}`,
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
        float brHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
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
                  : `if (s.x < ${planks.toFixed(2)}) {`
            }
            ${kind === "works" || kind === "hall" ? "else if (false) {" : ""}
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
            diffuseColor.rgb = pow(vec3(0.92, 0.91, 0.88), vec3(2.2));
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
            diffuseColor.rgb = pow(vec3(0.93, 0.92, 0.9), vec3(2.2));
          } else if (!isFlat) {
            vec3 wall = brWall(floor(s.w * ${walls.length}.0));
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
            wall *= hk < 1.2 ? 0.62 : hk < 1.27 ? 0.4 : 1.0;`
                : ""
            }
            ${
              wear
                ? `{
              float hh = brAboveFloor(vBrInWorld.y - vBrInGround);
              float along = abs(n.x) > abs(n.z) ? vBrInWorld.z : vBrInWorld.x;
              vec4 wm = texture2D(uBrInMask, vec2(along, vBrInWorld.y) / 3.7 + s.xy * 7.0);
              // How kept the place is: some homes fresh, most lived in, some long empty.
              float worn = 0.25 + 0.75 * s.x;
              ${
                kind === "works"
                  ? ""
                  : `// Two-tone: a deeper colour to the dado, the wall's own above it lightened toward
              // cream, a line between. Every office and hall; ${kind === "home" ? "two homes in three" : "most shops"}.
              if (hh < 90.0 && ${kind === "home" ? "s.y < 0.66" : kind === "shop" ? "s.y < 0.8" : "true"}) {
                vec3 lower = brWall(floor(fract(s.w * 7.31) * ${walls.length}.0)) * ${kind === "office" || kind === "hall" ? "vec3(0.42, 0.56, 0.74)" : "vec3(0.5, 0.62, 0.52)"};
                vec3 upper = mix(wall, pow(vec3(0.93, 0.89, 0.78), vec3(2.2)), 0.5);
                float top = ${DADO.top.toFixed(2)};
                wall = hh < top ? lower : hh < top + ${DADO.line.toFixed(3)} ? lower * 0.55 : upper;
              }`
              }
              // The paint gone in patches to the plaster, more of it low on the wall where the
              // damp gets in; a shadow line round each patch.
              float pm = wm.r * 0.8 + wm.b * 0.2 + 0.07 * (1.0 - smoothstep(0.0, 1.4, hh));
              float edge = 0.92 - 0.2 * worn;
              float gone = smoothstep(edge, edge + 0.03, pm);
              float rim = smoothstep(edge - 0.04, edge, pm) - gone;
              wall = mix(wall * (1.0 - 0.22 * rim), pow(vec3(${PLASTER.join(", ")}), vec3(2.2)) * (0.9 + 0.2 * wm.b), gone);
              // Grime: in drifts, and up from the floor.
              wall *= 1.0 - worn * 0.3 * smoothstep(0.5, 0.85, wm.a);
              wall *= mix(1.0 - 0.35 * worn, 1.0, smoothstep(0.0, 0.55, hh));
              // The skirting board.
              if (hh < ${DADO.skirting.toFixed(2)}) wall = brWood(floor(s.z * ${WOODS.length}.0)) * 0.45;
            }`
                : ""
            }
            diffuseColor.rgb = wall;
          }`
          }
          totalEmissiveRadiance += diffuseColor.rgb * 0.14;
        }`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () =>
    `${key.call(material)}|br-interior-v3-${floors ? "f" : "w"}-${kind}-${wear ? "w" : "p"}`;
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
