import type { Material, WebGLRenderer } from "three";

/**
 * Opaque draws ordered by shader program before material (performance audit 2026-12-01).
 *
 * three sorts opaque draws by material id alone. The island's buildings and props are one
 * material per model, LOD and part, about 320 materials in a town's frame over about 70
 * programs, and their ids follow the order the models loaded in: two draws in three changed
 * the program (296 changes in 468 draws in Downtown). Each change makes three compare the
 * camera's and every light's uniforms again for the new program. With the program ahead of the
 * material in the order, a program is bound once per render order and its materials follow.
 *
 * Everything three orders by is kept, in its order: group order, render order, (program,)
 * material, material variant, depth, id. Opaque draws write depth, so the picture is the same
 * in any order; what is drawn in a set place (the sky, the near LODs first) says so with its
 * render order, as before.
 */
type Item = {
  id: number;
  groupOrder: number;
  renderOrder: number;
  material: Sorted;
  materialVariant: number;
  z: number;
};
type Sorted = Material & { id: number; brProgram?: number; brProgramAt?: number };

export function orderOpaqueByProgram(renderer: WebGLRenderer) {
  const properties = renderer.properties as unknown as {
    get(m: Material): { currentProgram?: { id: number } };
  };
  // A material's program is looked up once and kept for a while: it changes only when the
  // material is compiled again, and an order one frame behind costs nothing but a rebind.
  let epoch = 0,
    sorts = 0;
  const programOf = (material: Sorted) => {
    if (material.brProgramAt === epoch) return material.brProgram!;
    const id = properties.get(material).currentProgram?.id;
    // (Not compiled yet: first in the order, and asked again at the next sort.)
    if (id === undefined) return -1;
    material.brProgram = id;
    material.brProgramAt = epoch;
    return id;
  };
  renderer.setOpaqueSort((a: Item, b: Item) => {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    if (a.material !== b.material) {
      const pa = programOf(a.material),
        pb = programOf(b.material);
      if (pa !== pb) return pa - pb;
      if (a.material.id !== b.material.id) return a.material.id - b.material.id;
    }
    if (a.materialVariant !== b.materialVariant) return a.materialVariant - b.materialVariant;
    if (a.z !== b.z) return a.z - b.z;
    return a.id - b.id;
  });
  return {
    /** Once a frame: the programs are looked up afresh every 120th. */
    frame() {
      if (++sorts % 120 === 0) epoch++;
    },
  };
}
