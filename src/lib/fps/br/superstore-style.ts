import * as THREE from "three";

/**
 * The Island Superstore's interior in colour (owner, 2026-12-04: "add colors/texture to inside
 * superstore"). Its model (art/blender/br/build_superstore_interior.mjs) is one vertex-coloured
 * material: the shelving and the fit-out in their own colours, but the floors, walls and
 * ceilings in flat greys (WALL, FLOOR, STOCK_FLOOR, CEIL there, and the shell's lining), so the
 * 150 m hall read as one pale box. Those colours are repainted here by where a surface is in
 * the store (the store frame: front +z, x across) and which way it faces:
 *
 *  - sales hall: cream vinyl tiles with a darker main aisle, cream walls over a blue kick band
 *    with the store's red stripe high up;
 *  - west wing (grocery): sage tiles, green walls;
 *  - east wing (clothing and electronics): warm planks, plum walls;
 *  - stockroom and mezzanine offices: sealed concrete with yellow lane lines, blue-grey walls
 *    over a hazard band;
 *  - ceilings: acoustic tiles on a grid.
 *
 * Procedural in the shader (no textures, no extra draws), the near LOD only; everything else in
 * the model keeps its colours. Cosmetic: nothing about cover or collision changes.
 */
export const SUPERSTORE_STYLED = new Set(["superstore-interior"]);

// The store frame's landmarks (build_superstore_interior.mjs).
const HALL = { x0: -37, x1: 38 };
const PART_Z = -24;
const MEZZ_Y = 4.6;

const glsl = (c: readonly number[]) => `vec3(${c.map((v) => v.toFixed(3)).join(", ")})`;
// Linear colours (the model's vertex colours are used as they are).
const C = {
  hallTile: [0.78, 0.74, 0.64],
  hallTileB: [0.7, 0.66, 0.57],
  aisle: [0.42, 0.44, 0.48],
  hallWall: [0.8, 0.74, 0.6],
  kick: [0.08, 0.16, 0.34],
  stripe: [0.55, 0.06, 0.05],
  groceryTile: [0.62, 0.7, 0.58],
  groceryTileB: [0.54, 0.62, 0.5],
  groceryWall: [0.42, 0.58, 0.4],
  wood: [0.46, 0.29, 0.16],
  clothingWall: [0.5, 0.3, 0.42],
  concrete: [0.4, 0.4, 0.38],
  lane: [0.78, 0.58, 0.04],
  stockWall: [0.34, 0.4, 0.48],
  hazard: [0.1, 0.1, 0.1],
  ceiling: [0.86, 0.86, 0.83],
  grid: [0.55, 0.55, 0.53],
} as const;

const styled = new WeakSet<THREE.Material>();

/** Patch the interior's material (once, before its first use). `node`: the mesh's matrix in the
 * model (its positions to the store frame). */
export function applySuperstoreStyle(material: THREE.MeshStandardMaterial, node: THREE.Matrix4) {
  if (styled.has(material) || !material.vertexColors) return;
  styled.add(material);
  const nodeMatrix = { value: node.clone() };
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms["uBrSsNode"] = nodeMatrix;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform mat4 uBrSsNode;\nvarying vec3 vBrSsStore;\nvarying vec3 vBrSsColor;",
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vBrSsStore = (uBrSsNode * vec4(position, 1.0)).xyz;
        #ifdef USE_COLOR_ALPHA
          vBrSsColor = color.rgb;
        #elif defined(USE_COLOR)
          vBrSsColor = color;
        #else
          vBrSsColor = vec3(1.0);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBrSsStore;
        varying vec3 vBrSsColor;
        float brSsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        bool brSsIs(vec3 c, vec3 ref) { return all(lessThan(abs(c - ref), vec3(0.009))); }
        // 1 on a line of half-width w (in cells) at the cells' edges, antialiased; lines finer
        // than a pixel fade out.
        float brSsLine(vec2 t, float w) {
          vec2 f = abs(fract(t + 0.5) - 0.5);
          vec2 aa = fwidth(t);
          vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + aa, f);
          vec2 fade = clamp(1.0 - aa * 2.0, 0.0, 1.0);
          return max(l.x * fade.x, l.y * fade.y);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 c = vBrSsColor;
          // The plain surfaces of the build (its WALL and the lining, FLOOR, STOCK_FLOOR, CEIL).
          bool wall = brSsIs(c, vec3(0.86, 0.85, 0.82)) || brSsIs(c, vec3(0.80, 0.79, 0.75));
          bool floorA = brSsIs(c, vec3(0.74, 0.73, 0.70));
          bool floorB = brSsIs(c, vec3(0.55, 0.55, 0.53));
          bool ceil = brSsIs(c, vec3(0.72, 0.72, 0.70));
          if (wall || floorA || floorB || ceil) {
            vec3 p = vBrSsStore;
            vec3 n = normalize(cross(dFdx(p), dFdy(p)));
            bool stock = p.z < ${PART_Z.toFixed(2)} || p.y > ${(MEZZ_Y - 0.3).toFixed(2)} && p.y < ${(MEZZ_Y + 3.4).toFixed(2)} && p.z < ${(PART_Z + 3.2).toFixed(2)};
            bool grocery = !stock && p.x < ${HALL.x0.toFixed(1)};
            bool clothing = !stock && p.x > ${HALL.x1.toFixed(1)};
            vec3 col = diffuseColor.rgb;
            if (n.y > 0.7) {
              // Floors.
              if (stock) {
                float mottle = 0.9 + 0.12 * brSsHash(floor(p.xz * 0.5));
                col = ${glsl(C.concrete)} * mottle;
                // Lane lines along the racking aisles.
                float lane = 1.0 - smoothstep(0.05, 0.05 + fwidth(p.x), abs(fract(p.x / 6.0 + 0.5) - 0.5) * 6.0);
                col = mix(col, ${glsl(C.lane)}, lane * (1.0 - smoothstep(0.5, 1.0, fwidth(p.x) * 6.0)));
              } else if (clothing) {
                float row = floor(p.z / 0.2);
                float u = p.x + brSsHash(vec2(row, 3.1)) * 4.0;
                float seg = floor(u / 1.4);
                float shade = 0.82 + 0.3 * brSsHash(vec2(row, seg));
                float g = max(brSsLine(vec2(0.5, p.z / 0.2), 0.02), brSsLine(vec2(u / 1.4, 0.5), 0.004));
                col = mix(${glsl(C.wood)} * shade, ${glsl(C.wood)} * 0.4, g);
              } else {
                vec2 t = p.xz / 0.6;
                float check = mod(floor(t.x) + floor(t.y), 2.0);
                vec3 a = grocery ? ${glsl(C.groceryTile)} : ${glsl(C.hallTile)};
                vec3 b = grocery ? ${glsl(C.groceryTileB)} : ${glsl(C.hallTileB)};
                col = mix(a, b, check) * (0.95 + 0.07 * brSsHash(floor(t)));
                // The main aisle from the tills to the back, and the cross aisle.
                if (!grocery && (abs(p.x - 1.0) < 2.4 || abs(p.z + 2.0) < 1.8))
                  col = ${glsl(C.aisle)} * (0.95 + 0.07 * brSsHash(floor(t)));
                col = mix(col, col * 0.6, brSsLine(t, 0.012));
              }
            } else if (n.y < -0.7) {
              // Ceilings: acoustic tiles.
              vec2 t = p.xz / 1.2;
              col = mix(${glsl(C.ceiling)} * (0.96 + 0.05 * brSsHash(floor(t))), ${glsl(C.grid)}, brSsLine(t, 0.015));
            } else {
              // Walls: a kick band, the wall colour, the hall's red stripe high up.
              float h = p.y - (p.y > ${(MEZZ_Y - 0.05).toFixed(2)} && stock ? ${MEZZ_Y.toFixed(2)} : 0.0);
              vec3 paint = stock ? ${glsl(C.stockWall)} : grocery ? ${glsl(C.groceryWall)} : clothing ? ${glsl(C.clothingWall)} : ${glsl(C.hallWall)};
              col = paint * (0.97 + 0.04 * brSsHash(floor(p.xz * 0.4 + p.y * 0.3)));
              if (h < 1.0) col = stock ? paint * 0.55 : ${glsl(C.kick)};
              if (stock && h < 0.3) {
                float d = fract((p.x + p.z + p.y) / 0.5);
                col = mix(${glsl(C.lane)}, ${glsl(C.hazard)}, step(0.5, d));
              }
              if (!stock && p.y > 5.2 && p.y < 5.9) col = ${glsl(C.stripe)};
              if (!stock && p.y > 5.9 && p.y < 6.0) col = vec3(0.9);
            }
            diffuseColor.rgb = col;
          }
        }`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key.call(material)}|br-superstore-style-v1`;
  material.needsUpdate = true;
}
