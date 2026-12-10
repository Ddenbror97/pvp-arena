/** The vehicle-marker benchmark (run.mjs). */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { BrSeatSync, BrSight, brViewFor, brViewFrame, createBrMatch } from "@/lib/fps/br/match";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { spawnVehicles } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import * as markers from "@/lib/fps/br/vehicle-markers";
import { TICK_MS } from "@/lib/fps/simulation";

const buffer = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))]!;

export async function bench(drivers: number, seconds: number, rooms: number) {
  // OFF=1: the markers' phases emptied (A/B in one tree; absent on a tree without them).
  const vm = (markers as { VEHICLE_MARKERS?: { phases: string[] } }).VEHICLE_MARKERS;
  if (process.env.OFF && vm) vm.phases.length = 0;
  const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  const hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  const island = buildIsland(hf, cover, meta, collision);
  // Rooms side by side in one isolate (as a host runs several Durable Objects).
  const matches = Array.from({ length: rooms }, (_, r) => {
    const vehicles = spawnVehicles(meta, island.solid, 11 + r, island.layout);
    const state = createBrMatch(meta, 11 + r, (x, z) => hf.heightAt(x, z), [], { vehicles });
    state.phase = "active";
    // The densest 1.6 km square of vehicles: everyone there.
    let cx = 0,
      cz = 0,
      best = -1;
    for (const v of vehicles) {
      const n = vehicles.filter(
        (w) => Math.abs(w.x - v.x) < 800 && Math.abs(w.z - v.z) < 800,
      ).length;
      if (n > best) [best, cx, cz] = [n, v.x, v.z];
    }
    const near = vehicles
      .filter((w) => Math.abs(w.x - cx) < 800 && Math.abs(w.z - cz) < 800)
      .slice(0, drivers);
    let seed = 5 + r;
    const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (const s of state.seats) {
      const x = cx + (rand() - 0.5) * 1600,
        z = cz + (rand() - 0.5) * 1600;
      Object.assign(s.body, { phase: "ground", x, y: hf.heightAt(x, z), z });
    }
    near.forEach((v, i) => {
      const s = state.seats[i]!;
      v.driver = s.seat;
      s.vehicle = v.id;
    });
    return {
      state,
      near: near.map((v) => ({ v, ox: v.x, oz: v.z, ph: rand() * 6.28 })),
      sight: new BrSight(),
      syncs: state.seats.map(() => new BrSeatSync()),
    };
  });
  // A/B in one process, interleaved per publication (the container's CPU is shared and
  // noisy): each publication is built twice, once with the markers on and once with them off
  // (their phases emptied), from separate per-connection syncs, in alternating order.
  const phases = vm ? [...vm.phases] : [];
  const views: number[] = [],
    offViews: number[] = [];
  const offSyncs = matches.map((m) => m.state.seats.map(() => new BrSeatSync()));
  const offSights = matches.map(() => new BrSight());
  let bytes = 0,
    offBytes = 0,
    vmBytes = 0,
    sent = 0;
  const heap0 = process.memoryUsage().heapUsed;
  const ticks = Math.round((seconds * 1000) / TICK_MS);
  for (let tick = 0; tick < ticks; tick++) {
    const now = 1000 + tick * TICK_MS;
    for (const [r, m] of matches.entries()) {
      m.state.tick = tick;
      // Driving circles of 60 m at 30 m/s.
      for (const d of m.near) {
        const a = d.ph + (now / 1000) * 0.5;
        d.v.x = d.ox + Math.cos(a) * 60;
        d.v.z = d.oz + Math.sin(a) * 60;
        d.v.yaw = -a;
        d.v.speed = 30;
        const s = m.state.seats[d.v.driver]!;
        s.body.x = d.v.x;
        s.body.z = d.v.z;
      }
      if (tick % 2) continue; // 15 views a second
      const run = (on: boolean) => {
        if (vm) {
          vm.phases.length = 0;
          if (on && !process.env.OFF) vm.phases.push(...phases);
        }
        const syncs = on ? m.syncs : offSyncs[r]!;
        const t0 = performance.now();
        const frame = brViewFrame(m.state);
        let n = 0;
        for (let seat = 0; seat < m.state.seats.length; seat++) {
          const sight = on ? m.sight : offSights[r]!;
          const v = brViewFor(m.state, island.solid, sight, seat, now, syncs[seat], frame) as {
            vm?: number[];
          };
          const text = JSON.stringify(v);
          n += text.length;
          if (on && v.vm) {
            vmBytes += JSON.stringify(v.vm).length + 6;
            sent++;
          }
        }
        (on ? views : offViews).push(performance.now() - t0);
        if (on) bytes += n;
        else offBytes += n;
      };
      if (tick % 4) {
        run(true);
        run(false);
      } else {
        run(false);
        run(true);
      }
    }
  }
  const stat = (a: number[]) => {
    const w = a.slice(Math.floor(a.length * 0.1)).sort((x, y) => x - y);
    return {
      mean: +(w.reduce((s, x) => s + x, 0) / w.length).toFixed(3),
      p95: +pct(w, 0.95).toFixed(2),
      p99: +pct(w, 0.99).toFixed(2),
    };
  };
  const secondsSent = (ticks * TICK_MS) / 1000;
  const per = (b: number) => +(b / secondsSent / 100 / rooms / 1024).toFixed(2);
  return {
    drivers,
    rooms,
    publications: views.length,
    viewMsOn: stat(views),
    viewMsOff: stat(offViews),
    kBpsPerPlayerOn: per(bytes),
    kBpsPerPlayerOff: per(offBytes),
    markerBpsPerPlayer: Math.round(vmBytes / secondsSent / 100 / rooms),
    markerListsPerPlayerPerSec: +(sent / secondsSent / 100 / rooms).toFixed(2),
    heapGrowthMB: +((process.memoryUsage().heapUsed - heap0) / 1048576).toFixed(1),
  };
}
