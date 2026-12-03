import * as THREE from "three";
import { CHARACTER_SKINS, parseSkinId, type CharacterSkinId } from "./character-skins";

/**
 * Your own character skin in first person (owner, 2026-12-01: "the player must see the equipped
 * cosmetic in first person"): the gloves and the sleeves of every first-person gun take the
 * skin's colours. Only materials change: the hands, fingers, sleeves, grips, offsets and
 * animation are the guns' own (authored-viewmodel.ts registers each first-person arm pair here).
 *
 * The base textures are recoloured once per texture and colour (a canvas pass that keeps the
 * fabric's light and dark: seams, knuckle pads, folds), then shared by every viewmodel; nothing
 * is made per frame or per gun.
 */
type Arms = {
  gloves: THREE.MeshStandardMaterial;
  sleeves: THREE.Mesh[];
  forearms: THREE.Mesh[];
  watches: THREE.Mesh[];
};
const registered = new Set<Arms>();
const glovesBase = new WeakMap<
  THREE.MeshStandardMaterial,
  { map: THREE.Texture | null; normalMap: THREE.Texture | null; color: THREE.Color }
>();
const sleeveBase = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
const forearmBase = new WeakMap<
  THREE.Mesh,
  { material: THREE.Material | THREE.Material[]; visible: boolean }
>();
/** Bare forearms by their map (The Enforcer: skin and tattoos), shared by every viewmodel. */
const bareSkins = new Map<string, THREE.MeshStandardMaterial>();
const recoloured = new Map<string, THREE.Texture>();
/** A skin's own glove maps (Whiskey Rose's fingerless gloves), by url, shared. */
const gloveMaps = new Map<string, THREE.Texture>();
const sleeveSkins = new Map<string, THREE.Material>();
let current: CharacterSkinId = "default";

export function registerFirstPersonArms(
  gloves: THREE.MeshStandardMaterial,
  sleeves: THREE.Mesh[],
  forearms: THREE.Mesh[] = [],
  watches: THREE.Mesh[] = [],
) {
  const arms: Arms = { gloves, sleeves, forearms, watches };
  glovesBase.set(gloves, {
    map: gloves.map,
    normalMap: gloves.normalMap,
    color: gloves.color.clone(),
  });
  for (const s of sleeves) sleeveBase.set(s, s.material);
  for (const f of forearms) forearmBase.set(f, { material: f.material, visible: f.visible });
  registered.add(arms);
  if (current !== "default") dress(arms, current);
  return () => {
    registered.delete(arms);
    dress(arms, "default");
  };
}

/** Wear `id` on every first-person arm pair now and later (unknown ids: the default). */
export function setFirstPersonSkin(id: unknown) {
  const next = parseSkinId(id);
  if (next === current) return;
  current = next;
  for (const arms of registered) dress(arms, current);
}

export function firstPersonSkin() {
  return current;
}

function dress(arms: Arms, id: CharacterSkinId) {
  const look = CHARACTER_SKINS[id].firstPerson;
  const base = glovesBase.get(arms.gloves)!;
  // The skin's own maps for this glove texture's UV layout (painted per shared glove texture):
  // drawn as painted, without the charcoal glove's tuning (authored-viewmodel createGloveMaterial).
  const own = base.map
    ? look?.gloveMaps?.[String(base.map.userData["sharedKey"] ?? "")]
    : undefined;
  const charcoal = arms.gloves.userData["gloveCharcoal"] as { value: number } | undefined;
  if (charcoal) charcoal.value = own ? 0 : 1;
  arms.gloves.normalMap = own ? gloveMap(own.normalMap, base.normalMap, false) : base.normalMap;
  if (!look) {
    arms.gloves.map = base.map;
    arms.gloves.color.copy(base.color);
  } else if (own && base.map) {
    arms.gloves.map = gloveMap(own.map, base.map, true);
    arms.gloves.color.set(0xffffff);
  } else if (base.map) {
    arms.gloves.map = recolour(base.map, look.gloves) ?? base.map;
    arms.gloves.color.set(0xffffff);
  } else arms.gloves.color.set(look.gloves);
  arms.gloves.needsUpdate = true;
  // Bare arms (The Enforcer): no sleeves, the forearms drawn in the skin's own skin and ink.
  // Arms with no forearm to show (knife, grenades, C4, painkillers) keep the recoloured sleeve.
  const bare = arms.forearms.length ? (look?.bareForearms ?? null) : null;
  for (const sleeve of arms.sleeves) {
    const original = sleeveBase.get(sleeve)!;
    sleeve.visible = !bare;
    sleeve.material =
      look && !Array.isArray(original) ? sleeveMaterial(original, look.sleeves) : original;
  }
  for (const forearm of arms.forearms) {
    const original = forearmBase.get(forearm)!;
    forearm.material = bare ? bareMaterial(bare) : original.material;
    forearm.visible = bare ? true : original.visible;
  }
  // The field watch is the default Police outfit's (strapped over its duty sleeve): no skin
  // wears one (owner, 2026-12-03, Azrael: no watch on the knife's arms in the lobby, then one
  // on the wrist once a gun was picked up; on bare forearms it stood off the skin, sized for the
  // hidden sleeve). Every arm of a skin is the same: the knife, grenades and pills have none.
  for (const watch of arms.watches) watch.visible = !look;
}

/** A skin's glove map, sampled as the texture it replaces (flip, wrap); shared by url. */
function gloveMap(url: string, like: THREE.Texture | null, colour: boolean) {
  let map = gloveMaps.get(url);
  if (map) return map;
  map = new THREE.TextureLoader().load(url);
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (like) {
    map.flipY = like.flipY;
    map.wrapS = like.wrapS;
    map.wrapT = like.wrapT;
    map.anisotropy = like.anisotropy;
    map.repeat.copy(like.repeat);
    map.offset.copy(like.offset);
  }
  gloveMaps.set(url, map);
  return map;
}

function bareMaterial(url: string) {
  let m = bareSkins.get(url);
  if (m) return m;
  const map = new THREE.TextureLoader().load(url);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  m = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0 });
  bareSkins.set(url, m);
  return m;
}

function sleeveMaterial(source: THREE.Material, colour: string) {
  const key = `${source.uuid}|${colour}`;
  let m = sleeveSkins.get(key);
  if (m) return m;
  const copy = source.clone() as THREE.MeshStandardMaterial;
  if (copy.map) {
    const map = recolour(copy.map, colour);
    // Texture not decoded yet: tint this time, and recolour properly on the next dress.
    if (!map) {
      copy.color.set(colour);
      return copy;
    }
    copy.map = map;
  } else copy.color?.set(colour);
  sleeveSkins.set(key, copy);
  return (m = copy);
}

/**
 * The texture in `colour`, keeping its detail: each texel's brightness against the mean (of the
 * texels that are not empty) scales the new colour. At most 512 px (first-person fabric).
 */
function recolour(texture: THREE.Texture, colour: string): THREE.Texture | null {
  const key = `${texture.uuid}|${colour}`;
  const hit = recoloured.get(key);
  if (hit) return hit;
  const image = texture.image as
    (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image?.width || typeof document === "undefined") return null;
  const scale = Math.min(1, 512 / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale)),
    h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, w, h);
  } catch {
    return null;
  }
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  let sum = 0,
    n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
    if (px[i + 3]! > 8 && l > 3) {
      sum += l;
      n++;
    }
  }
  const mean = n ? sum / n : 60;
  const c = new THREE.Color(colour);
  const r = c.r * 255,
    g = c.g * 255,
    b = c.b * 255;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
    const k = Math.min(1.7, Math.max(0.45, l / mean));
    px[i] = Math.min(255, r * k);
    px[i + 1] = Math.min(255, g * k);
    px[i + 2] = Math.min(255, b * k);
  }
  ctx.putImageData(data, 0, 0);
  const out = new THREE.CanvasTexture(canvas);
  out.colorSpace = texture.colorSpace;
  out.flipY = texture.flipY;
  out.wrapS = texture.wrapS;
  out.wrapT = texture.wrapT;
  out.anisotropy = texture.anisotropy;
  out.repeat.copy(texture.repeat);
  out.offset.copy(texture.offset);
  out.needsUpdate = true;
  recoloured.set(key, out);
  return out;
}

/** Leaving the game (renderer disposed): drop the recoloured copies; made again when needed. */
export function disposeFirstPersonSkins() {
  for (const t of recoloured.values()) t.dispose();
  for (const t of gloveMaps.values()) t.dispose();
  for (const m of sleeveSkins.values()) m.dispose();
  for (const m of bareSkins.values()) {
    m.map?.dispose();
    m.dispose();
  }
  recoloured.clear();
  gloveMaps.clear();
  sleeveSkins.clear();
  bareSkins.clear();
}
