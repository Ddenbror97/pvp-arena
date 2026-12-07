import * as THREE from "three";
import { LOG_BIAS } from "@/lib/fps/br/depth-bias";
import { describe, expect, it } from "vitest";
import { DROP } from "@/lib/fps/br/drop";
import {
  createWater,
  SHORE_FOAM_FULL_M,
  SHORE_FOAM_GONE_M,
  SHORE_SOFT_M,
} from "@/lib/fps/br/water";
import { LAKE_MASK_MIN, lakeMaskMin, WALLED_WATER } from "@/lib/fps/br/water-cuts";
import type { WorldMeta } from "@/lib/fps/br/world";

/**
 * The water's look (owner, 2026-11-12: sun glitter, shore foam, clear turquoise shallows with
 * caustics, the same on sea, rivers and lakes) within its budget: one opaque draw call, no
 * extra texture or pass, the ground's height read once per pixel.
 */
const meta = {
  waterBodies: [{ id: "lake-1", level: 12, bounds: [0, 0, 100, 100] }],
} as unknown as WorldMeta;
const ground = { texture: new THREE.Texture(), spacing: 3.90625, grid: 2560, offset: 100 };

function compiled() {
  const water = createWater(meta, new THREE.Texture(), ground);
  const meshes: THREE.Mesh[] = [];
  water.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const material = meshes[0]!.material as THREE.MeshStandardMaterial;
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  };
  material.onBeforeCompile(shader as never, null as never);
  return { meshes, material, shader };
}

describe("battle royale water", () => {
  it("stays one opaque draw call for the sea and every lake", () => {
    const { meshes, material } = compiled();
    expect(meshes).toHaveLength(1);
    expect(material.transparent).toBe(false);
    expect(meshes[0]!.castShadow).toBe(false);
    // The sea's cells and the lake's, in one geometry (tests/br-water-far.test.ts).
    expect(meshes[0]!.geometry.getIndex()!.count).toBeGreaterThan(12);
  });

  it("adds glitter, foam and caustics without a texture or a second height read", () => {
    const { shader, material } = compiled();
    const f = shader.fragmentShader;
    // Every hook took (a three.js upgrade that renames a chunk would drop one silently).
    for (const mark of ["path of glitter", "laps in and out", "caustics", "wTrue = vWaterY"])
      expect(f, mark).toContain(mark);
    expect(shader.uniforms["uSunDir"]).toBeDefined();
    // Only the two maps it always had (the lakes' mask and the ground's height): the sky it
    // mirrors is sun.ts's function of a direction, colours and a clock.
    expect(Object.keys(shader.uniforms).sort()).toEqual(
      [
        "uCoverB",
        "uGround",
        "uHaze",
        "uSkyTime",
        "uSunDir",
        "uSunGlow",
        "uTime",
        "uUpper",
        "uWarmHaze",
        "uZenith",
      ].sort(),
    );
    expect(f.match(/sampler2D|usampler2D/g)!.length).toBeLessThanOrEqual(
      THREE.ShaderLib.physical.fragmentShader.match(/sampler2D/g)!.length + 3,
    );
    // It mirrors the sky in each wave's own direction, the sun by the waves' slopes, and the
    // waves are travelling trains worked out from sines.
    for (const mark of ["brSky(mirror)", "halfV", "wTrain(wp"]) expect(f, mark).toContain(mark);
    // The ground's height (four texel fetches) is read once per pixel.
    expect(f.match(/= vWaterY - groundAt\(uv\)/g)).toHaveLength(1);
    // The costly parts sit behind branches only the pixels that show them take.
    expect(f).toMatch(/if \(lobe > 0\.004\)/);
    expect(f).toMatch(/if \(see > 0\.0\)/);
    expect(f).toMatch(/if \(shoreDepth < 1\.1 && shoreNear > 0\.0 && vStill < 0\.5\)/);
    // (With the shore's depth bias for logarithmic depth: depth-bias.ts.)
    expect(material.customProgramCacheKey()).toBe(`br-water-v12-depth|log-bias-${LOG_BIAS.water}`);
  });

  it("keeps each lake from its own weight of the land cover: walled water from a lower one", () => {
    // Blackwater's moat reaches its walls at its diagonal corners (water-cuts.ts WALLED_WATER):
    // the swim test and the drawn water read the same weight, per lake.
    expect(lakeMaskMin("lake-1")).toBe(LAKE_MASK_MIN);
    expect(lakeMaskMin("blackwater-moat")).toBe(WALLED_WATER["blackwater-moat"]);
    expect(lakeMaskMin("blackwater-moat")).toBeLessThan(LAKE_MASK_MIN);
    const both = {
      waterBodies: [
        { id: "lake-1", level: 12, bounds: [0, 0, 100, 100] },
        { id: "blackwater-moat", level: 82, bounds: [200, 0, 300, 100] },
      ],
    } as unknown as WorldMeta;
    const water = createWater(both, new THREE.Texture(), ground);
    let mesh: THREE.Mesh | null = null;
    water.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    const g = mesh!.geometry;
    const at = g.getAttribute("position"),
      min = g.getAttribute("aMaskMin");
    const seen = new Map<number, Set<number>>();
    for (let i = 0; i < at.count; i++) {
      const y = at.getY(i);
      if (!seen.has(y)) seen.set(y, new Set());
      seen.get(y)!.add(+min.getX(i).toFixed(3));
    }
    // The sea (y 0) and lake-1 (12) from the lakes' weight, the moat (82) from its own.
    expect([...seen.get(12)!]).toEqual([+LAKE_MASK_MIN.toFixed(3)]);
    expect([...seen.get(82)!]).toEqual([+WALLED_WATER["blackwater-moat"]!.toFixed(3)]);
    const { shader } = compiled();
    expect(shader.fragmentShader).toContain(
      "textureLod(uCoverB, vMapUv, 0.0).a < vMaskMin) discard;",
    );
    expect(shader.vertexShader).toContain("vMaskMin = aMaskMin;");
  });

  // Owner, 2026-11-13: "in the parachute ... the edges of the water rivers is too white, looks
  // like white lines". The bank's foam and pale wash are a pixel or two wide from the air, so
  // they are drawn near the camera only: full on foot, gone long before the drop's height.
  it("draws the bank's foam and wash near the camera only", () => {
    const f = compiled().shader.fragmentShader;
    expect(f).toContain(
      `float shoreNear = 1.0 - smoothstep(${SHORE_FOAM_FULL_M.toFixed(1)}, ${SHORE_FOAM_GONE_M.toFixed(1)}, wDist);`,
    );
    expect(f).toMatch(/foam \* shoreNear/);
    expect(SHORE_FOAM_FULL_M).toBeGreaterThanOrEqual(30);
    expect(SHORE_FOAM_GONE_M).toBeLessThanOrEqual(200);
    // The drop starts at the plane's 800 m, under the canopy all the way down.
    expect(SHORE_FOAM_GONE_M).toBeLessThan(DROP.planeAltitude / 4);
  });

  // Owner, 2026-11-22: "in diffrent positions in the scope the rivers and waters flicker the
  // edges". A partial alpha at the edge becomes a sample dither on a real GPU; far off, where
  // the fade is a pixel wide along every bank, it crawled as the view moved.
  it("fades the water's edge near the camera only, whole to its edge further out", () => {
    const f = compiled().shader.fragmentShader;
    expect(f).toContain(
      `float soft = 1.0 - smoothstep(${SHORE_SOFT_M[0].toFixed(1)}, ${SHORE_SOFT_M[1].toFixed(1)}, length(vViewPosition));`,
    );
    expect(f).toContain(
      "diffuseColor.a *= mix(1.0, smoothstep(0.0, max(fwidth(depth), 0.02), depth), soft);",
    );
    // The fade still reaches a player at the water's edge, and is gone before a scope's range.
    expect(SHORE_SOFT_M[0]).toBeGreaterThanOrEqual(100);
    expect(SHORE_SOFT_M[1]).toBeLessThanOrEqual(250);
  });
});

describe("BR water at a dam (owner, 2026-11-16: the reservoir over the dam's face)", () => {
  it("keeps each lake on its own side of the Old Dam", async () => {
    const { readFileSync } = await import("node:fs");
    const { damCuts } = await import("@/lib/fps/br/water");
    const world = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
    const cuts = damCuts(world);
    const dam = world.bridges.find((b) => b.id === "old-dam")!;
    const [ax, az] = dam.a,
      [bx, bz] = dam.b;
    const l = Math.hypot(bx - ax, bz - az);
    const side = [-(bz - az) / l, (bx - ax) / l];
    const down = dam.down ?? -1;
    // The reservoir (lake-4, 61.5 m) upstream, the lake below the dam (lake-3) downstream.
    const keep = (id: string) => {
      const c = cuts.get(id)!;
      expect(c).toHaveLength(1);
      return Math.sign(c[0]!.nx * side[0]! + c[0]!.nz * side[1]!);
    };
    expect(keep("lake-4")).toBe(-down);
    expect(keep("lake-3")).toBe(down);
    // No other lake is cut by a dam; two coast ponds are cut at their mouths (COAST_CUTS).
    expect([...cuts.keys()].sort()).toEqual(["lake-13", "lake-15", "lake-3", "lake-4"]);
  });
});

describe("BR lakes seen edge-on (owner, 2026-11-16: a white line across the map)", () => {
  it("mirror a dark bank towards grazing angles, the sea the horizon", () => {
    const { shader } = compiled();
    const f = shader.fragmentShader;
    expect(f).toContain("float bank = vLake * (1.0 - smoothstep(");
    expect(f).toMatch(/skyImage = mix\(skyImage, vec3\(0\.055, 0\.075, 0\.060\), bank \* 0\.8\)/);
  });
});
