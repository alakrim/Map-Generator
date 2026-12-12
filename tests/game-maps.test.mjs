import assert from 'node:assert/strict';
import {
  createSampleAllSimRun, fromAllSimState, generateWorldFromText, MapEngine,
  parseTextToBlueprint, syncAllSimWorld, WORLD_PRESETS,
} from '../src/index.js';

function example(id) {
  const preset = WORLD_PRESETS.find(p => p.id === id);
  return generateWorldFromText(preset.prompt, { ...preset, size: 128 });
}

// Count large connected components in the actual raster, not just layout metadata.
function islandSizes(terrain) {
  const remaining = terrain.landMask.slice();
  const sizes = [];
  for (let i = 0; i < remaining.length; i++) {
    if (!remaining[i]) continue;
    remaining[i] = 0;
    const queue = [i];
    for (const cell of queue) {
      for (const j of [cell - 1, cell + 1, cell - terrain.width, cell + terrain.width]) {
        if (!remaining[j]) continue;
        remaining[j] = 0;
        queue.push(j);
      }
    }
    sizes.push(queue.length);
  }
  return sizes.filter(n => n > 10);
}

const pirate = generateWorldFromText('Seven tropical pirate islands', { gameDefaults: true, size: 192, seed: 44 });
assert.equal(pirate.blueprint.landform, 'archipelago');
assert.equal(islandSizes(pirate.terrain).length, 7);
assert.equal(pirate.geopolitics.realms.length, 0);
const chain = example('salt_chain');
assert.equal(chain.geopolitics.routes[0].kind, 'sea');
assert.equal(chain.terrain.islands.length, 7);
for (const island of chain.terrain.islands) {
  assert.ok(chain.terrain.sampleElevation(island.x, island.y) > chain.terrain.seaLevel);
}
assert.ok(chain.terrain.geographicLabels.some(l => l.name === 'Sable Cay'));
assert.throws(() => parseTextToBlueprint('{"settlements": "oops"}'), /array/);
assert.throws(() => generateWorldFromText('33 pirate islands', { gameDefaults: true, size: 128 }), /32 islands/);

const narrative = 'A medieval kingdom with the city of Greyhaven.';
const annotated = parseTextToBlueprint(narrative + `
Lore: Greyhaven | Built over an ice cave.
District: Greyhaven | Ropewalk | The sailmakers keep a log.
Visited: Greyhaven`, { gameDefaults: true });
assert.equal(annotated.seed, parseTextToBlueprint(narrative, { gameDefaults: true }).seed);
assert.equal(annotated.climateId, 'temperate');
assert.deepEqual(annotated.visitedIds, [annotated.settlements[0].id]);
assert.equal(annotated.settlements[0].children[0].name, 'Ropewalk');
assert.equal(annotated.settlements[0].description, 'Built over an ice cave.');

const city = example('ash_crown').geopolitics.settlements[0];
assert.match(city.description, /quays/);
assert.match(city.quarters[0].lore, /stranded ships/);
assert.ok(city.district.wall.length > 6);
assert.ok(city.district.buildings.length > 50);
assert.deepEqual(example('ash_crown').geopolitics.settlements[0].district, city.district);
const hill = example('morro');
const neighborhood = hill.geopolitics.settlements[0].district;
assert.equal(neighborhood.wall.length, 0);
assert.ok(neighborhood.buildings.length > city.district.buildings.length);
assert.ok(neighborhood.buildings.every(b => hill.terrain.sampleElevation(b.x, b.y) > hill.terrain.seaLevel));
const simple = generateWorldFromText('A medieval kingdom with 3 cities', { size: 128, gameDefaults: true });
assert.equal(simple.geopolitics.settlements.filter(s => s.tier === 1).length, 3);

const world = example('last_bell');
const engine = Object.assign(Object.create(MapEngine.prototype), {
  world, state: {}, listeners: new Map(), renderer: { refreshRoutes() {}, refreshPolitical() {} },
});
const fogAt = id => {
  const s = world.geopolitics.settlements.find(s => s.id === id);
  return world.fogField[s.py * world.terrain.width + s.px];
};
assert.equal(fogAt('inn'), 1);
assert.equal(fogAt('mill'), 0);
assert.equal(engine.visitLocation('missing'), false);
assert.equal(engine.visitLocation('mill'), true);
assert.equal(fogAt('inn'), 1);
assert.equal(fogAt('mill'), 1);
assert.equal(fogAt('abbey'), 0);
engine.setMode('terrain');
assert.equal(engine.state.mapMode, 'fog');
const restored = generateWorldFromText(engine.exportBlueprintJSON(), { size: 128 });
assert.deepEqual(restored.fogField, world.fogField);
engine.setFogOfWar(['abbey'], []);
assert.ok(world.fogField.every(v => v === 0));

const run = createSampleAllSimRun();
const sim = fromAllSimState(run, { size: 128, visitedOnly: true });
assert.equal(sim.blueprint.visitedOnly, true);
const fort = sim.geopolitics.settlements.find(s => s.id === 'loc_belem');
assert.equal(fort.discovery, 'unknown');
run.places.actor_player.visited.push(fort.id);
assert.equal(syncAllSimWorld(sim, run).rebuilt, false);
assert.equal(fort.discovery, 'visited');
assert.equal(sim.fogField[fort.py * 128 + fort.px], 1);

console.log('PASS game-maps.test.mjs');
