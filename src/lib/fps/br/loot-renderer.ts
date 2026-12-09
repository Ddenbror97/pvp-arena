import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { WORLD_RIFLES } from "../model-assets";
import { applyWeaponSkin } from "../weapon-skin-material";
import { isSkinnableGun, weaponSkinByCode } from "../weapon-skins";
import { OWN_MATRICES } from "./scene-transforms";
import { skipWhileEmpty } from "../empty-pool";
import {
  findMount,
  fitAttachments,
  loadAttachmentParts,
  normPart,
  removeAttachments,
  stripSniperScope,
  type AttachmentMount,
  type AttachmentParts,
} from "./attachment-fit";
import {
  attachmentFallback,
  groundAttachment,
  groundGear,
  type GroundLootKind,
} from "./ground-loot-models";
import { ITEMS, type ItemId, type WeaponId } from "./items";
/** The faint ring under every item on the ground (no rarity colours: owner, 2026-11-29). */
const LOOT_DISC = 0xd8dde0;
import type { WorldItem } from "./loot";
import { LOOT_GRAB_HEIGHT, lootInSight } from "./loot-reach";
import { itemFromCode, type LootRow } from "./loot-world";
import type { StaticWorld } from "./static-world";

/**
 * Loot on the ground (LOOT-SPEC §15): every item as a real object where the server put it.
 * Guns are the 1v1/5v5 world rifles (AK-47, M4, AWP); everything else is a small low-poly
 * object built here (owner: items may be built in code when that is cheaper), one instanced
 * mesh per kind, so a room full of loot costs a few draw calls. A faint rarity-coloured disc
 * under each item reads at a glance. Only items the server sent (within 70 m) exist here.
 */
export type LootClient = ReturnType<typeof createLootRenderer>;

const MAX_PER_KIND = 256;
const GUN_MODELS = 24;
/** A pooled gun's fitting key (optic:muzzle:laser:skin) when nothing is fitted. */
const PLAIN_KEY = "null:null:null:null";
/** A gun on the ground with nothing fitted and no skin of its own kind: drawn instanced. */
export function isPlain(gun: Pick<WorldItem, "item" | "optic" | "muzzle" | "laser" | "skin">) {
  if (gun.optic || gun.muzzle || gun.laser) return false;
  const skin = weaponSkinByCode(gun.skin ?? 0);
  return !(skin && skin.gun === gun.item);
}
type Kind = GroundLootKind;

/**
 * Meshes of one material joined into one geometry in their common frame (each mesh's world
 * matrix put into its vertices; the attributes as plain floats, so a quantized model's are too),
 * or null where they cannot be: a skinned or morphing mesh, several materials on one, a
 * see-through material (its parts are sorted one by one), or parts with different attributes.
 */
export function joinParts(meshes: readonly THREE.Mesh[]): THREE.BufferGeometry | null {
  const first = meshes[0]!;
  // Each attribute's name and width: parts that differ (a colour of three numbers on one and
  // four on another) are not joined. (mergeGeometries refused them, with an error printed on the
  // page for each such gun: seen in the leak check, memory audit 2026-12-09.)
  const layout = (g: THREE.BufferGeometry) =>
    Object.keys(g.attributes)
      .sort()
      .map((k) => `${k}:${g.attributes[k]!.itemSize}`)
      .join();
  const names = layout(first.geometry);
  const indexed = !!first.geometry.index;
  for (const m of meshes) {
    const material = m.material as THREE.Material | THREE.Material[];
    if (Array.isArray(material) || material.transparent) return null;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh || Object.keys(m.geometry.morphAttributes).length)
      return null;
    const range = m.geometry.drawRange;
    if (range.start !== 0 || range.count !== Infinity) return null;
    if (layout(m.geometry) !== names) return null;
    if (!!m.geometry.index !== indexed) return null;
  }
  const geometries = meshes.map((m) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(m.geometry.attributes)) {
      const n = a.itemSize,
        out = new Float32Array(a.count * n);
      for (let i = 0; i < a.count; i++) {
        out[i * n] = a.getX(i);
        if (n > 1) out[i * n + 1] = a.getY(i);
        if (n > 2) out[i * n + 2] = a.getZ(i);
        if (n > 3) out[i * n + 3] = a.getW(i);
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, n));
    }
    if (m.geometry.index) g.setIndex(Array.from(m.geometry.index.array as ArrayLike<number>));
    g.applyMatrix4(m.matrixWorld);
    return g;
  });
  const joined = mergeGeometries(geometries, false);
  for (const g of geometries) g.dispose();
  if (!joined) return null;
  joined.computeBoundingSphere();
  return joined;
}

function crossTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ecebe6";
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#c0262b";
  g.fillRect(50, 22, 28, 84);
  g.fillRect(22, 50, 84, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function contactTexture() {
  const size = 32,
    data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
      data[(y * size + x) * 4 + 3] = Math.round(Math.max(0, 1 - d) ** 1.5 * 170);
    }
  const t = new THREE.DataTexture(data, size, size);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const LEVEL_COLOR = { 1: 0x6b6f4e, 2: 0x8a7a55, 3: 0x2b3038 } as const;

function buildKinds(): Map<ItemId, Kind> {
  const k = new Map<ItemId, Kind>();
  const mat = (color: number, rough = 0.8, metal = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const box = (w: number, h: number, d: number) =>
    new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  for (const [id, kind] of groundGear()) k.set(id, kind);
  for (const lv of [1, 2, 3] as const) {
    k.set(`helmet-${lv}`, {
      geometry: new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(
        1,
        0.85,
        1.12,
      ),
      material: mat(LEVEL_COLOR[lv], 0.75),
    });
  }
  // The armour plate (one type): a black slab until the pack's model (armor-plate.glb) is in.
  k.set("plate", {
    geometry: box(0.26, 0.025, 0.33),
    material: mat(0x1c1e20, 0.5, 0.3),
  });
  k.set("bandage", {
    geometry: new THREE.CylinderGeometry(0.045, 0.045, 0.09, 12)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.045, 0),
    material: mat(0xf0ebdf, 0.95),
  });
  // Painkillers: a dark pill bottle with a red cap until the real one (painkillers.glb, in
  // the floor pack) replaces it.
  k.set("painkillers", {
    geometry: new THREE.CylinderGeometry(0.024, 0.024, 0.092, 14).translate(0, 0.046, 0),
    material: mat(0x1c1d1f, 0.35, 0.1),
  });
  const cross = crossTexture();
  k.set("medkit", {
    geometry: box(0.3, 0.12, 0.22),
    material: new THREE.MeshStandardMaterial({ map: cross, roughness: 0.6 }),
  });
  k.set("grenade-he", {
    geometry: new THREE.SphereGeometry(0.05, 12, 8).translate(0, 0.05, 0),
    material: mat(0x4b5a36, 0.6, 0.2),
  });
  k.set("grenade-smoke", {
    geometry: new THREE.CylinderGeometry(0.04, 0.04, 0.13, 12).translate(0, 0.065, 0),
    material: mat(0x7b8287, 0.6, 0.2),
  });
  k.set("grenade-fire", {
    geometry: new THREE.CylinderGeometry(0.04, 0.04, 0.13, 12).translate(0, 0.065, 0),
    material: mat(0x8a3a2c, 0.6, 0.2),
  });
  // The Tactical Tablet (an original tablet: the offered iPad model's licence did not allow
  // use). Owner, 2026-11-09: it should read as a tablet with its screen on, so a thin rounded
  // slab with a lit screen (unlit material: it glows at night and in shade alike).
  k.set("tablet", tabletKind());
  // Recognisable fallbacks are replaced by the shared, textured gun accessories before ready.
  for (const id of Object.keys(ITEMS) as ItemId[]) {
    const c = ITEMS[id].category;
    if (c !== "optic" && c !== "muzzle" && c !== "laser") continue;
    k.set(id, attachmentFallback(c === "optic", id === "silencer" || id.startsWith("scope-")));
  }
  return k;
}

/** A tablet lying face up: graphite body and a switched-on screen (two draws). */
function tabletKind(): Kind {
  const w = 0.25,
    d = 0.175,
    h = 0.013;
  const body = new RoundedBoxGeometry(w, h, d, 3, 0.011).translate(0, h / 2, 0).toNonIndexed();
  // The glass: inset by a slim bezel, a hair above the body.
  const glass = new THREE.PlaneGeometry(w - 0.02, d - 0.02)
    .rotateX(-Math.PI / 2)
    .translate(0, h + 0.0006, 0)
    .toNonIndexed();
  for (const g of [body, glass])
    for (const name of Object.keys(g.attributes)) {
      if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    }
  const geometry = mergeGeometries([body, glass], true)!;
  body.dispose();
  glass.dispose();
  return {
    geometry,
    material: [
      new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.45, metalness: 0.35 }),
      new THREE.MeshBasicMaterial({ map: tabletScreen() }),
    ],
  };
}

/**
 * The tablet's lit screen: status bar, a tactical map with the zone ring and markers, app
 * tiles and a dock, in bright screen colours so it reads as a switched-on tablet from afar.
 */
function tabletScreen() {
  const W = 512,
    H = 352;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#123b6e");
  grad.addColorStop(1, "#0b6b78");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // Status bar: time, signal and battery.
  g.fillStyle = "#ffffff";
  g.font = "bold 22px sans-serif";
  g.fillText("12:41", 18, 28);
  for (let i = 0; i < 4; i++) g.fillRect(W - 120 + i * 9, 26 - (i + 1) * 4, 6, (i + 1) * 4);
  g.strokeStyle = "#ffffff";
  g.lineWidth = 2;
  g.strokeRect(W - 70, 11, 40, 18);
  g.fillStyle = "#7dff8a";
  g.fillRect(W - 67, 14, 28, 12);
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };
  // The map widget: island greens, a grid, the safe-zone ring and three markers.
  round(18, 44, 300, 220, 16);
  g.save();
  g.clip();
  g.fillStyle = "#2f7d4a";
  g.fillRect(18, 44, 300, 220);
  g.fillStyle = "#3f9a5a";
  for (const [x, y, r] of [
    [90, 120, 60],
    [220, 190, 70],
    [260, 90, 40],
  ]) {
    g.beginPath();
    g.arc(x!, y!, r!, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#2a6fb8";
  g.fillRect(18, 236, 300, 28);
  g.strokeStyle = "#ffffff30";
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 18; x < 318; x += 30) {
    g.moveTo(x, 44);
    g.lineTo(x, 264);
  }
  for (let y = 44; y < 264; y += 30) {
    g.moveTo(18, y);
    g.lineTo(318, y);
  }
  g.stroke();
  g.strokeStyle = "#ffffff";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(170, 150, 78, 0, Math.PI * 2);
  g.stroke();
  for (const [x, y, col] of [
    [150, 140, "#ffd23f"],
    [210, 110, "#ff4d4d"],
    [110, 200, "#ff4d4d"],
  ] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, 8, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  // App tiles beside the map.
  const tiles = ["#ff9f1c", "#2ec4b6", "#e71d36", "#9b5de5", "#00bbf9", "#f15bb5"];
  tiles.forEach((col, i) => {
    const x = 340 + (i % 2) * 82,
      y = 44 + Math.floor(i / 2) * 76;
    g.fillStyle = col;
    round(x, y, 64, 64, 14);
    g.fill();
    g.fillStyle = "#ffffffcc";
    g.beginPath();
    g.arc(x + 32, y + 32, 13, 0, Math.PI * 2);
    g.fill();
  });
  // Dock.
  g.fillStyle = "#ffffff2e";
  round(96, 282, 320, 56, 18);
  g.fill();
  ["#34c759", "#0a84ff", "#ff9500", "#ff2d55"].forEach((col, i) => {
    g.fillStyle = col;
    round(118 + i * 76, 290, 40, 40, 10);
    g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Wrap a gun model so it lies flat: its longest side along x, its thinnest side up, resting on
 * y = 0 at its centre (whatever axes the third-person model was authored in).
 */
function layFlat(model: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const axes = [
    { v: new THREE.Vector3(1, 0, 0), s: size.x },
    { v: new THREE.Vector3(0, 1, 0), s: size.y },
    { v: new THREE.Vector3(0, 0, 1), s: size.z },
  ].sort((a, b) => b.s - a.s);
  const long = axes[0]!.v,
    thin = axes[2]!.v;
  const basis = new THREE.Matrix4().makeBasis(long, thin, long.clone().cross(thin));
  const q = new THREE.Quaternion().setFromRotationMatrix(basis).invert();
  model.quaternion.premultiply(q);
  model.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(model);
  const c = b.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(c.x, b.min.y, c.z));
  const holder = new THREE.Group();
  holder.add(model);
  return holder;
}

export function createLootRenderer(
  scene: THREE.Scene,
  loader: GLTFLoader,
  base: string,
  /**
   * The drawn floor under an item (island-scene.ts drawnFloor): the server lays loot on the
   * ground it walks on, a few cm under the terrain as drawn or a floor patch, which hid a flat
   * plate's edges (owner, 2026-12-05: "the plates on the ground looks broken/shrinked").
   */
  floorAt: (x: number, z: number, y: number) => number = (_x, _z, y) => y,
  /**
   * The ground's up direction under an item on bare terrain (island-scene.ts groundNormal):
   * loot on a slope lies along it (owner, 2026-12-05: loot on steep slopes lay flat, an edge
   * in the hill).
   */
  groundNormal: (x: number, z: number, y: number, out: THREE.Vector3) => boolean = () => false,
) {
  const root = new THREE.Group();
  root.name = "loot";
  // Nothing under it moves between rebuilds (the guns lie where they are put): its matrices are
  // refreshed there, not every frame (the gun models are some 450 objects with their parts).
  root.userData[OWN_MATRICES] = true;
  scene.add(root);
  const items = new Map<number, WorldItem>();
  const kinds = buildKinds();
  const ownedTextures = new Set<THREE.Texture>();
  for (const kind of kinds.values())
    for (const m of Array.isArray(kind.material) ? kind.material : [kind.material])
      for (const value of Object.values(m))
        if (value instanceof THREE.Texture) ownedTextures.add(value);
  let stopped = false;
  let dirty = true;
  /** Items inside a supply crate (airdrops.ts): not drawn, never E's target; the crate is. */
  let hidden = new Set<number>();
  const meshes = new Map<ItemId, THREE.InstancedMesh>();
  for (const [id, kind] of kinds) {
    const m = new THREE.InstancedMesh(kind.geometry, kind.material, MAX_PER_KIND);
    m.name = `ground-loot-${id}`;
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    meshes.set(id, m);
    root.add(m);
  }
  const discs = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.105, 0.11, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    MAX_PER_KIND * 4,
  );
  discs.count = 0;
  discs.frustumCulled = false;
  // Its colour attribute from the start: made by the first setColorAt, it changed the mesh's
  // shader program on the frame the first loot came into range.
  discs.setColorAt(0, new THREE.Color());
  root.add(discs);
  const contact = contactTexture();
  ownedTextures.add(contact);
  const shadows = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contact,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    }),
    MAX_PER_KIND * 4,
  );
  shadows.name = "loot-contact-shadows";
  shadows.count = 0;
  shadows.frustumCulled = false;
  root.add(shadows);
  // Guns: the third-person rifles, cloned for the nearest ones.
  const templates: Partial<Record<WeaponId, THREE.Object3D>> = {};
  const url = (p: string) => new URL(p.replace(/^\//, ""), base).href;
  const ready = Promise.all([
    ...(
      [
        ["ak47", WORLD_RIFLES.ak],
        ["m4", WORLD_RIFLES.m4],
        ["awp", WORLD_RIFLES.awp],
        ["hunting", WORLD_RIFLES.hunting],
        ["mp5", WORLD_RIFLES.mp5],
        ["deagle", WORLD_RIFLES.deagle],
        ["spas12", WORLD_RIFLES.spas12],
      ] as const
    ).map(async ([id, path]) => {
      try {
        const loaded = await loader.loadAsync(url(path));
        // The MP5's and the SPAS-12's optic rails only show with an optic fitted (none on the floor).
        const rail = loaded.scene.getObjectByName("OpticMountGeometry");
        if (rail) rail.visible = false;
        // The AWP and the Hunting Rifle lie bare: their own scope is never drawn in the battle
        // royale (a scope is found and fitted, items.ts). Taken out before the gun is laid flat
        // (where it stood is kept: a fitted scope goes there).
        if (id === "awp" || id === "hunting") stripSniperScope(loaded.scene);
        if (stopped) return;
        // Hidden in the scene, so the arena's shader warm-up compiles its materials (its clones
        // share them): otherwise the first gun lying in view stalled a frame for each.
        const template = (templates[id] = layFlat(loaded.scene));
        // Its mount found here, once, on the model every pooled gun is a clone of: the AK's side
        // rail is set down on the dust cover and given its riser by measuring the gun with rays
        // into its meshes (attachment-fit.ts findMount), and a clone takes both with it. Left
        // to each clone, every gun the pool handed over was measured again as the loot was laid
        // out round a player on the move (final audit 2026-12-07: half of a layout's time on
        // the road), and each left a riser's geometry behind it.
        mountOf(id, template);
        template.visible = false;
        root.add(template);
      } catch {
        // Fallback: a dark bar stands in for the gun.
      }
    }),
    // v2: with the armour plate (build_armor_plate.mjs; owner, 2026-11-30: the black slab
    // "does not look like a plate").
    // The accessory pack the guns in hand carry (br-viewmodel.ts, the characters): a gun on
    // the ground shows what is fitted to it (owner, 2026-12-03: "dropping a weapon with scope
    // on, it dont display the scope when the weapon ley on the ground").
    loadAttachmentParts(loader, url("/fps/br/models/attachments.glb")).then((parts) => {
      if (!stopped) fitParts = parts;
    }),
    loadAttachmentParts(loader, url("/fps/br/models/ground-loot-v2.glb")).then((parts) => {
      if (stopped) return;
      for (const id of Object.keys(ITEMS) as ItemId[]) {
        const def = ITEMS[id];
        const gear = ["helmet", "vest", "backpack", "plate"].includes(def.category);
        if (!("mesh" in def) && !gear) continue;
        const source = parts.get(normPart("mesh" in def ? def.mesh : id));
        // (A pill bottle stands on its base, real size.)
        const pose =
          def.category === "helmet" || def.category === "heal"
            ? "upright"
            : gear
              ? "face-up"
              : "side";
        // (The plate lies STRIKE FACE up, its real 32 cm.)
        const size =
          def.category === "helmet" || def.category === "plate" ? 0.32 : gear ? 0.5 : undefined;
        const height =
          def.category === "vest" ? 0.1 : def.category === "backpack" ? 0.18 : undefined;
        const kind = source ? groundAttachment(source, pose, size, height) : null;
        if (!kind) continue;
        const old = kinds.get(id)!;
        const mesh = meshes.get(id)!;
        mesh.geometry = kind.geometry;
        mesh.material = kind.material;
        kinds.set(id, kind);
        old.geometry.dispose();
        for (const material of Array.isArray(old.material) ? old.material : [old.material])
          material.dispose();
      }
    }),
  ]).then(() => {
    // (Before the loading screen's shader compile, which waits for `ready`: the instanced
    // programs are compiled with the rest.)
    if (!stopped) for (const id of Object.keys(templates) as WeaponId[]) plainParts(id);
    dirty = true;
  });
  let fitParts: AttachmentParts | null = null;
  const gunPool: Array<{
    id: WeaponId;
    object: THREE.Object3D;
    suppressor: THREE.Object3D | null;
    /** Where its attachments go (null: no Weapon_Master or muzzle found, none drawn). */
    mount: AttachmentMount | null;
    /** What is fitted now, and the parts added for it. */
    key: string;
    added: THREE.Object3D[];
  }> = [];
  const gunBar = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.9, 0.06, 0.12).translate(0, 0.06, 0),
    new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6, metalness: 0.3 }),
    MAX_PER_KIND,
  );
  gunBar.count = 0;
  gunBar.frustumCulled = false;
  root.add(gunBar);
  const m4 = new THREE.Matrix4(),
    at = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    yaw = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    s = new THREE.Vector3(1, 1, 1),
    color = new THREE.Color();
  /** A stable per-item turn so loot does not all face the same way. */
  const turnOf = (id: number) => ((Math.imul(id, 2654435761) >>> 0) / 2 ** 32) * Math.PI * 2;
  const UP = new THREE.Vector3(0, 1, 0),
    normal = new THREE.Vector3(),
    tilt = new THREE.Quaternion(),
    flat = new THREE.Quaternion();
  /** Up to this steep (rad) loot is laid along the slope; steeper, it leans no further. */
  const MAX_TILT = (40 * Math.PI) / 180;
  /** Into `tilt`: from flat to along the ground under an item (identity off bare terrain). */
  function tiltAt(x: number, z: number, y: number) {
    tilt.identity();
    if (!groundNormal(x, z, y, normal)) return tilt;
    const angle = normal.angleTo(UP);
    // (Under 2°: flat ground, kept flat.)
    if (angle < (2 * Math.PI) / 180) return tilt;
    tilt.setFromUnitVectors(UP, normal);
    if (angle > MAX_TILT) tilt.slerp(flat, 1 - MAX_TILT / angle);
    return tilt;
  }

  /**
   * The mount frames of a pooled gun (attachment-fit.ts) in its model's own space (layFlat's
   * holder wraps the model: the hands' Weapon_Master only moves that space, never scales it).
   */
  function mountOf(id: WeaponId, object: THREE.Object3D) {
    const master = object.children[0];
    const tip = object.getObjectByName("MuzzleDeviceTip");
    if (!master || !tip) return null;
    object.updateWorldMatrix(true, true);
    return findMount(master, id, master.worldToLocal(tip.getWorldPosition(new THREE.Vector3())));
  }

  /**
   * Fitted as in the hands: the optic on its rail, the muzzle device, the Laser Sight (the M4
   * is unsuppressed unless it carries the Silencer). Once the pack is in; until then (or
   * without a mount) only the M4's own suppressor.
   */
  function fit(
    slot: (typeof gunPool)[number],
    id: WeaponId,
    optic: ItemId | null,
    muzzle: ItemId | null,
    laser: ItemId | null,
    skinId: NonNullable<ReturnType<typeof weaponSkinByCode>>["id"] | null,
    key: string,
  ) {
    if (slot.mount && fitParts) {
      if (slot.key !== key) {
        removeAttachments(slot.added);
        slot.added = fitAttachments(
          slot.mount,
          id,
          fitParts,
          optic,
          muzzle,
          { skin: { id: skinId, model: "world" } },
          laser,
        ).added;
        slot.key = key;
      }
    } else if (slot.suppressor) slot.suppressor.visible = muzzle === "silencer";
  }

  /**
   * Guns lying as they were found (no skin, nothing fitted: most of the loot), drawn one
   * instanced draw per part for every gun of a kind (2026-12-07, the audit's "merging the
   * buildings' own draws", ground guns first): a gun modelled on the floor is a clone of its
   * kind's model, and each of its 6 to 14 parts was a draw of its own, every gun again (up to
   * 24 modelled at once: up to 300 draws in a room full of loot). The parts as a plain gun of
   * the kind shows them (fitted with nothing, by `fit`), each with its place in the gun.
   */
  const plain = new Map<WeaponId, Array<{ mesh: THREE.InstancedMesh; local: THREE.Matrix4 }>>();
  /** The plain guns' joined parts (plainParts): theirs to free, unlike the models' own. */
  const joinedGeometry: THREE.BufferGeometry[] = [];
  function plainParts(id: WeaponId) {
    const known = plain.get(id);
    if (known) return known;
    const template = templates[id];
    if (!template) return null;
    const object = template.clone(true);
    object.visible = true;
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    const slot = {
      id,
      object,
      suppressor: object.getObjectByName("SuppressorGeometry") ?? null,
      mount: mountOf(id, object),
      key: "",
      added: [] as THREE.Object3D[],
    };
    fit(slot, id, null, null, null, null, PLAIN_KEY);
    object.updateMatrixWorld(true);
    const parts: Array<{ mesh: THREE.InstancedMesh; local: THREE.Matrix4 }> = [];
    const instanced = (geometry: THREE.BufferGeometry, from: THREE.Mesh, local: THREE.Matrix4) => {
      const im = new THREE.InstancedMesh(geometry, from.material, GUN_MODELS);
      im.name = `ground-gun-${id}`;
      im.renderOrder = from.renderOrder;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      skipWhileEmpty(im);
      root.add(im);
      parts.push({ mesh: im, local });
    };
    // The parts that share a material (and a draw order) as one geometry, each one's place in
    // the gun put into it (final rendering audit, 2026-12-08): the AK-47's 12 parts are 7 draws,
    // the MP5's 10 are 5, the AWP's 7 are 3. The same triangles where they were; a part that
    // cannot be joined (its own material, or not plain geometry) is drawn as before.
    const byMaterial = new Map<string, THREE.Mesh[]>();
    object.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const key = `${(mesh.material as THREE.Material).uuid}|${mesh.renderOrder}`;
      const list = byMaterial.get(key);
      if (list) list.push(mesh);
      else byMaterial.set(key, [mesh]);
    });
    for (const list of byMaterial.values()) {
      const joined = list.length > 1 ? joinParts(list) : null;
      if (joined) {
        joinedGeometry.push(joined);
        instanced(joined, list[0]!, new THREE.Matrix4());
      } else for (const mesh of list) instanced(mesh.geometry, mesh, mesh.matrixWorld.clone());
    }
    // (Nothing is fitted to a plain gun: the clone's fitted parts, if any, go with it.)
    removeAttachments(slot.added);
    plain.set(id, parts);
    return parts;
  }

  function gunObject(gun: WorldItem) {
    const id = gun.item as WeaponId;
    const optic = gun.optic ?? null,
      muzzle = gun.muzzle ?? null,
      laser = gun.laser ?? null;
    const skin = weaponSkinByCode(gun.skin ?? 0);
    const skinId = skin?.gun === id ? skin.id : null;
    const key = `${optic}:${muzzle}:${laser}:${skinId}`;
    // A pooled model already showing these attachments first: no refit.
    let slot =
      gunPool.find((g) => !g.object.visible && g.id === id && g.key === key) ??
      gunPool.find((g) => !g.object.visible && g.id === id);
    // The pool full of other guns: a model not lying anywhere now becomes this one (owner,
    // 2026-12-05: "the weapon is wrong ux on the ground-floor": with the pool filled by guns
    // seen earlier, a gun of another kind right at the feet was a grey bar).
    const spare =
      !slot && templates[id] && gunPool.length >= GUN_MODELS
        ? gunPool.find((g) => !g.object.visible)
        : undefined;
    if (!slot && templates[id] && (spare || gunPool.length < GUN_MODELS)) {
      const object = templates[id]!.clone(true);
      // (Found once: looking the part up by name walks the whole gun, and this runs for every
      // gun on the ground each time the loot is laid out again.)
      const fresh = {
        id,
        object,
        suppressor: object.getObjectByName("SuppressorGeometry") ?? null,
        mount: mountOf(id, object),
        key: "",
        added: [] as THREE.Object3D[],
      };
      if (spare) {
        removeAttachments(spare.added);
        if (isSkinnableGun(spare.id))
          void applyWeaponSkin(spare.object, spare.id, null, {
            model: "world",
            tier: "world",
            attachments: true,
          });
        root.remove(spare.object);
        slot = Object.assign(spare, fresh);
      } else gunPool.push((slot = fresh));
      root.add(slot.object);
    }
    if (!slot) return null;
    fit(slot, id, optic, muzzle, laser, skinId, key);
    // A skinned gun keeps its skin on the ground (weapon-skins.ts; the pool's model wears it
    // while it lies here, the standard finish once it shows another gun).
    if (isSkinnableGun(id))
      void applyWeaponSkin(slot.object, id, skinId, {
        model: "world",
        tier: "world",
        attachments: true,
      });
    return slot.object;
  }

  function rebuild(eye: THREE.Vector3) {
    dirty = false;
    for (const m of meshes.values()) m.count = 0;
    discs.count = 0;
    shadows.count = 0;
    gunBar.count = 0;
    for (const g of gunPool) g.object.visible = false;
    for (const parts of plain.values()) for (const p of parts) p.mesh.count = 0;
    const guns = [...items.values()]
      .filter((i) => ITEMS[i.item].category === "weapon" && !hidden.has(i.id))
      .sort(
        (a, b) =>
          (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 - ((b.x - eye.x) ** 2 + (b.z - eye.z) ** 2),
      );
    const modelled = new Set<number>();
    for (const g of guns) {
      // (The nearest GUN_MODELS guns are modelled, plain ones and the pool's alike.)
      if (modelled.size >= GUN_MODELS) break;
      // Lying flat on the floor (layFlat put it in a holder), along a slope, turned per item.
      v.set(g.x, floorAt(g.x, g.z, g.y), g.z);
      q.copy(tiltAt(g.x, g.z, g.y)).multiply(yaw.setFromAxisAngle(UP, turnOf(g.id)));
      const parts = isPlain(g) ? plainParts(g.item as WeaponId) : null;
      if (parts) {
        m4.compose(v, q, s);
        for (const p of parts) p.mesh.setMatrixAt(p.mesh.count++, at.multiplyMatrices(m4, p.local));
        modelled.add(g.id);
        continue;
      }
      // (No model for this one, its kind still loading or every model in use by a nearer gun:
      // it lies as the bar, the next may still get its model.)
      const o = gunObject(g);
      if (!o) continue;
      o.visible = true;
      o.position.copy(v);
      o.quaternion.copy(q);
      modelled.add(g.id);
    }
    for (const parts of plain.values())
      for (const p of parts) {
        if (!p.mesh.count) continue;
        p.mesh.instanceMatrix.needsUpdate = true;
        // (Culled as one: the sphere round the guns of the kind laid out now.)
        p.mesh.computeBoundingSphere();
      }
    for (const i of items.values()) {
      if (hidden.has(i.id)) continue;
      const turn = turnOf(i.id);
      const y = floorAt(i.x, i.z, i.y);
      // Along the ground (tiltAt), then turned about the ground's up.
      const along = tiltAt(i.x, i.z, i.y);
      q.copy(along).multiply(yaw.setFromAxisAngle(v.set(0, 1, 0), turn));
      m4.compose(
        v.set(i.x, y, i.z).addScaledVector(normal.set(0, 1, 0).applyQuaternion(along), 0.005),
        q,
        s,
      );
      if (ITEMS[i.item].category === "weapon") {
        if (!modelled.has(i.id) && gunBar.count < MAX_PER_KIND)
          gunBar.setMatrixAt(gunBar.count++, m4);
      } else {
        const mesh = meshes.get(i.item);
        if (mesh && mesh.count < MAX_PER_KIND) mesh.setMatrixAt(mesh.count++, m4);
      }
      if (discs.count < discs.instanceMatrix.count) {
        m4.compose(v.set(i.x, y + 0.012, i.z), along, s);
        discs.setMatrixAt(discs.count, m4);
        // One neutral colour for every item (owner, 2026-11-29: no rarity colours on loot).
        discs.setColorAt(discs.count++, color.set(LOOT_DISC));
      }
      if (shadows.count < shadows.instanceMatrix.count) {
        const geometry = kinds.get(i.item)?.geometry;
        if (geometry && !geometry.boundingBox) geometry.computeBoundingBox();
        const box = geometry?.boundingBox;
        const width = box ? box.max.x - box.min.x : 0.85;
        const depth = box ? box.max.z - box.min.z : 0.2;
        m4.compose(
          v.set(i.x, y + 0.003, i.z),
          q,
          s.set(Math.max(0.08, width * 1.2), 1, Math.max(0.06, depth * 1.2)),
        );
        shadows.setMatrixAt(shadows.count++, m4);
        s.set(1, 1, 1);
      }
    }
    for (const m of meshes.values()) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
    }
    gunBar.visible = gunBar.count > 0;
    discs.visible = discs.count > 0;
    shadows.visible = shadows.count > 0;
    shadows.instanceMatrix.needsUpdate = true;
    gunBar.instanceMatrix.needsUpdate = true;
    discs.instanceMatrix.needsUpdate = true;
    if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
    root.updateMatrixWorld();
  }

  let lastEye = new THREE.Vector3(1e9, 0, 0);
  return {
    root,
    ready,
    items,
    apply(update: { add: LootRow[]; del: number[] } | undefined) {
      if (!update) return;
      for (const id of update.del) items.delete(id);
      for (const r of update.add) {
        const item = itemFromCode(r[1]);
        if (!item) continue;
        items.set(r[0], {
          id: r[0],
          item,
          x: r[2],
          y: r[3],
          z: r[4],
          qty: r[5],
          ...(r[6] >= 0 ? { durability: r[6] } : {}),
          ...(r[7] >= 0 ? { mag: r[7] } : {}),
          optic: r[8] >= 0 ? (itemFromCode(r[8]) ?? null) : null,
          muzzle: r[9] >= 0 ? (itemFromCode(r[9]) ?? null) : null,
          extMag: (r[10] ?? -1) >= 0 ? (itemFromCode(r[10]!) ?? null) : null,
          laser: (r[11] ?? -1) >= 0 ? (itemFromCode(r[11]!) ?? null) : null,
          ...((r[12] ?? 0) > 0 ? { skin: r[12] } : {}),
        });
      }
      // (A snapshot's loot can be an empty change: nothing to lay out again.)
      if (update.add.length || update.del.length) dirty = true;
    },
    clear() {
      items.clear();
      dirty = true;
    },
    /** The items now inside supply crates (redrawn only when the set changes). */
    hide(ids: ReadonlySet<number>) {
      // (Called every frame with the caller's own set: compared in place, copied on a change.)
      let same = ids.size === hidden.size;
      if (same)
        for (const id of ids)
          if (!hidden.has(id)) {
            same = false;
            break;
          }
      if (same) return;
      hidden = new Set(ids);
      dirty = true;
    },
    update(eye: THREE.Vector3) {
      if (dirty || eye.distanceToSquared(lastEye) > 100) {
        lastEye = eye.clone();
        rebuild(eye);
      }
    },
    /**
     * The item E would pick up: within reach, the one closest to the crosshair (or, failing
     * that, right at the feet), and not behind a wall. Mirrors the server's reach check.
     */
    target(eye: THREE.Vector3, forward: THREE.Vector3, reach: number, world: StaticWorld) {
      let best: WorldItem | null = null,
        score = Infinity;
      for (const i of items.values()) {
        if (hidden.has(i.id)) continue;
        const dx = i.x - eye.x,
          dy = i.y + LOOT_GRAB_HEIGHT - eye.y,
          dz = i.z - eye.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > reach) continue;
        const cos = (dx * forward.x + dy * forward.y + dz * forward.z) / Math.max(1e-6, d);
        const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
        const feet = Math.hypot(dx, dz) < 0.9;
        if (angle > 0.45 && !feet) continue;
        const sc = angle + d * 0.05;
        if (sc >= score) continue;
        if (!lootInSight(world, eye.x, eye.y, eye.z, i, d)) continue;
        best = i;
        score = sc;
      }
      return best;
    },
    dispose() {
      stopped = true;
      for (const m of meshes.values()) m.dispose();
      for (const kind of kinds.values()) {
        kind.geometry.dispose();
        for (const m of Array.isArray(kind.material) ? kind.material : [kind.material]) {
          // A material's dispose does not dispose its maps: the ground-loot pack's 55
          // textures stayed on the GPU after every match (leak check, 2026-11-09).
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
          m.dispose();
        }
      }
      discs.dispose();
      discs.geometry.dispose();
      (discs.material as THREE.Material).dispose();
      shadows.dispose();
      shadows.geometry.dispose();
      (shadows.material as THREE.Material).dispose();
      // (The fitted parts share the pack's geometry: only their lit reticles are released.)
      for (const g of gunPool) removeAttachments(g.added);
      // (The plain guns' parts share the models' geometry and materials, freed below.)
      for (const parts of plain.values()) for (const p of parts) p.mesh.dispose();
      for (const g of joinedGeometry) g.dispose();
      gunBar.dispose();
      gunBar.geometry.dispose();
      (gunBar.material as THREE.Material).dispose();
      for (const t of ownedTextures) t.dispose();
      // The guns on the ground: the templates and their clones share geometry, materials and
      // maps, and leave the scene with the root, before the arena's own sweep.
      for (const gun of Object.values(templates))
        gun.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
            m.dispose();
          }
        });
      root.removeFromParent();
    },
  };
}
