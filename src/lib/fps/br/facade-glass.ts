import type * as THREE from "three";
import { PANE_OPACITY, PANE_SKY } from "./pane-renderer";

/**
 * One look at every distance: the glass in a picture of a building (2026-11-30, owner:
 * buildings "become painted … as the player approaches").
 *
 * A building's far LOD is a picture of its near LOD on a few flat walls (the far atlas), and so
 * is the middle LOD of the houses on the facade atlas. A wall of the picture was lit and
 * painted as one surface, and a building is two: walls, and windows. Up close a window is the
 * game's pane over a room. It does not go dark on the side away from the sun (the sky in the
 * glass and the room behind it are as bright there as anywhere), it takes more of the sky the
 * flatter it is seen, and the district's paint never covers it. On the picture it did all three
 * wrong, so a building changed as its near LOD took over, which is what read as buildings
 * being painted in front of the player. Measured from one camera, far LOD against near LOD:
 * a tower's shaded side a third as bright (0.038 against 0.110), a painted apartment block and
 * a painted townhouse half as bright again (0.32 against 0.22, 0.29 against 0.20: their windows
 * painted over).
 *
 * So a picture says how much of each texel is glass (its alpha: scripts/br/facades photographs
 * the near LOD a second time with only its glass showing), and the material draws the two
 * apart:
 *  - the wall's part as a wall: lit, painted and worn by the same code as the near LOD's wall
 *    (building-weather.ts works on the wall's own colour, as it does up close);
 *  - the glass's part as the photograph has it, whatever light falls on the wall (the picture
 *    is taken in an even light of FACADE_LIGHT), with the sky a pane takes on at a slant
 *    (pane-renderer.ts PANE_SKY) added for the angle the wall is seen at.
 * A middle LOD recoloured from the picture face by face (art/blender/br/match_mid_lods.mjs)
 * has the share in its vertex colours' alpha, and is drawn the same way.
 *
 * No texture is read for it and no draw is added: the alpha comes with the colour.
 */

/** An atlas texel's alpha: FACADE_GLASS.none where nothing of it is glass, .all where all is. */
// (Never under a half: a picture's colours survive wherever an image is held with its alpha
// multiplied in, as a browser's decoder and the low tier's smaller copy do; at 0 they are gone.
// And an atlas baked before this has 255 everywhere: no glass, drawn as it always was.)
export const FACADE_GLASS = { none: 255, all: 128 } as const;
/**
 * The even light the pictures are taken in, as a share of full white light on a surface: about
 * what the island's sun and sky put on a room's floor and walls between them (0.75 on a floor,
 * 0.35 on a wall, nothing indoors is in shadow).
 */
export const FACADE_LIGHT = 0.5;
/** A window as photographed (linear), for a texel that is part wall and part glass. */
const TYPICAL = [0.16, 0.18, 0.2];
const f = (n: number) => n.toFixed(4);

/** GLSL: the glass share from an atlas texel's alpha. */
export const glassOfAlpha = (alpha: string) =>
  `clamp( ( ${FACADE_GLASS.none.toFixed(1)} - ${alpha} * 255.0 ) / ${(FACADE_GLASS.none - FACADE_GLASS.all).toFixed(1)}, 0.0, 1.0 )`;

/**
 * GLSL (the fragment shader's main scope): a picture's colour `c` and glass share `g` split
 * into `brWall` (the wall's own colour) and `brGlassOut` (the glass's light, for its share).
 * The glass's colour is the typical window's unless the wall could then not be a colour at all
 * (brighter than white, darker than black): with no glass the wall is `c`, with all glass the
 * glass is.
 */
export const splitGlass = (c: string, g: string) =>
  [
    `float brGlass = ${g};`,
    // (Two divisions a pixel, not nine: every wall of every far building runs this.)
    `float brPerGlass = 1.0 / max( brGlass, 0.001 ), brPerWall = 1.0 / max( 1.0 - brGlass, 0.001 );`,
    `vec3 brGlassC = clamp( vec3( ${TYPICAL.map(f).join(", ")} ), ( ${c} - ( 1.0 - brGlass ) ) * brPerGlass, ${c} * brPerGlass );`,
    `vec3 brWall = clamp( ( ${c} - brGlass * brGlassC ) * brPerWall, 0.0, 1.0 );`,
    `vec3 brGlassOut = brGlass * brGlassC * ${f(FACADE_LIGHT)};`,
  ].join("\n  ");
/** GLSL: the same names where there is no picture (the shader's other branch). */
export const NO_GLASS = "float brGlass = 0.0; vec3 brGlassOut = vec3( 0.0 );";

/**
 * The rest of the split, for a shader whose colour stage declared `brGlass` and `brGlassOut`
 * and left the wall's colour in `diffuseColor`: once the wall is painted and worn (the
 * weather's patch runs before `alphatest_fragment`) it keeps its share of the pixel, and the
 * glass is added unlit, with the sky it takes on at a slant.
 */
export function finishGlass(shader: { fragmentShader: string }) {
  const [r, g, b] = PANE_SKY.colour;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <alphatest_fragment>",
      "diffuseColor.rgb *= 1.0 - brGlass;\n#include <alphatest_fragment>",
    )
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      if ( brGlass > 0.0 ) {
        // (Head on, the picture has the pane's sky already: this is what a slant adds to it,
        // the pane's own fifth power, multiplied out.)
        float brSlant = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
        float brSlant2 = brSlant * brSlant;
        totalEmissiveRadiance += brGlassOut + brGlass * vec3( ${f(r)}, ${f(g)}, ${f(b)} ) * ( ${f(PANE_OPACITY * PANE_SKY.slant * 0.96)} * brSlant2 * brSlant2 * brSlant );
      }`,
    );
}

/**
 * A middle LOD's material on the facade atlas (`from` "atlas"), or one whose faces carry their
 * picture's colour and, in the alpha, what is not glass (`from` "vertex"): the split above.
 * Before the weather's patch, which paints what this leaves in `diffuseColor`.
 */
export function drawGlassApart(material: THREE.MeshStandardMaterial, from: "atlas" | "vertex") {
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader =
      from === "atlas"
        ? shader.fragmentShader.replace(
            "#include <map_fragment>",
            [
              "#ifdef USE_MAP",
              "  vec4 sampledDiffuseColor = texture2D( map, vMapUv );",
              `  ${splitGlass("sampledDiffuseColor.rgb", glassOfAlpha("sampledDiffuseColor.a"))}`,
              "  diffuseColor.rgb *= brWall;",
              "#else",
              `  ${NO_GLASS}`,
              "#endif",
            ].join("\n"),
          )
        : shader.fragmentShader.replace(
            "#include <color_fragment>",
            [
              "#if defined( USE_COLOR_ALPHA )",
              `  ${splitGlass("vColor.rgb", "1.0 - vColor.a")}`,
              "  diffuseColor.rgb *= brWall;",
              "#else",
              `  ${NO_GLASS}`,
              "  #if defined( USE_COLOR )",
              "    diffuseColor.rgb *= vColor;",
              "  #endif",
              "#endif",
            ].join("\n"),
          );
    finishGlass(shader);
  };
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|br-glass-apart-${from}`;
  };
  material.needsUpdate = true;
}
