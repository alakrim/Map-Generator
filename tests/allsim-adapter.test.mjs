import assert from 'node:assert/strict';
import { createSampleAllSimRun } from '../src/core/presets.js';
import { fromAllSimState, syncAllSimWorld, resolveTopLocationId } from '../src/core/allsim-adapter.js';
import { BIOMES } from '../src/core/terrain.js';

const run = createSampleAllSimRun();
const world = fromAllSimState(run, { actorId: 'actor_player', fogOfWar: true, size: 128 });

assert.equal(world.blueprint.title, 'The Tagus Reach');
assert.equal(world.blueprint.isAllSim, true);
assert.equal(world.fogEnabled, true);

// Factions become realms with exact diplomacy preserved
const crown = world.geopolitics.realms.find((r) => r.id === 'fac_crown');
const ferrymen = world.geopolitics.realms.find((r) => r.id === 'fac_ferrymen');
assert.ok(crown && ferrymen);
assert.equal(crown.relations.fac_ferrymen, 'war');

// Player location & child district preserved (and zero non-AllSim settlements added!)
const expectedTopCount = Object.values(run.geography.locations).filter((l) => !l.parentId).length;
const alfama = world.geopolitics.settlements.find((s) => s.id === 'loc_alfama');
assert.ok(alfama, 'Alfama settlement must exist');
assert.equal(world.blueprint.urbanDensity, 'explicit', 'AllSim adapter must stay strictly explicit');
assert.equal(world.geopolitics.settlements.length, expectedTopCount, 'AllSim adapter must not invent extra non-AllSim settlements');
assert.equal(alfama.isPlayerHere, true, 'Alfama must be flagged as player location');
assert.equal(alfama.discovery, 'visited');
assert.ok(alfama.children.some((c) => c.id === 'loc_baixa'), 'Child district Baixa Exchange preserved inside Alfama');
assert.ok(alfama.quarters?.some((q) => q.id === 'loc_baixa'), 'AllSim child district exposed as close-zoom quarter');

// Fog of War discovery states respected from places_known.json
const belem = world.geopolitics.settlements.find((s) => s.id === 'loc_belem');
const mafra = world.geopolitics.settlements.find((s) => s.id === 'loc_mafra');
assert.equal(belem.discovery, 'known', 'Fort Belem should be known (heard of)');
assert.equal(mafra.discovery, 'unknown', 'Mafra Abbey should be unknown (shrouded in Fog of War)');

// Fog visibility should be high at visited Alfama and near 0 at undiscovered Mafra
const w = world.terrain.width;
const fogAlfama = world.fogField[alfama.py * w + alfama.px];
const fogMafra = world.fogField[mafra.py * w + mafra.px];
assert.ok(fogAlfama > 0.85, `Expected high visibility at player location, got ${fogAlfama}`);
assert.ok(fogMafra < fogAlfama, `Expected lower visibility at undiscovered location (${fogMafra} vs ${fogAlfama})`);

// Exact AllSim travelMinutes preserved on direct connection Alfama <-> Almada (45 min)
const ferryRoute = world.geopolitics.routes.find(
  (r) => (r.fromId === 'loc_alfama' && r.toId === 'loc_almada') || (r.fromId === 'loc_almada' && r.toId === 'loc_alfama')
);
assert.ok(ferryRoute, 'Direct ferry route between Alfama and Almada must exist');
assert.equal(ferryRoute.travelMinutes, 45, 'Exact AllSim travelMinutes (45) preserved');

// Temperate/Mediterranean Lisbon Tagus must NOT classify Alfama as Boreal Taiga!
const alfamaBiome = world.terrain.biome[alfama.py * w + alfama.px];
assert.notEqual(alfamaBiome, BIOMES.TAIGA, 'Mediterranean/Temperate Tagus harbor must not be Boreal Taiga');

// Multi-level room -> building -> district -> settlement hierarchy + cycle guard!
const nestedLocs = {
  city_a: { name: 'Lisbon', parentId: null },
  dist_1: { name: 'Baixa', parentId: 'city_a' },
  bldg_1: { name: 'Counting House', parentId: 'dist_1' },
  room_1: { name: 'Vault Room', parentId: 'bldg_1' },
  loop_a: { name: 'Loop A', parentId: 'loop_b' },
  loop_b: { name: 'Loop B', parentId: 'loop_a' },
};
assert.equal(resolveTopLocationId('room_1', nestedLocs), 'city_a', 'Must traverse 4-level room->building->district->city hierarchy');
assert.ok(resolveTopLocationId('loop_a', nestedLocs) !== null, 'Cycle guard must terminate safely on circular parentId');

// Custom non-24h fantasy calendar clock support
const runTurn2 = structuredClone(run);
runTurn2.clock = { day: 3, hour: 15, minute: 0, calendar: { hoursPerDay: 30 } }; // half-day = 12.0h sun!
runTurn2.places.actor_player.visited.push('loc_belem');
runTurn2.places.actor_player.known.push('loc_mafra');
runTurn2.characters.actor_player.locationId = 'loc_belem';
runTurn2.factions.fac_crown.relations.fac_ferrymen = 'allied';

const prevElevRef = world.terrain.elevation;
const t0 = performance.now();
const syncRes = syncAllSimWorld(world, runTurn2, { actorId: 'actor_player', fogOfWar: true, size: 128 });
const syncMs = performance.now() - t0;

assert.equal(syncRes.rebuilt, false, 'Incremental turn sync must NOT rebuild terrain');
assert.equal(syncRes.world.terrain.elevation, prevElevRef, 'Terrain Float32Array reference must stay untouched');
assert.equal(syncRes.fogChanged, true, 'Fog of War update detected when player visits Belem & learns of Mafra');
assert.equal(syncRes.diplomacyChanged, true, 'Diplomacy change detected when Crown allies Ferrymen');
assert.ok(Math.abs(syncRes.timeOfDay - 12.0) < 0.05, `Expected 15/30h custom day -> 12.0h solar cycle, got ${syncRes.timeOfDay}`);
assert.equal(world.geopolitics.settlements.find((s) => s.id === 'loc_belem').isPlayerHere, true, 'Player beacon moved to Belem');
assert.equal(world.geopolitics.settlements.find((s) => s.id === 'loc_mafra').discovery, 'known', 'Mafra updated to known');
assert.equal(world.geopolitics.realms.find((r) => r.id === 'fac_crown').relations.fac_ferrymen, 'allied');
assert.ok(syncMs < 80, `Incremental sync should be blazingly fast, took ${syncMs.toFixed(1)}ms`);

// Adding a brand-new top-level location triggers automatic full rebuild fallback
const runNewLoc = structuredClone(runTurn2);
runNewLoc.geography.locations.loc_evora = { name: 'Evora Plains', parentId: null, tags: ['inland'], connections: [] };
const rebuildRes = syncAllSimWorld(world, runNewLoc, { actorId: 'actor_player', fogOfWar: true, size: 96 });
assert.equal(rebuildRes.rebuilt, true, 'New top-level location must trigger clean rebuild');
assert.ok(rebuildRes.world.geopolitics.settlements.some((s) => s.id === 'loc_evora'));

// Strict Zero-Invention: AllSim run with 0 factions produces 0 realms and 0 borders!
const noFactionRun = { ...createSampleAllSimRun(), factions: {} };
const physicalAllSim = fromAllSimState(noFactionRun, { actorId: 'actor_player', fogOfWar: false, size: 96 });
assert.equal(physicalAllSim.geopolitics.realms.length, 0, 'Empty AllSim factions must NOT fabricate any realms');
assert.equal(physicalAllSim.geopolitics.provinces.length, 0, 'Empty AllSim factions must NOT fabricate provinces');

console.log(`PASS allsim-adapter.test.mjs (incremental sync: ${syncMs.toFixed(2)}ms)`);

