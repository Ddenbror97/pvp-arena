import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { createCharacter } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { loadLocomotion } from "@/lib/fps/locomotion";
import { firstPersonSkin, setFirstPersonSkin } from "@/lib/fps/first-person-skin";
import { AK_VIEWMODEL, M4_VIEWMODEL, createAuthoredViewmodel } from "@/lib/fps/authored-viewmodel";
import type { CharacterSkinId } from "@/lib/fps/character-skins";
import { cn } from "@/lib/utils";

/**
 * The Store's interactive preview: the game's own operator (authored-character.ts) in the
 * skin, the same update loop as a match. Loaded only when a player asks to inspect a skin
 * (this module is a lazy chunk), one renderer at a time, paused while the tab is hidden and
 * released (geometry, textures, context) when it closes.
 */
export type ViewerPose = "idle" | "run" | "combat";
export type ViewerRig = "police" | "terrorist";
export type ViewerView = "third" | "first";

type Actor = ReturnType<typeof createCharacter>;
type Viewmodel = ReturnType<typeof createAuthoredViewmodel>;

const MIN_DIST = 2.2,
  MAX_DIST = 6.2,
  START_DIST = 4.4;

export default function SkinViewer({
  skin,
  name,
  fallback,
  rig,
  pose,
  view,
  onRig,
  onPose,
  onView,
}: {
  skin: CharacterSkinId;
  name: string;
  /** A rendered preview to show where WebGL is unavailable. */
  fallback?: string | undefined;
  rig: ViewerRig;
  pose: ViewerPose;
  view: ViewerView;
  onRig: (r: ViewerRig) => void;
  onPose: (p: ViewerPose) => void;
  onView: (v: ViewerView) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef({ yaw: 0, targetYaw: 0, dist: START_DIST, rig, pose, view, skin });
  const api = useRef<{ refresh: () => void; wake: () => void } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  state.current.rig = rig;
  state.current.pose = pose;
  state.current.view = view;
  state.current.skin = skin;

  useEffect(() => {
    api.current?.refresh();
  }, [rig, pose, view, skin]);

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    // A fresh canvas per mount: a canvas whose context was released (forceContextLoss below)
    // cannot give a new renderer a working one.
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute(
      "aria-label",
      `${name}, 3D preview. Drag or use the arrow keys to turn, plus and minus to zoom.`,
    );
    canvas.className =
      "absolute inset-0 block h-full w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary";
    box.prepend(canvas);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      canvas.remove();
      setStatus("error");
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xe2deff, 0x3a2656, 2);
    const key = new THREE.DirectionalLight(0xfff3e6, 3.2);
    key.position.set(1.5, 4, -3);
    const rimL = new THREE.DirectionalLight(0xa66bff, 5.5);
    rimL.position.set(-3, 3, 3);
    const rimR = new THREE.DirectionalLight(0x9fc4ff, 3.2);
    rimR.position.set(3.5, 2.5, 2.5);
    scene.add(hemi, key, rimL, rimR);
    for (const l of [hemi, key, rimL, rimR]) l.layers.enableAll();

    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 100);
    const fpCam = new THREE.PerspectiveCamera(60, 1, 0.01, 50);
    fpCam.layers.enableAll();
    scene.add(fpCam);
    const fpHolder = new THREE.Group();
    // Where the match renderer holds the first-person weapon (renderer.ts weaponGroup).
    fpHolder.position.set(0.24, -0.3, -0.48);
    fpCam.add(fpHolder);
    fpCam.position.set(0, 1.6, 0);

    const turntable = new THREE.Group();
    scene.add(turntable);
    const kit = createWeaponKit();
    const branding = new THREE.MeshStandardMaterial({ color: 0x44265c });
    const actors = new Map<ViewerRig, Actor>();
    const viewmodels = new Map<ViewerRig, Viewmodel>();
    const fpBefore = firstPersonSkin();
    let disposed = false,
      shown: Actor | null = null,
      shownVm: Viewmodel | null = null,
      raf = 0,
      last = performance.now(),
      clock = 0,
      travel = 0,
      loading = 0;

    const actorFor = (r: ViewerRig) => {
      let a = actors.get(r);
      if (!a) {
        a = createCharacter(r === "police" ? "A" : "B", branding, kit, { worldRifle: true });
        actors.set(r, a);
      }
      a.setSkin(state.current.skin);
      return a;
    };
    const viewmodelFor = (r: ViewerRig) => {
      let v = viewmodels.get(r);
      if (!v) {
        v = createAuthoredViewmodel(fpHolder, true, r === "police" ? M4_VIEWMODEL : AK_VIEWMODEL);
        viewmodels.set(r, v);
      }
      return v;
    };

    async function refresh() {
      const s = state.current;
      const ticket = ++loading;
      setStatus("loading");
      try {
        await loadLocomotion();
        if (s.view === "first") {
          const v = viewmodelFor(s.rig);
          await v.ready;
          if (disposed || ticket !== loading) return;
          setFirstPersonSkin(s.skin);
          for (const other of viewmodels.values()) other.root.visible = other === v;
          shownVm = v;
          if (shown) shown.root.removeFromParent();
          shown = null;
        } else {
          const a = actorFor(s.rig);
          await a.ready;
          for (let i = 0; i < 400 && a.skin !== s.skin && !disposed; i++)
            await new Promise((r) => setTimeout(r, 25));
          if (disposed || ticket !== loading) return;
          for (const v of viewmodels.values()) v.root.visible = false;
          shownVm = null;
          if (shown !== a) {
            shown?.root.removeFromParent();
            turntable.add(a.root);
            shown = a;
          }
          a.root.position.set(0, 0, 0);
          travel = 0;
          a.resetMotion(s.pose === "run" ? 5.6 : 0, 0, -1);
        }
        setStatus("ready");
        wake();
      } catch {
        if (!disposed) setStatus("error");
      }
    }
    api.current = { refresh: () => void refresh(), wake: () => wake() };

    function resize() {
      const w = Math.max(1, box!.clientWidth),
        h = Math.max(1, box!.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = fpCam.aspect = w / h;
      camera.updateProjectionMatrix();
      fpCam.updateProjectionMatrix();
      wake();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    resize();

    function frame(t: number) {
      raf = 0;
      if (disposed || document.visibilityState !== "visible") return;
      const dt = Math.min(50, t - last);
      last = t;
      clock += dt;
      const s = state.current;
      s.yaw += (s.targetYaw - s.yaw) * Math.min(1, dt / 90);
      if (shown) {
        turntable.rotation.y = s.yaw;
        if (s.pose === "run") {
          // Run in place: the operator moves (the gait reads its speed), the stage follows.
          travel += (5.6 * dt) / 1000;
          if (travel > 400) {
            travel = 0;
            shown.resetMotion(5.6, 0, -1);
          }
          shown.root.position.z = -travel;
        } else shown.root.position.z = 0;
        shown.update(dt, clock, s.pose === "combat" ? -0.12 : 0, true, s.pose === "combat");
        // Keep the operator centred while the run moves the root.
        shown.root.position.z = 0;
        camera.position.set(0, 1.05 + (START_DIST - s.dist) * 0.06, -s.dist);
        camera.lookAt(0, s.pose === "combat" ? 0.75 : 0.95, 0);
        renderer.render(scene, camera);
      } else if (shownVm) {
        // A slow breathing sway; the gun and arms are the match's own.
        fpHolder.rotation.set(
          Math.sin(clock / 900) * 0.012,
          s.yaw * 0.25 + Math.sin(clock / 1300) * 0.015,
          0,
        );
        fpCam.updateMatrixWorld(true);
        renderer.render(scene, fpCam);
      }
      const settling = Math.abs(s.targetYaw - s.yaw) > 0.001;
      // Idle still poses breathe; keep drawing while the preview is on screen.
      if (shown || shownVm || settling) raf = requestAnimationFrame(frame);
    }
    function wake() {
      if (!raf && !disposed && document.visibilityState === "visible") {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") wake();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Drag to turn, pinch or wheel to zoom.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const s = state.current;
      if (pointers.size === 1) {
        s.targetYaw += (e.clientX - p.x) * 0.012;
        s.yaw = s.targetYaw;
      }
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch > 0) s.dist = clampDist(s.dist * (pinch / d));
        pinch = d;
      }
      wake();
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      state.current.dist = clampDist(state.current.dist * (e.deltaY > 0 ? 1.08 : 0.92));
      wake();
    };
    const onKey = (e: KeyboardEvent) => {
      const s = state.current;
      if (e.key === "ArrowLeft") s.targetYaw -= 0.3;
      else if (e.key === "ArrowRight") s.targetYaw += 0.3;
      else if (e.key === "+" || e.key === "=") s.dist = clampDist(s.dist * 0.9);
      else if (e.key === "-") s.dist = clampDist(s.dist * 1.1);
      else return;
      e.preventDefault();
      wake();
    };
    canvas.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    void refresh();

    return () => {
      disposed = true;
      api.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKey);
      for (const a of actors.values()) {
        a.root.removeFromParent();
        a.dispose();
      }
      for (const v of viewmodels.values()) v.dispose();
      setFirstPersonSkin(fpBefore);
      kit.dispose();
      branding.dispose();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    // The canvas is made once per mount; the name only labels it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = state.current;
  const setYaw = (yaw: number) => {
    // The nearest turn that faces that way.
    s.targetYaw = yaw + Math.round((s.targetYaw - yaw) / (Math.PI * 2)) * Math.PI * 2;
    api.current?.wake();
  };
  const zoom = (k: number) => {
    s.dist = clampDist(s.dist * k);
    api.current?.wake();
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div
        ref={host}
        className="relative min-h-[16rem] flex-1 overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_85%,rgb(139_53_236/0.35),transparent_60%),linear-gradient(180deg,#160c2c,#0b0718)]"
      >
        {status === "error" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4">
            {fallback ? (
              <img
                src={fallback}
                alt={`${name} outfit`}
                className="min-h-0 flex-1 object-contain"
                decoding="async"
              />
            ) : null}
            <p role="status" className="text-sm text-muted-foreground">
              3D preview isn't available on this device.
            </p>
          </div>
        ) : status === "loading" ? (
          <div
            role="status"
            className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground"
          >
            Loading 3D preview…
          </div>
        ) : null}
        {view === "third" ? (
          <div className="absolute right-2 bottom-2 flex gap-1.5">
            <ViewerButton label="Zoom in" onClick={() => zoom(0.88)}>
              +
            </ViewerButton>
            <ViewerButton label="Zoom out" onClick={() => zoom(1.12)}>
              −
            </ViewerButton>
          </div>
        ) : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Segmented
          label="Character"
          value={rig}
          options={[
            ["police", "Police"],
            ["terrorist", "Terrorist"],
          ]}
          onChange={onRig}
        />
        <Segmented
          label="View"
          value={view}
          options={[
            ["third", "Full body"],
            ["first", "First person"],
          ]}
          onChange={onView}
        />
        {view === "third" ? (
          <>
            <Segmented
              label="Animation"
              value={pose}
              options={[
                ["idle", "Idle"],
                ["run", "Run"],
                ["combat", "Combat"],
              ]}
              onChange={onPose}
            />
            <div className="flex items-center gap-1.5" role="group" aria-label="Angle">
              <span className="w-20 shrink-0 text-xs text-muted-foreground">Angle</span>
              <ViewerButton label="Front view" wide onClick={() => setYaw(0)}>
                Front
              </ViewerButton>
              <ViewerButton label="Rear view" wide onClick={() => setYaw(Math.PI)}>
                Rear
              </ViewerButton>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Your gloves and sleeves in first person, on the {rig === "police" ? "M4" : "AK"}.
          </p>
        )}
      </div>
    </div>
  );
}

function clampDist(d: number) {
  return Math.min(MAX_DIST, Math.max(MIN_DIST, d));
}

function ViewerButton({
  label,
  onClick,
  children,
  wide = false,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center justify-center rounded-lg border border-white/10 bg-black/40 text-sm font-medium text-foreground backdrop-blur transition-colors hover:border-primary/60 hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary",
        wide ? "flex-1 px-3" : "w-9",
      )}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label={label}>
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="flex flex-1 gap-1 rounded-lg border border-white/10 bg-black/30 p-0.5">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "h-8 flex-1 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
              value === v
                ? "bg-primary text-primary-foreground shadow-[0_0_12px_rgb(139_53_236/0.45)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
