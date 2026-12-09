import assert from 'node:assert/strict';
import { createSampleAllSimRun } from '../src/core/presets.js';
import { fromAllSimState } from '../src/core/allsim-adapter.js';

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

// Strict Zero-Invention: AllSim run with 0 factions produces 0 realms and 0 borders!
const noFactionRun = { ...createSampleAllSimRun(), factions: {} };
const physicalAllSim = fromAllSimState(noFactionRun, { actorId: 'actor_player', fogOfWar: false, size: 96 });
assert.equal(physicalAllSim.geopolitics.realms.length, 0, 'Empty AllSim factions must NOT fabricate any realms');
assert.equal(physicalAllSim.geopolitics.provinces.length, 0, 'Empty AllSim factions must NOT fabricate provinces');

console.log('PASS allsim-adapter.test.mjs');
