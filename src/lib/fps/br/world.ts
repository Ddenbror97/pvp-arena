/**
 * Project Island (Battle Royale) world coordinates, shared by the server room, the client
 * renderer, the map UI and the art pipeline (art/br/build_world.py writes the same numbers).
 *
 *  - metres; origin at the map centre; +x east, +z south (three.js: -z is north); +y up;
 *    sea level is y = 0;
 *  - the playable square is [-5000, 5000] on x and z (10 x 10 km);
 *  - the map grid is columns A–J (west → east) by rows 1–10 (north → south), 1 km per cell,
 *    exactly the concept map's grid, so "Superstore E9" on the map is E9 in the world.
 */
export const WORLD_SIZE = 10_000;
export const WORLD_HALF = WORLD_SIZE / 2;
export const MAP_CELL = 1_000;
export const MAP_COLUMNS = "ABCDEFGHIJ";

/**
 * Static data published with the world. Only the files named here are published: the steps
 * they were derived from are kept in art/br/world-base (heights, land covers, metas) and
 * art/br/models-base (models), and `node scripts/br/published-assets.mjs` lists what a new
 * revision has left behind in public/.
 */
export const WORLD_ASSETS = {
  revision: "quarter-v5",
  // height.v2 (2026-11-16, art/br/grade_roads.py): height.v1 with the roads graded where the
  // later relief left them climbing a rock face (84 stretches, none steeper than 23 %).
  // height.v3, landcover.v2, world.v2 (2026-11-17, art/br/forgotten_ruins.py): Forgotten Ruins,
  // its plaza, escarpment, cenote and rainforest, and the POI.
  // height.v4, landcover.v3, world.v3 (2026-11-17, art/br/old_fortress.py): the Old Fortress's
  // hill (the ledge round its base, the ditch on the north and the bridgehead), the field of fire
  // cleared round it, and the POI.
  // height.v5, landcover.v4, world.v4 (2026-11-18, art/br/polish_roads.py): the roads audited:
  // hooks and spikes at the junctions gone, doubled roads and stubs to nowhere removed, roads
  // short of a bridge joined to it, the quarry's haul roads onto the network, longer dead ends
  // given a site; their ground eased smooth along them (bumps over 35 cm: 33 → 7).
  // height.v6 (2026-11-23, art/br/military_apron.py): the Southern Military Base's flight line
  // levelled to the base's pad between its south wall and the runway (it lay over a 4 m hump,
  // and every hangar and most aircraft placed there were refused for want of level ground).
  // height.v7 (2026-12-04, art/br/runway_trench.py; owner: "military land strip not correct"):
  // the old south road's cut across the same runway filled (up to 1.5 m deep, 944–980 m from
  // its west end, left when runway_road.py took the road off), from the apron to the coast.
  // height.v8, landcover.v6, world.v7 (2026-12-05, art/br/hospital_quarter.py): the Central
  // Hospital quarter: a ring road round the campus and three links onto the network, graded (at
  // most 8 %, level across with their pavements), its 29 building plots and three plazas
  // levelled, pavements and plots paved; the ground surface re-baked (surface-v6).
  // height.v9 (2026-12-06, art/br/lake_banks.py; owner: "broken UX here at the water", the Old
  // Dam): a bank built up along every lake edge where the water stood in the air over lower
  // ground (the reservoir's east bank and the dam's ends, two ponds by the south coast).
  height: "/fps/br/height.v9.hf",
  // landcover.v5, world.v5 (2026-11-23, art/br/runway_road.py): the base's south road (1095)
  // ends 50 m out on the flight line instead of crossing the runway to the coast road; the
  // ground surface re-baked from it (surface-v5).
  landcover: "/fps/br/landcover.v6.lc",
  // world.v6 (2026-11-29): world.v5 with Southgate named La Shopping (its mall, layout.ts).
  meta: "/fps/br/world.v7.json",
  // sites-v1 (the facades-v1 manifest, its mid-distance LODs of 54 models on the facade atlas,
  // with the 2026-11-11 location models added by add_models.mjs; "sites" because a
  // locations-v1 revision already existed) with the works halls' fit-outs measured again and
  // the lighthouse's keeper's house made enterable (art/br/fitout/halls.py, access-v12), and
  // the walls and railings beside every stair flight solid again
  // (art/blender/br/restore_stair_sides.mjs, access-v13).
  // Then (eastport-v1, add_models.mjs) the owner's 2026-11-11 downloads for Eastport and the
  // mountains: a fishing hut, two boats and three scanned rocks.
  // Then (estates-v1, add_models.mjs) the owner's downloads for the south-west coast and the
  // estates: two houses, a super yacht, a pool, a lifeguard tower and beach props; and
  // (access-v14, art/br/fitout/estates.py) the houses and the yacht made enterable.
  // Then (paint-v1, art/blender/br/paint_flat_models.mjs) the six untextured models painted:
  // the airfield hangar, field hangars, plane shelters, army tent, lookout and humvee; and
  // (zfix-v1, offset_coplanar.mjs) coplanar overlapping faces lifted apart in the buildings and
  // structures (the flicker on copings, parapets and trim). Render only: collision is access-v14's.
  // Then (superstore-v2, add_models.mjs) the Superstore's fit-out rebuilt (stair handrails, rails
  // on the mezzanine's open edges, the partition to the ceiling, the walls lined inside) and the
  // owner's 2026-11-11 store downloads placed in it (the `ss-*` models).
  // Then (strait-v1, add_models.mjs) the strait's bridges and shores: the cable-stayed bridges'
  // A-pylons, the bridgeheads' booths, lookouts and tetrapods, shore rocks, cliffs, revetments,
  // driftwood and wrecks.
  // Then (strait-v2) the bridgeheads' towers: a military guard tower at each mainland end and a
  // watchtower at each island end (the owner's downloads); and (access-v15,
  // art/br/fitout/strait.py) the guard tower's flights and cabin door and the watchtower's deck
  // made walkable (its ladder is climbed through ladders.ts).
  // Then (roadside-v1, add_models.mjs) the strait roads' stops: a roadside motel and its sign,
  // picnic shelters and payphones; and (access-v16, art/br/fitout/roadside.py) the motel's
  // eleven rooms, office, stairs and balcony made enterable.
  // Then (access-v17, art/br/fitout/zipline2.py) the Iron Peaks broadcast tower climbable for the
  // second zip-line: steps onto its base, its ladder's column, its platform and rails.
  // Then (motorcourt-v1, add_models.mjs) the owner's 2026-11-12 downloads for the strait roads: a
  // motor court (reception under a carport canopy, a two-room cabin block), fuel dispensers and
  // reflector poles; and (access-v18, art/br/fitout/motorcourt.py) its three rooms enterable.
  // Then (highway-v1, add_models.mjs) a small filling station for the highway stops along the
  // mainland's and the island's roads; and (access-v19, art/br/fitout/highway.py) its shop
  // enterable, its sidewalk and pump island exact.
  // Then (access-v20, the 2026-11-12 traversal audit) the guard tower's deck stops short of its
  // top flight's side; and (access-v21, art/blender/br/patch_collision.mjs
  // art/br/collision-patch-v21.json) every raised edge a tower's or the tank's climb reaches gets
  // a collision rail, clear of the climb itself.
  // Then (hospital-v1, art/blender/br/build_hospital.mjs and the owner's downloads) the mega
  // hospital: four enterable blocks, their sky bridges, and the furniture for their rooms.
  // Then (fixes-v1, 2026-11-13 fixes) the helidecks (build_helideck.mjs) in place of the
  // downloaded helipad, the hospital blocks mega-v3 (breakable windows, stair soffits and
  // railings) and the Skyline storeys' open lift shaft (build_condo.mjs).
  // Then (access-v23, art/br/fitout/painted-doors.py, on top of fixes-v1) the painted doors of
  // the wooden house (rural-wood-4, its back) and the works shed (ind-warehouse-1, its front
  // and west end) made real.
  // Then (downtown-v1, add_models.mjs) the owner's 2026-11-13 downloads for Downtown and the
  // Stadium: street furniture (shelters, kiosks, lamps, benches, bins, cash machines, phone
  // booths, billboards, a sign gantry, barriers), taxis and a bus, rooftop plant, office desks;
  // floodlight masts, stands, scoreboards, goals, turnstiles, ticket booths and food carts.
  // Then (arena-v1, add_models.mjs) the Arena District: the arena (build_arena.mjs: two bowls,
  // three concourse levels, rooms, stair towers, the roof catwalk), the railway station and its
  // platform (build_station.mjs), and the owner's 2026-11-14 downloads to furnish them (gates,
  // barriers, kiosks, changing rooms, toilets, gym, escalators, coaches, the signal box).
  // Then (lod-v1, art/blender/br/relod.mjs, performance audit 2026-11-14; render only, so the
  // revision and collision stay arena-v1's) lighter far LODs for the brick shop rows, parked
  // cars, boxcars and a few more, and the LOD rings `furniture` and `shop` (props-renderer.ts
  // RINGS).
  // Then (metro-v1, add_models.mjs) the owner's 2026-11-14 downloads for the Downtown metro: a
  // tennis court, skatepark ramps and rails, a car wash with its cafe, a car showroom, a burger
  // joint and a Victorian glasshouse; and (access-v24, art/br/fitout/metro.py) the burger joint,
  // the showroom (its mezzanine and stair), the glasshouse and the car wash's cafe enterable.
  // Then (blackwater-v2, add_models.mjs on access-v24) Blackwater Prison, the flagship
  // (2026-11-14): the keep, the watchtower, the guard posts, the moat's bridges and quay
  // (build_blackwater.mjs) and the owner's downloads to furnish it (cells, the mess, the armoury,
  // the battlements, the yard, the mountains' cliff rocks).
  // Then (fixes-v2, 2026-11-14) the Bauhaus block's three upper storeys and their stair
  // (access-v25, art/br/fitout/bauhaus.py); the condo, office and brick storeys rebuilt with their
  // ceilings open over the stair well (build_condo.mjs skyline-v3); and coplanar faces lifted
  // apart again across the island (offset_coplanar.mjs --tag=zfix-v3: Downtown's office and brick
  // towers had never had it, and flickered from the air).
  // Then (dam-v1, 2026-11-14) the Old Dam's spillway section (`dam-spillway`, the USACE gravity
  // dam turned to the wall's axis; its powerhouse as boxes).
  // New revisions derive from this manifest (add_models.mjs <from-models>).
  // Then (todo-v1, 2026-11-15) the Bauhaus block built procedurally (build_bauhaus.mjs, its
  // front door authored in collision.entrances), the Arena District's car park
  // (build_carpark.mjs), the arena's aisles up from the pitch, Blackwater's tower bands as rings
  // and railings for its rails (bw-v2); the new models' coplanar faces lifted (zfix-v4).
  // Then (locations-v1, 2026-11-15) the locations upgrade: the owner's 32 downloads for Eastport's
  // container terminal and fishing quay, the military base, the airfield and the villages, and 22
  // enterable procedural buildings (build_locations.mjs: doors, stairs to every floor, rooms;
  // their doors authored in collision.entrances); the new models' coplanar faces lifted (zfix-v5).
  // Then (yacht-v1, 2026-11-17) the super yacht rebuilt from the owner's re-download: textured
  // (the old build had fallen back to a flat silhouette), the people on its decks dropped, its
  // collision voxelised again without them, and its access-v14 fit-out applied again
  // (access-v26: decks, salon, flybridge, the stair down, the lower deck's cabins and doors);
  // its coplanar faces lifted (zfix-v7).
  // Then (coast-v1, 2026-11-17, add_models.mjs) the coastal towns rebuilt like the owner's
  // pictures: Fisher's Cove a painted fishing harbour village, Bayview a white Mediterranean
  // marina town (build_coast.mjs: 13 enterable houses; the owner's 42 downloads for their quays,
  // marina, promenade and beach: boats, nets, pots, palms, lamps, terrace furniture).
  // And then (ruins-v1, 2026-11-17) Forgotten Ruins: 13 procedural Maya buildings
  // (build_ruins.mjs: the pyramid and its tunnel, the palace, the tower, temples, the acropolis's
  // tunnels, the ball court, the arch, walls, stelae, paving) and the owner's downloads for its
  // rainforest (two tree species, the jungle and palm, with impostors), undergrowth, statues and
  // stelae, rocks and the expedition's camp.
  // Then (works-v1, 2026-11-17) East Works rebuilt as its card draws it: the power station
  // (build_works.mjs: three brick boiler towers, two enterable chimneys, the turbine hall, the
  // control house, the workshop, domed tanks, a pipe rack, yard floors) and the owner's 14
  // downloads (smoke stacks, cooling cells, the tank farm, tanks, boilers, machines, cabinets,
  // conveyors, pipes, valves, warning lights).
  // Then (fort-v1, 2026-11-17) the Old Fortress (build_fortress.mjs: the base with its cellars,
  // vaults, dungeon and tunnels; curtain walls with wall-walks, the breach; round and square
  // towers, the gatehouse, the keep, the great hall, the barracks, the chapel and its bell
  // tower, the stables, the bridge, the rubble ramp and the scaffold) and the owner's downloads
  // for it (siege engines, the city gate, thrones, tables, racks, shields, banners, chandeliers,
  // the cage, the bell, the smithy, carts, flags); the new models' coplanar faces lifted
  // (zfix-v9).
  // Then (fort-v2, 2026-11-18): the fortress's and the ruins' stairs walk on 5 cm ramps as the
  // old buildings' do; the fortress's tower roofs, door reveals, floor undersides and the keep's
  // plinth; the towers' lift shaft open through their roofs (skyline-v4); coplanar faces that
  // only overlap at their edges lifted too (zfix-v11); the car parks' bay lines drawn near only.
  // roads-v1: the fort-v2 models and collision on the polished roads (the same files).
  // bay-v1 (2026-11-18): Fisher's Cove's and Bayview's houses rebuilt (coast-v2) with their
  // plinth 3 cm proud of the walls, the rest of their coplanar faces lifted (zfix-v12) and the
  // window glass seated on the walls dropped (glass-v3, also the East Works); the small houses'
  // stray shelf boxes out of the collision.
  // stilt-v1 (2026-11-18): the rusty stilt house enterable (doorways, an upper floor, authored
  // collision with ramped stairs: art/blender/br/rusty_house.mjs).
  // harbor-v1 (2026-11-18): Fisher's Cove's street lights rebuilt with their posts (pole-v1:
  // the near LOD had lost them, the lamps hung in the air); the harbour yard's containers.
  // soffit-v1 (2026-11-18): the outside undersides of the apartment, bungalow, townhouse, police
  // station and strip mall face down again on their near LODs (eaves-v1,
  // art/blender/br/exterior_undersides.mjs: interior_style had lit every downward face as a
  // ceiling, so balconies, eaves and window heads turned white within 100 m and dark beyond);
  // the arena, its stands, masts and car park, the Bauhaus block and the apartment through the
  // coplanar lift again (zfix-v13); the airfield hangar repainted (paint-v2: silver arch, blue
  // sides, cream ends); the Victorian glasshouses (Riverside Park, Blackwater) glazed: frames cut
  // from the texture, see-through glass between (glass-v4, art/blender/br/glasshouse.mjs).
  // sweep-v1 (2026-11-19): every coplanar face left on the island lifted (zfix-v14, 14 passes of
  // offset_coplanar over the whole revision until none remained: 17,261 faces in 195 models, the
  // airfield terminal's wall bases among them, owner: "this building at the airfield flicker");
  // the glow taken off the East Works pipe pieces, Eastport's trawler and the lifeguard booth
  // (glow-v1, art/blender/br/strip_emissive.mjs: "white items at east works").
  // tone-v1 (2026-11-22, set_lods.mjs): far LODs only. The towers' storeys and lobbies (flat-v1),
  // the apartment block (far-v3) and the Bauhaus block (far-v2) flat, in faint bands of their
  // walls' average colour, and marked `air: "far"` (props-renderer.ts AIR_FLAT): they flickered
  // from the parachute. The 99 textured-kit buildings (the fortress, the ruins, the coast towns,
  // East Works, the 2026-11-15 locations, Blackwater) in their textures' own colours (tone-v1;
  // eleven of them through offset_coplanar again, zfix-v16): they were about twice too light.
  // jungle-v1 (2026-11-22, set_lods.mjs + drop_backfaces.mjs): the tall billboards' and the
  // roadside billboard's middle and far LODs without the inward copies of their ad panels
  // (back-v1: the panels blinked from the parachute); the J-type hangar re-cut from its pre-cut
  // model with its end walls kept (access-v27, zfix-v17); the Cessna 402 painted (livery-v1);
  // Forgotten Ruins' trees and tree-high plants on the "jungle-tree" ring (props-renderer.ts).
  // yacht-v1 (2026-11-22, process_assets.mjs + build_collision.mjs): the 40 m motor yacht
  // (cove-yacht, the owner's download at its own size) for Fisher's Cove's super yacht.
  // windows-v1 (2026-11-23, from yacht-v1): every building's window glass breakable (glass_panes.mjs). The
  // glass the near LODs drew themselves (the procedural houses' opaque dark slabs, the textured
  // kit's see-through glass) is out of 51 models' near LODs and listed as panes
  // (window-panes.json, panes.ts), and the collision boxes in their openings are cut away (a
  // broken pane is an opening). The buildings that had no window at all (the brick corner
  // shops, the garage, the quonset, the long shed, the diner's ends) have windows cut through
  // their plain walls, framed and glazed with panes, also drawn on their middle LODs; the
  // windows that were only painted on (the clapboard and stone farmhouses, the mobile home, the
  // stilt house, the bungalow, the diner, brick-shop, rural-store-3) are cut and glazed where
  // they were painted (cut_windows.mjs).
  // vehicles-v1 (2026-11-23, from windows-v1, process_assets.mjs + build_collision.mjs): 33
  // parked vehicles from Comrade1280's passenger and civil-service packs (pc-*, civ-*; the
  // passenger cars also in repainted colours, `paint`), placed where the sedan, pickup, cop
  // cruiser, taxi, ambulance, tow truck and box truck were: those had been reduced to 13–17 %
  // of their triangles and drew with hanging bumpers and sunken, leaning wheels (owner,
  // 2026-11-23: "audit all veicels. some are broken like this taxi").
  // far-facades-v1 (2026-11-23, the same world: build_facades.mjs --far on the vehicles-v1
  // manifest): 191 buildings' far LODs, which were a few flat-coloured boxes, take their near
  // model's five views from an atlas of their own (`farFacades`), so a town seen from the plane
  // or under the canopy is filtered texture, not a field of sub-pixel window bars or of blank
  // boxes (owner, 2026-11-23: "blinking/flicker buildings on distance … in the
  // airplane/parachute", "the buildings looks strange").
  // garrison-v1 (2026-11-23, from far-facades-v1 and vehicles-v1, build_garrison.mjs +
  // build_collision.mjs): the Southern Military Base's perimeter wall (mb-wall, in place of
  // the hesco baskets the base's road ran through) and its new enterable buildings: the air
  // operations tower, two command bunkers, pillboxes at the gates, three-storey barrack
  // blocks, armouries (owner, 2026-11-23: "its way to much dead space areas … build new
  // military buildings and maybe a wall around the military base", "fun military buildings,
  // bunkers maybe aswell? enterble multible floros").
  // garrison-v2 (glass_panes.mjs, offset_coplanar.mjs zfix-v20): their windows' glass
  // breakable (the tower's, the barrack blocks' and the armouries'; the bunkers' and pillboxes'
  // slits are open), their coplanar faces lifted.
  // far-facades-v2 (the same world: build_facades.mjs --far on garrison-v2 with the far LODs
  // the far-facades-v1 pass started from): the far atlas again, with the five new buildings on
  // it (196 models).
  // milprops-v1 (2026-11-23, from far-facades-v2 and garrison-v2, process_assets.mjs +
  // build_collision.mjs): the owner's downloads for the base (owner, 2026-11-23: "find sketch 3D
  // items aswell to download"): concrete roadblocks, L-shaped sandbag positions, ammunition
  // crates and boxes, olive and fuel drums, loaded missile racks (the JAC3D pack's FBX through
  // art/br/assets/convert_fbx.mjs); with world.v5 (the south road off the runway).
  // plinth-v1/v2 (2026-11-24, from milprops-v1; build_garrison.mjs TAG garrison-v3,
  // offset_coplanar.mjs --tag=zfix-v21, glass_panes.mjs plinth-v1 plinth-v2): flicker (owner,
  // 2026-11-24: "fix those flicker"). The base's buildings' plinths stand 3 cm proud of their
  // walls (flush, they fought the walls' bottom), the perimeter wall's olive band is part of its
  // panel, and the coplanar lift now works in rounds (faces stacked on one plane were lifted the
  // same 1.5 cm and fought again): every model's faces that still overlapped are apart, among
  // them the roadside motel's and the warehouse's. Far LODs unchanged (far-facades-v2).
  // bwfix-v1 (2026-11-25, from plinth-v2; owner's Blackwater Prison report): the cell houses'
  // walls carried 12 cm into the ground (extend_footing.mjs footing-v1: the downloaded shell
  // stopped 0.2 m above the yard, "a building looks like to stand abit in the air"); the
  // chapel's door sill and the wood strip under its door lifted 1.5 cm off the yard's plane
  // (groundlift-v1: they fought it, "a door that flickers"); the keep's and the watchtower's
  // stair collision as ramps of 5 cm steps (stair_ramps.mjs + patch_collision.mjs: their 19 cm
  // treads jolted the body a riser a tick, "lagg in tight space and corners").
  // (footing-v2, 2026-11-28, render only, in towns-v4's manifest: the cell houses' mid LOD again
  // with the facade atlas's texture coordinates, which footing-v1's run had pruned: they drew
  // in one colour from 300 m to 1.1 km.)
  // (courtyard-v1, 2026-11-28, render only, in towns-v4's manifest: the keep's far LOD with the
  // courtyard's walls, fix_keep_far_courtyard.mjs: from the air past its far ring the moat's
  // water showed in the courtyard.)
  // hosp-v1 (2026-11-26, from bwfix-v1; owner's Central Hospital report: "items that stands
  // in the air"): the vital signs monitor's stand gets a solid pole (add_pole.mjs pole-v1: its
  // own was a sliver in LOD0 and gone in LOD1, the monitor hung over the floor on nothing). The
  // layout's part (layout.ts): the wards' wall cupboard off the window, the tents down onto
  // their stakes. Collision unchanged but for the tents' placement.
  // gaps-v1 (2026-11-27, from hosp-v1; owner's report "buildings that is incompleted built.
  // prison, some single buildings", art/br/fitout/gaps.py + patch_parts.mjs): the townhouse's
  // west window the stair crosses walled up; the strip mall's roof stair walled outside and at
  // the back; the shed's inner doorway's collision fitted to its wall (0.58 m → 0.88 m); the
  // long wooden house's floor carried out to its walls; the apartments' stairwell door's slit
  // past the corridor wall closed; the Blackwater keep's slot under the roof's courtyard
  // parapet closed, its rounded ends' merlons every 2 m and their openings' ends drawn; the
  // quay's walk carried over the yard's dip into the moat.
  // towns-v1/v2/v3 (2026-11-27, from hosp-v1; owner: "re-build 4 major citys … i dont want to
  // have the sketch houses … build 12 diffrent apartment/houses for each nighberhood with
  // multible floors and roof topps"; "build in blender in the cloud"): Northstar, Millhaven,
  // Crossroads and Riverwood rebuilt with 48 houses modelled in Blender (art/blender/br/towns,
  // build_towns.mjs: two to four storeys, a stair to every one and a roof top on every house,
  // twelve designs a town in its own architecture) in place of the downloaded one-storey
  // houses, shops and bungalows on their street grids. towns-v1: the models (add_models.mjs),
  // their coplanar faces lifted (zfix-v22); towns-v2: their windows breakable panes
  // (glass_panes.mjs) and their bullet fill (fill_collision.mjs); towns-v3: the far atlas laid
  // out again with them on it (build_facades.mjs --far, far-facades-v3: 244 buildings on
  // 4096 × 1872). Collision payload 24.7 MiB (23.4 before; budget 26: their walls collide as
  // bands, not per window).
  // towns-v4 (2026-11-27): gaps-v1 and towns-v3 together (no building changed by both; the
  // manifests merged model by model).
  // polish-v1 (2026-11-29, world polish; owner: "repetitive walls, fences and neighbourhood
  // boundaries", the old white fence "players can walk over it like its nothing", "empty and
  // unrealistic interiors"): towns-v4 (add_models.mjs) without the yard fence and pickets, with
  // eleven lot boundaries that all collide, none over 1.05 m (jumped): plank fences whole and
  // broken, stone, rendered and concrete garden walls, a broken wall; rails, iron bars and broken
  // pickets as see-through collision (bodies only: shots and sight pass, static-world.ts);
  // fourteen pieces of room furniture (furnish.ts); and the owner's Riverwood finds and the five
  // towns' sweep fixed: the barn's shop floor carried to its walls, its stair and landing walked
  // and its loft door opened (fix_barn.mjs); the church's, fire station's, mobile home's and wood
  // house's floors carried to theirs (floor_gaps.mjs); four of the rebuilt houses built again
  // with the town kit's roof and window fix (the lookout house, the Victorian, the saltbox and
  // the cottage with its tower).
  // infill-v1/v2 (2026-11-29, from polish-v1; owner: "build around 50 new houses to the
  // nighberhoods they have alot of open/deadspace … do not build similar buildings that we have.
  // new design, new looks. can be apartments/houses multible floors and rooftops", "diffrent
  // color/interiors on those new 50 buildings"): thirty new designs from the town kit
  // (art/blender/br/towns/designs_infill.py: two to five storeys, a stair to every floor and a
  // roof top on each), fifty of them in the five towns' empty lots (layout.ts infill: Northstar
  // 7, Millhaven 14, Crossroads 7, Riverwood 10, Northfield 12), their rooms in four finishes no
  // older house has (interior-style.ts loft, modern, heritage, rustic). infill-v1: the models
  // (add_models.mjs), their coplanar faces lifted (zfix-v24), their windows breakable panes
  // (glass_panes.mjs) and their bullet fill (fill_collision.mjs); infill-v2: the far atlas laid
  // out again with them on it (build_facades.mjs --far, far-facades-v4: 274 buildings on 4096 ×
  // 1904 by a skyline packer, the town kit's houses at 2.75 px/m).
  // lashop-v1/v2 (2026-11-29, from infill-v2; owner: "remove big white emty building and the
  // sketch 3D houses and build a big shopping center instead with multible floors and roof-top,
  // garage and some other buildings outside and rename south-gate to La shopping"): Southgate
  // rebuilt as La Shopping (layout.ts southgate): the mall (art/blender/br/towns/mall.py: 116 ×
  // 70 m, three floors and a roof deck round a mall street under a glass lantern, 52 shops and
  // two department stores), its garage (three decks, ramps a car drives), eight city buildings
  // round them (designs_lashopping.py) in place of the sketch houses, strip malls and the school,
  // and the owner's downloads on the plaza (a food truck, a market cart, a billboard, bollards,
  // concrete blocks, jersey barriers, crowd barriers). lashop-v1: the models (add_models.mjs),
  // their coplanar faces lifted (zfix-v26), their glass breakable panes (glass_panes.mjs) and
  // their bullet fill (fill_collision.mjs); lashop-v2: the far atlas laid out again with them on
  // it (build_facades.mjs --far, far-facades-v5: 285 buildings on 4096 × 1904, the town kit's at
  // 2.3 px/m, the mall at 1.4: its far LOD first shows 800 m off).
  // more-v1/v2 (2026-11-29, from lashop-v2; owner: "Yes build more buildings, unqiue designs to
  // what we already have", "ensure no gaps/wrongly built buildings"): the towns' dead space
  // built on, 72 buildings of 18 designs none of the towns had (designs_more.py; layout.ts
  // gridTown `more`): Millhaven's bare east half and sparse blocks (44: a court tenement, a
  // clock hall, an owner's villa, a print works, chapel lofts, dock flats), Riverwood's middle
  // (16: a porch farmhouse, a ranger station, a sunroom cottage, timber rows, a tannery loft,
  // boat builders) and Northfield's ring past its outer streets (12: a Cape Cod, a Tudor house,
  // a prairie house, court condos, a mid-century house, a corner pharmacy); their empty lots
  // (scripts/br/map-audit/deadspace.ts) 39 → 1 %, 22 → 2 %, 28 → 5 %. more-v1: the models
  // (add_models.mjs), their coplanar faces lifted (zfix-v27), their windows breakable panes
  // (glass_panes.mjs) and their bullet fill (fill_collision.mjs); more-v2: the far atlas laid
  // out again with them on it
  // (build_facades.mjs --far, far-facades-v6: 303 buildings on 4096 × 1888, the town kit's at
  // 1.9 px/m, still 1.6 × what a pixel covers where their far LOD first shows, 600 m off).
  // fix-v1 (2026-11-29, art/br/collision-patch-fill-v1.json; art/blender/br/audit_solid_fill.mjs):
  // more-v2 with 30 props that are groups of things (the airfield's crates and lid, racks, a
  // howitzer, desks, a basketball hoop …) colliding as columns of what is drawn instead of one
  // box round them all (owner: "there is some invisible wall around all these military boxes").
  // slits-v1 (2026-11-29, owner: "gap in the wall, incorrect built new building"; the school
  // "looks generic and poor ux … no windows"): fix-v1 with 53 town-kit designs rebuilt on the
  // kit's fixes (art/blender/br/towns/townkit.py: partitions carried to the wall a neighbour
  // draws, no window where a partition or a neighbour's wall meets a side, the re-entrant
  // corners closed, partitions to a shopfront's glass; audit_slits.py: 41 designs had slits,
  // none now) and the school rebuilt in the kit (designs_school.py: a four-storey classroom
  // wing, a three-storey block and a link, real windows on every floor, in place of the
  // downloaded model whose three lower floors were stretched panels). Their coplanar faces
  // lifted (zfix-v28), windows breakable panes (glass_panes.mjs), bullet fill rebuilt.
  // slits-v2: the far atlas laid out again with them (build_facades.mjs --far,
  // far-facades-v7: 303 buildings on 4096 × 1872 at 1.9 px/m).
  // rails-v1 (2026-11-30, new-buildings collision audit): slits-v2 with La Shopping's mall and
  // garage rebuilt from mall.py with five new rails where a floor edge was open over a drop (the
  // mall's two store stairs at their roof landings, a fall of up to 10.5 m down the shaft; the
  // garage's two stairs at their top-deck landings and the top deck's ramp hole at its foot end,
  // 2.2 to 3.5 m). The rebuild differs from shop-v1 by the rails alone (their 120 and 204
  // triangles, carried into the published near LODs by carry_rebuild.mjs; LOD1 and the far LOD
  // unchanged) and by their five collision boxes (build_collision.mjs).
  // far-flat-v1 (2026-11-30, owner: buildings "become painted, or progressively load as the
  // player approaches"; "remember buildings have diffrent colors inside/outside"; at the ruins
  // "ligher green threes that flimmer/change form and buildings that paint"): rails-v1 with a
  // building's three LODs made one look. Nothing loaded late: each LOD was its own picture of
  // the building, and it changed colour at every ring. The same world (placements and
  // collision are rails-v1's); only LOD1 and far LOD files and the two atlases differ:
  //  - far-facades-v8: the far atlas photographed again, of the near LOD as the game itself
  //    draws it (rooms painted, panes in), with each texel's share of glass in the alpha
  //    (scripts/br/facades; facade-glass.ts draws that share as glass, the rest as wall);
  //  - facades-v3: the middle atlas photographed again alike (the 52 buildings it had, on the
  //    layout it had: their middle LOD files are unchanged);
  //  - looks-v1: every other building's middle LOD in the colours the near LOD shows where its
  //    faces lie (match_mid_lods.mjs: 249 files, the towers' storeys with their rooms' walls);
  //  - far-flat-v1: the ruins' paving and seven tall plants' far LODs cut from their middle
  //    LODs' own surfaces (flatten_far_lods.mjs: the paving's gaps, the leaves their textures
  //    cut out), 74,000 triangles fewer among them.
  // trunk-v1 (2026-11-30, owner: "broken threes … they are invisible"): far-flat-v1 with the
  // island's jungle trees (vegetation species 3) given their trunk and branches back. The
  // model's bark had collapsed to a line, 1,563 of its 1,584 triangles with no area, and only
  // the leaves were drawn; built again as tubes along that line (rebuild_jungle_trunk.mjs: LOD0
  // the same triangles, LOD1 899 for 1,935). Their posts match (vegetation.ts TRUNK.jungle).
  // corners-v1 (2026-11-30, owner: "mini gap found at a new building", a line of light down a
  // brick corner of Millhaven's brewery): trunk-v1 with the town kit's 105 designs' near LODs
  // closed where an outside finish stops a few centimetres short of the face it meets
  // (close_corners.mjs: 8,196 seams, 0.4–4 cm, a strip each in that finish, joined into its
  // part: no draw call added, LOD0 triangles +3.1 %). Collision unchanged.
  // rooms-v1 (2026-11-30, owner: "random block is blocking the stair", a cabin duplex's chimney
  // stack standing in its upper room at the head of the stair; "new building issue door and
  // windows", a chalet's stone base course over its ground floor's windows and door):
  // corners-v1 with 35 stacks inside 30 houses cut away below their top slab (they stood up
  // through every upper room from the first floor, in the outside finish) and 48 base courses
  // in 19 designs cut open round the doors and windows they covered, with their reveals
  // (room_fixes.mjs, from the designs: towns/room_fixes.py; the designs fixed at the source).
  // The stacks' collision boxes cut alike (40 cut, 16 dropped: the window clearance had cut
  // some stacks into pieces).
  // looks-v2 (2026-11-30, owner: "player approaches any building and the building quickly
  // change design outside/inside super fast … its like a flash"): the same world (placements
  // and collision are rooms-v1's), every building's far and middle looks photographed again
  // with its rooms in the shade a room is seen in from far off (interior-style.ts ROOM_SHADE:
  // a room's walls stood in full sun and glowed through the windows in each house's own
  // paint, which one picture a model could not match):
  //  - far-facades-v9: the far atlas and the 295 far LODs' colours (the same geometry);
  //  - facades-v4: the middle atlas (its 52 buildings' middle LOD files unchanged);
  //  - looks-v2: the other 249 middle LODs' faces in those colours (match_mid_lods.mjs).
  // glass-v1 (2026-11-30, owner: "when aiming at windows the granade should not bounch back it
  // should break the window and go in"): looks-v2's models with rooms-v1's collision but four
  // models' window openings, which a collision sheet shut behind or before the breakable pane
  // (the old glass kept as a box, or a skin with no openings): the quarry's hangar (72), the
  // roadside motel (15), the log cabin (2), a stone ranch's (1). Each sheet keeps what is round
  // the opening (open_window_slabs.mjs). The models' manifest is looks-v2's under the new
  // revision.
  // looks-v3 (2026-11-30, owner: "houses around la shopping change design on the roofs/door",
  // from the plane about 300 m up): glass-v1's world, the La Shopping mall's middle LOD with its
  // entrances and the floor under its skylight in the near LOD's colours (they were black
  // slabs and dark concrete, where near and far show the lit hall), and the car park beside it
  // on its middle LOD to the building ring (art/blender/br/la_mall_mid.mjs).
  // jungle-v1 (2026-11-30, owner: "some plants grass on the ground at forgotten ruins that load
  // in late"): looks-v3 with seven jungle plants' middle and far LODs made again from the near
  // one, their leaves kept (art/blender/br/jungle_plant_lods.mjs): the simplifier had taken
  // whole leaves, so past 30 m or 100 m the ruins' alocasias, fan plants, monsteras, elephant
  // ears and thistles were stems or nothing, and came up out of bare ground as you neared.
  // rooms-v2 (2026-12-01, owner: "arena nighberhood buildinds have this issue with the inside
  // lights up when running close to the propertys"): jungle-v1 with the older procedural
  // buildings' (dress-v1: the Arena district's apartment blocks, terraced houses and police
  // station, the bungalows, the strip mall) rooms' surfaces in their other materials marked
  // (art/blender/br/room_surfaces.mjs): their ceilings in the facade's paint and concrete, some
  // walls in its render, stood in the full sun while the rooms round them were in shade
  // (interior-style.ts applyRoomShade).
  // crates-v1 (2026-12-01, owner: "creates still have the invisible wall that be shoot on"):
  // rooms-v2's models with glass-v1's collision but four piles of crates' (the military base's
  // ammunition stacks, the ruins' crates and barrels, the wooden boxes, the harbour's crates
  // under a tarp) as the columns of what is drawn on a 10 cm grid
  // (art/blender/br/audit_solid_fill.mjs --ids, art/br/collision-patch-crates-v1.json): the voxel
  // build's 30 cm cells had left rows of boxes in the gaps between the crates and up to 30 cm
  // proud of their faces, where shots stopped in the air.
  // stairfill-v1 (2026-12-02, owner: "fix the gap at the fortress", "its in some tower"): the
  // fortress's stairs inside floor holes (the round and square towers, the sally port, the
  // gatehouse, the keep, the barracks, the bell tower, the base's cellar stairs) drawn out to the
  // holes' edges: their 0.1 m margins left a dark slit down to the storey below on each side of
  // every flight (build_fortress.mjs `pad`, carried onto the published near LODs by
  // carry_rebuild.mjs: added faces only). Near LODs only; collision unchanged (crates-v1).
  // bands-v1 (2026-12-03, owner: "when i open the door in to the house there is a white line
  // crossed over the door gap"): the town kit's string courses broken at the doorways they ran
  // across (designs.band; art/blender/br/open_bands.mjs on the published near LODs): the
  // Prairie and Tudor houses, the diner, Millhaven's block and container flats, the Victorian,
  // the school. Near LODs only; collision unchanged (crates-v1).
  // caps-v1 (2026-12-03, owner: "found two more gaps", Crossroads' adobe courtyard): the town
  // kit's caps that overhang their walls (the stair houses' flat roofs, 12 cm; the parapets'
  // copings, 4 cm) drawn with their undersides (townkit.py; art/blender/br/close_caps.mjs on the
  // published near and middle LODs of 58 designs): seen from below, the open underside showed
  // the sky between a wall and its cap, and the stair house's roof read as floating.
  // roofs-v1 (2026-12-03, owner: "some gaps at the high Downtown apartments on the roof around
  // the rooftop, same for some Buildings close to la shopping", "reduce the size of the sun
  // chairs", "thise lines makes it flicker"): art/blender/br/roof_fixes.mjs on the published
  // near and middle LODs. The towers' parapet tops (Downtown's and Skyline's condo, office and
  // brick storeys) had been lifted 1.4 cm off their hollow walls by the coplanar pass, a slit
  // the city showed through all along the parapet: the walls go up to them, and the railings'
  // pane bottoms that fought those tops are out. The town kit's coping undersides reach 3 mm
  // past the caps' faces at every corner (a side coping's corners had been left short, a
  // bright line under it). La Shopping's eight designs: the rooms' wall trim lifted off the
  // walls it fought (offset_coplanar.mjs). The sun loungers at 0.6 of their size.
  // Collision unchanged (crates-v1).
  // seams-v1 (2026-12-04, owner: "gap military base", "stair to short at military base", "still
  // gap at door", "other gap found in northfield"): the building kit's corners closed where a
  // yard or concrete finish met another face 2 cm short (close_corners.mjs; the Southern
  // Military Base's ops tower, barracks, armory and bunker, and the village and harbour
  // buildings); the base courses' tops cut off the doorways they ran across
  // (open_wainscot_tops.mjs, four designs); the military HQ's outside stair given the steps
  // down to the ground it lacked (hq_stair.mjs, drawn and collided); and the slot left where a
  // hall partition ends inside a link's doorway walled up in three houses (close_link_slots.mjs,
  // towns/audit_straddles.py).
  // tjunc-v1 (2026-12-04, owner: "fix this gap i marked with red", a hairline along the top of
  // Riverwood's mill row's parapet coping): the T-junctions the earlier cuts left in the town
  // kit's houses mended (art/blender/br/mend_t_junctions.mjs, near and middle LODs of 106
  // designs): a triangle split at each vertex of a coplanar neighbour on its edge, so the
  // rasterizer leaves no pixels open along it. Collision unchanged (seams-v1).
  // jambs-v1 (2026-12-04, owner: "fix those gaps in bayview", a slit beside a ground-floor door
  // and a line of sky under the slab over a roof terrace's stair head): Bayview's six houses'
  // near LODs closed (art/blender/br/close_bay_gaps.mjs): their outside doors' jambs drawn
  // across the wall, and the undersides of the stair head's slab and the parapet copings where
  // they stand out past their walls. Collision unchanged (seams-v1).
  // pitch-v1 (2026-12-04, owner: "fix roof", after the final collision sweep: pitched roofs stood
  // as 30 cm voxel steps, so walking on one rose 30 cm every other tick): the pitched roofs of
  // house, hangar-j, rural-wood-1, old-barn, rural-wood-4, barn, lighthouse, cabin,
  // rural-quonset and cottage-wood collide as drawn
  // (art/blender/br/roof_ramps.mjs, art/br/collision-patch-pitch-v1.json): each sloped plane of
  // the near LOD a ramp of 10 cm slices, the voxel steps under it cut down. Meshes unchanged.
  // (10 cm, not 5: the server's baked island holds every placement's boxes, and 5 cm slices
  // put the room's memory over its budget, br-worker-memory; fire-lookout left as it was, and
  // hosp-main, whose roof stair head stands in a roof plane: br-hospital.)
  // quarter-v2 (2026-12-05, owner: "Battle Royale – Central Hospital & Skyline Residences
  // Expansion"): pitch-v1 with the 38 new models modelled in Blender (art/blender/br/towns:
  // designs_hospital.py, the 29 buildings ringing the hospital; skytower.py, the three new
  // Skyline towers' lobby, floor and roof storeys), published as the town kit's are
  // (build_towns.mjs header: quarter-b1 → quarter-a → zfix-v30 → quarter-v1, their glass
  // breakable panes; collision filled), and the far atlas laid out and photographed again with
  // them on it (far-facades-v10: 333 buildings on 4096 × 1984 at 1.9 px/m; the other buildings'
  // views as they were).
  // quarter-v5 (2026-12-05/06, owner's playtest of the new quarter: "this new building have a
  // block blocking the stairs", "grey inside", "in the new fire building at hospital there is no
  // walls up there", "the new apartments have flimmer", "first floor Gap in the building with the
  // hospital logo", Skyline's lift floor and lobby door gaps): the designs fixed at the source
  // (towns/designs_hospital.py, townkit.py, skytower.py) and the 36 changed models published
  // again by the same chain (quarter-b3 -> quarter-a -> zfix-v33 -> quarter-v4, their panes;
  // collision filled), the fire station's mezzanine walled in as a room
  // (art/br/fsroom-v2.parts.json by patch_parts.mjs, art/br/collision-patch-fsroom-v2.json), the
  // florist's pergola, the pump house's air-conditioning box and the café's planter moved off
  // their roof flights' heads (every new design's stairs walked, map-audit towns-walk), and
  // the far atlas laid out and photographed again (far-facades-v12: 339 buildings on
  // 4096 x 1904 at 1.6 px/m).
  // props-v1 (2026-12-06, final map LOD audit, owner: rocks, wrecked cars, single objects on
  // fields "change form/shift depend on distance"): quarter-v5 with the props' coarser LODs made
  // to look like their near LOD (art/blender/br/match_prop_lods.mjs: the near LOD's normals and
  // colours, rebuilt to half a pixel where they take over, the finer LOD kept where a coarser
  // one had lost parts); the world, LOD0 and collision unchanged (its worldRevision too).
  models: "/fps/br/models/models.props-v1.json",
  // The collision is crates-v1's with seams-v1's stair and slot boxes (ruleset 42), relabelled
  // with each models revision since, pitch-v1's roofs (ruleset 44) and quarter-v1's 38 new
  // models (ruleset 45), with quarter-v5's rebuilt models' boxes and the fire station's walls.
  collision: "/fps/br/models/collision.quarter-v5.json",
} as const;

/** The buildings' fitted doors (scripts/br/doors/bake.mjs): render only, no physics. */
export const DOOR_ASSETS = {
  // v25 (2026-11-17): v24 with the coastal towns' 13 houses' doors (build_coast.mjs).
  // v26 (2026-11-17): v25 with East Works' 13 new doors (build_works.mjs).
  // v27 (2026-11-23): v26 with the Southern Military Base's 14 new doors (build_garrison.mjs).
  // v28 (2026-11-27): v27 with the rebuilt towns' 196 doors (build_towns.mjs), drawn in four
  // styles and sharing four tiles (256 rows more).
  // v29 (2026-11-29): v28 with the fifty infill buildings' doors (build_towns.mjs).
  // v30 (2026-11-29): v29 with La Shopping's buildings' doors (build_towns.mjs).
  // v31 (2026-11-29): v30 with the 18 more-v1 designs' 57 doors (build_towns.mjs), on the
  // house tile the infill's doors use (the bake drew the same door again; the atlas unchanged).
  // v32 (2026-11-29): v31 with the 53 slits-v1 designs' and the new school's 180 doors
  // (build_towns.mjs), on the four tiles the town kit's doors use.
  // v33 (2026-12-05): v32 with the hospital quarter's 29 buildings' and the three Skyline
  // towers' storeys' doors (build_towns.mjs), on the town kit's tiles.
  // v34 (2026-12-06): v33 with quarter-v5's 39 rebuilt models' doors baked again (the bakery
  // flats moved 0.75 m, Skyline's lobbies' 2 m doors, the rehab centre's door opened).
  meta: "/fps/br/models/doors.v34.json",
  atlas: "/fps/br/models/doors.v34.webp",
} as const;

/** Refuse a partially deployed/cached pair instead of drawing a different world than physics. */
export function assertIslandRevision(...parts: Array<{ worldRevision?: string }>) {
  if (parts.some((p) => p.worldRevision !== WORLD_ASSETS.revision))
    throw new Error("Island assets version mismatch");
}

/** Land-cover classes in the land-cover file (byte value = class id). */
export const LAND_COVER = [
  "water",
  "sand",
  "grass",
  "field",
  "forest",
  "rock",
  "urban",
  "road",
] as const;
export type LandCover = (typeof LAND_COVER)[number];

export type PoiKind =
  | "town-large"
  | "town"
  | "town-industrial"
  | "commercial"
  | "mountain"
  | "forest-compounds"
  | "quarry"
  | "hospital"
  | "dam"
  | "cabins"
  | "prison"
  | "military"
  | "industrial"
  | "superstore"
  | "airfield"
  | "residential"
  | "downtown"
  | "stadium"
  | "ruins"
  | "fortress";

export type WorldMeta = {
  version: number;
  world: { size: number; grid: number; spacing: number; heightOffset: number; seaLevel: number };
  cover: { size: number; classes: string[] };
  waterBodies: Array<{
    id: string;
    level: number;
    bounds: [number, number, number, number];
    areaHa: number;
  }>;
  rivers: Array<{ id: string; width: number; points: Array<[number, number]> }>;
  bridges: Array<{
    id: string;
    a: [number, number];
    b: [number, number];
    deck: number;
    width: number;
    /** A dam: the deck is the top of a solid wall down to the ground (no piers). */
    solid?: boolean;
    /** A dam: which side of the deck (+1 along `side` in bridges.ts, −1 against it) is downstream. */
    down?: 1 | -1;
  }>;
  runways: Array<{ a: [number, number]; b: [number, number]; width: number }>;
  /** Flattened summit tops on Iron Peaks for sniper positions, highest first (y = the flat top). */
  perches?: Array<{ x: number; z: number; y: number }>;
  /** Road centrelines read off the concept map (art/br/build_world.py extract_roads). */
  roads: Array<{ width: number; points: Array<[number, number]> }>;
  /**
   * Country dead ends (build_world.py connect_roads): roads that run out in the open, as
   * [x, z, dx, dz] with the unit heading the road had there. The countryside puts a farm or a
   * cabin at each, so a road leads somewhere.
   */
  roadEnds?: Array<[number, number, number, number]>;
  pois: Array<{
    id: string;
    name: string;
    kind: PoiKind;
    x: number;
    z: number;
    radius: number;
    /** Flattened building pad (POIs with buildings only): ground height and radius in metres. */
    padHeight?: number;
    padRadius?: number;
    /**
     * Towns on street grids (read off the concept map): the x of each north-south street and the
     * z of each east-west street (m), every block [column, row, roof density 0..1], street width.
     * The whole grid is on the pad (padHeight).
     */
    town?: { xs: number[]; zs: number[]; blocks: Array<[number, number, number]>; street: number };
  }>;
  stats: { minHeight: number; maxHeight: number; landFraction: number };
};

/** True for points inside the playable square. */
export const inWorld = (x: number, z: number) =>
  Math.abs(x) <= WORLD_HALF && Math.abs(z) <= WORLD_HALF;

/** Map grid reference of a world point, e.g. "E9" (null outside the map). */
export function gridRef(x: number, z: number): string | null {
  if (!inWorld(x, z)) return null;
  const col = Math.min(9, Math.floor((x + WORLD_HALF) / MAP_CELL));
  const row = Math.min(9, Math.floor((z + WORLD_HALF) / MAP_CELL));
  return `${MAP_COLUMNS[col]}${row + 1}`;
}

/** Centre of a map grid cell ("E9" → world x/z), or null for an invalid reference. */
export function cellCentre(ref: string): { x: number; z: number } | null {
  const m = /^([A-J])(10|[1-9])$/.exec(ref.trim().toUpperCase());
  if (!m) return null;
  const col = MAP_COLUMNS.indexOf(m[1]!);
  const row = Number(m[2]) - 1;
  return { x: -WORLD_HALF + (col + 0.5) * MAP_CELL, z: -WORLD_HALF + (row + 0.5) * MAP_CELL };
}

/** World x/z → normalised map UV (0..1, v down), as drawn on the map overlay. */
export const worldToMapUv = (x: number, z: number) => ({
  u: (x + WORLD_HALF) / WORLD_SIZE,
  v: (z + WORLD_HALF) / WORLD_SIZE,
});
export const mapUvToWorld = (u: number, v: number) => ({
  x: u * WORLD_SIZE - WORLD_HALF,
  z: v * WORLD_SIZE - WORLD_HALF,
});
