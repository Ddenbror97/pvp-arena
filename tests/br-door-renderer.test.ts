import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createDoorRenderer,
  DOOR_DRAW_M,
  type DoorLook,
  type DoorLookData,
} from "@/lib/fps/br/door-renderer";
import { doorOwners, modelDoors } from "@/lib/fps/br/doors";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { DOOR_ASSETS, WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * The doors drawn round the camera (door-renderer.ts). Performance audit 2026-11-15 (owner:
 * "Audit Downtown, i feel some kind of lag-spike sometimes in there"): every door of the island
 * was measured, the nearest sorted, and all of them written and uploaded again twice a second,
 * standing still or not.
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
let island: Island;
let collision: CollisionData;
beforeAll(async () => {
  const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
  collision = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8")) as CollisionData;
  island = buildIsland(
    await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`)),
    await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`)),
    meta,
    collision,
  );
}, 120_000);

/** Each drawn door's panel matrix, by door id. */
function panelsOf(doors: ReturnType<typeof createDoorRenderer>) {
  const { drawn, panels } = doors.stats();
  const m = new THREE.Matrix4();
  const out = new Map<number, string>();
  drawn.forEach((id, i) => {
    panels.getMatrixAt(i, m);
    out.set(id, m.elements.map((v) => v.toFixed(4)).join(","));
  });
  expect(panels.count).toBe(drawn.length);
  return out;
}

describe("the doors drawn round the camera", () => {
  it("draws every door within reach, the same after a walk as put down there", () => {
    const walked = createDoorRenderer(new THREE.Scene(), island.doors);
    const cam = new THREE.Vector3();
    // Through Downtown along a street, then out of it to the west: 900 m at a run, 60 a second.
    let now = 0,
      most = 0;
    for (let x = 1600; x > 700; x -= 7 / 60) {
      cam.set(x, 15, 455.1);
      walked.update(1000 / 60, (now += 1000 / 60), cam);
      if (Math.round((x * 60) / 7) % 600) continue;
      // Put down right here: the same doors, each in the same place in the world.
      const fresh = createDoorRenderer(new THREE.Scene(), island.doors);
      fresh.update(0, 0, cam);
      const a = panelsOf(walked),
        b = panelsOf(fresh);
      // (The walk's set was worked out up to 10 m back: compare what both must hold.)
      const sure = island.doors.doors.filter(
        (d) => Math.hypot(d.x - x, d.z - 455.1) < DOOR_DRAW_M - 12,
      );
      most = Math.max(most, sure.length);
      for (const d of sure) {
        expect(a.has(d.id), `door ${d.id} at x ${x.toFixed(0)}`).toBe(true);
        expect(a.get(d.id)).toBe(b.get(d.id));
      }
      // Nothing far away is kept.
      for (const id of a.keys()) {
        const d = island.doors.doors[id]!;
        expect(Math.hypot(d.x - x, d.z - 455.1)).toBeLessThan(DOOR_DRAW_M + 12);
      }
      fresh.dispose();
    }
    // Downtown's doors were in reach on the way.
    expect(most).toBeGreaterThan(300);
    walked.dispose();
  });

  it("works nothing out and uploads nothing while the camera stands still", () => {
    const doors = createDoorRenderer(new THREE.Scene(), island.doors);
    const cam = new THREE.Vector3(1300, 15, 455.1);
    doors.update(16, 0, cam);
    const { panels, linings, picks } = doors.stats();
    const versions = [panels.instanceMatrix.version, linings.instanceMatrix.version];
    // Ten seconds, looking about (a step or two either way).
    for (let f = 1; f <= 600; f++) {
      cam.x = 1300 + Math.sin(f / 30) * 3;
      doors.update(16, f * 16, cam);
    }
    expect(doors.stats().picks).toBe(picks);
    expect([panels.instanceMatrix.version, linings.instanceMatrix.version]).toEqual(versions);
    // A step further and it is worked out again, but the doors already drawn are not rewritten:
    // only the buffers' version changes if a door came or went.
    cam.x = 1312;
    doors.update(16, 10_000, cam);
    expect(doors.stats().picks).toBe(picks + 1);
    doors.dispose();
  });
});

describe("what the doors send to the GPU", () => {
  it("sends the doors drawn at a pick, and only the swinging door's matrix as it swings", () => {
    const doors = createDoorRenderer(new THREE.Scene(), island.doors);
    const cam = new THREE.Vector3(1300, 15, 455.1);
    doors.update(16, 0, cam);
    const { drawn, panels, linings } = doors.stats();
    expect(drawn.length).toBeGreaterThan(20);
    // (Ranges in floats: three.js sends just these; without any it sends the whole buffer,
    // capacity for 1,600 doors and 4,800 linings.)
    expect(panels.instanceMatrix.updateRanges).toEqual([{ start: 0, count: drawn.length * 16 }]);
    expect(linings.instanceMatrix.updateRanges).toEqual([{ start: 0, count: drawn.length * 48 }]);
    panels.instanceMatrix.clearUpdateRanges();
    // A door drawn opens: each frame of its swing sends its own matrix and nothing else.
    const id = drawn[7]!;
    const open = new Uint8Array(island.doors.doors.length);
    doors.apply({ changes: [id * 2 + 1] }, open);
    doors.update(16, 16, cam);
    expect(panels.instanceMatrix.updateRanges).toEqual([{ start: 7 * 16, count: 16 }]);
    doors.dispose();
  });
});

/**
 * A door's lining and its building's LODs (door-renderer.ts DoorLods; owner, 2026-12-06: "still
 * ALOT of buildings windows that flimmer", "its mostly all buildings on the map"). The lining is
 * fitted to the near LOD's doorway and its frame; the middle and far LODs are a whole wall, and
 * past the near ring every lining stood out of it by the frame's depth, under a pixel wide.
 */
describe("a door's lining goes with its building's near LOD", () => {
  const look = (): DoorLook => ({
    data: JSON.parse(readFileSync(`public${DOOR_ASSETS.meta}`, "utf8")) as DoorLookData,
    atlas: new THREE.Texture(),
  });
  /** Each drawn door's three lining boxes, by door id ("": left empty). */
  function liningsOf(doors: ReturnType<typeof createDoorRenderer>) {
    const { drawn, linings } = doors.stats();
    const m = new THREE.Matrix4();
    const out = new Map<number, string>();
    drawn.forEach((id, i) => {
      const boxes: string[] = [];
      for (let k = 0; k < 3; k++) {
        linings.getMatrixAt(i * 3 + k, m);
        if (m.determinant() !== 0) boxes.push(m.elements.map((v) => v.toFixed(4)).join(","));
      }
      expect([0, 3]).toContain(boxes.length);
      out.set(id, boxes.join(";"));
    });
    expect(linings.count).toBe(drawn.length * 3);
    return out;
  }

  it("knows every door's building", () => {
    const owner = doorOwners(island.layout, island.doors);
    expect(owner.length).toBe(island.doors.doors.length);
    // Building by building in layout order, as many each as its model has doorways.
    const expected: number[] = [];
    island.layout.forEach((p, at) => {
      for (let k = modelDoors(collision, p.model).length; k > 0; k--) expected.push(at);
    });
    expect([...owner]).toEqual(expected);
    // And each is that building's own: its model, its turn, within the building's reach.
    for (const d of island.doors.doors) {
      const p = island.layout[owner[d.id]!]!;
      expect(p.model).toBe(d.model);
      expect(p.turn).toBe(d.turn);
    }
    // A list from somewhere else (a tool's, a test's): no building, every lining drawn.
    const other = { ...island.doors, doors: [{ ...island.doors.doors[0]!, model: "no-such" }] };
    expect([...doorOwners(island.layout, other)]).toEqual([-1]);
  });

  it("draws the linings of the buildings at their near LOD, and follows as they change", () => {
    const owner = doorOwners(island.layout, island.doors);
    const near = new Set<number>();
    let changes = 0;
    const cam = new THREE.Vector3(1300, 15, 455.1);
    const doors = createDoorRenderer(new THREE.Scene(), island.doors, look(), {
      owner,
      near: (at) => near.has(at),
      changes: () => changes,
    });
    // (As before: every lining within reach.)
    const all = createDoorRenderer(new THREE.Scene(), island.doors, look());
    doors.update(16, 0, cam);
    all.update(16, 0, cam);
    const { drawn, linings, panels } = doors.stats();
    expect(drawn.length).toBeGreaterThan(20);
    expect(all.stats().drawn).toEqual(drawn);
    expect(all.stats().lined.length).toBeGreaterThan(20);
    // No building near: every door's leaf is drawn, and no lining.
    expect(doors.stats().lined).toEqual([]);
    expect([...liningsOf(doors).values()].every((boxes) => boxes === "")).toBe(true);
    expect(panels.count).toBe(drawn.length);

    // Two buildings take their near LOD: their doors' linings, the same boxes as ever, and
    // nothing else is written or sent.
    const lined = all.stats().lined;
    const first = owner[lined[0]!]!,
      second = owner[lined.find((id) => owner[id] !== first)!]!;
    near.add(first).add(second);
    changes++;
    linings.instanceMatrix.clearUpdateRanges();
    linings.instanceColor!.clearUpdateRanges();
    const version = linings.instanceMatrix.version;
    doors.follow();
    const theirs = lined.filter((id) => owner[id] === first || owner[id] === second);
    expect(theirs.length).toBeGreaterThanOrEqual(2);
    expect(doors.stats().lined).toEqual(theirs);
    const a = liningsOf(doors),
      b = liningsOf(all);
    for (const id of drawn) expect(a.get(id)).toBe(theirs.includes(id) ? b.get(id) : "");
    const places = theirs.map((id) => drawn.indexOf(id));
    expect(linings.instanceMatrix.updateRanges).toEqual(
      places.map((i) => ({ start: i * 48, count: 48 })),
    );
    expect(linings.instanceColor!.updateRanges).toEqual(
      places.map((i) => ({ start: i * 9, count: 9 })),
    );
    expect(linings.instanceMatrix.version).toBe(version + 1);
    // In their door's rim colour.
    const colour = new THREE.Color(),
      wanted = new THREE.Color();
    for (const i of places) {
      linings.getColorAt(i * 3, colour);
      all.stats().linings.getColorAt(i * 3, wanted);
      expect(colour.getHex()).toBe(wanted.getHex());
    }

    // Nothing changed: nothing worked out, nothing sent (a frame's update and its follow).
    doors.update(16, 16, cam);
    doors.follow();
    expect(linings.instanceMatrix.version).toBe(version + 1);

    // One of them leaves its near LOD: its linings go, the other's stay.
    near.delete(first);
    changes++;
    linings.instanceMatrix.clearUpdateRanges();
    doors.update(16, 32, cam);
    expect(doors.stats().lined).toEqual(theirs.filter((id) => owner[id] === second));
    expect(linings.instanceMatrix.updateRanges).toEqual(
      theirs
        .filter((id) => owner[id] === first)
        .map((id) => ({ start: drawn.indexOf(id) * 48, count: 48 })),
    );

    // A door that comes into reach is laid out as its building is then.
    near.clear();
    for (const at of new Set(owner)) near.add(at);
    changes++;
    cam.x = 1280;
    doors.update(16, 48, cam);
    all.update(16, 48, cam);
    expect(doors.stats().drawn).toEqual(all.stats().drawn);
    expect(doors.stats().lined).toEqual(all.stats().lined);
    expect(liningsOf(doors)).toEqual(liningsOf(all));
    doors.dispose();
    all.dispose();
  });

  it("is wired to the buildings' LODs in the game, in the frame they change", () => {
    const arena = readFileSync("src/lib/fps/br/br-arena.ts", "utf8").replace(/\s+/g, " ");
    expect(arena).toContain(
      "doorsFx = createDoorRenderer(scene, island.island.doors, island.doorLook, { owner: doorOwners(island.island.layout, island.island.doors), near: nearDrawn, changes: island.lodChanges, });",
    );
    // After the frame's LODs are chosen, with the windows' panes.
    expect(arena.split("paneFx?.follow(); doorsFx?.follow();").length).toBe(3);
  });
});
