import * as THREE from "three";
import { fitCharacterGear, loadGearModels } from "@/lib/fps/br/character-gear";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createBrViewmodel } from "@/lib/fps/br/br-viewmodel";
import type { Gun } from "@/lib/fps/br/inventory";
import {
  bareSnipers,
  fitCharacterGun,
  loadAttachmentParts,
  type AttachmentParts,
} from "@/lib/fps/br/attachment-fit";
import { createCharacter, type CarryGun } from "@/lib/fps/authored-character";
import { createLootRenderer } from "@/lib/fps/br/loot-renderer";
import { itemCode, type LootRow } from "@/lib/fps/br/loot-world";
import { createWeaponKit } from "@/lib/fps/weapon";
import { ITEMS, type OpticDef } from "@/lib/fps/br/items";
import { normPart } from "@/lib/fps/br/attachment-fit";
import { createLaserBeams } from "@/lib/fps/br/laser-beam";

/** Viewmodel + attachment check: renders one gun/attachment combination per call. */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(960, 540);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const vm = createBrViewmodel(renderer, loader, location.origin + "/");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa7bd);
const camera = new THREE.PerspectiveCamera(75, 960 / 540, 0.1, 100);
scene.add(new THREE.GridHelper(40, 40));
camera.position.set(0, 1.6, 0);
// Crosshair reference.
const w = window as unknown as Record<string, unknown>;
w.ready = vm.ready.then(() => true);
w.show = (gun: Gun, aiming: boolean, side = false) => {
  let t = 0;
  vm.setGun(gun);
  for (let i = 0; i < 40; i++) {
    t += 16;
    vm.update(16, 10_000 + t, {
      gun,
      aiming,
      reload: 0,
      empty: false,
      moving: false,
      sprinting: false,
      airborne: false,
      lookX: 0,
      lookY: 0,
      silenced: false,
      flash: false,
    });
    vm.setGun(gun);
  }
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(0, 0, 0);
  if (side) {
    // Side view: the gun turned broadside and pushed out so all of it is in frame.
    vm.group.rotation.set(0, Math.PI / 2, 0);
    vm.group.position.set(0.2, -0.02, -1.15);
    // Close-up (`w.closeup`, [x, y, z]): the broadside gun moved there instead (the
    // viewmodel draws with its own camera), e.g. nearer to look at an optic's seat.
    const c = w.closeup as [number, number, number] | undefined;
    if (c) vm.group.position.set(c[0], c[1], c[2]);
  }
  renderer.render(scene, camera);
  vm.render(camera, false);
  return true;
};

/**
 * Taking Painkillers on the game's own viewmodel (the gun going down, the hands on that gun's
 * sleeves, the gun coming back): `ms` of frames ending `at` seconds into the use (null: none
 * being taken, as after it is stopped), then the picture.
 */
let pillsClock = 30_000;
w.pillsTo = (gun: Gun, at: number | null, ms: number) => {
  const n = Math.max(1, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) {
    pillsClock += 16;
    vm.setGun(gun);
    vm.painkillers(at === null ? null : Math.max(0, at - (n - i) * 0.016));
    vm.update(16, pillsClock, {
      gun,
      aiming: false,
      reload: 0,
      empty: false,
      moving: false,
      sprinting: false,
      airborne: false,
      lookX: 0,
      lookY: 0,
      silenced: false,
      flash: false,
      knife: false,
      walking: false,
      backward: false,
      strafe: 0,
    });
  }
  vm.group.rotation.order = "XYZ";
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(0, 0, 0);
  renderer.render(scene, camera);
  vm.render(camera, false);
  return vm.painkillersReady;
};

/** Fire one shot and render `ms` later: the spent case in flight (casing check). */
w.eject = (gun: Gun, ms = 90) => {
  let t = 20_000;
  vm.setGun(gun);
  const frame = (dt: number) => {
    t += dt;
    vm.update(dt, t, {
      gun,
      aiming: false,
      reload: 0,
      empty: false,
      moving: false,
      sprinting: false,
      airborne: false,
      lookX: 0,
      lookY: 0,
      silenced: false,
      flash: false,
      knife: false,
      walking: false,
      backward: false,
      strafe: 0,
    });
  };
  for (let i = 0; i < 30; i++) frame(16);
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(0, 0, 0);
  vm.shot(t);
  for (let elapsed = 0; elapsed < ms; elapsed += 15) frame(15);
  renderer.render(scene, camera);
  vm.render(camera, false);
  return true;
};

// Third person: other players' guns (the BR character, either rifle, attachments from the
// same fitting code the match uses).
const third = new THREE.Scene();
third.background = new THREE.Color(0x8fa7bd);
third.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.position.set(2, 4, 3);
third.add(sun);
const kit = createWeaponKit();
const plain = new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.8 });
const chars = (["A", "B"] as const).map((seat) => {
  const c = createCharacter(seat, plain, kit, {
    worldRifle: true,
    bothRifles: true,
    bareHead: true,
  });
  third.add(c.root);
  return c;
});
let parts: AttachmentParts | null = null;
w.thirdReady = Promise.all([
  loadGearModels(loader, location.origin + "/fps/br/models/gear.glb"),
  ...chars.map((c) => c.ready),
  loadAttachmentParts(loader, location.origin + "/fps/br/models/attachments.glb").then((p) => {
    parts = p;
  }),
]).then(() => true);
/** A character skin on a test character (character-skins.ts id; the battle royale gear rule). */
w.skin = (seat: 0 | 1, id: string) => chars[seat]!.setSkin(id);
w.third = (
  seat: 0 | 1,
  gun: Gun | null,
  view:
    "side" | "front" | "close" | "left" | "back" | "top" | "torso" | "face" | "profile" = "side",
  gear = 0,
  /** Guns worn on the back (right of the backpack, left of it). */
  back?: [CarryGun | null, CarryGun | null],
) => {
  const c = chars[seat]!;
  for (const o of chars) o.root.visible = o === c;
  c.root.position.set(0, 0, 0);
  c.root.rotation.set(0, 0, 0);
  for (let i = 0; i < 30; i++) {
    c.update(16, 10_000 + i * 16, 0, true, false, {
      primary: gun ? gun.item : "none",
      silenced: gun?.muzzle === "silencer",
      ...(back ? { back } : {}),
    });
    // As the match (br-arena.ts): the snipers' own scope off, in the hands or on the back.
    bareSnipers(c);
    fitCharacterGun(c, parts, gun?.optic ?? null, gun?.muzzle ?? null, gun?.laser ?? null);
    fitCharacterGear(c, gear);
  }
  const cam = new THREE.PerspectiveCamera(30, 960 / 540, 0.05, 50);
  if (view === "top" || view === "torso") {
    // Fit checks: straight down on the torso, or a tight side view of it (orthographic).
    const o = new THREE.OrthographicCamera(-0.55, 0.55, 0.31, -0.31, 0.01, 10);
    if (view === "top") {
      // Head and helmet hidden so the vest's top edge round the torso shows.
      o.position.set(0, 1.45, 0);
      o.up.set(0, 0, -1);
      o.lookAt(0, 0, 0);
      o.near = 0.01;
      o.far = 0.9;
    } else {
      o.position.set(3, 1.2, 0);
      o.lookAt(0, 1.2, 0);
    }
    o.updateProjectionMatrix();
    renderer.render(third, o);
    return true;
  }
  if (view === "face" || view === "profile") {
    // The head close up, from the front or the side (helmet fit over the face).
    cam.position.set(view === "face" ? 0 : 0.9, 1.62, view === "face" ? -0.9 : -0.05);
    cam.lookAt(0, 1.6, -0.05);
    renderer.render(third, cam);
    return true;
  }
  if (view === "side") cam.position.set(2.1, 1.35, -0.25);
  else if (view === "close") cam.position.set(0.95, 1.45, -0.45);
  // (The gun's left side, close: a side-mounted Laser Sight.)
  else if (view === "left") cam.position.set(-0.95, 1.45, -0.45);
  else if (view === "back") cam.position.set(1.6, 1.6, 1.9);
  else cam.position.set(0.6, 1.5, -2.2);
  if (view === "back") cam.lookAt(0, 1.2, 0);
  else cam.lookAt(0.05, 1.27, view === "close" ? -0.3 : -0.35);
  renderer.render(third, cam);
  return true;
};

/** The e2e fps-world-rifle check: largest hand-to-grip gap over pitch, crouch and reload. */
w.gripGap = (seat: 0 | 1) => {
  const c = chars[seat]!;
  let max = 0;
  const worst: string[] = [];
  for (const crouch of [false, true])
    for (const pitch of [-0.45, 0, 0.45])
      for (const reloading of [false, true]) {
        c.update(16, 1100, pitch, true, crouch, { reloading });
        c.root.updateMatrixWorld(true);
        for (const side of ["Left", "Right"]) {
          const hand = c.root.getObjectByName(side + "Hand")!;
          const grip = c.root.getObjectByName(side === "Left" ? "GripL" : "GripR");
          if (!grip) continue;
          const gap = hand
            .getWorldPosition(new THREE.Vector3())
            .distanceTo(grip.getWorldPosition(new THREE.Vector3()));
          if (gap > 0.1)
            worst.push(`${side} p${pitch} c${+crouch} r${+reloading} ${gap.toFixed(3)}`);
          max = Math.max(max, gap);
        }
      }
  return [max, worst.join("; ")];
};

/** Shoulder vs gun stock (character-root metres; the character faces −Z): for the stock seat. */
w.shoulder = (seat: 0 | 1, gun: Gun) => {
  const c = chars[seat]!;
  for (const o of chars) o.root.visible = o === c;
  c.root.position.set(0, 0, 0);
  c.root.rotation.set(0, 0, 0);
  for (let i = 0; i < 30; i++)
    c.update(16, 10_000 + i * 16, 0, true, false, {
      primary: gun.item as "ak47" | "m4" | "awp" | "hunting",
      silenced: gun.muzzle === "silencer",
    });
  c.root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(c.root.matrixWorld).invert();
  const at = (name: string) => {
    const o = c.root.getObjectByName(name);
    return o
      ? o
          .getWorldPosition(new THREE.Vector3())
          .applyMatrix4(inv)
          .toArray()
          .map((v) => +v.toFixed(3))
      : null;
  };
  const held = (c as unknown as { heldWeapon(): { master: THREE.Object3D } | null }).heldWeapon();
  const box = new THREE.Box3();
  held?.master.traverse((o) => {
    if (o instanceof THREE.Mesh && o.visible) {
      o.geometry.computeBoundingBox();
      box.union(
        o.geometry
          .boundingBox!.clone()
          .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)),
      );
    }
  });
  return {
    rightShoulder: at("RightShoulder"),
    rightArm: at("RightArm"),
    neck: at("Neck"),
    head: at("Head"),
    gunMin: box.min.toArray().map((v) => +v.toFixed(3)),
    gunMax: box.max.toArray().map((v) => +v.toFixed(3)),
  };
};

/** The helmet fit measured on each character (character-gear.ts). */
w.helmetFit = () =>
  chars.map((c) => {
    const f = c.root.userData["helmetFit"] as
      { skull: THREE.Box3; fit: THREE.Vector3; at: THREE.Vector3 } | undefined;
    return f
      ? {
          min: f.skull.min.toArray().map((v) => +v.toFixed(3)),
          max: f.skull.max.toArray().map((v) => +v.toFixed(3)),
          fit: f.fit.toArray().map((v) => +v.toFixed(3)),
          at: f.at.toArray().map((v) => +v.toFixed(3)),
        }
      : null;
  });

/** The torso box measured for vests and packs on each character (character-gear.ts). */
w.torsoFit = () =>
  chars.map((c) => {
    const f = c.root.userData["torsoFit"] as { torso: THREE.Box3 } | undefined;
    return f
      ? {
          min: f.torso.min.toArray().map((v) => +v.toFixed(3)),
          max: f.torso.max.toArray().map((v) => +v.toFixed(3)),
        }
      : null;
  });

/**
 * The fitted optic's seat (after `show`): rays straight down through a grid over its base's
 * footprint (in the gun's frame) to the gun under it. Returns the gaps in mm as the gun is
 * drawn (its master's scale): the closest contact, the median and the widest of the rays that
 * land on the gun, and how many of them see daylight more than 1 mm wide.
 */
w.gap = (opticId: string) => {
  const optic = ITEMS[opticId as keyof typeof ITEMS] as OpticDef;
  let node: THREE.Object3D | undefined;
  vm.group.traverse((o) => {
    if (!node && normPart(o.name) === normPart(optic.mesh)) node = o;
  });
  if (!node) return null;
  const master = node.parent!;
  master.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(master.matrixWorld).invert();
  const box = new THREE.Box3();
  const own = new Set<THREE.Object3D>();
  node.traverse((o) => {
    own.add(o);
    if (o instanceof THREE.Mesh) {
      o.geometry.computeBoundingBox();
      box.union(
        o.geometry
          .boundingBox!.clone()
          .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)),
      );
    }
  });
  const targets: THREE.Mesh[] = [];
  master.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || own.has(o)) return;
    for (let p: THREE.Object3D | null = o; p && p !== master.parent; p = p.parent)
      if (!p.visible) return;
    targets.push(o);
  });
  const ownMeshes: THREE.Mesh[] = [];
  node.traverse((o) => {
    if (o instanceof THREE.Mesh) ownMeshes.push(o);
  });
  // (A ray going down meets the base's underside from behind: count both sides while measuring.)
  const sides = new Map<THREE.Material, THREE.Side>();
  for (const m of ownMeshes)
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      sides.set(mat, mat.side);
      mat.side = THREE.DoubleSide;
    }
  const down = new THREE.Vector3(0, -1, 0).transformDirection(master.matrixWorld);
  const unit = new THREE.Vector3(0, 1, 0)
    .applyMatrix3(new THREE.Matrix3().setFromMatrix4(master.matrixWorld))
    .length();
  // Master units are half a metre's... the gun is GUN_UNITS_PER_METRE = 2 units a metre.
  const mm = 1000 / 2 / unit;
  const ray = new THREE.Raycaster();
  ray.layers.enableAll();
  const gaps: number[] = [];
  const names = new Map<string, number>();
  const lows = new Map<string, number>();
  const lift = (box.max.y - box.min.y) * 0.6;
  for (let i = 1; i <= 9; i++)
    for (let j = 1; j <= 13; j++) {
      const x = box.min.x + ((box.max.x - box.min.x) * i) / 10,
        z = box.min.z + ((box.max.z - box.min.z) * j) / 14;
      const from = new THREE.Vector3(x, box.min.y + lift, z).applyMatrix4(master.matrixWorld);
      ray.set(from, down);
      // The optic's own lowest surface on this line, then the gun's first surface below it.
      const mine = ray.intersectObjects(ownMeshes, false).at(-1);
      if (!mine) continue;
      lows.set(mine.object.name, (lows.get(mine.object.name) ?? 0) + 1);
      ray.set(mine.point.clone().addScaledVector(down, -1e-5), down);
      const hit = ray.intersectObjects(targets, false)[0];
      if (!hit || hit.distance * mm > 40) continue;
      gaps.push(hit.distance * mm);
      names.set(hit.object.name, (names.get(hit.object.name) ?? 0) + 1);
    }
  for (const [mat, side] of sides) mat.side = side;
  gaps.sort((a, b) => a - b);
  return {
    rays: gaps.length,
    min: +(gaps[0] ?? NaN).toFixed(2),
    median: +(gaps[gaps.length >> 1] ?? NaN).toFixed(2),
    max: +(gaps.at(-1) ?? NaN).toFixed(2),
    over1mm: gaps.filter((g) => g > 1).length,
    on: [...names].map(([k, v]) => `${k}:${v}`).join(" "),
    base: [...lows].map(([k, v]) => `${k}:${v}`).join(" "),
    ownNames: ownMeshes.map((m) => m.name).join(","),
  };
};

/**
 * Daylight under the fitted optic as a player sees it (after `show` with a side view): the
 * optic drawn flat red and the gun flat green against the sky, and in each column under the
 * optic the sky between its underside and the gun's top. Returns the widest such gap and how
 * many columns show any, in pixels and in mm (from the optic's known length).
 */
w.daylight = (opticId: string) => {
  const optic = ITEMS[opticId as keyof typeof ITEMS] as OpticDef;
  let node: THREE.Object3D | undefined;
  vm.group.traverse((o) => {
    if (!node && normPart(o.name) === normPart(optic.mesh)) node = o;
  });
  if (!node) return null;
  const own = new Set<THREE.Object3D>();
  node.traverse((o) => own.add(o));
  const red = new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.DoubleSide });
  const green = new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide });
  const saved = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  vm.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    saved.set(o, o.material);
    o.material = own.has(o) ? red : green;
  });
  renderer.render(scene, camera);
  vm.render(camera, false);
  const gl = renderer.getContext();
  const W = gl.drawingBufferWidth,
    H = gl.drawingBufferHeight;
  const px = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (const [m, mat] of saved) m.material = mat;
  red.dispose();
  green.dispose();
  const isRed = (i: number) => px[i]! > 200 && px[i + 1]! < 60 && px[i + 2]! < 60;
  const isGreen = (i: number) => px[i + 1]! > 200 && px[i]! < 60 && px[i + 2]! < 60;
  // The sky (0x8fa7bd): a pixel mixed at an edge by anti-aliasing is not daylight.
  const isSky = (i: number) =>
    Math.abs(px[i]! - 0x8f) < 14 &&
    Math.abs(px[i + 1]! - 0xa7) < 14 &&
    Math.abs(px[i + 2]! - 0xbd) < 14;
  let left = W,
    right = -1,
    worst = 0,
    open = 0,
    cols = 0;
  // The optic's feet: the columns where its underside is lowest (a sight's flat base, a scope's
  // ring feet), within 3 px of the lowest. The sky under a scope's tube between rings is meant.
  const bottoms = new Int32Array(W).fill(-1);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++)
      if (isRed((y * W + x) * 4)) {
        bottoms[x] = y;
        break;
      }
  let lowest = H;
  for (const b of bottoms) if (b >= 0) lowest = Math.min(lowest, b);
  for (let x = 0; x < W; x++) {
    // (readPixels rows run bottom-up: y = 0 is the bottom of the frame.)
    let bottom = -1;
    for (let y = 0; y < H; y++)
      if (isRed((y * W + x) * 4)) {
        bottom = y;
        break;
      }
    if (bottom < 0) continue;
    left = Math.min(left, x);
    right = Math.max(right, x);
    if (bottom > lowest + 3) continue;
    // Down from the optic's underside: sky, then the gun?
    let y = bottom - 1,
      sky = 0;
    while (y >= 0 && !isGreen((y * W + x) * 4) && !isRed((y * W + x) * 4)) {
      if (isSky((y * W + x) * 4)) sky++;
      y--;
    }
    if (y < 0 || !isGreen((y * W + x) * 4) || sky > 60) continue;
    cols++;
    if (sky > 0) open++;
    worst = Math.max(worst, sky);
  }
  // The optic's length in mm (the pack is in metres) against its width on screen.
  const box = new THREE.Box3();
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  node.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.computeBoundingBox();
      box.union(
        o.geometry
          .boundingBox!.clone()
          .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)),
      );
    }
  });
  const lengthMm = (box.max.z - box.min.z) * 1000;
  const mmPerPx = right > left ? lengthMm / (right - left + 1) : NaN;
  return {
    cols,
    open,
    worstPx: worst,
    worstMm: +(worst * mmPerPx).toFixed(2),
    mmPerPx: +mmPerPx.toFixed(3),
  };
};

/**
 * The player's own view of the seat (after `show` in first person): the gun moved so its
 * optic is 0.22 m in front of the camera, a little below the eye, looking along the barrel
 * from behind, as in the owner's screenshot. `daylight` then counts across the base's width.
 */
w.rear = (opticId: string) => {
  const optic = ITEMS[opticId as keyof typeof ITEMS] as OpticDef;
  let node: THREE.Object3D | undefined;
  vm.group.traverse((o) => {
    if (!node && normPart(o.name) === normPart(optic.mesh)) node = o;
  });
  if (!node) return false;
  vm.group.updateWorldMatrix(true, true);
  const at = node.getWorldPosition(new THREE.Vector3());
  const want = new THREE.Vector3(0, 1.6 - 0.035, -0.22);
  vm.group.position.add(want.sub(at));
  return true;
};

/** Draw the frame again as it stands (after `rear` moved the gun). */
w.redraw = () => {
  renderer.render(scene, camera);
  vm.render(camera, false);
  return true;
};

/** Laser beam check: two beams and their dots across the grid (laser-beam.ts). */
const beams = createLaserBeams(scene);
w.laserBeam = () => {
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(-0.1, 0, 0);
  camera.updateMatrixWorld();
  beams.begin();
  beams.add(new THREE.Vector3(0.3, 1.3, -0.5), new THREE.Vector3(0, 0, -12), 0.5, true);
  beams.add(new THREE.Vector3(-3, 1.4, -4), new THREE.Vector3(4, 0.2, -20), 0.42, true);
  beams.end(camera, 540);
  renderer.render(scene, camera);
  return beams.count;
};

// Ground loot as the match draws it (loot-renderer.ts): guns laid side by side on the grid.
const lootScene = new THREE.Scene();
lootScene.background = new THREE.Color(0x8fa7bd);
lootScene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2));
const lootSun = new THREE.DirectionalLight(0xfff0d8, 1.8);
lootSun.position.set(2, 4, 3);
lootScene.add(lootSun, new THREE.GridHelper(10, 20));
const loot = createLootRenderer(lootScene, loader, location.origin + "/");
w.lootReady = loot.ready.then(() => true);
w.loot = (ids: string[]) => {
  loot.clear();
  const rows = ids.map((id, i): LootRow => [
    i + 1,
    itemCode(id as never),
    (i - (ids.length - 1) / 2) * 1.3,
    0,
    0,
    1,
    -1,
    5,
    -1,
    -1,
    -1,
    -1,
  ]);
  loot.apply({ add: rows, del: [] });
  loot.update(new THREE.Vector3(0, 1.6, 2));
  // From above, so each gun lies whole in the picture (they are laid down turned at random).
  const cam = new THREE.PerspectiveCamera(35, 960 / 540, 0.05, 50);
  cam.position.set(0, 3.2, 1.2);
  cam.lookAt(0, 0, 0);
  renderer.render(lootScene, cam);
  return true;
};
