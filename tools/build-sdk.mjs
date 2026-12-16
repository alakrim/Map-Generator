#!/usr/bin/env node
// Bundles the entire zero-dependency ATLAS Map-Generator SDK (including the native
// Shadow-DOM <atlas-map> Web Component and AllSim incremental adapter) into a single
// self-contained ES module (dist/atlas-sdk.js) that drops directly into any web, mobile,
// Capacitor, React, Vue, or vanilla HTML project with ZERO build step!

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Strict topological module order (matches exact ES import graph)
const SDK_MODULES = [
  'src/core/rng.js',
  'src/core/spec.js',
  'src/styles/themes.js',
  'src/core/parser.js',
  'src/core/presets.js',
  'src/core/terrain.js',
  'src/core/corridors.js',
  'src/core/geopolitics.js',
  'src/core/allsim-adapter.js',
  'src/renderer/camera.js',
  'src/renderer/textures.js',
  'src/renderer/shaders.js',
  'src/renderer/air.js',
  'src/renderer/webgl-renderer.js',
  'src/renderer/canvas-renderer.js',
  'src/renderer/structure.js',
  'src/renderer/assets.js',
  'src/renderer/overlay-2d.js',
  'src/engine/map-engine.js',
  'src/sdk/atlas-element.js',
];

function stripModuleSyntax(code, filePath) {
  let out = code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');

  if (filePath.endsWith('textures.js')) {
    out = out.replace(/\bcreateTex2D\b/g, '__tex_createTex2D');
  }
  return `\n// ======== ${filePath} ========\n${out}\n`;
}

const header = `// ATLAS Map-Generator — Universal Single-File ES Module SDK (Zero Dependencies)
// Includes: MapEngine, <atlas-map> Shadow-DOM Web Component, WebGL2 Relief & Cloud Renderer,
// Strict Zero-Invention Parser, Barnes Priority-Flood Hydrology, and AllSim Sub-5ms Live Sync.
// Usage:
//   <script type="module" src="./atlas-sdk.js"></script>
//   <atlas-map style-id="xianxia" landform="karst_peaks" climate="misty_highland" scope="political" prompt="..." controls></atlas-map>
// Or in JS:
//   import { MapEngine, createMapEngine, syncAllSimWorld, registerStyle } from './atlas-sdk.js';
`;

const body = SDK_MODULES
  .map((m) => stripModuleSyntax(fs.readFileSync(path.join(root, m), 'utf8'), m))
  .join('\n');

const footer = `
// ======== Public SDK Exports ========
export {
  MapEngine,
  traceCorridors,
  buildStructure,
  buildStructureWithWindows,
  bakeLightField,
  bakeHeightShadow,
  createMapEngine,
  generateWorldFromText,
  buildWorldFromBlueprint,
  parseTextToBlueprint,
  HERALDIC_PALETTE,
  LANDFORMS,
  CLIMATES,
  SCOPES,
  URBAN_DENSITIES,
  RELIEF_PROFILES,
  VALID_STYLE_IDS,
  validateMapSpec,
  MissingMapSpecError,
  climatePresetById,
  generateTerrain,
  BIOMES,
  BIOME_NAMES,
  generateGeopolitics,
  recomputeBorderFields,
  fromAllSimState,
  syncAllSimWorld,
  resolveTopLocationId,
  computeFogField,
  MAP_STYLES,
  STYLE_LIST,
  MAP_MODES,
  registerStyle,
  WORLD_PRESETS,
  createSampleAllSimRun,
  formatTravelTime,
  AtlasMapElement,
  registerAtlasElement,
};
`;

const sdkCode = `${header}\n${body}\n${footer}`;
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, 'atlas-sdk.js');
fs.writeFileSync(outPath, sdkCode, 'utf8');

console.log(`Built universal single-file ESM SDK: ${outPath} (${(sdkCode.length / 1024).toFixed(1)} KB)`);
