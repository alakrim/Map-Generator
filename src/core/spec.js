// Strict Mandatory Map Specification & Validation Contract.
// ATLAS never fabricates unrequested factions, alliances, wars, or missing core cartographic rules.
// When instructions explicitly request urban density ("a busy empire with many cities") or relief style,
// ATLAS faithfully generates matching cities, towns, farmlands, and zoom-revealed local infrastructure.

export const LANDFORMS = [
  { id: 'plains_heartland', label: 'Fertile Plains & Valleys', desc: 'Sweeping habitable river plains, rolling hills, sheltered bays & distant border ranges' },
  { id: 'continent',        label: 'Continent',                desc: 'Balanced primary landmass with fertile basins, coastlines & tectonic ridges' },
  { id: 'karst_peaks',      label: 'Immortal Karst Peaks',     desc: 'Towering layered cultivation peaks, misty gorges & sacred rivers' },
  { id: 'fjordland',        label: 'Nordic Fjordland',         desc: 'Glacial coastal fjords, steep alpine ridges & northern bays' },
  { id: 'inland_sea',       label: 'Inland Sea',               desc: 'Organic Mediterranean landmasses ringing a central navigable sea' },
  { id: 'twin_continents',  label: 'Twin Continents',          desc: 'Two major continents divided by a central strait or ocean' },
  { id: 'archipelago',      label: 'Archipelago',              desc: 'Chain of islands, straits, and coastal harbors' },
  { id: 'mountain_basin',   label: 'Mountain Basin',           desc: 'Highland plateau enclosed by towering mountain walls' },
  { id: 'river_delta',      label: 'Great River Delta',        desc: 'Vast alluvial river network branching into a coastal estuary' },
  { id: 'peninsula',        label: 'Peninsula',                desc: 'Long coastal promontory flanked by twin seas' },
  { id: 'pangaea',          label: 'Supercontinent',           desc: 'Expansive inland landmass with sweeping interior plains' },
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

export const URBAN_DENSITIES = [
  { id: 'explicit',   label: 'Named Places Only',     desc: 'Places only the exact settlements named in your instructions or host data' },
  { id: 'sparse',     label: 'Sparse Frontier',       desc: 'Scattered towns, forts, and local zoom-revealed hamlets' },
  { id: 'moderate',   label: 'Settled Heartland',     desc: 'Regional cities, coastal ports, trade roads, farmlands & local villages' },
  { id: 'busy',       label: 'Busy / Many Cities',    desc: 'Dense network of walled cities, ports, farmlands, bridges, towns & villages' },
  { id: 'metropolis', label: 'Sprawling Metropolis',  desc: 'Vast urbanized empire with dense major cities, suburbs, harbors & highway grids' },
];

export const RELIEF_PROFILES = [
  { id: 'lowland',     label: 'Habitable Plains & Hills',  desc: 'Broad fertile lowlands & river valleys with scenic distant ridges' },
  { id: 'balanced',    label: 'Balanced Valleys & Ranges', desc: 'Realistic mountain spines paired with generous habitable basins' },
  { id: 'mountainous', label: 'Alpine / High Peaks',       desc: 'Towering jagged mountain ranges, deep valleys & dramatic karst spires' },
];

export const VALID_STYLE_IDS = new Set(['skyrim', 'xianxia', 'parchment', 'political', 'warroom', 'orbital']);
const LANDFORM_SET = new Set(LANDFORMS.map((l) => l.id));
const CLIMATE_SET = new Set(CLIMATES.map((c) => c.id));
const SCOPE_SET = new Set(SCOPES.map((s) => s.id));
export const URBAN_DENSITY_SET = new Set(URBAN_DENSITIES.map((u) => u.id));
export const RELIEF_PROFILE_SET = new Set(RELIEF_PROFILES.map((r) => r.id));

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
 * required to render faithfully without guessing or fabricating unrequested content.
 */
export function validateMapSpec(spec) {
  const missing = [];

  if (!spec?.landform || !LANDFORM_SET.has(spec.landform)) {
    missing.push({
      field: 'landform',
      label: 'Landform / Geography Shape',
      prompt: 'Specify the macro landform (e.g. Fertile Plains & Valleys, Continent, Immortal Karst Peaks, Fjordland, Inland Sea, Archipelago, River Delta).',
      options: LANDFORMS.map((l) => ({ id: l.id, label: l.label })),
    });
  }

  if (!spec?.climateId || !CLIMATE_SET.has(spec.climateId)) {
    missing.push({
      field: 'climateId',
      label: 'Climate / Biome',
      prompt: 'Specify the dominant climate (e.g. Temperate, Frozen / Nordic, Misty Highland, Mediterranean, Arid / Desert, Tropical, Volcanic).',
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
      prompt: 'Political mode requires at least 1 declared territory/empire/sect in your instructions or territory list (ATLAS never invents unrequested factions). Switch to Physical Only if no borders are needed.',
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
