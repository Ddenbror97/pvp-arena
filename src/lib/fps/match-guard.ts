import { useEffect } from "react";
import { useFullscreenKeeper } from "./fullscreen";

/**
 * Keep a 1v1 or 5v5 match from being left by a stray browser shortcut (owner, 2026-11-13: "its
 * easy to exit the window by accidentally click ctrl … the game should be locked"). Crouch is
 * Ctrl and forward is W: Ctrl+W closes the tab, Ctrl+R reloads, Ctrl+D bookmarks.
 *
 * While `active` (a match in progress):
 *  - closing or reloading the tab asks first (the browser's own "Leave site?" prompt);
 *  - with the mouse captured, Ctrl/⌘ shortcuts the page may cancel are cancelled;
 *  - full screen stays (fullscreen.ts useFullscreenKeeper): the keyboard is locked there, so
 *    the shortcuts the browser keeps for itself (Ctrl+W, Ctrl+T, Ctrl+N, …) reach the game,
 *    Esc has to be held to leave full screen, and full screen lost while away comes back.
 */
export function useMatchLeaveGuard(active: boolean) {
  useFullscreenKeeper(active);
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const keys = (e: KeyboardEvent) => {
      if (!document.pointerLockElement || !(e.ctrlKey || e.metaKey)) return;
      // The game reads the keys itself (crouch + move); only the browser's default goes.
      e.preventDefault();
    };
    addEventListener("beforeunload", ask);
    document.addEventListener("keydown", keys, true);
    return () => {
      removeEventListener("beforeunload", ask);
      document.removeEventListener("keydown", keys, true);
    };
  }, [active]);
}
