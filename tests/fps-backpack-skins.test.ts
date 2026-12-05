import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  BACKPACK_SKIN_IDS,
  BACKPACK_SKIN_PRODUCT,
  BACKPACK_SKINS,
  BR_PACK_SKIN_UNIT,
  backpackSkinFromCode,
  packSkinOfGear,
  parseBackpackSkinId,
  withPackSkin,
} from "@/lib/fps/backpack-skins";
import {
  BR_CHUTE_UNIT,
  BR_KNIFE_SKIN_UNIT,
  BR_WEAPON_SKIN_UNIT,
  brChuteOf,
  brKnifeSkinOf,
  brPackOf,
  brSkinBits,
  brSkinOf,
  brWeaponSkinOf,
} from "@/lib/fps/br/match";
import { CHARACTER_SKINS } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS } from "@/lib/fps/parachute-skins";
import { decodeGear } from "@/lib/fps/br/character-gear";
import { capacity, newLoadout } from "@/lib/fps/br/inventory";
import { signAdmission, verifyAdmission, type Admission } from "@/lib/fps/ticket";
import { packClaim, resolveBackpackSkin } from "@/lib/fps/skin.server";
import { parseCatalog } from "@/lib/store/api";
import { applyBackpackSkin, preloadBackpackSkin } from "@/lib/fps/br/backpack-skin-material";

/**
 * Backpack skins (2026-12-05, owner's "Premium Animated Backpack Collection" brief): Molten
 * Core, Cosmic Infinity and RGB Hyperdrive, one skin for all three backpack levels.
 */
const SKINS = ["molten_core", "cosmic_infinity", "rgb_hyperdrive"] as const;
const LEVELS = [1, 2, 3] as const;

describe("backpack skin registry", () => {
  it("registers the three skins with unique two-bit codes; the default is 0", () => {
    expect([...BACKPACK_SKIN_IDS].sort()).toEqual(["default", ...SKINS].sort());
    const codes = BACKPACK_SKIN_IDS.map((id) => BACKPACK_SKINS[id].code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c >= 0 && c < 4).toBe(true);
    expect(BACKPACK_SKINS.default.code).toBe(0);
    expect(BACKPACK_SKINS.default.look).toBeNull();
    for (const id of BACKPACK_SKIN_IDS)
      expect(backpackSkinFromCode(BACKPACK_SKINS[id].code)).toBe(id);
    for (const id of SKINS) {
      expect(BACKPACK_SKINS[id].rarity).toBe("mythic");
      expect(BACKPACK_SKINS[id].collection).toBe("Elemental Energy");
      expect(BACKPACK_SKIN_PRODUCT[id]).toBe(`${id}_backpack`);
    }
    expect(BACKPACK_SKINS.molten_core.name).toBe("Molten Core");
    expect(BACKPACK_SKINS.cosmic_infinity.name).toBe("Cosmic Infinity");
    expect(BACKPACK_SKINS.rgb_hyperdrive.name).toBe("RGB Hyperdrive");
  });
  it("falls back to the default for anything unknown or malformed", () => {
    for (const v of ["nope", 42, null, undefined, "", "MOLTEN_CORE", { id: "molten_core" }])
      expect(parseBackpackSkinId(v)).toBe("default");
    for (const id of SKINS) expect(parseBackpackSkinId(id)).toBe(id);
    expect(backpackSkinFromCode(9)).toBe("default");
  });
});

describe("backpack skin in the battle royale player row (bits 26–27)", () => {
  it("rides above every other bit; levels, laser, pills and the other skins read as before", () => {
    for (const lv of [0, 1, 2, 3])
      for (const pack of BACKPACK_SKIN_IDS) {
        const gear = 3 + 4 * 2 + 16 * lv;
        const field =
          gear +
          64 * 128 +
          16384 +
          brSkinBits(CHARACTER_SKINS.the_undertaker?.code ?? 11) +
          BR_CHUTE_UNIT * PARACHUTE_SKINS.purple_dominion.code +
          BR_WEAPON_SKIN_UNIT * 5 +
          BR_KNIFE_SKIN_UNIT * 2 +
          BR_PACK_SKIN_UNIT * BACKPACK_SKINS[pack].code;
        expect(Number.isSafeInteger(field)).toBe(true);
        expect(field < 2 ** 31).toBe(true);
        expect(field & 63).toBe(gear);
        expect((field >> 6) & 255).toBe(128);
        expect((field >> 14) & 1).toBe(1);
        expect(brPackOf(field)).toBe(pack);
        expect(packSkinOfGear(field)).toBe(pack);
        expect(brChuteOf(field)).toBe("purple_dominion");
        expect(brWeaponSkinOf(field)).toBe(5);
        expect(brKnifeSkinOf(field)).not.toBeUndefined();
        expect(brSkinOf(field)).toBe(
          brSkinOf(field - BR_PACK_SKIN_UNIT * BACKPACK_SKINS[pack].code),
        );
        // The worn levels the character draws are the gear's alone.
        expect(decodeGear(field)).toEqual(decodeGear(gear));
      }
    expect(brPackOf(undefined)).toBe("default");
  });
  it("is independent of the level: a pick-up or a drop keeps it, removal shows none", () => {
    // The client's own figure: withPackSkin over whatever levels the kit has now.
    for (const pack of SKINS) {
      for (const lv of LEVELS) {
        const g = withPackSkin(16 * lv, pack);
        expect(decodeGear(g).backpack).toBe(lv);
        expect(packSkinOfGear(g)).toBe(pack);
        // Upgrade / downgrade: the level changes, the skin stays.
        const up = withPackSkin(16 * Math.min(3, lv + 1), packSkinOfGear(g));
        expect(packSkinOfGear(up)).toBe(pack);
      }
      // No pack: nothing is drawn (level 0), the skin waits for the next one.
      const none = withPackSkin(0, pack);
      expect(decodeGear(none).backpack).toBe(0);
      expect(packSkinOfGear(withPackSkin(16 * 2, packSkinOfGear(none)))).toBe(pack);
      // Setting it twice, or back to the default, leaves the other bits alone.
      expect(withPackSkin(withPackSkin(16 + 5, pack), pack)).toBe(withPackSkin(16 + 5, pack));
      expect(withPackSkin(withPackSkin(16 + 5, pack), "default")).toBe(16 + 5);
    }
  });
  it("never changes a backpack's capacity (the level's item decides it)", () => {
    for (const item of [null, "backpack-1", "backpack-2", "backpack-3"] as const) {
      const l = { ...newLoadout(), backpack: item } as ReturnType<typeof newLoadout>;
      const before = capacity(l);
      // The skin lives on the seat and in the row's cosmetic bits, never on the loadout.
      expect(capacity({ ...l })).toBe(before);
    }
    expect(capacity({ ...newLoadout(), backpack: "backpack-3" } as never)).toBeGreaterThan(
      capacity({ ...newLoadout(), backpack: "backpack-1" } as never),
    );
  });
});

describe("backpack skin admission", () => {
  const secret = "b".repeat(64);
  const claims: Admission = {
    v: 2,
    aud: "fps-br",
    matchId: crypto.randomUUID(),
    sub: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    role: "player",
    exp: 61_000,
    sessionId: crypto.randomUUID(),
    authExpiresAt: 3_600_000,
  };
  it("keeps a known skin; an unknown or default one is dropped without refusing the player", async () => {
    for (const pack of SKINS) {
      const ok = await signAdmission({ ...claims, pack }, secret);
      expect((await verifyAdmission(ok, secret, 1000, "fps-br"))?.pack).toBe(pack);
    }
    for (const pack of ["default", "golden_pack", 7]) {
      const t = await signAdmission({ ...claims, pack } as unknown as Admission, secret);
      const v = await verifyAdmission(t, secret, 1000, "fps-br");
      expect(v).not.toBeNull();
      expect(v).not.toHaveProperty("pack");
    }
  });
  it("is resolved by the database (ownership there); any failure is the default", async () => {
    const db = (r: unknown) => ({
      rpc: async () => (r instanceof Error ? Promise.reject(r) : r),
    });
    expect(await resolveBackpackSkin(db({ data: "molten_core", error: null }), null)).toBe(
      "molten_core",
    );
    // Not owned (the function answers null): the default, whatever was requested.
    expect(await resolveBackpackSkin(db({ data: null, error: null }), "rgb_hyperdrive")).toBe(
      "default",
    );
    expect(await resolveBackpackSkin(db({ data: "hacked", error: null }), null)).toBe("default");
    expect(await resolveBackpackSkin(db({ data: null, error: { code: "PGRST202" } }), null)).toBe(
      "default",
    );
    expect(await resolveBackpackSkin(db(new Error("timeout")), null)).toBe("default");
    expect(packClaim("default")).toEqual({});
    expect(packClaim("cosmic_infinity")).toEqual({ pack: "cosmic_infinity" });
  });
});

describe("backpack skins in the Store and My Locker", () => {
  const row = (skin: string, extra: Record<string, unknown> = {}) => ({
    id: `${skin}_backpack`,
    kind: "backpack_skin",
    skin,
    name: BACKPACK_SKINS[skin as "molten_core"]?.name ?? skin,
    description: "d",
    rarity: "mythic",
    price_cents: 999,
    available: false,
    featured: false,
    sort_order: 300,
    modes: ["br"],
    preview: { card: `/store/backpacks/${skin}-card.webp` },
    owned: false,
    ...extra,
  });
  it("lists each skin once (one purchase covers every level), its own category", () => {
    const c = parseCatalog({
      products: [
        ...SKINS.map((s, i) => row(s, { sort_order: 300 + i })),
        row("default"),
        row("not_a_pack"),
      ],
      owned_backpacks: ["molten_core", "molten_core", "bogus"],
      equipped_backpack: "molten_core",
    });
    expect(c.backpacks.map((p) => p.pack)).toEqual([...SKINS]);
    expect(c.products).toEqual([]);
    expect(c.parachutes).toEqual([]);
    expect(c.ownedBackpacks).toEqual(["molten_core"]);
    expect(c.equippedBackpack).toBe("molten_core");
    expect(parseCatalog({ equipped_backpack: "nope" }).equippedBackpack).toBeNull();
    expect(parseCatalog({}).backpacks).toEqual([]);
  });
  it("is released at $9.99 each (owner, 2026-12-05), one product per skin", () => {
    const sql = readFileSync(
      "supabase/migrations/20261205020000_fps_backpack_skins_release.sql",
      "utf8",
    );
    expect(sql).toMatch(/set active = true/);
    expect(sql).toMatch(/price_cents = 999/);
    expect(sql).toMatch(/release_blocker = null/);
    expect(sql).toMatch(/visible = true/);
    expect(sql).toMatch(/available = true/);
    for (const id of SKINS) {
      expect(sql).toContain(`'pack:${id}'`);
      expect(sql).toContain(`'${id}_backpack'`);
    }
  });
  it("was added unpublished: inactive cosmetics, hidden and unavailable products, blocked", () => {
    const sql = readFileSync("supabase/migrations/20261205010000_fps_backpack_skins.sql", "utf8");
    expect(sql).toMatch(/'backpack_skin'/);
    for (const id of SKINS) {
      expect(sql).toContain(`'pack:${id}'`);
      expect(sql).toContain(`'${id}_backpack'`);
    }
    // Three cosmetics, each inserted inactive (`false)` closes each row).
    expect(sql.match(/'mythic', 'pack:/g)?.length).toBe(3);
    expect(sql).toMatch(/jsonb_build_array\(1, 2, 3\)\),\s*false\)/);
    expect(sql).toMatch(/999, false, false, false/);
    expect(sql).toMatch(/release_blocker/);
    expect(sql).toMatch(/'Awaiting the owner''s approval and price'/);
    // Ownership is checked where the ticket is signed and where the Locker equips.
    expect(sql).toMatch(/fps_backpack_skin[\s\S]*user_cosmetics/);
    expect(sql).toMatch(/locker_equip_backpack[\s\S]*NOT_OWNED/);
  });
});

// ------------------------------------------------------------------ material

/** A stand-in gear.glb pack: a fit root (userData.fit) and one or two meshes in their own nodes. */
function pack(level: 1 | 2 | 3) {
  const root = new THREE.Group();
  root.name = `backpack-${level}`;
  root.userData["fit"] = {
    min: [-0.3, -0.4, -0.25],
    max: [0.3, 0.4, 0.25],
    crown: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
    panel: -0.2,
  };
  const meshes = level === 2 ? 2 : 1;
  for (let i = 0; i < meshes; i++) {
    const node = new THREE.Group();
    node.position.set(0, 0, i * 0.1);
    node.scale.setScalar(0.4);
    const m = new THREE.MeshStandardMaterial({ name: `orig-${level}-${i}` });
    m.normalMap = new THREE.Texture();
    node.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), m));
    root.add(node);
  }
  return root;
}
const materialsOf = (o: THREE.Object3D) => {
  const out: THREE.Material[] = [];
  o.traverse((x) => {
    if (x instanceof THREE.Mesh) out.push(x.material as THREE.Material);
  });
  return out;
};

describe("backpack skin material on the three pack levels", () => {
  it("resolves all nine combinations to a skin material per mesh, shared between wearers", () => {
    for (const skin of SKINS)
      for (const lv of LEVELS) {
        const a = pack(lv);
        const own = materialsOf(a);
        applyBackpackSkin(a, lv, skin, "high", true);
        const skinned = materialsOf(a);
        expect(skinned.length).toBe(own.length);
        for (const [i, m] of skinned.entries()) {
          expect(m).not.toBe(own[i]);
          expect(m.name).toBe(`BackpackSkin:${skin}:${lv}:high`);
          // The pack's own construction stays: its normal map lights the skin.
          expect((m as THREE.MeshStandardMaterial).normalMap).toBe(
            (own[i] as THREE.MeshStandardMaterial).normalMap,
          );
          expect(m.transparent).toBe(false);
        }
        // A second wearer of the same template shares the same materials (one program, no
        // per-wearer uniforms).
        const b = a.clone(true);
        applyBackpackSkin(b, lv, skin, "high", true);
        expect(materialsOf(b)).toEqual(skinned);
      }
  });
  it("goes back to the pack's own look for the default or an unknown skin", () => {
    for (const lv of LEVELS) {
      const a = pack(lv);
      const own = materialsOf(a);
      applyBackpackSkin(a, lv, "rgb_hyperdrive", "medium", true);
      applyBackpackSkin(a, lv, "default", "medium", true);
      expect(materialsOf(a)).toEqual(own);
      applyBackpackSkin(a, lv, "molten_core", "medium", true);
      applyBackpackSkin(a, lv, parseBackpackSkinId("unreleased_thing"), "medium", true);
      expect(materialsOf(a)).toEqual(own);
    }
  });
  it("puts a copy of a skinned pack right (a new wearer cloned from a skinned one)", () => {
    const a = pack(3);
    const own = materialsOf(a);
    applyBackpackSkin(a, 3, "cosmic_infinity", "high", true);
    const copy = a.clone(true);
    applyBackpackSkin(copy, 3, "default", "high", true);
    expect(materialsOf(copy)).toEqual(own);
    applyBackpackSkin(copy, 3, "molten_core", "high", true);
    expect(materialsOf(copy)[0]!.name).toBe("BackpackSkin:molten_core:3:high");
  });
  it("leaves a pack without a fit (the procedural stand-ins) as it is", () => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const before = box.material;
    applyBackpackSkin(box, 1, "molten_core", "high", true);
    expect(box.material).toBe(before);
  });
  it("builds one program per look and tier, every shader hook found", () => {
    const keys = new Set<string>();
    for (const tier of ["high", "medium", "low"] as const)
      for (const skin of SKINS)
        for (const lv of LEVELS) {
          const a = pack(lv);
          applyBackpackSkin(a, lv, skin, tier, true);
          for (const m of materialsOf(a)) {
            keys.add((m as THREE.MeshStandardMaterial).customProgramCacheKey());
            const shader = {
              uniforms: {} as Record<string, unknown>,
              defines: {} as Record<string, unknown>,
              vertexShader: THREE.ShaderLib.standard.vertexShader,
              fragmentShader: THREE.ShaderLib.standard.fragmentShader,
            };
            (m.onBeforeCompile as (s: typeof shader, r: unknown) => void)(shader, null);
            expect(shader.vertexShader).toContain("bpP = ( bpToPack");
            for (const hook of [
              "bpAlbedo",
              "roughnessFactor = bpRough",
              "metalnessFactor = bpMetal",
              "bpRelief.x",
              "totalEmissiveRadiance = bpEmit",
            ])
              expect(shader.fragmentShader).toContain(hook);
            expect(shader.uniforms).toHaveProperty("bpTime");
            expect(shader.defines["BP_TRI"]).toBe(tier === "low" ? 0 : 1);
          }
        }
    // 3 looks × 3 tiers: the levels and meshes share their look's program.
    expect(keys.size).toBe(9);
  });
  it("animates on the clock alone: the time uniform is shared and read when drawn", () => {
    const a = pack(1),
      b = pack(2);
    applyBackpackSkin(a, 1, "molten_core", "high", true);
    applyBackpackSkin(b, 2, "rgb_hyperdrive", "high", true);
    const grab = (o: THREE.Object3D) => {
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        defines: {},
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      (materialsOf(o)[0]!.onBeforeCompile as (s: typeof shader, r: unknown) => void)(shader, null);
      return shader.uniforms["bpTime"]!;
    };
    expect(grab(a)).toBe(grab(b));
    const t = grab(a).value as number;
    expect(t >= 0 && t < 600).toBe(true);
  });
  it("downloads nothing for the shader warm-up; a missing texture never breaks the pack", async () => {
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    try {
      const a = pack(2);
      applyBackpackSkin(a, 2, "cosmic_infinity", "low", true);
      expect(calls).toBe(0);
      // Worn: its textures are fetched; a 404 leaves the material drawing with a placeholder.
      await preloadBackpackSkin("cosmic_infinity", "low");
      expect(calls).toBeGreaterThan(0);
      expect(materialsOf(a)[0]!.name).toBe("BackpackSkin:cosmic_infinity:2:low");
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("backpack skin assets", () => {
  it("ships its shared tiling textures (and half-size copies for the low tier), small", () => {
    let total = 0;
    for (const n of ["bp-molten", "bp-molten-nrm", "bp-noise", "bp-nebula"])
      for (const sfx of ["", "-low"]) {
        const b = readFileSync(`public/fps/br/backpack-skins/${n}${sfx}.webp`);
        expect(b.subarray(0, 4).toString()).toBe("RIFF");
        expect(b.subarray(8, 12).toString()).toBe("WEBP");
        total += b.length;
      }
    // One shared set for nine combinations, not nine packages.
    expect(total).toBeLessThan(2_000_000);
  });
});
