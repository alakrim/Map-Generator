import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { generateTerrain } from '../src/core/terrain.js';
import { generateGeopolitics } from '../src/core/geopolitics.js';
import { WORLD_PRESETS } from '../src/core/presets.js';

const bp = parseTextToBlueprint(WORLD_PRESETS[0].prompt, { seed: WORLD_PRESETS[0].seed });
const terrain = generateTerrain(bp, { size: 160 });
const geo = generateGeopolitics(bp, terrain);

assert.ok(geo.realms.length >= 3, 'Should produce multiple realms');
assert.ok(geo.provinces.length >= 30, 'Should partition landmass into rich provinces');
assert.ok(geo.settlements.length >= 8, 'Should place settlements across realms');
assert.ok(geo.routes.length >= geo.settlements.length - 2, 'Should construct connected route network');

// Every land pixel must belong to a province and a realm
let unownedLand = 0;
for (let i = 0; i < terrain.landMask.length; i++) {
  if (terrain.landMask[i]) {
    if (geo.provinceMap[i] === 0 || geo.realmMap[i] === 0) unownedLand++;
  }
}
assert.equal(unownedLand, 0, 'Every land pixel must belong to a province and realm');

// Active realms must have curved label placement data
const labeledRealms = geo.realms.filter((r) => r.provinceCount > 0 && r.label);
assert.ok(labeledRealms.length >= 3, 'Active realms must compute curved empire label axes');

// Shortest path Route Planner between two settlements must succeed
const s0 = geo.settlements[0];
const sLast = geo.settlements[geo.settlements.length - 1];
const path = geo.findShortestSettlementPath(s0.id, sLast.id);
assert.ok(path && path.routes.length >= 1 && path.totalMinutes > 0, 'Route planner must compute shortest itinerary');

console.log('PASS geopolitics.test.mjs');
