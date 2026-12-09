import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { generateTerrain } from '../src/core/terrain.js';
import { generateGeopolitics } from '../src/core/geopolitics.js';
import { WORLD_PRESETS } from '../src/core/presets.js';

// 1. Political preset (Nine-Heavens Cultivation Scroll): draws ONLY explicitly declared sects & places
const xianxiaPreset = WORLD_PRESETS[0];
const bp = parseTextToBlueprint(xianxiaPreset.prompt, {
  seed: xianxiaPreset.seed,
  landform: xianxiaPreset.landform,
  climateId: xianxiaPreset.climateId,
  style: xianxiaPreset.style,
  scope: xianxiaPreset.scope,
  connectSettlements: xianxiaPreset.connectSettlements,
});
assert.equal(bp.validation.valid, true);
const terrain = generateTerrain(bp, { size: 160 });
const geo = generateGeopolitics(bp, terrain);

assert.equal(geo.realms.length, bp.realms.length, 'Must draw ONLY the exact declared realms (zero invented realms)');
assert.equal(geo.settlements.length, bp.settlements.length, 'Must draw ONLY the exact declared settlements (zero filler cities)');
assert.ok(geo.realms.length >= 3, 'Nine-Heavens preset declares 4 sects/dynasties');

// Every land pixel in a political map must belong to one of the declared realms
let unownedLand = 0;
for (let i = 0; i < terrain.landMask.length; i++) {
  if (terrain.landMask[i]) {
    if (geo.provinceMap[i] === 0 || geo.realmMap[i] === 0) unownedLand++;
  }
}
assert.equal(unownedLand, 0, 'Every land pixel belongs to a declared territory');

// Active realms must have curved banner axes
const labeledRealms = geo.realms.filter((r) => r.provinceCount > 0 && r.label);
assert.equal(labeledRealms.length, geo.realms.length, 'Active realms compute curved label axes');

// Shortest path Route Planner between two settlements must succeed
const s0 = geo.settlements[0];
const sLast = geo.settlements[geo.settlements.length - 1];
const path = geo.findShortestSettlementPath(s0.id, sLast.id);
assert.ok(path && path.routes.length >= 1 && path.totalMinutes > 0, 'Route planner computes shortest itinerary');

// 2. Pure Physical preset (Uncharted Alpine Frontier): ZERO realms, ZERO borders, ZERO fabricated settlements!
const physicalPreset = WORLD_PRESETS.find((p) => p.scope === 'physical');
const physBp = parseTextToBlueprint(physicalPreset.prompt, {
  seed: physicalPreset.seed,
  landform: physicalPreset.landform,
  climateId: physicalPreset.climateId,
  style: physicalPreset.style,
  scope: physicalPreset.scope,
});
assert.equal(physBp.validation.valid, true);
const physTerrain = generateTerrain(physBp, { size: 128 });
const physGeo = generateGeopolitics(physBp, physTerrain);

assert.equal(physGeo.realms.length, 0, 'Physical map must have 0 realms');
assert.equal(physGeo.provinces.length, 0, 'Physical map must have 0 provinces');
assert.equal(physGeo.settlements.length, 0, 'Physical map with no declared places must have 0 settlements');
assert.equal(physGeo.routes.length, 0, 'Physical map with no routes must have 0 routes');
assert.ok(physGeo.realmMap.every((v) => v === 0), 'realmMap must be all zeros for pure physical map');

console.log('PASS geopolitics.test.mjs');
