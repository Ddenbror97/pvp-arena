import { skipWhileEmpty } from "../empty-pool";
import * as THREE from "three";
import { DEPTH_PULL, pullDepth } from "./depth-bias";
import { patchFade, trackView, type FadeClock } from "./lod-fade";
import type { PaneSet } from "./panes";

/**
 * How often the buildings' windows are matched to their buildings' LODs (frames) where nothing
 * says when those change (tools), and where something does (`changes`): then they are matched
 * in the frame of the change (`follow`), and this is only the net under it.
 */
const NEAR_EVERY = 4;
const NEAR_NET = 30;
/** How much of the room behind a window its glass hides, head on (the rest is its tint). */
export const PANE_OPACITY = 0.7;
/**
 * The sky in a pane: its colour (linear), and how much of the pane's own light it replaces head
 * on and, on top of that, at a full slant (by Schlick's Fresnel). The buildings' far looks
 * draw their glass with the same numbers (facade-glass.ts).
 */
export const PANE_SKY = { colour: [0.52, 0.62, 0.72], head: 0.08, slant: 0.55 } as const;

/**
 * A pane's sheet: the two faces of a unit box across its z, and nothing else (the same
 * corners, normals and winding as a box's: the faces a pane has always been drawn with).
 */
export function paneSheet(): THREE.BufferGeometry {
  // (A box's faces in the order +x, −x, +y, −y, +z, −z: four corners and two triangles each.)
  const box = new THREE.BoxGeometry(1, 1, 1);
  const sheet = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = box.getAttribute(name);
    sheet.setAttribute(
      name,
      new THREE.BufferAttribute(
        (a.array as Float32Array).slice(16 * a.itemSize, 24 * a.itemSize),
        a.itemSize,
      ),
    );
  }
  sheet.setIndex(Array.from(box.index!.array.slice(24, 36), (i) => i - 16));
  box.dispose();
  return sheet;
}

/**
 * The matrix that lays a sheet (`paneSheet`) on a pane's box (centre and sizes along x, y, z):
 * the sheet's z along the box's thinnest side, so its two faces are the box's two faces across
 * that side, corner for corner (x before z before y where sides are equal, as the shader that
 * used to pick the faces had it). Never mirrored: the faces keep facing outwards.
 */
export function sheetMatrix(
  out: THREE.Matrix4,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.Matrix4 {
  // (Compared as the GPU compared them: in single precision.)
  const fx = Math.fround(sx),
    fy = Math.fround(sy),
    fz = Math.fround(sz);
  // Thin along x: the sheet's z to the world's x, its x to the world's −z.
  if (fx <= fy && fx <= fz) return out.set(0, 0, sx, cx, 0, sy, 0, cy, -sz, 0, 0, cz, 0, 0, 0, 1);
  // Thin along z: as it lies.
  if (fz <= fy) return out.set(sx, 0, 0, cx, 0, sy, 0, cy, 0, 0, sz, cz, 0, 0, 0, 1);
  // Thin along y (a pane lying flat): the sheet's z to the world's y, its y to the world's −z.
  return out.set(sx, 0, 0, cx, 0, 0, sy, cy, 0, -sz, 0, cz, 0, 0, 0, 1);
}

/**
 * The panorama glass (panes.ts): every whole pane as one instance of a tinted, see-through sheet
 * (one draw for the island's planned panes), gone when it breaks; a break throws a burst of
 * shards that fall and fade (a second instanced draw, reused).
 *
 * The buildings' windows (panes with a `placement`: tens of thousands over the island) are a
 * third draw, of the windows of the buildings drawn at their near LOD this frame (`nearDrawn`,
 * from the props renderer): the near LOD is the one without glass of its own; the middle and
 * far LODs keep theirs. Without `nearDrawn` (tools) they are all drawn.
 *
 * The planned panes are drawn where their building is at its near or its middle LOD
 * (`planned`: each pane's building, and whether that building is drawn so). They were drawn
 * at every distance: 6,000 see-through slabs 3 m by 2.4 m over Downtown's towers, a pixel
 * each from a kilometre off, and a pane is geometry, which nothing filters: each one
 * covered its pixel or missed it, so a tower's sides broke into light and dark squares that
 * changed with every metre flown (owner, 2026-11-23: "blinking/flicker buildings on distance
 * … in the airplane/parachute", "the buildings looks strange"). A building's far LOD has its
 * glass in its texture (build_facades.mjs --far), averaged to what a pixel covers.
 */
export function createPaneRenderer(
  scene: THREE.Scene,
  set: PaneSet,
  nearDrawn: ((placement: number) => boolean) | null = null,
  planned: { owner: Int32Array; drawn: (placement: number) => boolean } | null = null,
  /**
   * A count that moves whenever a building changes LOD (props-renderer.ts lodChanges). With
   * it the windows follow their buildings in the same frame (`follow`, called once the LODs
   * are chosen). Without, they were matched every fourth frame, before that frame's LODs were
   * chosen: a house that took its near LOD stood one to four frames with no glass in its
   * windows, the lit rooms showing white through every opening, and then went dark again as
   * the panes came (owner, 2026-11-30: "player approaches any building and the building
   * quickly change design outside/inside super fast … its like a flash"; measured walking
   * into Riverwood, lod-walk.mjs: four frames of white windows on each house).
   */
  changes: (() => number) | null = null,
  /**
   * The LOD fades (lod-fade.ts): a building's panes dissolve in and out with the LOD they go
   * with, over the same pixels, so a window is never glass over glass or a hole in the frame
   * between. `code(placement, close)`: the code of its near LOD's fade (the windows) or of its
   * near and middle ones' (`close`: the planned panes); `pin(placement, out, at)`: where the
   * building's fade is pinned (lod-fade.ts pinFade), the panes' pattern its LODs'.
   */
  fade: {
    clock: FadeClock;
    code: (placement: number, close: boolean) => number;
    pin: (placement: number, out: Float32Array, at: number) => void;
  } | null = null,
) {
  const n = set.count;
  // The planned panes (the towers', the hospital's, the arena's, the station's: a few hundred)
  // are the first draw's instances; the buildings' windows are not in it.
  const slot = new Int32Array(n).fill(-1);
  let slots = 0;
  for (let id = 0; id < n; id++) if (set.placement[id]! < 0) slot[id] = slots++;
  // The planned panes by building: [building, first pane, pane count], in id order (a
  // building's panes are consecutive ids), and whether each group is showing.
  const groups: number[] = [];
  for (let id = 0; planned && id < n; id++) {
    if (slot[id]! < 0) continue;
    const at = planned.owner[id]!;
    const last = groups.length - 3;
    if (last >= 0 && groups[last] === at && groups[last + 1]! + groups[last + 2]! === id)
      groups[last + 2]!++;
    else groups.push(at, id, 1);
  }
  const showing = new Uint8Array(groups.length / 3).fill(1);
  // Tinted window glass, dark as glass is from outside by day (owner, 2026-11-29: "Change the
  // color of the breakble windows. they are to light so it looks like no window there,
  // realistic darker color audit and fix for all properties"). It was 0x2c3c46 at 42 % and 0.6
  // metalness: with no environment map in the scene a metal reflects nothing but the sun, so
  // the pane was little more than a faint grey over the room behind. Now a dark blue-grey,
  // mostly opaque, not metallic, with the sky's light on it at a grazing angle (below), as a
  // window reflects the sky more the flatter it is seen.
  const material = new THREE.MeshStandardMaterial({
    color: 0x16212a,
    metalness: 0.1,
    roughness: 0.12,
    transparent: true,
    opacity: PANE_OPACITY,
    depthWrite: false,
  });
  // One sheet of glass: of each pane's box only the two faces across its thin axis are drawn
  // (owner, 2026-11-24: "next flimmer/flicker. the edges of the windows … issue only happends
  // while running/moving"). The box's four edge faces, 2–4 cm deep, are seen through the glass
  // next to them (nothing hides a see-through pane), always nearly edge-on: a sliver a pixel
  // wide or less along every joint, sill and head, in the glass's bright grazing reflection,
  // which came and went as you moved. Measured on the RTX 2050 walking 13 m in front of a
  // Northstar apartment: 503 pixels flashing round four of its windows, 125 with the sheet
  // (101 with no glass drawn at all).
  //
  // The sheet is those two faces and nothing else (`sheet`, turned to the pane's thin axis by
  // its matrix: `paneMatrix`). Until 2026-12-01 every pane was the whole box, twelve triangles
  // and twenty-four vertices, and the vertex shader threw the four edge faces away after
  // working them out: two thirds of the panes' vertex work for nothing, on every pane the
  // island's planned glass has (the hidden ones too) in every frame.
  material.onBeforeCompile = (shader) => {
    // The sky in the glass: Schlick's Fresnel toward a pale sky blue, and a little less
    // see-through, as the view grazes the pane (head-on the dark tint and the room behind).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `{
        float paneFacing = abs(dot(normalize(vViewPosition), normal));
        float paneFresnel = 0.04 + 0.96 * pow(1.0 - paneFacing, 5.0);
        float paneSky = ${PANE_SKY.head} + ${PANE_SKY.slant} * paneFresnel;
        outgoingLight = mix(outgoingLight, vec3(${PANE_SKY.colour.join(", ")}), paneSky);
        diffuseColor.a = min(1.0, diffuseColor.a + 0.25 * paneFresnel);
      }
      #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `br-pane-sheet-v3${fade ? "|br-lod-fade-v2" : ""}`;
  if (fade) {
    const sky = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      sky.call(material, shader, renderer);
      patchFade(shader, fade.clock);
    };
    trackView(material);
  }
  // Pulled toward the eye: the storeys' middle and far LODs (condo-floor's glass box) draw
  // their own glass on the pane's plane, and from a few hundred metres the two took turns
  // pixel by pixel, the tower's side flickering dark (owner, 2026-11-15: "Downtown apartments
  // flicker on the side of the building … the glass"). Along the sight line, not by a polygon
  // offset: the offset's slope term brought the panes' edge faces out over the jambs, sills
  // and heads round every window while you moved (owner, 2026-11-24; depth-bias.ts).
  pullDepth(material, DEPTH_PULL.pane);
  const box = paneSheet();
  const glass = new THREE.InstancedMesh(box, material, Math.max(1, slots));
  glass.name = "br-panes-planned";
  glass.count = slots;
  glass.renderOrder = 1;
  // Each draw's instances' fade codes and pins (its own sheet, so the two draws' do not mix).
  const fadeOf = (mesh: THREE.InstancedMesh, count: number, size: 1 | 4, name: string) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.setAttribute(name, attribute);
    return attribute;
  };
  const glassFade = fadeOf(glass, Math.max(1, slots), 1, "_fade");
  const glassPin = fadeOf(glass, Math.max(1, slots), 4, "_fadeAt");
  /** The fade code each planned group's panes carry, and its building's pin. */
  const groupCode = new Float32Array(groups.length / 3);
  const groupPin = new Float32Array((groups.length / 3) * 4);
  // The windows' panes by building: [placement, first pane, pane count], in id order.
  const buildings: number[] = [];
  for (let id = 0; id < n; id++) {
    const at = set.placement[id]!;
    if (at < 0) continue;
    const last = buildings.length - 3;
    if (last >= 0 && buildings[last] === at) buildings[last + 2]!++;
    else buildings.push(at, id, 1);
  }
  const windows = new THREE.InstancedMesh(paneSheet(), material, Math.max(1, n - slots));
  const windowsFade = fadeOf(windows, Math.max(1, n - slots), 1, "_fade");
  const windowsPin = fadeOf(windows, Math.max(1, n - slots), 4, "_fadeAt");
  windows.name = "br-panes-windows";
  windows.count = 0;
  windows.renderOrder = 1;
  windows.frustumCulled = false;
  skipWhileEmpty(windows);
  if (buildings.length) scene.add(windows);
  let frame = 0,
    stale = true,
    glassMoved = false;
  const m = new THREE.Matrix4();
  // The shards' own scratch. Until 2026-11-23 they shared the panes': a shard's spin was left
  // in it, and every window drawn after a break (they are rewritten every few frames) took
  // that spin and size, so the island's glass turned and tumbled with the last shard (owner,
  // 2026-11-23: "the glass in the windows we built to buildings is spinning and not sitting
  // correctly").
  const shardTurn = new THREE.Quaternion(),
    shardSize = new THREE.Vector3();
  const scratch = [0, 0, 0, 0, 0, 0] as [number, number, number, number, number, number];
  /** A pane's box (x0, y0, z0, x1, y1, z1) in a reused array. */
  const corners = (id: number) => {
    for (let k = 0; k < 6; k++) scratch[k] = set.boxes[id * 6 + k]!;
    return scratch;
  };
  /**
   * A pane's matrix: its box, a touch thinner than its collision (the slab is 8 cm), and as wide
   * (a ribbon window split into panes reads as one sheet, and meets its frame).
   */
  const paneMatrix = (id: number) => {
    const [x0, y0, z0, x1, y1, z1] = corners(id);
    const thinX = x1 - x0 < z1 - z0;
    return sheetMatrix(
      m,
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (z0 + z1) / 2,
      thinX ? Math.max(0.02, x1 - x0 - 0.04) : x1 - x0,
      y1 - y0,
      thinX ? z1 - z0 : Math.max(0.02, z1 - z0 - 0.04),
    );
  };
  /**
   * The planned panes drawn: those of the buildings showing them, unbroken, in id order, and
   * no others (a pane not drawn used to keep its place as a point: all of the island's planned
   * glass went through the vertex shader in every frame, wherever the player stood).
   */
  const packGlass = () => {
    let k = 0;
    if (planned) {
      for (let g = 0; g < showing.length; g++) {
        if (!showing[g]) continue;
        const first = groups[g * 3 + 1]!,
          count = groups[g * 3 + 2]!;
        for (let id = first; id < first + count; id++)
          if (!broken[id]) {
            glassFade.array[k] = groupCode[g]!;
            glassPin.array.set(groupPin.subarray(g * 4, g * 4 + 4), k * 4);
            glass.setMatrixAt(k++, paneMatrix(id));
          }
      }
    } else
      for (let id = 0; id < n; id++)
        if (slot[id]! >= 0 && !broken[id]) {
          glassFade.array[k] = 0;
          glass.setMatrixAt(k++, paneMatrix(id));
        }
    glass.count = k;
    glass.visible = k > 0;
    glass.instanceMatrix.clearUpdateRanges();
    glass.instanceMatrix.addUpdateRange(0, k * 16);
    glass.instanceMatrix.needsUpdate = true;
    glassFade.clearUpdateRanges();
    glassFade.addUpdateRange(0, k);
    glassFade.needsUpdate = true;
    glassPin.clearUpdateRanges();
    glassPin.addUpdateRange(0, k * 4);
    glassPin.needsUpdate = true;
  };
  const broken = new Uint8Array(n);
  // (Its cull sphere is the one round every planned pane, whichever are drawn.)
  for (let id = 0; id < n; id++) if (slot[id]! >= 0) glass.setMatrixAt(slot[id]!, paneMatrix(id));
  glass.computeBoundingSphere();
  packGlass();
  scene.add(glass);

  // Shards: a pool of small spinning quads, each with its own fall.
  const POOL = 480;
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xb8d0dc,
    metalness: 0.4,
    roughness: 0.1,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
  });
  const shards = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), shardMat, POOL);
  shards.frustumCulled = false;
  shards.count = 0;
  skipWhileEmpty(shards);
  scene.add(shards);
  type Shard = {
    p: THREE.Vector3;
    v: THREE.Vector3;
    r: THREE.Euler;
    w: THREE.Vector3;
    s: number;
    t: number;
  };
  const live: Shard[] = [];
  const e = new THREE.Euler();

  function burst(id: number) {
    const [x0, y0, z0, x1, y1, z1] = corners(id);
    const thinX = x1 - x0 < z1 - z0;
    for (let k = 0; k < 28 && live.length < POOL; k++) {
      const a = Math.random(),
        b = Math.random();
      const p = new THREE.Vector3(
        thinX ? (x0 + x1) / 2 : x0 + (x1 - x0) * a,
        y0 + (y1 - y0) * b,
        thinX ? z0 + (z1 - z0) * a : (z0 + z1) / 2,
      );
      const out = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.8);
      live.push({
        p,
        v: new THREE.Vector3(
          thinX ? out : (Math.random() - 0.5) * 0.6,
          Math.random() * 1.2,
          thinX ? (Math.random() - 0.5) * 0.6 : out,
        ),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9),
        s: 0.05 + Math.random() * 0.14,
        t: 0,
      });
    }
  }

  /** The panes of the buildings as they are drawn now: the planned ones' and the windows'. */
  let seen = changes ? changes() : 0;
  /** Per building with windows, whether they are laid out; and whether one has broken since. */
  const near = new Uint8Array(buildings.length / 3);
  let windowsStale = true;
  /** Per building with windows, their fade code and pin, and where its panes start in the draw. */
  const nearCode = new Float32Array(buildings.length / 3);
  const nearPin = new Float32Array((buildings.length / 3) * 4);
  const nearAt = new Int32Array(buildings.length / 3);
  const match = () => {
    frame = 0;
    stale = false;
    if (changes) seen = changes();
    // The planned panes of the buildings drawn near enough to need them: laid out again when
    // a building comes into that range or leaves it (or one of them has broken).
    if (planned) {
      for (let g = 0; g < showing.length; g++) {
        const show = planned.drawn(groups[g * 3]!) ? 1 : 0;
        const code = show && fade ? fade.code(groups[g * 3]!, true) : 0;
        if (show === showing[g] && code === groupCode[g]) continue;
        showing[g] = show;
        groupCode[g] = code;
        // (A new pin comes with a new code: the fade's start is in it.)
        if (code) fade!.pin(groups[g * 3]!, groupPin, g * 4);
        glassMoved = true;
      }
    }
    if (glassMoved) {
      glassMoved = false;
      packGlass();
    }
    // The windows of the buildings at their near LOD (every few frames, or on a break): laid
    // out again only when a building's come or go, or one has broken. (They were rewritten
    // and sent to the GPU whole at every LOD change anywhere: on a route at speed through
    // Downtown, 2.9 MB in two frames of three, 4.2 GB in 43 s; the upload, not the draw, was
    // what an integrated GPU's frames waited for. 2026-12-01.)
    if (buildings.length) {
      let same = !windowsStale,
        recoded = false;
      for (let b = 0, i = 0; b < buildings.length; b += 3, i++) {
        const on = !nearDrawn || nearDrawn(buildings[b]!) ? 1 : 0;
        const code = on && fade ? fade.code(buildings[b]!, false) : 0;
        if (code !== nearCode[i]) {
          nearCode[i] = code;
          if (code) fade!.pin(buildings[b]!, nearPin, i * 4);
          recoded = true;
        }
        if (on === near[i]) continue;
        near[i] = on;
        same = false;
      }
      if (same) {
        // The same windows, some of them starting or ending a fade: only their codes go up.
        if (!recoded) return;
        windowsFade.clearUpdateRanges();
        windowsPin.clearUpdateRanges();
        for (let b = 0, i = 0; b < buildings.length; b += 3, i++) {
          if (!near[i]) continue;
          const at = nearAt[i]!,
            end = i + 1 < nearAt.length ? nearAt[i + 1]! : windows.count;
          if (windowsFade.array[at] === nearCode[i] || end <= at) continue;
          windowsFade.array.fill(nearCode[i]!, at, end);
          windowsFade.addUpdateRange(at, end - at);
          if (!nearCode[i]) continue;
          for (let k = at; k < end; k++)
            windowsPin.array.set(nearPin.subarray(i * 4, i * 4 + 4), k * 4);
          windowsPin.addUpdateRange(at * 4, (end - at) * 4);
        }
        windowsFade.needsUpdate = true;
        windowsPin.needsUpdate = true;
        return;
      }
      windowsStale = false;
      let k = 0;
      for (let b = 0, i = 0; b < buildings.length; b += 3, i++) {
        nearAt[i] = k;
        if (!near[i]) continue;
        const first = buildings[b + 1]!,
          count = buildings[b + 2]!;
        for (let id = first; id < first + count; id++)
          if (!broken[id]) {
            windowsFade.array[k] = nearCode[i]!;
            windowsPin.array.set(nearPin.subarray(i * 4, i * 4 + 4), k * 4);
            windows.setMatrixAt(k++, paneMatrix(id));
          }
      }
      windows.count = k;
      windows.instanceMatrix.clearUpdateRanges();
      windows.instanceMatrix.addUpdateRange(0, k * 16);
      windows.instanceMatrix.needsUpdate = true;
      windowsFade.clearUpdateRanges();
      windowsFade.addUpdateRange(0, k);
      windowsFade.needsUpdate = true;
      windowsPin.clearUpdateRanges();
      windowsPin.addUpdateRange(0, k * 4);
      windowsPin.needsUpdate = true;
    }
  };

  return {
    broken,
    /** Mark panes broken (`fx`: with shards and the sound, for breaks seen happening). */
    apply(ids: readonly number[], fx: boolean, sound?: (at: [number, number, number]) => void) {
      let gone = false;
      for (const id of ids) {
        if (id < 0 || id >= n || broken[id]) continue;
        broken[id] = 1;
        if (slot[id]! >= 0) gone = true;
        else stale = windowsStale = true;
        if (fx) {
          burst(id);
          const [x0, y0, z0, x1, y1, z1] = corners(id);
          sound?.([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]);
        }
      }
      // (A planned pane goes in the frame it breaks, as it always did.)
      if (gone) packGlass();
    },
    /**
     * After the frame's LODs are chosen: the panes of the buildings that changed LOD in it
     * (nothing to do in a frame where none did).
     */
    follow() {
      if (changes && changes() !== seen) match();
    },
    update(dtMs: number) {
      if (stale || ++frame >= (changes ? NEAR_NET : NEAR_EVERY)) match();
      if (!live.length) {
        shards.count = 0;
        return;
      }
      const dt = Math.min(0.05, dtMs / 1000);
      let k = 0;
      for (const s of live) {
        s.t += dt;
        s.v.y -= 9.8 * dt;
        s.p.addScaledVector(s.v, dt);
        s.r.x += s.w.x * dt;
        s.r.y += s.w.y * dt;
        s.r.z += s.w.z * dt;
        if (s.t > 2.2) continue;
        live[k++] = s;
      }
      live.length = k;
      for (let i = 0; i < live.length; i++) {
        const s = live[i]!;
        shardTurn.setFromEuler(e.copy(s.r));
        shards.setMatrixAt(i, m.compose(s.p, shardTurn, shardSize.setScalar(s.s)));
      }
      shards.count = live.length;
      shards.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(glass, windows, shards);
      box.dispose();
      windows.geometry.dispose();
      material.dispose();
      shards.geometry.dispose();
      shardMat.dispose();
    },
  };
}
