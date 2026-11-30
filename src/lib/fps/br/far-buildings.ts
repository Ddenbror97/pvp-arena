import * as THREE from "three";
import {
  meanWear,
  PAINT_UNIFORMS,
  PAINT_WALL,
  PLAIN_WALL,
  type BuildingWeather,
} from "./building-weather";
import { finishGlass, splitGlass } from "./facade-glass";
import type { Placement } from "./layout";

/**
 * Buildings beyond their draw distance (render audit 2026-11-15). A building's far LOD ends at
 * 2.5–4 km (props-renderer.ts RINGS); from the plane more than half of the island's 7,000
 * buildings were past it and whole towns appeared out of nothing. Drawing their far LODs to the
 * horizon is two million triangles. Instead every building gets a proxy, all of them in ONE
 * static mesh and one draw call:
 *
 *  - The proxy is cut from the model's own far LOD: its footprint as a small grid whose corners
 *    take the height of the roof above them, with walls down to the ground round the edge. A
 *    gabled house keeps its ridge, a tower its height, a hall its long flat roof; roof and
 *    walls take the far LOD's own mean colours, and are drawn as the far LOD draws them: the
 *    share of them that is glass apart from the wall (facade-glass.ts), and the wall in its
 *    placement's paint and the tone of its wear (building-weather.ts). (Until 2026-11-30 a
 *    proxy was its mean colour lit as one plain wall, in no paint: where the far LOD took
 *    over, a street of houses changed colour and a tower's sunlit side went dark. Owner:
 *    "buildings … painted … as the player approaches".)
 *  - It stands exactly where the placement does (the same position and quarter turn), and is
 *    drawn only while the model itself is not: the props' LOD pass marks each placement it
 *    draws (`setDrawn`), and the vertex shader folds a marked building's proxy into a point. One
 *    decision for both, so a building is never drawn twice and never not at all.
 *
 *    (Until 2026-11-23 the shader folded by the camera's distance this frame, while the model's
 *    far LOD is chosen by a pass that starts every 8 m of movement and is spread over frames:
 *    two clocks. Coming in, a building's proxy went the moment the camera crossed its ring and
 *    its model came a pass later: gone for up to 0.3 s under the canopy, and 0.1–0.2 s for every
 *    building the plane brings into range, a ring of blinking buildings 1.5–4 km out. Going away
 *    both were drawn, one through the other. Owner, 2026-11-23: "blinking/flicker buildings on
 *    distance … in the airplane/parachute".)
 *
 * Far scenery only: no proxy is ever shown within a ring (1.5 km at the least), so nothing in
 * the fight range changes, and nothing here has collision.
 */
export const FAR_BUILDINGS = {
  /** Ring classes that get a proxy. */
  classes: ["building", "dwelling", "shop", "outbuilding", "hero", "structure"],
  /** Metres of footprint per grid cell, and the most cells a side. */
  cell: 5,
  maxCells: 6,
  /** Models smaller than this (m: shortest side, height) or mostly air get none: masts, pylons. */
  minSide: 4,
  minHeight: 2.5,
  minCover: 0.45,
  /** A roofless model whose walls cover this share of its box's four sides is a box (a storey). */
  tubeWalls: 0.8,
  /** Walls reach this far below the model's base (m), into sloping ground. */
  skirt: 1.5,
} as const;

/** A model's proxy in model space. */
export type ProxyShape = {
  nx: number;
  nz: number;
  /** Footprint: min x, base y, min z, size x, size z. */
  box: [number, number, number, number, number];
  /** Roof height (model y) at each of the (nx + 1) × (nz + 1) grid corners, row by row in z. */
  heights: Float32Array;
  roof: [number, number, number];
  wall: [number, number, number];
  /** The share of the roof and of the walls that is glass (the far LOD's vertex alpha). */
  roofGlass: number;
  wallGlass: number;
  /** Whether it is painted and aged as its placement is (set by who knows the model). */
  weathered?: boolean;
};

const FINE = 4;

/** The proxy of a model from its far LOD (meshes with world matrices updated), or null. */
export function proxyShape(scene: THREE.Object3D): ProxyShape | null {
  const tris: number[] = [];
  const cols: number[] = [];
  /** Per vertex, the share that is glass (a four-part colour's alpha is what is not). */
  const glass: number[] = [];
  const v = new THREE.Vector3(),
    c = new THREE.Color();
  const bounds = new THREE.Box3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position");
    const col = mesh.geometry.getAttribute("color");
    const index = mesh.geometry.index;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      THREE.MeshStandardMaterial | undefined;
    const base = material?.color ?? c.setRGB(1, 1, 1);
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i++) {
      const k = index ? index.getX(i) : i;
      v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
      tris.push(v.x, v.y, v.z);
      bounds.expandByPoint(v);
      if (col) cols.push(col.getX(k) * base.r, col.getY(k) * base.g, col.getZ(k) * base.b);
      else cols.push(base.r, base.g, base.b);
      glass.push(col && col.itemSize === 4 ? 1 - col.getW(k) : 0);
    }
  });
  if (tris.length < 9) return null;
  const sx = bounds.max.x - bounds.min.x,
    sz = bounds.max.z - bounds.min.z,
    sy = bounds.max.y - bounds.min.y;
  if (Math.min(sx, sz) < FAR_BUILDINGS.minSide || sy < FAR_BUILDINGS.minHeight) return null;
  const cells = (s: number) =>
    Math.max(1, Math.min(FAR_BUILDINGS.maxCells, Math.round(s / FAR_BUILDINGS.cell)));
  const nx = cells(sx),
    nz = cells(sz);
  const fx = nx * FINE,
    fz = nz * FINE;
  const top = new Float32Array(fx * fz).fill(-Infinity);
  // (Sums by area: red, green, blue, the area, the glass.)
  const roof = [0, 0, 0, 0, 0],
    wall = [0, 0, 0, 0, 0];
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tris[t]!,
      ay = tris[t + 1]!,
      az = tris[t + 2]!,
      bx = tris[t + 3]!,
      by = tris[t + 4]!,
      bz = tris[t + 5]!,
      cx = tris[t + 6]!,
      cy = tris[t + 7]!,
      cz = tris[t + 8]!;
    // Normal (unnormalised): its length is twice the triangle's area.
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az,
      wx = cx - ax,
      wy = cy - ay,
      wz = cz - az;
    const nxn = uy * wz - uz * wy,
      nyn = uz * wx - ux * wz,
      nzn = ux * wy - uy * wx;
    const area = Math.hypot(nxn, nyn, nzn);
    if (area < 1e-9) continue;
    const up = Math.abs(nyn) / area;
    const into = up > 0.5 ? roof : wall;
    for (let k = 0; k < 3; k++)
      into[k]! += ((cols[t + k]! + cols[t + 3 + k]! + cols[t + 6 + k]!) / 3) * area;
    into[3]! += area;
    into[4]! += ((glass[t / 3]! + glass[t / 3 + 1]! + glass[t / 3 + 2]!) / 3) * area;
    if (up < 0.15) continue;
    // The highest surface over each fine cell's centre (and under each corner, for slivers).
    const gx = (x: number) => ((x - bounds.min.x) / sx) * fx,
      gz = (z: number) => ((z - bounds.min.z) / sz) * fz;
    const i0 = Math.max(0, Math.floor(Math.min(gx(ax), gx(bx), gx(cx)))),
      i1 = Math.min(fx - 1, Math.floor(Math.max(gx(ax), gx(bx), gx(cx)))),
      j0 = Math.max(0, Math.floor(Math.min(gz(az), gz(bz), gz(cz)))),
      j1 = Math.min(fz - 1, Math.floor(Math.max(gz(az), gz(bz), gz(cz))));
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = bounds.min.x + ((i + 0.5) / fx) * sx,
          pz = bounds.min.z + ((j + 0.5) / fz) * sz;
        let y = -Infinity;
        if (Math.abs(det) > 1e-12) {
          const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det,
            l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det,
            l3 = 1 - l1 - l2;
          if (l1 >= -0.02 && l2 >= -0.02 && l3 >= -0.02) y = l1 * ay + l2 * by + l3 * cy;
        }
        if (y > top[j * fx + i]!) top[j * fx + i] = y;
      }
    for (const [x, y, z] of [
      [ax, ay, az],
      [bx, by, bz],
      [cx, cy, cz],
    ]) {
      const i = Math.min(fx - 1, Math.max(0, Math.floor(gx(x!)))),
        j = Math.min(fz - 1, Math.max(0, Math.floor(gz(z!))));
      if (y! > top[j * fx + i]!) top[j * fx + i] = y!;
    }
  }
  let covered = 0;
  for (let i = 0; i < top.length; i++) if (top[i]! > -Infinity) covered++;
  // Walls all round and no roof: a storey of a tower, whose lid is the storey placed on it (a
  // lid of its own shows through its walls from far off, build_condo.mjs farSlice). A box to its
  // top, in its walls' colour. (A mast or a pylon has no such walls: 80 % of the box's sides.)
  const tube =
    covered / top.length < FAR_BUILDINGS.minCover &&
    // (`wall[3]` is twice the walls' area: the normals' lengths.)
    wall[3]! / 2 >= FAR_BUILDINGS.tubeWalls * 2 * (sx + sz) * sy;
  if (tube) {
    top.fill(bounds.max.y);
    for (let k = 0; k < 4; k++) roof[k] = wall[k]!;
    // (Its lid is under the storey above: no glass of its own.)
    roof[4] = 0;
  } else if (covered / top.length < FAR_BUILDINGS.minCover || roof[3]! <= 0) return null;
  // Each grid corner: the highest roof in the fine cells that touch it.
  const heights = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      let y = -Infinity;
      for (let b = j * FINE - 1; b <= j * FINE; b++)
        for (let a = i * FINE - 1; a <= i * FINE; a++)
          if (a >= 0 && b >= 0 && a < fx && b < fz) y = Math.max(y, top[b * fx + a]!);
      heights[j * (nx + 1) + i] = y > -Infinity ? y : bounds.min.y;
    }
  const mean = (s: number[]): [number, number, number] => [
    s[0]! / s[3]!,
    s[1]! / s[3]!,
    s[2]! / s[3]!,
  ];
  const roofColour = mean(roof);
  return {
    nx,
    nz,
    box: [bounds.min.x, bounds.min.y, bounds.min.z, sx, sz],
    heights,
    roof: roofColour,
    wall: wall[3]! > 0 ? mean(wall) : roofColour,
    roofGlass: roof[4]! / roof[3]!,
    wallGlass: wall[3]! > 0 ? wall[4]! / wall[3]! : 0,
  };
}

export type FarBuildings = {
  mesh: THREE.Mesh;
  triangles: number;
  buildings: number;
  /**
   * Placement `index` (of the placements given) is drawn as its model (true) or not (false:
   * its proxy stands in). Takes effect at the next frame drawn. No proxy: ignored.
   */
  setDrawn: (index: number, drawn: boolean) => void;
  /** Whether placement `index`'s proxy is showing (null: it has none). */
  shown: (index: number) => boolean | null;
  dispose: () => void;
};

/**
 * One mesh of every placement's proxy. `shape(model)`: its proxy or null. Every proxy shows
 * until its placement is marked drawn (`setDrawn`). `weather`: the buildings' paint and wear,
 * for the proxies whose models take them (`ProxyShape.weathered`).
 */
export function createFarBuildings(
  placements: readonly Placement[],
  shape: (model: string) => ProxyShape | null | undefined,
  weather: BuildingWeather | null = null,
): FarBuildings {
  let vertices = 0,
    indices = 0,
    buildings = 0;
  for (const p of placements) {
    const s = shape(p.model);
    if (!s) continue;
    buildings++;
    vertices += (s.nx + 1) * (s.nz + 1) + 8 * (s.nx + s.nz);
    indices += 6 * s.nx * s.nz + 12 * (s.nx + s.nz);
  }
  const position = new Float32Array(vertices * 3),
    site = new Float32Array(vertices * 4),
    colour = new Uint8Array(vertices * 4),
    index = new Uint32Array(indices);
  let vn = 0,
    ix = 0;
  /** Each placement's proxy number (-1: none), and per proxy whether it shows (255) or folds. */
  const proxyOf = new Int32Array(placements.length).fill(-1);
  const WIDE = 128;
  const flags = new Uint8Array(WIDE * Math.max(1, Math.ceil(buildings / WIDE))).fill(255);
  let proxy = 0;
  // Linear colour to the 8 bits the attribute holds (a square root keeps the dark end).
  const byte = (x: number) => Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, x))));
  for (let n = 0; n < placements.length; n++) {
    const p = placements[n]!;
    const s = shape(p.model);
    if (!s) continue;
    const id = proxy++;
    proxyOf[n] = id;
    const a = (p.turn * Math.PI) / 2,
      cos = Math.cos(a),
      sin = Math.sin(a);
    const [x0, y0, z0, sx, sz] = s.box;
    // (With its number: half a step more where it is painted and aged as its placement is.)
    const tag = id + (weather && s.weathered ? 0.5 : 0);
    const push = (
      lx: number,
      ly: number,
      lz: number,
      c: [number, number, number],
      glass: number,
    ) => {
      // three.js rotation about +y: x' = x cos a + z sin a, z' = −x sin a + z cos a.
      position[vn * 3] = p.x + lx * cos + lz * sin;
      position[vn * 3 + 1] = p.y + ly;
      position[vn * 3 + 2] = p.z - lx * sin + lz * cos;
      site[vn * 4] = p.x;
      site[vn * 4 + 1] = p.y;
      site[vn * 4 + 2] = p.z;
      site[vn * 4 + 3] = tag;
      colour[vn * 4] = byte(c[0]);
      colour[vn * 4 + 1] = byte(c[1]);
      colour[vn * 4 + 2] = byte(c[2]);
      // (What is not glass, as in the far LOD's own colours.)
      colour[vn * 4 + 3] = Math.round(255 * (1 - Math.min(1, Math.max(0, glass))));
      return vn++;
    };
    const at = (i: number, j: number) => [x0 + (i / s.nx) * sx, z0 + (j / s.nz) * sz] as const;
    const h = (i: number, j: number) => s.heights[j * (s.nx + 1) + i]!;
    // Roof.
    const first = vn;
    for (let j = 0; j <= s.nz; j++)
      for (let i = 0; i <= s.nx; i++) {
        const [x, z] = at(i, j);
        push(x, h(i, j), z, s.roof, s.roofGlass);
      }
    for (let j = 0; j < s.nz; j++)
      for (let i = 0; i < s.nx; i++) {
        const k = first + j * (s.nx + 1) + i;
        index[ix++] = k;
        index[ix++] = k + s.nx + 1;
        index[ix++] = k + s.nx + 2;
        index[ix++] = k;
        index[ix++] = k + s.nx + 2;
        index[ix++] = k + 1;
      }
    // Walls: each edge of the footprint, wound to face outwards.
    const wall = (i0: number, j0: number, i1: number, j1: number) => {
      const [xa, za] = at(i0, j0),
        [xb, zb] = at(i1, j1);
      const low = y0 - FAR_BUILDINGS.skirt;
      const ta = push(xa, h(i0, j0), za, s.wall, s.wallGlass),
        tb = push(xb, h(i1, j1), zb, s.wall, s.wallGlass),
        ba = push(xa, low, za, s.wall, s.wallGlass),
        bb = push(xb, low, zb, s.wall, s.wallGlass);
      index[ix++] = ta;
      index[ix++] = tb;
      index[ix++] = bb;
      index[ix++] = ta;
      index[ix++] = bb;
      index[ix++] = ba;
    };
    for (let i = 0; i < s.nx; i++) {
      wall(i, 0, i + 1, 0);
      wall(i + 1, s.nz, i, s.nz);
    }
    for (let j = 0; j < s.nz; j++) {
      wall(0, j + 1, 0, j);
      wall(s.nx, j, s.nx, j + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aSite", new THREE.BufferAttribute(site, 4));
  geometry.setAttribute("aTint", new THREE.BufferAttribute(colour, 4, true));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const shownMap = new THREE.DataTexture(flags, WIDE, flags.length / WIDE, THREE.RedFormat);
  shownMap.minFilter = shownMap.magFilter = THREE.NearestFilter;
  shownMap.generateMipmaps = false;
  shownMap.needsUpdate = true;
  const shown = { value: shownMap };
  // Both faces: a quarter turn of a mirrored footprint must not show the inside of a wall.
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  material.name = "far-buildings";
  material.onBeforeCompile = (shader) => {
    shader.uniforms["uShown"] = shown;
    weather?.lend(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aSite; // the placement (x, y, z) and its proxy's number (+ 0.5: weathered)
        attribute vec4 aTint; // its colour (square roots) and how much of it is not glass
        uniform highp sampler2D uShown;
        varying vec4 vFarTint;
        varying vec4 vFarSite;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = position;
        vFarTint = vec4(aTint.rgb * aTint.rgb, 1.0 - aTint.a);
        vFarSite = vec4(aSite.xyz, step(0.25, fract(aSite.w)));
        // While the model itself is drawn (props-renderer.ts marks it), this proxy folds into a
        // point.
        int farId = int(aSite.w + 0.25);
        if (texelFetch(uShown, ivec2(farId % ${WIDE}, farId / ${WIDE}), 0).r < 0.5)
          transformed = aSite.xyz;`,
      );
    // Its colour as the far LOD draws it: the glass apart from the wall, and the wall in the
    // paint and the wear's tone of the building that stands there (worked out per pixel, as
    // theirs is: a proxy covers a few pixels, and a folded one none).
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vFarTint;
        varying vec4 vFarSite;
        ${weather ? PAINT_UNIFORMS : ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        ${splitGlass("vFarTint.rgb", "vFarTint.a")}
        {
          vec3 c = brWall;
          ${
            weather
              ? `if (vFarSite.w > 0.5) {
            vec3 farAt = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
            // (The surface's facing from the surface itself, toward the eye: the weather's.)
            vec3 farN = normalize(cross(dFdx(farAt), dFdy(farAt)));
            float wall = 1.0 - smoothstep(0.35, 0.6, abs(farN.y));
            float roof = smoothstep(0.35, 0.6, farN.y);
            ${weather.siteOf("vFarSite")}
            ${PLAIN_WALL}
            ${PAINT_WALL}
            lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float h = farAt.y - vBrWxPar.x, age = vBrWxPar.y, damp = vBrWxPar.z;
            ${meanWear("c")}
          }`
              : ""
          }
          diffuseColor.rgb *= c;
        }`,
      );
    finishGlass(shader);
  };
  material.customProgramCacheKey = () => `br-far-buildings-shown-v2${weather ? "-weathered" : ""}`;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "br-far-buildings";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    triangles: indices / 3,
    buildings,
    setDrawn(index, drawn) {
      const id = proxyOf[index];
      if (id === undefined || id < 0) return;
      const v = drawn ? 0 : 255;
      if (flags[id] === v) return;
      flags[id] = v;
      shownMap.needsUpdate = true;
    },
    shown(index) {
      const id = proxyOf[index];
      return id === undefined || id < 0 ? null : flags[id] === 255;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      shownMap.dispose();
    },
  };
}
