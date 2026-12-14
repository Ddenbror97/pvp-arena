/**
 * Shared prediction contract. Old clients must reload before using the updated flight, combat
 * and driving rules (7: vehicle handling, rows with steering and slide; 8: the MP5 and Desert
 * Eagle with the pistol slot and new item codes, bullet drag and per-gun recoil; 9: the Extended Magazine, a new item code and an eleventh
 * loot-row field; 10: lag compensation by measured ping, the playback timeline on the server's
 * clock, and hits sent at once in `br-fast` messages, which an older client would not read; 11:
 * the Hunting Rifle, a new weapon and item code; 12: the fixes-v1 world: helidecks with collision
 * of their own, every hospital window a breakable pane (the pane ids move), lifts called from
 * the landing; 13: the 16-perk tablet without Tactical Data, its state on the tablet item, and
 * footprints; 14: the SPAS-12 with its pellets, its shells loaded one at a time, and two new
 * item codes; 15: audio-only occluded player rows, also used by canaries. Older renderers
 * cannot safely consume canary-enabled snapshots and must reload; 16: the faster canopy glide,
 * plates fitted without a vest, and supply crates that hold their loot (the drop rows carry
 * the ids inside); 17: player rows carry the guns worn on the back (index 12), the rope fields
 * after them); 18: the ground on the asphalt as drawn (the runways and roadside lots now in the
 * world, the roads over the drawn ground) and vehicles resting on their tyres, both predicted
 * by the client; 19: the Southern Military Base's wall, new buildings and levelled flight line
 * (world garrison-v2, height.v6), predicted by the client; 20 (2026-11-27, deployed together):
 * vehicles on springs (the suspension's travel in the vehicle rows, index 20, and the height to
 * the mm), predicted by the driver's client; and the collision audit, all predicted by the
 * client: a body rounds an edge in its way within the tick and carries on, slanted walls are the
 * walls drawn (slants.ts) and slid along (movement.ts), and a swimmer meets what stands in the
 * water and gets out onto steps (drop.ts); 21: the four first towns rebuilt with 48
 * multi-storey houses (world towns-v4), predicted by the client; 22 (2026-11-28): the longer
 * match (nine zone phases, a 30 % wider first circle, 35 min from take-off), 12 % more ground
 * loot (upper floors, roof tops, the roadside buildings) and no parked vehicle under a roof;
 * 23 (2026-11-29): one red-dot sight (the holographic and reflex sights gone, their loot the red
 * dot's, so item codes after them moved) and the 15× scope, found only in airdrop crates; 24
 * (2026-11-29): the Laser Sight (an item, its slot on every gun, a twelfth loot-row field, its
 * state in the player row's gear field, its narrower hip-fire cone on the server); 25
 * (2026-11-29): Painkillers (an item, the heal act takes it, its dose on the loadout stepped by
 * the match, bit 14 of the player row's gear field while one is being taken); 26
 * (2026-11-29): grenades fly twice as far (twice the throw speed under twice the gravity,
 * grenades.ts BR_THROW_RANGE), flown the same way by the client; and the AWP and the Hunting
 * Rifle have no scope of their own (magnification is a found optic), which an older client
 * would still draw and zoom with; 27 (2026-11-29, numbered 23 on its branch): the world polish
 * (world polish-v1): the house lots' fences and garden walls collide, rails, bars and broken
 * pickets stop bodies but not shots or sight, and the houses' rooms are furnished, all
 * predicted by the client; 28 (2026-11-29): fifty new multi-storey buildings in the five towns'
 * empty lots (world infill-v2), furnished, with their loot, predicted by the client; 29
 * (2026-11-29): Southgate rebuilt as La Shopping (world lashop-v2): its mall, garage and city
 * buildings, collision, loot and furniture, predicted by the client; 30 (2026-11-29): 72 more
 * buildings of 18 new designs on the dead space of Millhaven, Riverwood and Northfield (world
 * more-v2), furnished, with their loot, predicted by the client; 31 (2026-11-29): the Desert
 * Eagle can equip a silencer, changing shot audibility and the fitted muzzle on both sides;
 * 32 (2026-11-29): world fix-v1 (props that are groups of things collide as what is drawn,
 * predicted by the client), every door closed at the start, softer landings for vehicles;
 * 33 (2026-11-29): world slits-v2 (53 town-kit designs with their wall slits closed and the
 * school rebuilt, collision and loot predicted by the client); 34 (2026-11-29): the island's
 * layout (new-buildings collision audit): no power pole inside a building's footprint (one went
 * up through Crossroads' school, five stood in Millhaven's warehouses) and no town-kit design
 * over ground more than a step below its floor (two at Northfield's pad edge stood on nothing,
 * their doors out of reach), placements predicted by the client; and world rails-v1 (La
 * Shopping's mall and garage rebuilt with five rails at their open stair heads and the garage's
 * top-deck ramp hole, collision predicted by the client); 35 (2026-11-30): spreading fire: an
 * incendiary's flames run out over the floor cell by cell to a ragged edge of up to 4.6 m (the
 * 1v1/5v5 rules, fire.ts brFireCells: the cells the clients draw), and burn only who stands in
 * a cell alight; it was a 3.1 m circle alight at once, which an older client would still draw;
 * 36 (2026-11-30): a smoke cloud grows with its can's hiss (the near puffs first, full in
 * 3.8 s; it was full in 1.6 s), on the server's sight test as on screen; 37 (2026-11-30): the
 * jungle trees' trunks rebuilt (they were drawn as nothing) and their posts 0.1 → 0.3 m thick
 * to match (vegetation.ts TRUNK.jungle), predicted by the client; no shooting on the run (the
 * trigger stops the sprint, and a tick straight after a sprinting one fires nothing: match.ts
 * fireBlocked, which an older client's shot prediction does not know); an HE bursts just after
 * it lands (grenades.ts brHeDue); and the vehicles' step (vehicles.ts: a turn in place only
 * where the turned body is clear, a body already inside something moved out, a rise a step
 * only against the ground the corner stood over), which the driver's prediction runs too;
 * 38 (2026-11-30): world rooms-v1, 35 chimney stacks in 30 town houses no longer standing in
 * the upper rooms (their collision begins in the top slab), which the client's movement and
 * shot prediction collide with; 39 (2026-11-30): a grenade through a whole window keeps
 * BR_GLASS_KEEP of its speed and the next wall stops it (grenades.ts), the panes it goes
 * through sent with the throw, flown so by the clients and the preview; and world glass-v1
 * (four models' window openings no longer shut by a collision sheet); 40 (2026-11-30): Iron
 * Peak Mines (mine.ts, mine-layout.ts): the voids under the mountain between Redstone Quarry
 * and Iron Peaks, the floor bodies stand on there, the rock round them that stops bodies,
 * shots, sight, grenades and smoke, and the terrain's holes at the four portals; client
 * prediction runs the same collision; 41 (2026-12-01): world crates-v1, four piles of crates'
 * collision as what is drawn (no boxes in the gaps between the crates), which the client's
 * movement and shot prediction collide with; 42 (2026-12-04): world seams-v1 and height.v7: the
 * trench across the Southern Military Base's runway filled, the military HQ's outside stair
 * stepped down to the ground, and three houses' slots beside a doorway walled up, all of which
 * the client's movement and shot prediction collide with; 43 (2026-12-04): exit C's headhouse
 * room squared to the house (mine-layout.ts "c-house-*": its corners walkable, the round room's
 * rock gone), which the client's movement and shot prediction collide with; 44 (2026-12-04,
 * final island collision sweep): a step down on the feet is refused where the body would then
 * stand inside something that blocks but is no floor (movement.ts attempt: the roadside motel's
 * window glass proud of its annex roof), and the bullet fill rebuilt for the four models whose
 * collision seams-v1 changed (military-hq, ns-colonial, nf-colonial-revival, nf-prairie-house:
 * their fill was keyed to the old boxes and none was used); and in the air a body goes on under
 * an edge overhead (a door's head in a jump: put down to clear it, as far as 0.4 m) and slides
 * off a trunk's top it falls onto instead of hanging inside it; and the pitched roofs of ten
 * models (world pitch-v1, art/blender/br/roof_ramps.mjs) collide as their drawn slope, in 10 cm
 * slices, in place of the 30 cm voxel steps they stood as; all of which the client's movement
 * and shot prediction run too; 45 (2026-12-05, the Central Hospital and Skyline Residences
 * expansion): world quarter-v2 and height.v8: 29 buildings ringing the hospital on their graded
 * plots and streets, three Skyline towers of 18 to 26 storeys with their lifts, and five
 * zip-lines between the Skyline roofs whose stations stand on the decks (zipline.ts
 * zipStationBoxes), all of which the client's movement and shot prediction collide with; 46
 * (2026-12-06, the Old Dam's shore): height.v9's lake banks (art/br/lake_banks.py), and a lake
 * swum in only where it is drawn (drop.ts waterSurface: the land cover's outline, the reservoir's
 * wider margin and two coast ponds cut at their mouths), which the client's movement predicts;
 * 47 (2026-12-07, Blackwater's moat): walled water swum and drawn from a lower weight of the
 * land cover than a lake's (water-cuts.ts WALLED_WATER), so the moat's water reaches its walls
 * at the diagonal corners, where a swimmer dropped to the bed through a dry slit; the client's
 * movement predicts it; 48 (2026-12-08): the house lots' walls of boards (lot-planks and its
 * broken variant) break as the paddocks' rails do, ten hits a line, and are gone for bodies,
 * shots, sight, grenades and vehicles when they do: their collision is the fence set's
 * (fences.ts withFenceWalls), not the static world's, and the fence ids count them, which the
 * client's movement, shot and grenade prediction follow; 49 (2026-12-08, world heads-v1): the
 * town kit's link doorways (a doorway in the wall two parts of a house share, 115 in 64 designs)
 * have a head at 2.15 m as the houses' other doorways do, a box of wall over each, which the
 * client's movement and shot prediction collide with; 50 (2026-12-08, world hqslots-v1): the
 * narrow slots beside a doorway where a wall ends inside it walled up in three hospital-quarter
 * designs (the specialist centre's two floors, the minimarket, the hill restaurant), a box in
 * each, which the client's movement and shot prediction collide with; 51 (2026-12-14, world
 * linkmove-v1, owner: "gap at the wall inside this building"): the stepped hillside terraces'
 * doorway between its blocks (ground and first floor), which a room's wall had cut into two
 * pieces too narrow to walk through, moved clear of that wall; the rest of the minimarket's and
 * the hill restaurant's second doorway onto their stair walled up; and the brown-brick corner
 * flats' hall wall stopped 1.4 m short of the balcony door it cut in two (floors 2 and 4), all of
 * which the client's movement and shot prediction collide with.
 */
export const BR_RULESET_VERSION = 51;
