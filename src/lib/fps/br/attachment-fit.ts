import * as THREE from "three";
import { mountReticle, releaseReticles } from "./sight-reticle";
import { glazeScopes } from "../scope-glass";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ITEMS, type ItemId, type LaserDef, type MuzzleDef, type OpticDef } from "./items";
import {
  applyWeaponSkin,
  ATTACHMENT_SKIN_PARTS,
  type AttachmentSkinPart,
  type SkinModel,
} from "../weapon-skin-material";
import { WEAPON_SKINS, type WeaponSkinId } from "../weapon-skins";

/**
 * The gun's weapon skin on its Silencer and scopes (owner, 2026-12-02): picked up or swapped,
 * a fitted part takes the design of the skinned gun it goes on (its own baked atlas,
 * art/blender/weapon-skins/build_attachments.py), and comes off with the gun's skin.
 */
function skinPart(o: THREE.Object3D, itemId: ItemId, gun: AttachmentGun, fit: FitSkin) {
  if (!fit?.id || !(ATTACHMENT_SKIN_PARTS as readonly string[]).includes(itemId)) return;
  const skin = WEAPON_SKINS[fit.id];
  if (skin.gun !== gun) return;
  void applyWeaponSkin(o, skin.gun, skin.id, {
    model: fit.model,
    part: itemId as AttachmentSkinPart,
    attachments: true,
  });
}
/** The weapon skin of the gun the parts are fitted to, and which model it is drawn on. */
export type FitSkin = { id: WeaponSkinId | null; model: SkinModel } | null;

/**
 * Weapon attachments on a gun model (first person and the guns other players carry): the
 * owner's accessory pack (art/blender/br/build_attachments.mjs) fitted through one mount per
 * gun, found from the gun's own nodes, so every accessory fits every gun. Optics sit on the top
 * rail (AK rail adapter; the M4's carry handle and the AWP's own scope are hidden under one);
 * muzzle devices on the barrel; on the M4 the Silencer is the gun's own suppressor. The MP5
 * and the SPAS-12 (battle royale) carry their rails only with an optic fitted; the Desert Eagle takes a red
 * dot on its barrel rail (items.ts `fits` decides what may be fitted at all).
 * The first-person and world rifle models share node names, so the same code serves both.
 */
export type AttachmentGun = "ak47" | "m4" | "awp" | "hunting" | "mp5" | "deagle" | "spas12";
/**
 * The authored gun models (first person and world) are about 2 units per metre in their
 * Weapon_Master space (measured: AK-47 1.76 units for an 0.88 m rifle, AWP 2.37 for 1.17 m, M4
 * with its can 1.93 for ~0.97 m); the pack is baked in metres.
 */
export const GUN_UNITS_PER_METRE = 2;
export type AttachmentParts = Map<string, THREE.Object3D>;
/** GLTFLoader sanitises node names ("Scope 3.001" → "Scope_3001"): compare loosely. */
export const normPart = (name: string) => name.replace(/[\s_.]/g, "").toLowerCase();

const shared = new WeakMap<GLTFLoader, Map<string, Promise<AttachmentParts>>>();
/** One load of the pack per loader and URL; parts are templates to clone. */
export function loadAttachmentParts(loader: GLTFLoader, url: string): Promise<AttachmentParts> {
  let byUrl = shared.get(loader);
  if (!byUrl) shared.set(loader, (byUrl = new Map()));
  let p = byUrl.get(url);
  if (!p) {
    p = loader
      .loadAsync(url)
      .then((g) => {
        const parts: AttachmentParts = new Map();
        // The 4×, 6× and 15× lenses: coated glass (scope-glass.ts).
        glazeScopes(g.scene);
        for (const child of g.scene.children) parts.set(normPart(child.name), child);
        return parts;
      })
      .catch(() => new Map());
    byUrl.set(url, p);
  }
  return p;
}

/** Mount frames in the gun's Weapon_Master space. */
export type AttachmentMount = {
  master: THREE.Object3D;
  rail: THREE.Vector3;
  /** Rear iron sight notch/aperture, independent of the optic mounting rail. */
  ironAim?: THREE.Vector3;
  /** Front sight post: with `ironAim`, the sight line the view turns onto when aimed. */
  ironFront?: THREE.Vector3;
  muzzle: THREE.Vector3;
  bareMuzzle: THREE.Vector3;
  hide: THREE.Object3D[];
  /** Parts drawn only with an optic (the MP5's claw rail). */
  show?: THREE.Object3D[];
  /** Parts never drawn (the snipers' own scope: magnification is a found optic, items.ts). */
  gone?: THREE.Object3D[];
  suppressor?: THREE.Object3D;
};

/** A marker node's position in Weapon_Master space. */
function markerAt(master: THREE.Object3D, name: string) {
  const n = master.getObjectByName(name);
  if (!n) return null;
  master.updateWorldMatrix(true, true);
  return master.worldToLocal(n.getWorldPosition(new THREE.Vector3()));
}

function nodeBox(master: THREE.Object3D, name: string) {
  const n = master.getObjectByName(name);
  if (!n) return null;
  master.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const m = new THREE.Matrix4();
  n.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox!.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
  });
  return { node: n, box };
}

/** An object's box in `master` space (its meshes' geometry, as nodeBox). */
function boxIn(master: THREE.Object3D, obj: THREE.Object3D) {
  master.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const m = new THREE.Matrix4();
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox!.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
  });
  return box;
}

/**
 * Slide an optic along the barrel so its feet (its lowest parts: a scope's two rings, a
 * sight's base) are centred on the mount point rather than its whole length: a scope's rings
 * are not in the middle of its tube, and on a short rail (the AK's side-mount strip, the MP5's
 * claw mount) one ring hung past the end of the rail.
 */
function centreFeet(master: THREE.Object3D, obj: THREE.Object3D, railZ: number) {
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let low = Infinity;
  const pts: THREE.Vector3[] = [];
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || /aim/i.test(o.name)) return;
    const pos = o.geometry.getAttribute("position");
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      low = Math.min(low, v.y);
      pts.push(v.clone());
    }
  });
  let min = Infinity,
    max = -Infinity;
  for (const p of pts)
    if (p.y <= low + 0.006) {
      min = Math.min(min, p.z);
      max = Math.max(max, p.z);
    }
  if (!(max >= min)) return;
  // (Optics hang straight off the master: its z is theirs.)
  obj.position.z += railZ - (min + max) / 2;
  obj.updateWorldMatrix(false, true);
}

const seatRay = new THREE.Raycaster();
seatRay.layers.enableAll();
/**
 * Lower `obj` (an optic, the AK's rail adapter) onto what is under it on the gun: rays straight
 * down through its footprint find the nearest surface of the gun's other visible parts, and
 * the whole object comes down by that gap (owner, 2026-11-11: "the holo sight has a gap where
 * it sits on the weapon, it needs to sit tight"). The mount points are box tops, and a box top
 * is not where a rail's surface is: the AK's side-mount strip stood 4 mm proud of the dust
 * cover, and the optics 2–5 mm above the strip. Gaps up to `maxGap` (master units) only, so a
 * mount that is meant to stand off (the MP5's claw rail) is left alone.
 */
function seatOn(master: THREE.Object3D, obj: THREE.Object3D, maxGap = 0.03) {
  const own = new Set<THREE.Object3D>();
  obj.traverse((o) => own.add(o));
  const targets: THREE.Mesh[] = [];
  master.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || own.has(o)) return;
    for (let p: THREE.Object3D | null = o; p && p !== master.parent; p = p.parent)
      if (!p.visible) return;
    targets.push(o);
  });
  // Down in master space, in world space (the gun may be turned or scaled by its holder).
  const unit = () =>
    new THREE.Vector3(0, 1, 0)
      .applyMatrix3(new THREE.Matrix3().setFromMatrix4(master.matrixWorld))
      .length();
  /** The gap under the base: overall, and per slice along the barrel (z). */
  const measure = () => {
    const box = boxIn(master, obj);
    const rows: Array<{ z: number; gap: number }> = [];
    if (box.isEmpty()) return { gap: Infinity, rows };
    const down = new THREE.Vector3(0, -1, 0).transformDirection(master.matrixWorld);
    const u = unit();
    const lift = (box.max.y - box.min.y) * 0.25;
    let gap = Infinity;
    for (let j = 1; j <= 7; j++) {
      const z = box.min.z + ((box.max.z - box.min.z) * j) / 8;
      let row = Infinity;
      for (let i = 1; i <= 5; i++) {
        const x = box.min.x + ((box.max.x - box.min.x) * i) / 6;
        // From a little above the base (a part reaching over the base edge counts as contact).
        const from = new THREE.Vector3(x, box.min.y + lift, z).applyMatrix4(master.matrixWorld);
        seatRay.set(from, down);
        // The first surface at or below the base (a part reaching up into the optic's own
        // outline, a rear sight under a scope's tube, is not what it stands on).
        for (const hit of seatRay.intersectObjects(targets, false)) {
          const below = hit.distance / u - lift;
          if (below < -1e-4) continue;
          row = Math.min(row, below);
          break;
        }
      }
      if (row <= maxGap) rows.push({ z, gap: row });
      gap = Math.min(gap, row);
    }
    return { gap, rows };
  };
  master.updateWorldMatrix(true, true);
  const { gap } = measure();
  if (!(gap > 1e-4 && gap <= maxGap)) return 0;
  const down = new THREE.Vector3(0, -1, 0).transformDirection(master.matrixWorld);
  const world = obj.getWorldPosition(new THREE.Vector3()).addScaledVector(down, gap * unit());
  obj.position.copy(obj.parent!.worldToLocal(world));
  obj.updateWorldMatrix(false, true);
  return gap;
}

/**
 * A part's surfaces in master space for straight-down (or up) probes, without raycasting every
 * triangle per probe: the triangles facing the probe (up for a gun under an optic, down for an
 * optic's underside), bucketed on a 4 mm grid over x and z. One pass over the triangles, then a
 * probe tests the few in its cell (owner: fitting an optic must not stall a frame).
 */
type Surface = { tris: Float32Array; cells: Map<number, number[]>; size: number };
const CELL = 0.008; // master units (2 a metre): 4 mm
const cellKey = (i: number, k: number) => (i + 32768) * 65536 + (k + 32768);
const v0 = new THREE.Vector3(),
  v1 = new THREE.Vector3(),
  v2 = new THREE.Vector3();
/** Triangles of `meshes` facing up (`up`) or down, in master space, as x,y,z × 3 each. */
function masterTriangles(master: THREE.Object3D, meshes: THREE.Mesh[], up: boolean) {
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const out: number[] = [];
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    if (!pos) continue;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    const flip = m.determinant() < 0;
    const sides = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(
      (x) => x.side === THREE.DoubleSide,
    );
    const index = g.index;
    const count = index ? index.count : pos.count;
    // (getVertexPosition: a skinned gun part where its bones hold it.)
    const at = (i: number, v: THREE.Vector3) =>
      mesh.getVertexPosition(index ? index.getX(i) : i, v).applyMatrix4(m);
    for (let t = 0; t + 2 < count; t += 3) {
      at(t, v0);
      at(t + 1, v1);
      at(t + 2, v2);
      // Facing: the normal's y (x of the cross product's y component), flipped by a mirror.
      const ny = (v1.z - v0.z) * (v2.x - v0.x) - (v1.x - v0.x) * (v2.z - v0.z);
      const facing = flip ? -ny : ny;
      if (!sides && (up ? facing <= 0 : facing >= 0)) continue;
      out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    }
  }
  return new Float32Array(out);
}
/** Bucket triangles on the grid (those within `region` on x and z only, when given). */
function surface(tris: Float32Array, region?: THREE.Box3): Surface {
  const cells = new Map<number, number[]>();
  for (let t = 0; t < tris.length; t += 9) {
    const x0 = Math.min(tris[t]!, tris[t + 3]!, tris[t + 6]!),
      x1 = Math.max(tris[t]!, tris[t + 3]!, tris[t + 6]!),
      z0 = Math.min(tris[t + 2]!, tris[t + 5]!, tris[t + 8]!),
      z1 = Math.max(tris[t + 2]!, tris[t + 5]!, tris[t + 8]!);
    if (
      region &&
      (x1 < region.min.x || x0 > region.max.x || z1 < region.min.z || z0 > region.max.z)
    )
      continue;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let k = Math.floor(z0 / CELL); k <= Math.floor(z1 / CELL); k++) {
        const key = cellKey(i, k);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(t);
      }
  }
  return { tris, cells, size: tris.length / 9 };
}
/**
 * Heights where a vertical line at (x, z) meets the surface's triangles; the highest at or
 * below `top` (going down: the first surface met), or with `up` the lowest at or above it.
 */
function probe(s: Surface, x: number, z: number, top: number, up = false): number | null {
  const list = s.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return null;
  const T = s.tris;
  let best: number | null = null;
  for (const t of list) {
    const ax = T[t]!,
      az = T[t + 2]!,
      bx = T[t + 3]!,
      bz = T[t + 5]!,
      cx = T[t + 6]!,
      cz = T[t + 8]!;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) continue;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d,
      w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d,
      w2 = 1 - w0 - w1;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
    const y = w0 * T[t + 1]! + w1 * T[t + 4]! + w2 * T[t + 7]!;
    if (up ? y >= top && (best === null || y < best) : y <= top && (best === null || y > best))
      best = y;
  }
  return best;
}
/** Each gun's up-facing triangles (master space), kept while the same parts are shown. */
const gunTriangles = new WeakMap<THREE.Object3D, { key: string; tris: Float32Array }>();

/**
 * Seat an optic on its gun (owner, 2026-11-29: "fix so its more tightly attached on the
 * weapons, its a small gap between all guns and the red dot same for scopes"). `seatOn` came down
 * to the first point of the gun its coarse rays met under the optic's bounding box: on the AK's
 * side-mount strip that was the hump at its rear end, and daylight showed under the rest of the
 * base (2–3.5 mm; up to 8.6 mm under the 6× scope's ring feet on the MP5 and the SPAS-12,
 * measured from the side by scripts/br/attach-check `--gaps`). Here only the optic's feet count
 * (its lowest parts: a sight's flat base, a scope's ring feet; not the clamp's channel or the
 * tube between the rings), each with the gun's surface straight under it, and the underside
 * down the middle at the feet's places (a clamp's jaws hang beside a narrow rail: what bears on
 * it is between them). It is levelled along what it stands on, then lowered until half its
 * feet bear on the gun; a high spot (a hump, a rivet) may sink up to `sink` into the base
 * rather than hold it off, and the middle may not sink into the rail. Probes go through
 * surface grids (above), not raycasts: a fit takes about a millisecond.
 * Returns how far it came down (master units).
 */
function seatOptic(master: THREE.Object3D, obj: THREE.Object3D, maxGap = 0.03, sink = 0.008) {
  const own: THREE.Mesh[] = [];
  const mine = new Set<THREE.Object3D>();
  obj.traverse((o) => {
    mine.add(o);
    if (o instanceof THREE.Mesh && !/aim/i.test(o.name)) own.push(o);
  });
  const targets: THREE.Mesh[] = [];
  master.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || mine.has(o) || o.userData["attachment"]) return;
    for (let p: THREE.Object3D | null = o; p && p !== master.parent; p = p.parent)
      if (!p.visible || p.userData["attachment"]) return;
    targets.push(o);
  });
  const key = targets.map((t) => t.id).join(",");
  let cached = gunTriangles.get(master);
  if (!cached || cached.key !== key)
    gunTriangles.set(master, (cached = { key, tris: masterTriangles(master, targets, true) }));
  const gunTris = cached.tris;
  const toWorld = () => master.matrixWorld;
  const unit = () =>
    new THREE.Vector3(0, 1, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(toWorld())).length();
  /**
   * The optic's feet and the gun under them (master units): its vertices within 3 mm of its
   * lowest (2 units a metre: 0.006), at most 48 of them spread over the base, each with the
   * gun's surface straight under it; and the underside down the middle at their places.
   */
  const sample = () => {
    const ownTris = masterTriangles(master, own, false);
    const all: number[] = [];
    let low = Infinity;
    for (let i = 1; i < ownTris.length; i += 3) low = Math.min(low, ownTris[i]!);
    const box = new THREE.Box3();
    for (let i = 0; i < ownTris.length; i += 3)
      box.expandByPoint(v0.set(ownTris[i]!, ownTris[i + 1]!, ownTris[i + 2]!));
    for (let i = 0; i < ownTris.length; i += 3)
      if (ownTris[i + 1]! <= low + 0.006) all.push(ownTris[i]!, ownTris[i + 1]!, ownTris[i + 2]!);
    const gun = surface(gunTris, box.clone().expandByScalar(CELL));
    const under = surface(ownTris);
    const pts: Array<{ z: number; under: number; gun: number; mid?: boolean }> = [];
    const n = all.length / 3;
    const step = Math.max(1, Math.floor(n / 48));
    for (let i = 0; i < n; i += step) {
      const x = all[i * 3]!,
        y = all[i * 3 + 1]!,
        z = all[i * 3 + 2]!;
      // From a little above the foot down (a high spot reaching into the base counts, as a
      // negative gap).
      const g = probe(gun, x, z, y + sink + 0.002);
      if (g !== null && y - g <= maxGap + 0.01) pts.push({ z, under: y, gun: g });
    }
    // Down the middle too, at 16 places spread evenly between the feet's ends (inset 1 mm:
    // 0.002): a flat base has vertices only at its corners, which may overhang a narrow rail,
    // and a clamp's jaws hang beside one; what bears on it is the underside between them.
    let fz0 = Infinity,
      fz1 = -Infinity;
    for (let i = 0; i < n; i++) {
      fz0 = Math.min(fz0, all[i * 3 + 2]!);
      fz1 = Math.max(fz1, all[i * 3 + 2]!);
    }
    const cx = (box.min.x + box.max.x) / 2;
    for (let j = 0; j < 16; j++) {
      const z = fz0 + 0.002 + ((fz1 - fz0 - 0.004) * j) / 15;
      const u = probe(under, cx, z, low - 0.02, true);
      if (u === null) continue;
      const g = probe(gun, cx, z, u + sink + 0.002);
      if (g !== null && u - g <= maxGap + 0.01) pts.push({ z, under: u, gun: g, mid: true });
    }
    return pts;
  };
  let feet = sample();
  if (feet.length < 2) return 0;
  // Level it along what it stands on (the AK's strip is not parallel to the receiver).
  {
    const n = feet.length,
      mz = feet.reduce((t, p) => t + p.z, 0) / n,
      mg = feet.reduce((t, p) => t + (p.under - p.gun), 0) / n;
    let num = 0,
      den = 0;
    for (const p of feet) {
      num += (p.z - mz) * (p.under - p.gun - mg);
      den += (p.z - mz) ** 2;
    }
    const pitch = Math.atan(den > 0 ? num / den : 0);
    if (Math.abs(pitch) > 0.002 && Math.abs(pitch) < 0.08) {
      obj.rotateX(pitch);
      obj.updateWorldMatrix(false, true);
      feet = sample();
      if (feet.length < 2) return 0;
    }
  }
  const gaps = feet.map((p) => p.under - p.gun).sort((a, b) => a - b);
  // Down until half its feet bear on the gun, no high spot sinking deeper than `sink`, and
  // the underside between a clamp's jaws not into the rail it sits on (by 0.25 mm at most:
  // 0.0005, so it touches).
  // (The lower quartile of the middle: a hump under a quarter of the base may still sink in.)
  const mids = feet
    .filter((p) => p.mid)
    .map((p) => p.under - p.gun)
    .sort((a, b) => a - b);
  const drop = Math.min(
    gaps[Math.floor(gaps.length / 2)]!,
    gaps[0]! + sink,
    mids.length ? mids[Math.floor(mids.length / 4)]! + 0.0005 : Infinity,
  );
  if (!(drop > 1e-4 && drop <= maxGap)) return 0;
  const down = new THREE.Vector3(0, -1, 0).transformDirection(toWorld());
  const world = obj.getWorldPosition(new THREE.Vector3()).addScaledVector(down, drop * unit());
  obj.position.copy(obj.parent!.worldToLocal(world));
  obj.updateWorldMatrix(false, true);
  return drop;
}

/**
 * Pieces of `node`'s meshes (connected parts) that stand inside `box` (master space) and
 * reach well into its upper half, split off into meshes of their own (to hide with what the
 * box belongs to). Once per model.
 */
function splitInside(master: THREE.Object3D, node: THREE.Object3D, box: THREE.Box3) {
  if (node.userData["split"]) return node.userData["split"] as THREE.Object3D[];
  const out: THREE.Object3D[] = [];
  const meshes: THREE.Mesh[] = [];
  node.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh) && o.geometry.index)
      meshes.push(o);
  });
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const toMaster = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const above = box.min.y + (box.max.y - box.min.y) * 0.4;
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    const index = g.index!;
    toMaster.multiplyMatrices(inv, mesh.matrixWorld);
    // Connected parts: vertices joined by triangles and by shared positions.
    const parent = Int32Array.from({ length: pos.count }, (_, i) => i);
    const find = (a: number): number => {
      while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
      return a;
    };
    const join = (a: number, b: number) => {
      parent[find(b)] = find(a);
    };
    const seen = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      const k = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else join(j, i);
    }
    for (let i = 0; i < index.count; i += 3) {
      join(index.getX(i), index.getX(i + 1));
      join(index.getX(i), index.getX(i + 2));
    }
    const boxes = new Map<number, THREE.Box3>();
    for (let i = 0; i < pos.count; i++) {
      const r = find(i);
      let b = boxes.get(r);
      if (!b) boxes.set(r, (b = new THREE.Box3()));
      b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(toMaster));
    }
    const grown = box.clone().expandByScalar((box.max.y - box.min.y) * 0.05);
    const off = new Set<number>();
    for (const [r, b] of boxes) if (grown.containsBox(b) && b.max.y > above) off.add(r);
    if (!off.size) continue;
    const keep: number[] = [],
      split: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      (off.has(find(tri[0]!)) ? split : keep).push(...tri);
    }
    const kept = g.clone();
    kept.setIndex(keep);
    mesh.geometry = kept;
    const piece = new THREE.Mesh(g.clone(), mesh.material);
    piece.geometry.setIndex(split);
    piece.name = `${mesh.name}-scope-part`;
    piece.position.copy(mesh.position);
    piece.quaternion.copy(mesh.quaternion);
    piece.scale.copy(mesh.scale);
    piece.layers.mask = mesh.layers.mask;
    piece.castShadow = mesh.castShadow;
    piece.renderOrder = mesh.renderOrder;
    mesh.parent!.add(piece);
    out.push(piece);
  }
  node.userData["split"] = out;
  return out;
}

/**
 * The M4's front sight post folded down under a fitted optic (owner, 2026-11-29: "the red dot
 * should continue sit tight on the rail but the iron sight needs to be lowered … so it's not
 * blocking"). The post and its tower rise to the carry handle's height, so with the handle off
 * and a red dot on the rail the post stood in the bottom of the sight's window. Its two parts are
 * split off the receiver (splitInside, once per model) and a folded copy made of each: every
 * point above the handguard's top squashed down onto it (a flip-up sight laid flat), the tower
 * round the barrel as it was. Returns the parts as modelled (drawn without an optic) and the
 * folded ones (drawn with one); null when the model has no such post (the world model).
 */
// (Measured on the first-person model, in units of the carry handle's length L along the bore:
// the post's tower from 1.19 L to 1.47 L ahead of the handle's front, 0.26 L under the rail to
// 0.21 L over it, the handguard's top 0.03 L under the rail: the post folds to just under that.)
const M4_POST = { from: 1.15, to: 1.5, below: 0.28, above: 0.23, half: 0.1, foldBelowRail: 0.06 };
const M4_POST_FOLD = 0.1;
function foldedFrontPost(master: THREE.Object3D, carry: THREE.Box3, muzzle: THREE.Vector3) {
  const receiver = master.getObjectByName("ReceiverGeometry");
  if (!receiver) return null;
  const L = carry.max.z - carry.min.z;
  const ahead = Math.sign(muzzle.z - (carry.min.z + carry.max.z) / 2) || -1;
  const front = ahead < 0 ? carry.min.z : carry.max.z;
  const cx = (carry.min.x + carry.max.x) / 2;
  const [z0, z1] = [front + ahead * M4_POST.from * L, front + ahead * M4_POST.to * L].sort(
    (a, b) => a - b,
  );
  const postBox = new THREE.Box3(
    new THREE.Vector3(cx - M4_POST.half * L, carry.min.y - M4_POST.below * L, z0!),
    new THREE.Vector3(cx + M4_POST.half * L, carry.min.y + M4_POST.above * L, z1!),
  );
  const foldY = carry.min.y - M4_POST.foldBelowRail * L;
  const cached = receiver.userData["foldedPost"] as
    { up: THREE.Object3D[]; folded: THREE.Object3D[] } | undefined;
  if (cached) return cached;
  const up = splitInside(master, receiver, postBox);
  if (!up.length) return null;
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const folded: THREE.Object3D[] = [];
  const v = new THREE.Vector3();
  for (const piece of up) {
    if (!(piece instanceof THREE.Mesh)) continue;
    const g = piece.geometry as THREE.BufferGeometry;
    const index = g.index!;
    // Only the vertices the piece's triangles use, in a geometry of their own.
    const remap = new Map<number, number>();
    const order: number[] = [];
    for (let i = 0; i < index.count; i++) {
      const o = index.getX(i);
      if (!remap.has(o)) {
        remap.set(o, order.length);
        order.push(o);
      }
    }
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) {
      const a = attr as THREE.BufferAttribute;
      const data = new Float32Array(order.length * a.itemSize);
      for (let i = 0; i < order.length; i++)
        for (let k = 0; k < a.itemSize; k++)
          data[i * a.itemSize + k] = a.getComponent(order[i]!, k);
      out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
    }
    out.setIndex(Array.from({ length: index.count }, (_, i) => remap.get(index.getX(i))!));
    // Down onto the handguard's top, in master space.
    const toMaster = new THREE.Matrix4().multiplyMatrices(inv, piece.matrixWorld);
    const back = toMaster.clone().invert();
    const pos = out.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toMaster);
      if (v.y > foldY) v.y = foldY + (v.y - foldY) * M4_POST_FOLD;
      v.applyMatrix4(back);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    out.computeVertexNormals();
    out.computeBoundingBox();
    out.computeBoundingSphere();
    const flat = new THREE.Mesh(out, piece.material);
    flat.name = `${piece.name}-folded`;
    flat.position.copy(piece.position);
    flat.quaternion.copy(piece.quaternion);
    flat.scale.copy(piece.scale);
    flat.layers.mask = piece.layers.mask;
    flat.castShadow = piece.castShadow;
    flat.renderOrder = piece.renderOrder;
    flat.visible = false;
    piece.parent!.add(flat);
    folded.push(flat);
  }
  const result = { up, folded };
  receiver.userData["foldedPost"] = result;
  return result;
}

/**
 * A solid riser under the AK's side-mount strip, down into the dust cover. The cover is
 * crowned and falls away towards the rear sight, so the flat strip touches it at one point and
 * the light showed under the rest of it from the side ("still a gap where it attaches").
 */
function riserUnder(master: THREE.Object3D, adapter: THREE.Object3D) {
  const box = boxIn(master, adapter);
  if (box.isEmpty()) return;
  let material: THREE.Material | THREE.Material[] | null = null;
  adapter.traverse((o) => {
    if (!material && o instanceof THREE.Mesh) material = o.material;
  });
  if (!material) return;
  const own = new Set<THREE.Object3D>();
  adapter.traverse((o) => own.add(o));
  const targets: THREE.Mesh[] = [];
  master.traverse((o) => {
    if (o instanceof THREE.Mesh && !own.has(o) && o.visible) targets.push(o);
  });
  const down = new THREE.Vector3(0, -1, 0).transformDirection(master.matrixWorld);
  const unit = new THREE.Vector3(0, 1, 0)
    .applyMatrix3(new THREE.Matrix3().setFromMatrix4(master.matrixWorld))
    .length();
  const cx = (box.min.x + box.max.x) / 2,
    half = (box.max.x - box.min.x) * 0.36;
  let deepest = 0;
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 8; j++) {
      const x = cx - half + (2 * half * i) / 4,
        z = box.min.z + ((box.max.z - box.min.z) * (0.03 + 0.94 * j)) / 8;
      seatRay.set(new THREE.Vector3(x, box.min.y, z).applyMatrix4(master.matrixWorld), down);
      const hit = seatRay.intersectObjects(targets, false)[0];
      if (hit) deepest = Math.max(deepest, Math.min(0.03, hit.distance / unit));
    }
  if (deepest < 1e-4) return;
  // From a little into the cover up to the strip's underside, a shade narrower than the strip.
  const h = deepest + 0.004;
  const riser = new THREE.Mesh(
    new THREE.BoxGeometry(2 * half, h, (box.max.z - box.min.z) * 0.97),
    material,
  );
  riser.name = "OpticRailRiser";
  riser.position.set(cx, box.min.y + 0.0005 - h / 2, (box.min.z + box.max.z) / 2);
  riser.layers.mask = adapter.layers.mask;
  master.add(riser);
}

/**
 * A sniper's own scope (the AWP's and the Hunting Rifle's models): its box in `master` space and
 * the parts that make it, for the battle royale, where it is never drawn (owner, 2026-11-29: a
 * scope is found and fitted). The eyepiece ring is modelled into the receiver mesh: it is split
 * off with the scope (without it, it hung in the air over the barrel: a black hoop). Null for a
 * model without one.
 */
export function sniperScope(master: THREE.Object3D) {
  const sc = nodeBox(master, "ScopeGeometry");
  if (!sc) return null;
  const parts: THREE.Object3D[] = [sc.node];
  const receiver = master.getObjectByName("ReceiverGeometry");
  if (receiver) parts.push(...splitInside(master, receiver, sc.box));
  return { box: sc.box, parts };
}

const OWN_SCOPE_RAIL = "ownScopeRail";
/**
 * Take a sniper's own scope out of its model for good (the guns on the ground, whose clones are
 * laid flat without it), remembering where it stood: optics found and fitted later sit there
 * (findMount). Kept in `userData`, so every clone of the model knows it too.
 */
export function stripSniperScope(master: THREE.Object3D) {
  const own = sniperScope(master);
  if (!own) return;
  const b = own.box;
  master.userData[OWN_SCOPE_RAIL] = [(b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2];
  for (const part of own.parts) part.removeFromParent();
}

/**
 * First person only (br-viewmodel.ts): the M4's front sight post laid flat while an optic is
 * fitted (foldedFrontPost). Nobody looks through another player's sight, so the characters'
 * guns keep theirs (and their meshes are not split).
 */
export function foldM4FrontPost(mount: AttachmentMount) {
  const c = nodeBox(mount.master, "CarryHandleGeometry");
  if (!c) return;
  const post = foldedFrontPost(mount.master, c.box, mount.muzzle);
  if (!post) return;
  mount.hide.push(...post.up);
  (mount.show ??= []).push(...post.folded);
}

/** Find the mount frames of a loaded gun (`muzzle`: the barrel tip in master space). */
export function findMount(
  master: THREE.Object3D,
  id: AttachmentGun,
  muzzle: THREE.Vector3,
): AttachmentMount {
  let rail = new THREE.Vector3(),
    bareMuzzle = muzzle.clone();
  const hide: THREE.Object3D[] = [];
  const show: THREE.Object3D[] = [];
  const gone: THREE.Object3D[] = [];
  let suppressor: THREE.Object3D | undefined;
  let ironAim: THREE.Vector3 | undefined;
  let ironFront: THREE.Vector3 | undefined;
  const top = (b: THREE.Box3, y: number) =>
    new THREE.Vector3((b.min.x + b.max.x) / 2, y, (b.min.z + b.max.z) / 2);
  if (id === "ak47") {
    const adapter = master.getObjectByName("OpticRailAdapterGeometry");
    // The side-mount strip down onto the dust cover (once per model).
    if (adapter && !adapter.userData["seated"]) {
      seatOn(master, adapter);
      riserUnder(master, adapter);
      adapter.userData["seated"] = true;
    }
    const r = nodeBox(master, "OpticRailAdapterGeometry");
    if (r) rail = top(r.box, r.box.max.y);
  } else if (id === "m4") {
    const c = nodeBox(master, "CarryHandleGeometry");
    if (c) {
      rail = top(c.box, c.box.min.y);
      hide.push(c.node);
      ironAim = new THREE.Vector3(
        (c.box.min.x + c.box.max.x) / 2,
        c.box.max.y - (c.box.max.y - c.box.min.y) * 0.14,
        c.box.max.z - (c.box.max.z - c.box.min.z) * 0.08,
      );
    }
    const s = nodeBox(master, "SuppressorGeometry");
    if (s) {
      suppressor = s.node;
      // The bare barrel ends where the suppressor begins (its end nearest the receiver).
      const rear =
        Math.abs(s.box.max.z - muzzle.z) > Math.abs(s.box.min.z - muzzle.z)
          ? s.box.max.z
          : s.box.min.z;
      bareMuzzle = new THREE.Vector3(
        (s.box.min.x + s.box.max.x) / 2,
        (s.box.min.y + s.box.max.y) / 2,
        rear,
      );
    }
  } else if (id === "mp5" || id === "spas12") {
    // The MP5's claw mount / the SPAS-12's receiver rail: optics stand on it; hidden without one.
    const r = nodeBox(master, "OpticMountGeometry");
    if (r) {
      rail = top(r.box, r.box.max.y);
      show.push(r.node);
    }
    ironAim = markerAt(master, "RearSightAperture") ?? undefined;
    ironFront = markerAt(master, "FrontSightPost") ?? undefined;
  } else if (id === "deagle") {
    rail = markerAt(master, "OpticRail") ?? rail;
    ironAim = markerAt(master, "RearSightAperture") ?? undefined;
    ironFront = markerAt(master, "FrontSightPost") ?? undefined;
  } else {
    // The AWP and the Hunting Rifle: optics sit where their own scope was, which is never drawn.
    const own = sniperScope(master);
    if (own) {
      rail = top(own.box, own.box.min.y);
      gone.push(...own.parts);
    } else {
      // A model whose scope was taken out for good (stripSniperScope): where it stood.
      const at = master.userData[OWN_SCOPE_RAIL] as number[] | undefined;
      if (at) rail = new THREE.Vector3(at[0], at[1], at[2]);
    }
  }
  return {
    master,
    rail,
    muzzle,
    bareMuzzle,
    hide,
    ...(show.length ? { show } : {}),
    ...(gone.length ? { gone } : {}),
    ...(ironAim ? { ironAim } : {}),
    ...(ironFront ? { ironFront } : {}),
    ...(suppressor ? { suppressor } : {}),
  };
}

/**
 * Where the Laser Sight sits on each gun (owner, 2026-11-29: "prefer mounting the laser sight on
 * the side of the weapon … individually calibrated"), measured on the first-person and world
 * models in the attach-check harness (`--laser`). `at`: its centre's share of the way from the
 * optic rail's point to the bare muzzle; `side`: "left" (the player's side of a long gun, seen
 * in first person, its clamp against the handguard) or "under" (beneath a pistol's frame or a
 * barrel, clamp up); `dy`: the device's centre above the bore line (metres; a side laser's
 * height on the handguard); `inset`: how far its clamp sinks into the surface it meets
 * (metres: a rounded handguard touches a flat clamp along one line only).
 */
export const LASER_MOUNTS: Record<
  AttachmentGun,
  { at: number; side: "left" | "under"; dy: number; inset: number; depth?: number }
> = {
  ak47: { at: 0.62, side: "left", dy: 0.004, inset: 0.0015 },
  m4: { at: 0.58, side: "left", dy: 0.002, inset: 0.0015 },
  awp: { at: 0.42, side: "left", dy: 0, inset: 0.0015 },
  hunting: { at: 0.46, side: "left", dy: 0, inset: 0.0015 },
  mp5: { at: 0.6, side: "left", dy: 0.002, inset: 0.0015 },
  spas12: { at: 0.55, side: "left", dy: -0.006, inset: 0.0015 },
  // (Only the frame within `depth` of the bore counts: not the trigger guard behind it.)
  deagle: { at: 0.62, side: "under", dy: 0, inset: 0.001, depth: 0.03 },
};

/**
 * Put a Laser Sight on a gun (LASER_MOUNTS): turned so its clamp faces the gun, then moved out
 * until no part of the gun within its length and height stands beyond the clamp's face. Adds an
 * `Emitter` point at the lens (the beam's origin, laser-beam.ts); returns it.
 */
function placeLaser(mount: AttachmentMount, id: AttachmentGun, o: THREE.Object3D) {
  const spec = LASER_MOUNTS[id];
  const master = mount.master;
  const u = GUN_UNITS_PER_METRE;
  const rail = mount.rail,
    tip = mount.bareMuzzle;
  // The bore's direction (master space), its left and its up.
  const fwd = new THREE.Vector3().subVectors(tip, rail).setY(0).normalize();
  if (!(fwd.lengthSq() > 0)) fwd.set(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const along = rail.clone().lerp(tip, spec.at);
  const centre = new THREE.Vector3(along.x, tip.y + spec.dy * u, along.z);
  // The device's own frame: clamp face up (+Y), lens towards −Z. Side: the clamp turned to face
  // the gun (+Y → −left); under: as it is.
  const out = spec.side === "left" ? left : up.clone().negate();
  const z = fwd.clone().negate();
  const y = out.clone().negate();
  const x = new THREE.Vector3().crossVectors(y, z);
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const extras = (o.userData ?? {}) as { size?: number[]; emitter?: number[] };
  const size = extras.size ?? [0.031, 0.042, 0.077];
  // The gun's vertices inside the device's footprint (its length along the bore, its width
  // across): the furthest out of them is where the clamp's face goes.
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const halfL = (size[2]! * u) / 2,
    halfW = (size[0]! * u) / 2;
  const across = spec.side === "left" ? up : left;
  let reach = -Infinity;
  master.traverse((c) => {
    if (!(c instanceof THREE.Mesh) || c.userData["attachment"]) return;
    for (let p: THREE.Object3D | null = c; p && p !== master.parent; p = p.parent)
      if (!p.visible || p.userData["attachment"]) return;
    const pos = c.geometry.getAttribute("position");
    m.multiplyMatrices(inv, c.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m).sub(centre);
      if (Math.abs(v.dot(fwd)) > halfL || Math.abs(v.dot(across)) > halfW) continue;
      const r = v.dot(out);
      if (spec.depth !== undefined && r > spec.depth * u) continue;
      reach = Math.max(reach, r);
    }
  });
  if (!Number.isFinite(reach)) reach = 0.02 * u;
  o.position.copy(centre).addScaledVector(out, reach - spec.inset * u);
  o.updateWorldMatrix(false, true);
  const emitter = new THREE.Object3D();
  emitter.name = "Emitter";
  emitter.userData["laserEmitter"] = true;
  const e = extras.emitter ?? [0, -0.0156, -0.0352];
  emitter.position.set(e[0]!, e[1]!, e[2]!);
  o.add(emitter);
  return emitter;
}

/**
 * Fit an optic, a muzzle device and a Laser Sight (any may be null); returns the added objects
 * and the laser's emitter point.
 */
export function fitAttachments(
  mount: AttachmentMount,
  id: AttachmentGun,
  parts: AttachmentParts,
  opticId: ItemId | null,
  muzzleId: ItemId | null,
  options: { shadows?: boolean; skin?: FitSkin } = {},
  laserId: ItemId | null = null,
) {
  const added: THREE.Object3D[] = [];
  let laserEmitter: THREE.Object3D | null = null;
  let opticMesh: THREE.Object3D | null = null,
    opticAim: THREE.Vector3 | null = null;
  const optic = opticId ? (ITEMS[opticId] as OpticDef) : null,
    muzzle = muzzleId ? (ITEMS[muzzleId] as MuzzleDef) : null;
  for (const h of mount.hide) h.visible = !optic;
  for (const h of mount.show ?? []) h.visible = !!optic;
  for (const h of mount.gone ?? []) h.visible = false;
  if (mount.suppressor) mount.suppressor.visible = muzzleId === "silencer";
  const place = (template: THREE.Object3D, at: THREE.Vector3) => {
    const o = template.clone(true);
    o.userData["attachment"] = true;
    o.position.copy(at);
    o.scale.setScalar(GUN_UNITS_PER_METRE);
    if (options.shadows)
      o.traverse((c) => {
        if (c instanceof THREE.Mesh) c.castShadow = true;
      });
    mount.master.add(o);
    added.push(o);
    return o;
  };
  if (optic && parts.has(normPart(optic.mesh))) {
    const o = place(parts.get(normPart(optic.mesh))!, mount.rail);
    skinPart(o, opticId!, id, options.skin ?? null);
    opticMesh = o;
    centreFeet(mount.master, o, mount.rail.z);
    seatOptic(mount.master, o);
    mount.master.updateWorldMatrix(true, true);
    // Aim point: the reticle quad's centre, else the optic's axis at 60 % of its height.
    let aim: THREE.Object3D | undefined;
    o.traverse((c) => {
      if (/aim/i.test(c.name) && c instanceof THREE.Mesh) aim = c;
    });
    const local = new THREE.Vector3();
    if (aim) {
      new THREE.Box3().setFromObject(aim).getCenter(local);
      // The lit reticle and the lens (sight-reticle.ts) in place of the plain red quad.
      if (optic.reticle === "dot") mountReticle(aim as THREE.Mesh, optic.reticle);
    } else {
      const b = new THREE.Box3().setFromObject(o);
      b.getCenter(local).setY(b.min.y + (b.max.y - b.min.y) * 0.6);
    }
    opticAim = mount.master.worldToLocal(local);
  }
  // Devices are built with their rear face at the origin and the barrel axis along −Z.
  const showDevice = muzzle && !(id === "m4" && muzzleId === "silencer");
  if (showDevice && parts.has(normPart(muzzle.mesh)))
    skinPart(
      place(parts.get(normPart(muzzle.mesh))!, id === "m4" ? mount.bareMuzzle : mount.muzzle),
      muzzleId!,
      id,
      options.skin ?? null,
    );
  const laser = laserId ? (ITEMS[laserId] as LaserDef) : null;
  if (laser && parts.has(normPart(laser.mesh))) {
    const o = place(parts.get(normPart(laser.mesh))!, mount.rail);
    laserEmitter = placeLaser(mount, id, o);
  }
  return { added, opticMesh, opticAim, laserEmitter };
}

/**
 * Take fitted attachments off their gun and release what was made for that fitting alone (the
 * lit reticle, sight-reticle.ts). The parts themselves share the templates' geometry and stay.
 */
export function removeAttachments(added: THREE.Object3D[]) {
  for (const o of added) {
    o.removeFromParent();
    releaseReticles(o);
  }
  added.length = 0;
}

/** A character's held gun (authored-character `heldWeapon()`). */
type HeldWeapon = {
  id: AttachmentGun;
  view: { muzzle(): THREE.Vector3; root?: THREE.Object3D };
  master: THREE.Object3D;
  pivot: THREE.Object3D;
};
/** One gun's fitting on a character: what it was fitted for, and the parts added. */
type GunFit = {
  key: string;
  added: THREE.Object3D[];
  mount: AttachmentMount | null;
  /** The fitted Laser Sight's lens point (laser-beam.ts), null without one. */
  emitter: THREE.Object3D | null;
};
/** A character's guns' fittings, each kept on its own gun (in the hands or on the back). */
type CharacterFit = { guns: Map<object, GunFit>; held: object | null };
const characterFits = new WeakMap<object, CharacterFit>();
/** What to fit on one gun. */
export type GunAttachments = {
  optic: ItemId | null;
  muzzle: ItemId | null;
  laser?: ItemId | null;
  skin?: WeaponSkinId | null;
};
function fitsOf(character: object) {
  let f = characterFits.get(character);
  if (!f) characterFits.set(character, (f = { guns: new Map(), held: null }));
  return f;
}
/**
 * Fit one of a character's guns, refitted only when its attachments change. Each gun keeps its
 * own (owner, 2026-12-14: the AWP's scope was gone on a motorbike, where every gun is worn on
 * the back: only the held gun used to be fitted, and drawing another took them off).
 */
function fitGun(
  f: CharacterFit,
  gun: HeldWeapon,
  parts: AttachmentParts | null,
  want: GunAttachments,
) {
  let g = f.guns.get(gun.view);
  if (!g) f.guns.set(gun.view, (g = { key: "", added: [], mount: null, emitter: null }));
  const laser = want.laser ?? null,
    skin = want.skin ?? null;
  const key = `${gun.id}:${want.optic}:${want.muzzle}:${laser}:${skin}`;
  if (key === g.key) return;
  if (!g.mount) {
    // The muzzle live from the model as posed (in the hands or on the back), in its own space.
    gun.master.updateWorldMatrix(true, true);
    const tip = gun.pivot.localToWorld(gun.view.muzzle().clone());
    g.mount = findMount(gun.master, gun.id, gun.master.worldToLocal(tip));
  }
  // (A sniper's own scope stays off while the attachments are still loading.)
  for (const h of g.mount.gone ?? []) h.visible = false;
  if (!parts) return;
  removeAttachments(g.added);
  const r = fitAttachments(
    g.mount,
    gun.id,
    parts,
    want.optic,
    want.muzzle,
    { shadows: true, skin: { id: skin, model: "world" } },
    laser,
  );
  g.added = r.added;
  g.emitter = r.laserEmitter;
  g.key = key;
  // (authored-character.ts OPTIC_FITTED: worn beside a pack, the gun turns its optic out.) Only
  // the snipers: their magazines are short, so they still lie close; a rifle's long magazine
  // would stand it a magazine's depth off the pack.
  if (gun.view.root)
    gun.view.root.userData["opticFitted"] =
      (gun.id === "awp" || gun.id === "hunting") && !!r.opticMesh;
}
/**
 * Other players: fit attachments on the gun a character holds, refitted only when the gun or
 * its attachments change. Call after the character's update (which picks the held gun).
 */
export function fitCharacterGun(
  character: { heldWeapon(): HeldWeapon | null },
  parts: AttachmentParts | null,
  optic: ItemId | null,
  muzzle: ItemId | null,
  laser: ItemId | null = null,
  skin: WeaponSkinId | null = null,
) {
  const held = character.heldWeapon();
  const f = fitsOf(character);
  f.held = held?.view ?? null;
  if (held) fitGun(f, held, parts, { optic, muzzle, laser, skin });
}
/**
 * Fit the long guns a character carries, wherever they are (in the hands or worn on the back:
 * on a bike, a rope or the zip-line every gun is on the back), each with its own attachments.
 * Guns not named keep what they had. Cheap when nothing changed; call each frame.
 */
export function fitCarriedGuns(
  character: { carriedWeapon(id: CarryGunId): HeldWeapon | null },
  parts: AttachmentParts | null,
  guns: Iterable<readonly [CarryGunId, GunAttachments]>,
) {
  const f = fitsOf(character);
  for (const [id, want] of guns) {
    const gun = character.carriedWeapon(id);
    if (gun) fitGun(f, gun, parts, want);
  }
}
type CarryGunId = Exclude<AttachmentGun, "deagle">;

const bared = new WeakSet<THREE.Object3D>();
/**
 * A battle royale character's AWP and Hunting Rifle without their own scope (sniperScope), in
 * the hands or worn on the back (a slung sniper is the same model as the held one, but only the
 * held gun is fitted). Once per model; call each frame.
 */
export function bareSnipers(character: {
  gunMaster(id: "awp" | "hunting"): THREE.Object3D | null;
}) {
  for (const id of ["awp", "hunting"] as const) {
    const master = character.gunMaster(id);
    if (!master || bared.has(master)) continue;
    for (const part of sniperScope(master)?.parts ?? []) part.visible = false;
    bared.add(master);
  }
}

/** The Laser Sight's lens point on the gun a character holds (null: none fitted, or no gun). */
export function characterLaserEmitter(character: object): THREE.Object3D | null {
  const f = characterFits.get(character);
  const e = f?.held ? f.guns.get(f.held)?.emitter : null;
  return e?.parent ? e : null;
}
