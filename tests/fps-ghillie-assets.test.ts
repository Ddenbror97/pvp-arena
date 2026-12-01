import { describe, expect, it } from "vitest";
import { NodeIO, type Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { CHARACTER_MODELS } from "@/lib/fps/model-assets";

/**
 * Woodland Ghillie skin (art/blender/ghillie): one fitted suit per character, on that
 * character's own skeleton. The skin system swaps the suit onto the game's skeleton, so the
 * joints, their order-independent names and bind matrices must match the stock character, and
 * the mesh must stay within the render budget (one material, three LODs, 4 influences).
 */
const SUITS = {
  police: { file: "public/fps/models/skins/ghillie-police.glb", base: CHARACTER_MODELS.police },
  terrorist: {
    file: "public/fps/models/skins/ghillie-terrorist.glb",
    base: CHARACTER_MODELS.terrorist,
  },
} as const;

async function read(path: string): Promise<Document> {
  await MeshoptDecoder.ready;
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder })
    .read(path);
}

function joints(doc: Document) {
  const skins = doc.getRoot().listSkins();
  const out = new Map<string, Float32Array>();
  for (const skin of skins) {
    const ibm = skin.getInverseBindMatrices()!.getArray()!;
    skin.listJoints().forEach((j, i) => {
      out.set(j.getName(), Float32Array.from(ibm.slice(i * 16, i * 16 + 16)));
    });
  }
  return out;
}

describe("Woodland Ghillie assets", () => {
  for (const [name, { file, base }] of Object.entries(SUITS)) {
    it(`${name}: keeps the character's skeleton and bind pose`, async () => {
      const [suit, stock] = await Promise.all([read(file), read(`public${base}`)]);
      const a = joints(stock),
        b = joints(suit);
      expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
      let worst = 0;
      for (const [joint, m] of a)
        for (let k = 0; k < 16; k++) worst = Math.max(worst, Math.abs(m[k]! - b.get(joint)![k]!));
      expect(worst).toBeLessThan(1e-3);
    });

    it(`${name}: one material, three LODs within budget, weights normalised`, async () => {
      const suit = await read(file);
      const root = suit.getRoot();
      expect(root.listMaterials().map((m) => m.getName())).toEqual(["woodland-ghillie"]);
      const lods = root
        .listNodes()
        .filter((n) => n.getMesh() && n.getSkin())
        .map((n) => n.getName())
        .sort();
      expect(lods).toEqual(["ghillie-lod0", "ghillie-lod1", "ghillie-lod2"]);
      const tris: Record<string, number> = {};
      for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        let n = 0;
        for (const p of mesh.listPrimitives()) {
          n += p.getIndices()!.getCount() / 3;
          const w = p.getAttribute("WEIGHTS_0")!;
          const v: number[] = [];
          for (let i = 0; i < w.getCount(); i++) {
            const s = w.getElement(i, v).reduce((x, y) => x + y, 0);
            expect(Math.abs(s - 1)).toBeLessThan(0.02);
          }
          expect(p.getAttribute("JOINTS_1")).toBeNull(); // at most 4 influences
        }
        tris[node.getName()] = n;
      }
      // Close: about the stock Police (19,450); mid and far a third and a sixth of it.
      expect(tris["ghillie-lod0"]).toBeLessThan(23_000);
      expect(tris["ghillie-lod1"]).toBeLessThan(9_000);
      expect(tris["ghillie-lod2"]).toBeLessThan(4_000);
      // Textures: base colour + normal, 1024 px at most.
      for (const t of root.listTextures())
        expect(Math.max(...t.getSize()!)).toBeLessThanOrEqual(1024);
    });
  }
});
