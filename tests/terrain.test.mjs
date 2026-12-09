import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { generateTerrain } from '../src/core/terrain.js';

const landforms = ['karst_peaks', 'fjordland', 'inland_sea', 'archipelago', 'twin_continents', 'mountain_basin', 'river_delta', 'continent'];

for (const landform of landforms) {
  const bp = parseTextToBlueprint(`Pure physical terrain only, no factions.`, {
    seed: 12345,
    landform,
    climateId: landform === 'karst_peaks' ? 'misty_highland' : 'temperate',
    style: landform === 'karst_peaks' ? 'xianxia' : 'skyrim',
    scope: 'physical',
  });
  assert.equal(bp.validation.valid, true, `Spec for ${landform} should validate`);
  const t = generateTerrain(bp, { size: 128 });
  assert.equal(t.width, 128);
  assert.equal(t.height, 128);
  assert.equal(t.elevation.length, 128 * 128);

  let land = 0;
  let rivers = 0;
  let maxElev = 0;
  for (let i = 0; i < t.elevation.length; i++) {
    assert.ok(t.elevation[i] >= 0 && t.elevation[i] <= 1, 'Elevation in [0,1]');
    assert.ok(t.coastDist[i] >= 0 && t.coastDist[i] <= 1, 'coastDist in [0,1]');
    assert.ok(t.ao[i] >= 0 && t.ao[i] <= 1, 'ao in [0,1]');
    if (t.landMask[i]) land++;
    if (t.riverFlux[i] > 0.05) rivers++;
    if (t.elevation[i] > maxElev) maxElev = t.elevation[i];
  }
  const ratio = land / (128 * 128);
  assert.ok(ratio >= 0.18 && ratio <= 0.80, `Landform ${landform} balanced land ratio: ${ratio.toFixed(2)}`);
  assert.ok(rivers > 4, `Landform ${landform} should carve rivers, got ${rivers} river cells`);
  assert.ok(maxElev > 0.72 && maxElev <= 0.99, `Landform ${landform} crisp alpine peaks without tabletop clamp: ${maxElev.toFixed(2)}`);
}

// Determinism check
const bp = parseTextToBlueprint('Pure physical terrain only.', {
  seed: 42, landform: 'twin_continents', climateId: 'temperate', style: 'skyrim', scope: 'physical',
});
const a = generateTerrain(bp, { size: 96 });
const b = generateTerrain(bp, { size: 96 });
assert.deepEqual(a.elevation, b.elevation, 'Terrain generation must be bit-for-bit deterministic');

console.log('PASS terrain.test.mjs');
