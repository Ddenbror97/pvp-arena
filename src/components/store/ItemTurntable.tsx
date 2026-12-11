import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createCharacter } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { ARENA_MODELS, WORLD_RIFLES } from "@/lib/fps/model-assets";
import { glazeScopes } from "@/lib/fps/scope-glass";
import { applyWeaponSkin } from "@/lib/fps/weapon-skin-material";
import { createCanopy, loadCanopy } from "@/lib/fps/br/canopy";
import { PARACHUTE_SKINS } from "@/lib/fps/parachute-skins";
import { applyBackpackSkin, preloadBackpackSkin } from "@/lib/fps/br/backpack-skin-material";
import { ProductArt } from "./ProductArt";
import { displayName, type AnyProduct } from "./labels";

/** The pack levels a backpack skin is shown on. */
const LEVELS = [1, 2, 3] as const;

export function PreviewArt({ product }: { product: AnyProduct }) {
  return (
    <ProductArt
      src={product.preview.card ?? product.preview.hero}
      alt={displayName(product)}
      width={800}
      height={760}
      eager
      className="absolute inset-0 size-full object-contain p-5"
    />
  );
}

export default function ItemTurntable({ product }: { product: AnyProduct }) {
  const host = useRef<HTMLDivElement>(null);
  // The -90° view presents the Karambit vertically, ring above its right-curving blade.
  // (A backpack's outer face is toward +z, away from the camera at first: turned to face it.)
  const angle = useRef(
    product.kind === "weapon_skin" ? -Math.PI / 2 : product.kind === "backpack_skin" ? Math.PI : 0,
  );
  const redraw = useRef<(() => void) | null>(null);
  const drag = useRef<{ id: number; x: number } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");
  const { kind } = product;
  const skin = kind === "character_skin" ? product.skin : null;
  const gun = kind === "weapon_skin" ? product.gun : null;
  const finish = kind === "weapon_skin" ? product.weaponSkin : null;
  const chute = kind === "parachute_skin" ? product.chute : null;
  const pack = kind === "backpack_skin" ? product.pack : null;
  // A backpack skin is shown on each pack level in turn (one skin covers all three).
  const [level, setLevel] = useState<1 | 2 | 3>(3);
  const levelNow = useRef(level);
  const showLevel = useRef<((level: 1 | 2 | 3) => void) | null>(null);

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      setStatus("fallback");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.domElement.className = "absolute inset-0 size-full";
    box.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const turntable = new THREE.Group();
    const key = new THREE.DirectionalLight(0xfff3e6, 3);
    key.position.set(2, 4, -4);
    const rim = new THREE.DirectionalLight(0xab82ff, 4);
    rim.position.set(-3, 2, 4);
    scene.add(turntable, key, rim, new THREE.HemisphereLight(0xe4eaff, 0x473466, 2));
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    let radius = 1;
    let disposed = false;
    let ready = false;
    const cleanups: (() => void)[] = [];

    function draw() {
      if (!ready || disposed) return;
      turntable.rotation.y = angle.current;
      renderer.render(scene, camera);
    }
    function resize() {
      if (!box || disposed) return;
      const width = Math.max(1, box.clientWidth);
      const height = Math.max(1, box.clientHeight);
      camera.aspect = width / height;
      const distance =
        (radius * 1.12) / (Math.sin(THREE.MathUtils.degToRad(17)) * Math.min(1, camera.aspect));
      camera.position.set(0, distance * 0.16, -distance);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      draw();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    redraw.current = draw;

    /** Centres `model` on the turntable and frames it (once per model, then from `placed`). */
    function place(model: THREE.Object3D, placed?: Map<THREE.Object3D, number>) {
      const known = placed?.get(model);
      if (known !== undefined) {
        radius = known;
      } else {
        const bounds = new THREE.Box3().setFromObject(model, true);
        const sphere = bounds.getBoundingSphere(new THREE.Sphere());
        if (!(sphere.radius > 0)) throw new Error("Model unavailable");
        radius = sphere.radius;
        model.position.sub(sphere.center);
        placed?.set(model, radius);
      }
      turntable.add(model);
    }

    async function load() {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      let model: THREE.Object3D;
      if (skin) {
        const kit = createWeaponKit();
        const branding = new THREE.MeshStandardMaterial({ color: 0x44265c });
        const actor = createCharacter("A", branding, kit, { worldRifle: true });
        cleanups.push(() => {
          actor.dispose();
          kit.dispose();
          branding.dispose();
        });
        actor.setSkin(skin);
        await actor.ready;
        for (let i = 0; i < 200 && !disposed && actor.skin !== skin; i++) {
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        if (disposed) return;
        if (actor.skin !== skin) throw new Error("Skin unavailable");
        actor.update(16, 0, 0, true, false);
        model = actor.root;
      } else if (gun && finish) {
        model = (
          await loader.loadAsync(
            gun === "karambit" ? ARENA_MODELS.karambit : WORLD_RIFLES[gun === "ak47" ? "ak" : gun],
          )
        ).scene;
        if (disposed) {
          disposeModel(model);
          return;
        }
        const rifle = model;
        glazeScopes(rifle);
        cleanups.push(() => {
          void applyWeaponSkin(rifle, gun, null, { model: "world" });
          disposeModel(rifle);
        });
        if (!(await applyWeaponSkin(rifle, gun, finish, { model: "world", own: true }))) {
          throw new Error("Finish unavailable");
        }
      } else if (chute) {
        const template = await loadCanopy(
          loader,
          PARACHUTE_SKINS[chute].asset ?? "/fps/br/models/canopy.glb",
        );
        const canopy = createCanopy(template);
        model = canopy.root;
        template.far.geometry.dispose();
        template.far.material.dispose();
        if (disposed) {
          disposeModel(model);
          return;
        }
        cleanups.push(() => disposeModel(canopy.root));
        canopy.pose({ deploy: 10, landed: -1, brakeL: 0, brakeR: 0, dive: 0, time: 0 });
      } else if (pack) {
        // The game's own worn packs (gear.glb), in the skin's live material, animating. All
        // three levels are dressed once, so the level buttons swap the model in this scene
        // instead of building a new renderer and loading gear.glb again.
        const gear = (await loader.loadAsync("/fps/br/models/gear.glb")).scene;
        const sources = LEVELS.map((lv) => gear.getObjectByName(`backpack-${lv}`));
        if (sources.some((source) => !source)) throw new Error("Backpack unavailable");
        if (disposed) {
          disposeModel(gear);
          return;
        }
        await preloadBackpackSkin(pack, "high");
        if (disposed) {
          disposeModel(gear);
          return;
        }
        const packs = sources as THREE.Object3D[];
        packs.forEach((source, i) => applyBackpackSkin(source, LEVELS[i]!, pack, "high"));
        cleanups.push(() => {
          // Back to the packs' own materials (the skin's are shared, kept for the game).
          packs.forEach((source, i) => applyBackpackSkin(source, LEVELS[i]!, "default"));
          disposeModel(gear);
          for (const source of packs) disposeModel(source);
        });
        const shown = new Map<THREE.Object3D, number>();
        showLevel.current = (lv) => {
          if (disposed || !ready) return;
          turntable.clear();
          place(packs[lv - 1]!, shown);
          resize();
        };
        // The material moves on its own clock: drawn at up to 30 frames a second while open.
        let last = 0;
        const tick = (now: number) => {
          if (disposed) return;
          if (now - last > 33 && document.visibilityState === "visible") {
            last = now;
            draw();
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        place(packs[levelNow.current - 1]!, shown);
        ready = true;
        resize();
        setStatus("ready");
        return;
      } else return;
      if (disposed) return;
      place(model);
      ready = true;
      resize();
      setStatus("ready");
    }
    void load().catch((error: unknown) => {
      if (!disposed) {
        console.warn("Store item preview could not load", error);
        setStatus("fallback");
      }
    });
    return () => {
      disposed = true;
      redraw.current = null;
      showLevel.current = null;
      observer.disconnect();
      for (const cleanup of cleanups) cleanup();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [skin, gun, finish, chute, pack]);

  useEffect(() => {
    levelNow.current = level;
    showLevel.current?.(level);
  }, [level]);

  function rotate(next: number) {
    angle.current = next;
    redraw.current?.();
  }

  return (
    <>
      <div
        ref={host}
        role="group"
        aria-label={`${displayName(product)} preview`}
        tabIndex={status === "ready" ? 0 : undefined}
        className="absolute inset-0 touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary data-[ready=true]:cursor-grab data-[ready=true]:active:cursor-grabbing"
        data-ready={status === "ready"}
        onPointerDown={(event) => {
          if (status !== "ready" || !event.isPrimary || event.button !== 0) return;
          drag.current = { id: event.pointerId, x: event.clientX };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const pointer = drag.current;
          if (!pointer || pointer.id !== event.pointerId) return;
          rotate(angle.current + (event.clientX - pointer.x) * 0.012);
          pointer.x = event.clientX;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          rotate(angle.current + (event.key === "ArrowLeft" ? -0.25 : 0.25));
        }}
      >
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${status === "ready" ? "opacity-0" : "opacity-100"}`}
        >
          <PreviewArt product={product} />
        </div>
      </div>
      {status === "ready" && (
        <div className="absolute inset-x-2 bottom-3 flex flex-col items-center gap-2">
          <span className="pointer-events-none text-xs text-muted-foreground">
            Drag or use arrow keys to rotate
          </span>
          {pack ? (
            <div
              className="flex gap-1 rounded-xl border border-white/10 bg-[#0d0a17] p-1"
              aria-label="Backpack level"
              role="group"
            >
              {([1, 2, 3] as const).map((lv) => (
                <button
                  type="button"
                  key={lv}
                  aria-pressed={level === lv}
                  onClick={() => setLevel(lv)}
                  className={`min-h-9 rounded-lg px-3 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary ${level === lv ? "bg-violet-500/25 text-white" : ""}`}
                >
                  Level {lv}
                </button>
              ))}
            </div>
          ) : null}
          <div
            className="flex gap-1 rounded-xl border border-white/10 bg-[#0d0a17] p-1"
            aria-label="Preview angles"
            role="group"
          >
            {(kind === "weapon_skin"
              ? ([
                  ["Left side", Math.PI / 2],
                  ["Muzzle", 0],
                  ["Right side", -Math.PI / 2],
                ] as const)
              : kind === "backpack_skin"
                ? ([
                    ["Front", Math.PI],
                    ["Side", Math.PI / 2],
                    ["Back", 0],
                  ] as const)
                : ([
                    ["Front", 0],
                    ["Side", Math.PI / 2],
                    ["Back", Math.PI],
                  ] as const)
            ).map(([label, value]) => (
              <button
                type="button"
                key={label}
                onClick={() => rotate(value)}
                className="min-h-9 rounded-lg px-3 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function disposeModel(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}
