import { readFileSync, statSync } from "node:fs";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial, Texture } from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
// @ts-expect-error An art tool (plain .mjs): the pack's rules, as built.
import { readGlb } from "../art/blender/br/external_textures.mjs";

/**
 * The first-person pack at half size for the Low tier (final optimisation pass, 2026-12-08):
 * viewmodel-shared-low.glb holds the pack's pictures by the same keys, each over 512 px at
 * half size but the six normal maps that changed the frame when halved; a tier that halves
 * its world textures takes it in the pack's place, and never both.
 */
type Json = {
  materials: Array<{ name: string; pbrMetallicRoughness: { baseColorTexture: { index: number } } }>;
  textures: Array<{ source?: number; extensions?: Record<string, { source: number }> }>;
  images: Array<{ bufferView: number; mimeType: string }>;
  bufferViews: Array<{ byteOffset?: number; byteLength: number }>;
};
/** The pack's pictures by key: bytes and type. */
function pictures(file: string) {
  const { json, bin } = readGlb(readFileSync(file)) as { json: Json; bin: Buffer };
  const out = new Map<string, { bytes: Buffer; mime: string }>();
  for (const m of json.materials) {
    const t = json.textures[m.pbrMetallicRoughness.baseColorTexture.index]!;
    const source = Object.values(t.extensions ?? {})[0]?.source ?? t.source!;
    const image = json.images[source]!;
    const view = json.bufferViews[image.bufferView]!;
    const at = view.byteOffset ?? 0;
    out.set(m.name, { bytes: bin.subarray(at, at + view.byteLength), mime: image.mimeType });
  }
  return out;
}
const FULL = "public/fps/models/viewmodel-shared.glb",
  LOW = "public/fps/models/viewmodel-shared-low.glb";
/** As art/blender/viewmodel_low_textures.mjs KEEP_KEYS (the measured six). */
const KEPT = [
  "shared-f88022c64a5a",
  "shared-ef1d1d511dbe",
  "shared-179affb434e4",
  "shared-c9db72450b69",
  "shared-22f92d173cff",
  "shared-881699a1d9c7",
];

describe("the Low tier's first-person pack", () => {
  it("holds the pack's pictures by the same keys: over 512 px at half size, six normal maps and the small ones as they are", async () => {
    const full = pictures(FULL),
      low = pictures(LOW);
    expect([...low.keys()].sort()).toEqual([...full.keys()].sort());
    expect(full.size).toBe(58);
    let halved = 0,
      fullPx = 0,
      lowPx = 0;
    for (const [key, f] of full) {
      const l = low.get(key)!;
      const a = await sharp(f.bytes).metadata(),
        b = await sharp(l.bytes).metadata();
      expect(l.mime, key).toBe(f.mime);
      // (No picture gains or loses its alpha: a material reads it the same.)
      expect(b.hasAlpha, key).toBe(a.hasAlpha);
      fullPx += a.width! * a.height!;
      lowPx += b.width! * b.height!;
      if (Math.max(a.width!, a.height!) > 512 && !KEPT.includes(key)) {
        halved++;
        expect([b.width, b.height], key).toEqual([
          Math.round(a.width! / 2),
          Math.round(a.height! / 2),
        ]);
      } else {
        expect(l.bytes.equals(f.bytes), key).toBe(true);
      }
    }
    expect(halved).toBe(46);
    for (const key of KEPT) expect(full.has(key), key).toBe(true);
    // What a Low machine no longer decodes: 445 MB of pictures become 151.
    expect(Math.round((fullPx * 4) / 1048576)).toBe(445);
    expect(Math.round((lowPx * 4) / 1048576)).toBe(151);
    expect(statSync(LOW).size).toBeLessThan(statSync(FULL).size * 0.8);
  });

  it("says where every key goes for both packs (one map)", () => {
    const map = JSON.parse(
      readFileSync("public/fps/models/viewmodel-shared.json", "utf8"),
    ) as Record<string, Record<string, Record<string, string>>>;
    const low = pictures(LOW);
    for (const materials of Object.values(map))
      for (const slots of Object.values(materials))
        for (const key of Object.values(slots)) expect(low.has(key), key).toBe(true);
  });
});

describe("which pack a viewmodel takes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const weapon = () => {
    const scene = new Group();
    scene.add(
      new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: "arms", map: new Texture() })),
    );
    return { scene } as unknown as GLTF;
  };
  const pack = (texture: Texture) =>
    ({
      scene: new Group(),
      parser: {
        json: { materials: [{}] },
        getDependency: vi
          .fn()
          .mockResolvedValue(new MeshStandardMaterial({ name: "shared-skin", map: texture })),
      },
    }) as unknown as GLTF;
  async function load(low: boolean | null) {
    vi.resetModules();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ "some-weapon": { arms: { baseColorTexture: "shared-skin" } } }),
      }),
    );
    const assets = await import("../src/lib/fps/authored-assets");
    const fullTexture = new Texture(),
      lowTexture = new Texture();
    const asked: string[] = [];
    vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async (url) => {
      asked.push(url);
      return url.endsWith("viewmodel-shared-low.glb")
        ? pack(lowTexture)
        : url.endsWith("viewmodel-shared.glb")
          ? pack(fullTexture)
          : weapon();
    });
    if (low !== null) assets.setLowViewmodelPack(low);
    const lease = assets.retainAuthoredAsset("/fps/models/some-weapon.glb");
    const source = await lease.ready;
    const map = ((source.scene.children[0] as Mesh).material as MeshStandardMaterial).map;
    return { assets, lease, asked, map, fullTexture, lowTexture };
  }

  it("is the full pack unless told otherwise (every other tier and mode)", async () => {
    const r = await load(null);
    expect(r.asked.filter((u) => u.includes("viewmodel-shared"))).toEqual([
      "/fps/models/viewmodel-shared.glb",
    ]);
    expect(r.map).toBe(r.fullTexture);
    r.lease.release();
  });

  it("is the half-size pack on a tier that halves, and the full pack is never asked for", async () => {
    const r = await load(true);
    expect(r.asked.filter((u) => u.includes("viewmodel-shared"))).toEqual([
      "/fps/models/viewmodel-shared-low.glb",
    ]);
    expect(r.map).toBe(r.lowTexture);
    // Its pictures go with the last viewmodel that held them, as the full pack's do.
    const gone = vi.fn();
    r.lowTexture.addEventListener("dispose", gone);
    expect(r.assets.retainedAuthoredAssets().join()).toContain("viewmodel-shared-low.glb x1");
    r.lease.release();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(r.assets.retainedAuthoredAssets()).toEqual([]);
  });

  it("goes back to the full pack for what is loaded after the arena has gone", async () => {
    const r = await load(true);
    r.lease.release();
    r.assets.setLowViewmodelPack(false);
    r.asked.length = 0;
    const again = r.assets.retainAuthoredAsset("/fps/models/some-weapon.glb");
    await again.ready;
    expect(r.asked.filter((u) => u.includes("viewmodel-shared"))).toEqual([
      "/fps/models/viewmodel-shared.glb",
    ]);
    again.release();
  });
});
