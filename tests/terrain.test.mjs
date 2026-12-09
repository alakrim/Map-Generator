import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { generateTerrain } from '../src/core/terrain.js';

const archetypes = ['fjordland', 'inland_sea', 'archipelago', 'twin_continents', 'volcanic_rim', 'mountain_basin'];

for (const arch of archetypes) {
  const bp = parseTextToBlueprint(`A world of ${arch.replace('_', ' ')} with rival empires.`, { seed: 12345, archetype: arch });
  const t = generateTerrain(bp, { size: 128 });
  assert.equal(t.width, 128);
  assert.equal(t.height, 128);
  assert.equal(t.elevation.length, 128 * 128);

  let land = 0;
  let rivers = 0;
  for (let i = 0; i < t.elevation.length; i++) {
    assert.ok(t.elevation[i] >= 0 && t.elevation[i] <= 1, 'Elevation in [0,1]');
    assert.ok(t.coastDist[i] >= 0 && t.coastDist[i] <= 1, 'coastDist in [0,1]');
    assert.ok(t.ao[i] >= 0 && t.ao[i] <= 1, 'ao in [0,1]');
    if (t.landMask[i]) land++;
    if (t.riverFlux[i] > 0.05) rivers++;
  }
  const ratio = land / (128 * 128);
  assert.ok(ratio >= 0.20 && ratio <= 0.78, `Archetype ${arch} balanced land ratio: ${ratio.toFixed(2)}`);
  assert.ok(rivers > 5, `Archetype ${arch} should carve rivers, got ${rivers} river cells`);
}

// Determinism check
const bp = parseTextToBlueprint('Twin continents separated by a stormy sea', { seed: 42 });
const a = generateTerrain(bp, { size: 96 });
const b = generateTerrain(bp, { size: 96 });
assert.deepEqual(a.elevation, b.elevation, 'Terrain generation must be bit-for-bit deterministic');

console.log('PASS terrain.test.mjs');
