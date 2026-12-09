import * as THREE from "three";

/**
 * The thin bars of a building's trim, kept a pixel wide (2026-12-06, owner on Intel UHD after
 * the edge hold, scene-target.ts STEADY.edge: "flimmer is better cross the map but still ALOT of
 * buildings windows that flimmer, not sure if inside around the window frame or from the inside
 * of the building", "its mostly all buildings on the map").
 *
 * It was the frame. A house's windows have a sill, a head and a bar across the glass, its
 * balcony a rail on posts (towns/townkit.py `trims`: 5–12 cm of pale paint on a dark pane or a
 * stone wall), and the near LOD draws them to 70–130 m. At 720p a pixel is 9 cm across at 40 m:
 * past 25–50 m every one of them is thinner than a pixel, and a thing thinner than a pixel is
 * drawn in the rows whose middles it happens to cover and in no others. Each step moves that,
 * so the bar is there, gone and there again, at its full contrast. The edge hold steadies an
 * edge that was drawn a frame ago too (a window's own outline, a roof against the sky); a bar
 * that was not drawn a frame ago has no past to hold. Measured from where the owner's
 * screenshot was taken (Riverwood, 40 m and 92 m from two stone cottages, walking; points whose
 * brightness wanders by more than 4 grey levels with the view followed, edge-walk.mjs): 55 and
 * 284 in the two houses' windows with the hold, 10 and 94 with the trim not drawn at all.
 *
 * So no bar is drawn thinner than a pixel. Where it would be (as seen from where the camera
 * is: its cross-section's width across the line of sight, over its distance), its
 * cross-section is drawn `pixels` wide instead, down to half of that; a bar thinner still is
 * not drawn at all (closed onto its own middle line: no triangle left). A bar a pixel wide is
 * in every frame, and the edge hold then has its past. What a 0.6-pixel bar adds to the
 * picture that way is 1.2 pixels of its colour where anti-aliasing would have shown 0.6: twice
 * too bold at the worst, against all or nothing, by turns, as it was. Nothing is added to a
 * frame (a few vertices' arithmetic, and fewer triangles far off), and nothing nearer than a
 * bar's pixel distance changes at all. On his Intel UHD, the same walk: 234 and 432 such
 * points before (66 and 71 of them wandering by more than 8 grey levels), 135 and 321 after
 * (2 and 24), and a frame's GPU time the same to a tenth of a millisecond in four places.
 *
 * Which parts are bars is found once, as a model's LOD loads (`barAttributes`): a part (the
 * triangles that hang together) at most `across` wide both ways across its length and `long`
 * times as long. A shutter (thin one way only), a fascia, a wall are not, and are drawn as
 * before. For the tiers without MSAA (low, balanced): with it, four samples a pixel catch a
 * bar a quarter of a pixel wide.
 */
export const THIN_BARS = {
  /** A bar's cross-section is at most this across (m), both ways. */
  across: 0.3,
  /**
   * And at least this across, both ways. A strip with no thickness (a line painted on a yard's
   * concrete, one face of something) is not a bar: seen along the ground it is a hundredth of
   * its width high, and would be taken away a dozen metres off. Nor is a wire: the three
   * strands over the military base's wall are 2 cm, half a pixel from 14 m, and without them
   * the wall's top was bare from where it had been a line (drawn or not by turns, as before:
   * what the steadying pass's `behind` share is for). A railing's balusters, 3–4 cm and a
   * hand apart, are bars: a comb finer than the pixels is what flickered most.
   */
  thin: 0.025,
  /** And the bar at least this many times as long as its cross-section is across. */
  long: 3,
  /**
   * The width (pixels) a bar is drawn at where it would be thinner, down to half of it; under
   * that it is not drawn. 1.2: a bar exactly a pixel wide still misses a row's middle now and
   * then (its edges are not on the pixel grid), one a fifth wider never does.
   */
  pixels: 1.2,
} as const;

/** Attribute names: a bar's two half sides (model units), and the vertex's place along each. */
export const BAR_A = "_barA";
export const BAR_B = "_barB";

/** Half the height (pixels) of the picture being drawn: one uniform for every patched shader. */
export const barView = { value: 360 };
const viewport = new THREE.Vector4();
/** Keep `barView` the height of what `object` is drawn into (its own draws, and its fading twin's). */
export function trackBarView(object: THREE.Object3D) {
  const before = object.onBeforeRender;
  object.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    barView.value = renderer.getCurrentViewport(viewport).w / 2;
    before.call(this, renderer, scene, camera, geometry, material, group);
  };
}

/** Whether a material's parts are looked through for bars: the buildings' painted trim. */
export function hasTrim(material: THREE.Material): boolean {
  return /-paint$/.test(material.name) || material.name === "Window trim";
}

/**
 * Models that are nothing but bars, held to the rule whole and at every LOD (2026-12-07, the
 * owner's call left open on 2026-12-06: "for MY call fix whats best").
 *
 * `lot-rail`, the post-and-rail fence round the house lots: two rails of 8 x 9 cm and a post,
 * 1,564 of them placed, the same 36 triangles from its near LOD to its far one at 350 to 500 m.
 * At 720p a rail is under a pixel from 45 m, so over most of the distance it was drawn at it
 * was a line that came and went with every step: on the owner's Intel UHD, 8 to 10 % of what
 * still flickered looking round a street of houses and 1 to 2 % of it walking
 * (claude/thin-trim-door-linings-2026-12-06.md). Under the rule a rail is a line 1.2 pixels
 * wide from where it would be thinner and is not drawn from where it would be under 0.6 of
 * one: from about 70 m at 720p, further on a bigger picture. A fence that far off is not
 * something to stand behind or to find a way by, and with MSAA (the high tier) it is drawn as
 * before.
 *
 * Not `lot-planks` (a plank fence is a wall of boards: closed, it would be a gap in a garden's
 * edge 72 m off), nor anything a player can hide behind.
 *
 * And the steel ones (2026-12-08, owner: "all metal fences flimmer while running"): `lot-bars`,
 * the suburbs' and the coast's lot fence, eleven round steel bars 1.6–1.8 by 2.9 cm between two
 * posts of 8 by 9.6 cm (407 placed), and `crowd-barrier`, a frame of seventeen 1.8 by 3.2 cm
 * uprights (12 placed). Their bars are under `THIN_BARS.thin`, the trim's least bar, so nothing
 * of them was held: a bar 1.8 cm across is under a pixel from 10 m at 720p, and a fence of
 * eleven of them was a comb of lines coming and going at every step from there to the far LOD.
 * Here the least is the model's own (the value: m across, both ways), so its wires are bars
 * too: a line 1.2 pixels wide from where they would be thinner, gone from where they would be
 * under 0.6 (about 13 m at 661 rows seen square, further along the fence); the posts as the
 * rail fence's. Neither stops a shot or a look (static-world.ts seeThrough): what goes is a
 * glint of wire, not cover. (Their far LODs' wires are flat strips with no thickness: no bar,
 * drawn as before, edge on from the ground.)
 */
export const BAR_MODELS: ReadonlyMap<string, number> = new Map([
  ["lot-rail", THIN_BARS.thin],
  ["lot-bars", 0.012],
  ["crowd-barrier", 0.012],
]);

type Bars = {
  /** `BAR_A`, `BAR_B`: per vertex (h1, α) and (h2, β); all zero for a vertex of no bar. */
  a: THREE.BufferAttribute;
  b: THREE.BufferAttribute;
  /** Parts found to be bars, and the vertices in them. */
  bars: number;
  vertices: number;
};

/** A geometry's vertices in metres (`toMetres`: its mesh's matrix), x, y, z each. */
function metres(position: THREE.BufferAttribute, toMetres: THREE.Matrix4) {
  const n = position.count;
  const e = toMetres.elements;
  const at = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    at[i * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    at[i * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    at[i * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
  }
  return at;
}

/**
 * The bars among a geometry's parts: each one's vertices and its frame (`barFrame`), in
 * metres. A part is the vertices joined by triangles or standing on the same spot (to a
 * millimetre: a box's faces have vertices of their own).
 */
export function findBars(
  geometry: THREE.BufferGeometry,
  toMetres: THREE.Matrix4,
  /** A frame's sides, per vertex (splitFrames; −1: none): each side a part of its own. */
  sides: Int32Array | null = null,
  /** The least a bar is across, both ways (m): the trim's, or a BAR_MODELS model's own. */
  thin: number = THIN_BARS.thin,
) {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!position || position.itemSize !== 3) return [];
  const n = position.count;
  const at = metres(position, toMetres);
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const join = (i: number, j: number) => {
    const a = find(i),
      b = find(j);
    if (a !== b) parent[a] = b;
  };
  const spot = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(at[i * 3]! * 1000)},${Math.round(at[i * 3 + 1]! * 1000)},${Math.round(at[i * 3 + 2]! * 1000)}`;
    const first = spot.get(key);
    if (first === undefined) spot.set(key, i);
    else join(i, first);
  }
  const index = geometry.getIndex();
  const corners = index ? index.count : n;
  const corner = (k: number) => (index ? index.getX(k) : k);
  for (let k = 0; k + 2 < corners; k += 3) {
    join(corner(k), corner(k + 1));
    join(corner(k), corner(k + 2));
  }
  const parts = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = parts.get(root);
    if (list) list.push(i);
    else parts.set(root, [i]);
  }
  const bars: Array<{ part: number[]; frame: NonNullable<ReturnType<typeof barFrame>> }> = [];
  for (const part of parts.values()) {
    const frame = barFrame(at, part, thin);
    if (frame) {
      bars.push({ part, frame });
      continue;
    }
    // A frame's sides stand on the same spots where they meet: one part, each side a bar.
    if (!sides || sides[part[0]!]! < 0) continue;
    const bySide = new Map<number, number[]>();
    for (const i of part) {
      const list = bySide.get(sides[i]!);
      if (list) list.push(i);
      else bySide.set(sides[i]!, [i]);
    }
    for (const [side, list] of bySide) {
      const f = side >= 0 ? barFrame(at, list, thin) : null;
      if (f) bars.push({ part: list, frame: f });
    }
  }
  return bars;
}

/**
 * The window frames that are four bars meeting at the corners (2026-12-07, owner on Intel UHD:
 * "the last window flimmer … the white window frames", the brick stores by the airfield's
 * quonset; "audit cross map"). art/blender/br/cut_windows.mjs frames each window it cut with
 * four boxes 5 cm wide round the glass, and the file's weld joins them where they meet: one part
 * the size of the window, which is no bar, so `findBars` passed every such frame by. At 720p a
 * 5 cm side is under a pixel from 30 m, and the near LOD is drawn to 150 m and beyond: the
 * frames blinked.
 *
 * Here a part that is no bar but a flat ring (thin through, at least `FRAME_MIN` across both
 * ways, with nothing over its middle) is cut into its sides: each triangle goes to the side it
 * runs along (a top or bottom side's faces are wider than tall, a left or right one's taller
 * than wide; a face as wide as tall goes to the side it is nearest), and if every side is then
 * a bar on its own, the vertices two sides share get a copy each, so each side can be drawn a
 * pixel wide on its own middle line. Returns the geometry to draw (the same one when nothing
 * was cut) and each vertex's side (null: none).
 */
export const FRAME_MIN = 0.3;
export function splitFrames(
  geometry: THREE.BufferGeometry,
  toMetres: THREE.Matrix4,
): { geometry: THREE.BufferGeometry; sides: Int32Array | null } {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  const index = geometry.getIndex();
  if (!position || position.itemSize !== 3 || !index) return { geometry, sides: null };
  const n = position.count;
  const at = metres(position, toMetres);
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const join = (i: number, j: number) => {
    const a = find(i),
      b = find(j);
    if (a !== b) parent[a] = b;
  };
  const spot = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(at[i * 3]! * 1000)},${Math.round(at[i * 3 + 1]! * 1000)},${Math.round(at[i * 3 + 2]! * 1000)}`;
    const first = spot.get(key);
    if (first === undefined) spot.set(key, i);
    else join(i, first);
  }
  const ix = index.array;
  for (let k = 0; k + 2 < index.count; k += 3) {
    join(ix[k]!, ix[k + 1]!);
    join(ix[k]!, ix[k + 2]!);
  }
  // Each part's vertices and triangles.
  const parts = new Map<number, { verts: number[]; tris: number[] }>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const p = parts.get(r);
    if (p) p.verts.push(i);
    else parts.set(r, { verts: [i], tris: [] });
  }
  for (let k = 0; k + 2 < index.count; k += 3) parts.get(find(ix[k]!))!.tris.push(k);
  const side = new Int32Array(n).fill(-1);
  const newIndex = Array.from(ix);
  const copies: number[] = [];
  const copyOf = new Map<number, number>();
  let sides = 0;
  for (const { verts, tris } of parts.values()) {
    if (tris.length < 8 || barFrame(at, verts)) continue;
    const found = frameSides(at, ix, verts, tris);
    if (!found) continue;
    const members = endsToTheirSides(at, ix, found);
    if (!members) continue;
    for (const list of members) {
      const id = sides++;
      for (const k of list)
        for (let c = 0; c < 3; c++) {
          const v = ix[k + c]!;
          if (side[v] === -1 || side[v] === id) {
            side[v] = id;
            continue;
          }
          // Shared with a side already given it: this side's own copy.
          const key = v * 1048576 + id;
          let copy = copyOf.get(key);
          if (copy === undefined) {
            copy = n + copies.length / 2;
            copies.push(v, id);
            copyOf.set(key, copy);
          }
          newIndex[k + c] = copy;
        }
    }
  }
  if (!sides) return { geometry, sides: null };
  const extra = copies.length / 2;
  // Every attribute copied out whole (it may be interleaved: meshopt's files are), with the
  // copies' values after the vertices they copy.
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const a = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    // An instanced attribute is one value for every instance, not the vertices' (where the
    // building stands: building-weather.ts places it before the trim is cut, interior-style
    // buildings first). Copied as a vertex's, it gave every vertex but the first no value, and
    // the cut trim drew black. Kept as it is.
    if (
      (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute ||
      (a instanceof THREE.InterleavedBufferAttribute &&
        a.data instanceof THREE.InstancedInterleavedBuffer)
    ) {
      out.setAttribute(name, a);
      continue;
    }
    const size = a.itemSize;
    const src = a.array as THREE.TypedArray;
    const Kind = src.constructor as new (n: number) => THREE.TypedArray;
    const dst = new Kind((n + extra) * size);
    const stride = a instanceof THREE.InterleavedBufferAttribute ? a.data.stride : size;
    const offset = a instanceof THREE.InterleavedBufferAttribute ? a.offset : 0;
    for (let i = 0; i < n + extra; i++) {
      const from = i < n ? i : copies[(i - n) * 2]!;
      for (let c = 0; c < size; c++) dst[i * size + c] = src[from * stride + offset + c]!;
    }
    out.setAttribute(name, new THREE.BufferAttribute(dst, size, a.normalized));
  }
  out.setIndex(
    n + extra > 65535 ? newIndex : new THREE.BufferAttribute(Uint16Array.from(newIndex), 1),
  );
  for (const g of geometry.groups) out.addGroup(g.start, g.count, g.materialIndex);
  out.name = geometry.name;
  out.userData = { ...geometry.userData };
  const all = new Int32Array(n + extra);
  all.set(side);
  for (let e = 0; e < extra; e++) all[n + e] = copies[e * 2 + 1]!;
  return { geometry: out, sides: all };
}

/** The vertices a list of triangles uses. */
function vertsOf(ix: ArrayLike<number>, list: readonly number[]): number[] {
  const own = new Set<number>();
  for (const k of list) for (let c = 0; c < 3; c++) own.add(ix[k + c]!);
  return [...own];
}

/**
 * A frame's sides, each a bar (null: one is not). A side made only of the others' ends goes to
 * the sides whose ends they are: a door's frame has no bottom, and its posts' feet, faces wider
 * than tall, were a side of their own, two specks a door's width apart (each face to the side
 * whose box holds its middle, to a millimetre).
 */
function endsToTheirSides(
  at: ArrayLike<number>,
  ix: ArrayLike<number>,
  sides: number[][],
): number[][] | null {
  const bar = sides.map((list) => !!barFrame(at, vertsOf(ix, list)));
  if (bar.every(Boolean)) return sides;
  const boxes = sides.map((list, s) => {
    if (!bar[s]) return null;
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (const i of vertsOf(ix, list))
      for (let c = 0; c < 3; c++) {
        lo[c] = Math.min(lo[c]!, at[i * 3 + c]! - 0.001);
        hi[c] = Math.max(hi[c]!, at[i * 3 + c]! + 0.001);
      }
    return { lo, hi };
  });
  const out = sides.map((list, s) => (bar[s] ? [...list] : []));
  for (let s = 0; s < sides.length; s++) {
    if (bar[s]) continue;
    for (const k of sides[s]!) {
      const mid = [0, 1, 2].map(
        (c) => (at[ix[k]! * 3 + c]! + at[ix[k + 1]! * 3 + c]! + at[ix[k + 2]! * 3 + c]!) / 3,
      );
      const to = boxes.findIndex((b) => !!b && mid.every((m, c) => m >= b.lo[c]! && m <= b.hi[c]!));
      if (to < 0) return null;
      out[to]!.push(k);
    }
  }
  const kept = out.filter((list, s) => bar[s] && list.length);
  return kept.length >= 2 && kept.every((list) => barFrame(at, vertsOf(ix, list))) ? kept : null;
}

/**
 * A part's triangles by the side of its frame they run along (top, bottom, left, right; any
 * of them may be empty), or null if the part is no flat ring.
 */
function frameSides(
  at: ArrayLike<number>,
  ix: ArrayLike<number>,
  verts: readonly number[],
  tris: readonly number[],
): number[][] | null {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const i of verts)
    for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c]!, at[i * 3 + c]!);
      hi[c] = Math.max(hi[c]!, at[i * 3 + c]!);
    }
  const size = [0, 1, 2].map((c) => hi[c]! - lo[c]!);
  const through = size.indexOf(Math.min(...size));
  if (size[through]! > THIN_BARS.across) return null;
  const [u, v] = [0, 1, 2].filter((c) => c !== through) as [number, number];
  if (size[u]! < FRAME_MIN || size[v]! < FRAME_MIN) return null;
  const um = (lo[u]! + hi[u]!) / 2,
    vm = (lo[v]! + hi[v]!) / 2;
  const out: number[][] = [[], [], [], []];
  for (const k of tris) {
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (let c = 0; c < 3; c++) {
      const i = ix[k + c]!;
      u0 = Math.min(u0, at[i * 3 + u]!);
      u1 = Math.max(u1, at[i * 3 + u]!);
      v0 = Math.min(v0, at[i * 3 + v]!);
      v1 = Math.max(v1, at[i * 3 + v]!);
    }
    // Nothing over the middle: a ring, not a panel.
    if (u0 < um && u1 > um && v0 < vm && v1 > vm) return null;
    const du = u1 - u0,
      dv = v1 - v0;
    const cu = (u0 + u1) / 2,
      cv = (v0 + v1) / 2;
    let s: number;
    if (dv < du - 1e-4) s = cv < vm ? 0 : 1;
    else if (du < dv - 1e-4) s = cu < um ? 2 : 3;
    else {
      const d = [cv - lo[v]!, hi[v]! - cv, cu - lo[u]!, hi[u]! - cu];
      s = d.indexOf(Math.min(...d));
    }
    out[s]!.push(k);
  }
  return out.filter((l) => l.length).length >= 2 ? out.filter((l) => l.length) : null;
}

/**
 * The bars among a geometry's parts, as the two attributes the shader reads (null: none).
 *
 * `toMetres`: the mesh's own matrix (a quantized model's positions are whole numbers, its
 * node's scale in the matrix). Each vertex of a bar gets the bar's two half sides h1 and h2
 * (vectors, in the geometry's units) and where it stands across them (α, β from −1 to 1): it is
 * α·h1 + β·h2 off the bar's middle line.
 */
export function barAttributes(
  geometry: THREE.BufferGeometry,
  toMetres: THREE.Matrix4,
  sides: Int32Array | null = null,
  thin: number = THIN_BARS.thin,
): Bars | null {
  const found = findBars(geometry, toMetres, sides, thin);
  if (!found.length) return null;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const n = position.count;
  const at = metres(position, toMetres);
  // Metres back to the geometry's units (vectors: the matrix's 3 × 3, inverted).
  const back = new THREE.Matrix3().setFromMatrix4(toMetres).invert().elements;
  const ints = position.array instanceof Int16Array && position.normalized;
  const a = ints ? new Int16Array(n * 4) : new Float32Array(n * 4);
  const b = ints ? new Int16Array(n * 4) : new Float32Array(n * 4);
  // (A normalized whole number reads as itself over 32767 in the shader, as the positions do.)
  const unit = ints ? 32767 : 1;
  const store = (v: number) => (ints ? Math.max(-32767, Math.min(32767, Math.round(v * unit))) : v);
  let vertices = 0;
  for (const { part, frame } of found) {
    const { centre, e1, e2, a: wide1, b: wide2 } = frame;
    // The half sides in the geometry's units.
    const h = (
      [
        [e1, wide1],
        [e2, wide2],
      ] as const
    ).map(([dir, size]) => {
      const x = dir[0] * size,
        y = dir[1] * size,
        z = dir[2] * size;
      const half = [
        store(back[0]! * x + back[3]! * y + back[6]! * z),
        store(back[1]! * x + back[4]! * y + back[7]! * z),
        store(back[2]! * x + back[5]! * y + back[8]! * z),
      ];
      // (Rounded to nothing, in a model whose units are coarse: its largest part, one step.)
      if (ints && !half[0] && !half[1] && !half[2]) {
        const m = [Math.abs(x), Math.abs(y), Math.abs(z)];
        const k = m.indexOf(Math.max(...m));
        half[k] = Math.sign([x, y, z][k]!) || 1;
      }
      return half as [number, number, number];
    });
    for (const i of part) {
      const dx = at[i * 3]! - centre[0],
        dy = at[i * 3 + 1]! - centre[1],
        dz = at[i * 3 + 2]! - centre[2];
      const alpha = (dx * e1[0] + dy * e1[1] + dz * e1[2]) / wide1;
      const beta = (dx * e2[0] + dy * e2[1] + dz * e2[2]) / wide2;
      a.set([h[0]![0], h[0]![1], h[0]![2], store(Math.max(-1, Math.min(1, alpha)))], i * 4);
      b.set([h[1]![0], h[1]![1], h[1]![2], store(Math.max(-1, Math.min(1, beta)))], i * 4);
    }
    vertices += part.length;
  }
  return {
    a: new THREE.BufferAttribute(a, 4, ints),
    b: new THREE.BufferAttribute(b, 4, ints),
    bars: found.length,
    vertices,
  };
}

type Vec = readonly [number, number, number];
const cross = (p: Vec, q: Vec): Vec => [
  p[1] * q[2] - p[2] * q[1],
  p[2] * q[0] - p[0] * q[2],
  p[0] * q[1] - p[1] * q[0],
];
const unitOf = (p: Vec): Vec => {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};

/**
 * A part's frame if it is a bar: its middle (a point of its middle line), the two directions
 * across it (`e1` level, `e2` the other; for an upright bar the model's x and z) and its half
 * widths along them (m). Tried along the model's axes first (a box built square to them, as
 * the kit's are: exact), then along the line between its two farthest ends (a sloped rail).
 */
export function barFrame(
  at: ArrayLike<number>,
  part: readonly number[],
  thin: number = THIN_BARS.thin,
): { centre: Vec; axis: Vec; e1: Vec; e2: Vec; a: number; b: number; length: number } | null {
  if (part.length < 3) return null;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const i of part)
    for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c]!, at[i * 3 + c]!);
      hi[c] = Math.max(hi[c]!, at[i * 3 + c]!);
    }
  const size = [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!];
  const longest = size.indexOf(Math.max(...size));
  const candidates: Vec[] = [[longest === 0 ? 1 : 0, longest === 1 ? 1 : 0, longest === 2 ? 1 : 0]];
  // Its own longest line: from the vertex farthest from the box's middle to the one farthest
  // from that (a sloped bar's two ends, to within its own thickness).
  const mid = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
  const farthest = (from: ArrayLike<number>) => {
    let best = part[0]!,
      d = -1;
    for (const i of part) {
      const q = Math.hypot(
        at[i * 3]! - from[0]!,
        at[i * 3 + 1]! - from[1]!,
        at[i * 3 + 2]! - from[2]!,
      );
      if (q > d) {
        d = q;
        best = i;
      }
    }
    return best;
  };
  const p = farthest(mid);
  const q = farthest([at[p * 3]!, at[p * 3 + 1]!, at[p * 3 + 2]!]);
  const line: Vec = [
    at[q * 3]! - at[p * 3]!,
    at[q * 3 + 1]! - at[p * 3 + 1]!,
    at[q * 3 + 2]! - at[p * 3 + 2]!,
  ];
  const reach = Math.hypot(...line);
  if (reach > 1e-6) {
    // (Corner to opposite corner is off the bar's line by its own thickness: the line is
    // between the middles of its two ends, the vertices within a tenth of its length of each.)
    const rough = unitOf(line);
    const from = [0, 0, 0, 0] as [number, number, number, number],
      to = [0, 0, 0, 0] as [number, number, number, number];
    for (const i of part) {
      const t =
        (at[i * 3]! - at[p * 3]!) * rough[0] +
        (at[i * 3 + 1]! - at[p * 3 + 1]!) * rough[1] +
        (at[i * 3 + 2]! - at[p * 3 + 2]!) * rough[2];
      const end = t < 0.1 * reach ? from : t > 0.9 * reach ? to : null;
      if (!end) continue;
      end[0] += at[i * 3]!;
      end[1] += at[i * 3 + 1]!;
      end[2] += at[i * 3 + 2]!;
      end[3]++;
    }
    const own: Vec =
      from[3] && to[3]
        ? [
            to[0] / to[3] - from[0] / from[3],
            to[1] / to[3] - from[1] / from[3],
            to[2] / to[3] - from[2] / from[3],
          ]
        : line;
    if (Math.hypot(...own) > 1e-6) candidates.push(unitOf(own));
  }
  for (const axis of candidates) {
    // Level across the bar, and the other way; an upright bar: the model's x and z.
    const e1 = Math.abs(axis[1]) < 0.99 ? unitOf(cross(axis, [0, 1, 0])) : ([1, 0, 0] as Vec);
    const e2 = unitOf(cross(axis, e1));
    // Its extent along each of the three directions. (In locals, every vertex the same three
    // sums: an array of the three directions and a closure over them per vertex were most of
    // a streamed LOD's garbage, memory and garbage collection audit 2026-12-09.)
    let lo0 = Infinity,
      hi0 = -Infinity,
      lo1 = Infinity,
      hi1 = -Infinity,
      lo2 = Infinity,
      hi2 = -Infinity;
    for (let v = 0; v < part.length; v++) {
      const i = part[v]!;
      const x = at[i * 3]!,
        y = at[i * 3 + 1]!,
        z = at[i * 3 + 2]!;
      const t0 = x * axis[0] + y * axis[1] + z * axis[2],
        t1 = x * e1[0] + y * e1[1] + z * e1[2],
        t2 = x * e2[0] + y * e2[1] + z * e2[2];
      lo0 = Math.min(lo0, t0);
      hi0 = Math.max(hi0, t0);
      lo1 = Math.min(lo1, t1);
      hi1 = Math.max(hi1, t1);
      lo2 = Math.min(lo2, t2);
      hi2 = Math.max(hi2, t2);
    }
    const length = hi0 - lo0;
    const a = (hi1 - lo1) / 2,
      b = (hi2 - lo2) / 2;
    const across = 2 * Math.max(a, b);
    if (across > THIN_BARS.across || 2 * Math.min(a, b) < thin || length < THIN_BARS.long * across)
      continue;
    const along = (lo0 + hi0) / 2,
      c1 = (lo1 + hi1) / 2,
      c2 = (lo2 + hi2) / 2;
    return {
      centre: [
        axis[0] * along + e1[0] * c1 + e2[0] * c2,
        axis[1] * along + e1[1] * c1 + e2[1] * c2,
        axis[2] * along + e1[2] * c1 + e2[2] * c2,
      ],
      axis,
      e1,
      e2,
      a,
      b,
      length,
    };
  }
  return null;
}

/**
 * How many times its own width a bar's cross-section is drawn: 1 where it is `pixels` wide or
 * more, up to 2 (so it is `pixels` wide) down to half of that, and 0 under it. `px`: its width
 * as seen, in pixels. (The shader's rule, for the tests and the tools.)
 */
export function barScale(px: number, pixels: number = THIN_BARS.pixels) {
  return px >= pixels ? 1 : px >= 0.5 * pixels ? pixels / px : 0;
}

/**
 * A bar's width as seen (m): its cross-section, `a` by `b` half sides along `e1` and `e2`,
 * across the line of sight `v` (a unit vector from the eye to the bar) and the bar's own line.
 */
export function barWidth(v: Vec, e1: Vec, e2: Vec, a: number, b: number) {
  const c1 = v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2],
    c2 = v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2];
  return (2 * (a * Math.abs(c2) + b * Math.abs(c1))) / Math.max(1e-4, Math.hypot(c1, c2));
}

/**
 * The middle LOD's window rims, taken off (2026-12-07, the same audit as `splitFrames`).
 * cut_windows.mjs drew each window it cut on its building's middle LOD as dark glass in a white
 * rim 6 cm wide, flat on the wall ("Window glass and frames": five models, 167 placed). That LOD
 * is drawn from 220 m, where 6 cm is a tenth of a pixel: the rims were white specks that came
 * and went with every step, and no rule can draw a flat strip a pixel wide (seen along the wall
 * it would be a sheet). Without MSAA they are left out; the near LOD's frames, held to the bar
 * rule, are not drawn at that distance either, so the window looks the same on both sides of
 * the change of LOD. Returns the geometry without its light triangles (the same one if none).
 */
export const RIM_MATERIAL = "Window glass and frames";
export function dropRims(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const colour = geometry.getAttribute("color") as
    THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  const index = geometry.getIndex();
  if (!colour || !index) return geometry;
  const light = (i: number) =>
    0.2126 * colour.getX(i) + 0.7152 * colour.getY(i) + 0.0722 * colour.getZ(i) > 0.5;
  const kept: number[] = [];
  const ix = index.array;
  for (let k = 0; k + 2 < index.count; k += 3)
    if (!(light(ix[k]!) && light(ix[k + 1]!) && light(ix[k + 2]!)))
      kept.push(ix[k]!, ix[k + 1]!, ix[k + 2]!);
  if (kept.length === index.count) return geometry;
  const out = geometry.clone();
  out.setIndex(kept);
  out.clearGroups();
  return out;
}

/**
 * The two attributes for a mesh with no bars in it, drawn with the trim's shader all the same:
 * nothing, once for every instance (as building-weather.ts places a building: an instanced
 * attribute that never steps on). Without them the shader would read whatever value the last
 * draw to use that attribute slot left behind.
 */
export function noBars(): [THREE.BufferAttribute, THREE.BufferAttribute] {
  const none = () => new THREE.InstancedBufferAttribute(new Float32Array(4), 4, false, 1 << 24);
  return [none(), none()];
}

const patched = new WeakSet<THREE.Material>();

/**
 * The shader's side: a bar's vertices moved along their offsets from its middle line, so the
 * bar is `THIN_BARS.pixels` wide where it would be thinner, and nothing under half of that.
 * Call it after the material's own patches; its `onBeforeCompile` and `customProgramCacheKey`
 * are kept and extended. Every mesh drawn with it carries the two attributes (`noBars` where it
 * has no bar); a batch of far LODs, which has no room for them, is drawn without the rule.
 */
export function applyThinBars(material: THREE.Material) {
  if (patched.has(material)) return;
  patched.add(material);
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms["uBrBarView"] = barView;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        #ifndef USE_BATCHING
          attribute vec4 ${BAR_A};
          attribute vec4 ${BAR_B};
          uniform float uBrBarView;
        #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifndef USE_BATCHING
        if ( ! isOrthographic && dot( ${BAR_A}.xyz, ${BAR_A}.xyz ) > 0.0 ) {
          // (This vertex off its bar's middle line, and that line's point beside it.)
          vec3 brBarOff = ${BAR_A}.xyz * ${BAR_A}.w + ${BAR_B}.xyz * ${BAR_B}.w;
          #ifdef USE_INSTANCING
            mat4 brBarTo = modelViewMatrix * instanceMatrix;
          #else
            mat4 brBarTo = modelViewMatrix;
          #endif
          vec3 brBarAt = ( brBarTo * vec4( transformed - brBarOff, 1.0 ) ).xyz;
          vec3 brBar1 = mat3( brBarTo ) * ${BAR_A}.xyz, brBar2 = mat3( brBarTo ) * ${BAR_B}.xyz;
          float brBarFar = length( brBarAt );
          vec3 brBarSee = brBarAt / brBarFar;
          float brBarL1 = length( brBar1 ), brBarL2 = length( brBar2 );
          float brBarC1 = dot( brBarSee, brBar1 ) / brBarL1, brBarC2 = dot( brBarSee, brBar2 ) / brBarL2;
          // Its cross-section across the line of sight (m), and that in pixels at its distance.
          float brBarWide = 2.0 * ( brBarL1 * abs( brBarC2 ) + brBarL2 * abs( brBarC1 ) ) / max( 1e-4, length( vec2( brBarC1, brBarC2 ) ) );
          float brBarPx = brBarWide * projectionMatrix[ 1 ][ 1 ] * uBrBarView / brBarFar;
          float brBarScale = brBarPx >= ${THIN_BARS.pixels.toFixed(2)} ? 1.0 : brBarPx >= ${(THIN_BARS.pixels / 2).toFixed(2)} ? ${THIN_BARS.pixels.toFixed(2)} / brBarPx : 0.0;
          transformed += brBarOff * ( brBarScale - 1.0 );
        }
        #endif`,
      );
  };
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|br-thin-bars-v1`;
  };
  material.needsUpdate = true;
}
