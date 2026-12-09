import assert from 'node:assert/strict';
import { buildWorldFromBlueprint } from '../src/engine/map-engine.js';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { createHistorySimulator } from '../src/core/simulation.js';
import { WORLD_PRESETS } from '../src/core/presets.js';

const bp = parseTextToBlueprint(WORLD_PRESETS[0].prompt, { seed: WORLD_PRESETS[0].seed });
const world = buildWorldFromBlueprint(bp, { size: 128 });
const sim = createHistorySimulator(world);

const initialOwners = world.geopolitics.provinces.map((p) => p.realmId);
const startYear = sim.year;

for (let i = 0; i < 12; i++) {
  const snap = sim.stepForward();
  assert.equal(snap.year, startYear + i + 1);
  assert.ok(snap.eventText.length > 5);
}

assert.equal(sim.length, 13);
assert.equal(sim.cursor, 12);

// Scrubbing back to year 0 must restore exact original province ownership!
sim.scrubTo(0);
assert.equal(sim.year, startYear);
assert.deepEqual(world.geopolitics.provinces.map((p) => p.realmId), initialOwners, 'Scrubbing to year 0 restores exact initial borders');

console.log('PASS simulation.test.mjs');
