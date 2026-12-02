import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { describe, expect, it, vi } from "vitest";
import {
  KNIFE_SKINS,
  knifeSkinByIndex,
  knifeSkinIndex,
  SKIN_MODEL_FILES,
  WEAPON_SKINS,
  WEAPON_SKIN_IDS,
  isWeaponSkinId,
  skinForGun,
  skinTargetOf,
  weaponSkinByCode,
  weaponSkinCode,
} from "@/lib/fps/weapon-skins";
import { parseSkinUv, skinGeometry } from "@/lib/fps/weapon-skin-material";
import { signAdmission, verifyAdmission, type Admission } from "@/lib/fps/ticket";
import { resolveWeaponSkins, sanitizeWeaponSkins, weaponSkinClaim } from "@/lib/fps/skin.server";
import {
  BR_KNIFE_SKIN_UNIT,
  BR_SKIN_UNIT,
  BR_WEAPON_SKIN_UNIT,
  brKnifeSkinOf,
  brSkinOf,
  brWeaponSkinOf,
} from "@/lib/fps/br/match";
import { newLoadout, pickUp, dropAll } from "@/lib/fps/br/inventory";
import { lootRow } from "@/lib/fps/br/loot-world";

/** A GLB without its pictures (no image decoder in node). */
function geometryOnly(glb: Buffer): ArrayBuffer {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8")) as Record<
    string,
    unknown
  > & { materials?: Array<Record<string, unknown>> };
  delete json.images;
  delete json.textures;
  delete json.samplers;
  const strip = (o: Record<string, unknown>) => {
    for (const k of Object.keys(o)) {
      if (/Texture$/.test(k)) delete o[k];
      else if (o[k] && typeof o[k] === "object") strip(o[k] as Record<string, unknown>);
    }
  };
  for (const m of json.materials ?? []) strip(m);
  let text = JSON.stringify(json);
  while (text.length % 4) text += " ";
  const head = Buffer.alloc(20);
  const rest = glb.subarray(20 + jsonLength);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([head, Buffer.from(text, "utf8"), rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const DIR = "public/fps/models/weapon-skins";
const sidecar = (stem: string) => {
  const b = readFileSync(`${DIR}/${stem}.skinuv.bin`);
  return parseSkinUv(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

describe("weapon skin registry", () => {
  it("has unique ids and network codes; a gun's fit three bits, the knife's its own index", () => {
    const codes = WEAPON_SKIN_IDS.map((id) => WEAPON_SKINS[id].code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const id of WEAPON_SKIN_IDS) {
      const c = WEAPON_SKINS[id].code;
      expect(c).toBeGreaterThan(0);
      if (WEAPON_SKINS[id].gun !== "karambit") expect(c).toBeLessThan(8);
    }
    // The Karambit's (battle royale: 2 bits of their own, 1–3).
    for (const id of KNIFE_SKINS) {
      expect(WEAPON_SKINS[id].gun).toBe("karambit");
      expect(knifeSkinByIndex(knifeSkinIndex(id))).toBe(id);
      expect(knifeSkinIndex(id)).toBeLessThan(4);
    }
    expect(WEAPON_SKIN_IDS.filter((id) => WEAPON_SKINS[id].gun === "karambit")).toEqual([
      ...KNIFE_SKINS,
    ]);
    expect(knifeSkinByIndex(0)).toBeNull();
    expect(weaponSkinByCode(0)).toBeNull();
    expect(weaponSkinByCode(11)).toBeNull();
    for (const id of WEAPON_SKIN_IDS) {
      expect(WEAPON_SKINS[id].id).toBe(id);
      expect(weaponSkinByCode(weaponSkinCode(id))?.id).toBe(id);
    }
  });

  it("knows which gun a model file is (the Hunting Rifle too: Astral Gilt, 2026-12-02)", () => {
    expect(skinTargetOf("/fps/models/awp-terrorist.glb")).toEqual({ gun: "awp", world: false });
    expect(skinTargetOf("/fps/models/m4a1-world.glb")).toEqual({ gun: "m4", world: true });
    expect(skinTargetOf("/fps/models/hunting-police.glb")).toEqual({
      gun: "hunting",
      world: false,
    });
    expect(skinTargetOf("/fps/models/hunting-world.glb")).toEqual({ gun: "hunting", world: true });
    expect(skinTargetOf("/fps/models/karambit.glb")).toEqual({ gun: "karambit", world: false });
    expect(skinTargetOf("/fps/models/grenade.glb")).toBeNull();
  });

  it("only gives a gun a skin made for it", () => {
    expect(skinForGun({ ak47: "ak47_rainbow_overdrive" }, "ak47")).toBe("ak47_rainbow_overdrive");
    // A skin filed under the wrong gun is ignored.
    expect(skinForGun({ m4: "ak47_rainbow_overdrive" as never }, "m4")).toBeNull();
    expect(skinForGun(undefined, "ak47")).toBeNull();
    expect(skinForGun({ ak47: "ak47_rainbow_overdrive" }, "awp")).toBeNull();
    expect(isWeaponSkinId("m4_galaxy_rift")).toBe(true);
    expect(isWeaponSkinId("galaxy")).toBe(false);
  });

  it("ships every texture of every tier, and nothing duplicates a gun model", () => {
    for (const id of WEAPON_SKIN_IDS)
      for (const tier of ["high", "medium", "low", "world"])
        for (const map of ["color", "nrm", "mask"])
          expect(existsSync(`${DIR}/${WEAPON_SKINS[id].textures}-${tier}-${map}.webp`)).toBe(true);
    expect(existsSync(`${DIR}/stars.webp`)).toBe(true);
    // Skins reuse the guns' own models: no GLB in the skin folder.
    expect(readdirSync(DIR).filter((f) => f.endsWith(".glb"))).toEqual([]);
  });
});

describe("weapon skin UV sidecars", () => {
  it("fit the shipped gun models mesh by mesh (same names, same vertex counts)", async () => {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // Every model file of a skinnable gun: both arm rigs share the first-person sidecar.
    const models = readdirSync("public/fps/models")
      .filter((f) => f.endsWith(".glb"))
      .map((f) => ({ file: f.replace(/\.glb$/, ""), target: skinTargetOf(f) }))
      .filter((m) => m.target);
    expect(models.length).toBeGreaterThanOrEqual(16);
    for (const { file: model, target } of models) {
      const stem = SKIN_MODEL_FILES[target!.gun][target!.world ? "world" : "firstPerson"];
      {
        const uvs = sidecar(stem);
        const gltf = await loader.parseAsync(
          geometryOnly(readFileSync(`public/fps/models/${model}.glb`)),
          "",
        );
        let matched = 0;
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const entry = mesh.isMesh ? uvs.get(mesh.name) : undefined;
          if (!entry) return;
          matched++;
          const g = skinGeometry(mesh.geometry, entry, stem);
          expect(g, `${model} ${mesh.name}`).not.toBeNull();
          // Shared buffers: the skin adds uv2 and nothing else is copied (indexed meshes).
          if (!entry.corner)
            expect(g!.getAttribute("position")).toBe(mesh.geometry.getAttribute("position"));
          expect(g!.getAttribute("uv2").count).toBe(g!.getAttribute("position").count);
        });
        expect(matched, model).toBe(uvs.size);
      }
    }
  });

  it("keep every UV inside the atlas", () => {
    for (const files of Object.values(SKIN_MODEL_FILES))
      for (const stem of Object.values(files))
        for (const [, entry] of sidecar(stem)) {
          expect(entry.uv.length % 2).toBe(0);
          expect(entry.uv.length).toBeGreaterThan(0);
        }
  });

  it("rejects a file that is not a skin UV file", () => {
    expect(() =>
      parseSkinUv(new Uint8Array([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0]).buffer),
    ).toThrow();
  });
});

describe("weapon skin ownership (server)", () => {
  const rpc = (data: unknown, error: unknown = null) => ({
    rpc: vi.fn(async () => ({ data, error })),
  });

  it("signs only known skins on their own gun", async () => {
    const db = rpc({ ak47: "ak47_rainbow_overdrive", m4: "ak47_rainbow_overdrive", awp: "x" });
    expect(await resolveWeaponSkins(db, ["ak47_rainbow_overdrive", "nonsense"])).toEqual({
      ak47: "ak47_rainbow_overdrive",
    });
    expect(db.rpc).toHaveBeenCalledWith("fps_weapon_skins", {
      p_requested: ["ak47_rainbow_overdrive"],
    });
  });

  it("is no skins on any failure (a cosmetic never stops a player joining)", async () => {
    expect(await resolveWeaponSkins(rpc(null, { message: "missing" }), [])).toEqual({});
    expect(await resolveWeaponSkins({ rpc: () => Promise.reject(new Error("down")) }, [])).toEqual(
      {},
    );
    expect(sanitizeWeaponSkins("x")).toEqual({});
    expect(weaponSkinClaim({})).toEqual({});
  });

  it("survives the ticket; unknown or mismatched skins are dropped, not the player", async () => {
    const secret = "x".repeat(40);
    const now = Date.now();
    const base: Admission = {
      v: 2,
      aud: "fps-br",
      matchId: crypto.randomUUID(),
      sub: crypto.randomUUID(),
      role: "player",
      nonce: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      authExpiresAt: now + 3_600_000,
      exp: now + 60_000,
    };
    const ok = await verifyAdmission(
      await signAdmission({ ...base, wskins: { m4: "m4_galaxy_rift" } }, secret),
      secret,
      now,
      "fps-br",
    );
    expect(ok?.wskins).toEqual({ m4: "m4_galaxy_rift" });
    const odd = await verifyAdmission(
      await signAdmission(
        { ...base, wskins: { ak47: "m4_galaxy_rift", m4: "newer_skin" } as never },
        secret,
      ),
      secret,
      now,
      "fps-br",
    );
    expect(odd).not.toBeNull();
    expect(odd?.wskins).toBeUndefined();
  });
});

describe("weapon skins in the battle royale", () => {
  it("stay with the gun through a drop and someone else's pickup", () => {
    const a = newLoadout();
    pickUp(a, { item: "ak47", qty: 1, mag: 30, skin: 1 });
    expect(a.guns[0]?.skin).toBe(1);
    const dropped = dropAll(a).find((l) => l.item === "ak47")!;
    expect(dropped.skin).toBe(1);
    // On the wire, at the end of the loot row.
    expect(lootRow({ ...dropped, id: 5, x: 0, y: 0, z: 0 }).at(-1)).toBe(1);
    const b = newLoadout();
    pickUp(b, dropped, () => 2);
    expect(b.guns[0]?.skin).toBe(1);
  });

  it("a gun without a skin takes the picker's own skin for that gun; a skin for another gun never sticks", () => {
    const own = (gun: string) => (gun === "m4" ? weaponSkinCode("m4_galaxy_rift") : 0);
    const l = newLoadout();
    pickUp(l, { item: "m4", qty: 1, mag: 30 }, own);
    expect(l.guns[0]?.skin).toBe(weaponSkinCode("m4_galaxy_rift"));
    const k = newLoadout();
    // An AK carrying the M4's skin code (a forged or stale row) is the standard finish.
    pickUp(k, { item: "ak47", qty: 1, mag: 30, skin: weaponSkinCode("m4_galaxy_rift") });
    expect(k.guns[0]?.skin).toBeUndefined();
  });

  it("rides in its own bits of the player row's gear field, apart from the character skin", () => {
    for (const charCode of [0, 3, 7])
      for (const gunCode of [0, 1, 2, 7]) {
        const gear =
          63 + 64 * 100 + 16384 + BR_SKIN_UNIT * charCode + BR_WEAPON_SKIN_UNIT * gunCode;
        expect(brWeaponSkinOf(gear)).toBe(gunCode);
        // (An older client reads only bits 15-17 for the character skin: unchanged.)
        expect(Math.floor(gear / BR_SKIN_UNIT) & 7).toBe(charCode);
        expect(brSkinOf(gear)).toBe(brSkinOf(BR_SKIN_UNIT * charCode));
      }
  });
});

describe("Karambit skins in the battle royale row (2026-12-02)", () => {
  it("carry the knife's skin in bits 23–24 beside the other gear bits", () => {
    const gear = 21 + 2 * BR_SKIN_UNIT + 3 * BR_WEAPON_SKIN_UNIT + 2 * BR_KNIFE_SKIN_UNIT;
    expect(brKnifeSkinOf(gear)).toBe("karambit_galaxy_emerald");
    expect(brWeaponSkinOf(gear)).toBe(3);
    expect(brSkinOf(gear)).toBe(brSkinOf(2 * BR_SKIN_UNIT));
    expect(brKnifeSkinOf(21)).toBeNull();
    // Still an exact integer in any number type the row goes through.
    expect(Number.isSafeInteger(gear + 3 * BR_KNIFE_SKIN_UNIT)).toBe(true);
  });
});
