import * as THREE from "three";

/**
 * Meshes that draw alike made one (GPU audit 2026-11-28, RTX 2050: the client is CPU-bound in
 * towns and three's cost is per draw call). A model from a file is one mesh per primitive: a
 * car 40, a rifle on the ground a dozen. Where several of them share a material and nothing
 * else the renderer reads differs, they are the same triangles in fewer calls as one mesh.
 */

export type Attr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** An attribute's values as the shader sees them (quantised and normalised ones made floats). */
export function floats(attr: Attr, size: number): Float32Array {
  const out = new Float32Array(attr.count * size);
  for (let i = 0, o = 0; i < attr.count; i++) {
    out[o++] = attr.getX(i);
    if (size > 1) out[o++] = attr.getY(i);
    if (size > 2) out[o++] = attr.getZ(i);
    if (size > 3) out[o++] = attr.getW(i);
  }
  return out;
}
/** Triangle corners of a geometry (its index, or 0, 1, 2, … without one). */
export function corners(g: THREE.BufferGeometry): ArrayLike<number> {
  if (g.index) return g.index.array;
  const n = g.attributes["position"]!.count;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = i;
  return out;
}
export const mergeable = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = o as THREE.Mesh;
  return (
    m.isMesh === true &&
    !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh &&
    !(m as unknown as THREE.InstancedMesh).isInstancedMesh &&
    !(m as unknown as THREE.BatchedMesh).isBatchedMesh &&
    !Array.isArray(m.material) &&
    !!m.geometry.attributes["position"] &&
    Object.keys(m.geometry.morphAttributes).length === 0
  );
};
/** The attributes a merged mesh carries over (what three's materials read), and their sizes. */
const CARRIED: Record<string, number> = {
  normal: 3,
  tangent: 4,
  uv: 2,
  uv1: 2,
  uv2: 2,
  uv3: 2,
  color: 0, // its own size (3 or 4)
};

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/**
 * Merge the meshes under `parent` that draw alike into one mesh each, in `parent`'s frame.
 * Meshes are merged only when nothing the renderer reads differs between them: the same
 * material, the same set of attributes, the same render order and shadow flags; so the picture
 * is the same triangles drawn in fewer calls. Direct children for which `keep` is true are left
 * alone with everything under them (the wheels), as is anything hidden or not a plain mesh.
 * Returns how many meshes went into how many.
 */
export function mergeParts(
  parent: THREE.Object3D,
  keep: (child: THREE.Object3D) => boolean = () => false,
): { from: number; to: number } {
  parent.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const order: string[] = [];
  const ids = new Map<THREE.Material, number>();
  const visit = (o: THREE.Object3D, top: boolean) => {
    for (const c of o.children) {
      if (!c.visible || (top && keep(c))) continue;
      if (mergeable(c)) {
        const material = c.material as THREE.Material;
        if (!ids.has(material)) ids.set(material, ids.size);
        const names = Object.keys(c.geometry.attributes)
          .filter((n) => n in CARRIED)
          .sort()
          .map((n) => `${n}${c.geometry.attributes[n]!.itemSize}`);
        const key = [
          ids.get(material),
          names.join("+"),
          c.renderOrder,
          c.castShadow,
          c.receiveShadow,
          c.layers.mask,
          c.frustumCulled,
        ].join("|");
        let list = groups.get(key);
        if (!list) {
          groups.set(key, (list = []));
          order.push(key);
        }
        list.push(c);
      }
      visit(c, false);
    }
  };
  visit(parent, true);
  let from = 0;
  for (const key of order) {
    const parts = groups.get(key)!;
    from += parts.length;
    // Merged meshes keep nothing of a part's own state (userData, callbacks): a part that has
    // some stays as it is.
    const first = parts[0]!;
    const names = Object.keys(first.geometry.attributes).filter((n) => n in CARRIED);
    let vertices = 0,
      indices = 0;
    for (const p of parts) {
      vertices += p.geometry.attributes["position"]!.count;
      indices += corners(p.geometry).length;
    }
    const position = new Float32Array(vertices * 3);
    const extra = new Map<string, { array: Float32Array; size: number }>();
    for (const n of names) {
      const size = first.geometry.attributes[n]!.itemSize;
      extra.set(n, { array: new Float32Array(vertices * size), size });
    }
    const index = new Uint32Array(indices);
    let v0 = 0,
      i0 = 0;
    for (const p of parts) {
      const g = p.geometry;
      _m.multiplyMatrices(inverse, p.matrixWorld);
      _n.getNormalMatrix(_m);
      const mirrored = _m.determinant() < 0;
      const count = g.attributes["position"]!.count;
      const pos = floats(g.attributes["position"] as Attr, 3);
      for (let i = 0; i < count; i++) {
        _v.fromArray(pos, i * 3)
          .applyMatrix4(_m)
          .toArray(position, (v0 + i) * 3);
      }
      for (const n of names) {
        const { array, size } = extra.get(n)!;
        const src = floats(g.attributes[n] as Attr, size);
        if (n === "normal") {
          for (let i = 0; i < count; i++)
            _v.fromArray(src, i * 3)
              .applyMatrix3(_n)
              .normalize()
              .toArray(array, (v0 + i) * 3);
        } else if (n === "tangent") {
          for (let i = 0; i < count; i++) {
            _v.fromArray(src, i * 4)
              .transformDirection(_m)
              .toArray(array, (v0 + i) * 4);
            // (A mirrored part's bitangent turns over with it.)
            array[(v0 + i) * 4 + 3] = mirrored ? -src[i * 4 + 3]! : src[i * 4 + 3]!;
          }
        } else array.set(src, v0 * size);
      }
      const tri = corners(g);
      for (let i = 0; i < tri.length; i += 3) {
        // A mirrored part's triangles wind the other way once its transform is baked in.
        index[i0 + i] = v0 + tri[i]!;
        index[i0 + i + 1] = v0 + tri[i + (mirrored ? 2 : 1)]!;
        index[i0 + i + 2] = v0 + tri[i + (mirrored ? 1 : 2)]!;
      }
      v0 += count;
      i0 += tri.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    for (const [n, { array, size }] of extra)
      geometry.setAttribute(n, new THREE.BufferAttribute(array, size));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, first.material);
    // One part: its own name (the light bar's lenses are found by theirs); several: the
    // material's, which is what they have in common.
    mesh.name =
      parts.length === 1 ? first.name : (first.material as THREE.Material).name || first.name;
    mesh.renderOrder = first.renderOrder;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.layers.mask = first.layers.mask;
    mesh.frustumCulled = first.frustumCulled;
    for (const p of parts) {
      // (A part with children of its own keeps them: they hang from the parent now, where
      // they were.)
      for (const child of [...p.children]) parent.attach(child);
      p.removeFromParent();
      p.geometry.dispose();
    }
    parent.add(mesh);
  }
  // The nodes the parts hung from, now empty (a lens's node would be found by its name before
  // the lens itself).
  const prune = (o: THREE.Object3D) => {
    for (const c of [...o.children]) {
      if (o === parent && keep(c)) continue;
      prune(c);
      if (c.children.length === 0 && (c.type === "Object3D" || c.type === "Group") && c.visible)
        c.removeFromParent();
    }
  };
  prune(parent);
  return { from, to: order.length };
}
