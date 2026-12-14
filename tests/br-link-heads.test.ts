import fs from "node:fs";
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import { describe, expect, it } from "vitest";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

/**
 * The town kit's link doorways have a head (world heads-v1, owner 2026-12-08: "this house have a
 * gap in the wall inside": the Colonial's doorway into its kitchen wing ran from the floor to
 * the ceiling, where every other doorway in the house stops at 2.15 m). art/br/towns/link-heads
 * .json lists them from the designs (towns/link_heads.py); link_heads.mjs measured each
 * opening's top in the published near LOD and wrote the two patches.
 */
type Head = { box: number[]; faces: string[] };
const pub = (file: string) => `public${file}`;
const readJson = <T>(file: string) => JSON.parse(fs.readFileSync(file, "utf8")) as T;
const listed = readJson<Record<string, Head[]>>("art/br/towns/link-heads.json");
const parts = readJson<{ models: Record<string, { lods: number[]; parts: Head[] }> }>(
  "art/br/heads-v1.parts.json",
).models;
const manifest = readJson<{
  worldRevision: string;
  models: Record<string, { lods: { file: string }[] }>;
}>(pub(WORLD_ASSETS.models));
const collision = readJson<{ worldRevision: string; models: Record<string, number[][]> }>(
  pub(WORLD_ASSETS.collision),
);
const HEAD = 2.15;
/**
 * The slots beside a doorway walled up (close_link_slots.mjs, art/br/towns/link-slots.json), as
 * boxes in the published frame: a wall that ends inside a link's doorway, the narrow side closed.
 */
type Slot = { axis: "x" | "z"; a: number[]; c: number[]; y: number[] };
const slotsOf = (id: string) => {
  // (And linkmove-v1's, 2026-12-14: link-slots-2.json, the rest of two doorways onto a stair.)
  const m = ["art/br/towns/link-slots.json", "art/br/towns/link-slots-2.json"]
    .map((f) => readJson<Record<string, { centre: number[]; slots: Slot[] }>>(f)[id])
    .filter((e) => e !== undefined);
  if (!m.length) return [];
  return m.flatMap((e) => slotsIn(e));
};
const slotsIn = (m: { centre: number[]; slots: Slot[] }) => {
  const [cx, cz] = m.centre as [number, number];
  return m.slots.map((s) =>
    s.axis === "z"
      ? [s.c[0]! - cx, s.y[0]!, s.a[0]! - cz, s.c[1]! - cx, s.y[1]!, s.a[1]! - cz]
      : [s.a[0]! - cx, s.y[0]!, s.c[0]! - cz, s.a[1]! - cx, s.y[1]!, s.c[1]! - cz],
  );
};

/**
 * The heads as published: a link doorway that a room's wall cut in two moved clear of it, its
 * head with it (move_link_doorways.mjs, art/br/towns/link-moves.json, linkmove-v1).
 */
type Move = { axis: "x" | "z"; floor: number; head: number; from: number[]; to: number[] };
const moves = readJson<Record<string, Move[] | string>>("art/br/towns/link-moves.json");
const headsOf = (id: string): Head[] =>
  parts[id]!.parts.map((h) => {
    const m = (moves[id] as Move[] | undefined)?.find(
      (q) =>
        Math.abs(h.box[1]! - q.head) < 0.01 &&
        Math.abs(h.box[q.axis === "x" ? 0 : 2]! - q.from[0]!) < 0.006 &&
        Math.abs(h.box[q.axis === "x" ? 3 : 5]! - q.from[1]!) < 0.006,
    );
    if (!m) return h;
    const k = m.axis === "x" ? 0 : 2;
    const box = [...h.box];
    box[k] = box[k]! + m.to[0]! - m.from[0]!;
    box[k + 3] = box[k + 3]! + m.to[0]! - m.from[0]!;
    return { ...h, box };
  });

type Gltf = {
  nodes: {
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
  }[];
  scenes: { nodes: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number }[] }[];
  accessors: {
    bufferView: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    normalized?: boolean;
    type: string;
  }[];
  bufferViews: {
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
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
  }[];
};
type Tri = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3 };
/** The near LOD's triangles in model space, with their normals (positions and indices only). */
async function triangles(file: string): Promise<Tri[]> {
  await MeshoptDecoder.ready;
  const glb = fs.readFileSync(pub(file));
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString()) as Gltf;
  const bin = glb.subarray(20 + jsonLength + 8);
  const views = new Map<number, { data: DataView; stride: number }>();
  const view = (i: number) => {
    let v = views.get(i);
    if (v) return v;
    const bv = json.bufferViews[i]!;
    const m = bv.extensions?.EXT_meshopt_compression;
    if (m) {
      const out = new Uint8Array(m.count * m.byteStride);
      MeshoptDecoder.decodeGltfBuffer(
        out,
        m.count,
        m.byteStride,
        new Uint8Array(bin.buffer, bin.byteOffset + (m.byteOffset ?? 0), m.byteLength),
        m.mode as never,
        (m.filter ?? "NONE") as never,
      );
      v = { data: new DataView(out.buffer), stride: m.byteStride };
    } else
      v = {
        data: new DataView(bin.buffer, bin.byteOffset + (bv.byteOffset ?? 0), bv.byteLength),
        stride: bv.byteStride ?? 0,
      };
    views.set(i, v);
    return v;
  };
  const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const read = (dv: DataView, at: number, type: number, normalized: boolean) => {
    const raw =
      type === 5126
        ? dv.getFloat32(at, true)
        : type === 5122
          ? dv.getInt16(at, true)
          : type === 5123
            ? dv.getUint16(at, true)
            : type === 5125
              ? dv.getUint32(at, true)
              : type === 5120
                ? dv.getInt8(at)
                : dv.getUint8(at);
    if (!normalized) return raw;
    return type === 5122
      ? Math.max(raw / 32767, -1)
      : type === 5123
        ? raw / 65535
        : type === 5120
          ? Math.max(raw / 127, -1)
          : type === 5121
            ? raw / 255
            : raw;
  };
  const accessor = (i: number, comps: number) => {
    const a = json.accessors[i]!;
    const { data, stride } = view(a.bufferView);
    const size = SIZE[a.componentType]!;
    const step = stride || size * comps;
    const out = new Float64Array(a.count * comps);
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < comps; c++)
        out[k * comps + c] = read(
          data,
          (a.byteOffset ?? 0) + k * step + c * size,
          a.componentType,
          !!a.normalized,
        );
    return out;
  };
  const out: Tri[] = [];
  const visit = (i: number, parent: THREE.Matrix4) => {
    const node = json.nodes[i]!;
    const local = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3(...((node.translation ?? [0, 0, 0]) as [number, number, number])),
          new THREE.Quaternion(
            ...((node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number]),
          ),
          new THREE.Vector3(...((node.scale ?? [1, 1, 1]) as [number, number, number])),
        );
    const world = parent.clone().multiply(local);
    if (node.mesh !== undefined)
      for (const prim of json.meshes[node.mesh]!.primitives) {
        const pos = accessor(prim.attributes["POSITION"]!, 3);
        const idx = prim.indices === undefined ? null : accessor(prim.indices, 1);
        const n = idx ? idx.length : pos.length / 3;
        const at = (k: number) => {
          const j = idx ? idx[k]! : k;
          return new THREE.Vector3(pos[j * 3]!, pos[j * 3 + 1]!, pos[j * 3 + 2]!).applyMatrix4(
            world,
          );
        };
        for (let k = 0; k + 2 < n; k += 3) {
          const a = at(k),
            b = at(k + 1),
            c = at(k + 2);
          const nrm = new THREE.Vector3()
            .subVectors(b, a)
            .cross(new THREE.Vector3().subVectors(c, a));
          if (nrm.lengthSq() > 0) out.push({ a, b, c, n: nrm.normalize() });
        }
      }
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const root of json.scenes[0]!.nodes) visit(root, new THREE.Matrix4());
  return out;
}

describe("link doorway heads (world heads-v1)", () => {
  it("lists 115 heads in 64 designs, each 2.15 m over its storey's floor, in the live world", () => {
    // (heads-v1, or a later revision on top of it: hqslots-v1, seal-v1, linkmove-v1, slotjamb-v1.)
    expect(WORLD_ASSETS.revision).toMatch(
      /^(heads-v1|hqslots-v1|seal-v1|linkmove-v1|slotjamb-v1)$/,
    );
    expect(manifest.worldRevision).toBe(WORLD_ASSETS.revision);
    expect(collision.worldRevision).toBe(WORLD_ASSETS.revision);
    expect(Object.keys(listed)).toHaveLength(64);
    expect(Object.values(listed).flat()).toHaveLength(115);
    // The Colonial's (the owner's screenshot): over a 0.98 m doorway, 2.30 m to 2.92 m.
    expect(parts["ns-colonial"]!.parts.map((p) => p.box)).toEqual([
      [-3.71, 2.3, -1.25, -3.46, 2.9195, -0.27],
    ]);
    for (const [id, heads] of Object.entries(listed)) {
      expect(manifest.models[id], id).toBeDefined();
      const own = parts[id]!.parts;
      expect(
        own.map((p) => [...p.box.slice(0, 4), p.box[5]]),
        id,
      ).toEqual(heads.map((h) => [...h.box.slice(0, 4), h.box[5]]));
      for (const [k, p] of own.entries()) {
        // Its top the opening's own, 0–3 cm over the kit's figure; a storey's floor 2.15 m under it.
        expect(p.box[4]! - heads[k]!.box[4]!, id).toBeGreaterThan(-0.002);
        expect(p.box[4]! - heads[k]!.box[4]!, id).toBeLessThan(0.035);
        expect((p.box[1]! - HEAD) % 0.01, id).toBeLessThan(0.011);
      }
    }
  });

  it("collides: the head's box is in the model's collision, the doorway under it as open as before", () => {
    for (const id of Object.keys(parts)) {
      const own = headsOf(id);
      const boxes = collision.models[id]!;
      for (const { box } of own) {
        expect(
          boxes.some((b) => b.every((v, k) => Math.abs(v - box[k]!) < 1e-4)),
          `${id} ${box}`,
        ).toBe(true);
        const [x0, y0, z0, x1, , z1] = box as [number, number, number, number, number, number];
        // Nothing in the doorway from 5 cm over its floor to the head's underside (but a slot
        // beside it walled up).
        const floor = y0 - HEAD;
        const slots = slotsOf(id);
        const inDoorway = boxes.filter(
          (b) =>
            !slots.some((q) => q.every((v, k) => Math.abs(v - b[k]!) < 0.006)) &&
            b[0]! < x1 - 0.02 &&
            b[3]! > x0 + 0.02 &&
            b[2]! < z1 - 0.02 &&
            b[5]! > z0 + 0.02 &&
            b[1]! < y0 - 0.01 &&
            b[4]! > floor + 0.05,
        );
        expect(inDoorway, `${id} ${box}`).toEqual([]);
      }
    }
  });

  it("is drawn: the near LOD has the head's underside and both its faces, and nothing inside it", async () => {
    for (const id of Object.keys(parts)) {
      const own = headsOf(id);
      const tris = await triangles(manifest.models[id]!.lods[0]!.file);
      for (const { box, faces } of own) {
        const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
        const within = (p: THREE.Vector3, e: number) =>
          p.x > x0 - e &&
          p.x < x1 + e &&
          p.y > y0 - e &&
          p.y < y1 + e &&
          p.z > z0 - e &&
          p.z < z1 + e;
        // (A big model's file is quantised a few millimetres coarse.)
        const Q = 5e-3;
        const on = (t: (typeof tris)[number]) => within(t.a, Q) && within(t.b, Q) && within(t.c, Q);
        const area = (t: (typeof tris)[number]) =>
          new THREE.Vector3()
            .subVectors(t.b, t.a)
            .cross(new THREE.Vector3().subVectors(t.c, t.a))
            .length() / 2;
        const sum = (f: (t: (typeof tris)[number]) => boolean) =>
          tris.filter((t) => on(t) && f(t)).reduce((s, t) => s + area(t), 0);
        const w = x1 - x0,
          h = y1 - y0,
          d = z1 - z0;
        // The underside, facing down, the whole footprint.
        const share = (got: number, want: number) => Math.abs(got / want - 1);
        expect(
          share(
            sum((t) => t.n.y < -0.99 && Math.abs(t.a.y - y0) < Q),
            w * d,
          ),
          `${id} ${box}`,
        ).toBeLessThan(0.03);
        // The two faces in the walls' planes, facing out of the wall to each side.
        const across = faces.includes("x0") ? "x" : "z";
        const len = across === "x" ? d : w;
        for (const sign of [-1, 1]) {
          const plane = across === "x" ? (sign < 0 ? x0 : x1) : sign < 0 ? z0 : z1;
          const got = sum((t) => t.n[across] * sign > 0.99 && Math.abs(t.a[across] - plane) < Q);
          expect(share(got, len * h), `${id} ${box} ${across}${sign}`).toBeLessThan(0.03);
        }
        // And nothing else inside it.
        // (A slot beside the doorway walled up moved the jamb's reveal to its far side, the
        // part over the doorway inside the head.)
        const slots = slotsOf(id);
        const inside = tris.filter((t) => {
          const m = new THREE.Vector3().add(t.a).add(t.b).add(t.c).divideScalar(3);
          const inSlot = slots.some(
            (q) =>
              m.x > q[0]! - 0.01 && m.x < q[3]! + 0.01 && m.z > q[2]! - 0.01 && m.z < q[5]! + 0.01,
          );
          return within(m, -0.02) && !inSlot;
        });
        expect(inside, `${id} ${box}`).toEqual([]);
      }
    }
  }, 120_000);

  it("the kit cuts a link so from now on", () => {
    const kit = fs.readFileSync("art/blender/br/towns/townkit.py", "utf8");
    expect(kit).toContain("LINK_HEAD = 2.15");
    expect(kit).toContain(
      "head = self.Y(L) + LINK_HEAD if LINK_HEAD else self.Y(L + 1) - SLAB - 0.04",
    );
  });
});
