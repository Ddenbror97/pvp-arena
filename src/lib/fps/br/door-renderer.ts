import * as THREE from "three";
import { DOOR_THICKNESS, type Door, type DoorSet } from "./doors";

/**
 * Door panels in the buildings' doorways (doors.ts). Owner, 2026-11-08: "the doors work to open
 * but there is a gap and they don't fit; we need specific doors for houses". Each building's door
 * now wears its own picture (scripts/br/doors/bake.mjs: the painted door photographed off the
 * model's import, or a drawn house, shop, metal or plank door for procedural buildings) and fills
 * the whole opening, sill to head, inside a thin lining that covers the cut's edges through the
 * wall's thickness, so neither the closed door nor the open doorway shows a gap or the sky.
 *
 * Draws: the panels (one instanced mesh, the atlas) and the linings (one instanced mesh, each in
 * its door's rim colour), for the doors within DRAW_M of the camera. Which those are is worked
 * out again each time the camera has moved REPICK_M, from the doors of the cells round it, and
 * only the doors that came into reach or left it are written (a door keeps its place in the
 * buffers while it is drawn). It used to be every door of the island measured, the nearest 1600
 * sorted and all of them written and uploaded again, twice a second whether the camera had
 * moved or not: 7 to 9 ms each time in Downtown (performance audit 2026-11-15, the owner's
 * "lag-spike sometimes in there"). A door swings 90° inward on its hinge in about a quarter
 * second. Presentation only: the server owns which doors are open, and their collision
 * (doors.ts) is unchanged.
 *
 * A lining goes with its building's near LOD (`DoorLods`), the one with the doorway it lines.
 */
export const DOOR_DRAW_M = 260;
const DRAW_M = DOOR_DRAW_M;
const MAX_DRAWN = 1600;
/** The camera moves this far (m) before the doors in reach are worked out again. */
const REPICK_M = 10;
/** The doors by cell (m) for that. */
const PICK_CELL = 130;
const SWING = Math.PI * 0.48;
/** How far inside each face of the wall a door's lining ends (m). */
export const LINING_INSET = 0.0025;
const SPEED = 7; // rad/s

/** The door atlas meta (DOOR_ASSETS.meta): per model, per doorway (doors.ts order). */
export type DoorLookData = {
  atlas: [number, number];
  lining: number;
  models: Record<
    string,
    Array<{
      rect: [number, number, number, number];
      width: number;
      shift: number;
      y0: number;
      y1: number;
      out: 1 | -1;
      front: number;
      back: number;
      rim: [number, number, number];
    } | null>
  >;
};
export type DoorLook = { data: DoorLookData; atlas: THREE.Texture };

/**
 * The buildings' LODs, for the linings: each door's building (`owner`: doors.ts doorOwners; -1
 * none), whether a building is drawn at its near LOD (`near`: props-renderer.ts nearDrawn), and
 * a count that moves when any building's LOD does (`changes`: lodChanges).
 */
export type DoorLods = {
  owner: Int32Array;
  near: (placement: number) => boolean;
  changes: () => number;
};

/** One door's fitted shape in the world (computed once, when first drawn). */
type Fit = {
  /** Opening centre at the sill, outward normal, the wall's right (seen from outside). */
  cx: number;
  cz: number;
  nx: number;
  nz: number;
  theta: number;
  width: number;
  y0: number;
  y1: number;
  front: number;
  back: number;
  lining: number;
  rect: [number, number, number, number] | null;
  rim: THREE.Color;
};

const turnXZ = (x: number, z: number, turn: number): [number, number] => {
  switch (turn & 3) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
};

const FALLBACK_RIM = new THREE.Color(0x6e4b33);

function fitOf(d: Door, look: DoorLook | null): Fit {
  const v =
    d.model !== undefined && d.index !== undefined ? look?.data.models[d.model]?.[d.index] : null;
  if (!v) {
    // No picture for this doorway: the old plain panel in the opening.
    const [nx, nz] = d.along === "x" ? [0, 1] : [1, 0];
    return {
      cx: d.x,
      cz: d.z,
      nx,
      nz,
      theta: Math.atan2(nx, nz),
      width: d.width + 0.06,
      y0: d.y0,
      y1: Math.min(d.y1, d.y0 + 2.2),
      front: 0.06,
      back: 0.06,
      lining: 0,
      rect: null,
      rim: FALLBACK_RIM,
    };
  }
  const turn = d.turn ?? 0;
  // The doorway's axis in the model (the placement turns it).
  const modelAlong = turn & 1 ? (d.along === "x" ? "z" : "x") : d.along;
  const [sx, sz] = turnXZ(modelAlong === "x" ? v.shift : 0, modelAlong === "z" ? v.shift : 0, turn);
  const [nx, nz] = turnXZ(modelAlong === "x" ? 0 : v.out, modelAlong === "x" ? v.out : 0, turn);
  return {
    cx: d.x + sx,
    cz: d.z + sz,
    nx,
    nz,
    theta: Math.atan2(nx, nz),
    width: v.width,
    y0: d.y0,
    y1: d.y0 + (v.y1 - v.y0),
    front: v.front,
    back: v.back,
    lining: look!.data.lining,
    rect: v.rect,
    rim: new THREE.Color().setRGB(
      v.rim[0] / 255,
      v.rim[1] / 255,
      v.rim[2] / 255,
      THREE.SRGBColorSpace,
    ),
  };
}

export function createDoorRenderer(
  scene: THREE.Scene,
  set: DoorSet,
  look: DoorLook | null = null,
  /**
   * With the buildings' LODs a door's lining is drawn only where its building is drawn at its
   * near LOD (owner, 2026-12-06, after the edges were steadied: "still ALOT of buildings windows
   * that flimmer", "its mostly all buildings on the map"). A lining is fitted to the near LOD's
   * doorway: as deep as the wall and the door frame built on it (`front`, `back`), flush with
   * the frame's face. The middle and far LODs have no doorway and no frame: a whole wall, the
   * door in its picture. Every door within DRAW_M had its lining all the same, so past the near
   * ring (70 to 260 m at the Low tier's view distance) it stood out of that wall by the frame's
   * depth, 7 cm on the towns' houses: two pale strips and a head a third of a pixel wide and
   * less round every door, each drawn in one frame and missed in the next as the camera moved.
   * On his Intel UHD, walking in Riverwood, a house 92 m off on its middle LOD: 278 points of
   * it wandering by more than 4 grey levels and 34 by more than 8 with the linings, 184 and 13
   * without (looking round: 303 and 44, 197 and 7); the houses at their near LOD the same to
   * a point. A lining comes and goes whole with the LOD (it is under a third of a pixel wide
   * where that changes), and the leaf is drawn as before: behind the whole wall it is not seen.
   * Without (tools, tests): every lining within reach.
   */
  lods: DoorLods | null = null,
) {
  const n = set.doors.length;
  const box = new THREE.BoxGeometry(1, 1, 1);
  const rects = new Float32Array(MAX_DRAWN * 4);
  const panelGeometry = box.clone();
  const rectAttr = new THREE.InstancedBufferAttribute(rects, 4);
  panelGeometry.setAttribute("aRect", rectAttr);
  const panelMaterial = new THREE.MeshStandardMaterial({
    color: look ? 0xffffff : 0x6e4b33,
    map: look?.atlas ?? null,
    roughness: 0.78,
  });
  if (look)
    panelMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aRect;")
        .replace(
          "#include <uv_vertex>",
          // Front and back faces show the door; the edges take a sliver of its side.
          "#include <uv_vertex>\nvec2 doorUv = abs(normal.z) > 0.5 ? uv : vec2(0.02, uv.y);\nvMapUv = aRect.xy + doorUv * aRect.zw;",
        );
    };
  panelMaterial.customProgramCacheKey = () => (look ? "br-door-atlas" : "br-door-plain");
  const panels = new THREE.InstancedMesh(panelGeometry, panelMaterial, MAX_DRAWN);
  const liningMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const linings = new THREE.InstancedMesh(box, liningMaterial, MAX_DRAWN * 3);
  linings.setColorAt(0, FALLBACK_RIM);
  for (const m of [panels, linings]) {
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = "doors";
    scene.add(m);
  }
  const [aw, ah] = look?.data.atlas ?? [1, 1];
  const fits: Array<Fit | undefined> = new Array(n);
  const fit = (id: number) => (fits[id] ??= fitOf(set.doors[id]!, look));
  const angle = new Float32Array(n),
    target = new Float32Array(n);
  /** The doors drawn, by their place in the buffers; and each door's place (-1: not drawn). */
  const drawn: number[] = [];
  const slot = new Int32Array(n).fill(-1);
  let pickedX = Infinity,
    pickedZ = Infinity,
    picks = 0;
  const cellOf = (v: number) => Math.floor(v / PICK_CELL);
  const cellKey = (cx: number, cz: number) => (cz + 512) * 1024 + (cx + 512);
  const cells = new Map<number, number[]>();
  for (const d of set.doors) {
    const key = cellKey(cellOf(d.x), cellOf(d.z));
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(d.id);
  }
  /** Which pick last wanted each door, and how far it was then. */
  const wantedAt = new Int32Array(n),
    distance = new Float32Array(n);
  const want: number[] = [];
  const moving = new Set<number>();
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    pos = new THREE.Vector3(),
    scl = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);

  const write = (id: number) => {
    const s = slot[id]!;
    if (s < 0) return;
    const f = fit(id);
    // The leaf runs 5 mm into its jambs, its head and the floor (owner, 2026-12-05: "gaps at
    // frontdoor and backdoor"): it stopped 5 mm short of each, a hairline of daylight round
    // every closed door. Its edges are inside the lining's boxes, so nothing fights.
    const lined = f.lining > 0,
      w = lined ? f.width - 2 * f.lining + 0.01 : f.width - 0.01,
      bottom = lined ? f.y0 - 0.005 : f.y0 + 0.005,
      h = lined ? f.y1 - f.lining + 0.005 - bottom : f.y1 - f.y0 - 0.01;
    // Hinged on the left seen from outside; opening swings it inward.
    const rx = Math.cos(f.theta),
      rz = -Math.sin(f.theta);
    const hx = f.cx - (rx * w) / 2,
      hz = f.cz - (rz * w) / 2;
    const a = f.theta + angle[id]!;
    pos.set(hx + (Math.cos(a) * w) / 2, bottom + h / 2, hz - (Math.sin(a) * w) / 2);
    q.setFromAxisAngle(up, a);
    scl.set(w, h, DOOR_THICKNESS * 0.6);
    panels.setMatrixAt(s, m4.compose(pos, q, scl));
    // (Only this door's matrix goes up: the whole buffer, 1,600 doors, went up for every door
    // in every frame it swung. 2026-12-01.)
    panels.instanceMatrix.addUpdateRange(s * 16, 16);
    panels.instanceMatrix.needsUpdate = true;
  };

  /**
   * A door's lining: two jambs and a head, as deep as the wall less LINING_INSET (owner,
   * 2026-11-24: "it can be some flicker from the doors edges inside/interiors"). It stood 1 cm
   * proud of both faces of the wall, a ledge a pixel or less wide down both sides of every
   * door that shimmered as you walked past (measured on the RTX 2050, a Downtown tower's lobby
   * door seen through its glass from 26 m: 150 pixels flashing down its jamb; flush 8; inset
   * 4; 3 cm proud 324). Inside the wall's faces it still covers the cut through the wall.
   */
  const lining = (k: number, f: Fit) => {
    const t = f.lining,
      depth = Math.max(t, f.front + f.back - 2 * LINING_INSET),
      shift = (f.front - f.back) / 2;
    const rx = Math.cos(f.theta),
      rz = -Math.sin(f.theta);
    const h = f.y1 - f.y0;
    q.setFromAxisAngle(up, f.theta);
    const put = (i: number, along: number, y: number, sx: number, sy: number) => {
      pos.set(f.cx + rx * along + f.nx * shift, y, f.cz + rz * along + f.nz * shift);
      scl.set(sx, sy, depth);
      linings.setMatrixAt(k * 3 + i, m4.compose(pos, q, scl));
      linings.setColorAt(k * 3 + i, f.rim);
    };
    put(0, -(f.width - t) / 2, f.y0 + h / 2, t, h);
    put(1, (f.width - t) / 2, f.y0 + h / 2, t, h);
    put(2, 0, f.y1 - t / 2, f.width, t);
  };

  const none = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Whether the lining in each place is laid out (and not its three boxes left empty). */
  const lined = new Uint8Array(MAX_DRAWN);
  /** A door has a lining, and its building is drawn with the doorway it lines. */
  const wantsLining = (id: number, f: Fit) => {
    if (!(f.lining > 0)) return false;
    const at = lods ? (lods.owner[id] ?? -1) : -1;
    return at < 0 || lods!.near(at);
  };
  /** (A door's lining has its door's place: one without leaves its three boxes empty.) */
  const layLining = (id: number, i: number, f: Fit) => {
    const on = wantsLining(id, f);
    lined[i] = on ? 1 : 0;
    if (on) lining(i, f);
    else for (let k = 0; k < 3; k++) linings.setMatrixAt(i * 3 + k, none);
  };
  /** Put a door in a place in the buffers. */
  const place = (id: number, i: number) => {
    slot[id] = i;
    drawn[i] = id;
    const f = fit(id);
    if (f.rect) {
      const [rx, ry, rw, rh] = f.rect;
      // Atlas rows run top-down; texture v runs bottom-up (flipY).
      rects.set([rx / aw, 1 - (ry + rh) / ah, rw / aw, rh / ah], i * 4);
    }
    write(id);
    layLining(id, i, f);
  };
  /** The buildings' LODs' count (`DoorLods.changes`) the linings were last matched at. */
  let seen = lods ? lods.changes() : 0;
  /**
   * The linings of the doors drawn, as their buildings' LODs are now: only those of a building
   * that took its near LOD or left it are written, and only they go up.
   */
  const match = () => {
    seen = lods!.changes();
    let moved = false,
      coloured = false;
    for (let i = 0; i < drawn.length; i++) {
      const id = drawn[i]!,
        f = fit(id);
      if (!(f.lining > 0) || wantsLining(id, f) === (lined[i] === 1)) continue;
      layLining(id, i, f);
      linings.instanceMatrix.addUpdateRange(i * 48, 48);
      moved = true;
      if (!lined[i] || !linings.instanceColor) continue;
      linings.instanceColor.addUpdateRange(i * 9, 9);
      coloured = true;
    }
    if (moved) linings.instanceMatrix.needsUpdate = true;
    if (coloured) linings.instanceColor!.needsUpdate = true;
  };
  const pick = (x: number, z: number) => {
    pickedX = x;
    pickedZ = z;
    picks++;
    want.length = 0;
    for (let cz = cellOf(z - DRAW_M); cz <= cellOf(z + DRAW_M); cz++)
      for (let cx = cellOf(x - DRAW_M); cx <= cellOf(x + DRAW_M); cx++)
        for (const id of cells.get(cellKey(cx, cz)) ?? []) {
          const d = set.doors[id]!;
          const dist = Math.hypot(d.x - x, d.z - z);
          if (dist >= DRAW_M) continue;
          distance[id] = dist;
          want.push(id);
        }
    // More than can be drawn (nowhere on the island today): the nearest.
    if (want.length > MAX_DRAWN) {
      want.sort((a, b) => distance[a]! - distance[b]!);
      want.length = MAX_DRAWN;
    }
    for (const id of want) wantedAt[id] = picks;
    let changed = false;
    // Out of reach: its place goes to the last door drawn (every door before it stays put).
    for (let i = drawn.length - 1; i >= 0; i--) {
      const id = drawn[i]!;
      if (wantedAt[id] === picks) continue;
      slot[id] = -1;
      const last = drawn.pop()!;
      if (i < drawn.length) place(last, i);
      changed = true;
    }
    // Into reach: at the end.
    for (const id of want)
      if (slot[id]! < 0) {
        place(id, drawn.length);
        changed = true;
      }
    if (!changed) return;
    panels.count = drawn.length;
    linings.count = drawn.length * 3;
    // What is drawn goes up, not the buffers' whole capacity (1,600 doors and 4,800 linings:
    // 0.2 MB at every pick, every 10 m).
    const sendDrawn = (a: THREE.BufferAttribute, per: number) => {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, drawn.length * per));
      a.needsUpdate = true;
    };
    sendDrawn(rectAttr, 4);
    sendDrawn(panels.instanceMatrix, 16);
    sendDrawn(linings.instanceMatrix, 48);
    if (linings.instanceColor) sendDrawn(linings.instanceColor, 9);
  };

  return {
    /** Door states from the server: every open id (first view), or changes (id · 2 + open). */
    apply(update: { open?: number[]; changes?: number[] } | undefined, open: Uint8Array) {
      if (!update) return;
      if (update.open) {
        open.fill(0);
        for (const id of update.open) if (id < n) open[id] = 1;
        for (let id = 0; id < n; id++) {
          target[id] = open[id] ? SWING : 0;
          angle[id] = target[id]!; // the first view: no animation
          write(id);
        }
      }
      for (const c of update.changes ?? []) {
        const id = c >> 1;
        if (id >= n) continue;
        open[id] = c & 1;
        target[id] = open[id] ? SWING : 0;
        moving.add(id);
      }
    },
    update(dtMs: number, _now: number, camera: THREE.Vector3) {
      if (Math.hypot(camera.x - pickedX, camera.z - pickedZ) > REPICK_M) pick(camera.x, camera.z);
      // (The net under `follow`: where nothing calls it, the linings are a frame behind.)
      if (lods && lods.changes() !== seen) match();
      const step = (SPEED * dtMs) / 1000;
      for (const id of moving) {
        const a = angle[id]!,
          t = target[id]!;
        angle[id] = Math.abs(t - a) <= step ? t : a + Math.sign(t - a) * step;
        write(id);
        if (angle[id] === t) moving.delete(id);
      }
    },
    /**
     * After the frame's LODs are chosen: the linings of the doors whose buildings changed LOD
     * in it (nothing to do in a frame where none did).
     */
    follow() {
      if (lods && lods.changes() !== seen) match();
    },
    /**
     * The doors drawn now (ids), those of them with their lining laid out, and how often the
     * set has been worked out (tests).
     */
    stats() {
      return {
        drawn: [...drawn],
        lined: drawn.filter((_, i) => lined[i] === 1),
        picks,
        panels,
        linings,
      };
    },
    dispose() {
      for (const m of [panels, linings]) {
        scene.remove(m);
        m.dispose();
      }
      box.dispose();
      panelGeometry.dispose();
      panelMaterial.dispose();
      liningMaterial.dispose();
    },
  };
}
