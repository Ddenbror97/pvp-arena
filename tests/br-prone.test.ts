import { describe, expect, it } from "vitest";
import { CROUCH_EYE_HEIGHT, EYE_HEIGHT, eyeHeight } from "../src/lib/fps/map";
import { MOVE_SPEED, TICK_MS } from "../src/lib/fps/simulation";
import { rayBox } from "../src/lib/fps/collision";
import { proneFits, stepBody, type BrBody, type BrMoveInput } from "../src/lib/fps/br/movement";
import { PRONE, PRONE_BODY, hullHeight, lying } from "../src/lib/fps/br/prone";
import { brCombatVolumes, intoFrame, zoneCentre } from "../src/lib/fps/player-volumes";
import { StaticWorld } from "../src/lib/fps/br/static-world";
import type { Heightfield } from "../src/lib/fps/br/heightfield";
import { validateBrInput } from "../src/lib/fps/br/match";
import { CRAWL_PULLS, CrawlCycle, crawlPullBegan } from "../src/lib/fps/prone-clip";

/**
 * Prone and crawling (prone.ts; owner, 2026-11-29): the stance as the room keeps it. The same
 * step runs in the room and in the player's own prediction (movement.ts), so what holds here
 * holds for both.
 */
const body = (over: Partial<BrBody> = {}): BrBody => ({
  x: 0,
  y: 0,
  z: 0,
  grounded: true,
  crouched: false,
  velocityY: 0,
  ...over,
});
function world(boxes: number[][] = [], heightAt: (x: number, z: number) => number = () => 0) {
  return new StaticWorld({ heightAt } as Heightfield, [], { voxel: 0.3, models: {} }, null, boxes);
}
/** Facing +x: forward is (−sin yaw, −cos yaw). */
const EAST = -Math.PI / 2;
const input = (over: Partial<BrMoveInput> = {}): BrMoveInput => ({
  forward: 0,
  strafe: 0,
  yaw: EAST,
  ...over,
});
const run = (w: StaticWorld, p: BrBody, i: BrMoveInput, ticks: number) => {
  for (let k = 0; k < ticks; k++) stepBody(w, p, i, TICK_MS);
};
const ticksFor = (ms: number) => Math.ceil(ms / TICK_MS);

describe("prone: the way down and up", () => {
  it("takes its time down and up, and is flat only at the end of the way down", () => {
    const w = world(),
      p = body();
    stepBody(w, p, input({ prone: true }), TICK_MS);
    expect(p.prone).toBe(true);
    expect(p.proneT).toBeGreaterThan(0);
    expect(p.proneT).toBeLessThan(0.1);
    run(w, p, input({ prone: true }), ticksFor(PRONE.downMs) - 3);
    expect(p.proneT).toBeLessThan(1);
    // Until it is flat the hull is the standing one.
    expect(hullHeight(p)).toBeCloseTo(EYE_HEIGHT + 0.2);
    run(w, p, input({ prone: true }), 3);
    expect(p.proneT).toBe(1);
    expect(hullHeight(p)).toBe(PRONE.hull);
    expect(eyeHeight(p)).toBeCloseTo(PRONE.eye);
    // Up again: the standing hull from the first step of the way, on the feet after upMs.
    stepBody(w, p, input(), TICK_MS);
    expect(p.prone).toBeUndefined();
    expect(hullHeight(p)).toBeCloseTo(EYE_HEIGHT + 0.2);
    expect(lying(p)).toBe(true);
    run(w, p, input(), ticksFor(PRONE.upMs));
    expect(lying(p)).toBe(false);
    expect(p.proneT).toBeUndefined();
    expect(eyeHeight(p)).toBeCloseTo(EYE_HEIGHT);
  });

  it("is quicker from a crouch, and gets up to a crouch when that is asked", () => {
    const w = world(),
      p = body();
    run(w, p, input({ crouch: true }), 2);
    expect(p.crouched).toBe(true);
    run(w, p, input({ crouch: true, prone: true }), ticksFor(PRONE.crouchDownMs));
    expect(p.proneT).toBe(1);
    expect(p.crouched).toBe(false);
    run(w, p, input({ crouch: true }), ticksFor(PRONE.crouchUpMs));
    expect(lying(p)).toBe(false);
    expect(p.crouched).toBe(true);
    expect(eyeHeight(p)).toBeCloseTo(CROUCH_EYE_HEIGHT);
  });

  it("does not start in the air, and there is no jump from the ground", () => {
    const w = world();
    const air = body({ y: 3, grounded: false });
    stepBody(w, air, input({ prone: true }), TICK_MS);
    expect(air.prone).toBeUndefined();
    const p = body();
    run(w, p, input({ prone: true }), ticksFor(PRONE.downMs));
    run(w, p, input({ prone: true, jump: true }), 5);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
    // Nor on the way up (Space gets up; it does not launch).
    run(w, p, input({ jump: true }), 3);
    expect(p.grounded).toBe(true);
    expect(p.velocityY).toBe(0);
  });

  it("is refused on ground steeper than the limit, and a crawl does not climb it", () => {
    const steep = world([], (x) => x * 0.9),
      gentle = world([], (x) => x * 0.5);
    expect(proneFits(steep, body())).toBe(false);
    expect(proneFits(gentle, body())).toBe(true);
    const p = body();
    run(steep, p, input({ prone: true }), 10);
    expect(p.prone).toBeUndefined();
    // On the feet the 0.9 bank is walked up; flat on gentler ground the same bank is a wall.
    const walker = body();
    run(steep, walker, input({ forward: 1 }), 30);
    expect(walker.x).toBeGreaterThan(2);
    const bank = world([], (x) => (x < 2 ? 0 : (x - 2) * 0.9));
    const crawler = body();
    run(bank, crawler, input({ prone: true }), ticksFor(PRONE.downMs));
    run(bank, crawler, input({ prone: true, forward: 1 }), 300);
    expect(crawler.x).toBeLessThan(2.2);
  });
});

describe("prone: speeds", () => {
  const speed = (i: Partial<BrMoveInput>) => {
    const w = world(),
      p = body();
    run(w, p, input({ prone: true }), ticksFor(PRONE.downMs));
    const x = p.x,
      z = p.z;
    run(w, p, input({ prone: true, ...i }), 30);
    return Math.hypot(p.x - x, p.z - z);
  };
  it("crawls at its own pace each way, slower than a crouch or a quiet walk", () => {
    expect(speed({ forward: 1 })).toBeCloseTo(PRONE.forward, 2);
    expect(speed({ forward: -1 })).toBeCloseTo(PRONE.back, 2);
    expect(speed({ strafe: 1 })).toBeCloseTo(PRONE.side, 2);
    expect(speed({ strafe: -1 })).toBeCloseTo(PRONE.side, 2);
    for (const v of [PRONE.forward, PRONE.back, PRONE.side]) expect(v).toBeLessThan(2.25);
    // Sprint and walk keys change nothing down there.
    expect(speed({ forward: 1, sprint: true })).toBeCloseTo(PRONE.forward, 2);
    expect(speed({ forward: 1, walk: true })).toBeCloseTo(PRONE.forward, 2);
  });
  it("is never faster on a diagonal than straight on", () => {
    for (const [forward, strafe] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ])
      expect(speed({ forward, strafe })).toBeLessThan(
        Math.max(forward > 0 ? PRONE.forward : PRONE.back, PRONE.side) + 1e-6,
      );
  });
  it("gains nothing from tapping the key: every step is at most the pace on the feet", () => {
    for (const period of [2, 5, 9, 14, 23]) {
      const w = world(),
        p = body(),
        plain = body();
      let worst = 0;
      for (let tick = 0; tick < 300; tick++) {
        const x = p.x;
        stepBody(
          w,
          p,
          input({ forward: 1, sprint: true, prone: Math.floor(tick / period) % 2 === 1 }),
          TICK_MS,
        );
        worst = Math.max(worst, p.x - x);
        stepBody(w, plain, input({ forward: 1, sprint: true }), TICK_MS);
      }
      expect(worst).toBeLessThanOrEqual((MOVE_SPEED * 1.5 * TICK_MS) / 1000 + 1e-9);
      expect(p.x).toBeLessThan(plain.x);
    }
  });
});

describe("prone: the hull", () => {
  // A slab from x = 1 on, its underside `gap` over the floor.
  const slab = (gap: number) => world([[1, gap, -3, 30, 3, 3]]);
  it("is not slipped under anything by tapping the key on the way to it", () => {
    const w = slab(0.8),
      p = body({ x: 0.4 });
    // Running at it and going down: stopped at its edge until flat, then under it.
    let under = -1;
    for (let tick = 0; tick < 200 && under < 0; tick++) {
      stepBody(w, p, input({ forward: 1, sprint: true, prone: true }), TICK_MS);
      if (p.x > 0.66) {
        expect(p.proneT).toBe(1);
        under = tick;
      }
      expect(w.blocked(p.x, p.y + 1e-4, p.z, hullHeight(p), 0.35)).toBe(false);
    }
    expect(under).toBeGreaterThanOrEqual(ticksFor(PRONE.downMs) - 1);
  });
  it("stays down where neither standing nor crouching fits, whatever is asked", () => {
    const w = slab(0.8),
      p = body({ x: 0.4 });
    run(w, p, input({ prone: true }), ticksFor(PRONE.downMs));
    run(w, p, input({ prone: true, forward: 1 }), 90);
    expect(p.x).toBeGreaterThan(2);
    for (const ask of [input(), input({ crouch: true }), input({ jump: true })]) {
      run(w, p, ask, 10);
      expect(p.prone).toBe(true);
      expect(p.proneT).toBe(1);
      expect(hullHeight(p)).toBe(PRONE.hull);
    }
    // Rapidly, and moving: still down, and never inside the slab.
    for (let tick = 0; tick < 120; tick++) {
      stepBody(w, p, input({ prone: tick % 2 === 0, crouch: tick % 3 === 0, forward: 1 }), TICK_MS);
      expect(p.proneT).toBe(1);
      expect(w.blocked(p.x, p.y + 1e-4, p.z, hullHeight(p), 0.35)).toBe(false);
    }
  });
  it("gets up to a crouch where only that fits", () => {
    const w = slab(1.3),
      p = body({ x: 2.5 });
    Object.assign(p, { prone: true, proneT: 1 });
    run(w, p, input(), ticksFor(PRONE.crouchUpMs) + 1);
    expect(lying(p)).toBe(false);
    expect(p.crouched).toBe(true);
    expect(w.blocked(p.x, p.y + 1e-4, p.z, hullHeight(p), 0.35)).toBe(false);
  });
  it("does not crawl through a wall", () => {
    const w = world([[2, 0, -3, 2.3, 3, 3]]),
      p = body();
    run(w, p, input({ prone: true }), ticksFor(PRONE.downMs));
    run(w, p, input({ prone: true, forward: 1 }), 200);
    expect(p.x).toBeLessThanOrEqual(2 - 0.35 + 1e-6);
  });
});

describe("prone: what a bullet hits", () => {
  const hit = (
    pose: { x: number; y: number; z: number; yaw: number },
    from: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
  ) => {
    const v = brCombatVolumes({ ...pose, prone: true });
    let best: string | null = null,
      distance = Infinity;
    for (const zone of ["head", "chest", "stomach", "legs"] as const) {
      const d = rayBox(
        intoFrame(v.frame!, from, 1),
        intoFrame(v.frame!, dir, 0),
        v[zone].center,
        v[zone].size,
      );
      if (d < distance) {
        distance = d;
        best = zone;
      }
    }
    return { zone: best, distance };
  };
  it("lies behind the body's point along the way it faces", () => {
    // Facing −z (yaw 0): the legs are 1.3 m toward +z. From the side at ankle height:
    const pose = { x: 10, y: 5, z: 20, yaw: 0 };
    expect(hit(pose, { x: 4, y: 5.12, z: 21.3 }, { x: 1, y: 0, z: 0 }).zone).toBe("legs");
    expect(hit(pose, { x: 4, y: 5.15, z: 20.7 }, { x: 1, y: 0, z: 0 }).zone).toBe("stomach");
    expect(hit(pose, { x: 4, y: 5.15, z: 20.25 }, { x: 1, y: 0, z: 0 }).zone).toBe("chest");
    expect(hit(pose, { x: 4, y: 5.3, z: 19.9 }, { x: 1, y: 0, z: 0 }).zone).toBe("head");
    // Nothing ahead of the head, nothing where a standing body's chest would be.
    expect(hit(pose, { x: 4, y: 5.15, z: 19.4 }, { x: 1, y: 0, z: 0 }).zone).toBeNull();
    expect(hit(pose, { x: 4, y: 6.2, z: 20 }, { x: 1, y: 0, z: 0 }).zone).toBeNull();
    // Turned to face +x (yaw −π/2) the same body lies toward −x.
    const east = { ...pose, yaw: EAST };
    expect(hit(east, { x: 8.7, y: 5.12, z: 14 }, { x: 0, y: 0, z: 1 }).zone).toBe("legs");
    expect(hit(east, { x: 10.1, y: 5.3, z: 14 }, { x: 0, y: 0, z: 1 }).zone).toBe("head");
    expect(hit(east, { x: 11.3, y: 5.12, z: 14 }, { x: 0, y: 0, z: 1 }).zone).toBeNull();
    // From straight ahead along the ground, the head is what is met first.
    expect(hit(pose, { x: 10, y: 5.3, z: 10 }, { x: 0, y: 0, z: 1 }).zone).toBe("head");
    // A zone's middle is given in the world.
    const c = zoneCentre(brCombatVolumes({ ...east, prone: true }), "legs");
    expect(c.x).toBeCloseTo(10 + (PRONE_BODY.legs.span[0] + PRONE_BODY.legs.span[1]) / 2);
    expect(c.z).toBeCloseTo(20);
  });
  it("keeps the head inside the hull's square (nothing of it past a wall the hull touches)", () => {
    expect(PRONE_BODY.head.at + PRONE_BODY.head.size / 2).toBeLessThanOrEqual(0.35);
    expect(PRONE_BODY.head.y + PRONE_BODY.head.size / 2).toBeLessThanOrEqual(PRONE.hull);
    expect(PRONE.eye).toBeLessThan(PRONE.hull);
  });
});

describe("prone: the wire", () => {
  const base = { v: 1, type: "br-input", seq: 3, forward: 0, strafe: 0, yaw: 0 };
  it("is asked with a boolean and nothing else", () => {
    expect(validateBrInput({ ...base, prone: true })?.prone).toBe(true);
    expect(validateBrInput({ ...base, prone: false })).not.toBeNull();
    expect(validateBrInput({ ...base, prone: false })).not.toHaveProperty("prone");
    expect(validateBrInput(base)).not.toHaveProperty("prone");
    for (const bad of [1, "true", 0.5, null, {}])
      expect(validateBrInput({ ...base, prone: bad })).toBeNull();
    // A client cannot send the stance itself.
    expect(validateBrInput({ ...base, proneT: 1 })).toBeNull();
  });
});

describe("prone: the crawl's cycle", () => {
  it("begins a pull once a cycle, wherever the frames fall", () => {
    for (const fps of [30, 60, 144]) {
      const c = new CrawlCycle(1);
      const dt = 1 / fps;
      for (let i = 0; i < fps * 10; i++) c.step(PRONE.forward * dt, 0, dt);
      // Ten seconds forward at the forward stride (0.55 hip heights, 1 m hips).
      const cycles = (PRONE.forward * 10) / 0.55;
      expect(Math.abs(c.pulls - cycles)).toBeLessThanOrEqual(1.5);
    }
    expect(crawlPullBegan(CRAWL_PULLS.forward, 0.4, 0.5)).toBe(true);
    expect(crawlPullBegan(CRAWL_PULLS.forward, 0.5, 1.4)).toBe(false);
    expect(crawlPullBegan(CRAWL_PULLS.forward, 1.4, 1.46)).toBe(true);
    expect(crawlPullBegan(CRAWL_PULLS.back, 0.5, 0.56)).toBe(true);
    // Lying still: none.
    const still = new CrawlCycle(1);
    for (let i = 0; i < 600; i++) still.step(0, 0, 1 / 60);
    expect(still.pulls).toBe(0);
  });
});
