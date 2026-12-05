import * as THREE from "three";
import { fetchFpsAsset } from "../asset-cache";
import { BACKPACK_SKINS, type BackpackSkinId, type BackpackSkinLook } from "../backpack-skins";
import { detectBrTier } from "./quality-tier";

/**
 * Backpack skins at run time (2026-12-05): the worn backpack (gear.glb "backpack-1" … "-3") drawn
 * in a skin's look (backpack-skins.ts). Material only: the pack's mesh, size, place on the back
 * and level are untouched.
 *
 * The packs are photo-scanned models whose UVs are cut into hundreds of small islands (a pattern
 * painted on them would break at every island), so a skin is laid in the pack's own space: its
 * position in the pack, measured from the pack's middle in pack heights, projected on the three
 * planes and blended by the surface's facing (triplanar). The pattern therefore never stretches
 * across a seam, stays put on the pack while the wearer moves (no swimming), and each level gets
 * its own scale and composition (LEVEL_LOOK) from one shared set of tiling textures
 * (art/blender/br/backpack_skin_textures.py, public/fps/br/backpack-skins/).
 *
 * The pack's own construction stays: its normal map (seams, webbing, zippers, stitching, folds)
 * lights the skin, and its photo texture's light and shade shapes it; dark fabric (the back
 * panel's mesh, the shoulder straps' undersides) and the strap side become the skin's trim, the
 * level-3 pack's light buckles and hooks its hardware (gunmetal, the skin's tint in the light).
 *
 * Animation runs on the clock (one shared time uniform, read when a pack is drawn): the same
 * speed at any frame rate, nothing updated per pack or per frame on the CPU, nothing sent over
 * the network. Every motion's period divides CLOCK_LOOP_S, so the loop never jumps.
 *
 * Tiers (no lights, no particles, no extra passes, nothing transparent):
 *  - high (standard GPUs): triplanar, the crust's / clouds' second layer, depth parallax, the
 *    skin's own normal relief;
 *  - medium (balanced): triplanar, one animated layer, normal relief;
 *  - low (low tier, Intel UHD): the facing plane's projection only (one sample a texture),
 *    half-size textures, no relief; the same colours and the same motion.
 * At a distance the fine detail fades out by the pattern's size on screen (fwidth), so thin
 * cracks, stars and sharp highlights never shimmer.
 */
export type PackSkinTier = "high" | "medium" | "low";
const DIR = "/fps/br/backpack-skins/";
const STARS = "/fps/models/weapon-skins/stars.webp";
const CLOCK_LOOP_S = 600;

/** Seconds on a loop of CLOCK_LOOP_S, read by three each time a skinned pack is drawn. */
let clockFn = () =>
  ((typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000) % CLOCK_LOOP_S;
const clock = {
  get value() {
    return clockFn();
  },
};
/** Captures only (backpack-check): a fixed time instead of the clock. */
export function setBackpackSkinClock(fn: (() => number) | null) {
  clockFn = fn ?? (() => (performance.now() / 1000) % CLOCK_LOOP_S);
}

export function backpackSkinTier(): PackSkinTier {
  const tier = detectBrTier().tier;
  return tier === "standard" ? "high" : tier === "balanced" ? "medium" : "low";
}

/**
 * Each level's composition: the pattern's scale (pattern tiles per pack height), the
 * centerpiece's place on the outer face (x, y in pack heights from the middle) and size, a planet
 * (galaxy: x, y, radius; radius 0 none), and which light parts are hardware (the photo texture's
 * brightness above which an unsaturated texel is a buckle; > 1: none).
 */
type LevelLook = {
  scale: Record<BackpackSkinLook, number>;
  centre: [number, number, number];
  planet: [number, number, number];
  hardware: number;
  /** The pack's materials that are all trim (black mesh fabric, harness), by name. */
  trim?: readonly string[];
};
const LEVEL_LOOK: Record<1 | 2 | 3, LevelLook> = {
  // The daypack: few, bold channels and a compact galaxy, waves scaled down to its size.
  1: {
    scale: { molten: 1.25, galaxy: 0.75, rgb: 0.8 },
    centre: [0.02, 0.06, 0.3],
    planet: [0, 0, 0],
    hardware: 2,
  },
  // The assault pack: richer, a small planet low on the lower pouch's side.
  2: {
    scale: { molten: 1.3, galaxy: 0.85, rgb: 0.9 },
    centre: [0.0, -0.06, 0.28],
    planet: [-0.24, -0.3, 0.07],
    hardware: 2,
    // Its back panel, harness and mesh pockets: black mesh fabric, kept black.
    trim: ["Material_12"],
  },
  // The three-day pack: the largest channels, the widest galaxy and planet, its buckles and hooks
  // in gunmetal.
  3: {
    scale: { molten: 1.2, galaxy: 0.8, rgb: 0.75 },
    centre: [0.04, 0.1, 0.42],
    planet: [-0.22, -0.28, 0.08],
    hardware: 0.11,
  },
};

// ---------------------------------------------------------------- textures

type Tex = { value: THREE.Texture };
const placeholder = (() => {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
  t.needsUpdate = true;
  return t;
})();
/** Shared uniform objects: every pack material reads the same texture once loaded. */
const textures = new Map<string, Tex>();
const loading = new Map<string, Promise<void>>();
const owned = new Set<THREE.Texture>();

const srgbOf = new Map<string, boolean>();
/** A texture's shared uniform (the placeholder until it is downloaded: `load`). */
function texture(url: string, srgb: boolean): Tex {
  let u = textures.get(url);
  if (!u) {
    u = { value: placeholder };
    textures.set(url, u);
    srgbOf.set(url, srgb);
  }
  return u;
}
/** Download a texture into its uniform, once (nothing is fetched until a pack is worn). */
function load(url: string): Promise<void> {
  const known = loading.get(url);
  if (known) return known;
  const slot = texture(url, srgbOf.get(url) ?? false);
  const srgb = srgbOf.get(url) ?? false;
  const p = fetchFpsAsset(url)
    .then((r) => {
      if (!r.ok) throw new Error(`backpack skin: ${url} ${r.status}`);
      return r.blob();
    })
    .then((b) =>
      createImageBitmap(b, {
        imageOrientation: "none",
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      }),
    )
    .then((bitmap) => {
      const t = new THREE.Texture(bitmap);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true;
      owned.add(t);
      slot.value = t;
    })
    .catch(() => {
      // Missing or broken: the look draws without it (plain crust, clouds, waves), never a
      // hole; tried again by the next pack that needs it.
      loading.delete(url);
    });
  loading.set(url, p);
  return p;
}

const files = (look: BackpackSkinLook, tier: PackSkinTier) => {
  const sfx = tier === "low" ? "-low" : "";
  return look === "molten"
    ? { a: `${DIR}bp-molten${sfx}.webp`, n: `${DIR}bp-molten-nrm${sfx}.webp`, srgbA: false }
    : look === "galaxy"
      ? { a: `${DIR}bp-nebula${sfx}.webp`, n: null, srgbA: true }
      : { a: null, n: null, srgbA: false };
};

/** Start downloading a skin's textures (a wearer came into view, the Store opened). */
export function preloadBackpackSkin(id: BackpackSkinId, tier = backpackSkinTier()) {
  const look = BACKPACK_SKINS[id]?.look;
  if (!look) return Promise.resolve();
  const f = files(look, tier);
  const urls = [f.a, f.n, `${DIR}bp-noise${tier === "low" ? "-low" : ""}.webp`].filter(
    (u): u is string => !!u,
  );
  if (look === "galaxy" && tier !== "low") urls.push(STARS);
  for (const u of urls) texture(u, u === f.a && f.srgbA);
  return Promise.all(urls.map(load)).then(() => undefined);
}

/** Hand the skins' GPU textures back (the arena is disposed). */
export function releaseBackpackSkins() {
  for (const t of owned) t.dispose();
  owned.clear();
  textures.clear();
  loading.clear();
  for (const m of materials.values()) m.dispose();
  materials.clear();
}

// ---------------------------------------------------------------- shader

const LOOK_CODE: Record<BackpackSkinLook, number> = { molten: 0, galaxy: 1, rgb: 2 };

const HEADER = /* glsl */ `
uniform float bpTime;
uniform sampler2D bpTexA;
uniform sampler2D bpTexN;
uniform sampler2D bpNoise;
uniform sampler2D bpStars;
uniform float bpScale;
uniform float bpPanel;
uniform float bpHardware;
uniform float bpMeanLum;
uniform float bpTrimAll;
uniform vec3 bpCentre;
uniform vec3 bpPlanet;
varying vec3 bpP;
varying vec3 bpN;
varying vec3 bpAx;
varying vec3 bpAy;
varying vec3 bpAz;
const float BP_TAU = 6.28318530718;
vec3 bpWeights( vec3 n ) {
	vec3 w = pow( abs( n ), vec3( 4.0 ) );
	w /= w.x + w.y + w.z;
	// Planes that hardly count are left out (most of a pack faces one way: about 1.3 samples a
	// texture instead of 3), the rest renormalised.
	w = max( w - 0.04, 0.0 );
	return w / ( w.x + w.y + w.z );
}
// The pattern on the three planes, blended by facing; the low tier takes the facing plane only.
vec4 bpTri( sampler2D t, vec3 p, vec3 w ) {
#if BP_TRI
	vec4 c = vec4( 0.0 );
	if ( w.x > 0.0 ) c += texture2D( t, p.zy ) * w.x;
	if ( w.y > 0.0 ) c += texture2D( t, p.xz ) * w.y;
	if ( w.z > 0.0 ) c += texture2D( t, p.xy ) * w.z;
	return c;
#else
	vec2 uv = w.x > w.y && w.x > w.z ? p.zy : ( w.y > w.z ? p.xz : p.xy );
	return texture2D( t, uv );
#endif
}
// A tangent normal on the three planes, back in the pack's space (whiteout blend).
vec3 bpTriNormal( sampler2D t, vec3 p, vec3 w, vec3 n ) {
	vec3 d = vec3( 0.0 );
	if ( w.x > 0.0 ) { vec2 nx = texture2D( t, p.zy ).xy * 2.0 - 1.0; d += vec3( 0.0, nx.y, nx.x ) * w.x; }
	if ( w.y > 0.0 ) { vec2 ny = texture2D( t, p.xz ).xy * 2.0 - 1.0; d += vec3( ny.x, 0.0, ny.y ) * w.y; }
	if ( w.z > 0.0 ) { vec2 nz = texture2D( t, p.xy ).xy * 2.0 - 1.0; d += vec3( nz.x, nz.y, 0.0 ) * w.z; }
	return d;
}
vec3 bpHue( float h ) {
	vec3 k = fract( vec3( 0.0, 2.0 / 3.0, 1.0 / 3.0 ) + h );
	return clamp( abs( k * 6.0 - 3.0 ) - 1.0, 0.0, 1.0 );
}
float bpLum( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
`;

/**
 * The skin, after the pack's photo texture is read (map_fragment): its albedo replaces the
 * photo's colour, keeping its light and shade; trims, hardware and the relief are worked out
 * here, the glow in emissive (EMIT) once the lit normal is known.
 */
const SURFACE = /* glsl */ `
	vec3 bpOrig = diffuseColor.rgb;
	float bpL = bpLum( bpOrig );
	// The photo's light and shade, about its own level: folds, seams, stitching.
	float bpShade = clamp( 0.55 + 0.45 * bpL / max( bpMeanLum, 0.02 ), 0.55, 1.35 );
	vec3 bpNrm = normalize( bpN );
	vec3 bpW3 = bpWeights( bpNrm );
	vec3 bpQ = bpP * bpScale;
	// How large a pattern tile is on screen: the fine detail fades out before it can shimmer.
	float bpFw = length( fwidth( bpQ ) );
	float bpFine = 1.0 - smoothstep( 0.006, 0.03, bpFw );
	// Strap side (behind the back panel: shoulder straps, back padding), dark fabric (the photo's
	// darkest: the mesh back, the straps' undersides) and hardware (the level-3 pack's buckles).
	float bpStrap = smoothstep( bpPanel + 0.015, bpPanel - 0.03, bpP.z );
	float bpDark = 1.0 - smoothstep( 0.3 * bpMeanLum, 0.65 * bpMeanLum, bpL );
	float bpSat = max( bpOrig.r, max( bpOrig.g, bpOrig.b ) ) - min( bpOrig.r, min( bpOrig.g, bpOrig.b ) );
	float bpHard = smoothstep( bpHardware, bpHardware + 0.05, bpL ) * ( 1.0 - smoothstep( 0.06, 0.16, bpSat ) );
	// The pack's own creases (normal map): seams, zippers, webbing drawn dark to keep the build.
	float bpCrease = 0.0;
#ifdef USE_NORMALMAP
	bpCrease = smoothstep( 0.3, 0.75, length( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0 ) );
#endif
	float bpTrim = max( max( bpDark, bpStrap * 0.8 ), bpTrimAll * 0.9 );
	vec3 bpAlbedo;
	vec3 bpEmit = vec3( 0.0 );
	vec3 bpRelief = vec3( 0.0 );
	float bpRough = 0.8;
	float bpMetal = 0.0;
	float bpT = bpTime;
#if BP_LOOK == 0
	// ---- Molten Core: cracked obsidian, lava moving under it --------------------------------
	vec4 bpM = bpTri( bpTexA, bpQ, bpW3 );
	// The heat travels: two noise fields drifting through the channels at different speeds and
	// headings (periods divide the clock's loop), and the rock's own hot regions.
	float bpN1 = bpTri( bpNoise, bpQ * 0.55 + vec3( bpT / 120.0, -bpT / 200.0, bpT / 150.0 ), bpW3 ).r;
	#if BP_LAYERS > 1
	float bpN2 = bpTri( bpNoise, bpQ * 1.35 + vec3( -bpT / 75.0, bpT / 100.0, -bpT / 60.0 ), bpW3 ).a;
	#else
	float bpN2 = 0.5;
	#endif
	float bpHeat = clamp( bpM.a * 0.55 + bpN1 * 0.85 + bpN2 * 0.45 - 0.55, 0.0, 1.0 );
	// Magma travelling along the channels: brighter pulses drifting through them (a finer field
	// moving faster than the heat), so the lava flows while the crust stays put.
	float bpFlow = bpTri( bpNoise, bpQ * 2.1 + vec3( bpT / 24.0, bpT / 40.0, -bpT / 30.0 ), bpW3 ).g;
	bpFlow = smoothstep( 0.3, 0.75, bpFlow );
	float bpCh = smoothstep( 0.5, 0.97, bpM.r );
	float bpGlow = smoothstep( 0.2, 0.6, bpM.r ) * ( 1.0 - bpCh );
	float bpLava = max( bpCh * mix( 0.5, 1.0, bpHeat ), smoothstep( 0.35, 0.95, bpM.g ) * 0.7 * bpHeat * bpFine );
	bpLava *= 1.0 - bpTrim * 0.85;
	bpLava *= 1.0 - bpHard;
	float bpTt = bpLava * ( 0.45 + 0.55 * bpHeat + 0.35 * bpFlow );
	vec3 bpLc = mix( vec3( 0.32, 0.015, 0.0 ), vec3( 1.0, 0.3, 0.02 ), smoothstep( 0.12, 0.5, bpTt ) );
	bpLc = mix( bpLc, vec3( 1.0, 0.62, 0.1 ), smoothstep( 0.55, 0.9, bpTt ) );
	bpLc = mix( bpLc, vec3( 1.0, 0.88, 0.55 ), smoothstep( 0.95, 1.15, bpTt ) * bpHeat * bpFine );
	// Crust: black to charcoal by height, scorched red-brown near the hot channels.
	vec3 bpCrust = mix( vec3( 0.016, 0.013, 0.011 ), vec3( 0.085, 0.074, 0.066 ), bpM.b );
	bpCrust += vec3( 0.11, 0.018, 0.0 ) * smoothstep( 0.15, 0.55, bpM.r ) * ( 1.0 - bpM.r );
	bpAlbedo = mix( bpCrust * bpShade, vec3( 0.03, 0.006, 0.0 ), smoothstep( 0.3, 0.7, bpLava ) );
	bpEmit = bpLc * pow( bpLava, 1.2 ) * ( 1.7 + 1.2 * bpFlow ) + vec3( 0.6, 0.08, 0.0 ) * bpGlow * ( 0.35 + 0.65 * bpHeat ) * 0.45 * ( 1.0 - bpTrim );
	bpRough = 0.86 - 0.28 * bpM.b * ( 1.0 - bpLava );
	bpMetal = 0.18 * bpM.b * ( 1.0 - bpLava );
	#if BP_RELIEF
	bpRelief = bpTriNormal( bpTexN, bpQ, bpW3, bpNrm ) * 0.9 * bpFine * ( 1.0 - bpTrim );
	#endif
	// Trim: heat-darkened black webbing with an ember-orange stitch line where it creases.
	vec3 bpTrimC = vec3( 0.03, 0.026, 0.024 ) * bpShade;
	vec3 bpTrimE = vec3( 1.0, 0.28, 0.03 ) * bpCrease * 0.35 * bpStrap;
	// Hardware: dark gunmetal, burnt orange edges.
	vec3 bpHardC = vec3( 0.12, 0.1, 0.09 );
	vec3 bpHardE = vec3( 0.9, 0.3, 0.05 ) * 0.12;
#elif BP_LOOK == 1
	// ---- Cosmic Infinity: a living universe, deep and slow -------------------------------
	vec3 bpV = normalize( vViewPosition );
	// Depth: the far layer slides against the near one with the view (no ray marching).
	vec3 bpPar = vec3( dot( bpV, bpAx ), dot( bpV, bpAy ), dot( bpV, bpAz ) );
	vec4 bpNebA = bpTri( bpTexA, bpQ * 0.8 + vec3( bpT / 300.0, bpT / 600.0, -bpT / 300.0 ), bpW3 );
	vec3 bpNeb = bpNebA.rgb;
	#if BP_LAYERS > 1
	vec4 bpNeb2T = bpTri( bpTexA, bpQ * 1.55 + bpPar * 0.06 + vec3( -bpT / 200.0, bpT / 300.0, bpT / 600.0 ), bpW3 );
	vec3 bpNeb2 = bpNeb2T.rgb;
	float bpNeb2A = bpNeb2T.a;
	bpNeb = bpNeb + bpNeb2 * 0.55 * ( 1.0 - clamp( bpLum( bpNeb ) * 2.0, 0.0, 1.0 ) );
	#endif
	// Dust lanes drifting across (the far layer's dust, so they slide against the near clouds).
	#if BP_LAYERS > 1
	float bpDust = bpNebA.a * 0.5 + bpNeb2A * 0.5;
	#else
	float bpDust = bpNebA.a;
	#endif
	bpNeb *= 0.55 + 0.75 * smoothstep( 0.25, 0.7, bpDust );
	#if BP_LAYERS < 2
	bpNeb *= 1.25; // (one layer of clouds: as bright as the two)
	#endif
	float bpStar = 0.0;
	#if BP_STARS > 0
	{
		// Stars: two layers at depth, each twinkling gently (never flashing), faded with distance.
		float s1 = texture2D( bpStars, ( bpW3.x > bpW3.y && bpW3.x > bpW3.z ? bpQ.zy : ( bpW3.y > bpW3.z ? bpQ.xz : bpQ.xy ) ) * 2.2 + bpPar.xy * 0.02 ).g;
		bpStar = s1;
		#if BP_STARS > 1
		float s2 = texture2D( bpStars, ( bpW3.x > bpW3.y && bpW3.x > bpW3.z ? bpQ.zy : ( bpW3.y > bpW3.z ? bpQ.xz : bpQ.xy ) ) * 3.7 + bpPar.xy * 0.08 + 0.37 ).b;
		bpStar += s2 * 0.7 * ( 0.75 + 0.25 * sin( bpT * BP_TAU / 8.0 + bpQ.x * 31.0 ) );
		#endif
		bpStar *= bpFine;
	}
	#endif
	// The centerpiece: a spiral galaxy on the pack's outer face, turning once in two minutes.
	vec3 bpGal = vec3( 0.0 );
	{
		vec2 d = ( bpP.xy - bpCentre.xy ) / bpCentre.z;
		float r = length( d );
		float front = smoothstep( 0.2, 0.6, bpNrm.z ) * smoothstep( bpPanel + 0.05, bpPanel + 0.15, bpP.z );
		if ( r < 1.2 && front > 0.0 ) {
			float th = atan( d.y, d.x );
			float arms = 0.5 + 0.5 * cos( 2.0 * ( th - 3.4 * log( r + 0.06 ) ) - bpT * BP_TAU / 120.0 );
			arms = pow( arms, 4.0 );
			float disk = exp( -r * 3.6 ) * ( 1.0 - smoothstep( 0.75, 1.15, r ) );
			float core = exp( -r * r * 110.0 );
			vec3 armC = mix( vec3( 1.0, 0.55, 0.95 ), vec3( 0.45, 0.25, 1.0 ), smoothstep( 0.1, 0.7, r ) );
			armC = mix( armC, vec3( 0.25, 0.75, 1.0 ), smoothstep( 0.5, 0.95, r ) * 0.6 );
			bpGal = ( armC * arms * disk * ( 0.45 + 0.55 * bpDust ) * 1.3 + vec3( 1.0, 0.8, 0.95 ) * core * 0.9 ) * front;
		}
	}
	// A planet, low and to one side (levels 2 and 3): a lit sphere with an atmosphere's rim.
	vec3 bpPl = vec3( 0.0 );
	float bpPlanetIn = 0.0;
	if ( bpPlanet.z > 0.0 ) {
		vec2 d = ( bpP.xy - bpPlanet.xy ) / bpPlanet.z;
		float r = length( d );
		float front = smoothstep( 0.2, 0.6, bpNrm.z ) * smoothstep( bpPanel + 0.05, bpPanel + 0.15, bpP.z );
		bpPlanetIn = ( 1.0 - smoothstep( 0.96, 1.0, r ) ) * front;
		float lit = clamp( dot( normalize( vec3( d, sqrt( max( 0.0, 1.0 - r * r ) ) ) ), normalize( vec3( -0.6, 0.6, 0.55 ) ) ), 0.0, 1.0 );
		vec3 surf = vec3( 0.0 );
		if ( r < 1.1 ) surf = mix( vec3( 0.1, 0.05, 0.25 ), vec3( 0.55, 0.32, 0.95 ), bpTri( bpNoise, bpQ * 2.5, bpW3 ).b );
		bpPl = surf * ( 0.15 + 1.1 * lit ) * bpPlanetIn + vec3( 0.3, 0.7, 1.0 ) * smoothstep( 0.8, 1.0, r ) * ( 1.0 - smoothstep( 1.0, 1.08, r ) ) * front * 0.9;
	}
	bpAlbedo = vec3( 0.012, 0.01, 0.03 ) * bpShade;
	bpEmit = bpNeb * ( 1.0 - bpPlanetIn ) * 1.5 + vec3( 0.85, 0.9, 1.0 ) * bpStar * 1.3 * ( 1.0 - bpPlanetIn ) + bpGal + bpPl;
	bpEmit *= mix( 1.0, bpShade, 0.6 );
	bpRough = 0.55;
	bpMetal = 0.0;
	vec3 bpTrimC = vec3( 0.03, 0.015, 0.05 ) * bpShade;
	vec3 bpTrimE = vec3( 0.55, 0.2, 1.0 ) * bpCrease * 0.3 * bpStrap;
	vec3 bpHardC = vec3( 0.16, 0.12, 0.22 );
	vec3 bpHardE = vec3( 0.55, 0.3, 1.0 ) * 0.1;
#else
	// ---- RGB Hyperdrive: liquid rainbow chrome -------------------------------------------
	// A warped flow field: the waves bend and drift; the hue runs along them, so every colour is
	// on the pack at once and travels across it.
	vec2 bpWarp = bpTri( bpNoise, bpQ * 0.22 + vec3( bpT / 60.0, -bpT / 100.0, bpT / 75.0 ), bpW3 ).rg - 0.5;
	float bpF = bpTri( bpNoise, bpQ * 0.3 + vec3( bpWarp.x, bpWarp.y, bpWarp.x - bpWarp.y ) * 0.7, bpW3 ).r;
	float bpWave = bpF * 9.0 + bpP.y * 5.0 + bpWarp.x * 3.0 - bpT * BP_TAU / 30.0;
	float bpRidge = 0.5 + 0.5 * sin( bpWave );
	float bpH = bpWave * 0.12 + bpP.y * 1.3 + bpP.x * 0.7 + bpWarp.y * 0.6 - bpT / 20.0;
	vec3 bpCol = bpHue( bpH );
	bpCol = pow( bpCol, vec3( 1.6 ) );
	// Valleys run dark (a deep violet-blue the colours flow out of), crests bright and saturated.
	float bpCrest = smoothstep( 0.2, 0.85, bpRidge );
	vec3 bpValley = mix( vec3( 0.05, 0.0, 0.12 ), bpCol * 0.12, 0.5 );
	bpAlbedo = mix( vec3( 0.02, 0.0, 0.04 ), bpCol * 0.12, bpCrest ) * bpShade;
	bpEmit = mix( bpValley, bpCol * 1.25, bpCrest ) + bpCol * 0.35 * pow( bpRidge, 14.0 );
	bpRough = mix( 0.42, 0.18, bpFine );
	bpMetal = 0.95;
	vec3 bpTrimC = vec3( 0.02 ) * bpShade;
	vec3 bpTrimE = bpCol * ( 0.06 + 0.5 * bpCrease * bpStrap );
	vec3 bpHardC = vec3( 0.18 );
	vec3 bpHardE = bpHue( bpH + 0.3 ) * 0.15;
	// (the straps' outer padding keeps most of the coat; the dark fabric goes black)
	bpTrim = max( max( bpDark, bpStrap * 0.45 ), bpTrimAll * 0.9 );
#endif
	// Construction: creases darken the coat (seams, zipper tracks, webbing stay legible).
	bpAlbedo *= 1.0 - 0.45 * bpCrease;
	bpEmit *= 1.0 - 0.55 * bpCrease;
	bpAlbedo = mix( bpAlbedo, bpTrimC, bpTrim );
	bpEmit = mix( bpEmit, bpTrimE, bpTrim );
	bpRough = mix( bpRough, 0.9, bpTrim );
	bpMetal = mix( bpMetal, 0.0, bpTrim );
	bpAlbedo = mix( bpAlbedo, bpHardC, bpHard );
	bpEmit = mix( bpEmit, bpHardE, bpHard );
	bpRough = mix( bpRough, 0.38, bpHard );
	bpMetal = mix( bpMetal, 0.85, bpHard );
	diffuseColor.rgb = bpAlbedo;
`;

const EMIT = /* glsl */ `
#if BP_LOOK == 2
	{
		// Chrome: a studio mirrored in the coat (soft box above, strips to the sides), its colour
		// shifting with the angle (thin film); highlights kept below white.
		vec3 v = normalize( vViewPosition );
		vec3 n = faceforward( normal, -v, normal );
		float ndv = saturate( dot( n, v ) );
		vec3 r = reflect( -v, n );
		float studio = 0.35 + 0.8 * smoothstep( 0.4, 0.95, r.y ) + 0.45 * smoothstep( 0.7, 0.98, abs( r.x ) ) + 0.5 * pow( 1.0 - ndv, 3.0 );
		vec3 film = bpHue( bpH + ( 1.0 - ndv ) * 0.35 );
		float coat = 1.0 - max( bpTrim, bpHard );
		bpEmit += ( pow( film, vec3( 2.0 ) ) * 0.18 * studio * smoothstep( 0.4, 1.0, bpRidge ) ) * coat * mix( 0.5, 1.0, bpFine );
	}
#endif
	totalEmissiveRadiance = bpEmit * BP_EMIT_GAIN;
`;

// ---------------------------------------------------------------- materials

const materials = new Map<string, THREE.MeshStandardMaterial>();
const tmp = new THREE.Matrix4();

/** The mesh's frame → the pack's normalised frame (from the pack's middle, in pack heights). */
function packMatrix(mesh: THREE.Object3D, root: THREE.Object3D) {
  const fit = root.userData["fit"] as { min: number[]; max: number[] };
  const m = new THREE.Matrix4();
  for (let o: THREE.Object3D | null = mesh; o && o !== root; o = o.parent) {
    o.updateMatrix();
    m.premultiply(o.matrix);
  }
  const h = fit.max[1]! - fit.min[1]!;
  const c = [0, 1, 2].map((i) => (fit.min[i]! + fit.max[i]!) / 2);
  tmp
    .makeTranslation(-c[0]!, -c[1]!, -c[2]!)
    .premultiply(new THREE.Matrix4().makeScale(1 / h, 1 / h, 1 / h));
  return m.premultiply(tmp);
}

/** The mean (linear) brightness of a photo texture's texels (for keeping its light and shade). */
const MEAN_LUM: Record<1 | 2 | 3, number> = { 1: 0.326, 2: 0.08, 3: 0.062 };

function skinMaterial(
  skin: BackpackSkinId,
  level: 1 | 2 | 3,
  tier: PackSkinTier,
  original: THREE.MeshStandardMaterial,
  toPack: THREE.Matrix4,
  panel: number,
) {
  const key = `${skin}|${level}|${tier}|${original.uuid}`;
  const hit = materials.get(key);
  if (hit) return hit;
  const look = BACKPACK_SKINS[skin].look!;
  const L = LEVEL_LOOK[level];
  const f = files(look, tier);
  const noise = texture(`${DIR}bp-noise${tier === "low" ? "-low" : ""}.webp`, false);
  const stars =
    look === "galaxy" && tier !== "low" ? texture(STARS, false) : { value: placeholder };
  const relief = look === "molten" && tier !== "low";
  const material = new THREE.MeshStandardMaterial({
    name: `BackpackSkin:${skin}:${level}:${tier}`,
    map: original.map,
    normalMap: original.normalMap,
    normalScale: original.normalScale.clone(),
    aoMap: original.aoMap,
    roughness: 1,
    metalness: 1,
  });
  const packToMesh = new THREE.Matrix3().setFromMatrix4(toPack).invert();
  const uniforms = {
    bpTime: clock,
    bpTexA: f.a ? texture(f.a, f.srgbA) : { value: placeholder },
    bpTexN: f.n ? texture(f.n, false) : { value: placeholder },
    bpNoise: noise,
    bpStars: stars,
    bpScale: { value: L.scale[look] },
    bpPanel: { value: panel },
    bpHardware: { value: L.hardware },
    bpMeanLum: { value: MEAN_LUM[level] },
    bpTrimAll: { value: L.trim?.includes(original.name) ? 1 : 0 },
    bpCentre: { value: new THREE.Vector3(...L.centre) },
    bpPlanet: { value: new THREE.Vector3(...L.planet) },
    bpToPack: { value: toPack },
    bpPackToMesh: { value: packToMesh },
  };
  const defines = {
    BP_LOOK: LOOK_CODE[look],
    BP_TRI: tier === "low" ? 0 : 1,
    BP_LAYERS: tier === "high" ? 2 : 1,
    BP_STARS: tier === "high" ? 2 : tier === "medium" ? 1 : 0,
    BP_RELIEF: relief ? 1 : 0,
    BP_EMIT_GAIN: "1.0",
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.defines = { ...shader.defines, ...defines };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform mat4 bpToPack;
uniform mat3 bpPackToMesh;
varying vec3 bpP;
varying vec3 bpN;
varying vec3 bpAx;
varying vec3 bpAy;
varying vec3 bpAz;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
bpP = ( bpToPack * vec4( position, 1.0 ) ).xyz;
bpN = normalize( mat3( bpToPack ) * normal );
// The pack's axes in view space (for the skin's relief and the galaxy's depth).
bpAx = normalize( normalMatrix * ( bpPackToMesh * vec3( 1.0, 0.0, 0.0 ) ) );
bpAy = normalize( normalMatrix * ( bpPackToMesh * vec3( 0.0, 1.0, 0.0 ) ) );
bpAz = normalize( normalMatrix * ( bpPackToMesh * vec3( 0.0, 0.0, 1.0 ) ) );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${HEADER}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n${SURFACE}`)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>\n\troughnessFactor = bpRough;`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>\n\tmetalnessFactor = bpMetal;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
	normal = normalize( normal + bpAx * bpRelief.x + bpAy * bpRelief.y + bpAz * bpRelief.z );`,
      )
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${EMIT}`);
  };
  if (debugView)
    material.onBeforeCompile = (
      (inner) => (shader: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
        inner(shader, r);
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          `#include <dithering_fragment>\ngl_FragColor = vec4(${debugView}, 1.0);`,
        );
      }
    )(material.onBeforeCompile);
  material.customProgramCacheKey = () =>
    `${debugView}backpack-skin-${defines.BP_LOOK}-${defines.BP_TRI}-${defines.BP_LAYERS}-${defines.BP_STARS}-${defines.BP_RELIEF}`;
  materials.set(key, material);
  return material;
}

/** Captures only (backpack-check): draw one shader value instead of the lit colour. */
let debugView = "";
export const setBackpackSkinDebugView = (glsl: string) => {
  debugView = glsl;
  materials.clear();
};

// ---------------------------------------------------------------- applying

/** Each skin material's pack material (the model's own), to go back to it. */
const originalOf = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
/** What each pack (holder) wears now; a clone of a skinned pack starts from its meshes. */
const wearing = new WeakMap<THREE.Object3D, string>();

/**
 * Draw a worn backpack (a fitted holder from character-gear.ts, or a gear.glb "backpack-N" clone)
 * in a skin, or back in its own look for the default / an unknown skin. Cheap when unchanged.
 * Works from the meshes' materials themselves (a pack cloned from a skinned one is put right).
 */
export function applyBackpackSkin(
  pack: THREE.Object3D,
  level: 1 | 2 | 3,
  skin: BackpackSkinId,
  tier: PackSkinTier = backpackSkinTier(),
  /** The shader warm-up: the programs are built, nothing is downloaded. */
  warm = false,
) {
  const look = BACKPACK_SKINS[skin]?.look ?? null;
  const key = look ? `${skin}|${level}|${tier}${debugView}` : "default";
  if (wearing.get(pack) === key) return;
  wearing.set(pack, key);
  let root: THREE.Object3D | null = null;
  pack.traverse((o) => {
    if (!root && o.userData["fit"]) root = o;
  });
  const fitRoot = root as THREE.Object3D | null;
  if (!fitRoot) return;
  const fit = fitRoot.userData["fit"] as { min: number[]; max: number[]; panel?: number };
  const h = fit.max[1]! - fit.min[1]!;
  const panel = ((fit.panel ?? fit.min[2]! + 0.03) - (fit.min[2]! + fit.max[2]!) / 2) / h;
  fitRoot.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const original = originalOf.get(o.material) ?? o.material;
    if (!(original instanceof THREE.MeshStandardMaterial)) return;
    if (!look) {
      o.material = original;
      return;
    }
    const m = skinMaterial(skin, level, tier, original, packMatrix(o, fitRoot), panel);
    if (!warm) void preloadBackpackSkin(skin, tier);
    originalOf.set(m, original);
    o.material = m;
  });
}
