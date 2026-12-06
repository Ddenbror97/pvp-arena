import { WORLD_ASSETS } from "@/lib/fps/br/world";
import windowPanes from "@/lib/fps/br/window-panes.json";
import { shapeOf } from "@/lib/fps/br/colourways";
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Processed Project Island models (art/blender/br/process_assets.mjs): every model in the kit is
 * built, licensed CC BY with a credit, inside its class budget, and its LODs get cheaper.
 */
type Lod = {
  file: string;
  tris: number;
  draws: number;
  textureMB: number;
  kB: number;
  size: number[];
};
const kit = JSON.parse(readFileSync("art/br/assets/kit.json", "utf8")) as {
  budgets: Record<string, { tris: number; draws: number; textureMB: number }>;
  assets: Array<{ id: string; class: string; procedural?: string; lodTris?: Array<number | null> }>;
};
const manifest = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8")) as {
  models: Record<
    string,
    { licence: string; author: string; source: string; class: string; lods: Lod[] }
  >;
};
const attribution = readFileSync("public/fps/br/models/ATTRIBUTION.md", "utf8");

describe("Project Island models", () => {
  it("builds every kit asset, with a CC BY credit (or our own procedural work)", () => {
    expect(Object.keys(manifest.models).sort()).toEqual(kit.assets.map((a) => a.id).sort());
    for (const [id, m] of Object.entries(manifest.models)) {
      // Procedural buildings are our own work, built by their script in art/blender/br. (A
      // model derived from a download, derive_model.mjs, keeps its download's credit.)
      const asset = kit.assets.find((a) => a.id === id) as {
        procedural?: string;
        derive?: unknown;
      };
      if (asset?.procedural && !asset.derive) {
        expect(m.licence, id).toBe("Original work (procedural)");
        expect(m.source, id).toMatch(/^art\/blender\/br\/build_\w+\.mjs$/);
        continue;
      }
      expect(m.licence, id).toBe("CC BY 4.0");
      expect(m.author, id).toBeTruthy();
      // Sketchfab, or a creator's itch.io page (the JAC3D military props, 2026-11-23).
      expect(m.source, id).toMatch(/^https:\/\/(sketchfab\.com|[\w-]+\.itch\.io)\//);
      expect(attribution).toContain(m.source);
    }
  });

  it("keeps each model inside its class budget, with cheaper LODs", () => {
    for (const a of kit.assets) {
      const m = manifest.models[a.id]!;
      const budget = kit.budgets[a.class]!;
      const [l0, l1, l2] = m.lods as [Lod, Lod, Lod];
      // LOD0 may exceed the triangle target by up to 2× before it is rebuilt as a silhouette,
      // or reach the asset's own `lodTris` (the A320, kept whole: its reduction tore the hull),
      // plus what a fit-out draws on top of the reduction (the yacht's floors, stair and liners
      // in repair_building_access.mjs: ~130 triangles on its 52k).
      const FITOUT_TRIS = 1000;
      const lod0Cap = Math.max(budget.tris * 2, a.lodTris?.[0] ?? 0) + FITOUT_TRIS;
      expect(l0.tris, a.id).toBeLessThanOrEqual(lod0Cap);
      expect(l0.draws, a.id).toBeLessThanOrEqual(budget.draws + 1);
      expect(l0.textureMB, a.id).toBeLessThanOrEqual(budget.textureMB + 0.01);
      // (A building whose window glass became panes, window-panes.json, lost the glass from its
      // near LOD only: a pane is a box of 12 triangles drawn on its own.)
      const panes = (windowPanes.models as Record<string, unknown[]>)[shapeOf(a.id)]?.length ?? 0;
      expect(l1.tris, a.id).toBeLessThanOrEqual(l0.tris + 12 * panes);
      expect(l2.tris, a.id).toBeLessThanOrEqual(l1.tris);
      // The farthest LOD is one draw, except foliage, which keeps its alpha-tested materials.
      if (a.class === "tree" || a.class === "bush")
        expect(l2.draws, a.id).toBeLessThanOrEqual(budget.draws);
      else expect(l2.draws, a.id).toBe(1);
      for (const lod of m.lods) {
        const file = `public${lod.file}`;
        expect(existsSync(file), file).toBe(true);
        expect(statSync(file).size).toBeGreaterThan(500);
      }
    }
  });

  it("stays small to download", () => {
    const total = Object.values(manifest.models).reduce(
      (s, m) => s + m.lods.reduce((t, l) => t + l.kB, 0),
      0,
    );
    // MB for all models and all LODs (the mainland towns added ~30 models in batch 3; every
    // LOD of every placed model is fetched behind the loading screen, island-scene.ts
    // `preload`, so this is a first match's model download before compression;
    // the Superstore grounds added 35 more, ~2.5 MB, the island polish 25, ~2 MB, and the
    // open country's rocks, ruins and story spots 19, ~2.3 MB, and the landmarks (railways,
    // port, power station, hospital, schools, salvage, graveyards, military) 39, ~3.9 MB,
    // 2026-11-08; the building audit's quarry, mine, cabin and fence models and the fitted
    // shells ~1.6 MB, 2026-11-09; the location audit's hospital, field hospital, works halls,
    // dam crane and buoys ~1.7 MB, 2026-11-09; Blackwater Prison's cell houses, towers,
    // floodlights, bars and bunks and Riverwood's sawmill, shacks and boats ~1.7 MB,
    // 2026-11-09; Southern Military Base's vehicles, bunkers, posts and sheds and Murder
    // Cabins' camp ~1.4 MB, 2026-11-09; Eastport's fishing hut and boats and the mountains'
    // scanned cliff and rocks ~0.47 MB, 2026-11-11; the Superstore's furniture, 23 models
    // from the owner's store downloads, ~0.9 MB, 2026-11-11; the strait's pylons, bridgehead
    // booths and lookouts, tetrapods, shore rocks, cliffs, driftwood and wrecks, ~0.6 MB,
    // 2026-11-11; the bridgeheads' guard towers and watchtowers, ~0.16 MB, 2026-11-11; the
    // strait roads' motel, its sign, picnic shelters, payphones and a produce stall, ~0.55 MB,
    // 2026-11-12; the motor court, its fuel dispensers, the reflector poles and the highway
    // stops' filling station, ~0.62 MB, 2026-11-12; the mega hospital's four blocks, sky
    // bridges and 28 furniture models from the owner's hospital downloads, ~1.7 MB, 2026-11-13; the
    // outer ring's plant, laundry, kitchen, canteen, fire engine and helicopters, ~1 MB, 2026-11-13;
    // Skyline Residences' storeys and 35 furniture models from the owner's downloads, ~1.4 MB,
    // 2026-11-13; Downtown's and the Stadium's 31 downloads (street furniture, taxis, a bus,
    // rooftop plant, desks, masts, scoreboards, goals, booths, carts) and the stands and pitch
    // lines, ~1.7 MB, 2026-11-13; the Arena District's arena, station and platform, 35 downloads to
    // furnish them (gates, barriers, kiosks, changing rooms, toilets, gym, escalators, coaches,
    // the signal box), and Downtown's office and brick towers, ~2.4 MB, 2026-11-14; Blackwater
    // Prison's keep, watchtower, guard posts, moat bridge and quay (textured) and 42 downloads to
    // furnish the flagship, its yard and its mountains, ~4.5 MB, 2026-11-14; the Bauhaus block's
    // storeys and stair, and coplanar faces lifted apart across the island (zfix-v3), ~0.2 MB,
    // 2026-11-14; the Old Dam's spillway section (the USACE gravity dam), ~1 MB, 2026-11-14;
    // the locations upgrade's 32 downloads (Eastport's cranes, ships and port machines, the
    // military base's aircraft and launchers, the airfield's aircraft, the villages' huts and
    // market), its 22 enterable buildings and the terminal's containers, ~7.6 MB, 2026-11-15;
    // the super yacht textured, ~1 MB, and the coastal towns' 13 enterable houses and the owner's
    // 42 downloads for Fisher's Cove's quay and Bayview's marina and seafront, ~3.6 MB,
    // 2026-11-17; Forgotten Ruins' 13 procedural Maya buildings and the owner's 64 downloads for
    // its rainforest (two tree species, undergrowth, statues, stelae, rocks, the camp), ~7.9 MB,
    // and its great temple and temple town (8 procedural buildings) and 6 more downloads (the
    // stilt houses, the jeep, the rope bridge, banners, skulls, vases), ~2 MB; the last 30 of the
    // owner's downloads for it (palms, a cypress, a tall tree, ferns, bushes, banana and tropical
    // plants, hanging vines ~2.7 MB of it, rocks, shrines, pillars, chests), ~6.9 MB; its
    // torches, Chac Mool, skeletons and ladders, ~0.3 MB, 2026-11-17; East Works rebuilt: 11
    // procedural models (boiler towers, chimneys, halls, tanks, the yard floor) and the owner's
    // 14 downloads for it, ~2.8 MB, 2026-11-17; the Old Fortress: 23 procedural models (the
    // base and its vaults, towers, walls, gatehouse, keep, hall, barracks, chapel, stables, the
    // bridge, the breach, the scaffold), ~3.3 MB, and the owner's 54 downloads to furnish and
    // besiege it (siege engines, cannons, the outer gate, thrones, tables, racks, shields,
    // banners, chandeliers, the cage, the bell, the smithy, carts, flags), ~3.1 MB, 2026-11-17;
    // Fisher's Cove's 40 m motor yacht in place of the enterable one, ~0.2 MB, 2026-11-22; the
    // parked vehicles, 33 from the owner's two Comrade1280 packs (23 cars in their colours, taxi,
    // patrol car, ambulance, tow truck, vans, buses, garbage and fire trucks), ~4.8 MB,
    // 2026-11-23; 191 buildings' far LODs with texture coordinates and their views' mean
    // colours for the far atlas, ~0.7 MB over the flat ones they replace, 2026-11-23; the
    // Southern Military Base's wall and its five new buildings, ~1.3 MB with their far LODs on
    // the far atlas again, 2026-11-23; Northstar Town, Millhaven, Crossroads and Riverwood
    // rebuilt: 48 houses modelled in Blender, two to four storeys with stairs and roof tops, in
    // place of the downloaded one-storey houses on their streets, ~6.7 MB, and the far atlas laid
    // out again with them, ~0.1 MB, 2026-11-27; the world polish's eleven lot boundaries and
    // fourteen pieces of room furniture, from the owner's downloads, ~0.65 MB, 2026-11-29; the
    // fifty infill buildings in the five towns, 30 designs modelled in Blender, two to five
    // storeys with stairs and roof tops, ~4.1 MB, and the far atlas laid out again with them,
    // 2026-11-29); La Shopping in Southgate's place: the mall, its garage and eight city
    // buildings modelled in Blender, and seven of the owner's downloads for the plaza and the
    // streets (food truck, billboard, street shop, concrete block, bollard, jersey fence, crowd
    // barrier), ~2.4 MB, 2026-11-29; the older procedural buildings' near LODs textured, their
    // panes framed (dress_generic.mjs: apartment, townhouse, bungalow, police station, strip
    // mall, modern house), ~1.1 MB, 2026-11-29; the towns' dead space built on, 18 designs
    // modelled in Blender (72 buildings in Millhaven, Riverwood and Northfield), and the far
    // atlas laid out again with them, ~2.1 MB, 2026-11-29; the hospital quarter's 29 buildings
    // and Skyline's three towers (lobby, storey and roof each), modelled in Blender, two to six
    // storeys with stairs, roof tops and interiors, ~5.0 MB, 2026-12-05; their lifted faces'
    // edges closed (offset_coplanar.mjs skirts, owner: "check for no gaps … edges, corners"),
    // ~0.45 MB, 2026-12-05; the props' coarser LODs rebuilt to look like their near LOD (final
    // map LOD audit, match_prop_lods.mjs: normals, colours per vertex and the shape to half a
    // pixel where they take over, owner: rocks and wrecks "change form/shift depend on
    // distance"), ~5 MB, 2026-12-06.
    expect(total / 1024).toBeLessThan(125.5);
  });
});
