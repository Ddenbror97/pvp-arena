/**
 * LOD audit of the placed props (final map LOD audit, 2026-12-06, owner: single things, rocks,
 * wrecked cars, objects in fields "change form/shift depend on distance").
 *
 * For every placed model that is not a building (the buildings are matched and faded already),
 * each coarser LOD against the near one as seen where the change happens (prop-lod-kit.mjs
 * compare): shape (m, and px at 1080 p, 75°), place (box centre, bottom), look (colour where
 * it lies, and of the whole, in sRGB steps), and whether it has normals (without, three shades
 * it faceted).
 *
 *   node scripts/br/map-audit/run.mjs model-counts "" > counts.txt
 *   node art/blender/br/audit_prop_lods.mjs <manifest> counts.txt [--only=a,b] [--json=out]
 */
import fs from "node:fs";
import path from "node:path";
import {
  BUILDINGS,
  blurAt,
  boxOf,
  classOf,
  compare,
  facadeAtlas,
  readCounts,
  readLod,
  ringOf,
} from "./prop-lod-kit.mjs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const manifest = JSON.parse(fs.readFileSync(path.join("public/fps/br/models", args[0]), "utf8"));
const counts = readCounts(args[1]);
const only = flag("only")?.split(",");
const atlas = facadeAtlas(manifest);

const rows = [];
for (const [id, m] of Object.entries(manifest.models)) {
  const cls = classOf(m);
  if (BUILDINGS.has(cls) || !counts.get(id) || (only && !only.includes(id))) continue;
  const ring = ringOf(m);
  const near = await readLod(m.lods[0].file, { atlas });
  if (!near.tris.length) continue;
  const row = { id, cls, placed: counts.get(id), size: m.size, lods: [] };
  for (let level = 1; level < m.lods.length; level++) {
    const dist = ring[level - 1];
    const seen = await readLod(m.lods[0].file, {
      blur: blurAt(m.size, dist),
      atlas,
      doc: near.doc,
    });
    const lod = await readLod(m.lods[level].file, { atlas });
    row.lods.push(
      lod.tris.length
        ? { level, ...compare(seen, lod, dist, boxOf(near)) }
        : { level, at: dist, empty: true },
    );
  }
  rows.push(row);
  process.stderr.write(".");
}
process.stderr.write("\n");
if (flag("json")) fs.writeFileSync(flag("json"), JSON.stringify(rows, null, 1));
for (const r of rows)
  for (const l of r.lods)
    console.log(
      [
        r.id.padEnd(28),
        r.cls.padEnd(11),
        String(r.placed).padStart(5),
        `L${l.level}@${l.at}`,
        l.empty
          ? "EMPTY"
          : `px95 ${l.px95} geo95 ${l.geo95} max ${l.geoMax} shift ${l.shift} bot ${l.bottom} ` +
            `col ${l.colLocal}/${l.colMean} area ${l.areaRatio} ` +
            `${l.normals ? "smooth" : "FACETED"} ${l.textured ? "tex" : "flat"}`,
      ].join(" "),
    );
