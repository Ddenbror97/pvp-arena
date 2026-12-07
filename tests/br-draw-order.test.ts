import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { orderOpaqueByProgram } from "@/lib/fps/br/draw-order";
import { createMaterialShare, plainGlass } from "@/lib/fps/br/props-batch";

type Item = {
  id: number;
  groupOrder: number;
  renderOrder: number;
  material: THREE.Material;
  materialVariant: number;
  z: number;
};

/** A renderer as far as the order needs one: each material's program, and the sort it is given. */
function fakeRenderer() {
  const programs = new Map<THREE.Material, number>();
  let sort: ((a: Item, b: Item) => number) | null = null;
  const renderer = {
    properties: {
      get: (m: THREE.Material) =>
        programs.has(m) ? { currentProgram: { id: programs.get(m)! } } : {},
    },
    setOpaqueSort: (f: (a: Item, b: Item) => number) => void (sort = f),
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    programs,
    sorted: (items: Item[]) => [...items].sort(sort!),
  };
}
const item = (id: number, material: THREE.Material, over: Partial<Item> = {}): Item => ({
  id,
  groupOrder: 0,
  renderOrder: 0,
  material,
  materialVariant: 0,
  z: 0,
  ...over,
});

describe("opaque draws ordered by program (draw-order.ts)", () => {
  it("puts a program's materials together where three's order by material id interleaves them", () => {
    const { renderer, programs, sorted } = fakeRenderer();
    orderOpaqueByProgram(renderer);
    // Materials in the order they were made (their ids), their programs alternating: the
    // order models load in.
    const materials = Array.from({ length: 8 }, () => new THREE.MeshStandardMaterial());
    materials.forEach((m, i) => programs.set(m, i % 2 ? 7 : 3));
    const items = materials.map((m, i) => item(i, m));
    const order = sorted(items).map((x) => programs.get(x.material));
    expect(order).toEqual([3, 3, 3, 3, 7, 7, 7, 7]);
    const changes = (list: Array<number | undefined>) =>
      list.filter((p, i) => i > 0 && p !== list[i - 1]).length;
    // (three's own order: by material id.)
    const byId = [...items].sort((a, b) => a.material.id - b.material.id);
    expect(changes(byId.map((x) => programs.get(x.material)))).toBe(7);
    expect(changes(order)).toBe(1);
  });

  it("keeps everything three orders by, in its order", () => {
    const { renderer, programs, sorted } = fakeRenderer();
    orderOpaqueByProgram(renderer);
    const a = new THREE.MeshStandardMaterial(),
      b = new THREE.MeshStandardMaterial();
    programs.set(a, 9);
    programs.set(b, 1);
    // Group order, then render order, come before the program.
    expect(
      sorted([item(1, b, { renderOrder: 2 }), item(2, a, { renderOrder: 1 })]).map((x) => x.id),
    ).toEqual([2, 1]);
    expect(
      sorted([item(1, b, { groupOrder: 1 }), item(2, a, { renderOrder: 5 })]).map((x) => x.id),
    ).toEqual([2, 1]);
    // Within a program: the material's id, then its variant, then near to far, then the id.
    programs.set(b, 9);
    expect(sorted([item(1, b), item(2, a)]).map((x) => x.id)).toEqual([2, 1]);
    expect(
      sorted([
        item(1, a, { z: 5 }),
        item(2, a, { z: 2 }),
        item(3, a, { z: 2 }),
        item(4, a, { z: 9, materialVariant: -1 }),
      ]).map((x) => x.id),
    ).toEqual([4, 2, 3, 1]);
  });

  it("orders a material not compiled yet first, and learns a changed program after a while", () => {
    const { renderer, programs, sorted } = fakeRenderer();
    const order = orderOpaqueByProgram(renderer);
    const a = new THREE.MeshStandardMaterial(),
      b = new THREE.MeshStandardMaterial(),
      c = new THREE.MeshStandardMaterial();
    programs.set(a, 4);
    programs.set(b, 2);
    expect(sorted([item(1, a), item(2, b), item(3, c)]).map((x) => x.id)).toEqual([3, 2, 1]);
    // Compiled since: asked again at the next sort (nothing was kept for it).
    programs.set(c, 3);
    expect(sorted([item(1, a), item(2, b), item(3, c)]).map((x) => x.id)).toEqual([2, 3, 1]);
    // A compiled material's program is kept for 120 frames.
    programs.set(b, 8);
    expect(sorted([item(1, a), item(2, b), item(3, c)]).map((x) => x.id)).toEqual([2, 3, 1]);
    for (let i = 0; i < 120; i++) order.frame();
    expect(sorted([item(1, a), item(2, b), item(3, c)]).map((x) => x.id)).toEqual([3, 1, 2]);
  });
});

describe("one material for the instanced LODs that draw alike (props-batch.ts)", () => {
  const box = () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(g.attributes["position"]!.count * 3).fill(1), 3),
    );
    return g;
  };
  const flat = (over: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0,
      ...over,
    });

  it("gives equal materials the first one, and different ones their own", () => {
    const share = createMaterialShare();
    const first = flat(),
      same = flat(),
      smooth = flat({ flatShading: false }),
      red = flat({ color: 0xff0000 }),
      offset = flat({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    expect(share.share(first, box())).toBe(first);
    expect(share.share(same, box())).toBe(first);
    expect(share.share(smooth, box())).toBe(smooth);
    expect(share.share(red, box())).toBe(red);
    expect(share.share(offset, box())).toBe(offset);
    expect(share.counts).toEqual({ materials: 4, meshes: 5 });
    // A geometry with another vertex layout draws with another program: its own material.
    const plain = new THREE.BoxGeometry(1, 1, 1);
    const third = flat();
    expect(share.share(third, plain)).toBe(third);
  });

  it("leaves alone what a batch could not hold, and a patch without a key of its own", () => {
    const atlas = new THREE.Texture(),
      own = new THREE.Texture();
    const share = createMaterialShare([atlas]);
    const clear = flat({ transparent: true, opacity: 0.5 });
    expect(share.share(clear, box())).toBe(clear);
    expect(share.share(flat({ transparent: true, opacity: 0.5 }), box())).not.toBe(clear);
    const cut = flat({ alphaTest: 0.5 });
    expect(share.share(flat({ alphaTest: 0.5 }), box())).not.toBe(cut);
    // Textured by the model's own picture: never shared. By the shared atlas: shared.
    const textured = flat({ map: own });
    share.share(textured, box());
    expect(share.share(flat({ map: own }), box())).not.toBe(textured);
    const onAtlas = flat({ map: atlas });
    expect(share.share(onAtlas, box())).toBe(onAtlas);
    expect(share.share(flat({ map: atlas }), box())).toBe(onAtlas);
    // A patched shader: three's default key is the patch's source, the same for two closures
    // over different values. Shared only when the patch states its key.
    const patch = (value: number, keyed: boolean) => {
      const m = flat();
      m.onBeforeCompile = (shader) => void (shader.uniforms["uValue"] = { value });
      if (keyed) m.customProgramCacheKey = () => `patched-${value}`;
      return m;
    };
    const unkeyed = patch(1, false);
    expect(share.share(unkeyed, box())).toBe(unkeyed);
    expect(share.share(patch(2, false), box())).not.toBe(unkeyed);
    const keyed = patch(1, true);
    expect(share.share(keyed, box())).toBe(keyed);
    expect(share.share(patch(1, true), box())).toBe(keyed);
    expect(share.share(patch(2, true), box())).not.toBe(keyed);
  });

  it("shares plain glass too: see-through, untextured, unpatched, alike to the opacity", () => {
    // The towers' and the mall's panes (2026-12-07: 12 materials alike Downtown).
    const pane = (over: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({
        color: 0xcedfe7,
        roughness: 0.15,
        metalness: 0,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
        ...over,
      });
    const share = createMaterialShare();
    const first = pane();
    expect(plainGlass(first)).toBe(true);
    expect(share.share(first, new THREE.BoxGeometry())).toBe(first);
    expect(share.share(pane(), new THREE.BoxGeometry())).toBe(first);
    // A pane of another opacity, colour or side is its own.
    expect(share.share(pane({ opacity: 0.4 }), new THREE.BoxGeometry())).not.toBe(first);
    expect(share.share(pane({ color: 0xffffff }), new THREE.BoxGeometry())).not.toBe(first);
    expect(share.share(pane({ side: THREE.BackSide }), new THREE.BoxGeometry())).not.toBe(first);
    // Not glass: a picture of its own, a patch, or opaque.
    expect(plainGlass(pane({ map: new THREE.Texture() }))).toBe(false);
    const patched = pane();
    patched.onBeforeCompile = () => {};
    expect(plainGlass(patched)).toBe(false);
    expect(plainGlass(pane({ transparent: false, opacity: 1 }))).toBe(false);
    // A back pass made the way twoPasses makes it (the prototype's own function, assigned) is
    // still plain.
    const back = first.clone();
    back.onBeforeCompile = first.onBeforeCompile;
    back.side = THREE.BackSide;
    expect(plainGlass(back)).toBe(true);
  });

  it("disposes a shared material with its last user only", () => {
    const share = createMaterialShare();
    const first = flat(),
      copy = flat();
    let disposed = 0,
      copyDisposed = 0;
    first.addEventListener("dispose", () => disposed++);
    copy.addEventListener("dispose", () => copyDisposed++);
    share.share(first, box());
    expect(share.share(copy, box())).toBe(first);
    // (The copy was never drawn and is dropped at once.)
    expect(copyDisposed).toBe(1);
    share.release(first);
    expect(disposed).toBe(0);
    share.release(first);
    expect(disposed).toBe(1);
    expect(share.counts).toEqual({ materials: 0, meshes: 0 });
    // A new one of the same kind starts again.
    const next = flat();
    expect(share.share(next, box())).toBe(next);
  });
});
