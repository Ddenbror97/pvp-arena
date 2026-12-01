import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEPTH_PULL, pullDepth } from "@/lib/fps/br/depth-bias";
import { createDoorRenderer, LINING_INSET, type DoorLook } from "@/lib/fps/br/door-renderer";
import type { DoorSet } from "@/lib/fps/br/doors";
import { createPaneRenderer, paneSheet, sheetMatrix } from "@/lib/fps/br/pane-renderer";
import type { PaneSet } from "@/lib/fps/br/panes";

/**
 * Edges that flickered while you moved and stood still when you did (owner, 2026-11-24: "next
 * flimmer/flicker. the edges of the windows and the foundation of the apartmentbuildings. issue
 * only happends while running/moving not standing still", and "also audit inside the apartment
 * with panorama glass, it can be some flicker from the doors edges inside/interiors").
 */
const vertexOf = (material: THREE.Material) => {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: "#include <common>\n#include <project_vertex>\n#include <logdepthbuf_vertex>",
    fragmentShader: "",
  };
  material.onBeforeCompile(shader as never, null as never);
  return shader.vertexShader;
};

describe("pulled along the sight line, not by a polygon offset", () => {
  it("moves the surface toward the eye by a share of its distance, the same place on screen", () => {
    const m = pullDepth(new THREE.MeshStandardMaterial({ polygonOffset: true }), 5e-4);
    expect(m.polygonOffset).toBe(false);
    const v = vertexOf(m);
    expect(v).toContain(
      "if (!isOrthographic) gl_Position = projectionMatrix * vec4(mvPosition.xyz * 0.9995000, 1.0);",
    );
    // After three's own projection, before the logarithmic depth reads gl_Position.w.
    expect(v.indexOf("mvPosition.xyz * 0.9995")).toBeGreaterThan(
      v.indexOf("#include <project_vertex>"),
    );
    expect(v.indexOf("mvPosition.xyz * 0.9995")).toBeLessThan(
      v.indexOf("#include <logdepthbuf_vertex>"),
    );
    // The same screen position: scaling a view-space point about the eye keeps x/w and y/w.
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 14000);
    cam.updateProjectionMatrix();
    const p = new THREE.Vector4(3, -1.6, -20, 1).applyMatrix4(cam.projectionMatrix);
    const q = new THREE.Vector4(3 * 0.9995, -1.6 * 0.9995, -20 * 0.9995, 1).applyMatrix4(
      cam.projectionMatrix,
    );
    expect(q.x / q.w).toBeCloseTo(p.x / p.w, 9);
    expect(q.y / q.w).toBeCloseTo(p.y / p.w, 9);
    expect(q.w).toBeLessThan(p.w);
  });

  it("keeps the material's own patch and gives it its own program", () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (s) => {
      s.uniforms["uMine"] = { value: 1 };
    };
    m.customProgramCacheKey = () => "mine-v1";
    pullDepth(m, DEPTH_PULL.paved);
    const s = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: "#include <project_vertex>",
      fragmentShader: "",
    };
    m.onBeforeCompile(s as never, null as never);
    expect(s.uniforms["uMine"]).toBeDefined();
    expect(m.customProgramCacheKey()).toBe(`mine-v1|pull-${DEPTH_PULL.paved}`);
  });

  it("draws over the foot of what stands on a lot by a hundredth of a pixel, not two pixels", () => {
    // From eye height (1.65 m), 1080 rows over a 70° view: a wall's pixels within `pull` × d
    // along the ray of the lot behind it are drawn over, h < pull × d × 1.65 / d.
    const pixel = (2 * Math.tan((35 * Math.PI) / 180)) / 1080;
    for (const d of [5, 10, 20, 40, 60, 100, 300]) {
      const over = (DEPTH_PULL.paved * d * 1.65) / d;
      expect(over / (d * pixel), `at ${d} m`).toBeLessThan(0.25);
    }
  });

  it("is what the road, lot and runway strips, the floor patches and the glass use", () => {
    for (const [file, key] of [
      ["structures-renderer.ts", "pullDepth(material, DEPTH_PULL.paved)"],
      ["floor-patches.ts", "pullDepth(material, DEPTH_PULL.paved)"],
      ["pane-renderer.ts", "pullDepth(material, DEPTH_PULL.pane)"],
    ] as const) {
      const src = readFileSync(`src/lib/fps/br/${file}`, "utf8");
      expect(src, file).toContain(key);
      expect(src, file).not.toMatch(/polygonOffset(Factor)?:/);
    }
  });
});

describe("the glass is one sheet", () => {
  const set: PaneSet = {
    count: 2,
    // A pane thin along x and one thin along z.
    boxes: new Float32Array([0, 0, 0, 0.08, 2, 1.4, 5, 0, 5, 6.4, 2, 5.08]),
    placement: new Int32Array([-1, -1]),
  } as unknown as PaneSet;

  it("is the two faces across each pane's thin side: no edge faces, in the shader or out of it", () => {
    const scene = new THREE.Scene();
    const panes = createPaneRenderer(scene, set);
    const glass = scene.children.find(
      (o) => (o as THREE.InstancedMesh).isInstancedMesh,
    ) as THREE.InstancedMesh;
    // Two faces, both across the sheet's own z; the shader has nothing left to throw away.
    const position = glass.geometry.getAttribute("position"),
      normal = glass.geometry.getAttribute("normal");
    expect([position.count, glass.geometry.index!.count]).toEqual([8, 12]);
    for (let k = 0; k < 8; k++)
      expect([normal.getX(k), normal.getY(k), Math.abs(normal.getZ(k))]).toEqual([0, 0, 1]);
    expect(vertexOf(glass.material as THREE.Material)).not.toContain("paneThin");
    expect(glass.count).toBe(2);
    // On the two panes: the sheet's corners are the corners of the box's two faces across
    // its thin side (the slab 4 cm thinner than its collision), facing outwards.
    const m = new THREE.Matrix4(),
      v = new THREE.Vector3(),
      nrm = new THREE.Vector3();
    const faces = (i: number) => {
      glass.getMatrixAt(i, m);
      expect(m.determinant()).toBeGreaterThan(0);
      const out: string[] = [];
      for (let k = 0; k < 8; k++) {
        v.fromBufferAttribute(position, k).applyMatrix4(m);
        nrm.fromBufferAttribute(normal, k).transformDirection(m);
        out.push([v.x, v.y, v.z, nrm.x, nrm.y, nrm.z].map((x) => +x.toFixed(4) + 0).join(" "));
      }
      return out.sort();
    };
    const corners = (
      at: (thin: number, a: number, y: number) => number[],
      thin: [number, number],
      across: [number, number],
      facing: (sign: number) => number[],
    ) => {
      const out: string[] = [];
      for (const side of [0, 1])
        for (const a of across)
          for (const y of [0, 2])
            out.push([...at(thin[side]!, a, y), ...facing(side ? 1 : -1)].join(" "));
      return out.sort();
    };
    expect(faces(0)).toEqual(
      corners(
        (x, z, y) => [x, y, z],
        [0.02, 0.06],
        [0, 1.4],
        (s) => [s, 0, 0],
      ),
    );
    expect(faces(1)).toEqual(
      corners(
        (z, x, y) => [x, y, z],
        [5.02, 5.06],
        [5, 6.4],
        (s) => [0, 0, s],
      ),
    );
    panes.dispose();
  });

  it("lays the sheet across the thinnest side whichever it is, never mirrored", () => {
    const m = new THREE.Matrix4();
    const thin = (sx: number, sy: number, sz: number) => {
      sheetMatrix(m, 1, 2, 3, sx, sy, sz);
      expect(m.determinant()).toBeCloseTo(sx * sy * sz, 9);
      // Where the sheet's z goes, and how far: the box's thin side.
      const e = m.elements;
      return [e[8], e[9], e[10]];
    };
    expect(thin(0.04, 2, 1.4)).toEqual([0.04, 0, 0]);
    expect(thin(1.4, 2, 0.04)).toEqual([0, 0, 0.04]);
    expect(thin(1.4, 0.04, 2)).toEqual([0, 0.04, 0]);
    // Equal sides: x before z before y, as the shader that used to choose had it.
    expect(thin(1, 1, 1)).toEqual([1, 0, 0]);
    expect(thin(2, 1, 1)).toEqual([0, 0, 1]);
    // The sheet itself: a box's two faces across z, corner for corner.
    const sheet = paneSheet(),
      box = new THREE.BoxGeometry(1, 1, 1);
    for (const name of ["position", "normal", "uv"]) {
      const a = sheet.getAttribute(name),
        b = box.getAttribute(name);
      expect([...a.array], name).toEqual([...b.array.slice(16 * b.itemSize, 24 * b.itemSize)]);
    }
    expect([...sheet.index!.array]).toEqual([...box.index!.array.slice(24, 36)].map((i) => i - 16));
  });
});

describe("a door's lining stays inside the wall", () => {
  it("ends LINING_INSET inside both faces, never proud of them", () => {
    const door = {
      id: 0,
      x: 10,
      z: 20,
      y0: 0.3,
      y1: 2.8,
      along: "z" as const,
      width: 1.6,
      box: [9.96, 0.3, 19.2, 10.04, 2.8, 20.8] as [number, number, number, number, number, number],
      model: "m",
      index: 0,
      turn: 0 as const,
    };
    const set = {
      doors: [door],
      cells: new Map(),
    } as unknown as DoorSet;
    const look: DoorLook = {
      data: {
        atlas: [64, 64],
        lining: 0.03,
        models: {
          m: [
            {
              rect: [0, 0, 32, 64],
              width: 1.6,
              shift: 0,
              y0: 0.3,
              y1: 2.8,
              out: -1,
              front: 0.15,
              back: 0.151,
              rim: [150, 150, 150],
            },
          ],
        },
      },
      atlas: new THREE.Texture(),
    };
    const doors = createDoorRenderer(new THREE.Scene(), set, look);
    doors.update(0, 0, new THREE.Vector3(10, 1.6, 30));
    const { linings } = doors.stats();
    expect(linings.count).toBe(3);
    const m = new THREE.Matrix4(),
      pos = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    for (let k = 0; k < 3; k++) {
      linings.getMatrixAt(k, m);
      m.decompose(pos, q, s);
      // Its depth runs across the wall (world x here), centred on the wall's middle.
      expect(s.z).toBeCloseTo(0.15 + 0.151 - 2 * LINING_INSET, 6);
      expect(Math.abs(pos.x - (10 + ((0.15 - 0.151) / 2) * -1))).toBeLessThan(0.002);
    }
    doors.dispose();
  });
});
