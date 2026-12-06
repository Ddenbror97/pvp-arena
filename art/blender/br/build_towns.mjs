/**
 * The rebuilt first towns' houses into the island's model pipeline (owner, 2026-11-27: "re-build
 * 4 major citys … build 12 diffrent apartment/houses for each nighberhood with multible floors
 * and roof topps"; "build in blender in the cloud"). Northstar, Millhaven, Crossroads and
 * Riverwood get twelve designs each in place of the downloaded one-storey houses.
 *
 * The buildings are modelled in Blender (art/blender/br/towns: build_towns.py run with Blender's
 * Python module, `bpy`), which writes each one's glTF (objects <id>.near, .shell, .mid, .far)
 * and its collision, doors and walk routes (art/br/towns/blender/<id>.json). This reads them and
 * writes what the game loads, as the textured kit's buildings are written (textured-kit.mjs):
 *
 *  - LOD0: near + shell (walls with their openings, rooms, stairs, roofs, trim), the island's
 *    textures in world metres, the rooms' walls and floors on the materials interior-style.ts
 *    paints per placement;
 *  - LOD1: shell + mid (each storey's walls whole, the openings dark panes on them);
 *  - LOD2: far, one draw (the far facade atlas textures it later: build_facades.mjs --far);
 *  - art/br/procedural/<id>.boxes.json and <id>.entrances.json, the models.json entry, the
 *    footprint and door aprons in src/lib/fps/br/location-buildings.json.
 *
 *   /home/claude/bpyenv/bin/python art/blender/br/towns/build_towns.py   (Blender)
 *   node art/blender/br/build_towns.mjs [id …]                          (then this)
 *
 * Then, as the 2026-11-27 build went (ids: the 48, comma-separated; models.json's order kept):
 *   ONLY=<ids> node art/blender/br/build_collision.mjs
 *   node art/blender/br/add_models.mjs models.<live>.json collision.<live>.json towns-v1 <ids>
 *   node art/blender/br/offset_coplanar.mjs models.towns-v1.json --tag=zfix-v22 --only=<ids>
 *   node art/blender/br/glass_panes.mjs towns-v1 towns-v2 --only=<ids>   (merge its window-panes.json
 *     entries into the file's: it writes only these models)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<ids> \
 *     --models=public/fps/br/models/models.towns-v2.json --collision=public/fps/br/models/collision.towns-v2.json
 *   node art/blender/br/build_facades.mjs models.towns-v2.json far-facades-v3 4096 --far --density=2.8
 *   node scripts/br/facades/bake.mjs far-facades-v3
 *   BASE=doors.v27 ONLY=<ids> node scripts/br/doors/bake.mjs
 *   node art/blender/br/model-files.mjs
 * The collision's walls are horizontal bands with no slab in a glazed opening (its pane is solid
 * until shot): the island's collision payload has a budget (tests/br-static-world.test.ts).
 *
 * The fifty infill buildings (2026-11-29, designs_infill.py: 30 designs) went the same way, from
 * polish-v1, the build's TAG apart from every later revision's name (glass_panes.mjs writes
 * <id>.<revision>.lod0.glb: the same name would overwrite the build's own file):
 *   TAG=polish-v2 BUILT=2026-11-29 node art/blender/br/build_towns.mjs <ids>
 *   ONLY=<ids> node art/blender/br/build_collision.mjs
 *   node art/blender/br/add_models.mjs models.polish-v1.json collision.polish-v1.json polish-v2a <ids>
 *   node art/blender/br/offset_coplanar.mjs models.polish-v2a.json --tag=zfix-v24 --only=<ids>
 *   node art/blender/br/glass_panes.mjs polish-v2a infill-v1 --only=<ids>   (merged, as above)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<ids> \
 *     --models=public/fps/br/models/models.infill-v1.json --collision=public/fps/br/models/collision.infill-v1.json
 *   node art/blender/br/build_facades.mjs models.infill-v1.json far-facades-v4 4096 --far --density=2.75
 *     (models.far-facades-v4.json kept as models.infill-v2.json, with collision.infill-v1.json's copy)
 *   node scripts/br/facades/bake.mjs far-facades-v4
 *   BASE=doors.v28 ONLY=<ids> node scripts/br/doors/bake.mjs   (doors.v29)
 *   node art/blender/br/model-files.mjs; the zfix-v24 near LODs the panes replaced deleted
 *     (scripts/br/published-assets.mjs --check)
 *
 * La Shopping (2026-11-29, designs_lashopping.py with mall.py's builders: the mall, the garage
 * and eight city buildings; seven of the owner's downloads for the plaza and the streets, kit.json)
 * went the same way from infill-v2 (B: the ten buildings, P: the seven downloads):
 *   TAG=shop-v1 BUILT=2026-11-29 node art/blender/br/build_towns.mjs <B>
 *   ONLY=<B>,<P> node art/blender/br/build_collision.mjs
 *   node art/blender/br/add_models.mjs models.infill-v2.json collision.infill-v2.json lashop-a <B>,<P>
 *   node art/blender/br/offset_coplanar.mjs models.lashop-a.json --tag=zfix-v26 --only=<B>,<P>
 *   node art/blender/br/glass_panes.mjs lashop-a lashop-v1 --only=<B>   (merged, as above)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<B> \
 *     --models=public/fps/br/models/models.lashop-v1.json --collision=public/fps/br/models/collision.lashop-v1.json
 *   node art/blender/br/build_facades.mjs models.lashop-v1.json far-facades-v5 4096 --far --density=2.3
 *     (models.far-facades-v5.json kept as models.lashop-v2.json, with collision.lashop-v1.json's copy;
 *     the mall at 1.4 px/m, build_facades.mjs FAR_DENSITY_OF)
 *   node scripts/br/facades/bake.mjs far-facades-v5
 *   BASE=doors.v29 ONLY=<B> node scripts/br/doors/bake.mjs   (doors.v30)
 *   node art/blender/br/model-files.mjs
 *
 * The towns' dead space (2026-11-29, designs_more.py: 18 designs, 72 buildings; layout.ts
 * gridTown `more`) went the same way from lashop-v2 (M: the 18 ids, also in kit.json):
 *   TAG=more-b1 BUILT=2026-11-29 node art/blender/br/build_towns.mjs <M>
 *   ONLY=<M> node art/blender/br/build_collision.mjs
 *   node art/blender/br/add_models.mjs models.lashop-v2.json collision.lashop-v2.json more-a <M>
 *   node art/blender/br/offset_coplanar.mjs models.more-a.json --tag=zfix-v27 --only=<M>
 *   node art/blender/br/glass_panes.mjs more-a more-v1 --only=<M>   (merged, as above)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<M> \
 *     --models=public/fps/br/models/models.more-v1.json --collision=public/fps/br/models/collision.more-v1.json
 *   node art/blender/br/build_facades.mjs models.more-v1.json far-facades-v6 4096 --far --density=1.9
 *     (models.far-facades-v6.json kept as models.more-v2.json, with collision.more-v1.json's copy;
 *     the town kit at 1.9 px/m to keep the atlas under its 40 MB: 1888 rows)
 *   node scripts/br/facades/bake.mjs far-facades-v6
 *   BASE=doors.v30 ONLY=<M> node scripts/br/doors/bake.mjs   (doors.v31: the bake drew the house
 *     door once more, so the new doors point at the infill's tile and the atlas stays v30's)
 *   node art/blender/br/model-files.mjs; the zfix-v27 near LODs the panes replaced deleted
 *
 * La Shopping's mall and garage with mall.py's five new rails (2026-11-30, world rails-v1, from
 * guards-v1 = slits-v2 + the rails' collision): the rebuild differs from shop-v1 by the rails
 * alone, so the published near LODs (glass panes; the garage's kerbs and ground parapet) keep
 * every later pass and get the rails' triangles carried in; LOD1 and the far LODs unchanged:
 *   /home/claude/bpyenv/bin/python art/blender/br/towns/build_towns.py la-shopping-mall la-shopping-garage
 *   TAG=rails-b1 BUILT=2026-11-30 node art/blender/br/build_towns.mjs la-shopping-mall la-shopping-garage
 *   ONLY=la-shopping-mall,la-shopping-garage node art/blender/br/build_collision.mjs   (the 5 boxes)
 *   offset_coplanar.mjs --tag=zfix-v29 on a scratch manifest of shop-v1's and rails-b1's LOD0s
 *     (shop-v1's reproduces zfix-v26 exactly; rails-b1's lifts the rails' 30 and 70 faces more)
 *   node art/blender/br/carry_rebuild.mjs <old zfix> <new zfix> <published lod0> <id>.rails-v1.lod0.glb
 *     (the garage with --moved=4: the flights' handrail ends the rails now meet, lifted)
 *   models.rails-v1.json / collision.rails-v1.json: guards-v1's with the two LOD0s; the collision
 *   identical; node art/blender/br/model-files.mjs; scripts/br/published-assets.mjs --check
 *
 * The room fixes (2026-11-30, world rooms-v1: chimney stacks out of the upper rooms, stone base
 * courses open round the windows; the designs fixed at the source, designs.chimney and
 * designs.wainscot) went into the published files, not by building again:
 *   /home/claude/bpyenv/bin/python art/blender/br/towns/room_fixes.py > art/br/towns/room-fixes.json
 *   node art/blender/br/room_fixes.mjs models.corners-v1.json collision.rails-v1.json rooms-v1
 *   node art/blender/br/mend_split_quads.mjs models.rooms-v1.json rooms-v1   (every town-kit LOD0)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<room-fixes.json's 40> \
 *     --models=public/fps/br/models/models.rooms-v1.json --collision=public/fps/br/models/collision.rooms-v1.json
 *   node scripts/br/map-audit/run.mjs furnish <the 30 with a stack>
 *   node art/blender/br/model-files.mjs; scripts/br/published-assets.mjs --check
 *
 * The hospital quarter's playtest fixes (2026-12-05/06, world quarter-v5): the designs fixed at
 * the source and the changed ones published again from the live manifest:
 *   /home/claude/bpyenv/bin/python art/blender/br/towns/build_towns.py <ids>
 *   node scripts/br/map-audit/run.mjs towns-walk <ids>   (every route and stair, all four turns)
 *   TAG=quarter-b3 BUILT=2026-12-05 node art/blender/br/build_towns.mjs <ids>
 *   ONLY=<ids> node art/blender/br/build_collision.mjs
 *   node art/blender/br/add_models.mjs models.<live>.json collision.<live>.json quarter-a <ids>
 *   node art/blender/br/offset_coplanar.mjs models.quarter-a.json --tag=zfix-v33 --only=<ids>
 *   node art/blender/br/glass_panes.mjs quarter-a quarter-v4 --only=<ids>   (cuts merged)
 *   node art/blender/br/fill_collision.mjs --public=public --ids=<ids> --models=… --collision=…
 *   node art/blender/br/external_textures.mjs
 *   node art/blender/br/build_facades.mjs models.quarter-v4.json far-facades-v12 4096 --far --density=1.6
 *   node scripts/br/facades/bake.mjs far-facades-v12
 *     (models.far-facades-v12.json kept as models.quarter-v5.json, with collision.quarter-v4.json's copy)
 *   BASE=doors.v33 ONLY=<ids> node scripts/br/doors/bake.mjs   (doors.v34)
 *   node art/blender/br/model-files.mjs; scripts/br/published-assets.mjs --check
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { MATERIALS, publishTextured } from "./textured-kit.mjs";

const TAG = process.env.TAG ?? "towns-v1";
/** The day the designs were modelled (the models.json entry says so). */
const BUILT = process.env.BUILT ?? "2026-11-27";
const SRC = "art/br/towns/blender";
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** Triangles of a Blender export, per object class (near, shell, mid, far) and material. */
async function readBlender(file) {
  const doc = await io.read(file);
  const out = { near: [], shell: [], mid: [], far: [] };
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const cls = node.getName().split(".").pop();
    if (!out[cls]) throw new Error(`${file}: object ${node.getName()}`);
    for (const p of mesh.listPrimitives()) {
      const m = p
        .getMaterial()
        .getName()
        .replace(/^town-/, "")
        .replace(/\.\d+$/, "");
      if (!(m in MATERIALS)) throw new Error(`${file}: material ${m}`);
      const pos = p.getAttribute("POSITION").getArray();
      const nrm = p.getAttribute("NORMAL").getArray();
      // Blender writes its default colour layer first (white); the tints are the last one.
      const ca = p.getAttribute("COLOR_1") ?? p.getAttribute("COLOR_0");
      // (Blender 4.2 writes the tints as floats: 5126, already 0–1.)
      const type = ca?.getComponentType();
      const cmax = !ca || type === 5126 ? 1 : type === 5123 ? 65535 : 255;
      const col = ca?.getArray();
      const csz = ca?.getElementSize() ?? 4;
      const idx = p.getIndices()?.getArray() ?? [...Array(pos.length / 3).keys()];
      out[cls].push({ m, pos, nrm, col, cmax, csz, idx });
    }
  }
  return out;
}

/** A kit-like geometry source for publishTextured: per material, flat triangles. */
function geometry(groups) {
  const by = new Map();
  for (const g of groups) {
    if (!by.has(g.m)) by.set(g.m, { pos: [], nrm: [], uv: [], col: [] });
    const b = by.get(g.m);
    const tile = MATERIALS[g.m]?.tile ?? 3;
    for (let t = 0; t < g.idx.length; t += 3) {
      const vs = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
      // The triangle's own normal (flat faces): the texture's projection axis, as the kit maps.
      const P = vs.map((i) => [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]);
      const u = [0, 1, 2].map((k) => P[1][k] - P[0][k]),
        w = [0, 1, 2].map((k) => P[2][k] - P[0][k]);
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n);
      if (l < 1e-9) continue;
      n = n.map((v) => v / l);
      // A ceiling indoors renders near black facing down: lit as if it faced up (the kit's way).
      const lit = g.m === "int" && n[1] < -0.7 ? [0, 1, 0] : n;
      const ax = Math.abs(n[0]),
        ay = Math.abs(n[1]),
        az = Math.abs(n[2]);
      for (const [k, i] of vs.entries()) {
        const p = P[k];
        b.pos.push(...p);
        b.nrm.push(...lit);
        const c = g.col
          ? [0, 1, 2].map((q) => +(g.col[i * g.csz + q] / g.cmax).toFixed(4))
          : [1, 1, 1];
        b.col.push(...c, 1);
        const [s, r] =
          ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], -p[1]] : [p[0], -p[1]];
        b.uv.push(s / tile, r / tile);
      }
    }
  }
  return by;
}

const only = process.argv.slice(2);
const ids = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .filter((id) => (only.length ? only.includes(id) : !id.startsWith("test-")))
  .sort();
const KIT = new Map(
  JSON.parse(fs.readFileSync("art/br/assets/kit.json", "utf8")).assets.map((a) => [a.id, a]),
);
const PLAN = "src/lib/fps/br/location-buildings.json";
const plan = JSON.parse(fs.readFileSync(PLAN, "utf8"));
for (const id of ids) {
  const meta = JSON.parse(fs.readFileSync(`${SRC}/${id}.json`, "utf8"));
  const parts = await readBlender(`${SRC}/${id}.glb`);
  const kit = {
    solids: meta.boxes,
    geometry: (maxLod) =>
      geometry(maxLod === 0 ? [...parts.near, ...parts.shell] : [...parts.shell, ...parts.mid]),
  };
  const far = { geometry: () => geometry(parts.far) };
  // Its size: what the near LOD spans (centred on the pivot by build_towns.py).
  let x = 0,
    y = 0,
    z = 0;
  for (const g of [...parts.near, ...parts.shell])
    for (let i = 0; i < g.pos.length; i += 3) {
      x = Math.max(x, Math.abs(g.pos[i]));
      y = Math.max(y, g.pos[i + 1]);
      z = Math.max(z, Math.abs(g.pos[i + 2]));
    }
  await publishTextured(id, kit, far, {
    tag: TAG,
    title: meta.title,
    source: "art/blender/br/build_towns.mjs",
    textures:
      "Original work (procedural, art/blender/br/make_town_textures.py: brick, siding, battens, shingles, stucco) and Poly Haven (CC0): the owner's downloads, art/br/blackwater/tex",
    use: `${meta.use} (modelled in Blender, ${BUILT})`,
    // (The kit's entry may name another class and ring: La Shopping's mall is a hero.)
    class: KIT.get(id)?.class ?? "building",
    ring: KIT.get(id)?.ring ?? "dwelling",
    // (And `air: "far"`: a block of storeys that goes flat early from the air, props-renderer.ts
    // AIR_FLAT, as downtown's towers: Skyline's storeys and lobbies, 2026-12-05.)
    ...(KIT.get(id)?.air ? { air: KIT.get(id).air } : {}),
    texture: 256,
    size: [+(2 * x).toFixed(2), +y.toFixed(2), +(2 * z).toFixed(2)],
  });
  fs.writeFileSync(`art/br/procedural/${id}.entrances.json`, JSON.stringify(meta.entrances) + "\n");
  plan[id] = { foot: meta.foot, aprons: meta.aprons };
}
fs.writeFileSync(
  PLAN,
  "{\n" +
    Object.entries(plan)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, v]) => ` ${JSON.stringify(id)}: ${JSON.stringify(v)}`)
      .join(",\n") +
    "\n}\n",
);
execFileSync("npx", ["prettier", "--write", PLAN], { stdio: "ignore" });
