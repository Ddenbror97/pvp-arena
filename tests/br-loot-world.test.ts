import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { applyBrAct, layDown } from "@/lib/fps/br/actions";
import { newHands, type Fighter } from "@/lib/fps/br/combat";
import { newDropBody } from "@/lib/fps/br/drop";
import { Heightfield } from "@/lib/fps/br/heightfield";
import { dropAll, newLoadout, pickUp, type Loose } from "@/lib/fps/br/inventory";
import { ITEM_IDS, ITEMS, type ItemId, type WeaponDef } from "@/lib/fps/br/items";
import { hasLoot, rollLoot, type WorldItem } from "@/lib/fps/br/loot";
import { LootSync, LootWorld } from "@/lib/fps/br/loot-world";
import {
  checkpointBrMatch,
  createBrMatch,
  restoreBrMatch,
  seatHuman,
  stepBrMatch,
  BrSeatSync,
  BrSight,
  brViewFor,
  brViewFrame,
  type BrMatchState,
} from "@/lib/fps/br/match";
import { decodeServerIsland } from "@/lib/fps/br/server-world";
import { restoreServerIslandSteps } from "@/lib/fps/br/server-island";
import { StaticWorld } from "@/lib/fps/br/static-world";
import { DWELLINGS, spawnVehicles } from "@/lib/fps/br/vehicles";
import { CELLS as VEGETATION_CELLS } from "@/lib/fps/br/vegetation";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * The ground loot held compact (loot-world.ts, 2026-12-09): a match's rolled items in typed
 * arrays instead of an object each. The world must read exactly as the one it replaced, every
 * item, field, value and order, through any sequence of adds, pickups and drops, in a whole
 * match of bots and through a checkpoint. The replaced class is kept here as the oracle.
 */
const CELL = 32;
const key = (x: number, z: number) =>
  (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;

/** loot-world.ts LootWorld before 2026-12-09, and the old expressions for what matches read now. */
class LegacyLootWorld {
  readonly items = new Map<number, WorldItem>();
  private cells = new Map<number, Set<number>>();
  private nextId = 0;
  /** Items whose row changed (quantity) since they were sent: resent to whoever knows them. */
  private changed = new Set<number>();
  /** Counts every add, removal and quantity change (the room checkpoints loot only when it moved). */
  revision = 0;

  constructor(initial: readonly WorldItem[] = []) {
    for (const i of initial) this.insert({ ...i });
    this.nextId = initial.reduce((m, i) => Math.max(m, i.id + 1), 0);
  }

  private insert(i: WorldItem) {
    this.items.set(i.id, i);
    const k = key(i.x, i.z);
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = new Set()));
    c.add(i.id);
  }

  add(loose: Loose, x: number, y: number, z: number): WorldItem {
    const i: WorldItem = {
      ...loose,
      id: this.nextId++,
      x: +x.toFixed(2),
      y: +y.toFixed(3),
      z: +z.toFixed(2),
    };
    this.insert(i);
    this.revision++;
    return i;
  }

  remove(id: number) {
    const i = this.items.get(id);
    if (!i) return;
    this.items.delete(id);
    this.revision++;
    this.cells.get(key(i.x, i.z))?.delete(id);
    this.changed.delete(id);
  }

  /** A pickup that took only part of a stack. */
  setQty(id: number, qty: number) {
    const i = this.items.get(id);
    if (!i) return;
    i.qty = qty;
    this.revision++;
    this.changed.add(id);
  }

  near(x: number, z: number, radius: number, visit: (i: WorldItem) => void) {
    const c0 = Math.floor((x - radius) / CELL),
      c1 = Math.floor((x + radius) / CELL),
      r0 = Math.floor((z - radius) / CELL),
      r1 = Math.floor((z + radius) / CELL);
    for (let a = c0; a <= c1; a++)
      for (let b = r0; b <= r1; b++) {
        const cell = this.cells.get((a + 512) * 1024 + b + 512);
        if (!cell) continue;
        for (const id of cell) {
          const i = this.items.get(id)!;
          if ((i.x - x) ** 2 + (i.z - z) ** 2 <= radius * radius) visit(i);
        }
      }
  }

  /** Clear the per-tick change list (after every view has been built). */
  flush() {
    this.changed.clear();
  }

  wasChanged(id: number) {
    return this.changed.has(id);
  }

  // What the match reads since 2026-12-09, as the old code computed it:
  checkpointRows() {
    return [...this.items.values()].map(
      ({ id, x, y, z, ...rest }) =>
        [id, x, Math.round(y * 1000) / 1000, z, rest] as [number, number, number, number, Loose],
    );
  }
  xOf(id: number) {
    return this.items.get(id)?.x ?? NaN;
  }
  zOf(id: number) {
    return this.items.get(id)?.z ?? NaN;
  }
  count(test: (i: WorldItem) => boolean) {
    let n = 0;
    for (const i of this.items.values()) if (test(i)) n++;
    return n;
  }
}

type World = LootWorld | LegacyLootWorld;
/** A fixed sequence in [0, 1). */
function sequence(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const GUNS = ITEM_IDS.filter((i) => ITEMS[i].category === "weapon");
const WORN = ITEM_IDS.filter(
  (i) => typeof (ITEMS[i] as { durability?: number }).durability === "number",
);
const PLAIN = ITEM_IDS.filter((i) => !GUNS.includes(i) && !WORN.includes(i));
const magazine = (i: ItemId) => (ITEMS[i] as WeaponDef).magazine;
const durability = (i: ItemId) => (ITEMS[i] as { durability: number }).durability;

/** A loose item of every kind the game makes, and some it never does (kept as objects). */
function loose(next: () => number): Loose {
  const r = next(),
    pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
  if (r < 0.3) return { item: pick(PLAIN), qty: 1 + Math.floor(next() * 90) };
  if (r < 0.5) {
    const item = pick(GUNS);
    return { item, qty: 1, mag: magazine(item), optic: null, muzzle: null };
  }
  if (r < 0.65) {
    const item = pick(WORN);
    return { item, qty: 1, durability: durability(item) };
  }
  // The rarer shapes: a dropped or skinned gun, worn armour, a tablet, odd quantities.
  if (r < 0.72) {
    const item = pick(GUNS);
    return { item, qty: 1, mag: 3, optic: "scope-4x" as ItemId, muzzle: null, skin: 7 };
  }
  if (r < 0.78) {
    const item = pick(WORN);
    return { item, qty: 1, durability: durability(item) / 3, dropped: true };
  }
  if (r < 0.82)
    return {
      item: "tablet" as ItemId,
      qty: 1,
      tablet: { active: ["scavenger", null, null] } as never,
    };
  if (r < 0.86) return { item: pick(PLAIN), qty: 2.5 };
  if (r < 0.9) return { item: pick(PLAIN), qty: -0 };
  return { item: pick(PLAIN), qty: 5, dropped: true };
}

/** Initial items as rolled loot gives them (ids from 0, ascending), or as a checkpoint's rows. */
function initialItems(seed: number, n: number, restoredOrder = false): WorldItem[] {
  const next = sequence(seed);
  const out: WorldItem[] = [];
  let id = 0;
  for (let k = 0; k < n; k++) {
    // Clustered as buildings hold it: most within a few cells of a centre.
    const cx = (Math.floor(next() * 20) - 10) * 90,
      cz = (Math.floor(next() * 20) - 10) * 90;
    const x = cx + (next() - 0.5) * 70,
      y = next() * 20,
      z = cz + (next() - 0.5) * 70;
    const l = loose(next);
    out.push(restoredOrder ? { ...l, id, x, y, z } : { id, ...l, x, y, z });
    // A checkpoint's ids have gaps (items taken).
    id += restoredOrder && next() < 0.3 ? 2 : 1;
  }
  return out;
}

const snap = (i: WorldItem) => ({ ...i });
/** Everything a world tells, read the ways the game reads it (and in the order it gives it). */
function reading(w: World, next: () => number, syncs: LootSync[]) {
  const nearby: unknown[] = [];
  for (let q = 0; q < 6; q++) {
    const x = (next() - 0.5) * 2000,
      z = (next() - 0.5) * 2000,
      r = [2.1, 18, 70, 250, 600][Math.floor(next() * 5)]!;
    const seen: unknown[] = [];
    w.near(x, z, r, (i) => seen.push(snap(i)));
    nearby.push(seen);
  }
  const probes = [-1, 0.5, 1, 7, 99, 1500, 2999, 3001, 4000, 4500, NaN];
  return {
    revision: w.revision,
    size: w.items.size,
    items: [...w.items.values()].map(snap),
    probes: probes.map((id) => [
      w.items.has(id),
      w.items.get(id) && snap(w.items.get(id)!),
      w.wasChanged(id),
      w.xOf(id),
      w.zOf(id),
    ]),
    nearby,
    rows: JSON.stringify(w.checkpointRows()),
    undropped: w.count((i) => !i.dropped),
    sent: syncs.map((s, k) => s.diff(w as LootWorld, (k - 1) * 300, (k - 1) * 200)),
  };
}

/** The same operations on both worlds; their readings after each step must be equal. */
function exercise(initial: WorldItem[], seed: number, steps: number) {
  const a = new LegacyLootWorld(initial),
    b = new LootWorld(initial);
  const syncsA = [new LootSync(), new LootSync(), new LootSync()],
    syncsB = [new LootSync(), new LootSync(), new LootSync()];
  const opsA = sequence(seed),
    opsB = sequence(seed);
  const readA = sequence(seed ^ 0xabc),
    readB = sequence(seed ^ 0xabc);
  const op = (w: World, next: () => number) => {
    const r = next(),
      size = Math.max(1, initial.length + 200);
    const id = Math.floor(next() * size) - (next() < 0.05 ? size : 0);
    if (r < 0.25) {
      const l = loose(next),
        x = (next() - 0.5) * 2000,
        y = next() * 30,
        z = (next() - 0.5) * 2000;
      return snap(w.add(l, x, y, z));
    }
    if (r < 0.6) return w.remove(id);
    if (r < 0.9) {
      const q = next();
      return w.setQty(id, q < 0.8 ? 1 + Math.floor(next() * 200) : q < 0.9 ? 0.5 + next() : 3e9);
    }
    return w.flush();
  };
  expect(reading(b, readB, syncsB)).toEqual(reading(a, readA, syncsA));
  for (let s = 0; s < steps; s++) {
    expect(op(b, opsB)).toEqual(op(a, opsA));
    if (s % 7 === 0)
      expect(reading(b, readB, syncsB), `step ${s}`).toEqual(reading(a, readA, syncsA));
  }
  expect(reading(b, readB, syncsB)).toEqual(reading(a, readA, syncsA));
  return { a, b };
}

describe("the ground loot held compact", () => {
  it("reads as every item an object did, through adds, pickups, part-stacks and drops", () => {
    exercise(initialItems(1, 3000), 11, 600);
  });

  it("does so from a checkpoint's rows (their key order, gaps in the ids)", () => {
    exercise(initialItems(2, 3000, true), 12, 600);
  });

  it("keeps items it cannot hold exactly as objects, and lists of no ascending ids as before", () => {
    const shuffled = initialItems(3, 800);
    const next = sequence(4);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    exercise(shuffled, 13, 300);
    exercise([], 14, 300);
    // Repeated ids (no world makes them): as the map they filled.
    const twice = initialItems(5, 50);
    exercise([...twice, ...twice.slice(0, 10)], 15, 100);
  });

  it("round-trips through a checkpoint either way, byte for byte", () => {
    const { a, b } = exercise(initialItems(6, 2000), 16, 300);
    const rows = b.checkpointRows();
    expect(JSON.stringify(rows)).toBe(JSON.stringify(a.checkpointRows()));
    const restored = rows.map(([id, x, y, z, rest]) => ({ ...rest, id, x, y, z }));
    exercise(restored, 17, 200);
  });

  it("lends a compact item for a visit only, and makes a copy for a read", () => {
    const w = new LootWorld([
      { id: 0, item: "medkit", qty: 1, x: 1, y: 0, z: 1 },
      { id: 1, item: "ammo-rifle", qty: 30, x: 2, y: 0, z: 1 },
      { id: 2, item: "bandage", qty: 4, x: 3, y: 0, z: 1 },
    ]);
    const lent: WorldItem[] = [];
    w.near(0, 0, 50, (i) => lent.push(i));
    // One object per compact shape, refilled: a visitor keeps the id, not the object.
    expect(lent).toHaveLength(3);
    expect(new Set(lent).size).toBe(1);
    const first = w.items.get(0)!;
    expect(first).toEqual({ id: 0, item: "medkit", qty: 1, x: 1, y: 0, z: 1 });
    expect(first).not.toBe(w.items.get(0));
    first.qty = 999;
    expect(w.items.get(0)!.qty).toBe(1);
    // Every rolled shape is held compact (the memory is the point).
    const rolled = new LootWorld(
      initialItems(8, 500).filter((i) => {
        const keys = Object.keys(i).length;
        return (
          (keys === 6 && Number.isInteger(i.qty) && !Object.is(i.qty, -0)) ||
          (keys === 9 && i.optic === null && i.mag === magazine(i.item)) ||
          (keys === 7 && "durability" in i && i.durability === durability(i.item))
        );
      }),
    );
    expect((rolled as unknown as { compact: number }).compact).toBe(rolled.items.size);
  });

  it("picks up, drops and hands out a dead player's gear as before; a second taker finds it gone", () => {
    const flat = new StaticWorld(
      new Heightfield(2, 2, 10000, new Float32Array(4)),
      [],
      { voxel: 1, models: {} },
      null,
      [],
    );
    const fighter = (seat: number): Fighter => ({
      seat,
      body: { ...newDropBody(), x: 0, y: 0, z: 0, grounded: true, phase: "ground" },
      kit: newLoadout(),
      hands: newHands(),
      dead: false,
      kills: 0,
      damage: 0,
      kitVersion: 0,
    });
    const items: WorldItem[] = [
      {
        id: 0,
        item: "ak47",
        qty: 1,
        mag: magazine("ak47"),
        optic: null,
        muzzle: null,
        x: 0.3,
        y: 0,
        z: 0.2,
      },
      { id: 1, item: "ammo-rifle", qty: 90, x: -0.2, y: 0, z: 0.4 },
      {
        id: 2,
        item: "vest-2" as ItemId,
        qty: 1,
        durability: durability("vest-2" as ItemId),
        x: 0.1,
        y: 0,
        z: -0.3,
      },
      { id: 3, item: "medkit", qty: 1, x: 0.4, y: 0, z: -0.1 },
      // Attachments, onto the gun picked up (a drag onto its card) and into the bag.
      { id: 4, item: "scope-4x", qty: 1, x: -0.3, y: 0, z: -0.2 },
      { id: 5, item: "silencer", qty: 1, x: 0.2, y: 0, z: 0.5 },
      {
        id: 6,
        item: "awp",
        qty: 1,
        mag: magazine("awp"),
        optic: null,
        muzzle: null,
        x: -0.4,
        y: 0,
        z: 0,
      },
      { id: 7, item: "ammo-sniper", qty: 30, x: 0, y: 0, z: -0.45 },
    ];
    const run = (w: World) => {
      const p = fighter(0),
        q = fighter(1);
      // A fuller bag: the first taker may take part of a stack, the second the rest.
      for (let k = 0; k < 7; k++) pickUp(p.kit, { item: "bandage", qty: 1 });
      const out: unknown[] = [];
      for (const id of [0, 1, 2, 3, 6, 7])
        for (const f of [p, q])
          out.push(
            applyBrAct(f, { act: "pickup", id } as never, w as LootWorld, flat, 1000),
            w.items.get(id) && snap(w.items.get(id)!),
          );
      for (const [id, gun] of [
        [4, 0],
        [5, 0],
        [4, 1],
      ] as const)
        for (const f of [q, p])
          out.push(
            applyBrAct(f, { act: "pickup", id, gun } as never, w as LootWorld, flat, 1000),
            w.items.get(id) && snap(w.items.get(id)!),
          );
      // p's gear laid down round it (a dead player's), then all of it taken again by q.
      layDown(w as LootWorld, flat, p, dropAll(p.kit));
      for (const i of [...w.items.values()])
        out.push(applyBrAct(q, { act: "pickup", id: i.id } as never, w as LootWorld, flat, 1000));
      return {
        out,
        p: p.kit,
        q: q.kit,
        left: [...w.items.values()].map(snap),
        size: w.items.size,
        revision: w.revision,
      };
    };
    const compact = run(new LootWorld(items));
    expect(compact).toEqual(run(new LegacyLootWorld(items)));
    // Nothing doubled or lost: every rolled item is in a kit, or still (or again) on the ground.
    const rifle = (k: ReturnType<typeof newLoadout>) =>
      k.bag.filter((b) => b.item === "ammo-rifle").reduce((n, b) => n + b.qty, 0);
    const ground = compact.left
      .filter((i) => i.item === "ammo-rifle")
      .reduce((n, i) => n + i.qty, 0);
    expect(rifle(compact.p) + rifle(compact.q) + ground).toBe(90);
    // Nothing taken twice, nothing lost: the rifle ammunition is in one kit or on the ground.
    const w = new LootWorld(items);
    const p = fighter(0),
      q = fighter(1);
    expect(applyBrAct(p, { act: "pickup", id: 0 } as never, w, flat, 1000).ok).toBe(true);
    expect(applyBrAct(q, { act: "pickup", id: 0 } as never, w, flat, 1000)).toMatchObject({
      ok: false,
      reason: "Gone",
    });
  });
});

describe("a whole match with its loot held compact", () => {
  type Loaded = {
    island: { solid: StaticWorld; layout: Array<{ model: string }> } & Record<string, unknown>;
    collision: Parameters<typeof rollLoot>[2];
    meta: WorldMeta;
  };
  let loaded: Loaded;
  beforeAll(() => {
    // The room's island, from the deployment's bake (as workers/fps/br.ts loads it).
    const bytes = (p: string) => {
      const b = readFileSync("public" + p);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    };
    const manifest = JSON.parse(readFileSync("public/fps/br/server/island-v2.json", "utf8"));
    const meta = JSON.parse(readFileSync("public" + WORLD_ASSETS.meta, "utf8")) as WorldMeta;
    const decoded = decodeServerIsland(
      manifest,
      manifest.chunks.map((p: string) => bytes(p)),
      WORLD_ASSETS.revision,
    );
    const steps = restoreServerIslandSteps(meta, decoded.tables, decoded.island as never);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const island = r.value.island as unknown as Loaded["island"];
    island.layout = island.layout.filter((p) => hasLoot(p.model) || DWELLINGS.has(p.model));
    const vegetation = island["vegetation"] as { cacheCells: number; cache: Map<number, unknown> };
    vegetation.cacheCells = VEGETATION_CELLS * VEGETATION_CELLS;
    island.solid.setCellCacheBudget(512 * 1024);
    loaded = { island, collision: r.value.collision as Loaded["collision"], meta };
  }, 60_000);

  it("plays out tick for tick as with every item an object, through a checkpoint", () => {
    const { island, collision, meta } = loaded;
    const solid = island.solid,
      hf = solid.hf;
    const heightAt = (x: number, z: number) => hf.heightAt(x, z);
    const open = (x: number, z: number) => !solid.blocked(x, hf.heightAt(x, z) + 0.1, z, 1.8, 0.6);
    const seed = 0x5eed0000;
    type Run = {
      state: BrMatchState;
      sight: BrSight;
      sync: BrSeatSync;
      seat: number;
      loot?: unknown;
    };
    const make = (legacy: boolean): Run => {
      const rolled = rollLoot(seed, island.layout as never, collision, solid, meta);
      const state = createBrMatch(meta, seed, heightAt, rolled, {
        zoneTimeScale: 1,
        vehicles: spawnVehicles(meta, solid, seed, island.layout as never),
        open,
      });
      if (legacy) state.loot = new LegacyLootWorld(rolled) as unknown as LootWorld;
      const seat = seatHuman(state, "00000000-0000-4000-8000-000000000001", "Probe");
      return { state, sight: new BrSight(), sync: new BrSeatSync(), seat };
    };
    const legacy = make(true),
      compact = make(false);
    const rolledAtStart = compact.state.loot.items.size;
    expect((compact.state.loot as unknown as { compact: number }).compact).toBe(
      compact.state.loot.items.size,
    );
    let clock = 0;
    const digest = (r: Run) =>
      JSON.stringify({
        tick: r.state.tick,
        phase: r.state.phase,
        seats: r.state.seats.map((s) => [
          s.body.x,
          s.body.y,
          s.body.z,
          s.dead,
          s.kills,
          s.damage,
          s.kit,
        ]),
        loot: r.state.loot.checkpointRows(),
        revision: r.state.loot.revision,
        doors: r.state.doorLog,
        panes: r.state.paneLog,
      });
    const step = (r: Run, t: number) => {
      stepBrMatch(r.state, solid, meta, new Map(), clock, TICK_MS, new Map());
      if (t % 2) return;
      // The probe's view (its loot additions and removals), then the room's flush.
      r.loot = brViewFor(r.state, solid, r.sight, r.seat, clock, r.sync, brViewFrame(r.state)).loot;
      r.state.loot.flush();
    };
    let taken = 0;
    const run = (ticks: number) => {
      for (let t = 1; t <= ticks; t++) {
        clock += TICK_MS;
        step(legacy, t);
        step(compact, t);
        if (t % 2 === 0)
          expect(JSON.stringify(compact.loot ?? null)).toBe(JSON.stringify(legacy.loot ?? null));
        if (t % 1500 === 0) expect(digest(compact)).toBe(digest(legacy));
      }
      expect(digest(compact)).toBe(digest(legacy));
    };
    // The warm-up, the flight, the landings and a minute and a half of the ground game.
    for (let n = 0; n < 8 && compact.state.phase !== "active"; n++) run(1500);
    expect(compact.state.phase).toBe("active");
    run(2700);
    taken = rolledAtStart - compact.state.loot.count((i) => !i.dropped);
    // The bots looted, opened doors, fought: the comparison is not of an idle island.
    expect(taken).toBeGreaterThan(50);
    expect(compact.state.seats.some((s) => s.dead)).toBe(true);
    // A checkpoint: the same bytes; each restored (the oracle as before) plays on alike.
    const c1 = JSON.stringify(checkpointBrMatch(legacy.state)),
      c2 = JSON.stringify(checkpointBrMatch(compact.state));
    expect(c2).toBe(c1);
    const restore = (json: string, oracle: boolean): Run => {
      const c = JSON.parse(json);
      const state = restoreBrMatch(meta, heightAt, c, { open });
      if (oracle)
        state.loot = new LegacyLootWorld(
          c.lootRows.map(([id, x, y, z, rest]: [number, number, number, number, Loose]) => ({
            ...rest,
            id,
            x,
            y,
            z,
          })),
        ) as unknown as LootWorld;
      return { state, sight: new BrSight(), sync: new BrSeatSync(), seat: legacy.seat };
    };
    Object.assign(legacy, restore(c1, true));
    Object.assign(compact, restore(c2, false));
    run(1200);
    expect(JSON.stringify(checkpointBrMatch(compact.state))).toBe(
      JSON.stringify(checkpointBrMatch(legacy.state)),
    );
  }, 400_000);
});
