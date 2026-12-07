import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createMoverMask,
  markPlayers,
  MOVER_ROOM,
  PLAYER_BOX,
  type MovingPlayer,
} from "@/lib/fps/br/mover-mask";

/**
 * What moves on its own, marked for the steadying pass's edge hold (2026-12-06): a box round
 * each player, vehicle, canopy and falling crate that writes an alpha of nothing into the
 * scene, so the hold (which takes every point for part of the standing island) leaves it as
 * drawn. A player held like a wall would be drawn at half his contrast walking across a field.
 */
describe("the mover mask", () => {
  const mask = () => {
    const scene = new THREE.Scene();
    const m = createMoverMask(scene);
    const mesh = scene.children.find((c) => c.name === "br-mover-mask") as THREE.InstancedMesh;
    return { scene, m, mesh, material: mesh.material as THREE.MeshBasicMaterial };
  };

  it("keeps the picture and sets its alpha to nothing, where a mover is in front", () => {
    const { material } = mask();
    expect(material.blending).toBe(THREE.CustomBlending);
    // Colour: 0 × the box + 1 × what is there. Alpha: 0 × both.
    expect([material.blendSrc, material.blendDst]).toEqual([THREE.ZeroFactor, THREE.OneFactor]);
    expect([material.blendSrcAlpha, material.blendDstAlpha]).toEqual([
      THREE.ZeroFactor,
      THREE.ZeroFactor,
    ]);
    // A mover behind a wall does not mark the wall, and the mask hides nothing.
    expect(material.depthTest).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.fog).toBe(false);
  });

  it("is one draw, after everything else in the scene pass", () => {
    const { m, mesh, material } = mask();
    // (After the panes and the smoke: a blended draw over a marked pixel would give it an
    // alpha again.)
    expect(material.transparent).toBe(true);
    expect(mesh.renderOrder).toBeGreaterThanOrEqual(1e6);
    expect(mesh.count).toBe(0);
    // With no box it is left out of the frame (empty-pool.ts: the view test, so the loading
    // screen still compiles it); with boxes, anywhere on the island, it is never culled as one.
    expect(mesh.frustumCulled).toBe(true);
    m.begin();
    m.add(0, 1, 0, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w);
    m.end();
    expect(mesh.frustumCulled).toBe(false);
  });

  it("takes a frame's boxes: centre, size, and turn about the vertical", () => {
    const { m, mesh } = mask();
    m.begin();
    m.add(10, 5, -20, 2, 4, 6, Math.PI / 2);
    m.add(0, 1, 0, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w);
    expect(mesh.count).toBe(0); // (not drawn until the frame's boxes are all in)
    m.end();
    expect(mesh.count).toBe(2);
    const at = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      size = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    matrix.decompose(at, q, size);
    expect(at.toArray()).toEqual([10, 5, -20]);
    expect(size.x).toBeCloseTo(2);
    expect(size.y).toBeCloseTo(4);
    expect(size.z).toBeCloseTo(6);
    // Turned a quarter: its length (z) now lies along the world's x.
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    expect(Math.abs(along.x)).toBeCloseTo(1);
    // The next frame starts empty.
    m.begin();
    m.end();
    expect(mesh.count).toBe(0);
  });

  it("has room for a full match, and leaves out what does not fit", () => {
    const { m, mesh } = mask();
    expect(MOVER_ROOM).toBeGreaterThanOrEqual(99 + 60);
    m.begin();
    for (let i = 0; i < MOVER_ROOM + 20; i++) m.add(i, 0, 0, 1, 2, 1);
    m.end();
    expect(mesh.count).toBe(MOVER_ROOM);
    expect(m.count()).toBe(MOVER_ROOM);
  });

  it("leaves out a mover wholly nearer than the steadying pass reaches", () => {
    const { m, mesh } = mask();
    // On foot the pass shows everything nearer than 6 m as drawn, marked or not: a squad-mate
    // at arm's length would only be a third of the screen blended for nothing.
    m.begin({ x: 0, y: 1.7, z: 0 }, 6);
    m.add(0, 1, -2, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w); // 2 m off: all of it nearer
    m.add(0, 1, -5.5, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w); // its far side past 6 m
    m.add(0, 1, -40, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w);
    m.end();
    expect(mesh.count).toBe(2);
    const at = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(at.setFromMatrixPosition(matrix).z).toBeCloseTo(-5.5);
    // Aloft the pass starts at 80 m: the canopies round you are not marked, the far ones are.
    const c = PLAYER_BOX.chute;
    m.begin({ x: 0, y: 300, z: 0 }, 80);
    m.add(30, 300, 30, c.w, c.h, c.d);
    m.add(0, 250, -120, c.w, c.h, c.d);
    m.end();
    expect(mesh.count).toBe(1);
    // Without a camera every box is kept (the explorer's stand-in figure).
    m.begin();
    m.add(0, 1, -2, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w);
    m.end();
    expect(mesh.count).toBe(1);
  });

  it("a player's box covers the body with a little room, a flier's the canopy too", () => {
    expect(PLAYER_BOX.w).toBeGreaterThan(0.9);
    expect(PLAYER_BOX.w).toBeLessThan(2);
    expect(PLAYER_BOX.h).toBeGreaterThan(1.9);
    // From under the feet to over the wing.
    const c = PLAYER_BOX.chute;
    expect(c.up - c.h / 2).toBeLessThanOrEqual(0);
    expect(c.up + c.h / 2).toBeGreaterThan(9);
    expect(c.w).toBeGreaterThan(9);
    // Lying out from its point whichever way (killed and going down, flat through the air,
    // swimming): the body's length to every side, and standing height while it still stands.
    const s = PLAYER_BOX.sprawl;
    expect(s.w / 2).toBeGreaterThan(1.9);
    expect(s.up + s.h / 2).toBeGreaterThan(1.9);
    expect(s.up - s.h / 2).toBeLessThan(-0.5);
    // The fall when killed is 0.85 s (death-presentation.ts): a mover that long and a while more.
    expect(PLAYER_BOX.settleMs).toBeGreaterThan(1500);
  });

  it("removes itself", () => {
    const { scene, m } = mask();
    m.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

/**
 * The players' boxes (markPlayers): what the match hands the mask each frame.
 */
describe("the players' marks", () => {
  type Box = { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number };
  const boxes = (
    players: Array<Partial<MovingPlayer>>,
    now = 100_000,
    deathAt = new Map<number, number>(),
  ) => {
    const out: Box[] = [];
    markPlayers(
      { add: (x, y, z, w, h, d, yaw = 0) => void out.push({ x, y, z, w, h, d, yaw }) },
      players.map((p, seat) => ({
        seat,
        pos: { x: 10, y: 5, z: -20 },
        yaw: 0,
        phase: "ground",
        crouched: false,
        prone: 0,
        occluded: false,
        ...p,
      })),
      now,
      deathAt,
    );
    return out;
  };
  const B = PLAYER_BOX;

  it("a player on his feet, crouched, and lying prone: from the feet up", () => {
    const [stand, crouch, prone] = boxes([{}, { crouched: true }, { prone: 1 }]);
    expect([stand!.x, stand!.z]).toEqual([10, -20]);
    expect([stand!.w, stand!.h, stand!.d]).toEqual([B.w, B.h, B.w]);
    // From just under the feet (a foot sunk in a slope) to over the head.
    expect(stand!.y - stand!.h / 2).toBeCloseTo(5 - 0.05);
    expect(stand!.y + stand!.h / 2).toBeGreaterThan(5 + 1.9);
    expect(crouch!.h).toBeLessThan(stand!.h);
    expect(crouch!.y - crouch!.h / 2).toBeCloseTo(5 - 0.05);
    // Prone: his length along the ground whichever way he faces, half a body high.
    expect(prone!.w).toBeGreaterThan(2);
    expect(prone!.w).toBe(prone!.d);
    expect(prone!.h).toBeLessThanOrEqual(1);
    // (Going down: still the standing box until he is more down than up.)
    expect(boxes([{ prone: 0.4 }])[0]!.h).toBe(B.h);
  });

  it("the same on a rope, a ladder, a lift and a zip line", () => {
    for (const phase of ["zip", "ladder", "lift", "rappel"])
      expect(boxes([{ phase }])[0]).toMatchObject({ w: B.w, h: B.h });
  });

  it("a flier: one box for the body, the lines and the canopy, turned as he flies", () => {
    const [chute] = boxes([{ phase: "parachute", yaw: 1.2 }]);
    expect(chute).toMatchObject({ w: B.chute.w, h: B.chute.h, d: B.chute.d, yaw: 1.2 });
    expect(chute!.y).toBeCloseTo(5 + B.chute.up);
  });

  it("falling flat, swimming, and going down when killed: the body's length to every side", () => {
    const deathAt = new Map([[2, 100_000 - 400]]);
    const all = boxes(
      [{ phase: "freefall" }, { phase: "swim" }, { phase: "dead" }],
      100_000,
      deathAt,
    );
    expect(all).toHaveLength(3);
    for (const b of all) {
      expect([b.w, b.h, b.d]).toEqual([B.sprawl.w, B.sprawl.h, B.sprawl.w]);
      expect(b.y).toBeCloseTo(5 + B.sprawl.up);
    }
  });

  it("the killed lie still after the fall: the standing world again, not a mover", () => {
    // Killed 0.4 s ago: falling (0.85 s, death-presentation.ts). 10 s ago: lying.
    expect(boxes([{ phase: "dead" }], 100_000, new Map([[0, 99_600]]))).toHaveLength(1);
    expect(boxes([{ phase: "dead" }], 100_000, new Map([[0, 90_000]]))).toHaveLength(0);
    // First seen dead long after (br-arena.ts sets the clock 5 s back), or a far body with no
    // clock at all (drawn lying at once): lying.
    expect(boxes([{ phase: "dead" }], 100_000, new Map([[0, 95_000]]))).toHaveLength(0);
    expect(boxes([{ phase: "dead" }], 100_000)).toHaveLength(0);
    expect(boxes([{ phase: "dead" }], 1_000)).toHaveLength(0);
  });

  it("none for a player who is not drawn", () => {
    // The one you watch through the eyes of, and everyone still sitting in the drop plane.
    expect(boxes([{ occluded: true }, { phase: "plane" }])).toHaveLength(0);
    expect(boxes([{ occluded: true, phase: "parachute" }])).toHaveLength(0);
  });
});

/**
 * The match's side, read from the source (the arena cannot be constructed without a GPU): what
 * must not regress is that everything that moves on its own is marked every frame, before the
 * scene is drawn, and only where the pass that reads the marks runs.
 */
describe("the mover mask in the match", () => {
  // (One space for every run of them: how a line is wrapped is not what is tested.)
  const read = (file: string) => readFileSync(file, "utf8").replace(/\s+/g, " ");
  const arena = read("src/lib/fps/br/br-arena.ts"),
    vehicles = read("src/lib/fps/br/vehicle-renderer.ts"),
    nades = read("src/lib/fps/br/nade-renderer.ts");

  it("is made for the lite steadying pass only (the low and balanced tiers)", () => {
    expect(arena).toContain(
      "const movers = steadyOn && steadyLite ? createMoverMask(scene) : null;",
    );
    expect(arena).toContain('const steadyLite = tier.tier === "low" || tier.tier === "balanced";');
    expect(arena).toContain("movers?.dispose();");
  });

  it("marks the players, vehicles, grenades, aircraft and crates before the scene is drawn", () => {
    const from = arena.indexOf("if (movers) {"),
      to = arena.indexOf("renderer.render(scene, camera);", from);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const frame = arena.slice(from, to);
    // As near as the pass reaches this frame: the same choice the pass's settings are made by.
    expect(frame).toContain(
      "movers.begin(camera.position, inTheAir ? STEADY.near : STEADY.foot.near);",
    );
    expect(arena.slice(to)).toContain("sceneTarget?.steady(steadyArgs(inTheAir, dtMs));");
    // The players as they are drawn this frame (markPlayers, below).
    expect(frame).toContain("markPlayers(movers, others, now, deathAt);");
    // The vehicles that move, the airfield's aircraft, the drop plane, a crate on its way down.
    expect(frame).toContain("vehiclesFx?.movers(movers.add);");
    // A grenade rolling over the ground far off (three pixels on a surface as near as itself).
    expect(frame).toContain("nadeFx.movers(movers.add);");
    expect(nades).toContain(
      "for (const n of flying.values()) add(n.sim.x, n.sim.y, n.sim.z, 0.4, 0.4, 0.4);",
    );
    expect(frame).toContain("if (plane3d) movers.add(");
    expect(frame).toContain("if (plane.visible)");
    expect(frame).toContain("for (const d of latest.drops ?? []) {");
    expect(frame).toContain("movers.end();");
  });

  it("a vehicle is a mover while it is driven or still rolling, not parked or wrecked", () => {
    expect(vehicles).toContain(
      "if (s.wrecked || (Math.abs(s.drawnSpeed) < 0.2 && (s.b[11] ?? -1) < 0)) continue;",
    );
  });
});
