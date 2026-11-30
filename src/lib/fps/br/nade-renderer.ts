import { FIRE_BED, nearestCell, type GrenadeCue } from "../grenades/grenade-audio";
import * as THREE from "three";
import { GRENADES } from "../grenades/rules";
import { puffRadius, smokePhase } from "../grenades/effects";
import {
  glowMaterial,
  makeNoiseTexture,
  makeSprites,
  softMaterial,
} from "../grenades/grenade-world-view";
import {
  BLAST_S,
  BLAST_SPRITES,
  drawBlast,
  drawFire,
  FIRE_SCORCH_MS,
  FIRE_SPRITES,
  SCORCH_S,
} from "../grenades/grenade-fx";
import { brFireCells } from "./fire";
import { brNadeAdvance, brNadeStart, nadeSteps, type BrNadeSim } from "./grenades";
import type { StaticWorld } from "./static-world";
import { brSmokePuffs } from "./smoke";

/**
 * Grenades on the island, drawn from the server's events: each throw is flown here with the
 * same deterministic flight as the server (grenades.ts), so it lands exactly where it bursts;
 * HE flashes, smoke grows into a cloud of soft puffs for its duration, flames flicker over the
 * floor. Instanced and capped (cheap at any count).
 *
 * Smoke is the 1v1/5v5 smoke (owner, 2026-11-11: "the smoke grenade effect is not correct in
 * battle royale, should be smoke like 1v1/5v5"): the same puff grid flooding out from the can
 * (kept out of walls), the same growth, swell and fade (effects.ts smokePhase, puffRadius), and
 * the same churning noise sprites, with the grey veil when the eye is inside the cloud. It
 * replaces 18 solid grey balls.
 *
 * HE blasts and fires are the 1v1/5v5 ones too (grenade-fx.ts, 2026-11-30): dust, a dark smoke
 * column, debris and a scorch for the blast; spreading cells of flickering flames with black
 * smoke and embers for the fire (fire.ts brFireCells, the cells the server burns). They were a
 * translucent orange sphere and 14 orange cones. The one point light (always in the scene, so
 * no shader changes when it is used) flashes with a blast and otherwise flickers in the nearest
 * fire.
 */
const MAX_NADES = 24,
  MAX_CLOUDS = 12,
  SMOKE_SPRITES = 2 * GRENADES.smoke.maxPuffs * MAX_CLOUDS + MAX_CLOUDS,
  MAX_FIRES = 10,
  MAX_BLASTS = 8,
  /** A fire or a fresh blast this near the eye counts as near (the steadying pass stands down). */
  FX_NEAR_M = 10,
  /** The nearest fire within this lights its surroundings (when no blast is flashing). */
  FIRE_LIGHT_M = 45,
  /** Within this far of a puff's edge the eye counts as near the cloud (smokeNear). */
  SMOKE_NEAR_M = 6;

export function createNadeRenderer(
  scene: THREE.Scene,
  sound?: (cue: GrenadeCue, at: [number, number, number]) => void,
) {
  const root = new THREE.Group();
  scene.add(root);
  const ballColors = { he: 0x4b5a36, smoke: 0x7b8287, fire: 0x8a3a2c } as const;
  const balls = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }),
    MAX_NADES,
  );
  balls.frustumCulled = false;
  balls.count = 0;
  root.add(balls);
  const noise = makeNoiseTexture();
  const smokeUniforms = {
    uTime: { value: 0 },
    uNoise: { value: noise },
    uCamera: { value: new THREE.Vector3() },
  };
  const soft = makeSprites(
    SMOKE_SPRITES + MAX_FIRES * FIRE_SPRITES.soft + MAX_BLASTS * BLAST_SPRITES.soft,
    softMaterial(smokeUniforms),
  );
  soft.mesh.name = "br-smoke-sprites";
  root.add(soft.mesh);
  const glow = makeSprites(
    MAX_FIRES * FIRE_SPRITES.glow + MAX_BLASTS * BLAST_SPRITES.glow,
    glowMaterial(smokeUniforms),
  );
  glow.mesh.name = "br-fire-sprites";
  root.add(glow.mesh);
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
  veil.name = "br-smoke-veil";
  veil.renderOrder = 999;
  veil.frustumCulled = false;
  veil.visible = false;
  root.add(veil);
  const forward = new THREE.Vector3();
  const flash = new THREE.PointLight(0xffb060, 0, 18);
  root.add(flash);
  let flashAt = -1e9;
  /** Blasts drawn (local clock, ms): until their scorch has faded. */
  const blasts: Array<{ x: number; y: number; z: number; seed: number; at: number }> = [];
  /** The eye within SMOKE_NEAR_M of a smoke cloud this frame (the steadying pass stands down). */
  let smokeNear = false;

  const flying = new Map<
    number,
    { sim: BrNadeSim; at: number; type: "he" | "smoke" | "fire"; bounceAt?: number }
  >();
  const areas = new Map<
    number,
    {
      type: "smoke" | "fire";
      x: number;
      y: number;
      z: number;
      from: number;
      until: number;
      bedAt: number;
      /** Smoke: the cloud's puff centres in growth order (made on first draw). */
      puffs?: number[];
      /** Fire: its cells (fire.ts brFireCells, made on first draw). */
      cells?: number[];
    }
  >();
  const m = new THREE.Matrix4(),
    c = new THREE.Color();
  return {
    /** A throw: the start the server used, and its server time. */
    thrown(id: number, type: "he" | "smoke" | "fire", o: number[], vel: number[], at: number) {
      sound?.("spoon", [o[0]!, o[1]!, o[2]!]);
      flying.set(id, {
        sim: brNadeStart({ x: o[0]!, y: o[1]!, z: o[2]! }, { x: vel[0]!, y: vel[1]!, z: vel[2]! }),
        at,
        type,
      });
    },
    boom(id: number, x: number, y: number, z: number, now: number) {
      flying.delete(id);
      flash.position.set(x, y + 0.4, z);
      flashAt = now;
      if (blasts.length >= MAX_BLASTS) blasts.shift();
      blasts.push({ x, y, z, seed: (id >>> 0) % 997, at: now });
    },
    area(
      id: number,
      type: "smoke" | "fire",
      x: number,
      y: number,
      z: number,
      from: number,
      until: number,
      serverNow = from,
    ) {
      flying.delete(id);
      if (!areas.has(id)) {
        areas.set(id, { type, x, y, z, from, until, bedAt: Math.max(serverNow, from) + 1300 });
        if (serverNow - from < 500) sound?.(type, [x, y, z]);
      }
    },
    update(world: StaticWorld, server: number, now: number, camera?: THREE.Camera) {
      // Flights.
      balls.count = 0;
      for (const [id, n] of flying) {
        const steps = nadeSteps((server - n.at) / 1000) - n.sim.n;
        if (steps > 0)
          brNadeAdvance(n.sim, world, Math.min(steps, 1024), (impact) => {
            const at = n.at + impact.t * 1000;
            if (server - at < 250 && at - (n.bounceAt ?? -Infinity) > 80) {
              n.bounceAt = at;
              sound?.(n.type === "he" ? "bounce" : "bounce-can", [impact.x, impact.y, impact.z]);
            }
          });
        if (server - n.at > 6000) flying.delete(id);
        if (balls.count >= MAX_NADES) continue;
        m.makeTranslation(n.sim.x, n.sim.y, n.sim.z);
        balls.setMatrixAt(balls.count, m);
        balls.setColorAt(balls.count++, c.set(ballColors[n.type]));
      }
      balls.instanceMatrix.needsUpdate = true;
      if (balls.instanceColor) balls.instanceColor.needsUpdate = true;
      // Smoke clouds, fires and blasts.
      soft.begin();
      glow.begin();
      smokeUniforms.uTime.value = now / 1000;
      const t = now / 1000;
      const eye = smokeUniforms.uCamera.value;
      // The camera as placed for this frame: its matrix is otherwise last frame's (it is made
      // at render), and the veil set 0.2 m before the old eye fell behind the near plane, or a
      // step ahead of it, as you walked through the cloud: the smoke blinked away and back
      // (owner, 2026-11-29: "standing in the smoke renders incorrectly").
      if (camera) {
        camera.updateMatrixWorld();
        eye.setFromMatrixPosition(camera.matrixWorld);
      }
      let veilAlpha = 0;
      smokeNear = false;
      let clouds = 0,
        fires = 0;
      /** The nearest burning fire (for the light): centre, distance², how alight. */
      let lightAt: { x: number; y: number; z: number; d2: number; k: number } | null = null;
      for (const [id, a] of areas) {
        // (A fire stays a while after it burnt out: its scorch fades.)
        if (server > a.until + (a.type === "fire" ? FIRE_SCORCH_MS : 0)) {
          areas.delete(id);
          continue;
        }
        if (server <= a.until && server >= a.bedAt) {
          // A fire's burning from the nearest of its flames (it is metres across).
          const c = a.cells && camera ? nearestCell(a.cells, eye) : -1;
          sound?.(
            a.type === "smoke" ? "smoke-hiss" : "fire-crackle",
            c >= 0 ? [a.cells![c]!, a.cells![c + 1]! + 0.3, a.cells![c + 2]!] : [a.x, a.y, a.z],
          );
          a.bedAt = server + (a.type === "smoke" ? 2600 : FIRE_BED.length * 500);
        }
        const age = server - a.from,
          left = a.until - server;
        if (a.type === "smoke") {
          if (clouds++ >= MAX_CLOUDS) continue;
          a.puffs ??= brSmokePuffs(a.x, a.y, a.z, world);
          // As in 1v1/5v5 (grenade-world-view.ts): two jittered sprites a puff, a little larger
          // than the puff, lighter towards the top; the can still pouring at the base.
          const phase = smokePhase({ at: a.from, puffs: a.puffs }, server);
          if (phase.age < 0 || phase.over) continue;
          const p = a.puffs;
          const ground = p[1]! - GRENADES.smoke.spacing * 0.55;
          for (let i = 0; i < phase.count; i++) {
            const r = puffRadius(i, phase.total, phase.age, phase.fade);
            if (r <= 0.02) continue;
            const x = p[i * 3]!,
              y = p[i * 3 + 1]!,
              z = p[i * 3 + 2]!;
            const alpha = phase.density * (1 - (i / phase.total) * 0.2);
            const shade =
              0.66 + 0.26 * Math.min(1, Math.max(0, (y - ground) / GRENADES.smoke.height));
            const seed = (id * 31 + i * 7.13) % 97;
            for (let k = 0; k < 2; k++)
              soft.push(
                x + (hash(seed + k * 3.1) - 0.5) * 0.35,
                y + (hash(seed + k * 5.7) - 0.5) * 0.25,
                z + (hash(seed + k * 9.3) - 0.5) * 0.35,
                r * 2.9,
                alpha * 0.72,
                seed + k,
                0,
                shade,
                shade,
                shade * 1.02,
              );
            const dx = eye.x - x,
              dy = eye.y - y,
              dz = eye.z - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            // The veil thickens over the outer third of each puff instead of all at once at its
            // edge (a step of half the cloud's density as you crossed it, and a flicker where a
            // swelling puff's edge passed back and forth over the eye).
            if (camera && d2 < r * r)
              veilAlpha += 0.5 * phase.density * Math.min(1, (1 - Math.sqrt(d2) / r) / 0.35);
            if (d2 < (r + SMOKE_NEAR_M) ** 2) smokeNear = true;
          }
          if (phase.fade < 0.5)
            soft.push(p[0]!, ground + 0.15, p[2]!, 0.6, 0.5, id, 0, 0.86, 0.86, 0.88);
        } else {
          if (fires++ >= MAX_FIRES) continue;
          const cells = (a.cells ??= brFireCells(a.x, a.y, a.z, world));
          drawFire(soft, glow, { id, cells, age, lit: (i) => age >= cells[i * 4 + 3]!, eye }, t);
          const dx = eye.x - a.x,
            dz = eye.z - a.z,
            d2 = dx * dx + dz * dz;
          if (left > 0 && d2 < (GRENADES.fire.radius + FX_NEAR_M) ** 2) smokeNear = true;
          if (left > 0 && d2 < FIRE_LIGHT_M ** 2 && (!lightAt || d2 < lightAt.d2))
            lightAt = {
              x: a.x,
              y: a.y,
              z: a.z,
              d2,
              k: Math.min(1, age / 900) * Math.min(1, left / 1200),
            };
        }
      }
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]!;
        const age = (now - b.at) / 1000;
        if (age > SCORCH_S || age < -1) {
          blasts.splice(i, 1);
          continue;
        }
        drawBlast(soft, glow, b.x, b.y, b.z, b.seed, age);
        if (age < BLAST_S && (eye.x - b.x) ** 2 + (eye.z - b.z) ** 2 < (FX_NEAR_M + 6) ** 2)
          smokeNear = true;
      }
      // The light: a blast's flash (a few frames), else the nearest fire's flicker.
      const f = (now - flashAt) / 180;
      if (f < 1) {
        flash.color.setHex(0xffc27a);
        flash.distance = 18;
        flash.intensity = (1 - f) * (1 - f) * 60;
      } else if (lightAt) {
        const flick = 0.8 + 0.13 * Math.sin(t * 9.1) + 0.07 * Math.sin(t * 23.7);
        flash.color.setHex(0xff7a2c);
        flash.distance = 11;
        flash.position.set(lightAt.x, lightAt.y + 1.1, lightAt.z);
        flash.intensity = 14 * lightAt.k * flick;
      } else flash.intensity = 0;
      soft.end(veilAlpha >= 1);
      glow.end(veilAlpha >= 1);
      const veilMaterial = veil.material as THREE.MeshBasicMaterial;
      veilMaterial.opacity = Math.min(1, veilAlpha);
      veil.visible = !!camera && veilMaterial.opacity > 0.01;
      if (veil.visible && camera) {
        // Twice the near plane out, sized to the view (with a margin) whatever the field of
        // view and the window's shape: a scope's or a wide screen's view never shows its edge.
        const pc = camera as THREE.PerspectiveCamera;
        const dist = Math.max(0.2, (pc.near ?? 0.1) * 2);
        const h = 2 * dist * Math.tan(((pc.fov ?? 90) * Math.PI) / 360) * 1.3;
        camera.getWorldDirection(forward);
        veil.position.copy(eye).addScaledVector(forward, dist);
        camera.getWorldQuaternion(veil.quaternion);
        veil.scale.set(h * Math.max(1, pc.aspect ?? 1), h, 1);
        veil.updateMatrix();
        veil.updateMatrixWorld();
      }
    },
    /**
     * The eye is in or beside a smoke cloud: the steadying pass (scene-target.ts) must not blend
     * it. The cloud draws no depth, so the pass took its pixels for the far ground behind and
     * carried the old frame's smoke on screen as you moved through it.
     */
    smokeNear: () => smokeNear,
    dispose() {
      balls.dispose();
      soft.dispose();
      glow.dispose();
      noise.dispose();
      veil.geometry.dispose();
      (veil.material as THREE.Material).dispose();
      root.removeFromParent();
    },
  };
}

const hash = (x: number) => {
  const h = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return h - Math.floor(h);
};

export { brSmokePuffs };
