import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  generateWorldFromText,
  registerStyle,
  MAP_STYLES,
  STYLE_LIST,
  AtlasMapElement,
  registerAtlasElement,
} from '../src/index.js';

// 1. Runtime Custom Style Plugin API (`registerStyle`)
const customStyle = registerStyle({
  id: 'cyber_test',
  name: 'Neon Test Theme',
  reliefScale: 0.24,
  saturation: 1.1,
  paperGrain: 0,
  inkEdges: 0.1,
  watercolor: 0,
  borderGlow: 0.8,
  politicalAlpha: 0.5,
  cloudOpacity: 0.35,
  cloudTint: [0.5, 0.8, 1.0],
  cloudColor: [0.5, 0.8, 1.0],
  cloudShadowColor: [0.1, 0.2, 0.3],
  waterTint: [0.05, 0.12, 0.24],
  shallowTint: [0.10, 0.28, 0.42],
  fogColor: [0.04, 0.08, 0.14],
  skyTop: [0.02, 0.04, 0.10],
  skyHorizon: [0.08, 0.16, 0.28],
  overlay: { labelColor: '#e8f6ff', labelStroke: '#040a14', empireFont: 'Cinzel', roadColor: '#5eead4' },
});
assert.equal(customStyle.id, 'cyber_test');
assert.ok(MAP_STYLES.cyber_test, 'registerStyle must attach theme to MAP_STYLES');
assert.ok(STYLE_LIST.some((s) => s.id === 'cyber_test'), 'registerStyle must append theme to STYLE_LIST');

// 2. Single-empire coastal border separation (ZERO fake land-frontier glow on coastlines!)
const singleEmpire = generateWorldFromText('Title: Aurelian Heartland. A busy empire with many cities.', {
  seed: 2026,
  landform: 'plains_heartland',
  climateId: 'temperate',
  style: 'skyrim',
  scope: 'political',
  urbanDensity: 'busy',
  reliefProfile: 'lowland',
  size: 128,
});
const { geopolitics, terrain } = singleEmpire;
assert.equal(geopolitics.realms.length, 1, 'Single empire prompt must have exactly 1 realm');
assert.ok(geopolitics.realmBorderNorm instanceof Float32Array);
assert.ok(terrain.coastDist instanceof Float32Array);

// Since there is only 1 empire, ZERO pixels should have land-vs-land frontier border (realmBorderNorm === 1.0 everywhere!)
let minFrontier = 1.0;
let coastalPixels = 0;
for (let i = 0; i < geopolitics.realmBorderNorm.length; i++) {
  if (geopolitics.realmBorderNorm[i] < minFrontier) minFrontier = geopolitics.realmBorderNorm[i];
  if (terrain.landMask[i] && terrain.coastDist[i] >= 0.5 && terrain.coastDist[i] < 0.62) coastalPixels++;
}
assert.equal(minFrontier, 1.0, `Single-empire map must have ZERO land-vs-land frontier borders (min=${minFrontier})`);
assert.ok(coastalPixels > 50, `Terrain coastDist should track shorelines independently, got ${coastalPixels} px`);

// 3. Organic multi-lobe urban footprints & cityRadiusUv
const capitals = geopolitics.settlements.filter((s) => s.tier === 1);
assert.ok(capitals.length >= 4, 'Busy empire should have multiple Tier-1 cities');
for (const c of capitals) {
  assert.ok(c.cityRadiusUv > 0.01 && c.cityRadiusUv < 0.08, `Expected calibrated cityRadiusUv on ${c.name}, got ${c.cityRadiusUv}`);
}
let urbanCells = 0;
for (let i = 0; i < geopolitics.urbanCore.length; i++) {
  if (geopolitics.urbanCore[i] > 0.25) urbanCells++;
}
assert.ok(urbanCells > 30, `Expected visible urban footprints, got ${urbanCells} cells`);

// 4. SSR safety of <atlas-map> Web Component in Node.js
assert.equal(typeof AtlasMapElement, 'function');
assert.equal(registerAtlasElement(), false, 'registerAtlasElement should safely return false when customElements is absent in Node');

// 5. Verify Single-File Bundled ESM SDK (`dist/atlas-sdk.js`) imports cleanly in Node!
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sdkPath = path.join(root, 'dist', 'atlas-sdk.js');
if (fs.existsSync(sdkPath)) {
  const sdk = await import(pathToFileURL(sdkPath).href);
  for (const sym of [
    'MapEngine',
    'createMapEngine',
    'generateWorldFromText',
    'fromAllSimState',
    'syncAllSimWorld',
    'resolveTopLocationId',
    'registerStyle',
    'AtlasMapElement',
    'registerAtlasElement',
  ]) {
    assert.equal(typeof sdk[sym], 'function', `dist/atlas-sdk.js must export ${sym}`);
  }
  const bundledWorld = sdk.generateWorldFromText('Pure physical islands', {
    seed: 77,
    landform: 'archipelago',
    climateId: 'mediterranean',
    style: 'parchment',
    scope: 'physical',
    size: 96,
  });
  assert.equal(bundledWorld.terrain.width, 96);
  assert.equal(bundledWorld.geopolitics.realms.length, 0);
}

console.log('PASS sdk.test.mjs');
