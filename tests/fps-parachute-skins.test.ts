import { readFileSync, statSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import {
  PARACHUTE_SKIN_IDS,
  PARACHUTE_SKINS,
  parachuteSkinFromCode,
  parseParachuteSkinId,
} from "@/lib/fps/parachute-skins";
import { BR_CHUTE_UNIT, BR_SKIN_UNIT, brChuteOf, brSkinOf } from "@/lib/fps/br/match";
import { CHARACTER_SKIN_IDS, CHARACTER_SKINS } from "@/lib/fps/character-skins";
import { signAdmission, verifyAdmission, type Admission } from "@/lib/fps/ticket";
import { chuteClaim, resolveParachuteSkin } from "@/lib/fps/skin.server";
import { createCanopySmoke, LOW_AGL } from "@/lib/fps/br/canopy-smoke";
import { createCanopy, type CanopyTemplate } from "@/lib/fps/br/canopy";

describe("parachute skin registry", () => {
  it("has unique two-bit codes, the default is 0, unknown ids fall back", () => {
    const codes = PARACHUTE_SKIN_IDS.map((id) => PARACHUTE_SKINS[id].code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c >= 0 && c < 4).toBe(true);
    expect(PARACHUTE_SKINS.default.code).toBe(0);
    for (const id of PARACHUTE_SKIN_IDS)
      expect(parachuteSkinFromCode(PARACHUTE_SKINS[id].code)).toBe(id);
    expect(parseParachuteSkinId("nope")).toBe("default");
    expect(parseParachuteSkinId(42)).toBe("default");
    expect(parseParachuteSkinId("purple_dominion")).toBe("purple_dominion");
  });
  it("is released as Violet Descent (on sale at $4.99, 20261202080000)", () => {
    expect(PARACHUTE_SKINS.purple_dominion.name).toBe("Violet Descent");
    expect(PARACHUTE_SKINS.purple_dominion.availability).toBe("released");
  });
});

describe("parachute skin in the battle royale player row", () => {
  it("rides above the character skin; every other bit reads as before", () => {
    const gear = 3 + 4 * 2 + 16 * 1;
    const laser = 128,
      pills = 1;
    for (const id of CHARACTER_SKIN_IDS)
      for (const chute of PARACHUTE_SKIN_IDS) {
        const field =
          gear +
          64 * laser +
          16384 * pills +
          BR_SKIN_UNIT * CHARACTER_SKINS[id].code +
          BR_CHUTE_UNIT * PARACHUTE_SKINS[chute].code;
        expect(field & 63).toBe(gear);
        expect((field >> 6) & 255).toBe(laser);
        expect((field >> 14) & 1).toBe(pills);
        expect(brSkinOf(field)).toBe(id);
        expect(brChuteOf(field)).toBe(chute);
      }
    expect(brChuteOf(undefined)).toBe("default");
  });
});

describe("parachute skin admission", () => {
  const secret = "a".repeat(64);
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
  it("keeps a known canopy, drops an unknown or default one without refusing the player", async () => {
    const ok = await signAdmission({ ...claims, chute: "purple_dominion" }, secret);
    expect((await verifyAdmission(ok, secret, 1000, "fps-br"))?.chute).toBe("purple_dominion");
    for (const chute of ["default", "golden_eagle"]) {
      const t = await signAdmission({ ...claims, chute } as unknown as Admission, secret);
      const v = await verifyAdmission(t, secret, 1000, "fps-br");
      expect(v).not.toBeNull();
      expect(v).not.toHaveProperty("chute");
    }
  });
  it("is resolved by the database; any failure is the default canopy", async () => {
    const db = (r: unknown) => ({
      rpc: async () => (r instanceof Error ? Promise.reject(r) : r),
    });
    expect(await resolveParachuteSkin(db({ data: "purple_dominion", error: null }), null)).toBe(
      "purple_dominion",
    );
    expect(await resolveParachuteSkin(db({ data: null, error: null }), "purple_dominion")).toBe(
      "default",
    );
    expect(await resolveParachuteSkin(db({ data: null, error: { code: "PGRST202" } }), null)).toBe(
      "default",
    );
    expect(await resolveParachuteSkin(db(new Error("timeout")), null)).toBe("default");
    expect(chuteClaim("default")).toEqual({});
    expect(chuteClaim("purple_dominion")).toEqual({ chute: "purple_dominion" });
  });
});

/**
 * canopy.ts's loader, minus the network and the images (no image decoding in Node): the GLB's
 * textures are dropped before parsing; the JSON (images, materials) is returned for checks.
 */
async function template(file: string): Promise<{ t: CanopyTemplate; json: GltfJson }> {
  const f = readFileSync(file);
  const len = f.readUInt32LE(12);
  const json = JSON.parse(f.subarray(20, 20 + len).toString("utf8")) as GltfJson;
  const bin = f.subarray(20 + len);
  const bare = structuredClone(json);
  for (const m of bare.materials ?? []) {
    delete m.pbrMetallicRoughness?.baseColorTexture;
    delete m.emissiveTexture;
  }
  delete bare.textures;
  delete bare.images;
  delete bare.samplers;
  delete bare.extensionsUsed;
  delete bare.extensionsRequired;
  let text = JSON.stringify(bare);
  while (text.length % 4) text += " ";
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + bin.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const glb = Buffer.concat([head, Buffer.from(text), bin]);
  const gltf = await new GLTFLoader().parseAsync(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
    "",
  );
  const near = new THREE.Group();
  let far: CanopyTemplate["far"] | null = null;
  for (const child of [...gltf.scene.children]) {
    if (child.name === "CanopyFar" && child instanceof THREE.Mesh)
      far = { geometry: child.geometry, material: child.material as THREE.Material };
    else near.add(child);
  }
  return { t: { near, far: far! }, json };
}
type GltfJson = {
  images?: { mimeType: string }[];
  textures?: unknown[];
  samplers?: unknown[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  materials?: {
    name?: string;
    emissiveTexture?: unknown;
    pbrMetallicRoughness?: { baseColorTexture?: unknown };
  }[];
};

describe("Violet Descent canopy (public/fps/br/models/canopy-purple_dominion.glb)", () => {
  it("is the default wing with textures: same shape budget, morphs, far stand-in, smoke nozzles", async () => {
    const file = "public/fps/br/models/canopy-purple_dominion.glb";
    expect(statSync(file).size).toBeLessThan(600 * 1024);
    const { t, json } = await template(file);
    const images = json.images ?? [];
    expect(images.length).toBeGreaterThan(0);
    expect(images.length).toBeLessThanOrEqual(2);
    for (const im of images) expect(im.mimeType).toBe("image/webp");
    // The wing and its far stand-in carry the skin's colour and glow maps.
    for (const name of ["Fabric", "FabricFar"]) {
      const m = json.materials!.find((x) => x.name === name)!;
      expect(m.pbrMetallicRoughness?.baseColorTexture).toBeDefined();
      expect(m.emissiveTexture).toBeDefined();
    }
    let tris = 0;
    const meshes: THREE.Mesh[] = [];
    t.near.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshes.push(o);
        tris += (o.geometry.index?.count ?? 0) / 3;
      }
    });
    // The default wing is 3332 triangles; the skin adds only the two smoke canisters.
    expect(tris).toBeLessThan(3332 * 1.1);
    const wing = meshes[0]!;
    expect(wing.geometry.getAttribute("uv")).toBeDefined();
    // brakeL, brakeR, flare: the same steering and flare as the default.
    expect(wing.geometry.morphAttributes.position?.length).toBe(3);
    expect(t.far.geometry.getAttribute("uv")).toBeDefined();
    const c = createCanopy(t);
    expect(c.nozzles.map((n) => n.name).sort()).toEqual(["SmokeL", "SmokeR"]);
    // The nozzles at the wingtips, under the wing, on either side.
    const [a, b] = c.nozzles.map((n) => n.position);
    expect(Math.sign(a!.x)).toBe(-Math.sign(b!.x));
    expect(Math.abs(a!.x)).toBeGreaterThan(3.5);
  });
  it("opens and flies as the default (open only fully deployed and in the air)", async () => {
    const { t } = await template("public/fps/br/models/canopy-purple_dominion.glb");
    const c = createCanopy(t);
    const pose = { deploy: 10, landed: -1, brakeL: 0, brakeR: 0, dive: 0, time: 1 };
    c.pose({ ...pose, deploy: 0.4 });
    expect(c.open).toBe(false);
    c.pose(pose);
    expect(c.open).toBe(true);
    c.pose({ ...pose, landed: 0.2 });
    expect(c.open).toBe(false);
  });
});

describe("canopy smoke", () => {
  const look = PARACHUTE_SKINS.purple_dominion.smoke!;
  const written = (fx: ReturnType<typeof createCanopySmoke>) => {
    const a = fx.mesh.geometry.getAttribute("aStart").array as Float32Array;
    let n = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i]! > -1e5) n++;
    return n;
  };
  it("lets puffs out evenly along the path, with their birth times spread over the frame", () => {
    const fx = createCanopySmoke("high", look);
    const p = new THREE.Vector3(0, 400, 0);
    fx.emit(0, p, 20, 0);
    // 16 m/s for 1 s at 60 fps
    for (let k = 1; k <= 60; k++)
      fx.emit(0, p.set(0, 400 - (5 * k) / 60, (-16 * k) / 60), 20, k / 60);
    fx.end(1);
    const n = written(fx);
    expect(n).toBeGreaterThan(45); // ~16 m / 0.3 m
    expect(n).toBeLessThan(60);
    const a = fx.mesh.geometry.getAttribute("aStart").array as Float32Array;
    const times = [] as number[];
    for (let i = 0; i < n; i++) times.push(a[i * 4 + 3]!);
    for (let i = 1; i < n; i++) expect(times[i]!).toBeGreaterThanOrEqual(times[i - 1]!);
    fx.dispose();
  });
  it("draws nothing across a gap, fewer puffs far away, and never more than its pool", () => {
    const fx = createCanopySmoke("low", look);
    const p = new THREE.Vector3();
    fx.emit(1, p.set(0, 300, 0), 20, 0);
    fx.emit(1, p.set(0, 300, -400), 20, 2); // back after 2 s: starts again, no line across
    expect(written(fx)).toBe(0);
    const near = createCanopySmoke("high", look),
      far = createCanopySmoke("high", look);
    for (let k = 0; k <= 60; k++) {
      near.emit(2, p.set(0, 300, (-16 * k) / 60), 30, k / 60);
      far.emit(2, p.set(0, 300, (-16 * k) / 60), 300, k / 60);
    }
    expect(written(far)).toBeLessThan(written(near) / 2);
    for (let k = 0; k <= 6000; k++) fx.emit(3, p.set(0, 300, -k * 0.5), 10, k / 30);
    expect(written(fx)).toBeLessThanOrEqual(900);
    for (const f of [fx, near, far]) f.dispose();
  });
  it("keeps the landing area clear", () => {
    expect(LOW_AGL).toBeGreaterThanOrEqual(20);
  });
});
