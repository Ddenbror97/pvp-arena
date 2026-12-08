/**
 * Vehicle lab (headless, vehicle audit 2026-12-08): the real client driving a car and the dirt
 * bike and flying the aircraft itself, with a player's keys on a fixed script, against the
 * in-page match, its snapshots through a connection with latency and jitter, every frame on the
 * lab's own clock (exactly 1000 / fps apart: 60, 120, 144 Hz alike, whatever this machine
 * manages). Every frame the camera and the vehicle as drawn are recorded.
 *
 *   node scripts/br/client-sim/vehicle-lab.mjs [out.json] [--root=<repo>] [--fps=60,144]
 *     [--net=lan,brazil,wifi] [--only=car,plane] [--seconds=8] [--chromium=/path]
 *
 * --root builds another checkout's client (the baseline's): the same script, the same lab.
 *
 * Per scenario, connection and frame rate:
 *   camRough  cm   RMS of the camera path's second difference (a straight glide is 0)
 *   camSnap   n    frames whose camera was 2 cm or more off the line through the frames either
 *                  side (its own pace, a crash's stop and all)
 *   vehRough  cm   the same for the vehicle as drawn
 *   rotRough  °    RMS of the view direction's second difference
 *   subjPx    px   RMS of the vehicle's own jump on screen beyond its smooth motion (1080 lines,
 *                  the view's field); subjPxMax the worst frame
 *   lagMs     ms   from a steering key going down to the first frame the drawn vehicle answers
 *                  (its heading, or the aircraft's bank, 0.05° off the way it was going): mean
 *                  and worst over the presses
 *   frameMs   ms   the frame callbacks' own time on this machine (mean / p95: relative only)
 *   allocKBf  kB   what the page allocated a frame (the heap's rises; this machine, precise)
 */
import { build } from "esbuild";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const arg = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const ROOT = path.resolve(arg("root", path.resolve(HERE, "../../..")));
const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
const exe = arg("chromium", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome");
const SECONDS = Number(arg("seconds", 8));
const FPS = arg("fps", "60,144").split(",").map(Number);
const NETS = {
  lan: { latencyMs: 5, jitterMs: 2 },
  // The owner's own line: Brazil to the US-East match servers (about 130 ms round trip).
  brazil: { latencyMs: 62, jitterMs: 10 },
  wifi: { latencyMs: 60, jitterMs: 45, spikeEvery: 40, spikeMs: 140 },
};
const nets = arg("net", "lan,brazil").split(",");
const only = arg("only")?.split(",");

// The arena's camera and your vehicle as drawn this frame (as the perf lab's build.mjs).
const swaps = [
  [
    "  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 14000);\n",
    "  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 14000);\n  (globalThis as { __labCamera?: unknown }).__labCamera = camera;\n",
  ],
  [
    "    // Others, interpolated on the server's clock, behind it by this connection's delay (a\n",
    "    (globalThis as { __labCarPose?: unknown }).__labCarPose = carPose;\n    // Others, interpolated on the server's clock, behind it by this connection's delay (a\n",
  ],
  [
    "    const plane3d = flight.sample(t, accumulator, dtMs);\n",
    "    const plane3d = flight.sample(t, accumulator, dtMs);\n    (globalThis as { __labPlanePose?: unknown }).__labPlanePose = flight.seat !== null ? plane3d : null;\n",
  ],
];
const js = (
  await build({
    entryPoints: [path.join(ROOT, "scripts/br/client-sim/entry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    alias: { "@": path.join(ROOT, "src") },
    logLevel: "error",
    plugins: [
      {
        name: "vehicle-lab",
        setup(b) {
          b.onLoad({ filter: /src[\\/]lib[\\/]fps[\\/]br[\\/]br-arena\.ts$/ }, (args) => {
            let src = fs.readFileSync(args.path, "utf8");
            for (const [a, c] of swaps) {
              if (!src.includes(a)) throw new Error(`anchor gone: ${a.trim().slice(0, 50)}`);
              src = src.replace(a, c);
            }
            return { loader: "ts", contents: src };
          });
        },
      },
    ],
  })
).outputFiles[0].text;
const html =
  "<!doctype html><meta charset=utf-8><title>Vehicle lab</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block}</style><script type=module src='sim.js'></script>";
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") return res.end(html);
  if (url === "/sim.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  const file = path.join(ROOT, "public", url);
  if (!file.startsWith(path.join(ROOT, "public")) || !fs.existsSync(file))
    return res.writeHead(404).end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({
  executablePath: exe,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--enable-precise-memory-info",
  ],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
await page.addInitScript(() => {
  const gl = WebGL2RenderingContext.prototype;
  for (const name of [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
    "drawRangeElements",
  ]) {
    const real = gl[name];
    gl[name] = function (...args) {
      if (!window.__noDraw) return real.apply(this, args);
    };
  }
  // The lab's clock (as the spectator lab's): frames exactly 1000 / fps apart, the match pumped
  // once a frame as a socket's messages are handled between frames.
  const realNow = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  let virtual = null,
    stepMs = 1000 / 60,
    queue = [],
    waits = [];
  performance.now = () => virtual ?? realNow();
  window.__frameMs = [];
  window.requestAnimationFrame = (f) => {
    if (virtual === null) return realRaf(f);
    queue.push(f);
    return 0;
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    virtual += stepMs;
    window.__clock.each?.(virtual);
    window.sim.pump();
    const run = queue;
    queue = [];
    const a = realNow();
    for (const f of run) f(virtual);
    if (window.__timing) window.__frameMs.push(realNow() - a);
    window.__clock.after?.(virtual);
    if (waits.length) {
      const due = waits.filter((w) => w.at <= virtual);
      waits = waits.filter((w) => w.at > virtual);
      for (const w of due) w.done();
    }
    setTimeout(() => channel.port2.postMessage(0), 0);
  };
  window.__clock = {
    start(fps) {
      stepMs = 1000 / fps;
      if (virtual === null) {
        virtual = realNow();
        channel.port2.postMessage(0);
      }
    },
    wait: (ms) =>
      virtual === null
        ? new Promise((r) => setTimeout(r, ms))
        : new Promise((done) => waits.push({ at: virtual + ms, done })),
  };
});
await page.goto(`http://127.0.0.1:${server.address().port}/?vehicles=1&immortal=1`, {
  waitUntil: "domcontentloaded",
  timeout: 120000,
});
await page.waitForFunction(() => window.sim, null, { timeout: 180000 });
await page.evaluate(() => window.sim.ready);
await page.mouse.click(320, 180);

await page.evaluate(() => {
  const sim = window.sim;
  const I = sim.internals();
  const { state, world, hf, meta } = I;
  const me = state.seats[I.me];
  const wait = (ms) => window.__clock.wait(ms);
  const key = (code, down) =>
    dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, bubbles: true }));
  const held = new Set();
  const hold = (code, down) => {
    if (down === held.has(code)) return;
    if (down) held.add(code);
    else held.delete(code);
    key(code, down);
  };
  const release = () => {
    for (const c of [...held]) hold(c, false);
  };
  const stand = (b, x, z) => {
    Object.assign(b, { phase: "ground", grounded: true, crouched: false, x, z });
    b.vx = b.vz = b.velocityY = 0;
    b.y = world.supportAt(x, z, 0.35, hf.heightAt(x, z) + 1);
  };
  const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
  // The long runway (2.1 km by the military base), as the perf lab drives on.
  const r = [...meta.runways].sort(
    (p, q) =>
      Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]),
  )[0];
  const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
  const dir = [(r.b[0] - r.a[0]) / L, (r.b[1] - r.a[1]) / L];
  const runYaw = yawTo(dir[0], dir[1]);
  const at = (d, side = 0) => [
    r.a[0] + dir[0] * d - dir[1] * side,
    r.a[1] + dir[1] * d + dir[0] * side,
  ];
  const mine = () => (me.vehicle === undefined ? null : state.vehicles[me.vehicle]);
  const pose = (v, [x, z], yaw, speed = 0) =>
    Object.assign(v, {
      x,
      z,
      yaw,
      speed,
      y: world.supportAt(x, z, 0.3, hf.heightAt(x, z) + 1.5),
      pitch: 0,
      roll: 0,
      steer: 0,
      slip: 0,
      vy: 0,
      air: false,
      sus: 0,
      flat: 0,
      drowned: false,
      destroyed: false,
      health: v.maxHealth,
    });
  let parkedAircraft = null;
  const lab = (window.lab = {
    async start(fps) {
      for (let i = 0; i < 400 && state.phase !== "plane"; i++) {
        sim.takeOff();
        await wait(50);
      }
      state.planeAt = sim.clock().clock - 3600000;
      await wait(300);
      // Everyone down; the others still, far off (nothing drives into the lab's runs).
      let k = 0;
      for (const s of state.seats) {
        if (s.seat === me.seat) continue;
        s.bot = false;
        stand(s.body, -4700 + (k % 10) * 4, 4600 + Math.floor(k / 10) * 4);
        k++;
      }
      stand(me.body, ...at(300, 40));
      for (let i = 0; i < 200 && state.phase !== "active"; i++) await wait(50);
      for (let i = 0; i < 100 && !state.aircraft; i++) await wait(50);
      parkedAircraft = { ...state.aircraft };
      window.__noDraw = true;
      sim.net({ hz: 15, seed: 7, manual: true });
      window.__clock.start(fps);
      await wait(6000);
      return { phase: state.phase, aircraft: !!state.aircraft };
    },
    keepAlive() {
      me.kit.hp = 100;
      const v = mine();
      if (v) v.health = v.maxHealth;
      if (state.aircraft && me.cockpit === 0) state.aircraft.health = state.aircraft.maxHealth;
    },
    async out() {
      release();
      if (me.vehicle !== undefined || me.cockpit !== undefined) {
        I.act({ act: "exit" });
        for (let i = 0; i < 40 && (me.vehicle !== undefined || me.cockpit !== undefined); i++)
          await wait(50);
      }
      if (me.cockpit !== undefined) {
        // (Bailed out over the runway: down on the ground again.)
        delete me.cockpit;
      }
      if (state.aircraft) {
        state.aircraft.pilot = state.aircraft.passenger = -1;
        Object.assign(state.aircraft, parkedAircraft, { pilot: -1, passenger: -1 });
      }
      stand(me.body, ...at(300, 40));
      await wait(500);
    },
    /** Into a vehicle of `kind` stood on the runway `d` m along, at `speed`. */
    async drive(kind, d, speed = 0) {
      await lab.out();
      const v = state.vehicles.find((c) => c.kind === kind && !c.destroyed && c.driver < 0);
      pose(v, at(d), runYaw);
      const side = (kind === "bike" ? 0.4 : 0.9) + 0.8;
      stand(me.body, at(d)[0] + Math.cos(runYaw) * side, at(d)[1] - Math.sin(runYaw) * side);
      await wait(400);
      I.act({ act: "enter", id: v.id });
      for (let i = 0; i < 40 && mine() !== v; i++) await wait(50);
      if (mine() !== v) throw new Error(`could not enter the ${kind}`);
      // Up to speed in an instant (the room's own state), the view settled behind.
      pose(v, at(d), runYaw, speed);
      await wait(2500);
      return v;
    },
    /** The aircraft yours, `height` m up over the runway's line at `speed`, level. */
    async fly(height = 400, speed = 54) {
      await lab.out();
      const a = state.aircraft;
      const [x, z] = at(600);
      const h = runYaw;
      stand(me.body, x + 3, z);
      a.pilot = me.seat;
      me.cockpit = 0;
      me.kitVersion++;
      Object.assign(a, {
        x,
        z,
        y: hf.heightAt(x, z) + height,
        qx: 0,
        qy: Math.sin(h / 2),
        qz: 0,
        qw: Math.cos(h / 2),
        vx: -Math.sin(h) * speed,
        vy: 0,
        vz: -Math.cos(h) * speed,
        wx: 0,
        wy: 0,
        wz: 0,
        engine: "running",
        throttle: 0.85,
        rpm: 0.9,
        grounded: false,
        flaps: 0,
        flap: 0,
        health: a.maxHealth,
        destroyed: false,
      });
      await wait(3000);
      return a;
    },
    /** A pickup across the runway `d` m along (to drive into). */
    obstacle(d) {
      const o = state.vehicles.find((c) => c.kind === "pickup" && c !== mine() && c.driver < 0);
      pose(o, at(d), runYaw + Math.PI / 2);
      return o;
    },
    /**
     * Run a script for `seconds`: `keys(t)` gives the keys held `t` ms in (a Set of codes);
     * every frame records the camera and the vehicle as drawn, and the presses of `probe`.
     */
    async run(seconds, keys, probe = ["KeyA", "KeyD"]) {
      const cam = window.__labCamera;
      const frames = [];
      const presses = [];
      window.__frameMs.length = 0;
      const t0 = performance.now();
      const heap = performance.memory;
      let heapLast = heap.usedJSHeapSize,
        allocated = 0;
      window.__clock.each = (now) => {
        lab.keepAlive();
        const want = keys(now - t0);
        for (const c of [...held]) if (!want.has(c)) hold(c, false);
        for (const c of want)
          if (!held.has(c)) {
            if (probe.includes(c)) presses.push(now);
            hold(c, true);
          }
      };
      window.__clock.after = (now) => {
        const u = heap.usedJSHeapSize;
        if (u > heapLast) allocated += u - heapLast;
        heapLast = u;
        const e = cam.matrixWorld.elements;
        const car = window.__labCarPose,
          plane = window.__labPlanePose;
        const v = car ?? plane;
        const bank = plane
          ? Math.atan2(
              -(2 * (plane.qx * plane.qy + plane.qw * plane.qz)),
              1 - 2 * (plane.qx * plane.qx + plane.qz * plane.qz),
            )
          : NaN;
        frames.push([
          now,
          e[12],
          e[13],
          e[14],
          -e[8],
          -e[9],
          -e[10],
          e[0],
          e[1],
          e[2],
          e[4],
          e[5],
          e[6],
          v ? v.x : NaN,
          v ? v.y : NaN,
          v ? v.z : NaN,
          car ? car.yaw : NaN,
          bank,
          cam.fov,
        ]);
      };
      window.__timing = true;
      await wait(seconds * 1000);
      window.__timing = false;
      window.__clock.each = window.__clock.after = null;
      release();
      return { frames, presses, frameMs: window.__frameMs.slice(), allocated };
    },
    net(o) {
      sim.net({ hz: 15, seed: 7, manual: true, ...o });
    },
  });
  void lab;
});

// ---------------------------------------------------------------- the scenarios
const S = (codes) => new Set(codes);
const SCENARIOS = {
  /** At speed, gentle steering: a quarter-second tap a side, every 1.2 s. */
  car: {
    setup: () => window.lab.drive("sedan", 250, 22),
    keys: (t) => {
      const k = ["KeyW"];
      const p = t % 1200;
      if (p < 250) k.push(Math.floor(t / 1200) % 2 ? "KeyA" : "KeyD");
      return k;
    },
  },
  /** Full lock one way then the other, 0.8 s each, at speed. */
  carSharp: {
    setup: () => window.lab.drive("sedan", 250, 20),
    keys: (t) => ["KeyW", Math.floor(t / 800) % 2 ? "KeyA" : "KeyD"],
  },
  /** Into a pickup across the runway at about 20 m/s. */
  carCrash: {
    setup: async () => {
      await window.lab.drive("sedan", 250, 20);
      window.lab.obstacle(330);
    },
    keys: () => ["KeyW"],
  },
  bike: {
    setup: () => window.lab.drive("bike", 250, 22),
    keys: (t) => {
      const k = ["KeyW"];
      const p = t % 1200;
      if (p < 250) k.push(Math.floor(t / 1200) % 2 ? "KeyA" : "KeyD");
      return k;
    },
  },
  bikeCrash: {
    setup: async () => {
      await window.lab.drive("bike", 250, 20);
      window.lab.obstacle(330);
    },
    keys: () => ["KeyW"],
  },
  /** Level at 400 m, the wings rocked: a third of a second of roll a side every 1.5 s. */
  plane: {
    setup: () => window.lab.fly(),
    keys: (t) => {
      const p = t % 1500;
      return p < 330 ? [Math.floor(t / 1500) % 2 ? "KeyA" : "KeyD"] : [];
    },
  },
  /** Straight and level, hands off. */
  planeLevel: { setup: () => window.lab.fly(), keys: () => [] },
};
const names = Object.keys(SCENARIOS).filter((n) => !only || only.some((o) => n.startsWith(o)));

// ---------------------------------------------------------------- the measures
const rms = (a) => (a.length ? Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length) : 0);
const len = (v) => Math.hypot(v[0], v[1], v[2]);
function measure({ frames, presses, frameMs, allocated }) {
  const n = frames.length;
  const P = frames.map((f) => [f[1], f[2], f[3]]);
  const V = frames.map((f) => [f[13], f[14], f[15]]);
  const F = frames.map((f) => [f[4], f[5], f[6]]);
  const second = (A, i) => [0, 1, 2].map((k) => A[i + 1][k] - 2 * A[i][k] + A[i - 1][k]);
  const cam = [],
    veh = [],
    rot = [],
    px = [];
  let snaps = 0;
  for (let i = 1; i + 1 < n; i++) {
    const d = len(second(P, i)) * 100;
    cam.push(d);
    if (d / 2 >= 2) snaps++;
    if (Number.isFinite(V[i - 1][0]) && Number.isFinite(V[i + 1][0]))
      veh.push(len(second(V, i)) * 100);
    rot.push(len(second(F, i)) * (180 / Math.PI));
    // The vehicle on screen: across and up over along, in px of 1080 lines.
    const scr = (j) => {
      const f = frames[j];
      const dx = f[13] - f[1],
        dy = f[14] - f[2],
        dz = f[15] - f[3];
      const along = dx * f[4] + dy * f[5] + dz * f[6];
      if (!(along > 0.5)) return null;
      const k = 540 / Math.tan((f[18] / 2) * (Math.PI / 180));
      return [
        ((dx * f[7] + dy * f[8] + dz * f[9]) / along) * k,
        ((dx * f[10] + dy * f[11] + dz * f[12]) / along) * k,
      ];
    };
    const a = scr(i - 1),
      b = scr(i),
      c = scr(i + 1);
    if (a && b && c) px.push(Math.hypot(c[0] - 2 * b[0] + a[0], c[1] - 2 * b[1] + a[1]));
  }
  // Steering key to the drawn vehicle: the first frame after a press whose heading (a car's
  // yaw, the aircraft's bank) is 0.05° off the line of the two frames before the press.
  const lags = [];
  const angle = (f) => (Number.isFinite(f[16]) ? f[16] : f[17]);
  for (const t of presses) {
    const i0 = frames.findIndex((f) => f[0] >= t);
    if (i0 < 2) continue;
    const a = angle(frames[i0 - 2]),
      b = angle(frames[i0 - 1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const rate = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    for (let i = i0; i < Math.min(n, i0 + 60); i++) {
      const want = b + rate * (i - i0 + 1);
      const got = angle(frames[i]);
      if (
        Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))) >
        (0.05 * Math.PI) / 180
      ) {
        lags.push(frames[i][0] - t);
        break;
      }
    }
  }
  const sorted = [...frameMs].sort((x, y) => x - y);
  const top = (a) => (a.length ? Math.max(...a) : 0);
  return {
    frames: n,
    camRough: +rms(cam).toFixed(3),
    camMax: +top(cam).toFixed(2),
    camSnap: snaps,
    vehRough: +rms(veh).toFixed(3),
    vehMax: +top(veh).toFixed(2),
    rotRough: +rms(rot).toFixed(4),
    subjPx: +rms(px).toFixed(3),
    subjPxMax: +top(px).toFixed(2),
    lagMs: lags.length ? +(lags.reduce((s, v) => s + v, 0) / lags.length).toFixed(1) : null,
    lagMax: lags.length ? +Math.max(...lags).toFixed(1) : null,
    presses: presses.length,
    frameMs: sorted.length
      ? [
          +(sorted.reduce((s, v) => s + v, 0) / sorted.length).toFixed(2),
          +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
        ]
      : null,
    allocKBf: +(allocated / 1024 / Math.max(1, n)).toFixed(1),
  };
}

const results = [];
const firstFps = FPS[0];
console.log("start", JSON.stringify(await page.evaluate((fps) => window.lab.start(fps), firstFps)));
for (const fps of FPS) {
  await page.evaluate((fps) => window.__clock.start(fps), fps);
  for (const net of nets) {
    await page.evaluate((o) => window.lab.net(o), NETS[net]);
    for (const name of names) {
      const s = SCENARIOS[name];
      await page.evaluate(`(${s.setup.toString()})()`);
      const rec = await page.evaluate(
        ({ seconds, keys }) => {
          const script = (0, eval)(`(${keys})`);
          return window.lab.run(seconds, (t) => new Set(script(t)));
        },
        { seconds: SECONDS, keys: s.keys.toString() },
      );
      const m = { name, fps, net, ...measure(rec) };
      results.push(m);
      console.log(JSON.stringify(m));
    }
  }
}
if (out) fs.writeFileSync(out, JSON.stringify({ root: ROOT, results }, null, 1));
await browser.close();
server.close();
