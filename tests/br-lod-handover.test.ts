import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { islandPanes, paneOwners } from "@/lib/fps/br/panes";
import { createPaneRenderer } from "@/lib/fps/br/pane-renderer";
import {
  applyInteriorStyle,
  applyRoomShade,
  INTERIOR_FLOORS,
  INTERIOR_WALLS,
  outsideRooms,
  ROOM_SHADE,
  roomLight,
  roomShade,
} from "@/lib/fps/br/interior-style";
import { RINGS } from "@/lib/fps/br/props-renderer";
import type { Placement } from "@/lib/fps/br/layout";

/**
 * Owner, 2026-11-30: "player approaches any building and the building quickly change design
 * outside/inside super fast … its like a flash". Two things, both at the moment a building's
 * near LOD takes over from its middle one (scripts/br/explorer/lod-walk.mjs, frame by frame):
 *  - its windows' panes came one to four frames after it, the lit rooms showing white through
 *    every opening meanwhile;
 *  - its rooms, lit as if in full sun, showed through the glass in each house's own paint,
 *    which the one picture its model's middle and far LODs are could not match.
 */
describe("a building's near LOD taking over", () => {
  const places = [
    { model: "house", x: 0, y: 0, z: 0, turn: 0, poi: "t" },
    { model: "house", x: 40, y: 0, z: 0, turn: 0, poi: "t" },
  ] as Placement[];
  const set = islandPanes(places);
  // (The windows' draw is the first the pane renderer adds to the scene.)
  const windowsOf = (scene: THREE.Scene) =>
    scene.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;

  it("has its windows' glass in the same frame", () => {
    const scene = new THREE.Scene();
    const near = new Set<number>();
    let changes = 0;
    const panes = createPaneRenderer(
      scene,
      set,
      (i) => near.has(i),
      { owner: paneOwners(places), drawn: () => true },
      () => changes,
    );
    const windows = windowsOf(scene);
    const each = set.placement.filter((p) => p === 0).length;
    expect(each).toBeGreaterThan(3);
    panes.update(16);
    panes.follow();
    expect(windows.count).toBe(0);
    // The first house takes its near LOD in this frame's LOD pass: its glass with it, with no
    // frame drawn between.
    near.add(0);
    changes++;
    panes.follow();
    expect(windows.count).toBe(each);
    // And goes with it.
    near.delete(0);
    near.add(1);
    changes++;
    panes.follow();
    expect(windows.count).toBe(set.placement.filter((p) => p === 1).length);
  });

  it("does not rewrite the windows in a frame where no building changed LOD", () => {
    const scene = new THREE.Scene();
    const near = new Set<number>([0]);
    const panes = createPaneRenderer(
      scene,
      set,
      (i) => near.has(i),
      { owner: paneOwners(places), drawn: () => true },
      () => 0,
    );
    const windows = windowsOf(scene);
    panes.update(16);
    for (let f = 0; f < 5; f++) panes.update(16);
    const version = windows.instanceMatrix.version;
    for (let f = 0; f < 20; f++) {
      panes.update(16);
      panes.follow();
    }
    expect(windows.instanceMatrix.version).toBe(version);
  });

  /**
   * A house of rooms 10 × 8 m (its mesh scaled and moved in the model, as the downloads' are),
   * with a porch reaching 3 m beyond them, placed turned and away from the origin.
   */
  const house = () => {
    const scene = new THREE.Group();
    const rooms = new THREE.Mesh(
      new THREE.BoxGeometry(5, 1.5, 4),
      new THREE.MeshStandardMaterial({ name: INTERIOR_WALLS }),
    );
    rooms.scale.setScalar(2);
    rooms.position.set(1, 1.5, 0.5);
    const porch = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.2, 3),
      new THREE.MeshStandardMaterial(),
    );
    porch.position.set(1, 0.1, 6);
    scene.add(rooms, porch);
    scene.updateMatrixWorld(true);
    const placed = new THREE.Matrix4().compose(
      new THREE.Vector3(300, 20, -140),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
      new THREE.Vector3(1, 1, 1),
    );
    // As the instance draws it: placement × its mesh's matrix in the model.
    const place = placed.clone().multiply(rooms.matrixWorld);
    const unlocal = rooms.matrixWorld.clone().invert();
    const shade = roomShade(scene, RINGS["dwelling"]![0]);
    // A point `out` m outside the rooms' front wall (+z in the model), at eye height.
    const front = (out: number) => new THREE.Vector3(1, 1.7, 4.5 + out).applyMatrix4(placed);
    return { scene, place, unlocal, shade, front };
  };

  it("keeps a house's rooms in shade from the street, at any distance (owner: driving close)", () => {
    // Owner, 2026-11-30: "The inside of buildings still "lights up" on the inside of the
    // buildings while driving a car and getting close": they faded up from 90 to 45 m.
    expect(ROOM_SHADE.level).toBeLessThan(0.5);
    const { place, unlocal, shade, front } = house();
    // Driving up to it from 600 m (where the pictures of it are taken) to its door: the same.
    for (let out = 600; out >= ROOM_SHADE.door; out -= 0.5)
      expect(roomLight(outsideRooms(front(out), place, unlocal, shade))).toBeCloseTo(
        ROOM_SHADE.level,
        6,
      );
    // Past it on the road 20 m off, from end to end: the same.
    for (let along = -200; along <= 200; along += 1) {
      const eye = new THREE.Vector3(along, 1.7, 24.5).applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(300, 20, -140),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      expect(roomLight(outsideRooms(eye, place, unlocal, shade))).toBeCloseTo(ROOM_SHADE.level, 6);
    }
    // In metres of the world, though the mesh is scaled in the model, the house turned.
    expect(outsideRooms(front(1), place, unlocal, shade)).toBeCloseTo(1, 4);
    // On the porch, at the door, coming up; inside, lit throughout.
    expect(roomLight(outsideRooms(front(1), place, unlocal, shade))).toBeGreaterThan(
      ROOM_SHADE.level,
    );
    for (const [x, z] of [
      [1, 0.5],
      [-3.9, -3.4],
      [5.9, 4.4],
    ] as const) {
      const eye = new THREE.Vector3(x, 1.7, z).applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(300, 20, -140),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      expect(roomLight(outsideRooms(eye, place, unlocal, shade))).toBe(1);
    }
  });

  it("lights a hall to its far end, from outside too, as its pictures show it", () => {
    const scene = new THREE.Group();
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(110, 0.2, 60),
      new THREE.MeshStandardMaterial({ name: INTERIOR_FLOORS }),
    );
    scene.add(floor);
    scene.updateMatrixWorld(true);
    const shade = roomShade(scene, RINGS["building"]![0]);
    const eye = new THREE.Vector3(400, 2, 0);
    expect(outsideRooms(eye, new THREE.Matrix4(), new THREE.Matrix4(), shade)).toBe(0);
    // And the same building class's house-sized blocks stand in shade.
    floor.geometry = new THREE.BoxGeometry(30, 0.2, 20);
    expect(
      outsideRooms(
        eye,
        new THREE.Matrix4(),
        new THREE.Matrix4(),
        roomShade(scene, RINGS["building"]![0]),
      ),
    ).toBeGreaterThan(300);
  });

  it("works out the eye's distance outside the rooms in the rooms' own shader", () => {
    const { shade, unlocal } = house();
    const material = new THREE.MeshStandardMaterial({ name: INTERIOR_WALLS });
    applyInteriorStyle(material, "home", null, shade, unlocal);
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: "#include <common>\n#include <project_vertex>",
      fragmentShader: "#include <common>\n#include <color_fragment>",
    };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms["uBrInBoxMin"]).toBe(shade.min);
    expect(shader.uniforms["uBrInBoxMax"]).toBe(shade.max);
    expect((shader.uniforms["uBrInUnlocal"]!.value as THREE.Matrix4).equals(unlocal)).toBe(true);
    expect(shader.vertexShader).toMatch(/brPlace = brPlace \* instanceMatrix;/);
    expect(shader.vertexShader).toMatch(
      /vBrInOut = length\(mat3\(brPlace\) \* \(clamp\(brCam, uBrInBoxMin, uBrInBoxMax\) - brCam\)\);/,
    );
    expect(shader.fragmentShader).toMatch(
      new RegExp(
        `smoothstep\\(0\\.0, ${ROOM_SHADE.door.toFixed(1).replace(".", "\\.")}, vBrInOut\\)`,
      ),
    );
    // Nothing in it goes by the eye's distance from the wall it draws any more.
    expect(shader.fragmentShader).not.toMatch(/distance\(cameraPosition, vBrInWorld\)/);
  });

  it("shades a room's faces in the building's other materials as its rooms (owner: Arena)", () => {
    // Owner, 2026-12-01: "arena nighberhood buildinds have this issue with the inside lights up
    // when running close to the propertys". The older procedural buildings' ceilings are in the
    // facade's paint and concrete: the faces room_surfaces.mjs marked (`_room`) are shaded with
    // the rooms, by the same sum, and only those.
    const { shade, unlocal } = house();
    const paint = new THREE.MeshStandardMaterial({ name: "apartment-paint" });
    applyRoomShade(paint, shade, unlocal);
    const compile = (material: THREE.Material) => {
      const shader = {
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: "#include <common>\n#include <project_vertex>",
        fragmentShader: "#include <common>\n#include <emissivemap_fragment>",
      };
      material.onBeforeCompile(shader as never, null as never);
      return shader;
    };
    const shader = compile(paint);
    expect(shader.uniforms["uBrInBoxMin"]).toBe(shade.min);
    expect(shader.uniforms["uBrInBoxMax"]).toBe(shade.max);
    expect((shader.uniforms["uBrInUnlocal"]!.value as THREE.Matrix4).equals(unlocal)).toBe(true);
    expect(shader.vertexShader).toMatch(/attribute float _room;/);
    expect(shader.vertexShader).toMatch(/vBrRoom = _room;/);
    expect(shader.vertexShader).toMatch(
      /vBrInOut = length\(mat3\(brPlace\) \* \(clamp\(brCam, uBrInBoxMin, uBrInBoxMax\) - brCam\)\);/,
    );
    expect(shader.fragmentShader).toMatch(
      new RegExp(
        `mix\\(1\\.0, ${ROOM_SHADE.level.toFixed(2).replace(".", "\\.")}, step\\(0\\.5, vBrRoom\\) \\* ` +
          `smoothstep\\(0\\.0, ${ROOM_SHADE.door.toFixed(1).replace(".", "\\.")}, vBrInOut\\)\\)`,
      ),
    );
    expect(shader.fragmentShader).toMatch(/#include <emissivemap_fragment>$/);
    // Once: a second call adds nothing.
    const hook = paint.onBeforeCompile;
    applyRoomShade(paint, shade, unlocal);
    expect(paint.onBeforeCompile).toBe(hook);
    // The rooms' own materials keep their own patch (the rooms' shade is in it already).
    const walls = new THREE.MeshStandardMaterial({ name: INTERIOR_WALLS });
    applyInteriorStyle(walls, "home", null, shade, unlocal);
    const interior = walls.onBeforeCompile;
    applyRoomShade(walls, shade, unlocal);
    expect(walls.onBeforeCompile).toBe(interior);
    expect(compile(walls).vertexShader).not.toMatch(/_room/);
    // Its own program, apart from the unpatched material's.
    expect(paint.customProgramCacheKey()).toMatch(/br-room-shade-v1$/);
  });
});
