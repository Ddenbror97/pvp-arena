/**
 * A live FPS match fills the screen (1v1 and 5v5 at /fps/$matchId, the battle royale at
 * /fps-br, 5v5 at /fps-bomb). Idle background polls pause there (frontend audit 2026-12-06):
 * nothing they would refresh is on screen, and a player can't start hosting a table mid-match.
 */
export function isMatchPath(pathname: string) {
  return /^\/fps\/[^/]+\/?$/.test(pathname) || /^\/fps-(bomb|br)\/?$/.test(pathname);
}
