/**
 * Window openings shut by a collision sheet, opened (owner, 2026-11-30: "when aiming at windows
 * the granade should not bounch back it should break the window and go in").
 *
 * A few downloaded buildings' collision kept their old window glass as a box in the opening, or
 * an outer skin with no openings in it at all: the roadside motel (a 1.7 cm sheet in 17 of its 58
 * windows), the log cabin (4 cm, 4 of 8) and the quarry's hangar (a 6.7 cm skin over the whole
 * wall, 72 of 74). The breakable pane stands in the opening (glass_panes.mjs) and breaks, and
 * behind or in front of it the sheet stopped the grenade, the bullet and the body that went
 * through: the grenade came back off the window it had broken.
 *
 * Here every box of a model with panes (window-panes.json, model space) that is a sheet across
 * a pane's opening (at most `THIN` thick across the glass, within `NEAR` of its plane, covering
 * the middle of the opening) has the opening cut out of it: the sheet stays round the window,
 * as up to four boxes. Nothing else changes.
 *
 *   node art/blender/br/open_window_slabs.mjs <collision-in> <revision>
 *
 * Writes public/fps/br/models/collision.<revision>.json (worldRevision <revision>) and prints
 * the models changed.
 */
import fs from "node:fs";
import path from "node:path";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [collisionIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: open_window_slabs.mjs <collision-in> <revision>");
  process.exit(1);
}
/** A sheet: this thick at most across the glass (m), its face within this of the glass's plane. */
const THIN = 0.08;
const NEAR = 0.4;
/** It covers the opening's middle: this share in from each edge, both ways. */
const MIDDLE = 0.3;

const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const panes = JSON.parse(
  fs.readFileSync(path.join(REPO, "src/lib/fps/br/window-panes.json"), "utf8"),
).models;
const report = [];
for (const [id, list] of Object.entries(panes)) {
  let boxes = collision.models[id];
  if (!boxes) continue;
  let cut = 0;
  for (const [x0, x1, z0, z1, y0, y1] of list) {
    // Across the glass: x (its thin side) or z.
    const ax = x1 - x0 < z1 - z0 ? 0 : 2;
    const plane = ax === 0 ? (x0 + x1) / 2 : (z0 + z1) / 2;
    const [a0, a1] = ax === 0 ? [z0, z1] : [x0, x1];
    const mid = (lo, hi) => [lo + (hi - lo) * MIDDLE, hi - (hi - lo) * MIDDLE];
    const [ma0, ma1] = mid(a0, a1),
      [my0, my1] = mid(y0, y1);
    const next = [];
    for (const b of boxes) {
      const [c0, c1] = ax === 0 ? [b[0], b[3]] : [b[2], b[5]];
      const [b0, b1] = ax === 0 ? [b[2], b[5]] : [b[0], b[3]];
      const sheet =
        c1 - c0 <= THIN &&
        c1 >= plane - NEAR &&
        c0 <= plane + NEAR &&
        b[1] <= my0 &&
        b[4] >= my1 &&
        b0 <= ma0 &&
        b1 >= ma1;
      if (!sheet) {
        next.push(b);
        continue;
      }
      cut++;
      // The sheet round the opening: below and above it (its whole width), and either side.
      const box = (ya, yb, pa, pb) => {
        if (yb - ya < 1e-3 || pb - pa < 1e-3) return;
        next.push(
          ax === 0
            ? [b[0], ya, pa, b[3], yb, pb].map((v) => +v.toFixed(4))
            : [pa, ya, b[2], pb, yb, b[5]].map((v) => +v.toFixed(4)),
        );
      };
      box(b[1], Math.min(b[4], y0), b0, b1);
      box(Math.max(b[1], y1), b[4], b0, b1);
      box(Math.max(b[1], y0), Math.min(b[4], y1), b0, Math.min(b1, a0));
      box(Math.max(b[1], y0), Math.min(b[4], y1), Math.max(b0, a1), b1);
    }
    boxes = next;
  }
  if (!cut) continue;
  collision.models[id] = boxes;
  report.push(`${id}: ${cut} sheets opened`);
}
collision.worldRevision = revision;
fs.writeFileSync(path.join(MODELS, `collision.${revision}.json`), JSON.stringify(collision));
console.log(report.join("\n"));
console.log(`→ collision.${revision}.json`);
