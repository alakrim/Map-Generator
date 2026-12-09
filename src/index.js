// Public ES Module Entry Point for ATLAS Map-Generator SDK.
// Zero build step, zero runtime dependencies — ready to import directly in AllSim or any web app.

export { MapEngine, createMapEngine, generateWorldFromText, buildWorldFromBlueprint } from './engine/map-engine.js';
export { parseTextToBlueprint, enhanceBlueprintWithLLM, HERALDIC_PALETTE } from './core/parser.js';
export { generateTerrain, BIOMES, BIOME_NAMES } from './core/terrain.js';
export { generateGeopolitics, recomputeBorderFields } from './core/geopolitics.js';
export { createHistorySimulator } from './core/simulation.js';
export { fromAllSimState, computeFogField } from './core/allsim-adapter.js';
export { MAP_STYLES, STYLE_LIST, MAP_MODES } from './styles/themes.js';
export { WORLD_PRESETS, createSampleAllSimRun } from './core/presets.js';
export { formatTravelTime } from './renderer/overlay-2d.js';
