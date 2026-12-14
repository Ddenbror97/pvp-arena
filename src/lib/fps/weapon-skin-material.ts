import * as THREE from "three";
import { fetchFpsAsset } from "./asset-cache";
import { detectBrTier } from "./br/quality-tier";
import {
  SKIN_MODEL_FILES,
  WEAPON_SKINS,
  type SkinnableGun,
  type WeaponSkin,
  type WeaponSkinId,
} from "./weapon-skins";

/**
 * Weapon skins at run time (2026-12-01): put a baked skin on an already loaded gun model.
 *
 * The gun keeps its meshes, bones, clips and sockets. Each skinned mesh is drawn with a second
 * geometry that shares every buffer of the original and adds one attribute, `uv2` (the skin
 * atlas, from the gun file's UV sidecar). The M4's carry handle has no usable UVs of its own, so
 * its skin geometry is the unindexed copy of it (a few hundred triangles). Nothing is
 * downloaded until somebody in the match carries a skin; then only that skin's textures for this
 * machine's tier.
 *
 * Tiers (no extra passes, no lights, nothing that needs bloom):
 *  - high (standard GPUs): 2048 textures, normal map, two drifting parallax star layers (galaxy)
 *  - medium (balanced): 1024 textures, normal map, one star layer
 *  - low (low tier, Intel UHD): 512 textures, normal map, no star layers
 *  - world (other players' guns, the lighter third-person rifles): 512, no normal map, no stars
 *
 * Animation runs on the clock (one shared time uniform, read when a frame is drawn), so it is
 * the same speed at any frame rate and costs nothing per frame on the CPU.
 */
export type SkinTier = "high" | "medium" | "low" | "world";
/** Battle royale attachments that take the skin of the gun they are fitted to. */
export const ATTACHMENT_SKIN_PARTS = ["silencer", "scope-4x", "scope-6x", "scope-15x"] as const;
export type AttachmentSkinPart = (typeof ATTACHMENT_SKIN_PARTS)[number];
export type SkinModel = "firstPerson" | "world";

const DIR = "/fps/models/weapon-skins/";
/** Loop of the shared clock: every animation period divides it, so it never jumps. */
const CLOCK_LOOP_S = 600;
const RAINBOW_PERIOD_S = 6;
/** Rainbow bands along the gun (the mask's flow phase runs 0..1 muzzle to butt). */
const RAINBOW_CYCLES = 1.5;

/** Seconds on a loop of CLOCK_LOOP_S; read by three each time a skinned gun is drawn. */
const clock = {
  get value() {
    return (
      ((typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000) % CLOCK_LOOP_S
    );
  },
};

export function weaponSkinTier(model: SkinModel): SkinTier {
  if (model === "world") return "world";
  const tier = detectBrTier().tier;
  return tier === "standard" ? "high" : tier === "balanced" ? "medium" : "low";
}

// ---------------------------------------------------------------- files

type UvEntry = { corner: boolean; uv: Uint16Array };
type UvFile = Map<string, UvEntry>;
const uvFiles = new Map<string, Promise<UvFile>>();

/** Parse a `.skinuv.bin` sidecar (art/blender/weapon-skins/repack.py write_sidecar). */
export function parseSkinUv(data: ArrayBuffer): UvFile {
  const view = new DataView(data);
  const magic = String.fromCharCode(...new Uint8Array(data, 0, 4));
  if (magic !== "WSUV" || view.getUint32(4, true) !== 1)
    throw new Error("weapon skin: bad UV file");
  const count = view.getUint32(8, true);
  const out: UvFile = new Map();
  let at = 12;
  const text = new TextDecoder();
  for (let i = 0; i < count; i++) {
    const len = view.getUint16(at, true);
    const name = text.decode(new Uint8Array(data, at + 2, len));
    at += 2 + len;
    const corner = view.getUint8(at) === 1;
    const n = view.getUint32(at + 1, true);
    at += 5;
    // Copy: the pairs are not 2-byte aligned in the file.
    const uv = new Uint16Array(n * 2);
    new Uint8Array(uv.buffer).set(new Uint8Array(data, at, n * 4));
    at += n * 4;
    out.set(name, { corner, uv });
  }
  return out;
}

function uvFile(stem: string): Promise<UvFile> {
  let p = uvFiles.get(stem);
  if (!p) {
    p = fetchFpsAsset(`${DIR}${stem}.skinuv.bin`)
      .then((r) => {
        if (!r.ok) throw new Error(`weapon skin: ${stem} UVs ${r.status}`);
        return r.arrayBuffer();
      })
      .then(parseSkinUv);
    p.catch(() => uvFiles.delete(stem));
    uvFiles.set(stem, p);
  }
  return p;
}

type SkinTextures = { color: THREE.Texture; nrm: THREE.Texture; mask: THREE.Texture };
const textureSets = new Map<string, Promise<SkinTextures>>();
let starsTexture: Promise<THREE.Texture> | null = null;
const ownedTextures = new Set<THREE.Texture>();

async function loadTexture(url: string, srgb: boolean): Promise<THREE.Texture> {
  const response = await fetchFpsAsset(url);
  if (!response.ok) throw new Error(`weapon skin: ${url} ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    imageOrientation: "none",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.channel = 2;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  ownedTextures.add(texture);
  return texture;
}

function textures(skin: WeaponSkin, tier: SkinTier, part?: AttachmentSkinPart) {
  // Attachments: one 1024 set for first person on standard and balanced, 512 for the rest.
  const key = part
    ? `${skin.textures}-att-${part}-${tier === "high" || tier === "medium" ? "high" : "low"}`
    : `${skin.textures}-${tier}`;
  let p = textureSets.get(key);
  if (!p) {
    const base = `${DIR}${key}`;
    p = Promise.all([
      loadTexture(`${base}-color.webp`, true),
      loadTexture(`${base}-nrm.webp`, false),
      loadTexture(`${base}-mask.webp`, false),
    ]).then(([color, nrm, mask]) => ({ color, nrm, mask }));
    p.catch(() => textureSets.delete(key));
    textureSets.set(key, p);
  }
  return p as Promise<SkinTextures>;
}

function stars(): Promise<THREE.Texture> {
  if (!starsTexture) {
    starsTexture = loadTexture(`${DIR}stars.webp`, false).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.channel = 0;
      return t;
    });
    starsTexture.catch(() => (starsTexture = null));
  }
  return starsTexture;
}

/** Start downloading a skin for a model before it is needed (e.g. at match start). */
export function preloadWeaponSkin(id: WeaponSkinId, model: SkinModel) {
  const skin = WEAPON_SKINS[id];
  const tier = weaponSkinTier(model);
  void textures(skin, tier).catch(() => {});
  void uvFile(SKIN_MODEL_FILES[skin.gun][model]).catch(() => {});
  if (starry(skin) && (tier === "high" || tier === "medium")) void stars().catch(() => {});
}

// ---------------------------------------------------------------- material

/** Per-gun reaction (kill, reload, inspect), shown only on the holder's own first-person gun. */
export type SkinReaction = "kill" | "reload" | "inspect";
type Boost = { at: number; kind: SkinReaction | null };

function boostUniform(state: Boost) {
  return {
    get value() {
      if (!state.kind) return 0;
      const t = (performance.now() - state.at) / 1000;
      const length = state.kind === "kill" ? 0.9 : state.kind === "reload" ? 0.7 : 1.6;
      if (t < 0 || t > length) return 0;
      // a quick rise, a smooth fall
      return Math.min(1, t / 0.08) * (1 - t / length) ** 2;
    },
  };
}

const HUE = /* glsl */ `
vec3 wsHue(float h) {
  vec3 k = fract(vec3(0.0, 2.0 / 3.0, 1.0 / 3.0) + h);
  return clamp(abs(k * 6.0 - 3.0) - 1.0, 0.0, 1.0);
}`;

const LOOK_CODE = { rainbow: 0, galaxy: 1, iridescent: 2, crystal: 3, gilded: 4 } as const;
/** Looks with depth stars under the coat (mask R). */
const starry = (skin: WeaponSkin) => skin.look === "galaxy" || skin.look === "gilded";

function makeMaterial(
  skin: WeaponSkin,
  tier: SkinTier,
  set: SkinTextures,
  starTex: THREE.Texture | null,
  boost: Boost,
) {
  const normal = tier !== "world";
  const material = new THREE.MeshStandardMaterial({
    name: `WeaponSkin:${skin.id}:${tier}`,
    map: set.color,
    normalMap: normal ? set.nrm : null,
    roughness: 1,
    metalness: 1,
  });
  const look = LOOK_CODE[skin.look];
  const layers = starry(skin) && starTex ? (tier === "high" ? 2 : tier === "medium" ? 1 : 0) : 0;
  const palette = (
    skin.palette ?? [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 1],
    ]
  ).map((c) => new THREE.Vector3(...c));
  const uniforms = {
    wsMask: { value: set.mask },
    wsPacked: { value: set.nrm },
    wsStars: { value: starTex },
    wsPal: { value: palette },
    wsTime: clock,
    wsBoost: boostUniform(boost),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.defines = { ...shader.defines, WS_LOOK: look, WS_STAR_LAYERS: layers };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform sampler2D wsMask;
uniform sampler2D wsPacked;
uniform sampler2D wsStars;
uniform vec3 wsPal[4];
uniform float wsTime;
uniform float wsBoost;
${HUE}
vec3 wsPalette(float f) {
  float x = fract(f) * 4.0;
  int i = int(floor(x));
  return mix(wsPal[i], wsPal[(i + 1) % 4], smoothstep(0.0, 1.0, fract(x)));
}`,
      )
      // Normal map: RG only (B and A carry roughness and metalness).
      .replace(
        "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
        `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `vec4 wsPack = texture2D( wsPacked, vMapUv );
#if WS_LOOK < 2 || WS_LOOK == 4
float roughnessFactor = max( roughness * wsPack.b, 0.32 );
#else
float roughnessFactor = roughness * wsPack.b;
#endif`,
      )
      // Painted looks (rainbow, galaxy): a soft clear coat (15 % of the usual reflectance, also
      // at grazing angles) so the sky and the sun do not wash the paint out to silver. The
      // chrome looks keep their full reflections.
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
#if WS_LOOK < 2 || WS_LOOK == 4
	material.specularColor *= 0.15;
	material.specularF90 = 0.15;
#else
	// coloured chrome: grazing reflections stay tinted instead of turning white
	material.specularF90 = 0.2;
#endif`,
      )
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * wsPack.a;")
      .replace(
        "#include <emissivemap_fragment>",
        `vec3 wsM = texture2D( wsMask, vMapUv ).rgb;
#if WS_LOOK == 1
	// self-lit nebula / marble and stars (the colour map), violet accents, a pulse on reactions
	totalEmissiveRadiance = diffuseColor.rgb * wsM.g * ( 2.8 + 1.6 * wsBoost )
		+ vec3( 0.55, 0.15, 1.0 ) * wsM.b * 1.6;
	#if WS_STAR_LAYERS > 0
	{
		// depth: star layers under the clear coat, offset by the view direction (tangent space)
		vec3 wsV = normalize( vViewPosition ) * tbn;
		vec2 wsPar = wsV.xy / max( wsV.z, 0.35 );
		vec2 wsBase = vMapUv * 18.0;
		float wsS = texture2D( wsStars, wsBase - wsPar * 0.05 + vec2( wsTime * ( 2.0 / ${CLOCK_LOOP_S}.0 ), 0.0 ) ).g;
		#if WS_STAR_LAYERS > 1
		wsS += 0.7 * texture2D( wsStars, wsBase * 1.7 - wsPar * 0.2 + vec2( 0.0, wsTime * ( 3.0 / ${CLOCK_LOOP_S}.0 ) ) ).b;
		#endif
		totalEmissiveRadiance += vec3( 0.8, 0.85, 1.0 ) * wsS * wsM.r * 0.9;
	}
	#endif
#elif WS_LOOK == 2
	// iridescent chrome: a thin-film sheen from the view angle and the baked swirl, drifting
	// slowly; glowing swirls where mask B says (the Desert Eagle's grip)
	{
		// Coloured chrome as in the references: deep saturated colour with dark reflections and
		// bright highlights. The maps' lighting alone is too even to read as chrome, so the
		// finish carries its own studio: a soft-box overhead, a strip light to the side, dark
		// everywhere else, mirrored off the surface (view space, so it follows the gun).
		vec3 wsV = normalize( vViewPosition );
		// (some gun files carry normals facing inward on parts: face them toward the eye)
		vec3 wsN = faceforward( normal, -wsV, normal );
		float wsNdv = saturate( dot( wsN, wsV ) );
		vec3 wsR = reflect( -wsV, wsN );
		float wsF = wsM.g + ( 1.0 - wsNdv ) * 0.1 + 0.03 * sin( wsTime * 0.4 ) + wsBoost * 0.3;
		vec3 wsFilm = wsPalette( wsF );
		vec3 wsTint = wsFilm * wsFilm * wsFilm;
		float wsStudio = 0.03
			+ 0.9 * smoothstep( 0.55, 0.95, wsR.y )
			+ 0.25 * smoothstep( -0.2, 0.5, wsR.y )
			+ 0.6 * smoothstep( 0.75, 0.98, abs( wsR.x ) )
			+ 0.3 * pow( 1.0 - wsNdv, 4.0 );
		float wsHot = smoothstep( 0.95, 0.995, wsR.y ) + smoothstep( 0.96, 0.998, abs( wsR.x ) ) * 0.6;
		// the scene's own light only lightly (it would grey the colour)
		diffuseColor.rgb = mix( diffuseColor.rgb, wsTint * 0.15, wsM.r );
		totalEmissiveRadiance = ( wsTint * wsStudio * 1.1 + mix( wsTint, vec3( 1.0 ), 0.5 ) * wsHot * 0.6 ) * wsM.r
			+ wsTint * wsM.b * ( 1.0 + 1.4 * wsBoost );
		totalEmissiveRadiance *= 1.0 + wsBoost * 0.6;
	}
#elif WS_LOOK == 4
	// gilded galaxy (Hunting Rifle Astral Gilt): the self-lit galaxy and depth stars of look 1,
	// and polished gold where mask B says. The painted coat would dull gold to khaki, so the
	// gold carries its own studio reflections (as the chrome looks), tinted by its baked colour.
	{
		vec3 wsGold = diffuseColor.rgb;
		totalEmissiveRadiance = diffuseColor.rgb * wsM.g * ( 2.8 + 1.6 * wsBoost );
		#if WS_STAR_LAYERS > 0
		{
			vec3 wsV = normalize( vViewPosition ) * tbn;
			vec2 wsPar = wsV.xy / max( wsV.z, 0.35 );
			vec2 wsBase = vMapUv * 18.0;
			float wsS = texture2D( wsStars, wsBase - wsPar * 0.05 + vec2( wsTime * ( 2.0 / ${CLOCK_LOOP_S}.0 ), 0.0 ) ).g;
			#if WS_STAR_LAYERS > 1
			wsS += 0.7 * texture2D( wsStars, wsBase * 1.7 - wsPar * 0.2 + vec2( 0.0, wsTime * ( 3.0 / ${CLOCK_LOOP_S}.0 ) ) ).b;
			#endif
			totalEmissiveRadiance += vec3( 0.8, 0.85, 1.0 ) * wsS * wsM.r * 0.9;
		}
		#endif
		vec3 wsE = normalize( vViewPosition );
		vec3 wsN = faceforward( normal, -wsE, normal );
		float wsNdv = saturate( dot( wsN, wsE ) );
		vec3 wsR = reflect( -wsE, wsN );
		float wsStudio = 0.3
			+ 0.9 * smoothstep( 0.45, 0.95, wsR.y )
			+ 0.35 * smoothstep( -0.3, 0.4, wsR.y )
			+ 0.6 * smoothstep( 0.7, 0.98, abs( wsR.x ) )
			+ 0.4 * pow( 1.0 - wsNdv, 3.0 );
		float wsHot = smoothstep( 0.93, 0.995, wsR.y ) + smoothstep( 0.95, 0.998, abs( wsR.x ) ) * 0.6;
		diffuseColor.rgb = mix( diffuseColor.rgb, wsGold * 0.3, wsM.b );
		totalEmissiveRadiance += ( wsGold * wsGold * 1.7 * wsStudio
			+ vec3( 1.0, 0.86, 0.55 ) * wsHot * 0.55 ) * wsM.b * ( 1.0 + 0.5 * wsBoost );
	}
#elif WS_LOOK == 3
	// crystal inlays: each crystal its own shade of the palette, shimmering slowly
	{
		vec3 wsGem = wsPalette( wsM.g + wsTime / 20.0 );
		totalEmissiveRadiance = wsGem * wsGem * pow( wsM.r, 1.3 ) * ( 1.6 + 1.6 * wsBoost );
	}
#else
	// rainbow: the flow phase becomes a hue moving down the gun; reload speeds the flow up,
	// a kill and inspect brighten it
	float wsH = fract( wsM.g * ${RAINBOW_CYCLES.toFixed(2)} - wsTime / ${RAINBOW_PERIOD_S.toFixed(1)} - wsBoost * 0.35 );
	totalEmissiveRadiance = wsHue( wsH ) * pow( wsM.r, 1.8 ) * ( 2.2 + 1.6 * wsBoost ) + vec3( wsM.b ) * 1.2;
#endif`,
      );
  };
  if (debugView)
    material.onBeforeCompile = (
      (inner) => (shader: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
        inner(shader, r);
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          `#include <dithering_fragment>
gl_FragColor = vec4(${debugView}, 1.0);`,
        );
      }
    )(material.onBeforeCompile);
  material.customProgramCacheKey = () =>
    `weapon-skin-${look}-${normal ? 1 : 0}-${layers}${debugView ? `-${debugView}` : ""}`;
  return material;
}

/** Captures only (render_check): draw one shader value instead of the lit colour. */
let debugView = "";
export const setWeaponSkinDebugView = (glsl: string) => void (debugView = glsl);

// ---------------------------------------------------------------- geometry

const skinGeometries = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
/** Every skin geometry made, so a renderer that ends can hand them back (releaseWeaponSkins). */
const madeGeometries = new Set<THREE.BufferGeometry>();

/** The original geometry plus `uv2` (shared buffers), or null if the sidecar does not fit it. */
export function skinGeometry(source: THREE.BufferGeometry, entry: UvEntry, key: string) {
  let byKey = skinGeometries.get(source);
  const cached = byKey?.get(key);
  if (cached) return cached;
  let out: THREE.BufferGeometry;
  if (entry.corner) {
    out = (source.index ? source.toNonIndexed() : source.clone()).deleteAttribute("tangent");
    if (out.getAttribute("position").count * 2 !== entry.uv.length) return null;
  } else {
    if (source.getAttribute("position").count * 2 !== entry.uv.length) return null;
    out = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes))
      if (name !== "tangent") out.setAttribute(name, attribute);
    out.setIndex(source.index);
    for (const g of source.groups) out.addGroup(g.start, g.count, g.materialIndex);
    out.boundingBox = source.boundingBox;
    out.boundingSphere = source.boundingSphere;
    out.name = source.name;
  }
  out.setAttribute("uv2", new THREE.BufferAttribute(entry.uv, 2, true));
  if (!byKey) skinGeometries.set(source, (byKey = new Map()));
  byKey.set(key, out);
  madeGeometries.add(out);
  return out;
}

// ---------------------------------------------------------------- applying

type Saved = {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  visible: boolean;
  /** The skin hid this mesh (skin.hides). */
  hidden: boolean;
};
type Applied = {
  token: number;
  skin: WeaponSkinId | null;
  saved: Saved[];
  tip?: { node: THREE.Object3D; position: THREE.Vector3 };
  boost: Boost;
  material?: THREE.Material;
};
const APPLIED = "weaponSkin";
let tokens = 0;
const sharedMaterials = new Map<string, Promise<THREE.Material>>();

export type ApplyOptions = {
  model: SkinModel;
  /**
   * A battle royale attachment fitted to the skinned gun (its own atlas: att-<part>), not the
   * gun itself.
   */
  part?: AttachmentSkinPart;
  /**
   * Battle royale: the attachment fitter decides whether the M4's suppressor shows (it only
   * does with the Silencer fitted), so the skin leaves its visibility alone.
   */
  attachments?: boolean;
  /** The holder's own first-person gun: its own material, so reactions light only this gun. */
  own?: boolean;
  /** Tests and captures: a fixed tier instead of this machine's. */
  tier?: SkinTier;
};

function restore(root: THREE.Object3D, state: Applied) {
  for (const s of state.saved) {
    s.mesh.geometry = s.geometry;
    s.mesh.material = s.material;
    // Only what the skin hid: the BR attachment fitter owns the M4 suppressor's visibility.
    if (s.hidden) s.mesh.visible = s.visible;
  }
  state.saved = [];
  if (state.tip) state.tip.node.position.copy(state.tip.position);
  delete state.tip;
  state.material?.dispose();
  delete state.material;
  state.skin = null;
  root.userData[APPLIED] = state;
}

/**
 * Readies a skinned gun before the skin is put on (skin-pipeline.ts sets it for a match): its
 * `textures` sent to the GPU one a frame, then its shader compiled. A weapon skin's shader is
 * large: compiled on the frame the skin first appeared, it froze that frame for 200–400 ms on
 * Intel UHD (1v1 match start, cosmetics audit 2026-12-05); and its three pictures (2048 across
 * on the high tier) were all sent on that one frame too (battle royale first pickup, owner
 * 2026-12-14). `model`: the first-person guns are drawn in their own scene, with its own lights.
 */
type SkinCompiler = (
  object: THREE.Object3D,
  model: SkinModel,
  textures: readonly THREE.Texture[],
) => Promise<void>;
let compiler: SkinCompiler | null = null;
/** Set it (`only`: clear it only if it is still that one, a later match's being kept). */
export function setWeaponSkinCompiler(fn: SkinCompiler | null, only?: SkinCompiler) {
  if (only && compiler !== only) return;
  compiler = fn;
}

/**
 * Put a skin on a loaded gun (`root`: the gun model's root, as the loaders return it), or take
 * it off (`id` null). Resolves when drawn; a later call for the same root wins. A skin for a
 * different gun, a missing file or a model that does not match its UV file leaves the gun as it
 * is (never half-skinned).
 */
let weaponSkinsInFlight = 0;
/** Weapon skins being put on now (see skin-pipeline.ts, settled). */
export const weaponSkinsBusy = () => weaponSkinsInFlight > 0;
export async function applyWeaponSkin(
  root: THREE.Object3D,
  gun: SkinnableGun,
  id: WeaponSkinId | null,
  options: ApplyOptions,
): Promise<boolean> {
  weaponSkinsInFlight++;
  try {
    return await putOn(root, gun, id, options);
  } finally {
    weaponSkinsInFlight--;
  }
}
/** What putting a skin on a gun takes: its material and each mesh's skin geometry. */
type Fitting = {
  material: THREE.Material;
  plan: { mesh: THREE.Mesh; geometry: THREE.BufferGeometry }[];
  pictures: THREE.Texture[];
};

/**
 * The skin's material and geometry for the meshes under `root` (its files downloaded), or null
 * when they cannot be had (a missing file, a model that does not match its UV file). `boost`:
 * the holder's own gun's reactions (options.own: a material of its own).
 */
async function fitting(
  root: THREE.Object3D,
  skin: WeaponSkin,
  options: ApplyOptions,
  boost: Boost,
): Promise<Fitting | null> {
  const tier = options.tier ?? weaponSkinTier(options.model);
  const uvStem = options.part ? `att-${options.part}` : SKIN_MODEL_FILES[skin.gun][options.model];
  let material: THREE.Material, uvs: UvFile, pictures: THREE.Texture[];
  try {
    const wantStars = starry(skin) && (tier === "high" || tier === "medium");
    const [set, file, starTex] = await Promise.all([
      textures(skin, tier, options.part),
      uvFile(uvStem),
      wantStars ? stars() : Promise.resolve(null),
    ]);
    uvs = file;
    // (The normal map's picture is read for roughness and metalness on every tier.)
    pictures = [set.color, set.nrm, set.mask, ...(starTex ? [starTex] : [])];
    if (options.own) material = makeMaterial(skin, tier, set, starTex, boost);
    else {
      const key = `${skin.id}-${tier}${options.part ? `-${options.part}` : ""}`;
      let p = sharedMaterials.get(key);
      if (!p)
        sharedMaterials.set(
          key,
          (p = Promise.resolve(makeMaterial(skin, tier, set, starTex, { at: 0, kind: null }))),
        );
      material = await p;
    }
  } catch (error) {
    console.warn("[weapon-skin]", skin.id, error);
    return null;
  }
  // Match every mesh first: a model that does not fit its UV file is left untouched.
  const plan: Fitting["plan"] = [];
  let mismatch = false;
  const state = root.userData[APPLIED] as Applied | undefined;
  const originals = new Map((state?.saved ?? []).map((s) => [s.mesh, s]));
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const entry = uvs.get(mesh.name);
    if (!entry) return;
    const source = originals.get(mesh)?.geometry ?? mesh.geometry;
    const geometry = skinGeometry(source, entry, uvStem);
    if (!geometry) mismatch = true;
    else plan.push({ mesh, geometry });
  });
  if (mismatch || plan.length === 0) {
    console.warn("[weapon-skin]", skin.id, "model does not match its UV file");
    if (options.own) material.dispose();
    return null;
  }
  return { material, plan, pictures };
}

/**
 * A mesh for the compile that draws like `mesh` would in the skin (skinned or not, same layers),
 * made new rather than cloned: Object3D.clone copies userData through JSON, and a gun's userData
 * can hold pictures, each then encoded to a data URL. That froze the main thread 1.1 to 1.3 s
 * on the battle royale's skinned M4 the moment its skin was put on (skin-pickup-lab.mjs
 * profile, 2026-12-14).
 */
function standIn(mesh: THREE.Mesh, geometry: THREE.BufferGeometry, material: THREE.Material) {
  const skinned = mesh as THREE.SkinnedMesh;
  let out: THREE.Mesh;
  if (skinned.isSkinnedMesh) {
    const s = new THREE.SkinnedMesh(geometry, material);
    s.bind(skinned.skeleton, skinned.bindMatrix);
    s.bindMode = skinned.bindMode;
    out = s;
  } else out = new THREE.Mesh(geometry, material);
  out.layers.mask = mesh.layers.mask;
  out.morphTargetInfluences = mesh.morphTargetInfluences;
  out.morphTargetDictionary = mesh.morphTargetDictionary;
  out.matrixWorld.copy(mesh.matrixWorld);
  out.matrixAutoUpdate = false;
  return out;
}

/** Its pictures sent and its shader compiled (the match's compiler) before it is drawn. */
async function ready(fit: Fitting, model: SkinModel) {
  if (!compiler) return;
  const probe = new THREE.Group();
  for (const { mesh, geometry } of fit.plan) probe.add(standIn(mesh, geometry, fit.material));
  await compiler(probe, model, fit.pictures).catch(() => {});
}

/**
 * Materials kept from prepareWeaponSkin: a program that no material uses any more is deleted
 * by three, so the one readied ahead stays alive (for the holder's own guns, which each get a
 * material of their own) until the match ends (releaseWeaponSkins).
 */
const prepared = new Map<string, Promise<boolean>>();
const preparedMaterials: THREE.Material[] = [];

/**
 * Ready a skin for a gun before it is put on (battle royale: a skinned gun, or one of a kind you
 * own a skin for, lying near you): its files downloaded, its pictures sent to the GPU one a
 * frame and its shader compiled, so the frame it first shows in has nothing left to do. Takes
 * the same options as applyWeaponSkin and changes nothing on `root`. Once per skin, model, tier,
 * attachment and kind of root (resolves true once ready).
 */
export function prepareWeaponSkin(
  root: THREE.Object3D,
  gun: SkinnableGun,
  id: WeaponSkinId,
  options: ApplyOptions,
): Promise<boolean> {
  const skin = WEAPON_SKINS[id];
  if (skin.gun !== gun || !compiler) return Promise.resolve(false);
  const tier = options.tier ?? weaponSkinTier(options.model);
  const key = `${id}:${options.model}:${tier}:${options.part ?? ""}:${options.own ? 1 : 0}:${root.name}`;
  let p = prepared.get(key);
  if (!p) {
    weaponSkinsInFlight++;
    p = fitting(root, skin, options, { at: 0, kind: null })
      .then(async (fit) => {
        if (!fit) return false;
        await ready(fit, options.model);
        if (options.own) preparedMaterials.push(fit.material);
        return true;
      })
      .finally(() => weaponSkinsInFlight--);
    // (Failed: asked again next time.)
    void p.then((ok) => ok || prepared.delete(key));
    prepared.set(key, p);
  }
  return p;
}

async function putOn(
  root: THREE.Object3D,
  gun: SkinnableGun,
  id: WeaponSkinId | null,
  options: ApplyOptions,
): Promise<boolean> {
  const state: Applied = (root.userData[APPLIED] as Applied | undefined) ?? {
    token: 0,
    skin: null,
    saved: [],
    boost: { at: 0, kind: null },
  };
  root.userData[APPLIED] = state;
  const token = (state.token = ++tokens);
  if (state.skin === id && id !== null) return true;
  const skin = id ? WEAPON_SKINS[id] : null;
  if (!skin || skin.gun !== gun) {
    restore(root, state);
    return id === null;
  }
  const fit = await fitting(root, skin, options, state.boost);
  if (!fit) return false;
  const { material, plan } = fit;
  if (state.token !== token) {
    if (options.own) material.dispose();
    return false;
  }
  if (compiler) {
    // Its pictures sent and its shader compiled (in parallel where the browser can) before
    // the skin is drawn.
    await ready(fit, options.model);
    if (state.token !== token) {
      if (options.own) material.dispose();
      return false;
    }
  }
  restore(root, state);
  state.skin = skin.id;
  if (options.own) state.material = material;
  for (const { mesh, geometry } of plan) {
    state.saved.push({
      mesh,
      geometry: mesh.geometry,
      material: mesh.material,
      visible: mesh.visible,
      hidden: !options.attachments && skin.hides.includes(mesh.name),
    });
    mesh.geometry = geometry;
    mesh.material = material;
    if (!options.attachments && skin.hides.includes(mesh.name)) mesh.visible = false;
  }
  if (!options.attachments && skin.hides.length) moveMuzzleTip(root, state);
  return true;
}

/**
 * With the M4's built-in suppressor taken off (1v1, Bomb), the muzzle flash marker moves from
 * the can's front to the barrel's end (where the can was screwed on). Same flash, same size.
 */
function moveMuzzleTip(root: THREE.Object3D, state: Applied) {
  const tip = root.getObjectByName("MuzzleDeviceTip");
  const can = root.getObjectByName("SuppressorGeometry");
  if (!tip?.parent || !can) return;
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(can);
  const inverse = new THREE.Matrix4().copy(tip.parent.matrixWorld).invert();
  const a = new THREE.Vector3(0, 0, box.min.z).applyMatrix4(inverse);
  const b = new THREE.Vector3(0, 0, box.max.z).applyMatrix4(inverse);
  // world-space z is only a guide: take the can end further from the tip along the bore
  const tipLocal = tip.position;
  const rear = Math.abs(a.z - tipLocal.z) > Math.abs(b.z - tipLocal.z) ? a.z : b.z;
  state.tip = { node: tip, position: tip.position.clone() };
  tip.position.z = rear;
}

/** Light the holder's own skinned gun for a moment (existing kill / reload / inspect events). */
export function pulseWeaponSkin(root: THREE.Object3D | null | undefined, kind: SkinReaction) {
  const state = root?.userData[APPLIED] as Applied | undefined;
  if (!state?.skin) return;
  state.boost.at = performance.now();
  state.boost.kind = kind;
}

/** Hand the page-wide skin textures and materials back (shared-release.ts) when a renderer ends. */
export function releaseWeaponSkins() {
  for (const texture of ownedTextures) texture.dispose();
  // (Shared buffers are uploaded again by whichever renderer draws them next.)
  for (const geometry of madeGeometries) geometry.dispose();
  for (const p of sharedMaterials.values()) void p.then((m) => m.dispose());
  for (const m of preparedMaterials.splice(0)) m.dispose();
  prepared.clear();
}

/**
 * Tests and harnesses: for each viewmodel (with `skinGun`), the skin it wants and how many of its
 * meshes are drawn in a skin material now. Walks the scene graph; never called per frame.
 */
export function weaponSkinDiagnostics(views: Record<string, unknown>) {
  const out: Record<string, { wanted: string | null; drawn: number }> = {};
  for (const [key, v] of Object.entries(views)) {
    const view = v as {
      skinGun?: string | null;
      weaponSkin?: string | null;
      root?: THREE.Object3D;
    };
    if (!view?.skinGun || !view.root) continue;
    let drawn = 0;
    view.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o as THREE.Mesh).isMesh && !Array.isArray(m) && m?.name.startsWith("WeaponSkin:"))
        drawn++;
    });
    out[key] = { wanted: view.weaponSkin ?? null, drawn };
  }
  return out;
}
