import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { generateTerrain } from '../src/core/terrain.js';
import { generateGeopolitics } from '../src/core/geopolitics.js';
import { WORLD_PRESETS } from '../src/core/presets.js';

// 1. Strict Explicit Political preset (explicit urbanDensity): draws ONLY exact declared realms & places!
const xianxiaPreset = WORLD_PRESETS.find((p) => p.id === 'xianxia_nine_heavens');
const bp = parseTextToBlueprint(xianxiaPreset.prompt, {
  seed: xianxiaPreset.seed,
  landform: xianxiaPreset.landform,
  climateId: xianxiaPreset.climateId,
  style: xianxiaPreset.style,
  scope: xianxiaPreset.scope,
  urbanDensity: 'explicit',
  connectSettlements: xianxiaPreset.connectSettlements,
});
assert.equal(bp.validation.valid, true);
const terrain = generateTerrain(bp, { size: 160 });
const geo = generateGeopolitics(bp, terrain);

assert.equal(geo.realms.length, bp.realms.length, 'Must draw ONLY the exact declared realms (zero invented realms)');
assert.equal(geo.settlements.length, bp.settlements.length, 'With urbanDensity=explicit, must draw ONLY exact named settlements');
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

// 2. Phase 3: Busy Imperial Heartland ("a busy empire with many cities") — rich multi-tier cities, villages, quarters, farmlands & road network!
const busyPreset = WORLD_PRESETS.find((p) => p.id === 'aurelian_heartland');
const busyBp = parseTextToBlueprint(busyPreset.prompt, {
  seed: busyPreset.seed,
  landform: busyPreset.landform,
  climateId: busyPreset.climateId,
  style: busyPreset.style,
  scope: busyPreset.scope,
  urbanDensity: busyPreset.urbanDensity,
  reliefProfile: busyPreset.reliefProfile,
  connectSettlements: busyPreset.connectSettlements,
});
assert.equal(busyBp.validation.valid, true);
assert.equal(busyBp.realms.length, 1, 'Busy empire declares 1 empire and must NOT invent rival factions');
const busyTerrain = generateTerrain(busyBp, { size: 160 });
const busyGeo = generateGeopolitics(busyBp, busyTerrain);

const tier1 = busyGeo.settlements.filter((s) => s.tier === 1);
const tier2 = busyGeo.settlements.filter((s) => s.tier === 2);
const tier1Routes = busyGeo.routes.filter((r) => r.tier === 1);
const tier2Routes = busyGeo.routes.filter((r) => r.tier === 2);
assert.equal(busyGeo.realms.length, 1, 'Still strictly 1 empire (zero invented rivals)');
assert.ok(tier1.length >= 10, `Busy empire must place >= 10 Tier-1 major cities/ports/fortresses, got ${tier1.length}`);
assert.ok(tier2.length >= 20, `Busy empire must place >= 20 Tier-2 zoom-revealed local towns/villages, got ${tier2.length}`);
assert.ok(tier1Routes.length >= 9, `Busy empire must connect major cities with primary highways, got ${tier1Routes.length}`);
assert.ok(tier2Routes.length >= 10, `Busy empire must generate Tier-2 local country lanes, got ${tier2Routes.length}`);
assert.ok(tier1.some((s) => s.quarters && s.quarters.length >= 3), 'Tier-1 cities must have Tier-3 zoom-revealed quarters');
let farmCells = 0;
let urbanCells = 0;
for (let i = 0; i < busyGeo.farmField.length; i++) {
  if (busyGeo.farmField[i] > 0.15) farmCells++;
  if (busyGeo.urbanCore[i] > 0.25) urbanCells++;
}
assert.ok(farmCells > 200, `Busy empire must cultivate surrounding agricultural farmlands, got ${farmCells} cells`);
assert.ok(urbanCells > 40, `Busy empire must build GPU urban street cores, got ${urbanCells} cells`);
assert.ok(Array.isArray(busyGeo.bridges), 'Geopolitics must report river crossing bridges array');

// 3. Pure Physical preset (Uncharted Alpine Frontier): ZERO realms, ZERO borders, ZERO fabricated settlements!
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
