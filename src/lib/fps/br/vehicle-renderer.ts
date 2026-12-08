import * as THREE from "three";

import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ModelManifest } from "./props-renderer";
import type { EngineSource } from "./vehicle-audio";
import { spec, VEHICLES, type Vehicle, type VehicleKind } from "./vehicles";
import { mergeParts } from "./merge-parts";
import { buildFarGeometry, drawnFar, farVehicleMaterial } from "./vehicle-lod";
import { VehicleRows } from "./vehicle-rows";
import { createHealthBar, type HealthBar } from "./vehicle-health-bar";

/**
 * Vehicles on screen: the drivable models (public/fps/br/models/vehicles.glb: a sedan, a 4x4,
 * a lifted pickup and a dirt bike, CC BY), placed from the server's rows (interpolated) or, for
 * the one you drive, from your own prediction. Presentation only (owner, 2026-11-08: "some
 * feeling"): the wheels roll with the speed and the front ones steer, and the body sits on soft
 * springs — it squats as it pulls away, dives under braking and leans out of a turn or a slide
 * — while the simulation's box stays where it is. Wrecks sit dark and still. Until the file
 * loads (or if it fails) the island's own car models and a motorbike built in code stand in.
 *
 * Draw calls (vehicle-lod.ts, GPU audit 2026-11-28): a body's parts that share a material are
 * one mesh, and a vehicle far off is one instance of its kind's whole model in a single mesh.
 */
const KINDS: readonly VehicleKind[] = ["sedan", "suv", "pickup", "bike"];
const CONDITIONS = ["good", "used", "damaged"] as const;
const isWheel = (o: THREE.Object3D) => o.name.startsWith("wheel-");
/** Far instances a kind has room for (a match parks about 200 vehicles of four kinds). */
const FAR_CAPACITY = 256;

function buildBike() {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.6, metalness: 0.4 });
  const paint = new THREE.MeshStandardMaterial({
    color: 0x7a2b22,
    roughness: 0.45,
    metalness: 0.3,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xb8bcc2,
    roughness: 0.25,
    metalness: 0.9,
  });
  const tyre = new THREE.TorusGeometry(0.31, 0.085, 8, 18).rotateY(Math.PI / 2);
  for (const z of [-0.72, 0.72]) {
    const w = new THREE.Mesh(tyre, dark);
    w.position.set(0, 0.39, z);
    w.name = z < 0 ? "wheel-front" : "wheel-rear";
    g.add(w);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10).rotateZ(Math.PI / 2),
      chrome,
    );
    hub.position.copy(w.position);
    g.add(hub);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 1.1), dark);
  frame.position.set(0, 0.62, 0.02);
  frame.rotation.x = 0.12;
  g.add(frame);
  const tank = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16, 0.34, 4, 10).rotateX(Math.PI / 2),
    paint,
  );
  tank.position.set(0, 0.86, -0.2);
  g.add(tank);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.55), dark);
  seat.position.set(0, 0.86, 0.32);
  g.add(seat);
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 0.36), chrome);
  engine.position.set(0, 0.52, 0.02);
  g.add(engine);
  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), chrome);
  fork.position.set(0, 0.72, -0.62);
  fork.rotation.x = -0.35;
  g.add(fork);
  const bar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.68, 6).rotateZ(Math.PI / 2),
    dark,
  );
  bar.position.set(0, 1.07, -0.5);
  g.add(bar);
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.08, 12).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xfff3c8, emissive: 0x665f40, roughness: 0.2 }),
  );
  lamp.position.set(0, 0.98, -0.66);
  g.add(lamp);
  const exhaust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.05, 0.7, 8).rotateX(Math.PI / 2),
    chrome,
  );
  exhaust.position.set(0.17, 0.44, 0.42);
  g.add(exhaust);
  const fender = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.5), paint);
  fender.position.set(0, 0.76, 0.75);
  g.add(fender);
  return g;
}

/**
 * Where the driver sits in each model (vehicle frame: nose −z, +x right, tyres at y 0), measured
 * from vehicles.glb: the hips on the seat, the feet on the pedals or pegs, the hands at nine and
 * three on the steering wheel (its centre, radius and the column's tilt back from upright) or on
 * the handlebar grips. `drop` lowers the character's hips to sitting; `lean` tips the upper body
 * forward (the bike's rider over the bars) or back (a negative lean: reclined in a low sedan).
 */
type Rider = {
  hip: [number, number, number];
  drop: number;
  lean: number;
  foot: [number, number, number];
} & (
  | { wheel: { at: [number, number, number]; r: number; tilt: number } }
  | { grips: { at: [number, number, number]; half: number } }
);
export const RIDERS: Record<VehicleKind, Rider> = {
  sedan: {
    hip: [-0.38, 0.47, 0.16],
    drop: 0.5,
    lean: -0.12,
    foot: [0.16, -0.12, -0.74],
    wheel: { at: [-0.38, 0.79, -0.32], r: 0.15, tilt: 0.5 },
  },
  suv: {
    hip: [-0.4, 0.9, 0.34],
    drop: 0.5,
    lean: 0,
    foot: [0.16, -0.28, -0.66],
    wheel: { at: [-0.4, 1.21, -0.13], r: 0.16, tilt: 0.45 },
  },
  pickup: {
    hip: [-0.32, 1.07, 0.04],
    drop: 0.5,
    lean: 0,
    foot: [0.16, -0.26, -0.68],
    wheel: { at: [-0.31, 1.36, -0.4], r: 0.16, tilt: 0.45 },
  },
  bike: {
    hip: [0, 1.0, 0.22],
    drop: 0.12,
    lean: 0.34,
    foot: [0.21, -0.6, -0.16],
    // The grips' rubber (vehicles.glb): 0.29 to 0.45 m out, its axis 1.19 m up and 0.28 m
    // ahead of the hubs' middle (measured 2026-12-01; it was 0.36 m, the fists 8 cm ahead of it).
    grips: { at: [0, 1.19, -0.28], half: 0.37 },
  },
};
/** The character's hip height standing (character space); seated it is this less `drop`. */
const STAND_HIP = 0.95;
export type SeatedPose = {
  drop: number;
  lean: number;
  foot: [number, number, number];
  handL: [number, number, number];
  handR: [number, number, number];
  /** Fists round a bar (authored-character.ts): the fingers' and the backs' ways. */
  grip?: { fingers: [number, number, number]; back: [number, number, number] };
};

/**
 * Where the driver's character root sits in a vehicle of `kind` (vehicle frame) and the sat pose
 * (character space), the hands on a car's wheel turning with the steering (`steer` −1…1).
 */
export function riderPose(
  kind: VehicleKind,
  steer: number,
): { at: [number, number, number]; pose: SeatedPose } {
  const R = RIDERS[kind];
  const hipUp = STAND_HIP - R.drop;
  const rx = R.hip[0],
    ry = R.hip[1] - hipUp,
    rz = R.hip[2];
  let handL: [number, number, number], handR: [number, number, number];
  let grip: SeatedPose["grip"];
  if ("wheel" in R) {
    const { at, r, tilt } = R.wheel;
    // Nine and three, turned with the wheel (a right turn is clockwise as the driver sees it).
    const a = -steer * 1.5;
    const hand = (theta: number): [number, number, number] => [
      at[0] - rx + r * Math.cos(theta),
      at[1] - ry + r * Math.sin(theta) * Math.cos(tilt),
      at[2] - rz + r * Math.sin(theta) * Math.sin(tilt) + 0.03,
    ];
    handR = hand(a);
    handL = hand(Math.PI + a);
  } else {
    const { at, half } = R.grips;
    // Owner, 2026-12-01: "hands not grippen motorbike" (a hand in the air off the end of the
    // bars). The hands turned with the steering about the head tube, but the bike's bars are
    // part of its body in vehicles.glb and do not turn (only the front wheel does): at a slow
    // full lock a hand was 15 cm off the grip. They stay on the bars as drawn, closed round
    // them (the grip at the fist's centre, not at the wrist): fingers forward over the bar and
    // a little down, the backs of the hands up and a little forward.
    handR = [at[0] - rx + half, at[1] - ry, at[2] - rz];
    handL = [at[0] - rx - half, at[1] - ry, at[2] - rz];
    grip = { fingers: [0, -0.35, -1], back: [0, 1, -0.35] };
  }
  return {
    at: [rx, ry, rz],
    pose: {
      drop: R.drop,
      lean: R.lean,
      foot: [R.foot[0], R.hip[1] + R.foot[1] - ry, R.foot[2]],
      handL,
      handR,
      ...(grip ? { grip } : {}),
    },
  };
}

export function createVehicleRenderer(
  scene: THREE.Scene,
  loader: GLTFLoader,
  manifest: ModelManifest,
  base = "/",
) {
  const root = new THREE.Group();
  scene.add(root);
  const templates = new Map<VehicleKind, THREE.Object3D>();
  /** Wheel radius per kind (m), from the model's fit data, for the rolling. */
  const radii = new Map<VehicleKind, number>();
  const standInBike = buildBike();
  mergeParts(standInBike, isWheel);
  templates.set("bike", standInBike);
  const stand = Promise.all(
    (["sedan", "suv", "pickup"] as const).map(async (k) => {
      const m = manifest.models[spec(k).model];
      if (!m) return;
      try {
        const g = (await loader.loadAsync(m.lods[0]!.file)).scene;
        // The island's car models lie along x: turn them so the length runs along z.
        const holder = new THREE.Group();
        g.rotation.y = Math.PI / 2;
        holder.add(g);
        mergeParts(holder, isWheel);
        if (!templates.has(k) || !templates.get(k)!.userData["drivable"]) templates.set(k, holder);
      } catch {
        // Fallback below: a plain box of the right size.
      }
    }),
  );
  const drivable = loader
    .loadAsync(new URL("fps/br/models/vehicles.glb", base).href)
    .then((g) => {
      for (const k of KINDS) {
        const node = g.scene.getObjectByName(k);
        if (!node) continue;
        node.removeFromParent();
        node.position.set(0, 0, 0);
        node.userData["drivable"] = true;
        const fit = node.userData["fit"] as { radius?: number } | undefined;
        if (fit?.radius) radii.set(k, fit.radius);
        node.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = true;
        });
        // Body and wheels in a holder: the springs move the body, the wheels stay on the road.
        const holder = new THREE.Group();
        holder.userData["drivable"] = true;
        const body = new THREE.Group();
        body.name = "body";
        holder.add(body);
        const wheels: THREE.Object3D[] = [];
        for (const child of [...node.children])
          if (child.name.startsWith("wheel-")) wheels.push(child);
          else body.add(child);
        for (const w of wheels) holder.add(w);
        // One mesh per material in the body and in each wheel (vehicle-lod.ts).
        mergeParts(body);
        for (const w of wheels) mergeParts(w);
        templates.set(k, holder);
      }
    })
    .catch(() => {
      // The stand-ins stay.
    });
  // Far off, a vehicle is one instance of its kind's model as a single mesh (vehicle-lod.ts):
  // every far vehicle of a kind is one draw call, the wrecks of that kind another.
  const farMaterial = farVehicleMaterial();
  type Far = {
    live: THREE.InstancedMesh;
    wreck: THREE.InstancedMesh;
    /** The model's bounding sphere, in its own frame (for the view test). */
    centre: THREE.Vector3;
    radius: number;
  };
  const far = new Map<VehicleKind, Far>();
  const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 1 });
  function buildFar() {
    for (const kind of KINDS) {
      const template = templates.get(kind);
      if (!template || far.has(kind)) continue;
      const geometry = buildFarGeometry(template);
      const sphere = geometry.boundingSphere!;
      const instanced = (material: THREE.Material, name: string) => {
        const mesh = new THREE.InstancedMesh(geometry, material, FAR_CAPACITY);
        mesh.name = name;
        mesh.count = 0;
        // (Each instance is tested against the view in `present`; the mesh as a whole is not.)
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        root.add(mesh);
        return mesh;
      };
      far.set(kind, {
        live: instanced(farMaterial, `br-vehicles-far-${kind}`),
        wreck: instanced(wreckMat, `br-vehicles-far-${kind}-wreck`),
        centre: sphere.center.clone(),
        radius: sphere.radius,
      });
    }
  }
  /**
   * What a vehicle is first drawn with close by, in the scene from the start and never shown, so
   * the loading screen's shader compile takes it (remaining-work pass, 2026-12-07): each kind's
   * near model (the vehicles are clones of the templates and share their materials), a wreck's
   * material on a plain mesh, and the health bar's sprites. Left out, the first car within reach
   * compiled its body, glass, plates and decals in the frame it appeared in: four programs for
   * the police car, 28 to 77 ms a frame on the owner's two GPUs, and the first wreck and the
   * first damaged car one more each.
   */
  const warm = new THREE.Group();
  warm.name = "br-vehicles-warm";
  const warmBar = createHealthBar();
  warm.visible = false;
  root.add(warm);
  const ready = Promise.all([stand, drivable]).then(() => {
    buildFar();
    for (const template of new Set(templates.values())) warm.add(template.clone(true));
    warm.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wreckMat), warmBar.mesh);
  });
  const posed = { x: 0, y: 0, z: 0, kind: "sedan" as VehicleKind, speed: 0 };
  /** The room's time of the newest snapshot applied. */
  let lastAt = -Infinity;
  type Shown = {
    object: THREE.Object3D;
    kind: VehicleKind;
    /** The speed it is drawn with this frame (m/s). */
    drawnSpeed: number;
    /** The newest row (prompts, prediction resets, the bar). */
    b: number[];
    /** Its rows on the room's clock (vehicle-rows.ts): see `apply`. */
    rows: VehicleRows;
    wrecked: boolean;
    /** Presentation: wheel roll angle, last speed, and the body's spring (pitch, roll). */
    spin: number;
    lastSpeed: number;
    lastYaw: number;
    sp: number;
    spv: number;
    sr: number;
    srv: number;
    /** The sprung body (cars; null: a stand-in) and the steering shown. */
    body: THREE.Object3D | null;
    steer: number;
    /** The police car's light bar (own materials, flashing while someone drives it). */
    lights: THREE.MeshStandardMaterial[] | null;
    /** Drawn as its kind's far model this frame (`present`). */
    far: boolean;
    bar?: HealthBar;
  };
  const shown = new Map<number, Shown>();
  /**
   * The rows as vehicles, and the rows themselves, made again only when a snapshot changes them
   * (vehicle audit, 2026-12-08). `asVehicles` was called for every predicted step, every frame's
   * preview and every snapshot while driving, and made an object of 21 fields for every vehicle
   * within 1.1 km each time: thousands a second for the collector to clear while you drive.
   */
  let asVehiclesCache: Vehicle[] | null = null;
  let rowsCache: number[][] | null = null;
  const rowVehicle = (b: number[]): Vehicle => ({
    id: b[0]!,
    kind: KINDS[b[1]!] ?? "sedan",
    condition: CONDITIONS[b[13]!] ?? "good",
    x: b[2]!,
    y: b[3]!,
    z: b[4]!,
    yaw: b[5]!,
    pitch: b[6]!,
    roll: b[7]!,
    speed: b[8]!,
    health: b[9]!,
    maxHealth: b[10]!,
    driver: b[11]!,
    destroyed: b[12] === 1,
    steer: b[14] ?? 0,
    slip: b[15] ?? 0,
    flat: b[16] ?? 0,
    vy: b[17] ?? 0,
    air: b[18] === 1,
    drowned: b[19] === 1,
    sus: b[20] ?? 0,
  });
  const viewProjection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const bounds = new THREE.Sphere();
  const eyeAt = new THREE.Vector3();
  // Health bars over damaged vehicles (owner, 2026-11-11: "a car/bike should have like a life
  // bar to see when it will explode"), within BAR_RANGE m, hidden at full health; since
  // 2026-12-08 the pill of vehicle-health-bar.ts ("upgrade vicels health bar to more mordern").
  const BAR_RANGE = 70;
  function healthBar(s: { object: THREE.Object3D; bar?: HealthBar }) {
    if (s.bar) return s.bar;
    const bar = createHealthBar();
    bar.mesh.visible = false;
    root.add(bar.mesh);
    s.bar = bar;
    return bar;
  }
  function make(kind: VehicleKind) {
    const t = templates.get(kind);
    if (t) return t.clone(true);
    const s = spec(kind);
    return new THREE.Mesh(
      new THREE.BoxGeometry(s.width, s.height * 0.8, s.length).translate(
        0,
        s.height * 0.4 + 0.3,
        0,
      ),
      new THREE.MeshStandardMaterial({ color: 0x55606a }),
    );
  }
  /** The light bar's red and blue lenses with materials of their own, or null (not a police car). */
  function lightBar(object: THREE.Object3D) {
    const found: THREE.MeshStandardMaterial[] = [];
    for (const name of ["lightbar-red", "lightbar-blue"]) {
      // By the node's name, or the material's (a lens merged with others of its material:
      // merge-parts.ts).
      const node =
        object.getObjectByName(name) ??
        (() => {
          let lens: THREE.Object3D | undefined;
          object.traverse((o) => {
            if (!lens && o instanceof THREE.Mesh && (o.material as THREE.Material).name === name)
              lens = o;
          });
          return lens;
        })();
      node?.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          o.material = o.material.clone();
          found.push(o.material);
        }
      });
    }
    return found.length === 2 ? found : null;
  }
  /** Red and blue in turn, a double flash each, while it has a driver; dim when parked. */
  function flash(s: Shown, driven: boolean, now: number) {
    if (!s.lights) return;
    const t = (now / 1000) % 0.8;
    s.lights.forEach((m, i) => {
      const local = (t - i * 0.4 + 0.8) % 0.8;
      const on = driven && !s.wrecked && (local < 0.12 || (local > 0.18 && local < 0.3));
      m.emissiveIntensity = on ? 9 : 1;
    });
  }
  /**
   * Wheels and springs for one vehicle this frame: the wheels roll by the distance covered and
   * the front ones turn with the steering; the body pitches with the acceleration (squat, dive)
   * and rolls out of the turn (centripetal) and with a slide, through a damped spring.
   */
  function animate(
    s: Shown,
    speed: number,
    yaw: number,
    steer: number,
    slip: number,
    dtMs: number,
    /** Flat tyres (vehicles.ts TYRES bits): that wheel sits on its rim. */
    flat = 0,
    /**
     * The suspension's travel (m, vehicles.ts VEHICLES.suspension: + the body above its rest).
     * The object is drawn at the body's height; the wheels stay on the ground, hanging down off
     * a crest and in the air, pushed up into the arches on a landing.
     */
    sus = 0,
  ) {
    const dt = Math.min(0.1, Math.max(0.001, dtMs / 1000));
    if (s.wrecked) return;
    const sp = spec(s.kind);
    const r = radii.get(s.kind) ?? 0.33;
    s.spin = (s.spin - (speed * dt) / r) % (Math.PI * 2);
    const accel = (speed - s.lastSpeed) / dt;
    const yawRate = Math.atan2(Math.sin(yaw - s.lastYaw), Math.cos(yaw - s.lastYaw)) / dt;
    s.lastSpeed = speed;
    s.lastYaw = yaw;
    // Targets: nose up while accelerating, down while braking; lean out of the turn. The soft
    // off-roaders (more travel) pitch and roll further than the low sedan.
    const S = VEHICLES.suspension[s.kind];
    const soft = sp.bike ? 0 : S.droop / VEHICLES.suspension.sedan.droop;
    const pitchTarget = THREE.MathUtils.clamp(accel * 0.007 * soft, -0.065, 0.05);
    const lateral = speed * yawRate + slip * 2;
    // (+z roll lifts the right side.) Turning left (yaw rising, `lateral` > 0) a car's body
    // rolls out to the right; a bike leans into the turn, further.
    const rollTarget = sp.bike
      ? THREE.MathUtils.clamp(lateral * 0.045, -0.5, 0.5)
      : THREE.MathUtils.clamp(-lateral * 0.006 * soft, -0.09, 0.09);
    // Near critically damped (was 0.55): the body leans and settles without wobbling.
    const k = 70,
      c = 2 * 0.85 * Math.sqrt(k);
    s.spv += (k * (pitchTarget - s.sp) - c * s.spv) * dt;
    s.sp += s.spv * dt;
    s.srv += (k * (rollTarget - s.sr) - c * s.srv) * dt;
    s.sr += s.srv * dt;
    const body = s.body;
    s.steer = steer;
    if (sp.bike) {
      // A bike leans as a whole, wheels and all, about where the tyres touch the ground.
      s.object.rotateZ(s.sr);
    } else if (body) {
      body.rotation.set(s.sp, 0, s.sr);
      // About the axle line, not the floor: lift by what the pitch/roll would sink.
      body.position.y = Math.abs(s.sp) * 0.3 + Math.abs(s.sr) * 0.4;
    }
    const lock = (sp.steer / (1 + Math.abs(speed) / (sp.bike ? 9 : 14))) * steer;
    const travel = THREE.MathUtils.clamp(sus, -S.compress, S.droop);
    for (const w of s.object.children) {
      if (!w.name.startsWith("wheel-")) continue;
      const front = /-(FL|FR|F)$/.test(w.name);
      w.rotation.set(s.spin, front ? -lock : 0, 0, "YXZ");
      const bit = /-FL$/.test(w.name)
        ? 1
        : /-FR$/.test(w.name)
          ? 2
          : /-RL$/.test(w.name)
            ? 4
            : /-RR$/.test(w.name)
              ? 8
              : /-F$/.test(w.name)
                ? 1
                : 4;
      const baseY = (w.userData["baseY"] ??= w.position.y) as number;
      const down = flat & bit;
      // A burst tyre: the wheel drops onto its rim (the corner of the car sags with it). The
      // springs: the wheel keeps to the ground as the body rises and falls over it.
      w.position.y = baseY - (down ? r * 0.28 : 0) - travel;
    }
  }
  const place = (o: THREE.Object3D, r: number[]) => {
    o.position.set(r[2]!, r[3]!, r[4]!);
    o.rotation.set(r[6]!, r[5]!, r[7]!, "YXZ");
  };
  return {
    ready,
    /**
     * Rows from the server (vehicles that changed, entered or left range), taken at the room's
     * time `at` (the snapshot's tick). Call it for every snapshot, with or without rows: a
     * vehicle is only sent when it changed, so one that was not in the snapshot before stood
     * as it was until then (it is not gliding there from wherever it was last sent).
     *
     * They are drawn on the same clock as the players (lag.ts BrRemoteTimeline), `update`'s
     * `t`: vehicle-rows.ts.
     */
    apply(update: { rows: number[][]; gone: number[] } | undefined, at: number) {
      const before = lastAt;
      if (at > lastAt) lastAt = at;
      else if (at < lastAt - 2000) {
        // A restarted room: its clock is back at the start.
        for (const s of shown.values()) s.rows.rows.length = 0;
        lastAt = at;
      }
      if (!update) return;
      asVehiclesCache = rowsCache = null;
      for (const id of update.gone) {
        const s = shown.get(id);
        if (s) s.object.removeFromParent();
        s?.bar?.mesh.removeFromParent();
        s?.bar?.dispose();
        shown.delete(id);
      }
      for (const r of update.rows) {
        let s = shown.get(r[0]!);
        if (!s) {
          const kind = KINDS[r[1]!] ?? "sedan";
          const object = make(kind);
          root.add(object);
          s = {
            object,
            kind,
            drawnSpeed: r[8] ?? 0,
            b: r,
            rows: new VehicleRows(),
            wrecked: false,
            spin: 0,
            lastSpeed: r[8] ?? 0,
            lastYaw: r[5] ?? 0,
            sp: 0,
            spv: 0,
            sr: 0,
            srv: 0,
            body: object.getObjectByName("body") ?? null,
            steer: 0,
            lights: lightBar(object),
            far: false,
          };
          shown.set(r[0]!, s);
        }
        s.rows.push(at, r, before);
        s.b = r;
        if (r[12] === 1 && !s.wrecked) {
          s.wrecked = true;
          s.object.traverse((o) => {
            if (o instanceof THREE.Mesh) o.material = wreckMat;
          });
        }
      }
    },
    /**
     * A vehicle as it is drawn this frame (after update), for a camera that follows it (a
     * spectator's): one object, valid until the next call.
     */
    pose(id: number) {
      const s = shown.get(id);
      if (!s || s.wrecked) return undefined;
      posed.x = s.object.position.x;
      posed.y = s.object.position.y;
      posed.z = s.object.position.z;
      posed.kind = s.kind;
      posed.speed = s.drawnSpeed;
      return posed;
    },
    /**
     * The vehicles that move this frame (driven, or still rolling), as boxes for the
     * steadying pass's mover mask (mover-mask.ts): centre, size (across, up, along) and
     * heading. A rider sits up out of a bike, and a body leans and bounces: a little room.
     */
    movers(
      add: (x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => void,
    ) {
      for (const s of shown.values()) {
        if (s.wrecked || (Math.abs(s.drawnSpeed) < 0.2 && (s.b[11] ?? -1) < 0)) continue;
        const k = spec(s.kind),
          p = s.object.position,
          h = k.height + 1;
        add(p.x, p.y + h / 2 - 0.1, p.z, k.width + 0.8, h, k.length + 0.8, s.object.rotation.y);
      }
    },
    /** A vehicle as it is drawn this frame (after update): its object, or undefined. */
    drawn(id: number): THREE.Object3D | undefined {
      return shown.get(id)?.object;
    },
    /** The latest server row for a vehicle (prompts, the HUD, prediction resets). */
    row(id: number) {
      return shown.get(id)?.b;
    },
    /** The newest row of every vehicle shown (one array until a snapshot changes them). */
    rows() {
      return (rowsCache ??= [...shown.values()].map((s) => s.b));
    },
    /**
     * Others at the room's time `t` (the players' playback clock), between their rows;
     * `mine` (predicted) is placed directly.
     */
    update(now: number, mine: Vehicle | null, dtMs = 16, eye?: THREE.Vector3, t = Infinity) {
      const updateBar = (id: number, s: Shown) => {
        // The bar over a damaged vehicle (not your own: the speedometer shows it).
        const b0 = s.b;
        const hp = (b0[9] ?? 0) / Math.max(1, b0[10] ?? 1);
        const showBar =
          !!eye &&
          !(mine && id === mine.id) &&
          b0[12] !== 1 &&
          hp < 0.999 &&
          s.object.position.distanceTo(eye) < BAR_RANGE;
        if (showBar || s.bar) {
          const bar = healthBar(s);
          bar.mesh.visible = showBar;
          if (showBar) {
            bar.mesh.position.copy(s.object.position);
            bar.mesh.position.y += spec(s.kind).height + 0.45;
            bar.set(hp, s.object.position.distanceTo(eye!), BAR_RANGE, now / 1000);
          }
        }
      };
      for (const [id, s] of shown) {
        if (mine && id === mine.id) {
          s.object.position.set(mine.x, mine.y, mine.z);
          s.object.rotation.set(mine.pitch, mine.yaw, mine.roll, "YXZ");
          animate(
            s,
            mine.speed,
            mine.yaw,
            mine.steer ?? 0,
            mine.slip ?? 0,
            dtMs,
            mine.flat ?? 0,
            mine.sus ?? 0,
          );
          s.drawnSpeed = mine.speed;
          flash(s, true, now);
          updateBar(id, s);
          continue;
        }
        // Between the two rows about `t` (vehicle-rows.ts).
        if (!s.rows.sample(t)) continue;
        const { a, b, k } = s.rows;
        const lerp = (i: number) => a[i]! + (b[i]! - a[i]!) * k;
        const dy = Math.atan2(Math.sin(b[5]! - a[5]!), Math.cos(b[5]! - a[5]!));
        place(s.object, [
          b[0]!,
          b[1]!,
          lerp(2),
          lerp(3),
          lerp(4),
          a[5]! + dy * k,
          lerp(6),
          lerp(7),
        ]);
        s.drawnSpeed = lerp(8);
        animate(
          s,
          s.drawnSpeed,
          a[5]! + dy * k,
          b[14] ?? 0,
          lerp(15),
          dtMs,
          b[16] ?? 0,
          a[20] === undefined || b[20] === undefined ? 0 : lerp(20),
        );
        flash(s, (b[11] ?? -1) >= 0, now);
        updateBar(id, s);
      }
    },
    /**
     * Put a driver in vehicle `id` as it is drawn this frame (call after update): sets `root`'s
     * world place and turn (it must sit in the scene root) and returns the sat pose for the
     * character, hands following the steering; null if the vehicle is not shown.
     */
    seatRider(id: number, root: THREE.Object3D): SeatedPose | null {
      const s = shown.get(id);
      if (!s || s.wrecked) return null;
      const frame = s.body ?? s.object;
      frame.updateWorldMatrix(true, false);
      const { at, pose } = riderPose(s.kind, s.steer);
      root.position.fromArray(at).applyMatrix4(frame.matrixWorld);
      frame.getWorldQuaternion(root.quaternion);
      return pose;
    },
    /**
     * The vehicles shown, as their engines are heard (vehicle-audio.ts createRemoteEngines):
     * where each is drawn this frame (call after update), its speed and whether its engine runs
     * (a driver, not wrecked or flooded). `skip` is the one you drive (its own sound). Fills
     * `out` (objects reused frame to frame) and returns how many.
     */
    audible(out: EngineSource[], skip: number): number {
      let n = 0;
      for (const [id, s] of shown) {
        if (id === skip) continue;
        const b = s.b;
        const e = (out[n] ??= {
          id: 0,
          kind: "sedan",
          x: 0,
          y: 0,
          z: 0,
          speed: 0,
          running: false,
        });
        e.id = id;
        e.kind = s.kind;
        e.x = s.object.position.x;
        e.y = s.object.position.y + 0.6;
        e.z = s.object.position.z;
        e.speed = s.lastSpeed;
        e.running = (b[11] ?? -1) >= 0 && b[12] !== 1 && b[19] !== 1 && !s.wrecked;
        n++;
      }
      return n;
    },
    /**
     * Rows as vehicles (for prediction collisions with others): one array of objects until a
     * snapshot changes the rows. Read only: a vehicle to step comes from `vehicle`.
     */
    asVehicles(): readonly Vehicle[] {
      return (asVehiclesCache ??= [...shown.values()].map(({ b }) => rowVehicle(b)));
    },
    /** Vehicle `id` as its newest row has it, a fresh object of its own (to predict), or null. */
    vehicle(id: number): Vehicle | null {
      const s = shown.get(id);
      return s ? rowVehicle(s.b) : null;
    },
    /**
     * Which model each vehicle is drawn with this frame, for the camera as it is now (call
     * after `update`, once the camera is placed): the full model near, the kind's far model
     * past FAR_M (FAR_DRIVEN_M with a driver, and your own vehicle never), as far as it looks
     * at `standardFov` (the game's field of view without a scope). Far vehicles outside the
     * view are not drawn at all.
     */
    present(camera: THREE.PerspectiveCamera, mine = -1, standardFov = 75) {
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
      eyeAt.setFromMatrixPosition(camera.matrixWorld);
      // A scope's zoom brings a vehicle as near as it looks: distances are scaled by the view's
      // magnification against the game's standard field of view.
      const zoom =
        1 /
        Math.tan(THREE.MathUtils.degToRad(standardFov / 2)) /
        camera.projectionMatrix.elements[5]!;
      for (const f of far.values()) f.live.count = f.wreck.count = 0;
      for (const [id, s] of shown) {
        const f = far.get(s.kind);
        const driven = (s.b[11] ?? -1) >= 0 && !s.wrecked;
        const distance = s.object.position.distanceTo(eyeAt) * zoom;
        s.far = !!f && id !== mine && drawnFar(s.far, distance, driven);
        s.object.visible = !s.far;
        if (!s.far || !f) continue;
        const mesh = s.wrecked ? f.wreck : f.live;
        if (mesh.count >= FAR_CAPACITY) {
          // (More than the far model has room for: this one keeps its full model.)
          s.far = false;
          s.object.visible = true;
          continue;
        }
        s.object.updateMatrix();
        bounds.center.copy(f.centre).applyMatrix4(s.object.matrix);
        bounds.radius = f.radius;
        if (!frustum.intersectsSphere(bounds)) continue;
        mesh.setMatrixAt(mesh.count++, s.object.matrix);
      }
      for (const f of far.values())
        for (const mesh of [f.live, f.wreck]) {
          mesh.visible = mesh.count > 0;
          if (mesh.count > 0) mesh.instanceMatrix.needsUpdate = true;
        }
    },
    /** For checks: how many vehicles are drawn full and far this frame, and the far meshes. */
    lod() {
      let full = 0,
        farCount = 0;
      for (const s of shown.values()) {
        if (s.far) farCount++;
        else full++;
      }
      return { full, far: farCount, meshes: [...far.values()].flatMap((f) => [f.live, f.wreck]) };
    },
    dispose() {
      root.removeFromParent();
      for (const f of far.values()) {
        f.live.geometry.dispose();
        f.live.dispose();
        f.wreck.dispose();
      }
      far.clear();
      farMaterial.dispose();
      for (const s of shown.values()) s.bar?.dispose();
      warmBar.dispose();
    },
  };
}
export const kindOfRow = (r: number[]) => KINDS[r[1]!] ?? "sedan";
