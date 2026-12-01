import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { PLAYER_RADIUS } from "@/lib/fps/map";
import { TICK_MS } from "@/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
let hf: Heightfield, world: StaticWorld;
beforeAll(async () => {
  const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  world = buildIsland(hf, cover, meta, collision).solid;
}, 120_000);

describe("steep terrain", () => {
  it("can't be climbed by holding jump (owner, 2026-12-01: 'like a jump glitch')", () => {
    // Faces of the mountains steeper than MAX_SLOPE , sprinting straight
    // up them for 10 s with and without jump held: jumping climbs no higher than walking does
    // (which slides off along the face and takes the walkable way round, if any).
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let faces = 0;
    for (let k = 0; k < 4000 && faces < 40; k++) {
      const x = -1500 + rnd() * 3500,
        z = -4500 + rnd() * 2500;
      if (hf.slopeAt(x, z) < 1.5) continue;
      const n = hf.normalAt(x, z);
      const len = Math.hypot(n.x, n.z);
      if (len < 1e-6) continue;
      const ux = -n.x / len,
        uz = -n.z / len;
      const sx = x - ux * 3,
        sz = z - uz * 3;
      if (hf.slopeAt(sx, sz) < 1.2) continue;
      faces++;
      // Forward is (−sin yaw, −cos yaw): up the face.
      const yaw = Math.atan2(-ux, -uz);
      const climb = (jump: boolean) => {
        const b: BrBody = {
          x: sx,
          y: world.supportAt(sx, sz, PLAYER_RADIUS, hf.heightAt(sx, sz) + 0.5),
          z: sz,
          velocityY: 0,
          grounded: true,
          crouched: false,
        };
        const y0 = b.y;
        for (let i = 0; i < 300; i++)
          stepBody(world, b, { forward: 1, strafe: 0, yaw, sprint: true, jump }, TICK_MS);
        return { gain: b.y - y0 };
      };
      const walk = climb(false),
        hop = climb(true);
      const at = `${sx.toFixed(1)}, ${sz.toFixed(1)}`;
      expect(hop.gain, at).toBeLessThan(Math.max(walk.gain, 0) + 3);
    }
    expect(faces).toBeGreaterThan(20);
  });
});
