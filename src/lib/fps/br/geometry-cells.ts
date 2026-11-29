import * as THREE from "three";

/**
 * A mesh that spans the island is never out of view: its one bounding volume covers everything,
 * so every triangle of it goes to the GPU every frame wherever the camera stands. The roads,
 * runways and car parks were one such mesh of 705,146 triangles and the bridges one of 84,602
 * (Intel UHD breakdown, 2026-11-28: 1.6–2.2 ms of 17–21 ms GPU time a frame at four places,
 * most of it for roads behind the player or off screen).
 *
 * `cutIntoCells` cuts a geometry's triangles into square ground cells, each a geometry of its
 * own with its own bounds, so the cells out of view can be skipped. Nothing is moved, added or
 * dropped: every triangle goes to exactly one cell (its centre's), with its vertices as they
 * were, in world coordinates. The cells drawn together are the mesh that was.
 */
export function cutIntoCells(
  geometry: THREE.BufferGeometry,
  /** A cell's side (m). */
  size: number,
  /**
   * Added to each cell's bounds (m): how far the material's vertex shader may move a vertex
   * (the roads rise a little with distance, structures-renderer.ts ROAD_LIFT).
   */
  pad = 0,
): THREE.BufferGeometry[] {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const at = position.array,
    stride = position.itemSize;
  const index = geometry.index?.array ?? null;
  const corners = index ? index.length : position.count;
  // Each triangle's cell (its centre's), and the cells in the order of their keys: the same cut
  // every time. (Typed arrays throughout: the roads are 705,146 triangles, cut while loading.)
  const ordinal = new Map<number, number>();
  const keys: number[] = [];
  const cellOf = new Int32Array(corners / 3);
  let lastKey = NaN,
    last = -1;
  for (let t = 0; t < corners; t += 3) {
    const a = (index ? index[t]! : t) * stride,
      b = (index ? index[t + 1]! : t + 1) * stride,
      c = (index ? index[t + 2]! : t + 2) * stride;
    const cx = Math.floor((at[a]! + at[b]! + at[c]!) / 3 / size),
      cz = Math.floor((at[a + 2]! + at[b + 2]! + at[c + 2]!) / 3 / size);
    const key = (cz + 32768) * 65536 + (cx + 32768);
    if (key !== lastKey) {
      let o = ordinal.get(key);
      if (o === undefined) {
        o = keys.length;
        ordinal.set(key, o);
        keys.push(key);
      }
      lastKey = key;
      last = o;
    }
    cellOf[t / 3] = last;
  }
  // The triangles of each cell, in their order in the mesh.
  const count = new Uint32Array(keys.length + 1);
  for (let n = 0; n < cellOf.length; n++) count[cellOf[n]! + 1]!++;
  for (let k = 0; k < keys.length; k++) count[k + 1]! += count[k]!;
  const start = count.slice(0, keys.length),
    fill = count.slice(0, keys.length);
  const byCell = new Uint32Array(cellOf.length);
  for (let n = 0; n < cellOf.length; n++) byCell[fill[cellOf[n]!]!++] = n;
  const names = Object.keys(geometry.attributes);
  /** Indexed: where a vertex of the mesh is in the cell being made (−1: not in it yet). */
  const slot = index ? new Int32Array(position.count).fill(-1) : null;
  const out: THREE.BufferGeometry[] = [];
  for (const k of keys.map((key, o) => [key, o] as const).sort((x, y) => x[0] - y[0])) {
    const o = k[1];
    const triangles = count[o + 1]! - start[o]!;
    // The cell's vertices, each once, in the order its triangles first use them.
    const from = new Uint32Array(triangles * 3);
    const order = new Uint32Array(triangles * 3);
    let used = 0;
    for (let n = 0; n < triangles; n++) {
      const t = byCell[start[o]! + n]! * 3;
      for (let c = 0; c < 3; c++) {
        const v = index ? index[t + c]! : t + c;
        let s = slot ? slot[v]! : -1;
        if (s < 0) {
          s = used++;
          from[s] = v;
          if (slot) slot[v] = s;
        }
        order[n * 3 + c] = s;
      }
    }
    if (slot) for (let s = 0; s < used; s++) slot[from[s]!] = -1;
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const source = geometry.getAttribute(name) as THREE.BufferAttribute;
      const width = source.itemSize,
        data = source.array;
      const array = new (data.constructor as new (n: number) => THREE.TypedArray)(used * width);
      for (let s = 0; s < used; s++) {
        const p = from[s]! * width;
        for (let c = 0; c < width; c++) array[s * width + c] = data[p + c]!;
      }
      g.setAttribute(name, new THREE.BufferAttribute(array, width, source.normalized));
    }
    if (index) g.setIndex(new THREE.BufferAttribute(order, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    if (pad) {
      g.boundingBox!.expandByScalar(pad);
      g.boundingSphere!.radius += pad;
    }
    out.push(g);
  }
  return out;
}

/**
 * The cells as one object and one draw call: a BatchedMesh, which leaves out the cells whose
 * bounds are outside the view each frame and draws the rest together. (One mesh a cell would be
 * a draw call a cell: about seven microseconds of this page's time each on the owner's laptop,
 * where the frame is bound by exactly that; vehicles, 2026-11-28.) The cells' geometries are
 * copied into the batch and released.
 */
export function batchCells(
  cells: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
): THREE.BatchedMesh {
  let vertices = 0,
    indices = 0;
  for (const g of cells) {
    vertices += g.getAttribute("position").count;
    indices += g.index?.count ?? 0;
  }
  const mesh = new THREE.BatchedMesh(Math.max(1, cells.length), vertices, indices, material);
  mesh.name = name;
  // Cells are left out one by one (the batch's own bounds are the island's: never out of
  // view), and drawn in their own order: opaque ground, nothing to sort.
  mesh.frustumCulled = false;
  mesh.perObjectFrustumCulled = true;
  mesh.sortObjects = false;
  for (const g of cells) {
    mesh.addInstance(mesh.addGeometry(g));
    g.dispose();
  }
  return mesh;
}
