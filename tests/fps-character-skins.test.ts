import { readFileSync, existsSync } from "node:fs";
import { MeshoptDecoder } from "meshoptimizer";
import { describe, expect, it, vi } from "vitest";
import {
  CHARACTER_SKINS,
  CHARACTER_SKIN_IDS,
  isCharacterSkinId,
  parseSkinId,
  skinForMode,
  skinFromCode,
} from "@/lib/fps/character-skins";
import { signAdmission, verifyAdmission, type Admission } from "@/lib/fps/ticket";
import { resolveCharacterSkin, skinClaim } from "@/lib/fps/skin.server";
import {
  BR_CHUTE_UNIT,
  BR_KNIFE_SKIN_UNIT,
  BR_SKIN_HI_UNIT,
  BR_SKIN_UNIT,
  BR_WEAPON_SKIN_UNIT,
  brSkinBits,
  brSkinOf,
  brWeaponSkinOf,
} from "@/lib/fps/br/match";
import { COSMETIC_BONE } from "@/lib/fps/character-skin-mesh";
import { assignSlot, createBombMatch } from "@/lib/fps/bomb/match";

await MeshoptDecoder.ready;

/** The JSON chunk of a GLB (glTF 2.0 binary); `floats` reads an accessor, meshopt-compressed or not. */
function glb(path: string) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString("utf8"));
  const bin = b.subarray(20 + n + 8);
  const view = (i: number): Uint8Array => {
    const v = json.bufferViews[i];
    const ext = v.extensions?.EXT_meshopt_compression;
    if (!ext) return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const out = new Uint8Array(ext.count * ext.byteStride);
    const from = ext.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(
      out,
      ext.count,
      ext.byteStride,
      bin.subarray(from, from + ext.byteLength),
      ext.mode,
      ext.filter ?? "NONE",
    );
    return out;
  };
  const floats = (accessor: number) => {
    const a = json.accessors[accessor];
    const data = view(a.bufferView);
    const off = a.byteOffset ?? 0;
    // (A copy: a Node Buffer's own slice shares its pool, so its .buffer is not these bytes.)
    return new Float32Array(Uint8Array.from(data.subarray(off, off + a.count * 16 * 4)).buffer);
  };
  return { json, floats, bytes: b.length };
}

/** The viewmodels' first-person glove textures (their "arms" material), by shared-pack key. */
const gloveKeys = Object.values(
  JSON.parse(readFileSync("public/fps/models/viewmodel-shared.json", "utf8")) as Record<
    string,
    Record<string, Record<string, string>>
  >,
).map((file) => file["arms"]?.["baseColorTexture"]);

describe("character skin registry", () => {
  it("has unique ids and BR codes that fit the row's four bits; the default is code 0", () => {
    const codes = CHARACTER_SKIN_IDS.map((id) => CHARACTER_SKINS[id].code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(16);
    }
    expect(CHARACTER_SKINS.default.code).toBe(0);
    expect(CHARACTER_SKINS.default.asset).toBeNull();
    for (const id of CHARACTER_SKIN_IDS) {
      const s = CHARACTER_SKINS[id];
      expect(s.id).toBe(id);
      expect(skinFromCode(s.code)).toBe(id);
      if (s.asset) expect(existsSync(`public${s.asset}`), s.asset).toBe(true);
      if (s.firstPerson) {
        expect(s.firstPerson.gloves).toMatch(/^#[0-9a-f]{6}$/i);
        expect(s.firstPerson.sleeves).toMatch(/^#[0-9a-f]{6}$/i);
        if (s.firstPerson.bareForearms)
          expect(
            existsSync(`public${s.firstPerson.bareForearms}`),
            s.firstPerson.bareForearms,
          ).toBe(true);
        // A skin's own glove maps: each painted for a glove texture the viewmodels really use
        // (viewmodel-shared.json's key; a rebuilt pack changes keys, and the map would then
        // silently fall back to the recolour), and both files shipped.
        for (const [key, maps] of Object.entries(s.firstPerson.gloveMaps ?? {})) {
          expect(gloveKeys, key).toContain(key);
          for (const url of [maps.map, maps.normalMap])
            expect(existsSync(`public${url}`), url).toBe(true);
        }
      }
    }
  });
  it("turns anything unknown into the default, never an error", () => {
    expect(parseSkinId("shadow_operator")).toBe("shadow_operator");
    for (const bad of [undefined, null, 1, "", "SHADOW_OPERATOR", "../x", { id: "desert_raider" }])
      expect(parseSkinId(bad)).toBe("default");
    expect(isCharacterSkinId("default")).toBe(true);
    expect(skinForMode("desert_raider", "br")).toBe("desert_raider");
    expect(skinFromCode(7)).toBe("sakura_rogue");
    expect(skinFromCode(8)).toBe("whiskey_rose");
    expect(skinFromCode(10)).toBe("mad_queen");
    expect(skinFromCode(11)).toBe("the_undertaker");
    expect(skinFromCode(12)).toBe("the_champion");
    expect(skinFromCode(13)).toBe("battle_bunny");
    expect(skinFromCode(14)).toBe("officer_vice");
    expect(skinFromCode(15)).toBe("blackwater_raider");
    expect(skinFromCode(16)).toBe("default");
  });
});

describe("skin in the admission ticket", () => {
  const secret = "a".repeat(64);
  const claims: Admission = {
    v: 2,
    aud: "fps-bomb",
    matchId: crypto.randomUUID(),
    sub: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    role: "player",
    exp: 61_000,
    sessionId: crypto.randomUUID(),
    authExpiresAt: 3_600_000,
  };
  it("keeps a known skin and drops an unknown one without refusing the ticket", async () => {
    const ok = await verifyAdmission(
      await signAdmission({ ...claims, skin: "desert_raider" }, secret),
      secret,
      1000,
      "fps-bomb",
    );
    expect(ok?.skin).toBe("desert_raider");
    const odd = await verifyAdmission(
      await signAdmission({ ...claims, skin: "golden_god" as never }, secret),
      secret,
      1000,
      "fps-bomb",
    );
    expect(odd).not.toBeNull();
    expect(odd?.skin).toBeUndefined();
    const plain = await verifyAdmission(
      await signAdmission({ ...claims, skin: "default" }, secret),
      secret,
      1000,
      "fps-bomb",
    );
    expect(plain?.skin).toBeUndefined();
  });
  it("cannot be changed by the client: the skin is inside the signature", async () => {
    const t = await signAdmission({ ...claims, skin: "shadow_operator" }, secret);
    const [body, sig] = t.split(".");
    const forged = JSON.parse(Buffer.from(body!, "base64url").toString());
    forged.skin = "desert_raider";
    const tampered = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}`;
    expect(await verifyAdmission(tampered, secret, 1000, "fps-bomb")).toBeNull();
  });
});

describe("server-side skin resolution", () => {
  const db = (result: { data: unknown; error: unknown } | Error) => ({
    rpc: vi.fn(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))),
  });
  it("wears what the database allows, as the caller, and only known ids", async () => {
    const ok = db({ data: "shadow_operator", error: null });
    expect(await resolveCharacterSkin(ok, "shadow_operator", "duel")).toBe("shadow_operator");
    expect(ok.rpc).toHaveBeenCalledWith("fps_character_skin", {
      p_requested: "shadow_operator",
      p_mode: "duel",
    });
    // An unknown request is not forwarded; the equipped skin (if any) still applies.
    const eq = db({ data: "desert_raider", error: null });
    expect(await resolveCharacterSkin(eq, "not-a-skin", "br")).toBe("desert_raider");
    expect(eq.rpc).toHaveBeenCalledWith("fps_character_skin", { p_requested: null, p_mode: "br" });
  });
  it("falls back to the default on refusal, garbage, errors and a missing function", async () => {
    expect(
      await resolveCharacterSkin(db({ data: null, error: null }), "desert_raider", "bomb"),
    ).toBe("default");
    expect(await resolveCharacterSkin(db({ data: "x'; drop", error: null }), null, "bomb")).toBe(
      "default",
    );
    expect(
      await resolveCharacterSkin(db({ data: null, error: { code: "PGRST202" } }), null, "bomb"),
    ).toBe("default");
    expect(await resolveCharacterSkin(db(new Error("timeout")), null, "bomb")).toBe("default");
    expect(skinClaim("default")).toEqual({});
    expect(skinClaim("desert_raider")).toEqual({ skin: "desert_raider" });
  });
});

describe("skin in the battle royale player row", () => {
  it("rides above the gear, laser and Painkillers bits, which read as before", () => {
    const gear = 3 + 4 * 2 + 16 * 1; // helmet 3, vest 2, pack 1
    const laser = 100,
      pills = 1;
    for (const id of CHARACTER_SKIN_IDS) {
      const field = gear + 64 * laser + 16384 * pills + brSkinBits(CHARACTER_SKINS[id].code);
      expect(field & 63).toBe(gear);
      expect((field >> 6) & 255).toBe(laser);
      expect((field >> 14) & 1).toBe(pills);
      expect(brSkinOf(field)).toBe(id);
    }
    expect(brSkinOf(undefined)).toBe("default");
  });
  it("keeps codes 0–7 where they were and carries 8–15 in bit 25, clear of the other skins' bits", () => {
    for (let code = 0; code < 8; code++) expect(brSkinBits(code)).toBe(BR_SKIN_UNIT * code);
    for (let code = 0; code < 16; code++) {
      const bits = brSkinBits(code);
      // Parachute (18–19), weapon skin (20–22) and Karambit (23–24) bits untouched.
      expect(Math.floor(bits / BR_CHUTE_UNIT) & 3).toBe(0);
      expect(brWeaponSkinOf(bits)).toBe(0);
      expect(Math.floor(bits / BR_KNIFE_SKIN_UNIT) & 3).toBe(0);
      const all = bits + BR_CHUTE_UNIT * 3 + BR_WEAPON_SKIN_UNIT * 7 + BR_KNIFE_SKIN_UNIT * 3;
      expect(
        (Math.floor(all / BR_SKIN_UNIT) & 7) + 8 * (Math.floor(all / BR_SKIN_HI_UNIT) & 1),
      ).toBe(code);
      expect(Number.isSafeInteger(all)).toBe(true);
    }
  });
});

describe("skin in Bomb Defusal", () => {
  it("belongs to the human: a bot taking the slot back is drawn in the default", () => {
    const state = createBombMatch(
      Array.from({ length: 10 }, (_, slot) => ({
        id: `bot-${slot}`,
        name: `BOT ${slot}`,
        bot: true,
      })),
      0,
    );
    assignSlot(state, 0, { id: crypto.randomUUID(), name: "Player", bot: false });
    state.players[0]!.skin = "shadow_operator";
    assignSlot(state, 0, { id: "bot-0", name: "BOT 0", bot: true });
    expect(state.players[0]!.skin).toBeUndefined();
  });
});

describe("skin files (art/blender/skins build output)", () => {
  const BASE = {
    police: "public/fps/models/police-swat.glb",
    terrorist: "public/fps/models/terrorist-fighter.glb",
  };
  for (const id of CHARACTER_SKIN_IDS) {
    const skin = CHARACTER_SKINS[id];
    if (!skin.asset) continue;
    const file = glb(`public${skin.asset}`);
    it(`${id}: one outfit per rig, on the base skeleton's bones and bind pose`, () => {
      for (const rig of ["police", "terrorist"] as const) {
        const base = glb(BASE[rig]);
        const baseJoints = new Map<string, number>();
        base.json.skins[0].joints.forEach((j: number, i: number) =>
          baseJoints.set(base.json.nodes[j].name, i),
        );
        const baseInv = base.floats(base.json.skins[0].inverseBindMatrices);
        const node = file.json.nodes.find((n: { name?: string }) => n.name === `${rig}-outfit`);
        expect(node, `${rig}-outfit`).toBeTruthy();
        const sk = file.json.skins[node.skin];
        const inv = file.floats(sk.inverseBindMatrices);
        sk.joints.forEach((j: number, i: number) => {
          const name = file.json.nodes[j].name as string;
          // The outfit's own cosmetic bones (Azrael's cloak): hung from the skeleton by the game.
          if (COSMETIC_BONE.test(name)) return;
          const b = baseJoints.get(name);
          expect(b, `${rig}: bone ${name} is not in the base skeleton`).toBeDefined();
          // The same bind pose: the inverse bind matrices' translations agree to a millimetre.
          for (const k of [12, 13, 14])
            expect(Math.abs(inv[i * 16 + k]! - baseInv[b! * 16 + k]!)).toBeLessThan(1e-3);
        });
        // At most four influences (JOINTS_0/WEIGHTS_0 only) and no extra skeleton.
        const prim = file.json.meshes[node.mesh].primitives[0];
        expect(Object.keys(prim.attributes).filter((k) => k.startsWith("JOINTS_"))).toEqual([
          "JOINTS_0",
        ]);
        expect(file.json.meshes[node.mesh].primitives).toHaveLength(1);
        // The vest's triangles last: a whole triangle count inside the index buffer. (An outfit
        // without a vest, the Woodland Ghillie, has no vestStart: character-skin-mesh.ts draws
        // all of it everywhere.)
        const count = file.json.accessors[prim.indices].count;
        const vestStart = node.extras?.vestStart;
        if (vestStart !== undefined) {
          expect(vestStart % 3).toBe(0);
          expect(vestStart).toBeGreaterThan(0);
          expect(vestStart).toBeLessThan(count);
        }
        // Geometry budget: what is drawn for the rig, the outfit and the base meshes it keeps (the
        // Police head under the launch skins' balaclavas), within 22k triangles: the stock Police
        // alone draws 19.5k. An outfit with levels of detail (skin_lods.mjs) is drawn whole only
        // up close, so its full mesh may take the legendary brief's 35k (Mad Joker, 2026-12-03:
        // "LOD0 25–35k"), or the mythic brief's 40k (The Undertaker, 2026-12-04: "LOD0 30–40k");
        // its levels are held to theirs below.
        const lods = file.json.nodes.some((n: { name?: string }) =>
          n.name?.startsWith(`${rig}-lod`),
        );
        let kept = 0;
        for (const keep of skin.keepBase[rig]) {
          const n = base.json.nodes.find(
            (x: { name?: string; mesh?: number }) => x.name?.endsWith(keep) && x.mesh !== undefined,
          );
          for (const p of base.json.meshes[n.mesh].primitives)
            kept += base.json.accessors[p.indices].count / 3;
        }
        const full = skin.rarity === "mythic" ? 40_000 : 35_000;
        expect(count / 3 + kept).toBeLessThan(lods ? full : 22_000);
      }
    });
    it(`${id}: levels of detail, if any, are light, further out each, and share the outfit's vertices`, () => {
      // No build-only attribute is left in the file (skin_lods.mjs removes "_lod", "_pose_*").
      for (const mesh of file.json.meshes)
        for (const p of mesh.primitives)
          expect(Object.keys(p.attributes).filter((k) => k.startsWith("_"))).toEqual([]);
      for (const rig of ["police", "terrorist"] as const) {
        type Node = {
          name?: string;
          mesh?: number;
          skin?: number;
          extras?: Record<string, number>;
        };
        const nodes = file.json.nodes as Node[];
        const outfit = nodes.find((n) => n.name === `${rig}-outfit`)!;
        const levels = nodes
          .filter((n) => /^\w+-lod\d+-outfit$/.test(n.name ?? "") && n.name!.startsWith(`${rig}-`))
          .sort((a, b) => a.name!.localeCompare(b.name!));
        if (!levels.length) continue;
        // The brief's budgets per level: LOD1 10–15k, LOD2 4–7k, the distant one 1.5–3k (mythic:
        // LOD1 12–18k, LOD2 5–8k, the distant one 1.5–3k).
        const budget =
          skin.rarity === "mythic"
            ? [
                [12_000, 18_000],
                [5_000, 8_000],
                [1_500, 3_000],
              ]
            : [
                [10_000, 15_000],
                [4_000, 7_000],
                [1_500, 3_000],
              ];
        expect(levels).toHaveLength(budget.length);
        const full = file.json.meshes[outfit.mesh!].primitives[0];
        let near = 0;
        levels.forEach((n, i) => {
          expect(n.name).toBe(`${rig}-lod${i + 1}-outfit`);
          const prim = file.json.meshes[n.mesh!].primitives[0];
          const tris = file.json.accessors[prim.indices].count / 3;
          expect(tris, n.name).toBeGreaterThanOrEqual(budget[i]![0]!);
          expect(tris, n.name).toBeLessThanOrEqual(budget[i]![1]!);
          // The same skin and the same vertex buffers: only the triangle list is the level's own.
          expect(n.skin).toBe(outfit.skin);
          expect(prim.attributes).toEqual(full.attributes);
          expect(prim.material).toBe(full.material);
          // Switched to further out each (character-skin-mesh.ts outfitLods drops any that is not).
          const at = n.extras?.lodDistance ?? 0;
          expect(at, n.name).toBeGreaterThan(near);
          near = at;
        });
      }
    });
    it(`${id}: one material, at most three textures, and a small download`, () => {
      expect(file.json.materials).toHaveLength(1);
      expect(file.json.images.length).toBeLessThanOrEqual(3);
      for (const im of file.json.images) expect(im.mimeType).toBe("image/webp");
      expect(file.bytes).toBeLessThan(3 * 1024 * 1024);
    });
  }
});

describe("Whiskey Rose license manifest", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/whiskey_rose.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
  };
  it("lists only files that exist, each source with its committed CC BY licence and credit", () => {
    expect(isCharacterSkinId(manifest.skin)).toBe(true);
    expect(manifest.files).toContain(`public${CHARACTER_SKINS.whiskey_rose.asset}`);
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
  });
});

describe("Mad Queen license manifest", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/mad_queen.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { title: string; url: string; license: string }[];
  };
  it("lists only files that exist, each source with its committed CC BY licence and credit", () => {
    expect(manifest.skin).toBe("mad_queen");
    expect(CHARACTER_SKINS.mad_queen.availability).toBe("released"); // on sale (owner, 2026-12-04)
    expect(manifest.files).toContain(`public${CHARACTER_SKINS.mad_queen.asset}`);
    expect(manifest.files).toContain(
      `public${CHARACTER_SKINS.mad_queen.firstPerson!.bareForearms}`,
    );
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    // Her own face: the head comes from a source no other skin uses (not Sakura Rogue's Anna face).
    expect(manifest.sources.map((s) => s.folder)).toContain("javer");
    expect(manifest.sources.map((s) => s.folder)).not.toContain("fighter"); // Mad Joker's
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
    for (const unused of manifest.evaluated_not_used) expect(unused.license).toBe("CC-BY-4.0");
  });
});

describe("The Undertaker license manifest", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/the_undertaker.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { folder: string; license: string }[];
  };
  it("lists only files that exist, each source with its committed CC BY licence and credit", () => {
    expect(manifest.skin).toBe("the_undertaker");
    expect(CHARACTER_SKINS.the_undertaker.availability).toBe("released"); // on sale (owner, 2026-12-04)
    expect(CHARACTER_SKINS.the_undertaker.rarity).toBe("mythic");
    expect(manifest.files).toContain(`public${CHARACTER_SKINS.the_undertaker.asset}`);
    expect(manifest.files).toContain(
      `public${CHARACTER_SKINS.the_undertaker.firstPerson!.bareForearms}`,
    );
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
    // Every model downloaded for him is accounted for: used (credited) or evaluated and not used.
    for (const unused of manifest.evaluated_not_used) {
      expect(unused.license).toBe("CC-BY-4.0");
      expect(
        readFileSync(`art/blender/skins/sources/${unused.folder}/license.txt`, "utf8"),
        unused.folder,
      ).toContain("CC-BY-4.0");
    }
  });
});

describe("The Champion", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/the_champion.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { title: string; url: string; license: string; why: string }[];
  };
  it("is named The Champion, legendary, and on sale", () => {
    const s = CHARACTER_SKINS.the_champion;
    expect(s.name).toBe("The Champion"); // owner, 2026-12-04: "name should only be The Champion"
    expect(s.rarity).toBe("legendary"); // owner's choice on the decision card
    expect(s.availability).toBe("released"); // on sale (owner, 2026-12-04)
    expect(s.collection).toBe("hall_of_champions");
    expect(s.keepBase).toEqual({ police: [], terrorist: [] });
  });
  it("hangs its robe skirt on eight cosmetic bones per rig, which the game swings", () => {
    const file = glb(`public${CHARACTER_SKINS.the_champion.asset}`);
    for (const rig of ["police", "terrorist"]) {
      const node = file.json.nodes.find((n: { name?: string }) => n.name === `${rig}-outfit`);
      const names = (file.json.skins[node.skin].joints as number[]).map(
        (j) => file.json.nodes[j].name as string,
      );
      const robe = names.filter((n) => n.startsWith("robe_")).sort();
      expect(robe).toEqual(["A", "B", "C", "D"].flatMap((c) => [`robe_${c}1`, `robe_${c}2`]));
      for (const n of robe) expect(COSMETIC_BONE.test(n)).toBe(true);
    }
    // Azrael's cloak and the Undertaker's coat bones still count as cosmetic; gameplay bones never do.
    expect(COSMETIC_BONE.test("cloak_M1")).toBe(true);
    expect(COSMETIC_BONE.test("coat_A1")).toBe(true);
    expect(COSMETIC_BONE.test("Hips")).toBe(false);
    expect(COSMETIC_BONE.test("robe_A")).toBe(false);
  });
  it("lists only files that exist, each used source with its committed licence and credit", () => {
    expect(manifest.skin).toBe("the_champion");
    const s = CHARACTER_SKINS.the_champion;
    for (const url of [
      s.asset!,
      s.firstPerson!.bareForearms!,
      ...Object.values(s.firstPerson!.gloveMaps!).flatMap((m) => [m.map, m.normalMap]),
    ])
      expect(manifest.files).toContain(`public${url}`);
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    // His own face (the bust's, reshaped): not Mad Joker's, though the CC4 topology is shared.
    expect(manifest.sources.map((x) => x.folder)).toContain("bust");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(["CC-BY-4.0", "CC0-1.0"]).toContain(source.license);
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain(source.license);
      expect(credits, source.title).toContain(source.url);
    }
    // Every model downloaded for it is accounted for: used, or evaluated with a reason.
    expect(manifest.sources.length - 1 + manifest.evaluated_not_used.length).toBe(23);
    for (const unused of manifest.evaluated_not_used) {
      expect(["CC-BY-4.0", "CC0-1.0"]).toContain(unused.license);
      expect(unused.why.length).toBeGreaterThan(10);
    }
  });
});

describe("Battle Bunny", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/battle_bunny.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { folder: string; url: string; license: string; why: string }[];
  };
  it("is Battle Bunny, legendary, Mascot Mayhem, and on sale", () => {
    const s = CHARACTER_SKINS.battle_bunny;
    expect(s.code).toBe(13);
    expect(s.name).toBe("Battle Bunny");
    expect(s.rarity).toBe("legendary");
    expect(s.availability).toBe("released"); // owner, 2026-12-04: "put in store for 19,00"
    expect(s.collection).toBe("mascot_mayhem");
    expect(s.keepBase).toEqual({ police: [], terrorist: [] });
  });
  it("hangs each ear on three cosmetic bones per rig, which the game swings", () => {
    const file = glb(`public${CHARACTER_SKINS.battle_bunny.asset}`);
    for (const rig of ["police", "terrorist"]) {
      const node = file.json.nodes.find((n: { name?: string }) => n.name === `${rig}-outfit`);
      const names = (file.json.skins[node.skin].joints as number[]).map(
        (j) => file.json.nodes[j].name as string,
      );
      const ears = names.filter((n) => n.startsWith("ear_")).sort();
      expect(ears).toEqual(["L", "R"].flatMap((c) => [1, 2, 3].map((i) => `ear_${c}${i}`)));
      for (const n of ears) expect(COSMETIC_BONE.test(n)).toBe(true);
    }
    expect(COSMETIC_BONE.test("ear_L")).toBe(false);
    expect(COSMETIC_BONE.test("LeftEar")).toBe(false);
  });
  it("lists only files that exist, each source with its committed licence and credit", () => {
    expect(manifest.skin).toBe("battle_bunny");
    const s = CHARACTER_SKINS.battle_bunny;
    for (const url of [
      s.asset!,
      s.firstPerson!.bareForearms!,
      ...Object.values(s.firstPerson!.gloveMaps!).flatMap((m) => [m.map, m.normalMap]),
    ])
      expect(manifest.files).toContain(`public${url}`);
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
    // Every model downloaded for it is accounted for: used (credited) or evaluated with a reason.
    for (const unused of manifest.evaluated_not_used) {
      expect(unused.license).toBe("CC-BY-4.0");
      expect(unused.why.length).toBeGreaterThan(10);
      expect(
        readFileSync(`art/blender/skins/sources/${unused.folder}/license.txt`, "utf8"),
        unused.folder,
      ).toContain(unused.url);
    }
  });
});

describe("Officer Vice", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/officer_vice.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { folder: string; url: string; license: string; why: string }[];
  };
  it("is Officer Vice, legendary, Vice City Patrol, code 14, and on sale", () => {
    const s = CHARACTER_SKINS.officer_vice;
    expect(s.code).toBe(14);
    expect(s.name).toBe("Officer Vice");
    expect(s.rarity).toBe("legendary");
    expect(s.availability).toBe("released"); // owner, 2026-12-05: "put in store for 19,99 when done"
    expect(s.collection).toBe("vice_city_patrol");
    expect(s.keepBase).toEqual({ police: [], terrorist: [] });
  });
  it("lists only files that exist, each source with its committed licence and credit", () => {
    expect(manifest.skin).toBe("officer_vice");
    const s = CHARACTER_SKINS.officer_vice;
    for (const url of [
      s.asset!,
      s.firstPerson!.bareForearms!,
      ...Object.values(s.firstPerson!.gloveMaps!).flatMap((m) => [m.map, m.normalMap]),
    ])
      expect(manifest.files).toContain(`public${url}`);
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    // Her own face: a head no other skin uses (not Sakura Rogue's Anna face, Mad Queen's javer one).
    const folders = manifest.sources.map((src) => src.folder);
    expect(folders).toContain("head");
    expect(folders).not.toContain("javer");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
    for (const unused of manifest.evaluated_not_used) {
      expect(unused.license).toBe("CC-BY-4.0");
      expect(unused.why.length).toBeGreaterThan(10);
      expect(
        readFileSync(`art/blender/skins/sources/${unused.folder}/license.txt`, "utf8"),
        unused.folder,
      ).toContain(unused.url);
    }
  });
});

describe("Blackwater Raider", () => {
  const manifest = JSON.parse(
    readFileSync("art/blender/skins/blackwater_raider.licenses.json", "utf8"),
  ) as {
    skin: string;
    files: string[];
    sources: { folder: string; title: string; author: string; url: string; license: string }[];
    evaluated_not_used: { folder: string; url: string; license: string; why: string }[];
  };
  it("is Blackwater Raider, mythic, Blackwater Corsairs, and not on sale yet", () => {
    const s = CHARACTER_SKINS.blackwater_raider;
    expect(s.code).toBe(15);
    expect(s.name).toBe("Blackwater Raider");
    expect(s.rarity).toBe("mythic");
    expect(s.availability).toBe("released"); // on sale at $19.99 (owner, 2026-12-05)
    expect(s.collection).toBe("blackwater_corsairs");
    expect(s.keepBase).toEqual({ police: [], terrorist: [] });
  });
  it("hangs the scarf's tail and the sash's tails on cosmetic bones the game swings", () => {
    const file = glb(`public${CHARACTER_SKINS.blackwater_raider.asset}`);
    for (const rig of ["police", "terrorist"]) {
      const node = file.json.nodes.find((n: { name?: string }) => n.name === `${rig}-outfit`);
      const names = (file.json.skins[node.skin].joints as number[]).map(
        (j) => file.json.nodes[j].name as string,
      );
      const cosmetic = names.filter((n) => /^(cloak|robe)_/.test(n)).sort();
      expect(cosmetic).toEqual([
        "cloak_M1",
        "cloak_M2",
        "robe_A1",
        "robe_A2",
        "robe_B1",
        "robe_B2",
      ]);
      for (const n of cosmetic) expect(COSMETIC_BONE.test(n)).toBe(true);
    }
  });
  it("lists only files that exist, each source with its committed licence and credit", () => {
    expect(manifest.skin).toBe("blackwater_raider");
    const s = CHARACTER_SKINS.blackwater_raider;
    for (const url of [
      s.asset!,
      s.firstPerson!.bareForearms!,
      ...Object.values(s.firstPerson!.gloveMaps!).flatMap((m) => [m.map, m.normalMap]),
    ])
      expect(manifest.files).toContain(`public${url}`);
    for (const file of manifest.files) expect(existsSync(file), file).toBe(true);
    const credits = readFileSync("public/fps/models/ATTRIBUTION.md", "utf8");
    for (const source of manifest.sources) {
      const license = readFileSync(
        `art/blender/skins/sources/${source.folder}/license.txt`,
        "utf8",
      );
      expect(source.license).toBe("CC-BY-4.0");
      expect(license, source.folder).toContain(source.url);
      expect(license, source.folder).toContain("CC-BY-4.0");
      expect(credits, source.title).toContain(source.url);
    }
    for (const unused of manifest.evaluated_not_used) {
      expect(unused.license).toBe("CC-BY-4.0");
      expect(unused.why.length).toBeGreaterThan(10);
      expect(
        readFileSync(`art/blender/skins/sources/${unused.folder}/license.txt`, "utf8"),
        unused.folder,
      ).toContain(unused.url);
    }
  });
});
