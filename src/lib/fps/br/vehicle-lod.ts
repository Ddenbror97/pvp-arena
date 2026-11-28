import * as THREE from "three";
import { bakeGeometry, bakedMaterial, canvasSampler, type TextureSampler } from "./baked-model";

/**
 * Fewer draw calls for vehicles (GPU audit 2026-11-28, RTX 2050: the parked vehicles were 38 %
 * of Downtown's draw calls, 273 of 725, and hiding them took the same view from 96 to 120–130
 * frames a second; the client is CPU-bound in towns and three's cost is per draw call).
 *
 * A vehicle was drawn as every primitive of its model: the sedan 40 (13 materials), the 4x4 and
 * the pickup 26 (8), the bike 17 (9), each a mesh of its own, for every vehicle the room sends
 * (all within 1,100 m, up to 40 at once in a town). Two things here, neither changing the
 * model:
 *
 *  - `mergeParts` (merge-parts.ts): the parts of a body that share a material become one mesh (the same
 *    triangles, materials and textures: 40 draws → 17 for the sedan). The wheels stay nodes of
 *    their own: they roll, steer and ride the springs.
 *  - `buildFarGeometry` + `farVehicleMaterial` (baked-model.ts): past FAR_M a vehicle is one instance of its
 *    kind's whole model as a single mesh, so every far vehicle of a kind is one draw call.
 *    Colour, metalness, roughness and glow are carried per vertex (the textures' colour sampled
 *    at the vertices), which is what a vehicle 50 pixels wide shows of them.
 */

/** A parked vehicle is its far model from this distance (m, at the game's standard field of view). */
export const FAR_M = 120;
/** A driven one (wheels turning, a police car's lights flashing) keeps its full model to here. */
export const FAR_DRIVEN_M = 300;
/** Back to the full model only this much nearer than it left it: no flipping at the ring. */
export const FAR_HYSTERESIS = 1.08;

/**
 * Whether a vehicle `distance` m away is drawn as its far model, given how it was drawn last
 * frame. `distance` is the apparent one: the real distance scaled by the zoom (a scope brings a
 * vehicle 400 m away as near as it looks).
 */
export function drawnFar(wasFar: boolean, distance: number, driven: boolean): boolean {
  const ring = driven ? FAR_DRIVEN_M : FAR_M;
  return wasFar ? distance > ring : distance > ring * FAR_HYSTERESIS;
}

/** Parts a far model does without: the cabin (its windows are solid at that distance). */
const FAR_SKIP = /interior/i;

/**
 * A vehicle's whole model as one geometry (baked-model.ts), the wheels in it as they stand,
 * without the cabin.
 */
export const buildFarGeometry = (
  template: THREE.Object3D,
  sample: TextureSampler | null = canvasSampler(),
): THREE.BufferGeometry => bakeGeometry(template, sample, FAR_SKIP);

/** The far model's material (baked-model.ts). */
export const farVehicleMaterial = () => bakedMaterial("br-vehicle-far");
