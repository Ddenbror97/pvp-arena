import { useEffect } from "react";

/**
 * Full screen that stays (owner, 2026-12-09: "fix so full-screen dont get exited if user tab
 * out or similar. in 5v5 the full-screen stays better then battle royale"). Used by all three
 * modes while a match is on.
 *
 *  - Keyboard Lock (Chromium) while in full screen, where `lockKeys` (the 1v1 and 5v5 always;
 *    the battle royale only if chosen in its settings, br-settings.ts keyLock: on Windows the
 *    lock is a system keyboard hook every key waits on, owner 2026-12-14): Esc reaches
 *    the game (a single press opens the menu instead of leaving full screen; holding it leaves),
 *    and Ctrl+W, Ctrl+T, F5 and the like reach the game instead of the browser. Tab and the
 *    Windows/Command keys are left out, so Alt+Tab, the Windows key and Cmd+Tab still switch
 *    windows as usual.
 *  - If full screen is lost anyway while the player is away (switched window or tab), or in a
 *    browser without Keyboard Lock (where a single Esc leaves it), the next click into the game
 *    (the view, or Resume) puts it back. Leaving it with the Exit fullscreen button, or by
 *    holding Esc where the keyboard is locked, is a choice and is kept.
 */
const LOCKED_KEYS = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) => `Key${c}`),
  ..."0123456789".split("").map((d) => `Digit${d}`),
  "Escape",
  "Space",
  "Enter",
  "Backspace",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "Backquote",
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
  "Backslash",
  // (F4 stays with the system: Alt+F4.)
  ...[1, 2, 3, 5, 6, 7, 8, 9, 10, 11].map((n) => `F${n}`),
];

type KeyboardLock = { lock?: (codes?: string[]) => Promise<void>; unlock?: () => void };
const keyboard = () =>
  typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

/** Whether this browser can lock the keyboard (then a focused Esc does not leave full screen). */
export const keyboardLockable = () => typeof keyboard()?.lock === "function";

/** The player's own choice from the Fullscreen button (FullscreenButton.tsx). */
let chosenExit = false;
export function fullscreenChosen(on: boolean) {
  chosenExit = !on;
  if (on) lost = false;
}

/** Full screen was lost without the player choosing it: the next click into the game restores it. */
let lost = false;
let awayAt = -Infinity;

/** Whether a click on `target` is a click into the game (the view, or Resume). */
const intoGame = (target: EventTarget | null) =>
  target instanceof Element &&
  (target.tagName === "CANVAS" || !!target.closest("[data-fullscreen-restore]"));

export function useFullscreenKeeper(active: boolean, lockKeys = true) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const kb = keyboard();
    const sync = () => {
      if (document.fullscreenElement) {
        lost = false;
        chosenExit = false;
        if (lockKeys) void kb?.lock?.(LOCKED_KEYS).catch(() => {});
        else kb?.unlock?.();
        return;
      }
      kb?.unlock?.();
    };
    let was = !!document.fullscreenElement;
    const changed = () => {
      const now = !!document.fullscreenElement;
      if (was && !now && !chosenExit) {
        const away =
          document.visibilityState === "hidden" ||
          !document.hasFocus() ||
          performance.now() - awayAt < 1500;
        // Held Esc with the keyboard locked is a choice; anything else is restored.
        lost = away || !lockKeys || !keyboardLockable();
      }
      was = now;
      sync();
    };
    const left = () => void (awayAt = performance.now());
    const visibility = () => {
      if (document.visibilityState === "hidden") left();
    };
    // With Esc locked, the press reaches the game: let it release the mouse as it always does
    // (the Esc menu opens on that), whether or not the browser does so itself.
    const escape = (e: KeyboardEvent) => {
      if (
        lockKeys &&
        e.code === "Escape" &&
        !e.repeat &&
        document.fullscreenElement &&
        document.pointerLockElement
      )
        document.exitPointerLock();
    };
    const restore = (e: PointerEvent) => {
      if (!lost || document.fullscreenElement || !intoGame(e.target)) return;
      lost = false;
      void document.documentElement.requestFullscreen?.().catch(() => {});
    };
    document.addEventListener("fullscreenchange", changed);
    addEventListener("blur", left);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("pointerdown", restore, true);
    document.addEventListener("keydown", escape, true);
    sync();
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      removeEventListener("blur", left);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("pointerdown", restore, true);
      document.removeEventListener("keydown", escape, true);
      kb?.unlock?.();
    };
  }, [active, lockKeys]);
}
