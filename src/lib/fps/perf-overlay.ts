import { DevOverlay } from "./br/dev-overlay";

/**
 * The FPS counter for the 1v1 and 5v5 maps, the battle royale's (br/dev-overlay.ts): red text at
 * the top of the screen. Hidden until the "FPS window" key (key-bindings.ts, F3 by default);
 * works with or without pointer lock. Renderer-side only.
 */
export function createPerfOverlay(
  host: HTMLElement,
  /** The key bound to "FPS window" now (it can change in the settings mid-match). */
  fpsKey: () => string,
) {
  const overlay = new DevOverlay(host.parentElement ?? host, false);
  const key = (e: KeyboardEvent) => {
    if (e.code !== fpsKey() || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    overlay.toggle();
  };
  document.addEventListener("keydown", key);
  return {
    /** Once per drawn frame. */
    frame(frameMs: number) {
      overlay.frame({ frameMs });
    },
    dispose() {
      document.removeEventListener("keydown", key);
      overlay.dispose();
    },
  };
}
