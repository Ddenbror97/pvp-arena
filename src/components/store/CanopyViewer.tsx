import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createCanopy, HARNESS_Y, hangCanopy, loadCanopy } from "@/lib/fps/br/canopy";
import { createCanopySmoke } from "@/lib/fps/br/canopy-smoke";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { cn } from "@/lib/utils";

/**
 * The Store's parachute preview: the game's own canopy (canopy.ts, the skin's GLB) and its smoke
 * (canopy-smoke.ts), flying a wide circle so the trails stream behind it as in a match; the
 * camera follows it from the chosen side, or slowly round it. A lazy chunk, one renderer while
 * the dialog is open, paused while the tab is hidden, released when it closes.
 */
export type CanopyView = "orbit" | "top" | "bottom" | "front" | "rear";

const SPEED = 13; // m/s along the circle
const RADIUS = 90;
/** Camera offsets from the canopy's middle, in its own frame (−z ahead, +y up). */
const VIEWS: Record<Exclude<CanopyView, "orbit">, [number, number, number]> = {
  top: [0, 16, 3],
  bottom: [2, -7.5, 5],
  front: [0, 2.5, -15],
  rear: [0, 7, 13],
};

export default function CanopyViewer({
  chute,
  name,
  fallback,
  view,
  onView,
}: {
  chute: ParachuteSkinId;
  name: string;
  /** A rendered preview to show where WebGL is unavailable. */
  fallback?: string | undefined;
  view: CanopyView;
  onView: (v: CanopyView) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef({ view, yaw: 0.6, drag: 0 });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  state.current.view = view;

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    const skin = PARACHUTE_SKINS[chute];
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute(
      "aria-label",
      `${name}, 3D preview: the canopy in flight with its smoke. Drag or use the arrow keys to turn.`,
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
    renderer.toneMappingExposure = 1.2;
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe4eaff, 0x3a2656, 2.2));
    const sun = new THREE.DirectionalLight(0xfff0dd, 2.6);
    sun.position.set(-30, 60, 20);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1200);
    const smoke = skin.smoke ? createCanopySmoke("high", skin.smoke) : null;
    if (smoke) scene.add(smoke.mesh);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let canopy: ReturnType<typeof createCanopy> | null = null;
    let disposed = false,
      raf = 0,
      last = performance.now(),
      clock = 0;
    const loader = new GLTFLoader();
    const asset = skin.asset ?? "/fps/br/models/canopy.glb";
    void loadCanopy(loader, asset)
      .then((t) => {
        if (disposed) return;
        canopy = createCanopy(t);
        scene.add(canopy.root);
        setStatus("ready");
        wake();
      })
      .catch(() => !disposed && setStatus("error"));

    function resize() {
      const w = Math.max(1, box!.clientWidth),
        h = Math.max(1, box!.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      wake();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    resize();

    const harness = new THREE.Vector3();
    const centre = new THREE.Vector3();
    const offset = new THREE.Vector3();
    const nozzle = new THREE.Vector3();
    function frame(t: number) {
      raf = 0;
      if (disposed || document.visibilityState !== "visible") return;
      const dt = Math.min(50, t - last) / 1000;
      last = t;
      clock += dt;
      const s = state.current;
      if (canopy) {
        // Round a wide circle (to the left), a gentle bank into it; the deploy plays first.
        const a = (clock * SPEED) / RADIUS;
        harness.set(Math.cos(a) * RADIUS, 200, -Math.sin(a) * RADIUS);
        const heading = a; // the tangent: −z ahead at heading 0
        hangCanopy(canopy.root, harness, heading, 0, 0.08);
        canopy.pose({
          deploy: reduced ? 10 : clock,
          landed: -1,
          brakeL: 0.25,
          brakeR: 0,
          dive: 0,
          time: clock,
        });
        canopy.root.updateMatrixWorld(true);
        if (smoke) {
          if (canopy.open)
            for (let i = 0; i < canopy.nozzles.length; i++) {
              canopy.nozzles[i]!.getWorldPosition(nozzle);
              smoke.emit(i, nozzle, nozzle.distanceTo(camera.position), clock);
            }
          smoke.end(clock);
        }
        centre
          .set(0, 5.2 - HARNESS_Y, 0)
          .applyQuaternion(canopy.root.quaternion)
          .add(harness);
        if (s.view === "orbit") {
          if (!reduced && !s.drag) s.yaw += dt * 0.25;
          offset.set(Math.sin(s.yaw) * 17, 6.5, Math.cos(s.yaw) * 17);
        } else {
          offset.set(...VIEWS[s.view]);
          offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, heading + s.yaw - 0.6);
        }
        camera.position.copy(centre).add(offset);
        camera.lookAt(centre);
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(frame);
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
    let px = 0;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      state.current.drag = 1;
      px = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!state.current.drag) return;
      state.current.yaw += (e.clientX - px) * 0.01;
      px = e.clientX;
    };
    const onUp = () => {
      state.current.drag = 0;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") state.current.yaw -= 0.3;
      else if (e.key === "ArrowRight") state.current.yaw += 0.3;
      else return;
      e.preventDefault();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("keydown", onKey);

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("keydown", onKey);
      smoke?.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            for (const v of Object.values(m))
              if (v instanceof THREE.Texture && v !== null) v.dispose();
            m.dispose();
          }
        }
      });
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [chute, name]);

  const views: [CanopyView, string][] = [
    ["orbit", "Orbit"],
    ["top", "Top"],
    ["bottom", "Below"],
    ["front", "Front"],
    ["rear", "Rear"],
  ];
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div
        ref={host}
        className="relative min-h-[16rem] flex-1 overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_30%,rgb(139_53_236/0.28),transparent_60%),linear-gradient(180deg,#7d93b3,#3b3f6b_55%,#160c2c)]"
      >
        {status === "error" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4">
            {fallback ? (
              <img
                src={fallback}
                alt={`${name} parachute`}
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
      </div>
      <div role="radiogroup" aria-label="Camera" className="flex flex-wrap gap-1.5">
        {views.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={view === v}
            onClick={() => onView(v)}
            className={cn(
              "min-h-9 rounded-lg border px-3 text-sm",
              view === v
                ? "border-primary/70 bg-primary/20 text-foreground"
                : "border-white/10 bg-white/[0.04] text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
