import * as THREE from "three";
import { cloneAuthoredModel, retainAuthoredAsset } from "../authored-assets";
import type { Vector } from "../collision";
import type { GameMap } from "../maps/types";
import { ARENA_MODELS } from "../model-assets";
import { cellBurning, puffRadius, smokePhase } from "./effects";
import { simStart, simTo, type Impact, type NadeSim } from "./physics";
import { GRENADES, GRENADE_TYPES, type GrenadeType } from "./rules";
import type { Detonation, Projectile, PublicGrenadeWorld } from "./world";
import { flightCorrectionDecay } from "./flight-presentation";
import { drawBlast, drawFire, FIRE_SCORCH_MS, SCORCH_S } from "./grenade-fx";

/**
 * Grenades in the world, for every client: flights (replayed with the server's own deterministic
 * physics from each throw's start), the flying spoon, HE blasts, smoke clouds and fires.
 *
 * Draw cost is fixed and small: the grenades are pooled meshes (a few per type), and every
 * effect is one of two instanced sprite meshes: soft sprites (smoke, dust; normal blending) and
 * glow sprites (flames, the blast's flash and sparks; additive). The smoke sprites sit on exactly
 * the puffs the server uses for sight checks (effects.ts), dense enough that the sight lines the
 * server blocks look opaque here too; there is no quality setting that thins them.
 * Everything is created (and so compiled) up front; nothing new is compiled mid-round.
 */
const MAX_SOFT = 7000;
const MAX_GLOW = 6600;
const POOL = 4;

export type WorldGrenadeSound = {
  kind:
    | "bounce"
    | "bounce-can"
    | "spoon"
    | "he"
    | "smoke"
    | "smoke-hiss"
    | "fire"
    | "fire-crackle"
    | "fizzle";
  at: Vector;
};

export function createGrenadeWorldView(scene: THREE.Scene, map: GameMap) {
  const asset = retainAuthoredAsset(ARENA_MODELS.grenades);
  const root = new THREE.Group();
  root.name = "grenades-world";
  scene.add(root);
  const noise = makeNoiseTexture();
  const uniforms = {
    uTime: { value: 0 },
    uNoise: { value: noise },
    uCamera: { value: new THREE.Vector3() },
  };
  const soft = makeSprites(MAX_SOFT, softMaterial(uniforms));
  const glow = makeSprites(MAX_GLOW, glowMaterial(uniforms));
  soft.mesh.name = "grenade-soft-sprites";
  glow.mesh.name = "grenade-glow-sprites";
  root.add(soft.mesh, glow.mesh);
  // In-smoke veil: when the eye is inside a cloud, a grey screen-filling quad (drawn last).
  const veil = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: 0xb4b8b6,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  );
  veil.name = "grenade-smoke-veil";
  veil.renderOrder = 999;
  veil.frustumCulled = false;
  root.add(veil);

  type Pooled = { object: THREE.Object3D; type: GrenadeType; busy: boolean; lever: THREE.Object3D };
  const pools: Record<GrenadeType, Pooled[]> = { he: [], smoke: [], fire: [] };
  const spoons: { object: THREE.Object3D; busy: boolean }[] = [];
  let instance: ReturnType<typeof cloneAuthoredModel> | undefined;
  let loaded = false,
    stopped = false;
  const PARK = new THREE.Vector3(0, -500, 0);
  const ready = asset.ready
    .then((gltf) => {
      if (stopped) return;
      instance = cloneAuthoredModel(gltf.scene);
      for (const type of GRENADE_TYPES) {
        const model = instance.root.getObjectByName(`GR_${type}`)!;
        const pin = instance.root.getObjectByName(`GR_${type}_Pin`)!;
        const lever = instance.root.getObjectByName(`GR_${type}_Lever`)!;
        pin.visible = false; // pulled before the throw
        for (let i = 0; i < POOL; i++) {
          const object = i === 0 ? model : model.clone(true);
          object.removeFromParent();
          object.position.copy(PARK);
          object.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              o.castShadow = true;
              o.receiveShadow = false;
            }
          });
          root.add(object);
          pools[type].push({
            object,
            type,
            busy: false,
            lever: object.getObjectByName(`GR_${type}_Lever`) ?? lever,
          });
        }
        // Flying spoons: the lever alone.
        for (let i = 0; i < 2; i++) {
          const spoon = new THREE.Group();
          const copy = lever.clone(true);
          copy.position.set(0, 0, 0);
          spoon.add(copy);
          spoon.position.copy(PARK);
          root.add(spoon);
          spoons.push({ object: spoon, busy: false });
        }
      }
      loaded = true;
    })
    .catch((error) => console.warn("Grenade models unavailable.", error));

  type Flight = {
    p: Projectile;
    sim: NadeSim;
    pooled: Pooled | null;
    /** Visual offset (m) that decays to 0: a predicted flight handed over to the server's. */
    offset: THREE.Vector3;
    /** First frames blend from the hand (the viewmodel's release point). */
    from: THREE.Vector3 | null;
    spin: THREE.Vector3;
    impacts: number;
    seen: number;
    predicted: boolean;
    own: boolean;
  };
  const flights = new Map<number, Flight>();
  const predictedFlights: Flight[] = [];
  type Spoon = { sim: NadeSim; at: number; slot: (typeof spoons)[number]; spin: number };
  const flyingSpoons: Spoon[] = [];
  type Blast = { at: number; x: number; y: number; z: number; seed: number };
  const blasts: Blast[] = [];
  /** Fires seen, kept after the world drops them while their scorch fades (grenade-fx.ts). */
  const burnt = new Map<number, { at: number; cells: number[] }>();
  const spent = new Map<number, Pooled>(); // smoke cans lying where they popped
  const sounds: WorldGrenadeSound[] = [];
  let shake = 0;

  const take = (type: GrenadeType) => {
    const free = pools[type].find((p) => !p.busy);
    if (free) free.busy = true;
    return free ?? null;
  };
  const give = (pooled: Pooled | null) => {
    if (!pooled) return;
    pooled.busy = false;
    pooled.lever.visible = true;
    pooled.object.position.copy(PARK);
  };
  const flight = (p: Projectile, predicted: boolean): Flight => ({
    p,
    sim: simStart({ x: p.o[0], y: p.o[1], z: p.o[2] }, { x: p.v[0], y: p.v[1], z: p.v[2] }),
    pooled: null,
    offset: new THREE.Vector3(),
    from: null,
    spin: spinAxis(p),
    impacts: 0,
    seen: 0,
    predicted,
    own: predicted,
  });

  const q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    forward = new THREE.Vector3();

  function placeFlight(f: Flight, serverNow: number, dt: number) {
    const age = Math.max(0, (serverNow - f.p.at) / 1000);
    simTo(f.sim, map, age, (impact: Impact) => {
      f.impacts++;
      if (impact.speed > 1.2)
        sounds.push({
          kind: f.p.type === "he" ? "bounce" : "bounce-can",
          at: { x: impact.x, y: impact.y, z: impact.z },
        });
    });
    const s = f.sim;
    if (!f.pooled) {
      f.pooled = take(f.p.type);
      if (f.pooled) {
        f.pooled.lever.visible = false;
        launchSpoon(f, serverNow);
      }
    }
    const object = f.pooled?.object;
    if (!object) return;
    // Between fixed steps: carry on along the velocity (no collision inside one 8 ms step).
    const frac = s.rest ? 0 : age - s.n * GRENADES.physics.step;
    v.set(
      s.x + s.vx * frac,
      s.y + s.vy * frac - 0.5 * GRENADES.physics.gravity * frac * frac,
      s.z + s.vz * frac,
    );
    v.add(f.offset);
    if (f.from && age < 0.1) v.lerpVectors(f.from, v, age / 0.1);
    object.position.copy(v);
    // Apply the preserved position first, then close the discrepancy for the next frame.
    f.offset.multiplyScalar(
      flightCorrectionDecay(f.offset.length(), Math.hypot(s.vx, s.vy, s.vz), dt, s.rest),
    );
    // Tumble while flying; at rest, lying on its side.
    if (s.rest)
      object.quaternion
        .setFromAxisAngle(X_AXIS, Math.PI / 2)
        .premultiply(q.setFromAxisAngle(Y_AXIS, f.p.id * 1.7));
    else object.quaternion.setFromAxisAngle(f.spin, age * (8 + (f.p.id % 5)));
  }

  function launchSpoon(f: Flight, serverNow: number) {
    const slot = spoons.find((s) => !s.busy);
    if (!slot) return;
    slot.busy = true;
    const kick = 1.5 + (f.p.id % 3) * 0.4;
    flyingSpoons.push({
      slot,
      at: serverNow,
      spin: 20 + (f.p.id % 7),
      sim: simStart(
        { x: f.p.o[0], y: f.p.o[1] + 0.05, z: f.p.o[2] },
        {
          x: f.p.v[0] * 0.25 + kick * 0.6,
          y: f.p.v[1] * 0.25 + 2.2,
          z: f.p.v[2] * 0.25 - kick * 0.3,
        },
      ),
    });
    sounds.push({ kind: "spoon", at: { x: f.p.o[0], y: f.p.o[1], z: f.p.o[2] } });
  }

  return {
    root,
    ready,
    get loaded() {
      return loaded;
    },
    /** The local player's own throw, predicted until the server's arrives (`seat`'s next throw). */
    predict(p: Projectile, fromHand: THREE.Vector3 | null) {
      // A low-latency confirmation may arrive one input tick before local release presentation.
      for (const f of flights.values())
        if (f.own && f.p.type === p.type && Math.abs(f.p.at - p.at) < 600) return;
      const f = flight(p, true);
      f.from = fromHand?.clone() ?? null;
      predictedFlights.push(f);
    },
    /** A throw from the server (event or state). Takes over a predicted flight of the owner's. */
    adopt(p: Projectile, own: boolean, serverNow: number) {
      if (flights.has(p.id)) return;
      const f = flight(p, false);
      f.own = own;
      if (own) {
        const i = predictedFlights.findIndex((x) => x.p.type === p.type);
        if (i >= 0) {
          const old = predictedFlights.splice(i, 1)[0]!;
          // Keep the predicted mesh where it is drawn and ease onto the server's path.
          simTo(f.sim, map, Math.max(0, (serverNow - p.at) / 1000));
          f.pooled = old.pooled;
          if (old.pooled) {
            const age = Math.max(0, (serverNow - p.at) / 1000);
            const frac = f.sim.rest ? 0 : age - f.sim.n * GRENADES.physics.step;
            f.offset
              .copy(old.pooled.object.position)
              .sub(
                new THREE.Vector3(
                  f.sim.x + f.sim.vx * frac,
                  f.sim.y + f.sim.vy * frac - 0.5 * GRENADES.physics.gravity * frac * frac,
                  f.sim.z + f.sim.vz * frac,
                ),
              );
          }
          // The hand-to-world blend already happened on the prediction. Replaying it here
          // lerps the released grenade back towards the hand on confirmation.
          f.from = old.pooled ? null : old.from;
        }
      }
      flights.set(p.id, f);
    },
    /** A detonation from the server: the blast, the pop, the burst. */
    detonate(d: Detonation, serverNow: number, listener: Vector | null) {
      const f = flights.get(d.id);
      if (f) {
        if (d.type === "smoke" && f.pooled) {
          // The spent can stays where it popped while the cloud lasts.
          spent.set(d.id, f.pooled);
          f.pooled.object.position.set(d.x, d.y, d.z);
          f.pooled = null;
        }
        give(f.pooled);
        flights.delete(d.id);
      }
      const at = { x: d.x, y: d.y, z: d.z };
      if (d.type === "he") {
        blasts.push({ at: d.at, x: d.x, y: d.y, z: d.z, seed: d.id });
        sounds.push({ kind: "he", at });
        if (listener) {
          const dist = Math.hypot(listener.x - d.x, listener.y - d.y, listener.z - d.z);
          shake = Math.max(shake, Math.max(0, 1 - dist / 14));
        }
      } else if (d.type === "smoke") sounds.push({ kind: "smoke", at });
      else sounds.push({ kind: d.dud ? "fizzle" : "fire", at });
      void serverNow;
    },
    /** Sounds since the last call (bounces, spoons, blasts…), with world positions. */
    drainSounds() {
      return sounds.splice(0);
    },
    /** Camera shake amplitude (0–1) from nearby blasts, decaying. */
    get shake() {
      return shake;
    },
    /**
     * Draw everything at `serverNow` (server ms). `world` is the snapshot's public grenade world;
     * flights not yet known from events are adopted from it (late join, missed events).
     */
    update(
      serverNow: number,
      world: PublicGrenadeWorld | undefined,
      camera: THREE.Camera,
      dt: number,
      owner?: number | null,
    ) {
      if (!loaded) return;
      uniforms.uTime.value = (serverNow % 600000) / 1000;
      camera.getWorldPosition(uniforms.uCamera.value);
      shake *= Math.exp(-dt / 0.18);
      // ------------------------------------------------ flights
      const live = new Set<number>();
      for (const p of world?.flying ?? []) {
        live.add(p.id);
        if (!flights.has(p.id)) this.adopt(p, p.owner === owner, serverNow);
      }
      for (const [id, f] of flights) {
        f.seen++;
        // Gone from the world without a detonation we saw (missed event, round reset).
        if (!live.has(id) && world && f.seen > 3 && serverNow - f.p.at > 300) {
          give(f.pooled);
          flights.delete(id);
          continue;
        }
        placeFlight(f, serverNow, dt);
      }
      for (let i = predictedFlights.length - 1; i >= 0; i--) {
        const f = predictedFlights[i]!;
        // A prediction the server never confirmed (refused, or the event was lost) fades out.
        if (serverNow - f.p.at > 1200) {
          give(f.pooled);
          predictedFlights.splice(i, 1);
          continue;
        }
        placeFlight(f, serverNow, dt);
      }
      for (let i = flyingSpoons.length - 1; i >= 0; i--) {
        const s = flyingSpoons[i]!;
        const age = (serverNow - s.at) / 1000;
        if (age > 1.5) {
          s.slot.busy = false;
          s.slot.object.position.copy(PARK);
          flyingSpoons.splice(i, 1);
          continue;
        }
        simTo(s.sim, map, age);
        s.slot.object.position.set(s.sim.x, s.sim.y, s.sim.z);
        if (!s.sim.rest)
          s.slot.object.quaternion
            .setFromAxisAngle(Y_AXIS, age * s.spin)
            .multiply(q.setFromAxisAngle(X_AXIS, age * s.spin * 0.7));
      }
      // Spent smoke cans: until their cloud is gone.
      const clouds = new Set((world?.smokes ?? []).map((s) => s.id));
      for (const [id, pooled] of spent)
        if (!clouds.has(id)) {
          give(pooled);
          spent.delete(id);
        }

      // ------------------------------------------------ sprites
      soft.begin();
      glow.begin();
      const eye = uniforms.uCamera.value;
      let veilAlpha = 0;
      for (const smoke of world?.smokes ?? []) {
        const phase = smokePhase(smoke, serverNow);
        if (phase.age < 0 || phase.over) continue;
        const puffs = smoke.puffs;
        const ground = puffs[1]! - GRENADES.smoke.spacing * 0.55;
        for (let i = 0; i < phase.count; i++) {
          const r = puffRadius(i, phase.total, phase.age, phase.fade);
          if (r <= 0.02) continue;
          const x = puffs[i * 3]!,
            y = puffs[i * 3 + 1]!,
            z = puffs[i * 3 + 2]!;
          const edge = 1 - (i / phase.total) * 0.2;
          const alpha = phase.density * edge;
          const shade =
            0.66 + 0.26 * Math.min(1, Math.max(0, (y - ground) / GRENADES.smoke.height));
          const seed = (smoke.id * 31 + i * 7.13) % 97;
          // Two sprites per puff, jittered, slightly larger than the puff (soft edges).
          for (let k = 0; k < 2; k++) {
            const jx = (hash(seed + k * 3.1) - 0.5) * 0.35,
              jy = (hash(seed + k * 5.7) - 0.5) * 0.25,
              jz = (hash(seed + k * 9.3) - 0.5) * 0.35;
            soft.push(
              x + jx,
              y + jy,
              z + jz,
              // A little larger than the puff: the cloud never looks smaller than what the
              // server's sight test blocks.
              r * 2.9,
              alpha * 0.72,
              seed + k,
              0,
              shade,
              shade,
              shade * 1.02,
            );
          }
          const dx = eye.x - x,
            dy = eye.y - y,
            dz = eye.z - z;
          if (dx * dx + dy * dy + dz * dz < r * r) veilAlpha += 0.5 * phase.density;
        }
        // The canister still pouring at the base.
        if (phase.fade < 0.5)
          soft.push(puffs[0]!, ground + 0.15, puffs[2]!, 0.6, 0.5, smoke.id, 0, 0.86, 0.86, 0.88);
      }
      // Fires and HE blasts (grenade-fx.ts, shared with the battle royale).
      const t = uniforms.uTime.value;
      const burning = new Set<number>();
      for (const fire of world?.fires ?? []) {
        burning.add(fire.id);
        if (!burnt.has(fire.id)) burnt.set(fire.id, { at: fire.at, cells: fire.cells });
        drawFire(
          soft,
          glow,
          {
            id: fire.id,
            cells: fire.cells,
            age: serverNow - fire.at,
            lit: (i) => cellBurning(fire, i, serverNow),
            eye,
          },
          t,
        );
      }
      for (const [id, fire] of burnt) {
        if (burning.has(id)) continue;
        const age = serverNow - fire.at;
        // (Its scorch alone: a fire the world dropped has burnt out, or the round reset.)
        if (age > GRENADES.fire.durationMs + FIRE_SCORCH_MS || age < 0) burnt.delete(id);
        else
          drawFire(
            soft,
            glow,
            {
              id,
              cells: fire.cells,
              age: Math.max(age, GRENADES.fire.durationMs),
              lit: () => false,
            },
            t,
          );
      }
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]!;
        const age = (serverNow - b.at) / 1000;
        if (age > SCORCH_S) {
          blasts.splice(i, 1);
          continue;
        }
        drawBlast(soft, glow, b.x, b.y, b.z, b.seed, age);
      }
      // Dense smoke fully masks world particles. Avoid thousands of overlapping fragments
      // behind the opaque veil; all simulation/sound and outside-cloud rendering continue.
      const masked = veilAlpha >= 1;
      soft.end(masked);
      glow.end(masked);
      // Inside a cloud: everything beyond arm's length is grey.
      const veilMaterial = veil.material as THREE.MeshBasicMaterial;
      veilMaterial.opacity = Math.min(1, veilAlpha);
      veil.visible = veilMaterial.opacity > 0.01;
      if (veil.visible) {
        camera.getWorldDirection(forward);
        veil.position.copy(eye).addScaledVector(forward, 0.2);
        camera.getWorldQuaternion(veil.quaternion);
        veil.scale.setScalar(2);
        veil.updateMatrix();
      }
      root.updateMatrixWorld(true);
    },
    /** Forget everything (round reset; the snapshot carries the new world). */
    reset() {
      for (const f of flights.values()) give(f.pooled);
      for (const f of predictedFlights) give(f.pooled);
      for (const p of spent.values()) give(p);
      flights.clear();
      predictedFlights.length = 0;
      spent.clear();
      blasts.length = 0;
      burnt.clear();
      for (const s of flyingSpoons) {
        s.slot.busy = false;
        s.slot.object.position.copy(PARK);
      }
      flyingSpoons.length = 0;
      shake = 0;
    },
    dispose() {
      stopped = true;
      instance?.dispose();
      soft.dispose();
      glow.dispose();
      veil.geometry.dispose();
      (veil.material as THREE.Material).dispose();
      noise.dispose();
      asset.release();
      root.removeFromParent();
    },
  };
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const hash = (x: number) => {
  const s = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function spinAxis(p: Projectile) {
  // Tumble about an axis across the flight (a thrown grenade rotates end over end).
  const v = new THREE.Vector3(p.v[0], 0, p.v[2]);
  if (v.lengthSq() < 1e-6) v.set(1, 0, 0);
  return new THREE.Vector3(-v.z, 0, v.x).normalize();
}

/** A soft, cloudy blob (fractal value noise in a radial falloff), shared by every sprite. */
export function makeNoiseTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const lattice = (x: number, y: number, s: number) =>
    hash((((x % s) + s) % s) * 57.3 + (((y % s) + s) % s) * 113.1 + s);
  const smooth = (x: number, y: number, s: number) => {
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      fx = x - x0,
      fy = y - y0;
    const u = fx * fx * (3 - 2 * fx),
      w = fy * fy * (3 - 2 * fy);
    const a = lattice(x0, y0, s),
      b = lattice(x0 + 1, y0, s),
      c = lattice(x0, y0 + 1, s),
      d = lattice(x0 + 1, y0 + 1, s);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let n = 0,
        amp = 0.5;
      for (let o = 0, s = 4; o < 4; o++, s *= 2, amp *= 0.5)
        n += amp * smooth((x / size) * s, (y / size) * s, s);
      const dx = x / size - 0.5,
        dy = y / size - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const fall = Math.max(0, 1 - r);
      const i = (y * size + x) * 4;
      data[i] = Math.round(n * 255);
      data[i + 1] = Math.round(smoothstep(0.15, 0.85, n) * 255);
      data[i + 2] = Math.round(fall * 255);
      data[i + 3] = Math.round(Math.min(1, smoothstep(0, 0.55, fall) * (0.45 + n)) * 255);
    }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Instanced camera-facing sprites: per instance position, size, alpha, seed, mode, colour. */
export function makeSprites(capacity: number, material: THREE.ShaderMaterial) {
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.setAttribute("uv", quad.getAttribute("uv"));
  const pos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const data = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  for (const a of [pos, data, color]) a.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("iPos", pos);
  geometry.setAttribute("iData", data);
  geometry.setAttribute("iColor", color);
  // One invisible instance so the program compiles with the scene at load.
  geometry.instanceCount = 1;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  let n = 0;
  return {
    mesh,
    begin() {
      n = 0;
    },
    push(
      x: number,
      y: number,
      z: number,
      size: number,
      alpha: number,
      seed: number,
      mode: number,
      r: number,
      g: number,
      b: number,
    ) {
      if (n >= capacity || alpha <= 0.002 || size <= 0) return;
      pos.array[n * 3] = x;
      pos.array[n * 3 + 1] = y;
      pos.array[n * 3 + 2] = z;
      data.array[n * 4] = size;
      data.array[n * 4 + 1] = alpha;
      data.array[n * 4 + 2] = seed;
      data.array[n * 4 + 3] = mode;
      color.array[n * 3] = r;
      color.array[n * 3 + 1] = g;
      color.array[n * 3 + 2] = b;
      n++;
    },
    end(masked = false) {
      geometry.instanceCount = masked ? 0 : n;
      mesh.visible = !masked && n > 0;
      if (!mesh.visible) return;
      for (const a of [pos, data, color]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    },
    dispose() {
      geometry.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}

const SPRITE_VERTEX = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iData;
attribute vec3 iColor;
uniform float uTime;
uniform vec3 uCamera;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
varying float vSeed;
varying float vMode;
varying float vLit;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
void main() {
  float size = iData.x;
  float mode = iData.w;
  vUv = uv;
  vAlpha = iData.y;
  vColor = iColor;
  vSeed = iData.z;
  vMode = mode;
  vLit = 0.0;
  vec3 world;
  if (mode < 0.5 || mode > 2.5) {
    // Facing the camera, turned by the seed (and slowly with time) so repeats never align.
    // (3: a billow, lit from above: vLit is how high up the sprite this corner is, on screen,
    // whatever its turn.)
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    // (A billow only leans a little: its texture's up stays the screen's, for the light.)
    float a = mode > 2.5
      ? (fract(iData.z * 0.37) - 0.5) * 0.5 + sin(uTime * 0.3 + iData.z) * 0.08
      : iData.z * 2.4 + uTime * (0.05 + fract(iData.z * 0.37) * 0.08);
    vec2 p = vec2(cos(a) * position.x - sin(a) * position.y, sin(a) * position.x + cos(a) * position.y);
    vLit = p.y;
    world = iPos + (right * p.x + up * p.y) * size;
    // A puff around the eye fades out before its quad sweeps through the near plane (the
    // in-smoke veil has taken over by then): no hard-edged sheet turning with the view.
    vAlpha *= smoothstep(0.2 * size, 0.35 * size, distance(uCamera, iPos));
  } else if (mode < 1.5) {
    // Upright flame: turns about the vertical toward the camera, base on the point.
    vec3 toCam = uCamera - iPos;
    vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
    world = iPos + right * position.x * size * 1.1 + vec3(0.0, (position.y + 0.5) * size * 1.25, 0.0);
    // Standing in the fire, the flames at the lens fade before they fill the screen (one
    // tongue a metre off is a wall of orange): the ones round your feet stay.
    vAlpha *= smoothstep(0.35, 1.05, distance(uCamera, iPos + vec3(0.0, size * 0.6, 0.0)));
  } else {
    // Flat on the ground (a glow).
    world = iPos + vec3(position.x * size, 0.03, -position.y * size);
  }
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // Battle royale draws with a logarithmic depth buffer (a no-op elsewhere).
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

export function softMaterial(uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    name: "grenade-soft-sprite",
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader: SPRITE_VERTEX,
    fragmentShader: /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
varying float vSeed;
varying float vMode;
varying float vLit;
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  // Churning inside: the noise drifts against the sprite's own falloff.
  vec2 drift = vec2(uTime * 0.03 + vSeed * 0.13, -uTime * 0.05 + vSeed * 0.29);
  vec4 shape = texture2D(uNoise, vUv);
  float churn = texture2D(uNoise, vUv * 0.7 + drift).r;
  float a;
  vec3 color;
  if (vMode > 2.5) {
    // A billow (blast smoke, dust, a fire's smoke): lumps on lumps, each lit from above
    // (lighter where the noise falls away upwards, darker beneath; the sprite's top lighter
    // than its foot), as a real plume reads: not a soft grey disc.
    vec2 q = vUv * 0.9 + vec2(vSeed * 0.37, vSeed * 0.11) + drift * 0.5;
    float h = texture2D(uNoise, q).r;
    float hUp = texture2D(uNoise, q + vec2(0.0, 0.06)).r;
    float fine = texture2D(uNoise, q * 2.3 + vec2(0.0, -uTime * 0.04)).r;
    // (4: a softer billow, dust and a fire's smoke: rounder edges, gentler light.)
    float soft4 = step(3.5, vMode);
    float body = shape.b * (0.35 + 0.85 * h + 0.3 * fine);
    a = smoothstep(0.16 - 0.08 * soft4, 0.62 + 0.15 * soft4, body) * vAlpha;
    // Thinner towards the foot: where a sprite meets the floor no hard line shows.
    a *= 0.4 + 0.6 * smoothstep(-0.5, 0.05, vLit);
    if (a < 0.01) discard;
    float light = 0.7 + vLit * 0.5 + ((h - hUp) * 3.2 + (fine - 0.5) * 0.3) * (1.0 - 0.55 * soft4);
    color = vColor * clamp(light, 0.38, 1.35);
  } else {
    a = shape.a * (0.7 + 0.6 * churn) * vAlpha;
    if (a < 0.01) discard;
    color = vColor * (0.88 + 0.2 * churn);
  }
  gl_FragColor = vec4(color, min(1.0, a));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // The sprites face the camera: the back-face pass three adds for blended double-sided
    // materials draws nothing, and costs a program lookup (see blended-once.ts).
    forceSinglePass: true,
    fog: true,
  });
}

/** Flames (mode 1, upright, base on the point) and glows (mode 0) in one additive draw. */
export function glowMaterial(uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    name: "grenade-glow-sprite",
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader: SPRITE_VERTEX,
    fragmentShader: /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
varying float vSeed;
varying float vMode;
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float a;
  vec3 color = vColor;
  if (vMode > 0.5 && vMode < 1.5) {
    // A flame: a tongue with a rounded root, widest a quarter of the way up, wavering and
    // breaking into licks towards its tip; white-yellow at the root, orange, then the tip
    // colour (a deep red), dimmer as it thins. (smoothstep needs edge0 < edge1: inverted.)
    float y = vUv.y;
    float n = texture2D(uNoise, vec2(vUv.x * 0.8 + vSeed * 0.31, y * 0.6 - uTime * 1.6)).r;
    float m = texture2D(uNoise, vec2(vUv.x * 1.7 - vSeed * 0.17, y * 1.25 - uTime * 2.5)).g;
    float f = texture2D(uNoise, vec2(vUv.x * 2.6 + vSeed * 0.53, y * 2.0 - uTime * 3.6)).r;
    float sway = ((n - 0.5) * 0.5 + (f - 0.5) * 0.18 + sin(uTime * 2.3 + vSeed) * 0.05) * y * 1.2;
    float prof = 0.4 * sqrt(clamp(y * 4.0, 0.0, 1.0)) * (1.0 - 0.75 * smoothstep(0.15, 0.95, y));
    float off = abs(vUv.x - 0.5 + sway);
    float column = 1.0 - smoothstep(prof * 0.3, prof + 0.03, off);
    // Several tips across a broad flame, each rising and falling on its own.
    float tips = texture2D(uNoise, vec2(vUv.x * 1.9 + vSeed * 0.71, uTime * 0.9 + vSeed)).r;
    float rise = y + (m - 0.5) * 0.45 + n * 0.2 + (tips - 0.5) * 0.55;
    float height = 1.0 - smoothstep(0.3, 0.95, rise);
    float licks = mix(1.0, smoothstep(0.32, 0.6, f + m * 0.35), smoothstep(0.35, 0.85, y));
    a = column * height * licks * vAlpha * (0.6 + 0.4 * m);
    float heat = clamp(1.0 - rise * 1.1 + column * 0.15, 0.0, 1.0) *
      (1.0 - 0.3 * clamp(off / max(prof, 0.01), 0.0, 1.0));
    vec3 flame = mix(vec3(1.0, 0.4, 0.07), vec3(1.0, 0.7, 0.3), smoothstep(0.6, 0.98, heat));
    color = mix(vColor, flame, smoothstep(0.1, 0.55, heat)) * (0.5 + 0.42 * heat);
    if (a < 0.004) discard;
    gl_FragColor = vec4(color, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    // Half light, half cover: a flame glows over the floor (pure cover left it a dull, pale
    // smear on sand) yet still reads against a bright wall (pure light bleached it white).
    gl_FragColor.rgb *= gl_FragColor.a;
    gl_FragColor.a *= 0.5;
    return;
  } else {
    vec4 shape = texture2D(uNoise, vUv);
    float n = texture2D(uNoise, vUv * 0.8 + vec2(vSeed * 0.21, uTime * 0.2)).r;
    a = shape.b * shape.b * (0.6 + 0.6 * n) * vAlpha;
    color *= 1.5;
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Light added to what is behind: fog hides it (fades it out). Mixed toward the fog's colour
  // as a surface is, the fog's blue was added to every glow too (purple fire in a hazy map).
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  // Premultiplied additive flash/sparks: alpha zero leaves the destination unchanged.
  gl_FragColor.rgb *= gl_FragColor.a;
  gl_FragColor.a = 0.0;
}
`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    // Flames absorb the bright floor behind them; pure addition bleaches them white.
    // Alpha-zero flash/sparks stay additive in the same instanced draw.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    fog: true,
  });
}
