// Strict Mandatory Map Specification & Validation Contract.
// ATLAS never fabricates factions, alliances, settlements, or missing core cartographic rules.
// If mandatory information is missing from instructions, validateMapSpec returns the exact questions required.

export const LANDFORMS = [
  { id: 'continent',       label: 'Continent',         desc: 'Single primary landmass surrounded by open ocean' },
  { id: 'fjordland',       label: 'Nordic Fjordland',  desc: 'Glacial coastal fjords, steep alpine ridges, northern bays' },
  { id: 'karst_peaks',     label: 'Immortal Karst Peaks', desc: 'Towering layered cultivation peaks, misty gorges & sacred rivers' },
  { id: 'inland_sea',      label: 'Inland Sea',        desc: 'Landmasses ringing a central navigable sea' },
  { id: 'twin_continents', label: 'Twin Continents',   desc: 'Two major continents divided by a central strait or ocean' },
  { id: 'archipelago',     label: 'Archipelago',       desc: 'Chain of islands, straits, and volcanic atolls' },
  { id: 'mountain_basin',  label: 'Mountain Basin',    desc: 'Highland plateau enclosed by towering mountain walls' },
  { id: 'river_delta',     label: 'Great River Delta', desc: 'Vast alluvial river network branching into a coastal estuary' },
  { id: 'peninsula',       label: 'Peninsula',         desc: 'Long coastal promontory flanked by twin seas' },
  { id: 'pangaea',         label: 'Supercontinent',    desc: 'Expansive inland landmass with sweeping interior plains' },
];

export const CLIMATES = [
  { id: 'temperate',      label: 'Temperate',       tempBias: 0.0,   moistBias: 0.08,  volcanism: 0.0, weather: 'clouds' },
  { id: 'frozen_nordic',  label: 'Frozen / Nordic', tempBias: -0.42, moistBias: 0.14,  volcanism: 0.0, weather: 'snow' },
  { id: 'misty_highland', label: 'Misty Highland',  tempBias: -0.06, moistBias: 0.34,  volcanism: 0.0, weather: 'mist' },
  { id: 'mediterranean',  label: 'Mediterranean',   tempBias: 0.22,  moistBias: -0.08, volcanism: 0.0, weather: 'clear' },
  { id: 'arid_desert',    label: 'Arid / Desert',   tempBias: 0.48,  moistBias: -0.45, volcanism: 0.0, weather: 'sandstorm' },
  { id: 'tropical_lush',  label: 'Tropical / Lush', tempBias: 0.38,  moistBias: 0.45,  volcanism: 0.0, weather: 'clouds' },
  { id: 'volcanic',       label: 'Volcanic / Ash',  tempBias: 0.14,  moistBias: -0.18, volcanism: 0.85, weather: 'embers' },
];

export const SCOPES = [
  { id: 'physical',  label: 'Physical Only',       desc: 'Pure geography, terrain relief, rivers, biomes & landmarks — zero factions or borders' },
  { id: 'political', label: 'Political & Borders', desc: 'Draws borders strictly for the territories/factions you explicitly declare' },
];

export const VALID_STYLE_IDS = new Set(['skyrim', 'xianxia', 'parchment', 'political', 'warroom', 'orbital']);
const LANDFORM_SET = new Set(LANDFORMS.map((l) => l.id));
const CLIMATE_SET = new Set(CLIMATES.map((c) => c.id));
const SCOPE_SET = new Set(SCOPES.map((s) => s.id));

export class MissingMapSpecError extends Error {
  constructor(missing) {
    const names = missing.map((m) => m.label).join(', ');
    super(`Cannot generate map — mandatory information missing: ${names}`);
    this.name = 'MissingMapSpecError';
    this.missing = missing;
  }
}

/**
 * Validates that a parsed/assembled Map Specification contains every mandatory parameter
 * required to render faithfully without guessing or fabricating content.
 */
export function validateMapSpec(spec) {
  const missing = [];

  if (!spec?.landform || !LANDFORM_SET.has(spec.landform)) {
    missing.push({
      field: 'landform',
      label: 'Landform / Geography Shape',
      prompt: 'Specify the macro landform (e.g. Fjordland, Immortal Karst Peaks, Continent, Inland Sea, Archipelago, Twin Continents, River Delta).',
      options: LANDFORMS.map((l) => ({ id: l.id, label: l.label })),
    });
  }

  if (!spec?.climateId || !CLIMATE_SET.has(spec.climateId)) {
    missing.push({
      field: 'climateId',
      label: 'Climate / Biome',
      prompt: 'Specify the dominant climate (e.g. Frozen / Nordic, Misty Highland, Temperate, Mediterranean, Arid / Desert, Tropical, Volcanic).',
      options: CLIMATES.map((c) => ({ id: c.id, label: c.label })),
    });
  }

  if (!spec?.style || !VALID_STYLE_IDS.has(spec.style)) {
    missing.push({
      field: 'style',
      label: 'Artistic Map Style',
      prompt: 'Choose the cartographic style (Skyrim Atlas, Chinese Cultivation Scroll, Illuminated Parchment, Political, War Room, or Orbital).',
      options: [...VALID_STYLE_IDS].map((id) => ({ id, label: id })),
    });
  }

  if (!spec?.scope || !SCOPE_SET.has(spec.scope)) {
    missing.push({
      field: 'scope',
      label: 'Map Scope (Physical vs Political)',
      prompt: 'Specify whether this map is Physical Terrain Only or Political & Borders.',
      options: SCOPES.map((s) => ({ id: s.id, label: s.label })),
    });
  } else if (spec.scope === 'political' && (!Array.isArray(spec.realms) || spec.realms.length === 0)) {
    missing.push({
      field: 'realms',
      label: 'Explicit Territories / Factions',
      prompt: 'Political mode requires at least 1 named territory/realm/sect in your instructions or territory list (ATLAS never invents factions). Switch to Physical Only if no borders are needed.',
      options: [],
    });
  }

  return {
    valid: missing.length === 0,
    missing,
    spec,
  };
}

export function climatePresetById(id) {
  return CLIMATES.find((c) => c.id === id) || CLIMATES[0];
}
