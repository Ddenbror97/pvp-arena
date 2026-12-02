import * as THREE from "three";
import { cloneAuthoredModel, retainAuthoredAsset } from "../authored-assets";
import { WORLD_RIFLES } from "../model-assets";
import { applyWeaponSkin } from "../weapon-skin-material";
import type { SkinnableGun } from "../weapon-skins";
import type { GroundGun } from "./rules";

/**
 * The guns on the floor in Bomb Defusal (owner, 2026-12-02: "possible to pick up dead players
 * weapon, like battle royale. click E to pick up"): each a clone of its third-person model laid
 * flat where the room put it, in the skin it was dropped with. A handful at most (one a death,
 * cleared every round), so each is its own object.
 */
type Model = "ak" | "m4" | "awp" | "hunting" | "mp5" | "spas12";

const modelOf = (g: GroundGun): Model =>
  g.primary === "rifle" ? (g.side === "police" ? "m4" : "ak") : g.primary;
const skinGunOf = (m: Model): SkinnableGun => (m === "ak" ? "ak47" : m);

/**
 * A gun model laid flat: its longest side along x, its thinnest up, resting on y = 0 at its
 * centre (whatever axes the third-person model was authored in). As the battle royale's loot.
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
  model.quaternion.premultiply(new THREE.Quaternion().setFromRotationMatrix(basis).invert());
  model.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(model);
  const c = b.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(c.x, b.min.y, c.z));
  const holder = new THREE.Group();
  holder.add(model);
  return holder;
}

export function createGroundGuns(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = "ground-guns";
  scene.add(root);
  const assets = new Map<Model, ReturnType<typeof retainAuthoredAsset>>();
  const sources = new Map<Model, THREE.Object3D>();
  const shown = new Map<
    number,
    { holder: THREE.Group; clone: ReturnType<typeof cloneAuthoredModel> }
  >();
  let stopped = false;
  const want = (m: Model) => {
    if (assets.has(m)) return;
    const asset = retainAuthoredAsset(WORLD_RIFLES[m]);
    assets.set(m, asset);
    asset.ready.then(
      (gltf) => {
        if (!stopped) sources.set(m, gltf.scene);
      },
      () => {},
    );
  };
  return {
    /** Lay out the guns the room sent (none: the floor is clear). */
    sync(guns: readonly GroundGun[] | undefined) {
      const live = new Set<number>();
      for (const g of guns ?? []) {
        live.add(g.id);
        if (shown.has(g.id)) continue;
        const m = modelOf(g);
        want(m);
        const source = sources.get(m);
        if (!source) continue; // Laid out once its model is in (next snapshot).
        const clone = cloneAuthoredModel(source);
        clone.root.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = false;
        });
        const holder = new THREE.Group();
        holder.add(layFlat(clone.root));
        holder.position.set(g.x, g.y + 0.01, g.z);
        holder.rotation.y = g.yaw;
        root.add(holder);
        shown.set(g.id, { holder, clone });
        if (g.skin)
          void applyWeaponSkin(clone.root, skinGunOf(m), g.skin, {
            model: "world",
            tier: "world",
            attachments: true,
          });
      }
      for (const [id, s] of shown)
        if (!live.has(id)) {
          s.holder.removeFromParent();
          s.clone.dispose();
          shown.delete(id);
        }
    },
    dispose() {
      stopped = true;
      for (const s of shown.values()) s.clone.dispose();
      shown.clear();
      root.removeFromParent();
      for (const a of assets.values()) a.release();
      assets.clear();
    },
  };
}
