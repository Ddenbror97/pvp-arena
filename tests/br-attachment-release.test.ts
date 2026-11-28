import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { removeAttachments } from "@/lib/fps/br/attachment-fit";
import { releaseReticles } from "@/lib/fps/br/sight-reticle";

/** A fitted optic as `fitAttachments` leaves it: the shared part, and the lit reticle made for it. */
function fitted() {
  const gun = new THREE.Group();
  const shared = new THREE.BoxGeometry(1, 1, 1),
    sharedMaterial = new THREE.MeshStandardMaterial();
  const optic = new THREE.Group();
  optic.add(new THREE.Mesh(shared, sharedMaterial));
  const glass = new THREE.MeshBasicMaterial();
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glass);
  lens.userData["brReticle"] = "lens";
  const reticle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  reticle.userData["brReticle"] = "reticle";
  optic.add(lens, reticle);
  gun.add(optic);
  const gone: string[] = [];
  const watch = (name: string, thing: THREE.EventDispatcher<{ dispose: object }>) =>
    thing.addEventListener("dispose", () => gone.push(name));
  watch("shared geometry", shared);
  watch("shared material", sharedMaterial);
  watch("glass", glass);
  watch("lens geometry", lens.geometry);
  watch("reticle geometry", reticle.geometry);
  watch("reticle material", reticle.material as THREE.Material);
  return { gun, optic, gone };
}

describe("taking attachments off a gun (two-hour soak, 2026-11-28)", () => {
  it("releases the reticle made for that fitting and nothing that is shared", () => {
    // Every refit of a sighted gun left the lens's and the reticle's geometries and the
    // reticle's material on the GPU: 2 geometries a refit, 1.5 a minute over two hours.
    const { gun, optic, gone } = fitted();
    const added = [optic];
    removeAttachments(added);
    expect(gone.sort()).toEqual(["lens geometry", "reticle geometry", "reticle material"]);
    expect(optic.parent).toBeNull();
    expect(gun.children).toHaveLength(0);
    expect(added).toHaveLength(0);
  });

  it("leaves an optic without a lit reticle as it is", () => {
    const optic = new THREE.Group();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    let disposed = false;
    geometry.addEventListener("dispose", () => (disposed = true));
    optic.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
    releaseReticles(optic);
    expect(disposed).toBe(false);
  });
});
