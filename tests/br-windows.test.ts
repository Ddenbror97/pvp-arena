import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { listPanes, shatterAlong, withPanes, type Pane } from "@/lib/fps/br/panes";
import { brNadeAdvance, brNadeStart, followGlass } from "@/lib/fps/br/grenades";
import { nadePath } from "@/lib/fps/br/nade-preview";
import { eyeHeight } from "@/lib/fps/map";
import { pickUp } from "@/lib/fps/br/inventory";
import {
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrAct,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { TICK_MS } from "@/lib/fps/simulation";
import windowPanes from "@/lib/fps/br/window-panes.json";
import { shapeOf } from "@/lib/fps/br/colourways";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * Every building's window glass breakable (owner, 2026-11-23: "Add glass windows to
 * apartments/buildings … they should have the breaking window ones with the sound. also fix
 * buildings with a window but no glass, it looks like glass but there is nothing there").
 * art/blender/br/glass_panes.mjs took the glass out of the buildings' near LODs and listed it
 * (window-panes.json); here on the island's own placements: whole glass stops a player, a shot
 * breaks it, and then the window is an opening (its collision was cut away where the textured
 * kit's glass had collided as wall).
 */
const buffer = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const manifest = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8")) as {
  models: Record<string, { lods: Array<{ file: string }> }>;
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, collision);
const all = listPanes(island.panes);
const models = (windowPanes as unknown as { revision: string; models: Record<string, number[][]> })
  .models;
/**
 * The manifest of revision `rev`: its file while it is published (the live revision, or one
 * being built), else the excerpt kept for these tests once a later revision replaced it
 * (tests/fixtures/br-superseded-manifests.json: the models the panes were cut from).
 */
function manifestOf(rev: string): typeof manifest {
  const file = `public/fps/br/models/models.${rev}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as typeof manifest;
  const kept = (
    JSON.parse(readFileSync("tests/fixtures/br-superseded-manifests.json", "utf8")) as Record<
      string,
      typeof manifest | undefined
    >
  )[rev];
  if (!kept?.models)
    throw new Error(
      `models.${rev}.json is not published and has no excerpt in tests/fixtures/br-superseded-manifests.json`,
    );
  return kept;
}

/** The middle of a pane, its thin axis (0: x, 2: z), and a point `d` m off it either way. */
function across(p: Pane, d: number) {
  const [x0, y0, z0, x1, y1, z1] = p.box;
  const thin = x1 - x0 < z1 - z0 ? 0 : 2;
  const mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] as [number, number, number];
  const off = (s: number) =>
    [mid[0] + (thin === 0 ? s * d : 0), mid[1], mid[2] + (thin === 2 ? s * d : 0)] as [
      number,
      number,
      number,
    ];
  return { mid, thin, a: off(-1), b: off(1) };
}

describe("the buildings' windows are breakable glass", () => {
  it("belong to this world revision, and the near LODs they came out of are its own", () => {
    // Cut against the revision named in the file; a later one (vehicles-v1: the parked cars) may
    // carry them on only with these models' entries exactly as they were. (But for a far LOD
    // on the far atlas, 2026-11-23: the panes came out of the near LOD, and the far one has
    // its glass in its texture.)
    const cut = (windowPanes as { revision: string }).revision;
    // Buildings whose panes were cut in a later revision, as they were built (the military
    // base's, garrison-v2, 2026-11-23).
    const cuts = (windowPanes as { cuts?: Record<string, string> }).cuts ?? {};
    // (Or that file with its window reveals lit as the wall, reveal-v1, 2026-11-24: the same
    // triangles in the same places, new normals. Or fix-v1, 2026-11-29: a part moved, the
    // windows where they were. Or rails-v1, 2026-11-30: La Shopping's mall rebuilt with two
    // rails at its stair heads, carry_rebuild.mjs: the windows where they were, the rails'
    // triangles more.)
    const asCut = (
      l: { file: string; kB?: number; tris?: number },
      was: { file: string; kB?: number; tris?: number },
    ) =>
      /\.(reveal-v1|fix-v1)\.lod0\.glb$/.test(l.file)
        ? { ...l, file: was.file, kB: was.kB }
        : // (Or corners-v1, 2026-11-30: its outside corners' slots closed, close_corners.mjs: the
          // windows where they were, a strip a slot more. Or heads-v1, 2026-12-08: the town
          // kit's link doorways given a head, patch_parts.mjs: the windows where they were, the
          // heads' faces more.)
          /\.(rails-v1|corners-v1|heads-v1|hqslots-v1)\.lod0\.glb$/.test(l.file) &&
            (l.tris ?? 0) > (was.tris ?? 0)
          ? { ...l, file: was.file, kB: was.kB, tris: was.tris }
          : // (Or rooms-v1, 2026-11-30: a chimney stack cut out of the upper rooms or a stone
            // base course opened round the windows, room_fixes.mjs, and quads a coplanar lift
            // had split mended, mend_split_quads.mjs: the windows where they were. Or rooms-v2,
            // 2026-12-01: the room faces in outside materials marked to be shaded from outside,
            // room_surfaces.mjs: the same triangles. Or bands-v1, 2026-12-03, owner: "a white
            // line crossed over the door gap": a string course cut open across each doorway,
            // open_bands.mjs: the windows where they were, the course's ends capped. Or caps-v1,
            // 2026-12-03: the overhanging caps' undersides drawn, close_caps.mjs. Or roofs-v1,
            // 2026-12-03: the railings' pane bottoms out, the copings' undersides out past their
            // faces, lifted tops' walls up to them, the rooms' trim lifted off the walls,
            // roof_fixes.mjs and offset_coplanar.mjs. Or seams-v1, 2026-12-04: the base courses'
            // tops off the doorways, corners closed, three slots beside a doorway walled up. Or tjunc-v1: triangles split at T-junctions,
            // mend_t_junctions.mjs: the same surfaces. Or seal-v1, 2026-12-12: the building kit's
            // outer walls' lifted corner strips put back, faces through them moved in,
            // seal_wall_corners.mjs: the windows where they were. Or linkmove-v1, 2026-12-14: link
            // doorways a room's wall cut in two moved, walled up or the wall stopped short of
            // them, inside: the windows where they were.)
            /\.(rooms-v[12]|bands-v1|caps-v1|roofs-v1|seams-v1|tjunc-v1|seal-v1|linkmove-v1|slotjamb-v1)\.lod0\.glb$/.test(
                l.file,
              )
            ? { ...l, file: was.file, kB: was.kB, tris: was.tris }
            : l;
    for (const rev of new Set(Object.values(cuts))) {
      const then = manifestOf(rev);
      for (const [id, r] of Object.entries(cuts))
        if (r === rev) {
          const was = then.models[id]!.lods[0] as { file: string; kB?: number };
          expect(asCut(manifest.models[id]!.lods[0] as typeof was, was), id).toEqual(was);
        }
    }
    if (cut !== WORLD_ASSETS.revision) {
      const then = manifestOf(cut);
      for (const id of Object.keys(models)) {
        if (cuts[id]) continue;
        const now = manifest.models[id]! as unknown as { lods: Array<{ farFacade?: boolean }> };
        const was = then.models[id]! as unknown as { lods: unknown[] };
        expect(now.lods.length, id).toBe(was.lods.length);
        // (Or one with its last overlapping faces lifted apart, 2026-11-24: the same triangles,
        // a few moved 1.5 cm along their normal. Or one with its window reveals lit as the wall,
        // reveal-v1, 2026-11-24: the same triangles in the same places, new normals.)
        const lifted = (l: unknown) =>
          /\.(zfix-v21|reveal-v1)\.lod\d\.glb$/.test((l as { file: string }).file);
        // (Or one with faces added where it was left open, gaps-v1, 2026-11-27, or jambs-v1,
        // 2026-12-04, Bayview's doors' jambs and slab undersides: the townhouse's
        // window its stair crossed walled up, panes and all; the apartments' slit by the
        // stairwell door: more triangles, the other windows where they were. Or its floors moved
        // to their finishes, floor_finish.mjs: the same triangles.)
        // (Or, polish-v1, 2026-11-29: a floor carried to its walls, the barn's loft door opened:
        // the same, a few faces added or cut. Or, dress-v1, 2026-11-29: the older procedural
        // buildings' near LOD textured, dress_generic.mjs, a frame round every pane: the same
        // faces, the frames' added.)
        // (Or fix-v1, 2026-11-29: a part moved, move_parts.mjs, or faces added or set on a line,
        // the garage's fix_garage_kerbs.mjs and add_garage_walls.mjs.)
        // (Or, 2026-11-30, a middle LOD made one look with the near one: its own triangles in
        // the colours the near LOD shows there, looks-v1, with a tower storey's room walls
        // added.)
        // (Or, rooms-v1, 2026-11-30: a chimney stack cut out of the upper rooms, a base course
        // opened round the windows, split quads mended: faces cut, added or moved a few cm.)
        const roomed = (l: unknown) =>
          /\.(rooms-v1\.lod[01]|bands-v1\.lod0|caps-v1\.lod[01]|roofs-v1\.lod[01]|seams-v1\.lod[01]|tjunc-v1\.lod[01])\.glb$/.test(
            (l as { file: string }).file,
          );
        // (Or, rooms-v2, 2026-12-01: a dressed near LOD's room faces in outside materials
        // marked to be shaded from outside: the same triangles.)
        const patched = (l: unknown) =>
          /\.(gaps-v1|jambs-v1|polish-v1|dress-v1|fix-v1|rooms-v2|heads-v1|hqslots-v1|seal-v1|linkmove-v1|slotjamb-v1)\.lod\d\.glb$/.test(
            (l as { file: string }).file,
          ) || /\.(looks-v[12]\.lod1|corners-v1\.lod0)\.glb$/.test((l as { file: string }).file);
        for (const [i, l] of now.lods.entries())
          if (lifted(l))
            expect((l as { tris: number }).tris, id).toBe((was.lods[i] as { tris: number }).tris);
          else if (roomed(l)) continue;
          else if (patched(l))
            expect((l as { tris: number }).tris, id).toBeGreaterThanOrEqual(
              (was.lods[i] as { tris: number }).tris,
            );
        const kept = now.lods.map((l) => !l.farFacade && !lifted(l) && !patched(l) && !roomed(l));
        expect(
          kept[0] || lifted(now.lods[0]) || patched(now.lods[0]) || roomed(now.lods[0]),
          id,
        ).toBe(true);
        expect({ ...now, lods: now.lods.filter((_, i) => kept[i]) }, id).toEqual({
          ...was,
          lods: was.lods.filter((_, i) => kept[i]),
        });
      }
    }
    const ids = Object.keys(models);
    // The procedural houses and blocks, the textured kit's towns and works among them.
    for (const id of [
      "apartment",
      "bungalow",
      "townhouse",
      "bauhaus-block",
      "cove-house-red",
      "rural-store-1",
      "rural-store-5",
      "brick-shop",
      "garage",
      "warehouse",
      "house",
      "rural-house",
      "rural-mobile-home",
      "rural-wood-1",
      "rural-wood-4",
      "rural-diner",
      // The rebuilt towns' houses (build_towns.mjs, 2026-11-27).
      "ns-brick-walkup",
      "mh-tenement",
      "cr-hacienda",
      "rw-mercantile",
    ])
      expect(ids).toContain(id);
    for (const id of ids) {
      // (Or that file with its last overlapping faces lifted apart, zfix-v21, or with its window
      // reveals lit as the wall, reveal-v1, or with faces added where it was left open, gaps-v1,
      // or a floor carried to its walls, polish-v1, or textured with its panes framed, dress-v1,
      // or a part moved, fix-v1, or rebuilt with rails added, rails-v1, or its outside corners'
      // slots closed, corners-v1, or its rooms fixed, rooms-v1, or its room faces marked,
      // rooms-v2, or a string course opened across its doorways, bands-v1, or its caps' undersides
      // drawn, caps-v1, or its roof's gaps closed, roofs-v1, or its link doorways given a head,
      // heads-v1, or a slot beside a doorway walled up, hqslots-v1, or its outer walls' corners
      // sealed, seal-v1, or a doorway a wall cut in two moved or closed, linkmove-v1.)
      expect(manifest.models[id]!.lods[0]!.file).toMatch(
        new RegExp(
          `\\.(${cuts[id] ?? cut}|zfix-v21|reveal-v1|gaps-v1|polish-v1|dress-v1|fix-v1|rails-v1|corners-v1|rooms-v1|rooms-v2|bands-v1|caps-v1|roofs-v1|seams-v1|tjunc-v1|jambs-v1|heads-v1|hqslots-v1|seal-v1|linkmove-v1|slotjamb-v1)\\.lod0\\.`,
        ),
      );
      for (const [x0, x1, z0, z1, y0, y1] of models[id]!) {
        // Upright slabs, thin one way.
        expect(Math.min(x1! - x0!, z1! - z0!)).toBeLessThanOrEqual(0.081);
        expect(Math.max(x1! - x0!, z1! - z0!)).toBeGreaterThanOrEqual(0.25);
        expect(Math.max(x1! - x0!, z1! - z0!)).toBeLessThanOrEqual(1.81);
        expect(y1! - y0!).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it("are placed with every building that has them, each knowing its building", () => {
    const windows = all.filter((p) => p.placement !== undefined);
    let expected = 0;
    for (const p of island.layout) expected += models[shapeOf(p.model)]?.length ?? 0;
    expect(windows.length).toBe(expected);
    expect(windows.length).toBeGreaterThan(20_000);
    for (const p of windows.slice(0, 5000))
      expect(models[shapeOf(island.layout[p.placement!]!.model)]).toBeDefined();
  });

  // (The procedural houses, the textured kit's towns and works, and the windows cut_windows.mjs
  // cut through blank walls and painted-on windows.)
  for (const model of [
    "bungalow",
    "apartment",
    "cove-house-red",
    "ew-control-house",
    "rural-store-1",
    // (The rebuilt towns' corner shop in place of rural-store-3, which no town places now.)
    "ns-corner-store",
    "brick-shop",
    "garage",
    "house",
    "rural-house",
    "rural-wood-1",
    "rural-diner",
  ])
    it(`${model}: whole glass stops a player, a shot breaks it, then it is an opening`, () => {
      const broken = new Uint8Array(island.panes.count);
      const glazed = withPanes(island.solid, island.panes, broken);
      const at = island.layout.findIndex((p) => p.model === model);
      expect(at).toBeGreaterThanOrEqual(0);
      const panes = all.filter((p) => p.placement === at);
      expect(panes.length).toBe(models[shapeOf(model)]!.length);
      // A pane with room for a hull (the widest at the lowest storey).
      const lowest = Math.min(...panes.map((p) => p.box[1]));
      const pane = panes
        .filter((p) => p.box[1] < lowest + 0.5)
        .sort((a, b) => {
          const w = (p: Pane) => Math.max(p.box[3] - p.box[0], p.box[5] - p.box[2]);
          return w(b) - w(a);
        })[0]!;
      const { mid, a, b } = across(pane, 0.6);
      // Whole: a body in the opening is blocked by the glass only.
      const feet = mid[1] - 0.2;
      expect(glazed.blocked(mid[0], feet, mid[2], 0.4, 0.05)).toBe(true);
      // The shot crosses it from outside: it breaks, and only it.
      const before = broken.reduce((n, v) => n + v, 0);
      shatterAlong(glazed, a[0], a[1], a[2], b[0] - a[0], 0, b[2] - a[2], 1.2);
      expect(broken[pane.id]).toBe(1);
      expect(broken.reduce((n, v) => n + v, 0)).toBe(before + 1);
      // Broken: nothing in the opening (the wall's collision was cut where the glass stood).
      expect(glazed.blocked(mid[0], feet, mid[2], 0.4, 0.05)).toBe(false);
      const ray = island.solid.raycast(a[0], a[1], a[2], b[0] - a[0], 0, b[2] - a[2], 1.2);
      expect(ray === null || ray.distance > 1.15).toBe(true);
    });
});

/**
 * Not only bullets (owner, 2026-11-23: "make the windows breakble with a knife hit and
 * granades. it only works with weapons right now"): in a match, a knife swing at a window, a
 * grenade thrown through one and an HE blast beside one each break it.
 */
describe("the windows break to a knife and to grenades", () => {
  const at = island.layout.findIndex((p) => p.model === "bungalow");
  // The bungalow's widest ground-floor pane, and the side of it a player can stand on.
  const pane = all
    .filter((p) => p.placement === at && p.box[1] - island.layout[at]!.y < 1.5)
    .sort((a, b) => {
      const w = (p: Pane) => Math.max(p.box[3] - p.box[0], p.box[5] - p.box[2]);
      return w(b) - w(a);
    })[0]!;
  const { mid, thin } = across(pane, 0);

  /** A match with seat 0 a human standing `d` m out from the pane, facing it; everyone else away. */
  function stand(d: number) {
    const state = createBrMatch(meta, 7, (x, z) => hf.heightAt(x, z));
    seatHuman(state, "u1", "One");
    state.phase = "active";
    for (const s of state.seats) {
      s.body.x = mid[0] + 400 + s.seat * 4;
      s.body.z = mid[2] + 400;
      s.body.y = island.solid.supportAt(s.body.x, s.body.z, 0.35, 1e4);
      s.body.phase = "ground";
      s.body.grounded = true;
    }
    // Outside: the side of the glass where a player standing there is free.
    let best: { x: number; z: number; y: number } | null = null;
    for (const sign of [1, -1]) {
      const x = mid[0] + (thin === 0 ? sign * d : 0),
        z = mid[2] + (thin === 2 ? sign * d : 0);
      const y = island.solid.supportAt(x, z, 0.35, mid[1] + 1);
      if (Math.abs(y - (pane.box[1] - 1)) > 1.6 || island.solid.blocked(x, y, z, 1.8, 0.4))
        continue;
      if (!best || y < best.y) best = { x, z, y };
    }
    expect(best).not.toBeNull();
    const me = state.seats[0]!;
    Object.assign(me.body, { ...best!, phase: "ground", grounded: true, velocityY: 0 });
    const eye = { x: best!.x, y: best!.y + 1.6, z: best!.z };
    const yaw = Math.atan2(-(mid[0] - eye.x), -(mid[2] - eye.z));
    const pitch = Math.atan2(mid[1] - eye.y, d);
    let t = 1000;
    const tick = (inp: Partial<BrInput> = {}, acts: BrAct[] = []) => {
      t += TICK_MS;
      stepBrMatch(
        state,
        island.solid,
        meta,
        new Map([[0, { seq: state.tick, forward: 0, strafe: 0, yaw, pitch, ...inp }]]),
        t,
        TICK_MS,
        new Map([[0, acts]]),
      );
      return state.combat;
    };
    return { state, me, yaw, pitch, tick };
  }
  const whole = (state: BrMatchState) => !state.paneBroken?.[pane.id];

  it("a knife slash at the glass breaks it", () => {
    const { state, me, tick } = stand(0.9);
    for (let i = 0; i < 12; i++) tick();
    expect(me.kit.active).toBe(-1);
    expect(whole(state)).toBe(true);
    tick({ fire: true });
    tick();
    expect(whole(state)).toBe(false);
  });

  it("a grenade thrown through the window breaks it on the way", () => {
    const { state, me, tick } = stand(3);
    pickUp(me.kit, { item: "grenade-smoke", qty: 1 });
    for (let i = 0; i < 6; i++) tick();
    tick({}, [{ act: "throw", nade: "smoke", kind: "over" }]);
    for (let i = 0; i < 30 && whole(state); i++) tick();
    expect(whole(state)).toBe(false);
  });

  it("a grenade thrown at the window breaks it and goes into the room, and stays in", () => {
    // Owner, 2026-11-30: "when aiming at windows the granade should not bounch back it should
    // break the window and go in". Thrown at the glass from the street, every throw.
    // Aimed as a player aims: the preview's arc through the middle of the glass.
    const plane = thin === 0 ? mid[0] : mid[2];
    const glazed = withPanes(island.solid, island.panes, new Uint8Array(island.panes.count));
    const [x0, y0, z0, x1, y1, z1] = pane.box;
    const half = { w: (thin === 0 ? z1 - z0 : x1 - x0) / 2, h: (y1 - y0) / 2 };
    for (const [d, kind] of [
      [3, "over"],
      [3, "medium"],
      [5, "over"],
      [5, "medium"],
      [8, "over"],
      [8, "medium"],
    ] as const) {
      const { state, me, yaw, tick } = stand(d);
      const side = Math.sign((thin === 0 ? me.body.x : me.body.z) - plane);
      const eye = { x: me.body.x, y: me.body.y + eyeHeight(me.body), z: me.body.z };
      let aim: { pitch: number; off: number } | null = null;
      for (let pitch = -0.6; pitch <= 1.2; pitch += 0.005) {
        const { points } = nadePath(glazed, eye, yaw, pitch, kind);
        for (let k = 3; k + 2 < points.length; k += 3) {
          const a = (thin === 0 ? points[k - 3]! : points[k - 1]!) - plane,
            b = (thin === 0 ? points[k]! : points[k + 2]!) - plane;
          if (a * side <= 0 || b * side > 0) continue;
          const t = a / (a - b);
          const along = (i: number) =>
            points[k - 3 + i]! + (points[k + i]! - points[k - 3 + i]!) * t;
          const off = Math.max(
            Math.abs(along(thin === 0 ? 2 : 0) - (thin === 0 ? mid[2] : mid[0])) / half.w,
            Math.abs(along(1) - mid[1]) / half.h,
          );
          if (!aim || off < aim.off) aim = { pitch, off };
          break;
        }
      }
      expect(aim && aim.off, `${d} m ${kind}`).toBeLessThan(0.5);
      // The preview's marker lies in the room, behind the glass, where it will come down.
      const { landing } = nadePath(glazed, eye, yaw, aim!.pitch, kind);
      expect(((thin === 0 ? landing!.x : landing!.z) - plane) * side).toBeLessThan(-0.15);
      pickUp(me.kit, { item: "grenade-smoke", qty: 1 });
      for (let i = 0; i < 6; i++) tick({ pitch: aim!.pitch });
      const thrown = tick({ pitch: aim!.pitch }, [{ act: "throw", nade: "smoke", kind }]).find(
        (e) => e.type === "nade",
      );
      // The glass it goes through is sent with it, for the clients to fly it the same.
      expect(thrown && "g" in thrown ? thrown.g : [], `${d} m ${kind}`).toContain(pane.id);
      const nade = state.nades.at(-1)!;
      for (let i = 0; i < 160; i++) tick({ pitch: aim!.pitch });
      expect(whole(state)).toBe(false);
      const { x, y, z } = nade.sim;
      // Behind the glass, in the room, on the floor of it.
      expect(((thin === 0 ? x : z) - plane) * side, `${d} m ${kind}`).toBeLessThan(-0.15);
      expect(Math.abs(y - (pane.box[1] - 1)), `${d} m ${kind}`).toBeLessThan(1.2);
      // A client flies it from the throw alone (nade-renderer.ts), to the same place.
      if (thrown?.type !== "nade") throw new Error("no throw");
      const sim = brNadeStart(
        { x: thrown.o[0], y: thrown.o[1], z: thrown.o[2] },
        { x: thrown.v[0], y: thrown.v[1], z: thrown.v[2] },
      );
      const client = withPanes(island.solid, island.panes, new Uint8Array(island.panes.count));
      const at = {};
      brNadeAdvance(sim, client, nade.sim.n, undefined, followGlass(client, thrown.g ?? [], at));
      expect(sim.n).toBe(nade.sim.n);
      expect(Math.hypot(sim.x - x, sim.y - y, sim.z - z), `${d} m ${kind}`).toBeLessThan(1e-6);
    }
  });

  it("an HE blast beside the window breaks it", () => {
    const { state, me, tick } = stand(1.5);
    pickUp(me.kit, { item: "grenade-he", qty: 1 });
    me.kit.hp = 100_000;
    for (let i = 0; i < 6; i++) tick();
    // Dropped at the feet, facing away from the window.
    tick({ pitch: -1.5, yaw: 0 }, [{ act: "throw", nade: "he", kind: "under" }]);
    let boom = false;
    for (let i = 0; i < 120 && !boom; i++) {
      const e = tick({ pitch: -1.5 });
      boom = e.some((x) => x.type === "boom");
      if (!boom) expect(whole(state)).toBe(true);
    }
    expect(boom).toBe(true);
    expect(whole(state)).toBe(false);
  });
});
