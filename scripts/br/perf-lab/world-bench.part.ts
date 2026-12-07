// ---------------------------------------------------------------- perf lab: world bench
import { doorOwners as labDoorOwners } from "@/lib/fps/br/doors";
import { MINE_TUNNELS as LAB_TUNNELS, tunnelLine as labTunnelLine } from "@/lib/fps/br/mine-layout";
import { MAP_COLUMNS as LAB_COLUMNS, WORLD_HALF as LAB_HALF } from "@/lib/fps/br/world";
// Appended to the explorer's entry by scripts/br/perf-lab/build.mjs (it reads the entry's
// locals). `labWorld.run(plan)` draws each scene item at a fixed render size and records, per
// frame: the script's time to select and submit it (CPU), the GPU's time for it (timer query),
// and per batch of 10 frames the wall time to the end of the GPU's work (throughput, the frame
// time an uncapped loop would get). Results go to `window.__lab` (poll it: a run takes minutes).
type LabItem =
  | {
      name: string;
      kind: "pan";
      at: [number, number];
      eye?: number;
      pitch?: number;
      frames?: number;
    }
  | {
      name: string;
      kind: "fly";
      from: [number, number];
      to: [number, number];
      agl: number;
      pitch?: number;
      frames?: number;
      aloft?: boolean;
    }
  // A full turn from an exact eye position (a room, a tunnel, a roof, a bridge's deck).
  | { name: string; kind: "stand"; at: [number, number, number]; pitch?: number; frames?: number };
type LabPlan = { size: [number, number]; items: LabItem[]; label?: string };
const labOut: Record<string, unknown> = {};
(window as unknown as { __lab: unknown }).__lab = labOut;
// The explorer's own timer would nest queries inside ours (one per target at a time).
gpu.begin = () => {};
gpu.end = () => {};
const labPct = (a: number[], p: number) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return +s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(2);
};
/** Open ground near (x, z): not inside anything, nothing overhead, on the terrain. */
function labSpot(x: number, z: number) {
  for (let i = 0; i < 3000; i++) {
    const r = i === 0 ? 0 : 4 + i * 0.8,
      a = i * 2.39996;
    const px = x + Math.cos(a) * r,
      pz = z + Math.sin(a) * r;
    const g = groundAt(px, pz);
    if (g < 1) continue;
    if (solid.blocked(px, g + 0.1, pz, 1.8, 0.6)) continue;
    if (Math.abs(solid.supportAt(px, pz, 0.35, g + 80) - g) > 0.3) continue;
    return [px, g, pz] as const;
  }
  return [x, groundAt(x, z), z] as const;
}
async function labRun(plan: LabPlan) {
  await ready;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  pixelRatioOverride = 1;
  benchSize = plan.size;
  resize();
  const px = new Uint8Array(4);
  const sync = () => {
    gl.finish();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  const results: Record<string, unknown> = {};
  labOut[plan.label ?? `${plan.size[0]}x${plan.size[1]}`] = results;
  const fog = scene.fog as THREE.Fog;
  for (const item of plan.items) {
    const frames = item.frames ?? 240;
    const pose: Array<() => void> = [];
    // Where the item was measured from (its first frame's eye), for the record.
    let eye: number[] = [];
    if (item.kind === "pan" || item.kind === "stand") {
      const [x, y, z] =
        item.kind === "stand"
          ? item.at
          : (([px, g, pz]) => [px, g + (item.eye ?? 1.62), pz])(labSpot(item.at[0], item.at[1]));
      eye = [x, y, z];
      for (let f = 0; f < frames; f++) {
        const yaw = (f / frames) * Math.PI * 2;
        const pitch = item.pitch ?? -0.05;
        pose.push(() => {
          camera.position.set(x, y, z);
          camera.rotation.set(pitch, yaw, 0, "YXZ");
        });
      }
    } else {
      eye = [item.from[0], item.agl, item.from[1]];
      for (let f = 0; f < frames; f++) {
        const t = f / (frames - 1);
        const x = item.from[0] + (item.to[0] - item.from[0]) * t,
          z = item.from[1] + (item.to[1] - item.from[1]) * t;
        const yaw = Math.atan2(-(item.to[0] - item.from[0]), -(item.to[1] - item.from[1]));
        pose.push(() => {
          camera.position.set(x, Math.max(groundAt(x, z), 0) + item.agl, z);
          camera.rotation.set(item.pitch ?? -0.35, yaw, 0, "YXZ");
        });
      }
    }
    // The game's fog aloft (br-arena: farther haze in the plane and under the canopy).
    const aloft = item.kind === "fly" && (item.aloft ?? item.agl > 100);
    fog.near = aloft ? 3240 : 1800;
    fog.far = aloft ? 12350 : 9500;
    camera.fov = 70;
    camera.near = 0.1;
    camera.updateProjectionMatrix();
    // Warm-up: the first pose's LODs, then the route once untimed (shaders and uploads). How
    // long that took is the place's first visit (`warmMs`: models and textures still to come
    // are waited for, a third of a second at a time, while any arrive).
    const warm0 = performance.now();
    pose[0]!();
    camera.updateMatrixWorld();
    islandScene.update(camera, true);
    for (let i = 0; i < frames; i += 4) {
      pose[i]!();
      camera.updateMatrixWorld();
      draw();
      if (i % 40 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    for (let k = 0, had = -1; k < 30; k++) {
      const now = renderer.info.memory.textures + renderer.info.memory.geometries;
      if (now === had) break;
      had = now;
      await new Promise((r) => setTimeout(r, 330));
      for (let i = 0; i < frames; i += 24) {
        pose[i]!();
        camera.updateMatrixWorld();
        draw();
      }
    }
    sync();
    const warmMs = Math.round(performance.now() - warm0);
    const cpu: number[] = [],
      gpuMs: number[] = [],
      batch: number[] = [],
      calls: number[] = [],
      select: number[] = [],
      tris: number[] = [];
    const queries: WebGLQuery[] = [];
    let disjoints = 0,
      unavailable = 0;
    let t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      pose[f]!();
      camera.updateMatrixWorld();
      const q = ext ? gl.createQuery() : null;
      if (q && ext) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const c0 = performance.now();
      const s = draw();
      cpu.push(performance.now() - c0);
      if (q && ext) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        queries.push(q);
      }
      calls.push(s.calls as number);
      select.push(s.selectMs as number);
      tris.push(s.triangles as number);
      if (f % 10 === 9) {
        sync();
        const t = performance.now();
        batch.push((t - t0) / 10);
        // Collect finished queries (all are, after the finish).
        // (A disjoint flag — the GPU's clock changed, e.g. a power state — is counted, not
        // used to drop the batch: some drivers raise it often.)
        if (ext && (gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean)) disjoints++;
        // (Results can lag the finish on some drivers: collected in order as they come.)
        while (queries.length && gl.getQueryParameter(queries[0]!, gl.QUERY_RESULT_AVAILABLE)) {
          const qq = queries.shift()!;
          gpuMs.push((gl.getQueryParameter(qq, gl.QUERY_RESULT) as number) / 1e6);
          gl.deleteQuery(qq);
        }
        // Yield to the page now and then (the tab stays responsive), outside the timing.
        if (f % 60 === 59) await new Promise((r) => setTimeout(r, 0));
        t0 = performance.now();
      }
    }
    // The last results: a few more tasks for them to arrive, then the rest are counted lost.
    for (let k = 0; k < 40 && queries.length; k++) {
      await new Promise((r) => setTimeout(r, 25));
      while (queries.length && gl.getQueryParameter(queries[0]!, gl.QUERY_RESULT_AVAILABLE)) {
        const qq = queries.shift()!;
        gpuMs.push((gl.getQueryParameter(qq, gl.QUERY_RESULT) as number) / 1e6);
        gl.deleteQuery(qq);
      }
    }
    unavailable = queries.length;
    for (const qq of queries.splice(0)) gl.deleteQuery(qq);
    // The GPU's time by where the view points: eight parts of the turn (a route: of its way).
    const dir =
      gpuMs.length === frames
        ? Array.from({ length: 8 }, (_, k) =>
            labPct(gpuMs.slice((k * frames) >> 3, ((k + 1) * frames) >> 3), 0.5),
          )
        : null;
    results[item.name] = {
      at: eye.map((v) => +v.toFixed(1)),
      warmMs,
      gpuDir: dir,
      frameMs: labPct(batch, 0.5),
      frameP95: labPct(batch, 0.95),
      frameMax: labPct(batch, 1),
      fps: batch.length ? +(1000 / labPct(batch, 0.5)!).toFixed(1) : null,
      gpuMs: labPct(gpuMs, 0.5),
      gpuP95: labPct(gpuMs, 0.95),
      gpuMax: labPct(gpuMs, 1),
      cpuMs: labPct(cpu, 0.5),
      cpuP95: labPct(cpu, 0.95),
      selectMs: labPct(select, 0.5),
      selectP95: labPct(select, 0.95),
      calls: labPct(calls, 0.5),
      callsMax: labPct(calls, 1),
      mtris: +((labPct(tris, 0.5) ?? 0) / 1e6).toFixed(2),
      mtrisMax: +((labPct(tris, 1) ?? 0) / 1e6).toFixed(2),
      gpuSamples: gpuMs.length,
      disjoints,
      unavailable,
      timerQuery: !!ext,
    };
  }
  results["_"] = {
    size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    tier,
    msaa: sceneTarget ? (tier === "low" ? 0 : 4) : gl.getParameter(gl.SAMPLES),
    depth: sceneTarget ? "reversed" : "log",
    programs: renderer.info.programs?.length ?? 0,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
    heapMB: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
      ? +(
          (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize /
          1048576
        ).toFixed(0)
      : null,
  };
  return results;
}
/**
 * The whole island as a plan (final performance audit, 2026-12-07: "The entire map must
 * receive coverage"): every named location from its middle, its busiest block and its edge;
 * rooms behind the doors of each location's largest buildings; every cell of the tactical
 * map's A–J / 1–10 grid; the roadside buildings, bridges, shores and summits between the
 * locations; the mine's tunnels; and the island from the air. `only`: the groups wanted
 * ("poi", "room", "grid", "site", "mine", "air"); `frames`: a turn's frames outside the
 * locations' own (120).
 */
function labMapPlan({ only, frames = 120 }: { only?: string[]; frames?: number } = {}): LabItem[] {
  const items: LabItem[] = [];
  const want = (g: string) => !only || only.includes(g);
  const layout = islandScene.island.layout;
  const doorSet = islandScene.island.doors;
  const sizeOf = (model: string) => islandScene.manifest.models[model]?.size ?? [0, 0, 0];
  /** Open ground under open sky near (x, z) and no further off than `reach`, or null. */
  const land = (x: number, z: number, reach: number) => {
    for (let i = 0; i < 2500; i++) {
      const r = i === 0 ? 0 : 4 + i * 0.8,
        a = i * 2.39996;
      const px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r;
      if (Math.abs(px - x) > reach || Math.abs(pz - z) > reach) continue;
      const g = groundAt(px, pz);
      if (g < 1 || solid.blocked(px, g + 0.1, pz, 1.8, 0.6)) continue;
      if (Math.abs(solid.supportAt(px, pz, 0.35, g + 80) - g) > 0.3) continue;
      return [px, g, pz] as const;
    }
    return null;
  };
  if (want("poi"))
    for (const p of meta.pois) {
      items.push({ name: `poi|${p.id}|centre`, kind: "pan", at: [p.x, p.z] });
      // Its busiest 80 m (the most placements).
      const cells = new Map<string, { n: number; x: number; z: number }>();
      for (const q of layout) {
        if (q.poi !== p.id) continue;
        const k = `${Math.floor(q.x / 80)}:${Math.floor(q.z / 80)}`;
        const c = cells.get(k) ?? { n: 0, x: 0, z: 0 };
        c.n++;
        c.x += q.x;
        c.z += q.z;
        cells.set(k, c);
      }
      let best: { n: number; x: number; z: number } | null = null;
      for (const c of cells.values()) if (!best || c.n > best.n) best = c;
      if (best)
        items.push({
          name: `poi|${p.id}|dense`,
          kind: "pan",
          at: [best.x / best.n, best.z / best.n],
        });
      // Its edge on the side of the island's middle: the location seen as one arrives.
      const d = Math.hypot(p.x, p.z) || 1;
      items.push({
        name: `poi|${p.id}|edge`,
        kind: "pan",
        at: [p.x - (p.x / d) * p.radius * 0.75, p.z - (p.z / d) * p.radius * 0.75],
        frames,
      });
    }
  if (want("room")) {
    // Behind a door of each location's two largest buildings: 3 m in, under its roof.
    const owner = labDoorOwners(layout, doorSet);
    for (const p of meta.pois) {
      const byBuilding = new Map<number, number>();
      for (const d of doorSet.doors) {
        const at = owner[d.id]!;
        if (at < 0 || layout[at]!.poi !== p.id || byBuilding.has(at)) continue;
        byBuilding.set(at, d.id);
      }
      const largest = [...byBuilding.keys()]
        .sort((a, b) => {
          const sa = sizeOf(layout[a]!.model),
            sb = sizeOf(layout[b]!.model);
          return sb[0]! * sb[1]! * sb[2]! - sa[0]! * sa[1]! * sa[2]!;
        })
        .slice(0, 2);
      for (const at of largest) {
        const d = doorSet.doors[byBuilding.get(at)!]!;
        for (const side of [3, -3]) {
          const x = d.x + (d.along === "z" ? side : 0),
            z = d.z + (d.along === "x" ? side : 0);
          if (solid.blocked(x, d.y0 + 0.1, z, 1.8, 0.4)) continue;
          if (solid.supportAt(x, z, 0.35, d.y0 + 80) - d.y0 < 2.2) continue;
          items.push({
            name: `room|${p.id}|${layout[at]!.model}`,
            kind: "stand",
            at: [x, d.y0 + 1.62, z],
            frames,
          });
          break;
        }
      }
    }
  }
  if (want("grid"))
    for (let row = 0; row < 10; row++)
      for (let col = 0; col < 10; col++) {
        const x = -LAB_HALF + 500 + col * 1000,
          z = -LAB_HALF + 500 + row * 1000;
        const cell = `${LAB_COLUMNS[col]}${row + 1}`;
        const at = land(x, z, 480);
        // (A cell with no ground is the sea: its water from a swimmer's eye.)
        items.push(
          at
            ? { name: `grid|${cell}|land`, kind: "stand", at: [at[0], at[1] + 1.62, at[2]], frames }
            : { name: `grid|${cell}|sea`, kind: "stand", at: [x, 0.6, z], frames },
        );
      }
  if (want("site")) {
    // The buildings between the locations, by model: the first two of each kind far apart.
    const kinds: Array<[string, RegExp]> = [
      ["gas-station", /^gas-forecourt$/],
      ["motel", /motel/],
      ["villa", /villa/],
      ["rail-depot", /^rail-depot$/],
      ["lighthouse", /lighthouse/],
      ["power", /^(substation|power-station|transformer-yard|pylon)$/],
      ["farm", /^barn$/],
      ["pier", /pier|jetty|boathouse/],
    ];
    for (const [kind, re] of kinds) {
      const seen: Array<[number, number]> = [];
      for (const q of layout) {
        if (!re.test(q.model) || seen.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 600))
          continue;
        seen.push([q.x, q.z]);
        items.push({ name: `site|${kind}|${seen.length}`, kind: "pan", at: [q.x, q.z], frames });
        if (seen.length === 3) break;
      }
    }
    for (const b of meta.bridges)
      items.push({
        name: `site|bridge|${b.id}`,
        kind: "stand",
        at: [(b.a[0] + b.b[0]) / 2, b.deck + 1.62, (b.a[1] + b.b[1]) / 2],
        frames,
      });
    for (const w of meta.waterBodies)
      items.push({
        name: `site|shore|${w.id}`,
        kind: "pan",
        at: [(w.bounds[0] + w.bounds[2]) / 2, (w.bounds[1] + w.bounds[3]) / 2],
        frames,
      });
    for (const r of meta.rivers) {
      const m = r.points[r.points.length >> 1]!;
      items.push({ name: `site|river|${r.id}`, kind: "pan", at: [m[0], m[1]], frames });
    }
    for (const [i, q] of (meta.perches ?? []).slice(0, 3).entries())
      items.push({
        name: `site|summit|${i + 1}`,
        kind: "stand",
        at: [q.x, q.y + 1.62, q.z],
        frames,
      });
    // The top of the tallest thing in Skyline Residences and Downtown.
    for (const id of ["skyline", "downtown"]) {
      const p = meta.pois.find((q) => q.id === id);
      if (!p) continue;
      let top = { y: -Infinity, x: p.x, z: p.z };
      for (const q of layout) {
        if (q.poi !== id) continue;
        const y = solid.supportAt(q.x, q.z, 0.35, 1000);
        if (y > top.y) top = { y, x: q.x, z: q.z };
      }
      items.push({
        name: `site|rooftop|${id}`,
        kind: "stand",
        at: [top.x, top.y + 1.62, top.z],
        frames,
      });
    }
    // The roads between the locations, as driven: along the longest six, at speed.
    const roads = [...meta.roads]
      .map((r) => ({
        r,
        len: r.points.reduce(
          (s, q, i) =>
            i ? s + Math.hypot(q[0] - r.points[i - 1]![0], q[1] - r.points[i - 1]![1]) : 0,
          0,
        ),
      }))
      .sort((a, b) => b.len - a.len)
      .slice(0, 6);
    for (const [i, { r }] of roads.entries()) {
      const a = r.points[0]!,
        b = r.points[Math.min(r.points.length - 1, 40)]!;
      items.push({
        name: `site|road|${i + 1}`,
        kind: "fly",
        from: [a[0], a[1]],
        to: [b[0], b[1]],
        agl: 1.4,
        pitch: -0.03,
        frames,
        aloft: false,
      });
    }
  }
  if (want("mine")) {
    // The middle of the six longest tunnels, on their own floors.
    const lines = LAB_TUNNELS.map((t) => ({ id: t.id, line: labTunnelLine(t) }))
      .sort((a, b) => b.line.length - a.line.length)
      .slice(0, 6);
    for (const { id, line } of lines) {
      const q = line[line.length >> 1]!;
      items.push({ name: `mine|${id}`, kind: "stand", at: [q[0], q[2] + 1.62, q[1]], frames });
    }
  }
  if (want("air")) {
    const H = LAB_HALF * 0.86;
    // The plane's height across the island both ways, and the canopy's over the towns.
    items.push({
      name: "air|plane|west-east",
      kind: "fly",
      from: [-H, 0],
      to: [H, 0],
      agl: 600,
      frames: 240,
    });
    items.push({
      name: "air|plane|north-south",
      kind: "fly",
      from: [0, -H],
      to: [0, H],
      agl: 600,
      frames: 240,
    });
    for (const id of [
      "downtown",
      "northstar-town",
      "millhaven",
      "riverwood",
      "island-airfield",
      "iron-peaks",
    ]) {
      const p = meta.pois.find((q) => q.id === id);
      if (!p) continue;
      const d = Math.hypot(p.x, p.z) || 1;
      const from: [number, number] = [p.x - (p.x / d) * 900, p.z - (p.z / d) * 900];
      items.push({
        name: `air|canopy-250|${id}`,
        kind: "fly",
        from,
        to: [p.x, p.z],
        agl: 250,
        frames,
      });
      items.push({
        name: `air|canopy-60|${id}`,
        kind: "fly",
        from,
        to: [p.x, p.z],
        agl: 60,
        pitch: -0.2,
        frames,
      });
    }
  }
  return items;
}
(window as unknown as { labWorld: unknown }).labWorld = {
  ready,
  run: labRun,
  mapPlan: labMapPlan,
  spot: (x: number, z: number) => (labSpot(x, z) as readonly number[]).slice(),
  pois: () => meta.pois.map((p) => ({ id: p.id, x: p.x, z: p.z, r: p.radius })),
  info: () => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?",
      tier,
      loadMs: (window as unknown as { loadMs?: number }).loadMs,
      depth: sceneTarget ? "reversed" : "log",
    };
  },
};
