import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  applyThinBars,
  BAR_A,
  BAR_B,
  BAR_MODELS,
  barAttributes,
  barFrame,
  barScale,
  barWidth,
  dropRims,
  FRAME_MIN,
  findBars,
  hasTrim,
  noBars,
  RIM_MATERIAL,
  splitFrames,
  THIN_BARS,
} from "@/lib/fps/br/thin-bars";

/**
 * The buildings' trim never drawn under a pixel wide (thin-bars.ts, 2026-12-06): a window's
 * sill, head and glazing bar, a balcony's rail are 5–12 cm of pale paint, thinner than a pixel
 * of a 720p frame from 25–50 m, and blinked in and out as the view moved. A bar is found as a
 * model loads, and drawn a pixel wide down to half a pixel, not at all below.
 */

/** A box (x0, y0, z0, x1, y1, z1), each face with vertices of its own, as the models' are. */
function boxes(list: number[][], ints: { scale: number } | null = null) {
  const at: number[] = [],
    index: number[] = [];
  for (const [x0, y0, z0, x1, y1, z1] of list as [
    number,
    number,
    number,
    number,
    number,
    number,
  ][]) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate(
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (z0 + z1) / 2,
    );
    const base = at.length / 3;
    at.push(...(g.getAttribute("position").array as Float32Array));
    index.push(...Array.from(g.getIndex()!.array, (i) => i + base));
  }
  const geometry = new THREE.BufferGeometry();
  const matrix = new THREE.Matrix4();
  if (ints) {
    // Quantized, as the published models: whole numbers read as themselves over 32767, the
    // node's scale back to metres.
    const raw = new Int16Array(at.map((v) => Math.round((v / ints.scale) * 32767)));
    geometry.setAttribute("position", new THREE.BufferAttribute(raw, 3, true));
    matrix.makeScale(ints.scale, ints.scale, ints.scale);
  } else geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  return { geometry, matrix };
}
/** The offset a vertex's attributes give it from its bar's middle line (geometry units). */
function offset(a: THREE.BufferAttribute, b: THREE.BufferAttribute, i: number) {
  return new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i))
    .multiplyScalar(a.getW(i))
    .add(new THREE.Vector3(b.getX(i), b.getY(i), b.getZ(i)).multiplyScalar(b.getW(i)));
}

describe("which parts of a building's trim are bars", () => {
  // A window as the kit builds it (townkit.py trims): sill, head, glazing bar, two shutters.
  const sill = [-0.68, 0.83, 4.5, 0.68, 0.9, 4.59],
    head = [-0.66, 2.2, 4.5, 0.66, 2.32, 4.55],
    bar = [-0.6, 1.52, 4.33, 0.6, 1.58, 4.43],
    shutter = [-1.24, 0.9, 4.5, -0.7, 2.2, 4.54],
    post = [3, 0.15, 3, 3.08, 1.15, 3.08],
    fascia = [-5, 5.47, 4.81, 5.7, 5.73, 4.89],
    wall = [-6, 0, -4.5, 6, 6, 4.5];

  it("finds the sill, the head, the glazing bar and a post; not a shutter or a wall", () => {
    const { geometry, matrix } = boxes([sill, head, bar, shutter, post, wall]);
    const found = barAttributes(geometry, matrix)!;
    expect(found.bars).toBe(4);
    expect(found.vertices).toBe(4 * 24);
    // The shutter's vertices (the fourth box) and the wall's carry nothing.
    for (const i of [3 * 24, 3 * 24 + 7, 5 * 24, 5 * 24 + 23]) {
      expect([found.a.getX(i), found.a.getY(i), found.a.getZ(i), found.a.getW(i)]).toEqual([
        0, 0, 0, 0,
      ]);
      expect([found.b.getX(i), found.b.getY(i), found.b.getZ(i), found.b.getW(i)]).toEqual([
        0, 0, 0, 0,
      ]);
    }
  });

  it("a board 26 cm across is a bar too (thinner than a pixel from 100 m); 40 cm is not", () => {
    expect(
      barAttributes(...(Object.values(boxes([fascia])) as [THREE.BufferGeometry, THREE.Matrix4]))!
        .bars,
    ).toBe(1);
    const wide = boxes([[-5, 5.4, 4.8, 5.7, 5.8, 4.89]]);
    expect(barAttributes(wide.geometry, wide.matrix)).toBeNull();
    expect(THIN_BARS.across).toBeLessThan(0.4);
  });

  it("nothing found: no attributes (the mesh draws with its own shader, as before)", () => {
    const { geometry, matrix } = boxes([shutter, wall]);
    expect(barAttributes(geometry, matrix)).toBeNull();
  });

  it("each vertex's offset from the bar's middle line is its own corner's", () => {
    const { geometry, matrix } = boxes([sill]);
    const { a, b } = barAttributes(geometry, matrix)!;
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const off = offset(a, b, i);
      // The sill runs along x: its middle line is at the middle of its height and depth.
      expect(off.x).toBeCloseTo(0, 6);
      expect(off.y).toBeCloseTo(position.getY(i) - 0.865, 6);
      expect(off.z).toBeCloseTo(position.getZ(i) - 4.545, 6);
    }
    // The two half sides: 4.5 cm of depth (level, across the bar) and 3.5 cm of height.
    expect(Math.hypot(a.getX(0), a.getY(0), a.getZ(0))).toBeCloseTo(0.045, 6);
    expect(Math.abs(a.getZ(0))).toBeCloseTo(0.045, 6);
    expect(Math.hypot(b.getX(0), b.getY(0), b.getZ(0))).toBeCloseTo(0.035, 6);
    expect(Math.abs(b.getY(0))).toBeCloseTo(0.035, 6);
  });

  it("an upright bar's two sides are the model's x and z", () => {
    const { geometry, matrix } = boxes([post]);
    const { a, b } = barAttributes(geometry, matrix)!;
    expect(Math.abs(a.getX(0))).toBeCloseTo(0.04, 6);
    expect(Math.abs(b.getZ(0))).toBeCloseTo(0.04, 6);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const off = offset(a, b, i);
      expect(off.x).toBeCloseTo(position.getX(i) - 3.04, 6);
      expect(off.y).toBeCloseTo(0, 6);
      expect(off.z).toBeCloseTo(position.getZ(i) - 3.04, 6);
    }
  });

  it("a quantized model: the same offsets in its own whole numbers, read as the positions are", () => {
    const { geometry, matrix } = boxes([sill, shutter], { scale: 12 });
    const { a, b } = barAttributes(geometry, matrix)!;
    expect(a.array).toBeInstanceOf(Int16Array);
    expect(a.normalized).toBe(true);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < 24; i++) {
      // (In metres: the geometry's units times the node's scale. To a millimetre: the
      // positions themselves are whole steps of 0.37 mm.)
      const off = offset(a, b, i).multiplyScalar(12);
      expect(off.x).toBeCloseTo(0, 3);
      expect(off.y).toBeCloseTo(position.getY(i) * 12 - 0.865, 2);
      expect(off.z).toBeCloseTo(position.getZ(i) * 12 - 4.545, 2);
    }
  });

  it("a sloped rail is a bar along its own line", () => {
    // A 5 cm square rail from (0, 1, 0) to (3, 3, 0): a box turned about z.
    const rail = new THREE.BoxGeometry(Math.hypot(3, 2), 0.05, 0.05)
      .rotateZ(Math.atan2(2, 3))
      .translate(1.5, 2, 0);
    const position = rail.getAttribute("position");
    const part = Array.from({ length: position.count }, (_, i) => i);
    const frame = barFrame(position.array as Float32Array, part)!;
    expect(frame.length).toBeGreaterThan(3.5);
    expect(2 * Math.max(frame.a, frame.b)).toBeLessThan(0.08);
    expect(Math.abs(frame.axis[0] * 2 - frame.axis[1] * 3)).toBeLessThan(0.05);
    expect(barAttributes(rail, new THREE.Matrix4())!.bars).toBe(1);
  });

  it("a strip with no thickness is not a bar: a line painted on a yard's concrete stays", () => {
    // One face, 12 cm wide, lying on the ground; and the same as a slab a centimetre thick.
    const line = new THREE.PlaneGeometry(6, 0.12).rotateX(-Math.PI / 2).translate(0, 0.02, 0);
    expect(barAttributes(line, new THREE.Matrix4())).toBeNull();
    const slab = boxes([[-3, 0.02, -0.06, 3, 0.03, 0.06]]);
    expect(barAttributes(slab.geometry, slab.matrix)).toBeNull();
    // (Seen along the ground from eye height it is a hundredth of its width high: as a bar it
    // would be gone a dozen metres off.)
    expect(THIN_BARS.thin).toBeGreaterThan(0.01);
  });

  it("a wire is left as it is; a railing's balusters are bars", () => {
    // The strands over the military base's wall: 2 cm square, 4 m long.
    const wire = boxes([[0, 3.77, -0.01, 4, 3.79, 0.01]]);
    expect(barAttributes(wire.geometry, wire.matrix)).toBeNull();
    // Balusters 3 cm square, a metre high, 12 cm apart.
    const comb = boxes(
      Array.from({ length: 8 }, (_, k) => [k * 0.12, 3.15, 0, k * 0.12 + 0.03, 4.15, 0.03]),
    );
    expect(barAttributes(comb.geometry, comb.matrix)!.bars).toBe(8);
    expect(THIN_BARS.thin).toBeGreaterThan(0.02);
    expect(THIN_BARS.thin).toBeLessThanOrEqual(0.03);
  });

  it("two boxes that touch are one part: a door's frame is left as it is", () => {
    const frame = boxes([
      [-0.77, 0, 4.5, -0.65, 2.42, 4.57],
      [0.65, 0, 4.5, 0.77, 2.42, 4.57],
      [-0.65, 2.3, 4.5, 0.65, 2.42, 4.57],
    ]);
    expect(barAttributes(frame.geometry, frame.matrix)).toBeNull();
  });

  it("looks at the painted trim only", () => {
    expect(hasTrim(new THREE.MeshStandardMaterial({ name: "rw-stone-cottage-paint" }))).toBe(true);
    expect(hasTrim(new THREE.MeshStandardMaterial({ name: "Window trim" }))).toBe(true);
    expect(hasTrim(new THREE.MeshStandardMaterial({ name: "rw-stone-cottage-rubble" }))).toBe(
      false,
    );
    expect(hasTrim(new THREE.MeshStandardMaterial({ name: "Interior walls and ceiling" }))).toBe(
      false,
    );
  });
});

/**
 * A window frame of four 5 cm bars welded where they meet (thin-bars.ts splitFrames,
 * 2026-12-07): art/blender/br/cut_windows.mjs frames each window it cuts that way, and the
 * weld made the four one part, the size of the window: no bar, and drawn as it was, blinking
 * from 30 m (the brick stores by the airfield's quonset, on the owner's Intel UHD).
 */
describe("a window frame welded at its corners", () => {
  // The four sides of a window 1.2 m wide and 1.4 m high, 5 cm by 5 cm, as one welded mesh.
  const sides = [
    [-0.6, 0, 0, -0.55, 1.4, 0.05],
    [0.55, 0, 0, 0.6, 1.4, 0.05],
    [-0.55, 0, 0, 0.55, 0.05, 0.05],
    [-0.55, 1.35, 0, 0.55, 1.4, 0.05],
  ];
  const welded = (list: number[][], ints: { scale: number } | null = null) => {
    const { geometry, matrix } = boxes(list, ints);
    return { geometry: mergeVertices(geometry), matrix };
  };

  it("is one part and no bar until it is cut into its four sides", () => {
    const { geometry, matrix } = welded(sides);
    expect(findBars(geometry, matrix)).toHaveLength(0);
    const split = splitFrames(geometry, matrix);
    expect(split.sides).not.toBeNull();
    expect(split.geometry).not.toBe(geometry);
    const bars = findBars(split.geometry, matrix, split.sides);
    expect(bars).toHaveLength(4);
    // Every vertex is in one side, and every side is 5 cm across both ways.
    expect(bars.reduce((n, b) => n + b.part.length, 0)).toBe(
      split.geometry.getAttribute("position").count,
    );
    for (const { frame } of bars) {
      expect(2 * frame.a).toBeCloseTo(0.05, 3);
      expect(2 * frame.b).toBeCloseTo(0.05, 3);
      expect(frame.length).toBeGreaterThan(1);
    }
    // And the shader's attributes for all four.
    expect(barAttributes(split.geometry, matrix, split.sides)?.bars).toBe(4);
  });

  it("gives a corner shared by two sides a copy for each: the same place, the same triangles", () => {
    const { geometry, matrix } = welded(sides);
    const split = splitFrames(geometry, matrix);
    const before = geometry.getAttribute("position"),
      after = split.geometry.getAttribute("position");
    expect(after.count).toBeGreaterThan(before.count);
    expect(split.geometry.getIndex()!.count).toBe(geometry.getIndex()!.count);
    // Each triangle stands where it stood.
    const at = (g: THREE.BufferGeometry, i: number) =>
      new THREE.Vector3().fromBufferAttribute(
        g.getAttribute("position") as THREE.BufferAttribute,
        i,
      );
    const ia = geometry.getIndex()!.array,
      ib = split.geometry.getIndex()!.array;
    for (let k = 0; k < ia.length; k++)
      expect(at(split.geometry, ib[k]!).distanceTo(at(geometry, ia[k]!))).toBeLessThan(1e-6);
    // A vertex's side is the side of every triangle that uses it.
    for (let k = 0; k < ib.length; k += 3)
      expect(new Set([0, 1, 2].map((c) => split.sides![ib[k + c]!])).size).toBe(1);
  });

  it("a door's frame, three sides, is cut too; a panel, a wide frame and a lone bar are not", () => {
    const door = welded([
      [-0.5, 0, 0, -0.43, 2.1, 0.06],
      [0.43, 0, 0, 0.5, 2.1, 0.06],
      [-0.43, 2.03, 0, 0.43, 2.1, 0.06],
    ]);
    const split = splitFrames(door.geometry, door.matrix);
    expect(findBars(split.geometry, door.matrix, split.sides)).toHaveLength(3);
    // A pane welded into its frame: one part with faces over its middle, a panel, not a ring.
    const panel = welded([...sides, [-0.55, 0.05, 0, 0.55, 1.35, 0.05]]);
    expect(splitFrames(panel.geometry, panel.matrix).sides).toBeNull();
    // Sides 40 cm wide are no bars: the frame stays whole.
    const wide = welded([
      [-1.2, 0, 0, -0.8, 2, 0.05],
      [0.8, 0, 0, 1.2, 2, 0.05],
      [-0.8, 0, 0, 0.8, 0.4, 0.05],
      [-0.8, 1.6, 0, 0.8, 2, 0.05],
    ]);
    expect(splitFrames(wide.geometry, wide.matrix).sides).toBeNull();
    // A ring smaller than FRAME_MIN across is a knot, not a window.
    expect(FRAME_MIN).toBeGreaterThanOrEqual(0.3);
    const knot = welded([
      [-0.1, 0, 0, -0.08, 0.2, 0.02],
      [0.08, 0, 0, 0.1, 0.2, 0.02],
      [-0.08, 0, 0, 0.08, 0.02, 0.02],
      [-0.08, 0.18, 0, 0.08, 0.2, 0.02],
    ]);
    expect(splitFrames(knot.geometry, knot.matrix).sides).toBeNull();
    // A bar is a bar already.
    const bar = welded([sides[0]!]);
    expect(splitFrames(bar.geometry, bar.matrix).sides).toBeNull();
    expect(findBars(bar.geometry, bar.matrix)).toHaveLength(1);
  });

  it("a quantized model's frame, read through its node's scale, and its other attributes copied", () => {
    const { geometry, matrix } = welded(sides, { scale: 4 });
    // An interleaved attribute beside the positions, as meshopt's files carry them.
    const n = geometry.getAttribute("position").count;
    const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) data.set([i, 2 * i, 3 * i, 4 * i], i * 4);
    const buffer = new THREE.InterleavedBuffer(data, 4);
    geometry.setAttribute("uv", new THREE.InterleavedBufferAttribute(buffer, 2, 2));
    const split = splitFrames(geometry, matrix);
    expect(findBars(split.geometry, matrix, split.sides)).toHaveLength(4);
    const uv = split.geometry.getAttribute("uv");
    const ia = geometry.getIndex()!.array,
      ib = split.geometry.getIndex()!.array;
    // A copy carries the values of the vertex it copies.
    for (let k = 0; k < ia.length; k++) {
      expect(uv.getX(ib[k]!)).toBe(3 * ia[k]!);
      expect(uv.getY(ib[k]!)).toBe(4 * ia[k]!);
    }
    expect(split.geometry.getAttribute("position").array).toBeInstanceOf(Int16Array);
  });

  it("keeps an instanced attribute as it is: one value for every instance, not a vertex's", () => {
    // Where the building stands (building-weather.ts ORIGIN), placed on the geometry before
    // its trim is cut. Copied as a vertex's, every vertex but the first had none, and a
    // store's white window frames and a hall's cornice drew black.
    const { geometry, matrix } = welded(sides);
    const origin = new THREE.InstancedBufferAttribute(
      new Float32Array([3, 4, 5]),
      3,
      false,
      1 << 24,
    );
    geometry.setAttribute("brOrigin", origin);
    const [a] = noBars();
    geometry.setAttribute("_lateInstanced", a);
    const split = splitFrames(geometry, matrix);
    expect(split.sides).not.toBeNull();
    expect(split.geometry.getAttribute("brOrigin")).toBe(origin);
    expect(
      (split.geometry.getAttribute("brOrigin") as THREE.InstancedBufferAttribute).meshPerAttribute,
    ).toBe(1 << 24);
    expect(split.geometry.getAttribute("_lateInstanced")).toBe(a);
    // And every per-vertex attribute a value for every vertex, the copies' too.
    const count = split.geometry.getAttribute("position").count;
    for (const [name, attr] of Object.entries(split.geometry.attributes)) {
      if ((attr as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) continue;
      expect(attr.count, name).toBe(count);
      for (let i = 0; i < count; i++) expect(Number.isFinite(attr.getX(i)), name).toBe(true);
    }
  });
});

/**
 * The middle LOD's window rims (thin-bars.ts dropRims): white rims 6 cm wide, flat on the
 * wall, drawn from 220 m where they are a tenth of a pixel.
 */
describe("the middle LOD's window rims", () => {
  const coloured = (colours: number[][]) => {
    const geometry = new THREE.BufferGeometry();
    const at: number[] = [],
      colour: number[] = [];
    colours.forEach((c, t) => {
      at.push(t, 0, 0, t + 1, 0, 0, t, 1, 0);
      for (let v = 0; v < 3; v++) colour.push(...c);
    });
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
    geometry.setIndex(at.map((_, i) => i).slice(0, at.length / 3));
    return geometry;
  };

  it("leaves out the light triangles and keeps the glass", () => {
    const geometry = coloured([
      [0.05, 0.06, 0.08],
      [0.92, 0.92, 0.9],
      [0.1, 0.12, 0.15],
    ]);
    const out = dropRims(geometry);
    expect(out).not.toBe(geometry);
    expect(Array.from(out.getIndex()!.array)).toEqual([0, 1, 2, 6, 7, 8]);
    // The original is left as it was (the model's other users).
    expect(geometry.getIndex()!.count).toBe(9);
  });

  it("returns the same geometry where there is nothing light, or no colour", () => {
    const dark = coloured([[0.1, 0.1, 0.1]]);
    expect(dropRims(dark)).toBe(dark);
    const plain = new THREE.BoxGeometry(1, 1, 1);
    expect(dropRims(plain)).toBe(plain);
    expect(RIM_MATERIAL).toBe("Window glass and frames");
  });
});

describe("a mesh with no bars", () => {
  it("carries the two attributes as nothing, once for every instance", () => {
    const [a, b] = noBars();
    for (const attribute of [a, b]) {
      expect((attribute as THREE.InstancedBufferAttribute).isInstancedBufferAttribute).toBe(true);
      expect((attribute as THREE.InstancedBufferAttribute).meshPerAttribute).toBeGreaterThan(1e6);
      expect(Array.from(attribute.array)).toEqual([0, 0, 0, 0]);
      expect(attribute.itemSize).toBe(4);
    }
    expect(a).not.toBe(b);
  });
});

describe("how wide a bar is drawn", () => {
  it("as it is from a pixel up, a pixel wide down to half of one, not at all below", () => {
    const p = THIN_BARS.pixels;
    expect(barScale(3)).toBe(1);
    expect(barScale(p)).toBe(1);
    expect(barScale(0.8) * 0.8).toBeCloseTo(p, 6);
    expect(barScale(p / 2) * (p / 2)).toBeCloseTo(p, 6);
    expect(barScale(p / 2 - 0.01)).toBe(0);
    expect(barScale(0)).toBe(0);
    // Never more than twice its own width.
    for (let px = 0.05; px < 3; px += 0.05) expect(barScale(px)).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("a sill seen from the street is as wide as it is high, from above as it is deep too", () => {
    // 7 cm high (b, upright), 9 cm deep (a, level across the bar).
    const e1 = [0, 0, 1] as const,
      e2 = [0, -1, 0] as const;
    expect(barWidth([0, 0, -1], e1, e2, 0.045, 0.035)).toBeCloseTo(0.07, 6);
    expect(barWidth([0, -1, 0], e1, e2, 0.045, 0.035)).toBeCloseTo(0.09, 6);
    const down = Math.SQRT1_2;
    expect(barWidth([0, -down, -down], e1, e2, 0.045, 0.035)).toBeCloseTo((0.07 + 0.09) * down, 6);
    // From along the wall (level, at 45° to the bar): still its height.
    expect(barWidth([down, 0, -down], e1, e2, 0.045, 0.035)).toBeCloseTo(0.07, 6);
  });

  it("from 720p: a 7 cm sill is kept a pixel wide from 25 m, and gone past 51 m", () => {
    // (Half the picture's height in pixels over the tangent of half its 75°: 469 pixels a radian.)
    const focal = 360 / Math.tan((37.5 * Math.PI) / 180);
    const px = (m: number, far: number) => (m * focal) / far;
    expect(barScale(px(0.07, 20))).toBe(1);
    expect(barScale(px(0.07, 40))).toBeGreaterThan(1);
    expect(barScale(px(0.07, 60))).toBe(0);
  });
});

describe("the shader's side", () => {
  const compiled = () => {
    const material = new THREE.MeshStandardMaterial({ name: "house-paint", vertexColors: true });
    let before = 0;
    material.onBeforeCompile = (shader) => {
      before++;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\n// own",
      );
    };
    material.customProgramCacheKey = () => "own-key";
    applyThinBars(material);
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    material.onBeforeCompile(shader as never, null as never);
    return { material, shader, before: () => before };
  };

  it("keeps the material's own patch and key, and adds its own", () => {
    const { material, shader, before } = compiled();
    expect(before()).toBe(1);
    expect(shader.vertexShader).toContain("// own");
    expect(material.customProgramCacheKey()).toBe("own-key|br-thin-bars-v1");
    // Twice is once.
    applyThinBars(material);
    expect(material.customProgramCacheKey()).toBe("own-key|br-thin-bars-v1");
  });

  it("moves a bar's vertices along their offsets, by the rule above, in the vertex shader only", () => {
    const { shader } = compiled();
    const v = shader.vertexShader.replace(/\s+/g, " ");
    expect(v).toContain(`attribute vec4 ${BAR_B};`);
    expect(shader.uniforms["uBrBarView"]).toBeDefined();
    // A vertex of no bar is left alone; a batch of far LODs has no such attributes, and no rule.
    expect(v).toContain(
      `#ifndef USE_BATCHING if ( ! isOrthographic && dot( ${BAR_A}.xyz, ${BAR_A}.xyz ) > 0.0 ) {`,
    );
    expect(v).toContain(`#ifndef USE_BATCHING attribute vec4 ${BAR_A};`);
    expect(v).toContain(`vec3 brBarOff = ${BAR_A}.xyz * ${BAR_A}.w + ${BAR_B}.xyz * ${BAR_B}.w;`);
    // By its distance, not its depth: turning the view changes nothing.
    expect(v).toContain("float brBarFar = length( brBarAt );");
    expect(v).toContain(
      "float brBarPx = brBarWide * projectionMatrix[ 1 ][ 1 ] * uBrBarView / brBarFar;",
    );
    const p = THIN_BARS.pixels.toFixed(2),
      half = (THIN_BARS.pixels / 2).toFixed(2);
    expect(v).toContain(
      `float brBarScale = brBarPx >= ${p} ? 1.0 : brBarPx >= ${half} ? ${p} / brBarPx : 0.0;`,
    );
    expect(v).toContain("transformed += brBarOff * ( brBarScale - 1.0 );");
    // After the vertex's own position is set, before it is projected.
    expect(v.indexOf("#include <begin_vertex>")).toBeLessThan(v.indexOf("brBarOff"));
    expect(v.indexOf("brBarScale - 1.0")).toBeLessThan(v.indexOf("#include <project_vertex>"));
    expect(shader.fragmentShader).toBe(THREE.ShaderLib.standard.fragmentShader);
  });
});

describe("where it runs", () => {
  const read = (file: string) => readFileSync(file, "utf8").replace(/\s+/g, " ");
  it("on the tiers without MSAA, on the near LOD and the middle one, not the far picture", () => {
    const arena = read("src/lib/fps/br/br-arena.ts");
    expect(arena).toContain("thinBars: steadyLite,");
    const props = read("src/lib/fps/br/props-renderer.ts");
    expect(props).toContain("thinBars = false,");
    // Every trim material takes the shader (one program for them all, as before)…
    expect(props).toContain(
      "if (thinBars && !Array.isArray(mesh.material) && (allBars || hasTrim(mesh.material))) { applyThinBars(mesh.material);",
    );
    // …and the bars are looked for where the building is geometry, not a picture of itself,
    // a welded frame cut into its sides first.
    expect(props).toContain(
      "const near = allBars || level === 0 || level < state.lods.length - 1; const split = near ? splitFrames(mesh.geometry, mesh.matrixWorld) : null; if (split?.sides) mesh.geometry = split.geometry; const found = near ? barAttributes(mesh.geometry, mesh.matrixWorld, split?.sides ?? null, thin) : null;",
    );
    // The middle LOD's white rims are left out, there only and without MSAA only.
    expect(props).toContain(
      "if ( thinBars && level > 0 && !Array.isArray(mesh.material) && mesh.material.name === RIM_MATERIAL ) mesh.geometry = dropRims(mesh.geometry);",
    );
    // A mesh with none still carries the attributes (never a value another draw left behind).
    expect(props).toContain("const [a, b] = found ? [found.a, found.b] : noBars();");
    expect(props).toContain("if (barred) trackBarView(im);");
    expect(read("src/lib/fps/br/island-scene.ts")).toContain("thinBars,");
    // A model that is bars and nothing else is held to the rule whole, its far LOD too.
    expect(props).toContain("const allBars = BAR_MODELS.has(state.id);");
  });
});

/**
 * The post-and-rail fence round the house lots (2026-12-07; the owner's call of 2026-12-06,
 * "for MY call fix whats best"): the same three boxes from its near LOD to its far one, drawn
 * to 350-500 m and under a pixel from 65 m at 720p.
 */
describe("the models that are bars and nothing else", () => {
  type Gltf = {
    accessors: Array<{
      bufferView: number;
      byteOffset?: number;
      componentType: number;
      count: number;
      normalized?: boolean;
    }>;
    bufferViews: Array<{
      extensions?: {
        EXT_meshopt_compression?: {
          byteOffset?: number;
          byteLength: number;
          byteStride: number;
          count: number;
          mode: string;
          filter?: string;
        };
      };
    }>;
    meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number }> }>;
    nodes: Array<{ mesh?: number; scale?: number[]; translation?: number[] }>;
  };
  /** A shipped model's one mesh as the island loads it: whole-number positions, and to metres. */
  async function shipped(file: string) {
    await MeshoptDecoder.ready;
    const glb = readFileSync(`public/fps/br/models/${file}`);
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString()) as Gltf;
    const bin = glb.subarray(20 + jsonLength + 8);
    const view = (i: number) => {
      const m = json.bufferViews[i]!.extensions!.EXT_meshopt_compression!;
      const out = new Uint8Array(m.count * m.byteStride);
      MeshoptDecoder.decodeGltfBuffer(
        out,
        m.count,
        m.byteStride,
        new Uint8Array(bin.buffer, bin.byteOffset + (m.byteOffset ?? 0), m.byteLength),
        m.mode,
        m.filter ?? "NONE",
      );
      return { bytes: new DataView(out.buffer), stride: m.byteStride };
    };
    const node = json.nodes.find((n) => n.mesh !== undefined)!;
    const primitive = json.meshes[node.mesh!]!.primitives[0]!;
    const position = json.accessors[primitive.attributes["POSITION"]!]!;
    expect(position.componentType).toBe(5122); // (whole numbers: KHR_mesh_quantization)
    const p = view(position.bufferView);
    const at = new Int16Array(position.count * 3);
    for (let i = 0; i < position.count; i++)
      for (let k = 0; k < 3; k++) at[i * 3 + k] = p.bytes.getInt16(i * p.stride + k * 2, true);
    const indices = json.accessors[primitive.indices]!;
    const q = view(indices.bufferView);
    const index: number[] = [];
    for (let i = 0; i < indices.count; i++)
      index.push(
        q.stride === 4 ? q.bytes.getUint32(i * 4, true) : q.bytes.getUint16(i * q.stride, true),
      );
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3, position.normalized));
    geometry.setIndex(index);
    const toMetres = new THREE.Matrix4().compose(
      new THREE.Vector3(...((node.translation ?? [0, 0, 0]) as [number, number, number])),
      new THREE.Quaternion(),
      new THREE.Vector3(...((node.scale ?? [1, 1, 1]) as [number, number, number])),
    );
    return { geometry, toMetres };
  }

  it("the rail fence is one, and the steel fences; the plank fence, a wall of boards, is not", () => {
    expect([...BAR_MODELS.keys()]).toEqual(["lot-rail", "lot-bars", "crowd-barrier"]);
    // The rail fence's least bar is the trim's; the steel fences' wires are bars too.
    expect(BAR_MODELS.get("lot-rail")).toBe(THIN_BARS.thin);
    expect(BAR_MODELS.get("lot-bars")).toBeLessThan(0.016);
    expect(BAR_MODELS.get("crowd-barrier")).toBeLessThan(0.016);
    expect(BAR_MODELS.has("lot-planks")).toBe(false);
  });

  it('the steel lot fence (owner, 2026-12-08: "all metal fences flimmer"): its eleven bars and two posts at the near and middle LODs', async () => {
    const least = BAR_MODELS.get("lot-bars")!;
    for (const file of ["lot-bars.lod0.glb", "lot-bars.lod1.glb"]) {
      const { geometry, toMetres } = await shipped(file);
      // Held to the trim's least, only the posts were bars: the wires, 1.6-1.8 cm, were not.
      expect(findBars(geometry, toMetres), file).toHaveLength(2);
      const bars = findBars(geometry, toMetres, null, least);
      expect(bars, file).toHaveLength(13);
      expect(
        bars.reduce((n, b) => n + b.part.length, 0),
        file,
      ).toBe(geometry.getAttribute("position").count);
      const sides = bars.map((b) => [2 * Math.min(b.frame.a, b.frame.b), b.frame.length]);
      // Eleven 2.3 m wires, 1.6-1.8 cm the thin way; two posts a metre high.
      expect(
        sides.filter((s) => s[1]! > 2.2 && s[0]! < 0.02),
        file,
      ).toHaveLength(11);
      expect(
        sides.filter((s) => s[1]! < 1.1 && s[0]! > 0.07),
        file,
      ).toHaveLength(2);
      expect(barAttributes(geometry, toMetres, null, least)?.bars, file).toBe(13);
    }
    // The far LOD's wires are flat strips (nothing to widen across): its posts only.
    const far = await shipped("lot-bars.props-v1.lod2.glb");
    expect(findBars(far.geometry, far.toMetres, null, least)).toHaveLength(2);
  });

  it("the crowd barrier's seventeen uprights are bars to its own least", async () => {
    const { geometry, toMetres } = await shipped("crowd-barrier.lod0.glb");
    const bars = findBars(geometry, toMetres, null, BAR_MODELS.get("crowd-barrier")!);
    const uprights = bars.filter(
      (b) => b.frame.length > 0.7 && b.frame.length < 0.85 && Math.min(b.frame.a, b.frame.b) < 0.01,
    );
    expect(uprights).toHaveLength(17);
    expect(findBars(geometry, toMetres).length).toBeLessThan(bars.length - 16);
  });

  it("a wire, 1.8 cm seen from the side, is a line from 7 m and gone past 13 m at 661 rows", () => {
    const half = 661 / 2,
      lens = 1 / Math.tan((75 * Math.PI) / 360);
    const pixels = (far: number) => (0.018 * lens * half) / far;
    expect(barScale(pixels(6))).toBe(1);
    expect(barScale(pixels(8))).toBeGreaterThan(1);
    expect(barScale(pixels(12.5))).toBeGreaterThan(1);
    expect(barScale(pixels(13.5))).toBe(0);
  });

  it("its two rails and its post are bars at every LOD, the far one too", async () => {
    for (const file of ["lot-rail.lod0.glb", "lot-rail.lod1.glb", "lot-rail.props-v1.lod2.glb"]) {
      const { geometry, toMetres } = await shipped(file);
      const bars = findBars(geometry, toMetres);
      expect(bars, file).toHaveLength(3);
      // Every vertex of the model is in one of them: nothing of it is drawn outside the rule.
      expect(
        bars.reduce((n, b) => n + b.part.length, 0),
        file,
      ).toBe(geometry.getAttribute("position").count);
      const sides = bars.map((b) => [2 * b.frame.a, 2 * b.frame.b, b.frame.length]);
      // The post, 16 by 9 cm and a metre high; the rails, 8 by 9-10 cm and 2.3 m long.
      expect(
        sides.filter((s) => s[2]! < 1.2),
        file,
      ).toHaveLength(1);
      for (const [a, b, length] of sides as [number, number, number][]) {
        expect(Math.max(a, b), file).toBeLessThan(0.17);
        expect(Math.min(a, b), file).toBeGreaterThan(0.079);
        expect(length, file).toBeGreaterThan(1);
      }
      // And carries the attributes the shader reads.
      expect(barAttributes(geometry, toMetres)?.bars, file).toBe(3);
    }
  });

  it("a rail, 10 cm seen from the side, is a line from 36 m and gone past 72 m at 661 rows", () => {
    // (The owner's frame on the Intel UHD: 1392 x 661, a field of view of 75 degrees.)
    const half = 661 / 2,
      lens = 1 / Math.tan((75 * Math.PI) / 360);
    const pixels = (far: number) => (0.1 * lens * half) / far;
    expect(barScale(pixels(35))).toBe(1);
    expect(barScale(pixels(40))).toBeGreaterThan(1);
    expect(barScale(pixels(70))).toBeGreaterThan(1);
    expect(barScale(pixels(73))).toBe(0);
  });
});
