// Public ES Module Entry Point for ATLAS Map-Generator SDK.
// Zero build step, zero runtime dependencies — strict zero-invention cartographic engine.

export { MapEngine, createMapEngine, generateWorldFromText, buildWorldFromBlueprint } from './engine/map-engine.js';
export { parseTextToBlueprint, HERALDIC_PALETTE } from './core/parser.js';
export { LANDFORMS, CLIMATES, SCOPES, URBAN_DENSITIES, RELIEF_PROFILES, VALID_STYLE_IDS, validateMapSpec, MissingMapSpecError, climatePresetById } from './core/spec.js';
export { generateTerrain, BIOMES, BIOME_NAMES } from './core/terrain.js';
export { generateGeopolitics, recomputeBorderFields } from './core/geopolitics.js';
export { fromAllSimState, syncAllSimWorld, resolveTopLocationId, computeFogField } from './core/allsim-adapter.js';
export { MAP_STYLES, STYLE_LIST, MAP_MODES, registerStyle } from './styles/themes.js';
export { WORLD_PRESETS, createSampleAllSimRun } from './core/presets.js';
export { formatTravelTime } from './renderer/overlay-2d.js';
export { AtlasMapElement, registerAtlasElement } from './sdk/atlas-element.js';

export { buildStructure, buildStructureWithWindows, bakeLightField, bakeHeightShadow } from './renderer/structure.js';

export { traceCorridors } from './core/corridors.js';
