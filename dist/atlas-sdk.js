// ATLAS Map-Generator — Universal Single-File ES Module SDK (Zero Dependencies)
// Includes: MapEngine, <atlas-map> Shadow-DOM Web Component, WebGL2 Relief & Cloud Renderer,
// Strict Zero-Invention Parser, Barnes Priority-Flood Hydrology, and AllSim Sub-5ms Live Sync.
// Usage:
//   <script type="module" src="./atlas-sdk.js"></script>
//   <atlas-map style-id="xianxia" landform="karst_peaks" climate="misty_highland" scope="political" prompt="..." controls></atlas-map>
// Or in JS:
//   import { MapEngine, createMapEngine, syncAllSimWorld, registerStyle } from './atlas-sdk.js';


// ======== src/core/rng.js ========
// Deterministic PRNG, hashing, and multi-octave procedural noise utilities.
// Guarantees identical worlds for identical text + seed across platforms.

function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Murmur3 finalizer for strong avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function createRng(seed) {
  let state = (typeof seed === 'number' ? seed : hashString(seed)) >>> 0;
  if (state === 0) state = 0x9e3779b9;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    seed: state,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weightedPick: (items, weightFn) => {
      let total = 0;
      for (const item of items) total += Math.max(0, weightFn(item));
      if (total <= 0) return items[0];
      let r = next() * total;
      for (const item of items) {
        r -= Math.max(0, weightFn(item));
        if (r <= 0) return item;
      }
      return items[items.length - 1];
    },
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    gaussian: () => {
      const u = Math.max(1e-7, next());
      const v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    fork: (salt) => createRng((state ^ hashString(salt)) >>> 0),
  };
}

// Fast 2D Gradient Noise (Perlin/Simplex-grade smoothness, zero directional artifacts)
const GRADS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.70710678, 0.70710678], [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678], [-0.70710678, -0.70710678],
  [0.92387953, 0.38268343], [-0.92387953, 0.38268343],
  [0.92387953, -0.38268343], [-0.92387953, -0.38268343],
  [0.38268343, 0.92387953], [-0.38268343, 0.92387953],
  [0.38268343, -0.92387953], [-0.38268343, -0.92387953],
];

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function createNoise2D(seed) {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const offsetX = rng.range(-1000, 1000);
  const offsetY = rng.range(-1000, 1000);

  function noise(x, y) {
    const px = x + offsetX;
    const py = y + offsetY;
    const xi = Math.floor(px);
    const yi = Math.floor(py);
    const xf = px - xi;
    const yf = py - yi;
    const X = xi & 255;
    const Y = yi & 255;

    const u = fade(xf);
    const v = fade(yf);

    const aa = perm[perm[X] + Y] & 15;
    const ab = perm[perm[X] + Y + 1] & 15;
    const ba = perm[perm[X + 1] + Y] & 15;
    const bb = perm[perm[X + 1] + Y + 1] & 15;

    const gaa = GRADS[aa];
    const gab = GRADS[ab];
    const gba = GRADS[ba];
    const gbb = GRADS[bb];

    const x1 = (gaa[0] * xf + gaa[1] * yf) * (1 - u) + (gba[0] * (xf - 1) + gba[1] * yf) * u;
    const x2 = (gab[0] * xf + gab[1] * (yf - 1)) * (1 - u) + (gbb[0] * (xf - 1) + gbb[1] * (yf - 1)) * u;
    return x1 * (1 - v) + x2 * v; // roughly [-0.75, 0.75]
  }

  function fbm(x, y, octaves = 5, lacunarity = 2.02, gain = 0.5) {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm; // [-0.75, 0.75]
  }

  // Ridged multifractal for tectonic mountain spines and alpine valleys
  function ridged(x, y, octaves = 5, lacunarity = 2.1, gain = 0.52) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let weight = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(noise(x * freq, y * freq) * 1.45);
      n = Math.max(0, n);
      n = n * n * weight;
      weight = Math.min(1, Math.max(0, n * 1.9));
      sum += n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm; // [0, 1]
  }

  // Domain-warped FBM produces realistic coastlines, fjords, peninsulas
  function warpedFbm(x, y, warp = 0.65, octaves = 5) {
    const qx = fbm(x + 1.7, y + 9.2, 3);
    const qy = fbm(x + 8.3, y + 2.8, 3);
    return fbm(x + warp * qx, y + warp * qy, octaves);
  }

  // Cellular Worley noise returning nearest-point distance [0..1]
  function worley(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let minD = 9;
    let secondD = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const h1 = perm[(perm[cx & 255] + (cy & 255)) & 255] / 255;
        const h2 = perm[(perm[(cx + 37) & 255] + ((cy + 91) & 255)) & 255] / 255;
        const px = cx + h1;
        const py = cy + h2;
        const d = Math.hypot(px - x, py - y);
        if (d < minD) {
          secondD = minD;
          minD = d;
        } else if (d < secondD) {
          secondD = d;
        }
      }
    }
    return { f1: minD, f2: secondD, edge: secondD - minD };
  }

  return { noise, fbm, ridged, warpedFbm, worley };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}



// ======== src/core/spec.js ========
// Strict Mandatory Map Specification & Validation Contract.
// ATLAS never fabricates unrequested factions, alliances, wars, or missing core cartographic rules.
// When instructions explicitly request urban density ("a busy empire with many cities") or relief style,
// ATLAS faithfully generates matching cities, towns, farmlands, and zoom-revealed local infrastructure.

const LANDFORMS = [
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

const CLIMATES = [
  { id: 'temperate',      label: 'Temperate',       tempBias: 0.0,   moistBias: 0.08,  volcanism: 0.0, weather: 'clouds' },
  { id: 'frozen_nordic',  label: 'Frozen / Nordic', tempBias: -0.42, moistBias: 0.14,  volcanism: 0.0, weather: 'snow' },
  { id: 'misty_highland', label: 'Misty Highland',  tempBias: -0.06, moistBias: 0.34,  volcanism: 0.0, weather: 'mist' },
  { id: 'mediterranean',  label: 'Mediterranean',   tempBias: 0.22,  moistBias: -0.08, volcanism: 0.0, weather: 'clear' },
  { id: 'arid_desert',    label: 'Arid / Desert',   tempBias: 0.48,  moistBias: -0.45, volcanism: 0.0, weather: 'sandstorm' },
  { id: 'tropical_lush',  label: 'Tropical / Lush', tempBias: 0.38,  moistBias: 0.45,  volcanism: 0.0, weather: 'clouds' },
  { id: 'volcanic',       label: 'Volcanic / Ash',  tempBias: 0.14,  moistBias: -0.18, volcanism: 0.85, weather: 'embers' },
];

const SCOPES = [
  { id: 'physical',  label: 'Physical Only',       desc: 'Pure geography, terrain relief, rivers, biomes & landmarks — zero factions or borders' },
  { id: 'political', label: 'Political & Borders', desc: 'Draws borders strictly for the territories/factions you explicitly declare' },
];

const URBAN_DENSITIES = [
  { id: 'explicit',   label: 'Named Places Only',     desc: 'Places only the exact settlements named in your instructions or host data' },
  { id: 'sparse',     label: 'Sparse Frontier',       desc: 'Scattered towns, forts, and local zoom-revealed hamlets' },
  { id: 'moderate',   label: 'Settled Heartland',     desc: 'Regional cities, coastal ports, trade roads, farmlands & local villages' },
  { id: 'busy',       label: 'Busy / Many Cities',    desc: 'Dense network of walled cities, ports, farmlands, bridges, towns & villages' },
  { id: 'metropolis', label: 'Sprawling Metropolis',  desc: 'Vast urbanized empire with dense major cities, suburbs, harbors & highway grids' },
];

const RELIEF_PROFILES = [
  { id: 'lowland',     label: 'Habitable Plains & Hills',  desc: 'Broad fertile lowlands & river valleys with scenic distant ridges' },
  { id: 'balanced',    label: 'Balanced Valleys & Ranges', desc: 'Realistic mountain spines paired with generous habitable basins' },
  { id: 'mountainous', label: 'Alpine / High Peaks',       desc: 'Towering jagged mountain ranges, deep valleys & dramatic karst spires' },
];

const VALID_STYLE_IDS = new Set(['skyrim', 'xianxia', 'parchment', 'political', 'warroom', 'orbital']);
const LANDFORM_SET = new Set(LANDFORMS.map((l) => l.id));
const CLIMATE_SET = new Set(CLIMATES.map((c) => c.id));
const SCOPE_SET = new Set(SCOPES.map((s) => s.id));
const URBAN_DENSITY_SET = new Set(URBAN_DENSITIES.map((u) => u.id));
const RELIEF_PROFILE_SET = new Set(RELIEF_PROFILES.map((r) => r.id));

class MissingMapSpecError extends Error {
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
function validateMapSpec(spec) {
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

function climatePresetById(id) {
  return CLIMATES.find((c) => c.id === id) || CLIMATES[0];
}



// ======== src/styles/themes.js ========
// Six museum-grade, ultra-crisp real-time 3D cartographic styles —
// including authentic Chinese Cultivation Scroll (Qinglü Shanshui 青绿山水) and Skyrim Nordic Atlas.

const MAP_STYLES = {
  skyrim: {
    id: 'skyrim',
    name: 'Skyrim Atlas',
    shortName: 'Skyrim',
    tagline: 'Rugged 3D alpine crags, textured pine forests, cast valley shadows & moving clouds',
    shaderMode: 0,
    swatch: ['#163246', '#264a32', '#dce7f0', '#d7a64a'],
    reliefScale: 0.26,
    waterTint: [0.05, 0.14, 0.22],
    shallowTint: [0.11, 0.30, 0.36],
    fogColor: [0.06, 0.11, 0.18],
    skyTop: [0.03, 0.06, 0.11],
    skyHorizon: [0.07, 0.13, 0.20],
    cloudColor: [0.96, 0.98, 1.00],
    cloudShadowColor: [0.20, 0.27, 0.38],
    cloudOpacity: 0.72,
    borderOpacity: 0.92,
    fillOpacityHybrid: 0.16,
    fillOpacityPolitical: 0.60,
    contourStrength: 0.0,
    paperGrain: 0.03,
    coastalRipples: 0.0,
    inkEdges: 0.10,
    cityLightBoost: 1.0,
    uiTheme: 'dark',
    overlay: {
      empireFont: '700 21px "Cinzel", Georgia, serif',
      cityFont: '600 12px "Spectral", Georgia, serif',
      waterFont: 'italic 400 14px "Spectral", Georgia, serif',
      featureFont: 'italic 400 12px "Spectral", Georgia, serif',
      labelColor: '#f5eedc',
      labelStroke: 'rgba(8, 13, 20, 0.94)',
      waterLabelColor: 'rgba(176, 214, 236, 0.76)',
      roadColor: 'rgba(235, 206, 146, 0.78)',
      seaLaneColor: 'rgba(148, 206, 230, 0.48)',
      accentGold: '#e5bc69',
      badgeBg: 'rgba(12, 19, 30, 0.86)',
    },
  },

  xianxia: {
    id: 'xianxia',
    name: 'Cultivation Scroll (青绿山水)',
    shortName: 'Chinese',
    tagline: 'Classical Qinglü Shanshui mineral jade & azurite peaks, sumi-e cliff ink, cloud-sea & vermilion seals',
    shaderMode: 4,
    swatch: ['#e9dec2', '#2f7f67', '#1c4f6e', '#b93225'],
    reliefScale: 0.27,
    waterTint: [0.85, 0.81, 0.71],
    shallowTint: [0.75, 0.81, 0.74],
    fogColor: [0.88, 0.84, 0.74],
    skyTop: [0.82, 0.80, 0.71],
    skyHorizon: [0.89, 0.85, 0.76],
    cloudColor: [0.99, 0.98, 0.94],
    cloudShadowColor: [0.58, 0.62, 0.56],
    cloudOpacity: 0.62,
    borderOpacity: 0.92,
    fillOpacityHybrid: 0.12,
    fillOpacityPolitical: 0.42,
    contourStrength: 0.35,
    paperGrain: 0.80,
    coastalRipples: 0.95,
    inkEdges: 1.0,
    cityLightBoost: 0.18,
    uiTheme: 'parchment',
    isChineseScroll: true,
    overlay: {
      empireFont: '700 21px "Cinzel", Georgia, serif',
      cityFont: '600 12px "Spectral", Georgia, serif',
      waterFont: 'italic 400 14px "Spectral", Georgia, serif',
      featureFont: 'italic 400 12px "Spectral", Georgia, serif',
      labelColor: '#1b201e',
      labelStroke: 'rgba(246, 240, 224, 0.95)',
      waterLabelColor: 'rgba(46, 76, 72, 0.72)',
      roadColor: 'rgba(234, 188, 117, 0.90)',
      roadCasing: 'rgba(107, 67, 39, 0.81)',
      seaLaneColor: 'rgba(42, 98, 96, 0.54)',
      accentGold: '#b93225',
      badgeBg: 'rgba(246, 240, 224, 0.92)',
    },
  },

  parchment: {
    id: 'parchment',
    name: 'Illuminated Parchment',
    shortName: 'Parchment',
    tagline: 'Etched copperplate cross-hatching, stippled forests & concentric coastal ripples',
    shaderMode: 1,
    swatch: ['#e2d2b0', '#c8b080', '#6e4e2e', '#9c2f24'],
    reliefScale: 0.15,
    waterTint: [0.64, 0.69, 0.64],
    shallowTint: [0.76, 0.78, 0.70],
    fogColor: [0.73, 0.72, 0.63],
    skyTop: [0.68, 0.67, 0.58],
    skyHorizon: [0.74, 0.73, 0.64],
    cloudColor: [0.97, 0.93, 0.84],
    cloudShadowColor: [0.58, 0.49, 0.36],
    cloudOpacity: 0.38,
    borderOpacity: 0.86,
    fillOpacityHybrid: 0.16,
    fillOpacityPolitical: 0.48,
    contourStrength: 0.25,
    paperGrain: 0.90,
    coastalRipples: 1.0,
    inkEdges: 0.85,
    cityLightBoost: 0.12,
    uiTheme: 'parchment',
    overlay: {
      empireFont: '700 21px "Cinzel", Georgia, serif',
      cityFont: '600 12px "Spectral", Georgia, serif',
      waterFont: 'italic 400 14px "Spectral", Georgia, serif',
      featureFont: 'italic 400 12px "Spectral", Georgia, serif',
      labelColor: '#2a1b0e',
      labelStroke: 'rgba(240, 226, 194, 0.92)',
      waterLabelColor: 'rgba(72, 56, 38, 0.70)',
      roadColor: 'rgba(116, 58, 30, 0.78)',
      seaLaneColor: 'rgba(78, 66, 52, 0.48)',
      accentGold: '#9c2f24',
      badgeBg: 'rgba(240, 228, 198, 0.90)',
    },
  },

  political: {
    id: 'political',
    name: 'Age of Empires',
    shortName: 'Political',
    tagline: 'Razor-sharp grand strategy borders & jewel fills over detailed mountain hillshade',
    shaderMode: 2,
    swatch: ['#1a3148', '#b83b3b', '#357a5c', '#c79232'],
    reliefScale: 0.18,
    waterTint: [0.09, 0.18, 0.29],
    shallowTint: [0.15, 0.30, 0.42],
    fogColor: [0.08, 0.16, 0.25],
    skyTop: [0.05, 0.09, 0.16],
    skyHorizon: [0.09, 0.17, 0.26],
    cloudColor: [0.95, 0.97, 1.0],
    cloudShadowColor: [0.24, 0.31, 0.42],
    cloudOpacity: 0.36,
    borderOpacity: 1.0,
    fillOpacityHybrid: 0.48,
    fillOpacityPolitical: 0.76,
    contourStrength: 0.15,
    paperGrain: 0.15,
    coastalRipples: 0.22,
    inkEdges: 0.32,
    cityLightBoost: 0.65,
    uiTheme: 'dark',
    overlay: {
      empireFont: '700 22px "Cinzel", Georgia, serif',
      cityFont: '600 12px "Barlow Condensed", sans-serif',
      waterFont: 'italic 400 14px "Spectral", Georgia, serif',
      featureFont: 'italic 400 11px "Spectral", Georgia, serif',
      labelColor: '#faf6ec',
      labelStroke: 'rgba(10, 16, 24, 0.96)',
      waterLabelColor: 'rgba(182, 214, 238, 0.70)',
      roadColor: 'rgba(246, 226, 174, 0.80)',
      seaLaneColor: 'rgba(176, 220, 246, 0.52)',
      accentGold: '#f0c563',
      badgeBg: 'rgba(14, 21, 32, 0.90)',
    },
  },

  warroom: {
    id: 'warroom',
    name: 'Obsidian War Room',
    shortName: 'War Room',
    tagline: 'Etched brass elevation contours & carved crags (AllSim Navy Codex theme)',
    shaderMode: 3,
    swatch: ['#0b1320', '#1c2b3f', '#d7a64a', '#ef5d5d'],
    reliefScale: 0.22,
    waterTint: [0.04, 0.07, 0.12],
    shallowTint: [0.07, 0.13, 0.20],
    fogColor: [0.04, 0.07, 0.12],
    skyTop: [0.02, 0.04, 0.08],
    skyHorizon: [0.05, 0.08, 0.13],
    cloudColor: [0.76, 0.82, 0.90],
    cloudShadowColor: [0.08, 0.11, 0.18],
    cloudOpacity: 0.40,
    borderOpacity: 0.96,
    fillOpacityHybrid: 0.22,
    fillOpacityPolitical: 0.56,
    contourStrength: 0.95,
    paperGrain: 0.10,
    coastalRipples: 0.45,
    inkEdges: 0.25,
    cityLightBoost: 1.55,
    uiTheme: 'dark',
    overlay: {
      empireFont: '700 21px "Cinzel", Georgia, serif',
      cityFont: '600 12px "Barlow Condensed", sans-serif',
      waterFont: 'italic 400 14px "Spectral", Georgia, serif',
      featureFont: '600 11px "Barlow Condensed", sans-serif',
      labelColor: '#ecdcb8',
      labelStroke: 'rgba(6, 10, 16, 0.96)',
      waterLabelColor: 'rgba(128, 158, 188, 0.62)',
      roadColor: 'rgba(215, 166, 74, 0.84)',
      seaLaneColor: 'rgba(90, 162, 240, 0.52)',
      accentGold: '#d7a64a',
      badgeBg: 'rgba(11, 18, 29, 0.92)',
    },
  },

  orbital: {
    id: 'orbital',
    name: 'Orbital Recon',
    shortName: 'Orbital',
    tagline: 'Sharp satellite micro-topography, city light constellations & tactical borders',
    shaderMode: 5,
    swatch: ['#07121e', '#1c3b40', '#58c4d6', '#f2b14c'],
    reliefScale: 0.20,
    waterTint: [0.03, 0.09, 0.16],
    shallowTint: [0.06, 0.22, 0.30],
    fogColor: [0.04, 0.10, 0.17],
    skyTop: [0.01, 0.03, 0.06],
    skyHorizon: [0.05, 0.12, 0.20],
    cloudColor: [0.92, 0.97, 1.0],
    cloudShadowColor: [0.10, 0.16, 0.24],
    cloudOpacity: 0.56,
    borderOpacity: 0.95,
    fillOpacityHybrid: 0.18,
    fillOpacityPolitical: 0.52,
    contourStrength: 0.55,
    paperGrain: 0.0,
    coastalRipples: 0.15,
    inkEdges: 0.12,
    cityLightBoost: 2.2,
    uiTheme: 'dark',
    overlay: {
      empireFont: '700 20px "Barlow Condensed", sans-serif',
      cityFont: '600 11px "JetBrains Mono", monospace',
      waterFont: '400 13px "JetBrains Mono", monospace',
      featureFont: '400 10px "JetBrains Mono", monospace',
      labelColor: '#dff5ff',
      labelStroke: 'rgba(4, 10, 18, 0.96)',
      waterLabelColor: 'rgba(110, 198, 222, 0.68)',
      roadColor: 'rgba(244, 184, 82, 0.80)',
      seaLaneColor: 'rgba(88, 196, 214, 0.55)',
      accentGold: '#58c4d6',
      badgeBg: 'rgba(6, 15, 25, 0.92)',
    },
  },
};

const STYLE_LIST = Object.values(MAP_STYLES);

/**
 * Register or override a custom cartographic style at runtime (Universal SDK Plugin API).
 * Extends any existing base style (default 'skyrim') so host projects only specify overrides.
 */
function registerStyle(styleDef) {
  if (!styleDef || typeof styleDef !== 'object' || !styleDef.id) {
    throw new Error('registerStyle(styleDef) requires an object with a unique string `id`.');
  }
  const base = MAP_STYLES[styleDef.base] || MAP_STYLES.skyrim;
  const merged = {
    ...base,
    ...styleDef,
    overlay: {
      ...base.overlay,
      ...(styleDef.overlay || {}),
    },
  };
  MAP_STYLES[merged.id] = merged;
  const idx = STYLE_LIST.findIndex((s) => s.id === merged.id);
  if (idx >= 0) STYLE_LIST[idx] = merged;
  else STYLE_LIST.push(merged);
  return merged;
}

const MAP_MODES = [
  { id: 'hybrid',    label: 'Relief + Borders', desc: 'Crisp 3D World Relief + Explicit Territory Borders' },
  { id: 'terrain',   label: 'Physical',         desc: 'Pure Rugged Terrain Relief & Biomes' },
  { id: 'political', label: 'Political',        desc: 'Bold Territory Fills over Hillshaded Terrain' },
  { id: 'diplomacy', label: 'Relations',        desc: 'Explicit Wars, Alliances & Rivalries of Selected Territory' },
  { id: 'fog',       label: 'Fog of War',       desc: 'Discovery Shroud (AllSim places_known.json)' },
];



// ======== src/core/parser.js ========
// Strict Zero-Invention Instruction-to-Map Parser.
// Extracts ONLY what is explicitly described in the user's text or structured spec.
// Never invents filler factions, alliances, wars, settlements, or unrequested features.
// Reports any missing mandatory parameters via validateMapSpec().


// Harmonious, refined heraldic & mineral pigment palette (assigned deterministically to explicitly named territories)
const HERALDIC_PALETTE = [
  '#b83b3b', // Cinnabar Crimson
  '#2f6690', // Azurite Cobalt
  '#357a5c', // Malachite Pine
  '#c79232', // Imperial Ochre Gold
  '#864c6e', // Plum Garnet
  '#2c848a', // Jade Teal
  '#b55d2f', // Terracotta Rust
  '#5664a2', // Indigo Slate
  '#6c873d', // Moss Laurel
  '#9c7844', // Burnished Bronze
];

const LANDFORM_DETECT = [
  { id: 'karst_peaks',      re: /\b(karst|immortal peaks?|cultivation|xianxia|wuxia|spirit\w*\s+peaks?|misty\s+peaks?|jade\s+peaks?|tian|shenzhou|sect\s+peaks?|shanshui)\b/gi, weight: 1.7 },
  { id: 'fjordland',        re: /\b(fjords?|nordic|glacier|glacial|viking|ice\s+coast|frozen\s+north|northern\s+fjords?)\b/gi, weight: 1.6 },
  { id: 'twin_continents',  re: /\b(twin\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?lands|eastern\s+continent|western\s+continent|sundered\s+continents?)\b/gi, weight: 1.75 },
  { id: 'inland_sea',       re: /\b(inland\s+sea|mediterranean|ringed\s+sea|inner\s+sea|mare\s+\w+|surrounding\s+the\s+(?:great\s+)?sea)\b/gi, weight: 1.6 },
  { id: 'archipelago',      re: /\b(archipelago|islands|isles|chain\s+of\s+islands?|shattered\s+isles?|island\s+chain|atolls?|islands?\s+of)\b/gi, weight: 1.5 },
  { id: 'river_delta',      re: /\b(river\s+delta|estuary|alluvial|great\s+river|floodplain|marsh\s+delta)\b/gi, weight: 1.5 },
  { id: 'plains_heartland', re: /\b(fertile\s+plains?|river\s+plains?|imperial\s+heartland|vast\s+plains?|rolling\s+hills?|farmlands?|lowlands?|grassland\s+empire|plains\s+empire|breadbasket)\b/gi, weight: 1.7 },
  { id: 'mountain_basin',   re: /\b(mountain\s+basin|highland\s+basin|alpine\s+basin|ringed\s+valley|plateau)\b/gi, weight: 1.45 },
  { id: 'peninsula',        re: /\b(peninsula|promontory|isthmus|cape\s+of)\b/gi, weight: 1.4 },
  { id: 'pangaea',          re: /\b(supercontinent|pangaea|vast\s+heartland|inland\s+continent)\b/gi, weight: 1.35 },
  { id: 'continent',        re: /\b(continent|mainland|landmass|coastal\s+realm|world\s+map)\b/gi, weight: 1.0 },
];

const CLIMATE_DETECT = [
  { id: 'frozen_nordic',  re: /\b(frozen|frost|snow|snow-capped|ice|winter|glacier|tundra|arctic|cold|blizzard|boreal|nordic)\b/gi, weight: 1.5 },
  { id: 'misty_highland', re: /\b(mist|misty|fog|foggy|cloud\s*sea|sea\s+of\s+clouds|bamboo|jade\s+peaks?|cultivation|xianxia|highland\s+mist)\b/gi, weight: 1.45 },
  { id: 'arid_desert',    re: /\b(desert|arid|sand|dunes?|canyon|mesa|parched|wasteland|steppe|oasis|sultanate)\b/gi, weight: 1.5 },
  { id: 'volcanic',       re: /\b(volcan\w*|caldera|lava|magma|ashen|cinder|scorch\w*|obsidian\s+wastes?)\b/gi, weight: 1.5 },
  { id: 'tropical_lush',  re: /\b(tropical|jungle|rainforest|monsoon|equatorial|coral|lush\s+canopy)\b/gi, weight: 1.5 },
  { id: 'mediterranean',  re: /\b(mediterranean|sunlit|olive|cypress|marble|warm\s+sea|wine|coastal\s+sun)\b/gi, weight: 1.35 },
  { id: 'temperate',      re: /\b(temperate|green\s+valleys?|pine\s+valleys?|meadows?|oak|woodland|mild|autumn|spring|grassland|fertile|farmland|plains?)\b/gi, weight: 1.15 },
];

const STYLE_DETECT = [
  { id: 'xianxia',   re: /\b(chinese|xianxia|wuxia|cultivation|shanshui|qinglu|ink\s+scroll|celestial\s+scroll|immortal\s+scroll|jade\s+scroll|sect)\b/gi, weight: 1.9 },
  { id: 'parchment', re: /\b(parchment|vellum|hand-drawn|renaissance|antique|aged\s+map|tolkien|illuminated)\b/gi, weight: 1.6 },
  { id: 'warroom',   re: /\b(war\s+room|tactical\s+table|obsidian|brass\s+contours?|allsim|codex)\b/gi, weight: 1.6 },
  { id: 'orbital',   re: /\b(orbital|satellite|sci-?fi|recon|modern\s+radar|cyber|holographic|night\s+lights?)\b/gi, weight: 1.6 },
  { id: 'political', re: /\b(age\s+of\s+civilizations|political\s+map|grand\s+strategy|atlas\s+borders)\b/gi, weight: 1.4 },
  { id: 'skyrim',    re: /\b(skyrim|nordic\s+atlas|3d\s+relief|realistic\s+terrain)\b/gi, weight: 1.5 },
];

const COMPASS_ANCHORS = [
  { re: /\b(north[-\s]?west|northwest|nw)\b/i, x: 0.25, y: 0.26 },
  { re: /\b(north[-\s]?east|northeast|ne)\b/i, x: 0.75, y: 0.26 },
  { re: /\b(south[-\s]?west|southwest|sw)\b/i, x: 0.25, y: 0.74 },
  { re: /\b(south[-\s]?east|southeast|se)\b/i, x: 0.75, y: 0.74 },
  { re: /\b(far\s+north|northernmost|arctic)\b/i, x: 0.50, y: 0.18 },
  { re: /\b(far\s+south|southernmost)\b/i, x: 0.50, y: 0.82 },
  { re: /\b(north|northern)\b/i, x: 0.50, y: 0.24 },
  { re: /\b(south|southern)\b/i, x: 0.50, y: 0.76 },
  { re: /\b(west|western)\b/i, x: 0.24, y: 0.50 },
  { re: /\b(east|eastern)\b/i, x: 0.76, y: 0.50 },
  { re: /\b(center|centre|central|heartland|middle|inner|core)\b/i, x: 0.50, y: 0.50 },
];

const STOP_WORDS = new Set([
  'The', 'A', 'An', 'In', 'On', 'At', 'Of', 'To', 'From', 'By', 'With', 'And', 'Or', 'But',
  'Across', 'Between', 'Through', 'Along', 'Around', 'Near', 'Beyond', 'Under', 'Over',
  'North', 'South', 'East', 'West', 'Northern', 'Southern', 'Eastern', 'Western', 'Central',
  'Great', 'Vast', 'Ancient', 'Frozen', 'Shattered', 'Trade', 'Roads', 'Connect', 'Lies',
  'Where', 'When', 'While', 'Into', 'Their', 'Its', 'This', 'That', 'These', 'Those',
  'There', 'Here', 'Once', 'Upon', 'After', 'Before', 'During', 'Against', 'Locked',
  'Pure', 'No', 'Zero', 'Physical', 'Political', 'Only', 'Map', 'World', 'Style', 'Landform', 'Climate',
  'Sea', 'Ocean', 'Lake', 'Bay', 'River', 'Mountain', 'Mountains', 'Forest', 'Desert', 'Island', 'Islands',
]);

function countMatches(text, regex) {
  const m = text.match(regex);
  return m ? m.length : 0;
}

function detectCompassAnchor(sentence) {
  for (const c of COMPASS_ANCHORS) {
    if (c.re.test(sentence)) return { x: c.x, y: c.y };
  }
  return null;
}

function cleanEntityName(raw) {
  return String(raw || '')
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/[,.;:!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCapitalizedPhrases(sentence) {
  const re = /\b([A-Z][a-zA-Z'-]+(?:\s+(?:of|the|de|al-|von|van)?\s*[A-Z][a-zA-Z'-]+){0,4})\b/g;
  const results = [];
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const phrase = cleanEntityName(m[1]);
    if (!phrase || phrase.length < 3) continue;
    const words = phrase.split(/\s+/);
    if (words.length === 1 && STOP_WORDS.has(words[0])) continue;
    if (words.every((w) => STOP_WORDS.has(w))) continue;
    results.push({ name: phrase, index: m.index });
  }
  return results;
}

function inferGovernment(name, context) {
  const s = `${name} ${context}`.toLowerCase();
  if (/empire|imperium|imperial|dynasty/.test(s)) return 'Empire';
  if (/sect|pavilion|palace|order|monastery|temple|hall|academy|court/.test(s)) return 'Sect';
  if (/republic|commonwealth|free cities/.test(s)) return 'Republic';
  if (/sultanate|caliphate|emirate/.test(s)) return 'Sultanate';
  if (/syndicate|guild|league|compact|combine|company|chamber/.test(s)) return 'League';
  if (/clan|tribe|horde|jarl|thane|family|house/.test(s)) return 'Clan';
  if (/dominion|crown|kingdom|realm|duchy|principality|prefecture/.test(s)) return 'Kingdom';
  if (/directorate|federation|coalition|union|admiralty/.test(s)) return 'Federation';
  return 'Territory';
}

function classifyPhrase(name, sentence) {
  const lower = name.toLowerCase();
  const sLower = sentence.toLowerCase();
  const idx = sLower.indexOf(lower);
  const windowBefore = sLower.slice(Math.max(0, idx - 40), Math.max(0, idx));
  const windowAfter = sLower.slice(idx + lower.length, idx + lower.length + 40);
  const ctx = `${windowBefore} ${lower} ${windowAfter}`;

  if (/\b(sea|ocean|bay|gulf|strait|sound|channel|fjord|lake|mare)\b/.test(lower)) {
    return { category: 'water', kind: /bay|gulf|sound/.test(lower) ? 'bay' : 'sea' };
  }
  if (/\b(mountains?|peaks?|ridge|alps|sierra|crags?|heights?|caldera|volcano|range|spine|teeth|cliffs?|gorge|canyon|summit)\b/.test(lower)
    && !/\b(sect|pavilion|palace|court|clan|empire|kingdom|dominion|order|city|fortress|citadel)\b/.test(lower)) {
    return { category: 'terrain', kind: /volcan|caldera|ember|ash|fire/.test(ctx) ? 'volcano' : 'mountain_range' };
  }
  if (/\b(forest|woods?|timber|grove|jungle|canopy|bamboo|glade)\b/.test(lower) && !/\bpass\b/.test(lower)) {
    return { category: 'terrain', kind: 'forest' };
  }
  if (/\b(desert|wastes?|dunes?|sands?|steppe|badlands?|sahara)\b/.test(lower)) {
    return { category: 'terrain', kind: 'desert' };
  }
  if (/\b(river|delta|stream|waters)\b/.test(lower) && !/\b(syndicate|clan|sect|empire|kingdom|republic|city|town|port|pavilion)\b/.test(lower)) {
    return { category: 'terrain', kind: 'river' };
  }
  if (/\b(empire|kingdom|republic|crown|clans?|sects?|pavilion|palace|court|order|league|syndicate|sultanate|caliphate|dominion|federation|dynasty|compact|pact|imperium|jarlhold|confederacy|directorate|combine|freeholds|house|realm|duchy|emirates?|horde|tribes?|union|coalition|admiralty|hegemony|prefecture|territory|province)\b/.test(lower)) {
    return { category: 'realm' };
  }
  if (/\b(pass|gap|crossing|bridge|gate)\b/.test(lower) && !/\b(city|capital)\b/.test(windowBefore)) {
    return { category: 'settlement', kind: /\bgate\b/.test(lower) ? 'fortress' : 'pass' };
  }
  if (/\b(capital|citadel|fortress|keep|bastion|port|harbor|harbour|city|town|village|settlement|ruins?|sanctuary|monastery|temple|pagoda|spire|watch|hold|haven|mere|burg|heim|grad|wick|oasis|dock|yard)\b/.test(ctx)) {
    let kind = 'town';
    if (/\bcapital\b/.test(ctx)) kind = 'capital';
    else if (/\b(citadel|fortress|keep|bastion|watch|fort)\b/.test(ctx)) kind = 'fortress';
    else if (/\b(port|harbor|harbour|dock|bay|mere)\b/.test(ctx)) kind = 'port';
    else if (/\b(ruins?|shattered|fallen|ancient)\b/.test(windowBefore + ' ' + lower)) kind = 'ruin';
    else if (/\b(sanctuary|temple|monastery|shrine|pagoda|altar|peak)\b/.test(ctx)) kind = 'sanctuary';
    else if (/\b(city|metropolis|megacity)\b/.test(ctx)) kind = 'city';
    else if (/\b(village|hamlet|outpost)\b/.test(ctx)) kind = 'village';
    return { category: 'settlement', kind };
  }
  if (/\b(ruled by|land of|realm of|territory of|controlled by|held by|war against|allied with|rivals of)\s*$/.test(windowBefore)) {
    return { category: 'realm' };
  }
  return { category: 'unknown' };
}

function detectBest(text, rules) {
  let bestId = null;
  let bestScore = 0;
  for (const r of rules) {
    const score = countMatches(text, r.re) * r.weight;
    if (score > bestScore) {
      bestScore = score;
      bestId = r.id;
    }
  }
  return bestId;
}

// Treat JSON as structured data. It must never be scanned as narrative prose.
function readGameSpec(text) {
  const input = JSON.parse(text);
  const spec = input.blueprint ?? input;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new TypeError('Expected a map specification object.');
  for (const key of ['realms', 'settlements', 'islands', 'explicitRoutes', 'terrainFeatures', 'waterNames', 'visitedIds']) {
    if (spec[key] !== undefined && !Array.isArray(spec[key])) throw new TypeError(`${key} must be an array.`);
  }
  for (const key of ['realms', 'settlements', 'terrainFeatures', 'waterNames', 'islands']) {
    for (const item of spec[key] || []) {
      if (!item || typeof item !== 'object') throw new TypeError(`Expected an object in ${key}.`);
      if (item.anchor && ![item.anchor.x, item.anchor.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
        throw new RangeError(`Use x and y between 0 and 1 for ${key} anchors.`);
      }
      if (item.radius != null && !(Number.isFinite(item.radius) && item.radius > 0 && item.radius <= 1)) {
        throw new RangeError(`Use a positive radius up to 1 for ${key}.`);
      }
    }
  }
  for (const key of ['realms', 'settlements']) {
    const ids = new Set(), names = new Set();
    for (const item of spec[key] || []) {
      if (typeof item?.name !== 'string' || !item.name.trim()) throw new TypeError(`Each entry in ${key} needs a name.`);
      const name = item.name.toLowerCase();
      if (names.has(name) || (item.id && ids.has(item.id))) throw new Error(`Duplicate name or ID in ${key}.`);
      names.add(name);
      if (item.id) ids.add(item.id);
      if (item.color && !/^#[0-9a-f]{6}$/i.test(item.color)) throw new Error('Use #rrggbb for realm colors.');
      const children = item.children ?? item.districts ?? [];
      if (!Array.isArray(children) || children.some(c => typeof c?.name !== 'string')) throw new Error('Each district needs a name.');
      for (const field of ['kind', 'id', 'government']) {
        if (item[field] != null && typeof item[field] !== 'string') throw new TypeError(`${field} must be a string.`);
      }
    }
  }
  return spec;
}

function deriveTitle(text, explicitTitle, realms, landform) {
  if (explicitTitle) return String(explicitTitle).trim();
  const titleMatch = text.match(/^(?:title|world|map)\s*:\s*([^\n.]{2,60})/im);
  if (titleMatch) return titleMatch[1].trim();
  const quoted = text.match(/["“]([^"”]{3,48})["”]/);
  if (quoted) return quoted[1].trim();
  if (realms.length === 1) return realms[0].name;
  if (realms.length >= 2) return `${realms[0].name} & Neighboring Lands`;
  if (landform) return `Atlas of the ${landform.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`;
  return 'Untitled Map';
}

/**
 * Strictly parses user text + explicit structured overrides into a validated Map Blueprint.
 * ZERO INVENTION: Never invents factions, alliances, wars, settlements, or missing mandatory fields.
 */
function parseTextToBlueprint(rawText, options = {}) {
  let text = String(rawText || '').trim();
  const structured = text.startsWith('{');
  if (structured) {
    const spec = readGameSpec(text);
    const overrides = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
    options = { ...spec, ...overrides };
    text = String(spec.prompt || '').trim();
  }
  // Keep story text out of geographic keyword matching.
  const notes = [];
  text = text.replace(/^(Lore|District|Visited):[ \t]*(.*)$/gim, (_, kind, value) => {
    notes.push([kind.toLowerCase(), value.trim()]);
    return '';
  }).trim();
  const seed = options.seed !== undefined && options.seed !== null && options.seed !== ''
    ? (typeof options.seed === 'number' ? options.seed >>> 0 : hashString(options.seed))
    : hashString(`${text}|${options.landform || ''}|${options.climateId || ''}|${options.style || ''}`);

  // Game shortcuts are opt-in. Strict callers still get the normal missing-field questions.
  const hillside = /\bfavelas?\b/i.test(text) || options.architecture === 'favela';
  const medieval = /\bmedieval\b/i.test(text) || options.architecture === 'medieval';
  const mystery = /\b(mystery|black fog|visited[- ]only)\b/i.test(text);
  const pirate = /\b(pirates?|privateers?|buccaneers?)\b/i.test(text);
  const architecture = options.architecture || (hillside ? 'favela' : medieval ? 'medieval' : null);
  const visitedOnly = options.visitedOnly ?? (mystery || notes.some(([kind]) => kind === 'visited'));
  const count = text.match(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:pirate|tropical|volcanic|small|large)\s+)*(?:islands|isles)\b/i)?.[1];
  const numberWords = 'zero one two three four five six seven eight nine ten'.split(' ');
  const requestedIslands = options.islandCount ?? (count ? Number(count) || numberWords.indexOf(count.toLowerCase()) : null);
  const islandWorld = pirate || requestedIslands || options.islands?.length;
  const shortcut = options.gameDefaults && (hillside || medieval || visitedOnly || islandWorld
    || /\b(islands|archipelago|isles)\b/i.test(text));

  const detectedLandform = detectBest(text, LANDFORM_DETECT);
  const detectedClimate = detectBest(text, CLIMATE_DETECT);
  const detectedStyle = detectBest(text, STYLE_DETECT);

  const landform = options.landform || options.archetype || detectedLandform || (islandWorld ? 'archipelago' : shortcut ? 'plains_heartland' : null);
  const climateId = options.climateId || detectedClimate || (shortcut ? (hillside || landform === 'archipelago' ? 'tropical_lush' : 'temperate') : null);
  const style = (options.style && VALID_STYLE_IDS.has(options.style)) ? options.style : (detectedStyle || (shortcut ? (hillside ? 'skyrim' : visitedOnly ? 'warroom' : 'parchment') : null));

  // 2. Parse sentences strictly for explicitly named entities (split reliably on bare newlines too!)
  const sentences = text.split(/(?:\n+|(?<=[.!?;])\s+)/).map((s) => s.trim()).filter(Boolean);
  const realmsMap = new Map();
  const settlementsMap = new Map();
  const terrainFeatures = [...(options.terrainFeatures || [])];
  const waterNames = [...(options.waterNames || [])];
  const explicitRoutes = [];
  const rawRelations = [];

  const registerRealm = (name, sentence, anchor, extra = {}) => {
    const key = name.toLowerCase();
    if (!realmsMap.has(key)) {
      const idx = realmsMap.size;
      realmsMap.set(key, {
        id: extra.id || `realm_${idx + 1}`,
        name,
        government: extra.government || inferGovernment(name, sentence),
        color: extra.color || HERALDIC_PALETTE[idx % HERALDIC_PALETTE.length],
        anchor: anchor ? { ...anchor } : null,
        power: clamp(Number(extra.power) || 6, 1, 10),
        lore: extra.lore || sentence.slice(0, 180),
        relations: { ...(extra.relations || {}) },
        coastalPreference: /\b(port|sea|republic|maritime|island|bay|fjord|harbor|admiralty|coast)\b/i.test(`${name} ${sentence}`),
        mountainPreference: /\b(mountain|peak|crag|highland|volcan|clan|sect|citadel|pavilion|immortal)\b/i.test(`${name} ${sentence}`),
      });
    } else if (anchor && !realmsMap.get(key).anchor) {
      realmsMap.get(key).anchor = { ...anchor };
    }
    return realmsMap.get(key);
  };

  const registerSettlement = (name, kind, sentence, anchor, realmId = null, extra = {}) => {
    const key = name.toLowerCase();
    if (!settlementsMap.has(key)) {
      settlementsMap.set(key, {
        id: extra.id || `loc_${settlementsMap.size + 1}`,
        name,
        kind: extra.kind || kind || 'town',
        realmId: extra.realmId !== undefined ? extra.realmId : realmId,
        anchor: anchor ? { ...anchor } : null,
        coastal: extra.coastal ?? (kind === 'port' || /\b(port|harbor|bay|coast|shore|sea|island|fjord)\b/i.test(sentence)),
        mountain: extra.mountain ?? (kind === 'fortress' || kind === 'pass' || kind === 'sanctuary' || /\b(mountain|peak|ridge|crag|high|pass|spire|citadel|sect)\b/i.test(`${name} ${sentence}`)),
        population: extra.population ?? null,
        description: extra.description || extra.lore || sentence.slice(0, 180),
        discovery: extra.discovery,
        children: [...(extra.children || extra.districts || [])],
        architecture: extra.architecture || architecture,
      });
    } else {
      const existing = settlementsMap.get(key);
      if (kind === 'capital') existing.kind = 'capital';
      if (realmId && !existing.realmId) existing.realmId = realmId;
      if (anchor && !existing.anchor) existing.anchor = { ...anchor };
    }
    return settlementsMap.get(key);
  };

  // Register authored IDs first so prose references, routes and visits use the same keys.
  for (const r of options.realms || []) {
    if (r?.name) registerRealm(r.name, r.lore || '', r.anchor || detectCompassAnchor(r.direction || ''), r);
  }
  for (const s of options.settlements || []) {
    if (s?.name) registerSettlement(s.name, s.kind || 'town', s.description || '', s.anchor || detectCompassAnchor(s.direction || ''), s.realmId, s);
  }

  let lastRealmId = null;

  for (const sentence of sentences) {
    if (/^(?:title|world|map|style|landform|climate|scope)\s*:/i.test(sentence)) continue;
    const sAnchor = detectCompassAnchor(sentence);
    const phrases = extractCapitalizedPhrases(sentence);
    const sentenceRealms = [];
    const sentenceSettlements = [];

    for (const p of phrases) {
      const pKey = p.name.toLowerCase();
      const localSlice = sentence.slice(Math.max(0, p.index - 45), p.index + p.name.length + 35);
      const localAnchor = detectCompassAnchor(localSlice) || sAnchor;

      if (realmsMap.has(pKey)) {
        const r = realmsMap.get(pKey);
        if (!sentenceRealms.includes(r)) sentenceRealms.push(r);
        lastRealmId = r.id;
        continue;
      }
      if (settlementsMap.has(pKey)) {
        const st = settlementsMap.get(pKey);
        if (!sentenceSettlements.includes(st)) sentenceSettlements.push(st);
        continue;
      }

      const cls = classifyPhrase(p.name, sentence);

      if (cls.category === 'realm') {
        const r = registerRealm(p.name, sentence, localAnchor);
        sentenceRealms.push(r);
        lastRealmId = r.id;
      } else if (cls.category === 'settlement') {
        const ownerId = sentenceRealms.length ? sentenceRealms[sentenceRealms.length - 1].id : lastRealmId;
        const st = registerSettlement(p.name, cls.kind, sentence, localAnchor, ownerId);
        sentenceSettlements.push(st);
      } else if (cls.category === 'water') {
        if (!waterNames.some((w) => w.name.toLowerCase() === p.name.toLowerCase())) {
          waterNames.push({ name: p.name, kind: cls.kind, anchor: localAnchor || { x: 0.5, y: 0.5 } });
        }
        terrainFeatures.push({
          kind: cls.kind,
          name: p.name,
          anchor: localAnchor || { x: 0.5, y: 0.5 },
          radius: cls.kind === 'bay' ? 0.16 : 0.22,
          strength: 0.85,
        });
      } else if (cls.category === 'terrain') {
        if (!terrainFeatures.some((f) => (f.name || '').toLowerCase() === p.name.toLowerCase())) {
          terrainFeatures.push({
            kind: cls.kind,
            name: p.name,
            anchor: localAnchor || { x: 0.5, y: 0.5 },
            radius: cls.kind === 'volcano' ? 0.16 : 0.22,
            strength: 0.85,
          });
        }
      }
    }

    // Directional unnamed terrain directives directly stated in text ("eastern volcanic ridge", "southern desert")
    const unnamedRules = [
      { re: /\b(volcan\w*\s+(?:ridge|range|peaks?|mountains?|chain|caldera))\b/i, kind: 'volcano', radius: 0.20 },
      { re: /\b(karst\s+(?:peaks?|mountains?|spires?)|immortal\s+peaks?|jade\s+peaks?)\b/i, kind: 'mountain_range', radius: 0.22 },
      { re: /\b(mountain\w*\s+(?:range|ridge|chain|spine|wall)|high\s+peaks?|alpine\s+ridge)\b/i, kind: 'mountain_range', radius: 0.22 },
      { re: /\b(frozen\s+fjords?|glaciers?|ice\s+peaks?)\b/i, kind: 'fjord', radius: 0.22 },
      { re: /\b(vast\s+desert|great\s+desert|arid\s+desert|sand\s+dunes?|sandstone\s+canyons?)\b/i, kind: 'desert', radius: 0.24 },
      { re: /\b(dense\s+forest|ancient\s+woods?|pine\s+valleys?|bamboo\s+valleys?|jungle)\b/i, kind: 'forest', radius: 0.22 },
      { re: /\b(inland\s+sea|central\s+sea|great\s+bay)\b/i, kind: 'sea', radius: 0.23 },
    ];
    for (const ur of unnamedRules) {
      if (ur.re.test(sentence) && sAnchor) {
        const alreadyNear = terrainFeatures.some(
          (f) => f.kind === ur.kind && Math.hypot(f.anchor.x - sAnchor.x, f.anchor.y - sAnchor.y) < 0.20
        );
        if (!alreadyNear) {
          terrainFeatures.push({ kind: ur.kind, name: '', anchor: { ...sAnchor }, radius: ur.radius, strength: 0.82 });
        }
      }
    }

    // Diplomatic relations ONLY when explicitly stated in the user's text!
    if (sentenceRealms.length >= 2) {
      let rel = null;
      if (/\b(war|battle|conflict|fight|besiege|invad|clash|locked in war|enemies|hostile)\b/i.test(sentence)) rel = 'war';
      else if (/\b(allied|alliance|pact|treaty|united|coalition|aligned)\b/i.test(sentence)) rel = 'ally';
      else if (/\b(vassal|tributary|subject|client)\b/i.test(sentence)) rel = 'vassal';
      else if (/\b(rival|competing|tense|feud|border dispute|opposed)\b/i.test(sentence)) rel = 'rival';
      if (rel) {
        for (let i = 0; i < sentenceRealms.length - 1; i++) {
          rawRelations.push({ a: sentenceRealms[i].id, b: sentenceRealms[i + 1].id, type: rel });
        }
      }
    }

    // Explicit routes ONLY when stated in text!
    if (sentenceSettlements.length >= 2 && /\b(connect|road|route|trade|trail|highway|rail|sea lane|passage|link|bridge|through|ferry)\b/i.test(sentence)) {
      const routeKind = /\b(sea|ship|maritime|ferry|canal|ocean)\b/i.test(sentence) ? 'sea'
        : /\b(pass|mountain|alpine)\b/i.test(sentence) ? 'pass' : 'road';
      for (let i = 0; i < sentenceSettlements.length - 1; i++) {
        explicitRoutes.push({ fromName: sentenceSettlements[i].name, toName: sentenceSettlements[i + 1].name, kind: routeKind });
      }
    }
  }

  for (const er of options.explicitRoutes || []) {
    if ((er?.fromId && er.toId) || (er?.fromName && er.toName)) explicitRoutes.push(er);
  }
  if (hillside && !settlementsMap.size && /\bfavela\b/i.test(text)) {
    registerSettlement(options.title || 'Favela', 'city', '', { x: 0.5, y: 0.5 }, null, { mountain: true });
  }

  // If the user explicitly asked for a single unnamed empire/kingdom/dynasty/republic in lowercase prose
  // (e.g. "a busy empire with many cities"), register ONLY that 1 explicitly requested territory —
  // NEVER fabricating rival factions, alliances, or wars!
  const explicitPhysicalText = /\b(no\s+factions?|no\s+borders?|physical\s+only|uncharted\s+wilderness|pure\s+terrain|unclaimed\s+lands?)\b/i.test(text);
  if (realmsMap.size === 0 && !explicitPhysicalText && options.scope !== 'physical') {
    const singlePolityMatch = text.replace(/^medieval kingdom\b/i, 'a medieval kingdom').match(/\b(?:a|an|one|the)\s+(?:(?:medieval|busy|bustling|vast|great|rich|prosperous|ancient|sprawling|fertile|coastal|northern|southern|eastern|western|central|grand|golden|jade|celestial|imperial|merchant|trading|temperate|crowded|thriving|populated)\s+){0,3}(empire|kingdom|dynasty|republic|sultanate|realm|principality|duchy|commonwealth|federation|sect|dominion)\b/i);
    if (singlePolityMatch) {
      const polityNoun = singlePolityMatch[1];
      const titleMatch = text.match(/^(?:title|world|map)\s*:\s*([^\n.]{2,60})/im);
      const explicitTitle = options.title ? String(options.title).trim() : (titleMatch ? titleMatch[1].trim() : null);
      const capNoun = polityNoun.charAt(0).toUpperCase() + polityNoun.slice(1).toLowerCase();
      const realmName = explicitTitle || `The ${capNoun}`;
      registerRealm(realmName, text.slice(0, 180), detectCompassAnchor(text) || { x: 0.5, y: 0.5 }, {
        government: inferGovernment(capNoun, text),
      });
    }
  }

  const realms = [...realmsMap.values()];
  const settlements = [...settlementsMap.values()];

  const notedVisits = [];
  for (const [kind, value] of notes) {
    if (kind === 'visited') {
      for (const name of value.split(',')) {
        const site = settlementsMap.get(name.trim().toLowerCase());
        if (!site) throw new Error(`Declare the visited place “${name.trim()}” first.`);
        notedVisits.push(site.id);
      }
      continue;
    }
    const [name, detail, ...story] = value.split('|').map(v => v.trim());
    const site = settlementsMap.get(name.toLowerCase());
    const realm = realmsMap.get(name.toLowerCase());
    if (!detail || (!site && (!realm || kind === 'district'))) {
      throw new Error(`Use ${kind}: existing name | ${kind === 'district' ? 'district name | ' : ''}story`);
    }
    if (kind === 'district') site.children.push({ name: detail, lore: story.join('|') });
    else if (site) site.description = detail;
    else realm.lore = detail;
  }

  // Apply ONLY explicit relations (NEVER fabricate random wars or alliances!)
  for (const rel of rawRelations) {
    const ra = realms.find((r) => r.id === rel.a);
    const rb = realms.find((r) => r.id === rel.b);
    if (ra && rb && ra !== rb) {
      ra.relations[rb.id] = rel.type;
      rb.relations[ra.id] = rel.type === 'vassal' ? 'overlord' : rel.type;
    }
  }
  for (const rel of options.relations || []) {
    const ra = realms.find((r) => r.id === rel.a || r.name.toLowerCase() === String(rel.a || '').toLowerCase());
    const rb = realms.find((r) => r.id === rel.b || r.name.toLowerCase() === String(rel.b || '').toLowerCase());
    if (ra && rb && ra !== rb && rel.type) {
      ra.relations[rb.id] = rel.type;
      rb.relations[ra.id] = rel.type === 'vassal' ? 'overlord' : rel.type;
    }
  }

  // Spread any explicit realm that didn't include a compass direction across clean non-overlapping slots
  const defaultSlots = [
    { x: 0.26, y: 0.34 }, { x: 0.74, y: 0.34 }, { x: 0.50, y: 0.26 },
    { x: 0.28, y: 0.70 }, { x: 0.72, y: 0.70 }, { x: 0.50, y: 0.52 },
    { x: 0.20, y: 0.52 }, { x: 0.80, y: 0.52 },
  ];
  const usedAnchors = realms.filter((r) => r.anchor).map((r) => r.anchor);
  for (const r of realms) {
    if (!r.anchor) {
      let bestSlot = defaultSlots[0];
      let bestMinD = -1;
      for (const slot of defaultSlots) {
        const minD = usedAnchors.length
          ? Math.min(...usedAnchors.map((a) => Math.hypot(a.x - slot.x, a.y - slot.y)))
          : 1;
        if (minD > bestMinD) { bestMinD = minD; bestSlot = slot; }
      }
      r.anchor = { ...bestSlot };
      usedAnchors.push(r.anchor);
    }
  }

  // Determine explicit Scope: Physical Only vs Political & Borders
  let scope = options.scope || null;
  if (!scope) {
    if (explicitPhysicalText) scope = 'physical';
    else if (realms.length > 0) scope = 'political';
    else if (shortcut) scope = 'physical';
  }
  const finalRealms = scope === 'physical' ? [] : realms;

  // Detect explicitly requested Urbanization / Settlement Density & optional exact city count!
  let requestedCityCount = options.requestedCityCount ? clamp(Number(options.requestedCityCount), 0, 40) : 0;
  const countMatch = text.match(/\b(\d{1,2})\s+(?:major\s+|bustling\s+|busy\s+|great\s+|walled\s+|coastal\s+)?(cities|towns|settlements|ports|harbors|villages|fortresses)\b/i);
  if (!requestedCityCount && countMatch) {
    requestedCityCount = clamp(parseInt(countMatch[1], 10) || 0, 1, 36);
  }

  let detectedUrbanDensity = 'explicit';
  if (explicitPhysicalText || scope === 'physical') {
    detectedUrbanDensity = 'explicit';
  } else if (/\b(megacit\w*|metropolis|sprawling\s+cities|urban\s+sprawl|countless\s+cities|overpopulated|dozens\s+of\s+cities)\b/i.test(text) || requestedCityCount >= 18) {
    detectedUrbanDensity = 'metropolis';
  } else if (/\b(busy|bustling|many\s+cities|numerous\s+cities|densely\s+populated|dense\s+cities|crowded|thriving\s+(?:empire|kingdom|realm|cities)|full\s+of\s+cities|lots\s+of\s+cities|many\s+towns|many\s+settlements|rich\s+trade\s+cities|imperial\s+heartland)\b/i.test(text) || requestedCityCount >= 8) {
    detectedUrbanDensity = 'busy';
  } else if (/\b(settled|populated|several\s+cities|towns\s+and\s+villages|farming\s+villages|trade\s+towns|farmlands?|many\s+villages|villages\s+and\s+towns)\b/i.test(text) || requestedCityCount >= 3) {
    detectedUrbanDensity = 'moderate';
  } else if (/\b(sparse|frontier\s+outposts?|scattered\s+villages|few\s+towns)\b/i.test(text) || requestedCityCount >= 1) {
    detectedUrbanDensity = 'sparse';
  }

  const urbanDensity = (options.urbanDensity && URBAN_DENSITY_SET.has(options.urbanDensity))
    ? options.urbanDensity
    : detectedUrbanDensity;

  // Detect Relief / Topography Profile (prevents busy plains empires from becoming wall-to-wall snow Alps!)
  const wantsMountains = /\b(mountainous|towering\s+peaks?|alpine|jagged\s+peaks?|crags?|karst|immortal\s+peaks?|fjord|glacier|snow-capped|high\s+peaks?|volcan\w*)\b/i.test(text);
  const wantsLowlands = /\b(plains?|flat|lowlands?|fertile|farmlands?|meadows?|rolling\s+hills?|river\s+valleys?|river\s+delta|floodplain|breadbasket|steppe)\b/i.test(text);

  let detectedRelief = 'balanced';
  if (landform === 'karst_peaks' || landform === 'fjordland' || landform === 'mountain_basin' || wantsMountains) {
    detectedRelief = 'mountainous';
  } else if (hillside || landform === 'plains_heartland' || landform === 'river_delta' || wantsLowlands || ((urbanDensity === 'busy' || urbanDensity === 'metropolis') && !wantsMountains)) {
    detectedRelief = 'lowland';
  }

  const reliefProfile = (options.reliefProfile && RELIEF_PROFILE_SET.has(options.reliefProfile))
    ? options.reliefProfile
    : detectedRelief;

  // Climate parameters derived strictly from chosen climate preset, landform, and relief profile
  const cPreset = climateId ? climatePresetById(climateId) : null;
  const seaLevel = landform === 'archipelago' ? 0.54
    : landform === 'inland_sea' ? 0.44
      : landform === 'pangaea' || landform === 'mountain_basin' || landform === 'plains_heartland' ? 0.35
        : landform === 'karst_peaks' ? 0.36
          : 0.43;
  const ruggedness = reliefProfile === 'lowland' ? 0.58
    : landform === 'karst_peaks' ? 1.28
      : landform === 'fjordland' || landform === 'mountain_basin' || reliefProfile === 'mountainous' ? 1.15
        : 0.88;

  const timeOfDay = /\b(night|midnight|moon|nocturn)\b/i.test(text) ? 21.5
    : /\b(dawn|sunrise|morning)\b/i.test(text) ? 7.0
      : /\b(dusk|sunset|twilight|golden)\b/i.test(text) ? 17.4
        : 14.8;

  const climate = {
    id: climateId,
    temperatureBias: cPreset ? cPreset.tempBias : 0,
    moistureBias: cPreset ? cPreset.moistBias : 0,
    ruggedness,
    seaLevel,
    volcanism: cPreset ? cPreset.volcanism : 0,
    weather: cPreset ? cPreset.weather : 'clouds',
    cloudDensity: climateId === 'arid_desert' ? 0.25 : climateId === 'misty_highland' ? 0.58 : 0.44,
    timeOfDay,
  };

  const title = deriveTitle(text, options.title, finalRealms, landform);
  const subtitle = [
    landform ? landform.replace(/_/g, ' ') : null,
    climateId ? climateId.replace(/_/g, ' ') : null,
    urbanDensity !== 'explicit' ? urbanDensity : null,
    scope === 'political' ? `${finalRealms.length} ${finalRealms.length === 1 ? 'territory' : 'territories'}` : scope === 'physical' ? 'physical terrain' : null,
  ].filter(Boolean).join(' · ');

  const connectSettlements = options.connectSettlements !== undefined
    ? !!options.connectSettlements
    : (urbanDensity !== 'explicit' || /\b(busy|bustling|trade\s+network|roads?|highways?|connected)\b/i.test(text));

  const blueprint = {
    title,
    subtitle,
    seed,
    sourceText: structured ? options.sourceText || text : String(rawText || '').trim(),
    landform,
    archetype: landform,
    climateId,
    style,
    suggestedStyle: style,
    scope,
    urbanDensity,
    requestedCityCount,
    architecture,
    visitedOnly,
    visitedIds: options.visitedIds ?? [...notedVisits, ...settlements.filter(s => s.discovery === 'visited').map(s => s.id)],
    playerLocationId: options.playerLocationId ?? (!structured && shortcut && visitedOnly && !notedVisits.length && !options.visitedIds
      && !settlements.some(s => s.discovery) ? settlements[0]?.id : null),
    islands: options.islands || [],
    islandCount: options.islands?.length || (requestedIslands ?? (shortcut && landform === 'archipelago' ? 7 : null)),
    reliefProfile,
    connectSettlements,
    climate,
    terrainFeatures,
    realms: finalRealms,
    settlements,
    explicitRoutes,
    waterNames,
  };

  if (structured) {
    const ids = new Set(settlements.map(s => s.id));
    if (ids.size !== settlements.length) throw new Error('Use unique settlement IDs.');
    for (const route of explicitRoutes) {
      if (route.fromId && (!ids.has(route.fromId) || !ids.has(route.toId))) {
        throw new Error('Route endpoints must reference declared settlement IDs.');
      }
    }
  }
  const { valid, missing } = validateMapSpec(blueprint);
  blueprint.validation = { valid, missing };
  return blueprint;
}



// ======== src/core/presets.js ========
// Curated complete world specification examples (every mandatory field explicitly declared — zero invention!).
// Includes a dedicated Chinese Cultivation World (Qinglü Shanshui), Nordic Fjordland,
// Pure Physical Wilderness (zero factions), Mediterranean Inner Sea, and AllSim Live World.

const WORLD_PRESETS = [
  {
    id: 'aurelian_heartland',
    name: 'Busy Imperial Heartland (Many Cities)',
    badge: 'Dense Cities × Zoom LOD',
    landform: 'plains_heartland',
    climateId: 'temperate',
    style: 'skyrim',
    scope: 'political',
    urbanDensity: 'busy',
    reliefProfile: 'lowland',
    mode: 'hybrid',
    seed: 20481,
    connectSettlements: true,
    prompt: `Title: Aurelian Imperial Heartland
A busy temperate empire of fertile river plains, rolling farmlands, and coastal bays with many cities, walled ports, farming villages, stone bridges, and bustling trade highways.
The Sunward Bay opens along the southern coast beneath distant northern hills.`,
  },
  {
    id: 'xianxia_nine_heavens',
    name: 'Nine-Heavens Cultivation Scroll (青绿山水)',
    badge: 'Chinese Cultivation',
    landform: 'karst_peaks',
    climateId: 'misty_highland',
    style: 'xianxia',
    scope: 'political',
    urbanDensity: 'moderate',
    reliefProfile: 'mountainous',
    mode: 'hybrid',
    seed: 77889,
    connectSettlements: true,
    prompt: `Title: Nine-Heavens Spirit Mountains
A vast Chinese cultivation continent of towering karst peaks, bamboo gorges, and jade rivers feeding the Celadon Sea.
In the north sits the Azure Crane Sect atop Cloudrest Sanctuary, allied with the Jade Peak Pavilion in the central highlands.
In the east rules the Crimson Lotus Dynasty from its capital Vermilion Gate, locked in war against the Obsidian River Clan along the southern port of Jade Harbor.
Mountain roads connect Cloudrest Sanctuary through Nine-Bridges Pass to Vermilion Gate and south to Jade Harbor.`,
  },
  {
    id: 'nordic_vaelor',
    name: 'Frozen Fjords of Vaelor',
    badge: 'Skyrim × Borders',
    landform: 'fjordland',
    climateId: 'frozen_nordic',
    style: 'skyrim',
    scope: 'political',
    mode: 'hybrid',
    seed: 84219,
    connectSettlements: true,
    prompt: `Title: Northern Marches of Vaelor
A frozen Nordic fjordland of snow-capped mountains and deep pine valleys.
In the west lies the Iron Crown of Vaelor with its fortress capital Coldspire, locked in war against the Sunlit Republic of Aurelia in the south across the Ashen Sea.
In the east the Ashborn Clans hold the mountain citadel of Highwatch along the Dragonspine Peaks.
In the far north the Frostmarch Compact guards the port of Saltmere, allied with Iron Crown of Vaelor.
Trade roads connect Saltmere through Whisperwood Pass to Highwatch and Coldspire.`,
  },
  {
    id: 'uncharted_wilds',
    name: 'Uncharted Alpine Frontier (Zero Factions)',
    badge: 'Physical Terrain Only',
    landform: 'continent',
    climateId: 'temperate',
    style: 'skyrim',
    scope: 'physical',
    mode: 'terrain',
    seed: 51204,
    connectSettlements: false,
    prompt: `Title: The Uncharted Frontier
Pure physical terrain only, no factions and no borders.
A rugged temperate continent with the Ironback Mountains running through the north, the Whispering Woods in the central basin, and the Sapphire Bay cutting into the southern coast.`,
  },
  {
    id: 'mare_solis',
    name: 'Mare Solis (Illuminated Parchment)',
    badge: 'Parchment Atlas',
    landform: 'inland_sea',
    climateId: 'mediterranean',
    style: 'parchment',
    scope: 'political',
    mode: 'hybrid',
    seed: 314159,
    connectSettlements: true,
    prompt: `Title: Mare Solis
A Mediterranean world ringing the central inland sea of Mare Solis.
In the north rules the Valerian Empire from its capital Valerion, rivals of the Qadiri Sultanate across the southern desert.
In the west the Maritime Republic of Cyrene holds Cyrene Harbor.
In the east the Highland Kingdom of Thracia guards the Redstone Sierra, allied with Valerian Empire.
Sea lanes connect Cyrene Harbor to Valerion.`,
  },
  {
    id: 'shattered_archipelago',
    name: 'Corsair Archipelago (Grand Strategy)',
    badge: 'Age of Civilizations',
    landform: 'archipelago',
    climateId: 'tropical_lush',
    style: 'political',
    scope: 'political',
    mode: 'political',
    seed: 50291,
    connectSettlements: true,
    prompt: `Title: The Shattered Isles
A lush archipelago of volcanic islands and narrow straits.
In the northwest the Crown Admiralty commands the fortress port of Ironhaven, locked in war against the Corsair Compact of the central islands.
In the southeast the Merchant League of Solis holds Port Aurelia.
Sea lanes connect Ironhaven and Port Aurelia.`,
  },
  {
    id: 'allsim_demo',
    name: 'AllSim Live World (The Tagus Reach)',
    badge: 'AllSim Adapter',
    landform: 'river_delta',
    climateId: 'temperate',
    style: 'warroom',
    scope: 'political',
    mode: 'fog',
    seed: 40412,
    isAllSimDemo: true,
    prompt: 'Direct ingestion of an AllSim Run state (geography.json, settlements.json, factions.json, clock.json, and places_known.json Fog of War). Zero invented entities.',
  },
  {
    id: 'salt_chain', name: 'The Salt Chain', badge: 'Pirate islands',
    seed: 3871, landform: 'archipelago', climateId: 'tropical_lush', scope: 'physical', style: 'parchment',
    prompt: JSON.stringify({
      title: 'The Salt Chain',
      islands: [
        { name: 'Sable Cay', anchor: { x: 0.23, y: 0.33 }, radius: 0.18 },
        { name: 'The Lantern', anchor: { x: 0.51, y: 0.44 }, radius: 0.09 },
        { name: 'Red Mangrove', anchor: { x: 0.75, y: 0.67 }, radius: 0.21 },
        { anchor: { x: 0.67, y: 0.22 }, radius: 0.13 },
        { anchor: { x: 0.38, y: 0.70 }, radius: 0.11 },
        { anchor: { x: 0.84, y: 0.38 }, radius: 0.065 },
        { anchor: { x: 0.23, y: 0.62 }, radius: 0.045 },
      ],
      settlements: [
        { id: 'hook', name: 'Hook Quay', kind: 'port', anchor: { x: 0.32, y: 0.39 }, lore: 'The tide exposes a wreck below the customs house.' },
        { id: 'red', name: 'Redwater', kind: 'port', anchor: { x: 0.65, y: 0.58 } },
      ],
      explicitRoutes: [{ fromId: 'hook', toId: 'red', kind: 'sea' }],
    }, null, 2),
  },
  {
    id: 'last_bell', name: 'The Last Bell', badge: 'Mystery · Black fog',
    seed: 1918, landform: 'plains_heartland', climateId: 'misty_highland', scope: 'physical', style: 'warroom',
    prompt: JSON.stringify({
      title: 'The Last Bell', visitedOnly: true, playerLocationId: 'inn',
      settlements: [
        { id: 'inn', name: 'The Lamplighter', kind: 'inn', direction: 'central', lore: 'A guest signed the ledger three days after her funeral.' },
        { id: 'mill', name: 'Hollow Mill', kind: 'mill', direction: 'east', lore: 'A bell rope trails into the water.' },
        { id: 'abbey', name: 'Silent Abbey', kind: 'abbey', direction: 'northwest', lore: 'The bell tower has been empty since midsummer.' },
      ],
    }, null, 2),
  },
  {
    id: 'ash_crown', name: 'Crown of Ash', badge: 'Medieval · Lore',
    seed: 933, landform: 'plains_heartland', climateId: 'temperate', scope: 'political', style: 'parchment',
    prompt: JSON.stringify({
      title: 'Crown of Ash', architecture: 'medieval', connectSettlements: true,
      realms: [{ id: 'vale', name: 'The Ember Vale', lore: 'The crown passes to the keeper of the last hearth.' }],
      settlements: [
        { id: 'hearth', name: 'Hearthwick', realmId: 'vale', kind: 'capital', direction: 'central',
          lore: 'After the river changed course, the old quays became a market.',
          districts: [
            { name: 'Dry Docks', type: 'market', lore: 'Guilds trade beneath the ribs of stranded ships.' },
            { name: 'Kiln Hill', type: 'ward', lore: 'Blue tiles mark the houses of the oathkeepers.' },
            { name: 'Warden’s Seat', type: 'keep', lore: 'Its gate opens only at noon.' },
          ] },
        { id: 'port', name: 'Brinewatch', realmId: 'vale', kind: 'port', direction: 'west' },
        { id: 'ridge', name: 'Stonefold', realmId: 'vale', kind: 'fortress', direction: 'northeast' },
      ],
    }, null, 2),
  },
  {
    id: 'morro', name: 'Morro do Sol', badge: 'Favela · Hillside',
    seed: 218, reliefProfile: 'lowland', landform: 'continent', climateId: 'tropical_lush', scope: 'physical', style: 'skyrim',
    prompt: JSON.stringify({
      title: 'Morro do Sol', architecture: 'favela',
      settlements: [{ id: 'morro', name: 'Morro do Sol', kind: 'city', mountain: true,
        lore: 'Stairways painted by local artists connect the terraces.',
        districts: [{ name: 'Praça da Feira', type: 'square' }, { name: 'Mirante', type: 'lookout' }, { name: 'Rua das Cores', type: 'street' }] }],
    }, null, 2),
  },
];

// Realistic AllSim Run fixture matching AllSim/www/js/run/template.js schema
function createSampleAllSimRun() {
  return {
    meta: {
      id: 'run_alfama_1894',
      name: 'Lisbon & The Tagus, 1894',
      seed: 40412,
      playerPrompt: 'A dockside clerk in a temperate 1894 Atlantic river delta kingdom around Alfama Harbor.',
      ui: { userActorId: 'actor_player' },
    },
    overview: {
      title: 'The Tagus Reach',
      era: 'Late 19th Century Maritime Kingdom',
      technologyLevel: 'Steamships, telegraph, cobblestone railways',
      tone: 'Gritty maritime realism',
    },
    clock: {
      minute: 1020,
      calendar: { era: 'AD', startYear: 1894, startMinuteOfDay: 480, hoursPerDay: 24, season: 'Autumn' },
    },
    geography: {
      climate: 'Temperate Atlantic river delta with coastal mist and pine hills',
      regions: [
        { id: 'reg_north', name: 'North Bank Hills', description: 'Terraced stone hills overlooking the river mouth.' },
        { id: 'reg_south', name: 'South Shore Marshes', description: 'Salt pans, shipyards, and cork forests.' },
        { id: 'reg_highland', name: 'Sintra Ridge', description: 'Misty forested mountain spine guarding the western approaches.' },
      ],
      locations: {
        loc_alfama: {
          name: 'Alfama Harbor',
          type: 'settlement',
          parentId: null,
          detail: 'full',
          description: 'Steep terraced port district smelling of brine, coal smoke, and roasted chestnuts.',
          tags: ['outdoors', 'coastal'],
          connections: [
            { to: 'loc_baixa', travelMinutes: 25, mode: 'walk' },
            { to: 'loc_almada', travelMinutes: 45, mode: 'ferry' },
            { to: 'loc_belem', travelMinutes: 75, mode: 'road' },
            { to: 'loc_sintra', travelMinutes: 210, mode: 'road' },
          ],
        },
        loc_baixa: {
          name: 'Baixa Exchange',
          type: 'district',
          parentId: 'loc_alfama',
          detail: 'full',
          description: 'Grand mercantile square where shipping contracts and rumors trade hands.',
          connections: [
            { to: 'loc_alfama', travelMinutes: 25, mode: 'walk' },
            { to: 'loc_belem', travelMinutes: 55, mode: 'road' },
          ],
        },
        loc_belem: {
          name: 'Fort Belem',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Limestone coastal fortress guarding the river mouth against contraband.',
          tags: ['outdoors', 'fortress'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 75, mode: 'road' },
            { to: 'loc_baixa', travelMinutes: 55, mode: 'road' },
            { to: 'loc_cascais', travelMinutes: 130, mode: 'road' },
          ],
        },
        loc_almada: {
          name: 'Almada Shipyards',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Smoky southern docks of riveters, ferrymen, and discreet warehouses.',
          tags: ['outdoors', 'coastal'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 45, mode: 'ferry' },
            { to: 'loc_setubal', travelMinutes: 260, mode: 'road' },
          ],
        },
        loc_sintra: {
          name: 'Sintra Citadel',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Cloud-wrapped granite palace and mountain estates above dense pine ridges.',
          tags: ['outdoors', 'mountain'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 210, mode: 'road' },
            { to: 'loc_cascais', travelMinutes: 140, mode: 'road' },
            { to: 'loc_mafra', travelMinutes: 240, mode: 'road' },
          ],
        },
        loc_cascais: {
          name: 'Cascais Cove',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Wind-beaten fishing town and western cliffside anchorage.',
          connections: [
            { to: 'loc_belem', travelMinutes: 130, mode: 'road' },
            { to: 'loc_sintra', travelMinutes: 140, mode: 'road' },
          ],
        },
        loc_setubal: {
          name: 'Setubal Saltworks',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Sun-bleached southern harbor exporting salt, wine, and canned sardines.',
          connections: [
            { to: 'loc_almada', travelMinutes: 260, mode: 'road' },
          ],
        },
        loc_mafra: {
          name: 'Mafra Abbey',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Northern monastic fortress controlling inland grain roads.',
          connections: [
            { to: 'loc_sintra', travelMinutes: 240, mode: 'road' },
          ],
        },
      },
    },
    factions: {
      fac_crown: {
        name: 'Crown Customs Directorate',
        type: 'government',
        publicGoals: ['Enforce maritime tariffs', 'Secure Fort Belem and royal palaces'],
        relations: { fac_printers: 'rival', fac_ferrymen: 'war', fac_abbey: 'ally' },
      },
      fac_printers: {
        name: 'Republican Press Guild',
        type: 'guild',
        publicGoals: ['Publish uncensored broadsheets', 'Win urban dockside councils'],
        relations: { fac_crown: 'rival', fac_ferrymen: 'ally', fac_abbey: 'neutral' },
      },
      fac_ferrymen: {
        name: 'South Bank Ferrymen Syndicate',
        type: 'syndicate',
        publicGoals: ['Control night river crossings', 'Break Crown customs monopoly'],
        relations: { fac_crown: 'war', fac_printers: 'ally', fac_abbey: 'rival' },
      },
      fac_abbey: {
        name: 'Order of Mafra',
        type: 'religious',
        publicGoals: ['Preserve inland estates', 'Stabilize northern grain supply'],
        relations: { fac_crown: 'ally', fac_printers: 'neutral', fac_ferrymen: 'rival' },
      },
    },
    settlements: {
      set_alfama: { name: 'Alfama Harbor', locationId: 'loc_alfama', population: 68000, factionsPresent: ['fac_printers', 'fac_crown'], ambient: { prosperity: 62, unrest: 48, food: 70, safety: 52 } },
      set_belem: { name: 'Fort Belem', locationId: 'loc_belem', population: 19000, factionsPresent: ['fac_crown'], ambient: { prosperity: 74, unrest: 18, food: 80, safety: 84 } },
      set_almada: { name: 'Almada Shipyards', locationId: 'loc_almada', population: 31000, factionsPresent: ['fac_ferrymen'], ambient: { prosperity: 54, unrest: 56, food: 60, safety: 42 } },
      set_sintra: { name: 'Sintra Citadel', locationId: 'loc_sintra', population: 14000, factionsPresent: ['fac_crown'], ambient: { prosperity: 82, unrest: 14, food: 78, safety: 86 } },
      set_cascais: { name: 'Cascais Cove', locationId: 'loc_cascais', population: 8500, factionsPresent: ['fac_printers'], ambient: { prosperity: 48, unrest: 25, food: 66, safety: 68 } },
      set_setubal: { name: 'Setubal Saltworks', locationId: 'loc_setubal', population: 24000, factionsPresent: ['fac_ferrymen'], ambient: { prosperity: 58, unrest: 34, food: 64, safety: 55 } },
      set_mafra: { name: 'Mafra Abbey', locationId: 'loc_mafra', population: 11000, factionsPresent: ['fac_abbey'], ambient: { prosperity: 66, unrest: 12, food: 84, safety: 82 } },
    },
    characters: {
      actor_player: { name: 'Tomás Vieira', locationId: 'loc_alfama', alive: true, conscious: true },
    },
    places: {
      actor_player: {
        visited: ['loc_alfama', 'loc_baixa', 'loc_almada'],
        known: ['loc_alfama', 'loc_baixa', 'loc_almada', 'loc_belem', 'loc_sintra'],
      },
    },
  };
}



// ======== src/core/terrain.js ========
// High-Resolution (512x512) Procedural Geological, Hydrological & Climatic Terrain Engine.
// Produces crisp craggy tectonic ridges, eroded valleys, dendritic rivers, karst cultivation peaks,
// sharp coastal shelves, signed shoreline distance fields, and multi-angle ambient occlusion.

const BIOMES = {
  DEEP_OCEAN: 0,
  SHALLOW_WATER: 1,
  ICE_SEA: 2,
  BEACH: 3,
  MARSH: 4,
  GRASSLAND: 5,
  TEMPERATE_FOREST: 6,
  TAIGA: 7,
  TUNDRA: 8,
  DESERT: 9,
  JUNGLE: 10,
  HIGHLAND: 11,
  ALPINE_ROCK: 12,
  SNOW_PEAK: 13,
  VOLCANIC_ASH: 14,
};

const BIOME_NAMES = [
  'Deep Sea', 'Coastal Shallows', 'Drift Ice', 'Coastline', 'Marshlands',
  'Plains & Steppe', 'Temperate Woods', 'Boreal Pine Forest', 'Frozen Tundra',
  'Arid Desert', 'Lush Canopy', 'Highlands', 'Alpine Crags', 'Glacial Peaks', 'Volcanic Wastes',
];

function computeDistanceField(mask, w, h) {
  const INF = 1e6;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = mask[i] ? 0 : INF;
  const D1 = 1.0;
  const D2 = 1.41421356;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[row + x - 1] + D1);
      if (y > 0) {
        const prev = (y - 1) * w;
        d = Math.min(d, dist[prev + x] + D1);
        if (x > 0) d = Math.min(d, dist[prev + x - 1] + D2);
        if (x < w - 1) d = Math.min(d, dist[prev + x + 1] + D2);
      }
      dist[row + x] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x < w - 1) d = Math.min(d, dist[row + x + 1] + D1);
      if (y < h - 1) {
        const next = (y + 1) * w;
        d = Math.min(d, dist[next + x] + D1);
        if (x > 0) d = Math.min(d, dist[next + x - 1] + D2);
        if (x < w - 1) d = Math.min(d, dist[next + x + 1] + D2);
      }
      dist[row + x] = d;
    }
  }
  return dist;
}

function archetypeHeight(landform, nx, ny, noiseA, noiseB) {
  // Multi-scale tectonic domain warp breaks circular/elliptical symmetry into realistic peninsulas, capes & bays!
  const wx = nx + noiseA.fbm(nx * 1.85 + 1.3, ny * 1.85 - 0.9, 3) * 0.28 + noiseB.noise(nx * 4.4 - 2.1, ny * 4.4 + 1.7) * 0.085;
  const wy = ny + noiseB.fbm(nx * 1.85 - 2.4, ny * 1.85 + 1.6, 3) * 0.26 + noiseA.noise(nx * 4.4 + 3.2, ny * 4.4 - 1.4) * 0.085;
  // Fine coastal indentation fractures straight shores into natural coves & headlands
  const coastFracture = (noiseA.fbm(nx * 5.8 + 4.1, ny * 5.8 - 2.7, 3) * 0.085) + (noiseB.noise(nx * 11.5, ny * 11.5) * 0.032);

  const r = Math.hypot(nx * 1.04, ny * 1.12);
  const edgeFalloff = 1 - smoothstep(0.56, 0.92, Math.max(Math.abs(nx) * 0.96, Math.abs(ny) * 1.08) * 0.56 + r * 0.50);

  switch (landform) {
    case 'karst_peaks': {
      // Authentic Chinese shanshui / cultivation landmass: fractured coastline, deep coves & tiered mountain chains!
      const core = Math.exp(-(((wx + 0.06) / 0.60) ** 2 + ((wy + 0.04) / 0.52) ** 2)) * 0.98;
      const seBay = Math.exp(-(((wx - 0.52) / 0.29) ** 2 + ((wy - 0.42) / 0.29) ** 2)) * 0.60;
      const nwGulf = Math.exp(-(((wx + 0.58) / 0.22) ** 2 + ((wy + 0.36) / 0.22) ** 2)) * 0.36;
      const isle = Math.exp(-(((wx - 0.56) / 0.14) ** 2 + ((wy - 0.48) / 0.14) ** 2)) * 0.66;
      const karst = noiseB.ridged(nx * 4.6 + 1.2, ny * 4.6 - 2.1, 5);
      const gorges = Math.max(0, noiseA.ridged(nx * 2.8 - 3.4, ny * 2.8 + 1.5, 3) - 0.58) * 0.36;
      return (Math.max(core - seBay - nwGulf, isle) + karst * 0.24 - gorges + coastFracture) * edgeFalloff;
    }
    case 'twin_continents': {
      const left = Math.exp(-(((wx + 0.43) / 0.27) ** 2 + ((wy + 0.04) / 0.47) ** 2));
      const right = Math.exp(-(((wx - 0.43) / 0.27) ** 2 + ((wy - 0.05) / 0.47) ** 2));
      const straitCut = Math.exp(-((wx / 0.16) ** 2)) * 0.54;
      const midIsle = Math.exp(-(((wx - 0.02) / 0.09) ** 2 + ((wy + 0.26) / 0.09) ** 2)) * 0.54;
      return (Math.max(Math.max(left, right) * 0.95 - straitCut, midIsle) + coastFracture) * edgeFalloff;
    }
    case 'inland_sea': {
      // Realistic Mediterranean basin: asymmetric northern & southern continental peninsulas, deep gulfs, central isle & western strait!
      const northRim = Math.exp(-(((wx + 0.04) / 0.66) ** 2 + ((wy + 0.44) / 0.24) ** 2)) * 0.98;
      const southRim = Math.exp(-(((wx - 0.06) / 0.62) ** 2 + ((wy - 0.48) / 0.23) ** 2)) * 0.94;
      const eastRim  = Math.exp(-(((wx - 0.50) / 0.26) ** 2 + ((wy - 0.02) / 0.52) ** 2)) * 0.96;
      const westRim  = Math.exp(-(((wx + 0.52) / 0.24) ** 2 + ((wy + 0.06) / 0.44) ** 2)) * 0.92;
      const innerSea = Math.exp(-(((wx + 0.02) / 0.35) ** 2 + ((wy - 0.02) / 0.24) ** 2)) * 0.88;
      const westStrait = Math.exp(-(((wx + 0.56) / 0.22) ** 2 + ((wy - 0.14) / 0.10) ** 2)) * 0.58;
      const northGulf = Math.exp(-(((wx - 0.36) / 0.18) ** 2 + ((wy + 0.56) / 0.16) ** 2)) * 0.44;
      const southGulf = Math.exp(-(((wx + 0.36) / 0.20) ** 2 + ((wy - 0.56) / 0.16) ** 2)) * 0.46;
      const medIsle = Math.exp(-(((wx - 0.14) / 0.10) ** 2 + ((wy - 0.01) / 0.07) ** 2)) * 0.56;
      const land = Math.max(northRim, southRim, eastRim, westRim) - innerSea - westStrait - northGulf - southGulf;
      return (Math.max(land, medIsle) + coastFracture * 1.12) * edgeFalloff;
    }
    case 'archipelago': {
      const cells = noiseA.worley(wx * 2.5 + 3.1, wy * 2.5 + 1.9);
      const islands = clamp(1 - cells.f1 * 1.46, 0, 1);
      const chain = Math.exp(-(((wy - Math.sin(wx * 2.4) * 0.24) / 0.36) ** 2)) * 0.44;
      return (islands * 0.78 + chain + coastFracture * 0.7) * edgeFalloff;
    }
    case 'fjordland': {
      const mainLand = Math.exp(-(((wx + 0.02) / 0.62) ** 2 + ((wy + 0.08) / 0.50) ** 2)) * 0.96;
      const southIsle = Math.exp(-(((wx - 0.22) / 0.30) ** 2 + ((wy - 0.46) / 0.20) ** 2)) * 0.68;
      const fjordCarve = Math.max(0, noiseB.ridged(nx * 4.8 + 2.0, ny * 4.0 - 1.5, 4) - 0.38) * 0.68;
      const seaBay = Math.exp(-(((wx + 0.06) / 0.26) ** 2 + ((wy - 0.36) / 0.24) ** 2)) * 0.46;
      return (Math.max(mainLand, southIsle) - fjordCarve * smoothstep(0.20, 0.70, r) - seaBay + coastFracture) * edgeFalloff;
    }
    case 'mountain_basin': {
      const basin = Math.exp(-(((wx / 0.66) ** 2) + ((wy / 0.56) ** 2))) * 0.98;
      const rimLift = Math.exp(-(((Math.hypot(wx, wy) - 0.48) / 0.16) ** 2)) * 0.30;
      return (basin + rimLift + coastFracture) * edgeFalloff;
    }
    case 'river_delta': {
      const westMass = Math.exp(-(((wx + 0.12) / 0.58) ** 2 + ((wy + 0.04) / 0.54) ** 2)) * 0.95;
      const eastBay = Math.exp(-(((wx - 0.54) / 0.32) ** 2 + ((wy - 0.16) / 0.38) ** 2)) * 0.62;
      const deltaBar = Math.exp(-(((wx - 0.44) / 0.11) ** 2 + ((wy - 0.22) / 0.09) ** 2)) * 0.56;
      return (Math.max(westMass - eastBay, deltaBar) + coastFracture) * edgeFalloff;
    }
    case 'plains_heartland': {
      // Realistic fractured European/continental landmass: asymmetric peninsulas, deep sheltered gulfs, headlands & offshore isles!
      const core = Math.exp(-(((wx + 0.08) / 0.56) ** 2 + ((wy + 0.04) / 0.48) ** 2)) * 0.94;
      const eastPeninsula = Math.exp(-(((wx - 0.44) / 0.24) ** 2 + ((wy + 0.18) / 0.22) ** 2)) * 0.84;
      const southWestPen = Math.exp(-(((wx + 0.44) / 0.20) ** 2 + ((wy - 0.34) / 0.22) ** 2)) * 0.74;
      const deepSouthGulf = Math.exp(-(((wx - 0.08) / 0.22) ** 2 + ((wy - 0.40) / 0.22) ** 2)) * 0.64;
      const westSound = Math.exp(-(((wx + 0.50) / 0.20) ** 2 + ((wy + 0.08) / 0.14) ** 2)) * 0.52;
      const northFirth = Math.exp(-(((wx - 0.18) / 0.15) ** 2 + ((wy + 0.48) / 0.16) ** 2)) * 0.48;
      const outerIsle1 = Math.exp(-(((wx - 0.58) / 0.11) ** 2 + ((wy - 0.34) / 0.10) ** 2)) * 0.68;
      const outerIsle2 = Math.exp(-(((wx + 0.56) / 0.09) ** 2 + ((wy + 0.42) / 0.09) ** 2)) * 0.62;
      const northHills = Math.exp(-(((wy + 0.42) / 0.18) ** 2 + ((wx + 0.10) / 0.46) ** 2)) * 0.16;
      const body = Math.max(core, eastPeninsula, southWestPen) - deepSouthGulf - westSound - northFirth + northHills;
      return (Math.max(body, outerIsle1, outerIsle2) + coastFracture * 1.15) * edgeFalloff;
    }
    case 'peninsula': {
      const spine = Math.exp(-(((wx - wy * 0.35) / 0.32) ** 2 + ((wy + 0.06) / 0.62) ** 2)) * 0.96;
      const eastIsle = Math.exp(-(((wx - 0.52) / 0.18) ** 2 + ((wy - 0.22) / 0.20) ** 2)) * 0.68;
      return (Math.max(spine, eastIsle) + coastFracture) * edgeFalloff;
    }
    case 'pangaea': {
      const body = Math.exp(-(((wx / 0.64) ** 2) + ((wy / 0.54) ** 2))) * 1.00;
      const eastGulf = Math.exp(-(((wx - 0.46) / 0.22) ** 2 + ((wy - 0.14) / 0.20) ** 2)) * 0.55;
      return (body - eastGulf + coastFracture * 1.1) * edgeFalloff;
    }
    case 'continent':
    case 'continental':
    default: {
      const main = Math.exp(-(((wx + 0.10) / 0.54) ** 2 + ((wy - 0.02) / 0.46) ** 2)) * 0.96;
      const flank = Math.exp(-(((wx - 0.46) / 0.24) ** 2 + ((wy + 0.22) / 0.24) ** 2)) * 0.78;
      const gulf = Math.exp(-(((wx - 0.08) / 0.22) ** 2 + ((wy - 0.42) / 0.22) ** 2)) * 0.56;
      const westBay = Math.exp(-(((wx + 0.48) / 0.18) ** 2 + ((wy - 0.26) / 0.16) ** 2)) * 0.42;
      const isle = Math.exp(-(((wx - 0.52) / 0.10) ** 2 + ((wy - 0.36) / 0.10) ** 2)) * 0.64;
      return (Math.max(Math.max(main, flank) - gulf - westBay, isle) + coastFracture * 1.1) * edgeFalloff;
    }
  }
}

// Best-candidate sampling keeps open channels between the main islands.
// Authored anchors and radii override the procedural layout.
function planIslands(bp) {
  const sources = bp.islands || [];
  const count = sources.length || bp.islandCount;
  if (count == null) return [];
  if (!Number.isInteger(count) || count < 1 || count > 32) throw new RangeError('Choose 1–32 islands.');
  const random = createRng(bp.seed ^ 0x7f45a);
  const plan = [];
  for (let i = 0; i < count; i++) {
    const source = sources[i] || {};
    let anchor = source.anchor;
    if (!anchor) {
      let best = -1;
      for (let j = 0; j < 72; j++) {
        const x = random.range(0.10, 0.90), y = random.range(0.10, 0.90);
        const gap = Math.min(1.9 * Math.min(x, y, 1 - x, 1 - y),
          ...plan.map(p => Math.hypot(x - p.x, y - p.y)));
        if (gap > best) { anchor = { x, y }; best = gap; }
      }
    }
    const { x, y } = anchor;
    if (![x, y].every(v => Number.isFinite(v) && v > 0 && v < 1)) throw new RangeError('Island anchors must be inside the map.');
    plan.push({ x, y, name: source.name, radius: source.radius, phase: random.range(0, Math.PI * 2) });
  }
  for (const p of plan) {
    const gap = Math.min(...plan.filter(q => q !== p).map(q => Math.hypot(p.x - q.x, p.y - q.y)));
    p.radius ??= Math.min(p.x, p.y, 1-p.x, 1-p.y, gap * 0.49) * random.range(0.68, 0.96);
    if (!(p.radius > 0 && p.radius <= 0.5)) throw new RangeError('Island radius must be positive and at most 0.5.');
  }
  return plan;
}

function islandHeight(plan, u, v, sea, relief, detail) {
  let height = sea - 0.39;
  for (const p of plan) {
    const dx = (u - p.x) / p.radius, dy = (v - p.y) / p.radius;
    const d = Math.hypot(dx, dy);
    if (d > 1.65) continue;
    const a = Math.atan2(dy, dx);
    const coast = clamp(0.79 + 0.13 * Math.sin(2*a + p.phase) + 0.085 * Math.sin(5*a - p.phase)
      + 0.06 * Math.sin(9*a + p.phase) + 0.13 * detail, 0.42, 1);
    // Keep the coastline independent of inland peaks and climate.
    const slope = d < coast ? clamp(0.12 + relief * 0.54, 0.12, 0.64) : 0.42;
    height = Math.max(height, sea + (coast - d) * slope);
  }
  return height;
}

function generateTerrain(blueprint, { size = 512 } = {}) {
  const w = size;
  const h = size;
  const n = w * h;
  const landform = blueprint.landform || blueprint.archetype || 'continent';
  const reliefProfile = blueprint.reliefProfile
    || (landform === 'karst_peaks' || landform === 'fjordland' || landform === 'mountain_basin' ? 'mountainous'
      : landform === 'plains_heartland' || landform === 'river_delta' ? 'lowland' : 'balanced');
  const rng = createRng(blueprint.seed ^ 0x51a7c3);
  const continentNoise = createNoise2D(blueprint.seed ^ 0x102938);
  const ridgeNoise = createNoise2D(blueprint.seed ^ 0x445566);
  const detailNoise = createNoise2D(blueprint.seed ^ 0x998877);
  const climateNoise = createNoise2D(blueprint.seed ^ 0x773311);

  const elevation = new Float32Array(n);
  const moisture = new Float32Array(n);
  const temperature = new Float32Array(n);
  const riverFlux = new Float32Array(n);
  const vegetation = new Float32Array(n);
  const biome = new Uint8Array(n);
  const landMask = new Uint8Array(n);

  const seaLevel = blueprint.climate?.seaLevel ?? 0.43;
  const ruggedness = blueprint.climate?.ruggedness ?? 1.0;
  const tempBias = blueprint.climate?.temperatureBias ?? 0;
  const moistBias = blueprint.climate?.moistureBias ?? 0;
  const volcanism = blueprint.climate?.volcanism ?? 0;
  const features = blueprint.terrainFeatures || [];
  const realms = blueprint.realms || [];

  const islands = landform === 'archipelago' ? planIslands(blueprint) : [];
  const ridgeAngle = rng.range(0, Math.PI);
  const cosA = Math.cos(ridgeAngle);
  const sinA = Math.sin(ridgeAngle);

  // 1. Multi-Scale High-Definition Tectonic Elevation Field (respects lowland / balanced / mountainous relief!)
  for (let y = 0; y < h; y++) {
    const uvY = y / (h - 1);
    const ny = uvY * 2 - 1;
    for (let x = 0; x < w; x++) {
      const uvX = x / (w - 1);
      const nx = uvX * 2 - 1;
      const idx = y * w + x;

      const macro = archetypeHeight(landform, nx, ny, continentNoise, ridgeNoise);
      const warp = continentNoise.warpedFbm(nx * 2.4, ny * 2.4, 0.82, 3);
      const fine = detailNoise.fbm(nx * 9.5, ny * 9.5, 3);
      const crags = detailNoise.ridged(nx * 16.0, ny * 16.0, 2);

      let elev = macro * 0.78 + (warp * 0.48 + 0.27) * 0.56 + fine * (reliefProfile === 'lowland' ? 0.06 : 0.11);

      // Apply explicit directional features from user's instructions
      for (const f of features) {
        if (!f.anchor) continue;
        const dx = uvX - f.anchor.x;
        const dy = uvY - f.anchor.y;
        const d2 = dx * dx + dy * dy;
        const rad = f.radius || 0.19;
        if (d2 > rad * rad * 4.5) continue;
        const falloff = Math.exp(-d2 / (rad * rad * 0.85));
        const str = f.strength ?? 0.85;

        if (f.kind === 'sea' || f.kind === 'bay') {
          const bayWarp = 0.65 + (continentNoise.noise(nx * 3.8 + 2.1, ny * 3.8 - 1.7) * 0.5 + 0.5) * 0.70;
          const cutScale = landform === 'inland_sea' && Math.hypot(f.anchor.x - 0.5, f.anchor.y - 0.5) < 0.12 ? 0.16 : 0.42;
          elev -= falloff * cutScale * bayWarp * str;
        } else if (f.kind === 'fjord') {
          const cut = ridgeNoise.ridged(nx * 7.0, ny * 6.0, 2);
          elev += falloff * (0.10 - cut * 0.28) * str;
        } else if (f.kind === 'mountain_range') {
          const rVal = ridgeNoise.ridged(nx * 4.2 + 4.1, ny * 4.2 - 2.3, 4);
          elev += falloff * (0.16 + rVal * 0.44) * str;
        } else if (f.kind === 'volcano') {
          const caldera = Math.exp(-d2 / (rad * rad * 0.10));
          const rVal = ridgeNoise.ridged(nx * 5.0, ny * 5.0, 3);
          elev += falloff * (0.20 + rVal * 0.36) * str + caldera * 0.22;
        } else if (f.kind === 'island') {
          elev += falloff * 0.34 * str;
        } else if (f.kind === 'forest' || f.kind === 'desert' || f.kind === 'valley') {
          elev += falloff * 0.05 * str;
        }
      }

      // Gently ensure dry land beneath explicitly anchored territories (NEVER pile an artificial peak onto dry plains!)
      for (const r of realms) {
        if (!r.anchor) continue;
        const dx = uvX - r.anchor.x;
        const dy = uvY - r.anchor.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.06) continue;
        if (elev < seaLevel + 0.08) {
          elev += Math.exp(-d2 / 0.015) * (seaLevel + 0.09 - elev);
        }
      }

      // Sculpt tectonic mountain chains scaled faithfully to reliefProfile (never burying fertile plains in Alps!)
      if (elev > seaLevel - 0.05) {
        const rx = nx * cosA - ny * sinA;
        const ry = nx * sinA + ny * cosA;
        const primarySpine = ridgeNoise.ridged(rx * 3.1, ry * 3.8, 4);
        const secondaryRidges = ridgeNoise.ridged(nx * 7.2 + 11.2, ny * 7.2 - 4.7, 3);
        const landWeight = smoothstep(seaLevel - 0.01, seaLevel + 0.15, elev);
        const rawBelt = continentNoise.fbm(nx * 1.9 - 5.2, ny * 1.9 + 3.8, 2) + 0.52;

        if (landform === 'karst_peaks') {
          const mountainMask = smoothstep(0.22, 0.76, rawBelt);
          const spire = Math.pow(ridgeNoise.ridged(nx * 5.4, ny * 5.4, 4), 1.45);
          elev += landWeight * (primarySpine * 0.32 * mountainMask + spire * 0.34 + crags * 0.10) * ruggedness;
        } else if (reliefProfile === 'lowland') {
          // Broad green river plains & gentle wooded rolling hills — keep the central heartland fertile & open!
          const peripheral = smoothstep(0.32, 0.72, Math.hypot(nx, ny));
          const edgeRange = smoothstep(0.48, 0.86, rawBelt) * (0.28 + 0.72 * peripheral);
          const rollingHills = Math.max(0, fine) * 0.065;
          // Carve a gentle central fertile river basin across lowland continents so cities thrive inland too!
          const centralBasin = Math.exp(-((nx * 1.35) ** 2 + (ny * 1.35) ** 2)) * 0.14;
          elev += landWeight * (primarySpine * 0.20 * edgeRange + secondaryRidges * 0.05 * edgeRange + rollingHills + crags * 0.02 - centralBasin) * ruggedness;
        } else if (reliefProfile === 'balanced') {
          // Distinct scenic mountain spines separated by generous habitable valleys (~30% highland/mountain)
          const mountainMask = smoothstep(0.36, 0.80, rawBelt);
          elev += landWeight * (primarySpine * 0.38 * mountainMask + secondaryRidges * 0.11 * mountainMask + crags * 0.05) * ruggedness;
        } else {
          // Alpine / Mountainous worlds
          const mountainMask = smoothstep(0.20, 0.74, rawBelt);
          elev += landWeight * (primarySpine * 0.44 * mountainMask + secondaryRidges * 0.16 + crags * 0.08) * ruggedness;
        }
      }

      // Clean scenic ocean border frame
      const borderMargin = Math.max(Math.abs(nx), Math.abs(ny) * 1.06);
      if (borderMargin > 0.77) {
        const t = smoothstep(0.77, 0.94, borderMargin);
        elev = lerp(elev, seaLevel * 0.28, t);
      }

      if (islands.length) elev = islandHeight(islands, uvX, uvY, seaLevel, elev, fine);
      elevation[idx] = Math.max(0.02, elev);
    }
  }

  // 2. Balance land/sea proportion cleanly
  let landCount = 0;
  for (let i = 0; i < n; i++) if (elevation[i] > seaLevel) landCount++;
  const landRatio = landCount / n;
  const targetMin = landform === 'archipelago' ? 0.24 : landform === 'plains_heartland' ? 0.44 : 0.34;
  const targetMax = landform === 'pangaea' || landform === 'mountain_basin' || landform === 'karst_peaks' || landform === 'plains_heartland' ? 0.60 : 0.49;
  if (!islands.length && (landRatio < targetMin || landRatio > targetMax)) {
    const sorted = Float32Array.from(elevation).sort();
    const desiredRatio = clamp(landRatio, targetMin + 0.04, targetMax - 0.03);
    const pivot = sorted[Math.floor((1 - desiredRatio) * (n - 1))];
    const shift = seaLevel - pivot;
    for (let i = 0; i < n; i++) elevation[i] = Math.max(0.02, elevation[i] + shift);
  }

  // 2b. Profile-Faithful Elevation Sculpting (Lowlands stay green rolling valleys & scenic wooded ridges — zero polar snow slab!)
  let maxLandElev = seaLevel + 0.05;
  for (let i = 0; i < n; i++) if (elevation[i] > maxLandElev) maxLandElev = elevation[i];
  const landSpan = Math.max(0.08, maxLandElev - seaLevel);
  const peakTop = reliefProfile === 'lowland'
    ? seaLevel + (0.97 - seaLevel) * 0.40
    : reliefProfile === 'balanced'
      ? seaLevel + (0.97 - seaLevel) * 0.88
      : 0.97;
  const exp = landform === 'karst_peaks' ? 1.56 : reliefProfile === 'lowland' ? 1.55 : 1.52;

  for (let i = 0; i < n; i++) {
    const e = elevation[i];
    if (e > seaLevel) {
      const normAlt = clamp((e - seaLevel) / landSpan, 0, 1);
      elevation[i] = seaLevel + Math.pow(normAlt, exp) * (peakTop - seaLevel);
    } else {
      elevation[i] = clamp(e, 0.02, seaLevel);
    }
  }

  // 3. Light Talus Thermal Smoothing (2 crisp passes so ridges remain sharp and craggy!)
  const tempElev = new Float32Array(n);
  const talus = 0.022;
  for (let pass = 0; pass < 2; pass++) {
    tempElev.set(elevation);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const c = tempElev[idx];
        if (c <= seaLevel) continue;
        let maxDiff = 0;
        let sumDiff = 0;
        const nbrs = [idx - 1, idx + 1, idx - w, idx + w];
        for (let k = 0; k < 4; k++) {
          const d = c - tempElev[nbrs[k]];
          if (d > talus) { sumDiff += d - talus; if (d > maxDiff) maxDiff = d; }
        }
        if (sumDiff > 0) {
          const move = Math.min(0.22 * (maxDiff - talus), c - seaLevel);
          elevation[idx] -= move;
          for (let k = 0; k < 4; k++) {
            const d = c - tempElev[nbrs[k]];
            if (d > talus) elevation[nbrs[k]] += move * ((d - talus) / sumDiff);
          }
        }
      }
    }
  }

  for (let i = 0; i < n; i++) landMask[i] = elevation[i] > seaLevel ? 1 : 0;

  // 4. Signed Shoreline Distance Field
  const oceanMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) oceanMask[i] = landMask[i] ? 0 : 1;
  const distToOcean = computeDistanceField(oceanMask, w, h);
  const distToLand = computeDistanceField(landMask, w, h);
  const coastDist = new Float32Array(n);
  const maxShoreRange = w * 0.14;
  for (let i = 0; i < n; i++) {
    coastDist[i] = landMask[i]
      ? 0.5 + 0.5 * clamp(distToOcean[i] / maxShoreRange, 0, 1)
      : 0.5 - 0.5 * clamp(distToLand[i] / maxShoreRange, 0, 1);
  }

  // 5. Barnes Priority-Flood Continuous Hydrology, Meandering Rivers & Flared Coastal Estuaries
  // Eliminates inland pit stalls (disconnected puddles) and 90-degree straight ruler-line grid rivers!
  const hydroElev = new Float32Array(n);
  const pfClosed = new Uint8Array(n);
  const meanderNoise = createNoise2D(blueprint.seed ^ 0x61b2f3);

  // Fast flat binary min-heap for O(N log N) Priority-Flood (~10ms on 512x512)
  const hKeys = new Float32Array(n + 8);
  const hVals = new Int32Array(n + 8);
  let hSize = 0;
  const hPush = (key, val) => {
    let i = hSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hKeys[p] <= key) break;
      hKeys[i] = hKeys[p];
      hVals[i] = hVals[p];
      i = p;
    }
    hKeys[i] = key;
    hVals[i] = val;
  };
  const hPop = () => {
    const top = hVals[0];
    hSize--;
    if (hSize > 0) {
      const lk = hKeys[hSize];
      const lv = hVals[hSize];
      let i = 0;
      const half = hSize >> 1;
      while (i < half) {
        let l = (i << 1) + 1;
        const r = l + 1;
        if (r < hSize && hKeys[r] < hKeys[l]) l = r;
        if (lk <= hKeys[l]) break;
        hKeys[i] = hKeys[l];
        hVals[i] = hVals[l];
        i = l;
      }
      hKeys[i] = lk;
      hVals[i] = lv;
    }
    return top;
  };

  // Seed ocean & outer perimeter cells; perturb flat lowlands gently so rivers carve organic meanders!
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const ny = (y / (h - 1)) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (!landMask[i] || x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        hydroElev[i] = elevation[i];
        pfClosed[i] = 1;
        if (landMask[i] || (x > 0 && x < w - 1 && y > 0 && y < h - 1 && (landMask[i - 1] || landMask[i + 1] || landMask[i - w] || landMask[i + w]))) {
          hPush(hydroElev[i], i);
        }
      } else {
        const nx = (x / (w - 1)) * 2 - 1;
        const alt = (elevation[i] - seaLevel) / Math.max(0.001, 1 - seaLevel);
        const flatWeight = 1 - clamp(alt / 0.32, 0, 1);
        const mBias = meanderNoise.fbm(nx * 4.8 + 2.3, ny * 4.8 - 1.7, 3) * 0.0075 * flatWeight;
        hydroElev[i] = Math.max(seaLevel + 0.0005, elevation[i] + mBias);
      }
    }
  }

  const downIdx = new Int32Array(n).fill(-1);
  const order = new Int32Array(n);
  let orderLen = 0;
  const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
  const DY = [-1, -1, -1, 0, 0, 1, 1, 1];
  const PF_EPS = 0.00004;

  // Priority-Flood: pops strictly lowest-to-highest so `order` is already topologically sorted!
  while (hSize > 0) {
    const cur = hPop();
    const cx = cur % w;
    const cy = (cur / w) | 0;
    const ce = hydroElev[cur];
    if (landMask[cur]) order[orderLen++] = cur;

    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const ni = ny * w + nx;
      if (pfClosed[ni]) continue;
      pfClosed[ni] = 1;
      if (landMask[ni]) {
        // Flow points directly into the strictly lower popped neighbor — guaranteed pit-free to ocean!
        downIdx[ni] = cur;
        if (hydroElev[ni] <= ce) hydroElev[ni] = ce + PF_EPS;
        hPush(hydroElev[ni], ni);
      }
    }
  }

  // Accumulate catchment flow strictly top-down (reverse of Priority-Flood pop order!)
  const flow = new Float32Array(n);
  for (let i = 0; i < n; i++) if (landMask[i]) flow[i] = 1.0;
  for (let k = orderLen - 1; k >= 0; k--) {
    const i = order[k];
    const target = downIdx[i];
    if (target >= 0) flow[target] += flow[i];
  }

  // Extract continuous river trunks & major tributaries, Chaikin-smooth meanders, and rasterize smooth flared estuaries!
  const resScale = (w / 256) * (w / 256);
  const riverThreshold = (landform === 'river_delta' || landform === 'karst_peaks' ? 55 : 88) * resScale;
  const rivers = [];
  const riverClaimed = new Uint8Array(n);

  // Pick upstream headwaters with strong catchment volume that aren't immediately adjacent to ocean
  const headCandidates = [];
  for (let k = orderLen - 1; k >= 0; k--) {
    const i = order[k];
    if (flow[i] >= riverThreshold * 1.15 && distToOcean[i] > w * 0.04) {
      headCandidates.push(i);
    }
  }
  // Sort by highest elevation/distance inland first so we trace full long trunks before shorter tributaries
  headCandidates.sort((a, b) => (distToOcean[b] * 0.6 + elevation[b] * w * 0.8) - (distToOcean[a] * 0.6 + elevation[a] * w * 0.8));

  const smoothChaikin = (pts, passes = 2) => {
    let cur = pts;
    for (let p = 0; p < passes; p++) {
      if (cur.length < 4) break;
      const next = [cur[0]];
      for (let i = 0; i < cur.length - 1; i++) {
        const a = cur[i];
        const b = cur[i + 1];
        next.push({
          x: a.x * 0.75 + b.x * 0.25,
          y: a.y * 0.75 + b.y * 0.25,
          flux: a.flux * 0.75 + b.flux * 0.25,
        });
        next.push({
          x: a.x * 0.25 + b.x * 0.75,
          y: a.y * 0.25 + b.y * 0.75,
          flux: a.flux * 0.25 + b.flux * 0.75,
        });
      }
      next.push(cur[cur.length - 1]);
      cur = next;
    }
    return cur;
  };

  const maxRivers = landform === 'river_delta' ? 20 : 14;
  for (const head of headCandidates) {
    if (rivers.length >= maxRivers) break;
    if (riverClaimed[head]) continue;

    // Require distinct spatial spacing between river headwaters so we don't duplicate parallel creeks
    const hx = (head % w) / (w - 1);
    const hy = Math.floor(head / w) / (h - 1);
    if (rivers.some((rv) => Math.hypot(rv.points[0].x - hx, rv.points[0].y - hy) < 0.075)) continue;

    const rawPts = [];
    let cur = head;
    let guard = 0;
    let hitConfluence = false;
    while (cur >= 0 && landMask[cur] && guard++ < w * 2) {
      const normFlux = clamp(Math.log2(flow[cur] / riverThreshold + 1) / 5.4, 0.08, 1);
      rawPts.push({ x: (cur % w) / (w - 1), y: Math.floor(cur / w) / (h - 1), flux: normFlux });
      if (riverClaimed[cur]) { hitConfluence = true; break; }
      riverClaimed[cur] = 1;
      cur = downIdx[cur];
    }
    // Extend 1 step into ocean mouth so estuaries join the sea cleanly with zero dry gap!
    if (cur >= 0 && !landMask[cur]) {
      const lastFlux = rawPts.length ? rawPts[rawPts.length - 1].flux : 0.4;
      rawPts.push({ x: (cur % w) / (w - 1), y: Math.floor(cur / w) / (h - 1), flux: Math.min(1, lastFlux * 1.15) });
    }
    const minPts = Math.round(14 * (w / 256));
    if (rawPts.length < minPts && !hitConfluence) continue;
    if (rawPts.length < Math.max(8, Math.round(minPts * 0.6))) continue;

    // Sample every 2–3 cells before Chaikin smoothing so 8-direction grid steps become silky continuous curves!
    const strideR = w >= 384 ? 3 : 2;
    const sampled = rawPts.filter((_, idx) => idx === 0 || idx === rawPts.length - 1 || idx % strideR === 0);
    const smoothed = smoothChaikin(sampled, 2);
    rivers.push({ id: `river_${rivers.length + 1}`, points: smoothed });
  }

  // Anti-aliased continuous river & flared estuary rasterization into riverFlux + gentle valley incision!
  const pxScale = w / 256;
  for (const rv of rivers) {
    const pts = rv.points;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const ax = a.x * (w - 1);
      const ay = a.y * (h - 1);
      const bx = b.x * (w - 1);
      const by = b.y * (h - 1);
      const segLen = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(2, Math.ceil(segLen * 1.8));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const fx = ax + (bx - ax) * t;
        const fy = ay + (by - ay) * t;
        const fVal = a.flux + (b.flux - a.flux) * t;
        const ci = clamp(Math.round(fy), 0, h - 1) * w + clamp(Math.round(fx), 0, w - 1);
        // Smooth coastal estuary flare as river approaches the ocean!
        const estuaryBoost = 1.0 + (1.0 - clamp(distToOcean[ci] / (w * 0.028), 0, 1)) * 0.72;
        const rad = (0.46 + Math.sqrt(fVal) * 0.86) * pxScale * estuaryBoost;
        const iRad = Math.ceil(rad + 1.0);
        const cx = Math.round(fx);
        const cy = Math.round(fy);
        for (let oy = -iRad; oy <= iRad; oy++) {
          const py = cy + oy;
          if (py < 1 || py >= h - 1) continue;
          const row = py * w;
          for (let ox = -iRad; ox <= iRad; ox++) {
            const px = cx + ox;
            if (px < 1 || px >= w - 1) continue;
            const i = row + px;
            if (!landMask[i]) continue;
            const d = Math.hypot(px - fx, py - fy);
            if (d > rad + 0.85) continue;
            const falloff = clamp(1.0 - Math.max(0, d - rad * 0.42) / Math.max(0.55, rad * 0.72 + 0.65), 0, 1);
            const val = fVal * falloff * falloff * (3 - 2 * falloff);
            if (val > riverFlux[i]) riverFlux[i] = val;
            const carve = val * 0.018;
            const minLand = seaLevel + 0.0025;
            if (elevation[i] - carve < elevation[i]) {
              elevation[i] = Math.max(minLand, elevation[i] - carve * 0.35);
            }
          }
        }
      }
    }
  }

  // 6. Climate & Detailed Forest/Vegetation Distribution
  // Keep Temperate & Mediterranean climates authentically temperate across northern lowlands (Taiga reserved for alpine/Nordic!)
  const isColdClimate = blueprint.climateId === 'frozen_nordic';
  const taigaCutoff = isColdClimate ? 0.45 : 0.34;
  for (let y = 0; y < h; y++) {
    const uvY = y / (h - 1);
    const ny = uvY * 2 - 1;
    const latTemp = isColdClimate
      ? 0.18 + uvY * 0.56 - Math.pow(Math.abs(ny), 2.4) * 0.20
      : 0.50 + uvY * 0.32 - Math.pow(Math.abs(ny), 2.6) * 0.08;
    for (let x = 0; x < w; x++) {
      const uvX = x / (w - 1);
      const nx = uvX * 2 - 1;
      const idx = y * w + x;
      const e = elevation[idx];
      const alt = Math.max(0, (e - seaLevel) / (1 - seaLevel));

      let t = latTemp + tempBias - alt * 0.72 + climateNoise.fbm(nx * 2.4, ny * 2.4, 3) * 0.14;
      let m = 0.45 + moistBias + (1 - Math.min(1, distToOcean[idx] / (w * 0.24))) * 0.25
        + riverFlux[idx] * 0.36
        + climateNoise.fbm(nx * 3.2 + 14.3, ny * 3.2 - 6.1, 4) * 0.34;

      let volcanicBoost = 0;
      for (const f of features) {
        if (!f.anchor) continue;
        const d2 = (uvX - f.anchor.x) ** 2 + (uvY - f.anchor.y) ** 2;
        const rad = f.radius || 0.22;
        if (d2 > rad * rad * 4) continue;
        const falloff = Math.exp(-d2 / (rad * rad * 0.9));
        if (f.kind === 'desert') { t += falloff * 0.32; m -= falloff * 0.48; }
        else if (f.kind === 'forest') { m += falloff * 0.42; }
        else if (f.kind === 'fjord') { t -= falloff * 0.28; }
        else if (f.kind === 'volcano') { volcanicBoost = Math.max(volcanicBoost, falloff); }
      }

      t = clamp(t, 0, 1);
      m = clamp(m, 0, 1);
      temperature[idx] = t;
      moisture[idx] = m;

      let b = BIOMES.GRASSLAND;
      let veg = 0;
      if (!landMask[idx]) {
        if (t < 0.14 && distToLand[idx] < w * 0.04) b = BIOMES.ICE_SEA;
        else if (e > seaLevel - 0.085) b = BIOMES.SHALLOW_WATER;
        else b = BIOMES.DEEP_OCEAN;
      } else if (volcanicBoost > 0.48 || (volcanism > 0.65 && alt > 0.42)) {
        b = BIOMES.VOLCANIC_ASH;
        veg = 0.04;
      } else if (alt > 0.64 || (alt > 0.46 && t < 0.28)) {
        b = BIOMES.SNOW_PEAK;
        veg = 0;
      } else if (alt > 0.48) {
        b = BIOMES.ALPINE_ROCK;
        veg = 0.06;
      } else if (alt > 0.34) {
        b = BIOMES.HIGHLAND;
        veg = clamp(m * 0.48, 0, 0.55);
      } else if (distToOcean[idx] <= w * 0.01 && alt < 0.05 && t > 0.32) {
        b = BIOMES.BEACH;
        veg = 0.08;
      } else if (t < 0.24) {
        b = BIOMES.TUNDRA;
        veg = clamp(m * 0.26, 0, 0.32);
      } else if (t < taigaCutoff) {
        if (m > 0.40) { b = BIOMES.TAIGA; veg = clamp(0.62 + m * 0.38, 0, 1); }
        else { b = BIOMES.TUNDRA; veg = 0.24; }
      } else if (t > 0.66 && m < 0.36) {
        b = BIOMES.DESERT;
        veg = 0.02;
      } else if (m > 0.72 && alt < 0.10) {
        b = BIOMES.MARSH;
        veg = 0.68;
      } else if (t > 0.60 && m > 0.58) {
        b = BIOMES.JUNGLE;
        veg = clamp(0.78 + m * 0.22, 0, 1);
      } else if (m > 0.46) {
        b = BIOMES.TEMPERATE_FOREST;
        veg = clamp(0.60 + m * 0.40, 0, 1);
      } else {
        b = BIOMES.GRASSLAND;
        veg = clamp(0.18 + m * 0.35, 0, 0.58);
      }

      // Add sharp patchy woodland clusters so forests have authentic organic edges
      if (veg > 0.12) {
        const grovePatch = detailNoise.fbm(nx * 14.0 + 3.7, ny * 14.0 - 2.1, 3) * 0.42;
        veg = clamp(veg + grovePatch, 0, 1);
      }

      biome[idx] = b;
      vegetation[idx] = veg;
    }
  }

  // 7. Multi-Radius Horizon Ambient Occlusion (sculpts crisp gorges, fjords, and mountain foothills!)
  const ao = new Float32Array(n);
  const r1 = Math.max(2, Math.round(w / 128));
  const r2 = Math.max(4, Math.round(w / 56));
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const e = elevation[idx];
      let occ = 0;
      for (let d = 0; d < 8; d++) {
        const s1x = clamp(x + dirs[d][0] * r1, 0, w - 1);
        const s1y = clamp(y + dirs[d][1] * r1, 0, h - 1);
        const s2x = clamp(x + dirs[d][0] * r2, 0, w - 1);
        const s2y = clamp(y + dirs[d][1] * r2, 0, h - 1);
        const d1 = elevation[s1y * w + s1x] - e;
        const d2 = elevation[s2y * w + s2x] - e;
        if (d1 > 0) occ += Math.min(1, d1 * 18) * 0.65;
        if (d2 > 0) occ += Math.min(1, d2 * 10) * 0.35;
      }
      ao[idx] = clamp(1.0 - (occ / 8) * 0.72, 0.26, 1.0);
    }
  }

  // Place ONLY explicitly named geographic features & water bodies from user instructions
  const geographicLabels = islands.filter(p => p.name).map(({ name, x, y }) => ({
    name, x, y, kind: 'island', elevation: elevation[Math.round(y*(h-1))*w + Math.round(x*(w-1))],
  }));
  for (const f of features) {
    if (!f.name || !f.anchor) continue;
    if (f.kind === 'sea' || f.kind === 'bay') continue;
    let bestX = Math.round(f.anchor.x * (w - 1));
    let bestY = Math.round(f.anchor.y * (h - 1));
    let bestScore = -1e9;
    const radPx = Math.round((f.radius || 0.2) * w * 0.75);
    const step = Math.max(2, Math.round(w / 96));
    for (let dy = -radPx; dy <= radPx; dy += step) {
      for (let dx = -radPx; dx <= radPx; dx += step) {
        const sx = clamp(bestX + dx, 8, w - 9);
        const sy = clamp(bestY + dy, 8, h - 9);
        const i = sy * w + sx;
        if (!landMask[i]) continue;
        let score = -Math.hypot(dx, dy) / w * 2.2;
        if (f.kind === 'mountain_range' || f.kind === 'volcano') score += elevation[i] * 3.0;
        else if (f.kind === 'forest') score += vegetation[i] * 2.5 - Math.abs(elevation[i] - seaLevel - 0.14);
        else if (f.kind === 'desert') score += (biome[i] === BIOMES.DESERT ? 2.0 : 0) + temperature[i];
        if (score > bestScore) { bestScore = score; bestX = sx; bestY = sy; }
      }
    }
    geographicLabels.push({
      name: f.name,
      kind: f.kind,
      x: bestX / (w - 1),
      y: bestY / (h - 1),
      elevation: elevation[bestY * w + bestX],
    });
  }

  const waterLabels = [];
  const wStep = Math.max(4, Math.round(w / 48));
  for (const wn of blueprint.waterNames || []) {
    let bestX = Math.round((wn.anchor?.x ?? 0.5) * (w - 1));
    let bestY = Math.round((wn.anchor?.y ?? 0.5) * (h - 1));
    let bestScore = -1e9;
    for (let y = wStep * 2; y < h - wStep * 2; y += wStep) {
      for (let x = wStep * 2; x < w - wStep * 2; x += wStep) {
        const i = y * w + x;
        if (landMask[i]) continue;
        const dAnchor = Math.hypot(x / w - (wn.anchor?.x ?? 0.5), y / h - (wn.anchor?.y ?? 0.5));
        const openWater = Math.min(w * 0.12, distToLand[i]) / w;
        const score = openWater * 24 - dAnchor * 3.2;
        if (score > bestScore) { bestScore = score; bestX = x; bestY = y; }
      }
    }
    if (bestScore > -5) {
      waterLabels.push({ name: wn.name, kind: wn.kind || 'sea', x: bestX / (w - 1), y: bestY / (h - 1) });
    }
  }

  // Extract top distinct mountain/hill summits for zoom-revealed topographic spot elevation markers (▲ 3,420m)
  const peakCandidates = [];
  const pStep = Math.max(3, Math.round(w / 96));
  const minPeakElev = seaLevel + (1 - seaLevel) * (reliefProfile === 'lowland' ? 0.24 : 0.42);
  for (let y = pStep * 2; y < h - pStep * 2; y += pStep) {
    for (let x = pStep * 2; x < w - pStep * 2; x += pStep) {
      const i = y * w + x;
      const e = elevation[i];
      if (!landMask[i] || e < minPeakElev) continue;
      if (
        e >= elevation[(y - pStep) * w + x] && e >= elevation[(y + pStep) * w + x] &&
        e >= elevation[y * w + (x - pStep)] && e >= elevation[y * w + (x + pStep)]
      ) {
        peakCandidates.push({ x: x / (w - 1), y: y / (h - 1), elevation: e });
      }
    }
  }
  peakCandidates.sort((a, b) => b.elevation - a.elevation);
  const peaks = [];
  for (const cand of peakCandidates) {
    if (peaks.length >= 12) break;
    if (peaks.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < 0.10)) continue;
    const alt = Math.max(0, (cand.elevation - seaLevel) / (1 - seaLevel));
    peaks.push({
      x: cand.x,
      y: cand.y,
      elevation: cand.elevation,
      meters: Math.round(alt * 4800),
    });
  }

  // Extract organic illustrated world assets directly from heightfield & biomes (zero invented lore!)
  const forestGroves = [];
  const gStep = Math.max(4, Math.round(w / 32));
  for (let gy = gStep; gy < h - gStep; gy += gStep) {
    for (let gx = gStep; gx < w - gStep; gx += gStep) {
      const jx = clamp(Math.round(gx + (rng.next() - 0.5) * gStep * 0.85), 2, w - 3);
      const jy = clamp(Math.round(gy + (rng.next() - 0.5) * gStep * 0.85), 2, h - 3);
      const idx = jy * w + jx;
      if (!landMask[idx] || riverFlux[idx] > 0.08 || distToOcean[idx] < w * 0.012) continue;
      const b = biome[idx];
      if (vegetation[idx] < 0.42) continue;
      if (b !== BIOMES.TEMPERATE_FOREST && b !== BIOMES.TAIGA && b !== BIOMES.JUNGLE && b !== BIOMES.HIGHLAND) continue;
      const nx = (jx / (w - 1)) * 2 - 1;
      const ny = (jy / (h - 1)) * 2 - 1;
      // Organic woodland clustering — leaves open meadows & clearings between dense groves!
      if (detailNoise.fbm(nx * 5.2 + 7.1, ny * 5.2 - 3.4, 2) < -0.10) continue;
      const species = b === BIOMES.TAIGA || b === BIOMES.HIGHLAND ? 'pine'
        : b === BIOMES.JUNGLE ? 'palm'
          : (temperature[idx] > 0.54 && moisture[idx] > 0.62 && rng.next() < 0.35 ? 'bamboo' : 'oak');
      forestGroves.push({
        x: jx / (w - 1),
        y: jy / (h - 1),
        species,
        scale: 0.72 + rng.next() * 0.52,
      });
    }
  }

  // Waterfalls where flowing rivers plunge down steeper terrain steps
  const waterfalls = [];
  const wfStep = Math.max(2, Math.round(w / 128));
  for (let y = wfStep * 2; y < h - wfStep * 2; y += wfStep) {
    for (let x = wfStep * 2; x < w - wfStep * 2; x += wfStep) {
      const i = y * w + x;
      if (!landMask[i] || riverFlux[i] < 0.14) continue;
      const drop = Math.max(
        Math.abs(elevation[i] - elevation[i - wfStep]),
        Math.abs(elevation[i] - elevation[i + wfStep]),
        Math.abs(elevation[i] - elevation[i - wfStep * w]),
        Math.abs(elevation[i] - elevation[i + wfStep * w])
      );
      if (drop > 0.042) {
        const ux = x / (w - 1);
        const uy = y / (h - 1);
        if (!waterfalls.some((wf) => Math.hypot(wf.x - ux, wf.y - uy) < 0.09)) {
          waterfalls.push({ x: ux, y: uy, drop });
        }
      }
    }
  }
  waterfalls.sort((a, b) => b.drop - a.drop);
  waterfalls.splice(8);

  // Wild Standing Stones / Ancient Monoliths scattered sparsely in remote highlands & moors
  const wildLandmarks = [];
  for (let attempt = 0; attempt < 180 && wildLandmarks.length < 6; attempt++) {
    const x = Math.floor(rng.range(w * 0.12, w * 0.88));
    const y = Math.floor(rng.range(h * 0.12, h * 0.88));
    const i = y * w + x;
    if (!landMask[i] || riverFlux[i] > 0.05 || distToOcean[i] < w * 0.03) continue;
    const alt = (elevation[i] - seaLevel) / (1 - seaLevel);
    if (alt < 0.14 || alt > 0.44) continue;
    const ux = x / (w - 1);
    const uy = y / (h - 1);
    if (wildLandmarks.some((wl) => Math.hypot(wl.x - ux, wl.y - uy) < 0.16)) continue;
    wildLandmarks.push({ x: ux, y: uy, kind: 'standing_stones' });
  }

  // Open-ocean anchor points for antique engraved sea compass / wave ornaments (Parchment & Chinese Scroll)
  const seaOrnaments = [];
  for (const [cx, cy] of [[0.14, 0.22], [0.86, 0.24], [0.16, 0.80], [0.84, 0.78]]) {
    const px = Math.round(cx * (w - 1));
    const py = Math.round(cy * (h - 1));
    const idx = py * w + px;
    if (!landMask[idx] && distToLand[idx] > w * 0.06) {
      seaOrnaments.push({ x: cx, y: cy });
    }
  }

  function sampleElevation(uvX, uvY) {
    const fx = clamp(uvX, 0, 1) * (w - 1);
    const fy = clamp(uvY, 0, 1) * (h - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    return lerp(
      lerp(elevation[y0 * w + x0], elevation[y0 * w + x1], tx),
      lerp(elevation[y1 * w + x0], elevation[y1 * w + x1], tx),
      ty
    );
  }

  return {
    width: w,
    height: h,
    seaLevel,
    reliefProfile,
    elevation,
    moisture,
    temperature,
    riverFlux,
    vegetation,
    biome,
    landMask,
    coastDist,
    distToOcean,
    distToLand,
    ao,
    rivers,
    peaks,
    forestGroves,
    waterfalls,
    wildLandmarks,
    seaOrnaments,
    islands,
    geographicLabels,
    waterLabels,
    sampleElevation,
  };
}



// ======== src/core/corridors.js ========
// Lay roads over a host's fixed county graph. One least-cost tree per county
// lets neighbouring journeys use the same trunk down a valley. No DOM or RNG.
function traceCorridors({ width, height, raster, centres, links, cost, altitude }) {
  const size = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    size > 16777216 ||
    raster.length !== size ||
    (cost && cost.length !== size) ||
    (altitude && altitude.length !== size)
  )
    throw new RangeError('Invalid corridor grid');
  const n = centres.length,
    roots = new Set(centres);
  if (roots.size !== n) throw new RangeError('Duplicate centre');
  for (let i = 0; i < size; i++) {
    const c = raster[i];
    if (
      !Number.isInteger(c) ||
      c < -1 ||
      c >= n ||
      (cost && (!Number.isInteger(cost[i]) || cost[i] < 1 || cost[i] > 65535)) ||
      (altitude && (!Number.isInteger(altitude[i]) || Math.abs(altitude[i]) > 100000))
    )
      throw new RangeError('Invalid corridor cell');
  }
  const dist = new Float64Array(size).fill(Infinity);
  const parent = new Int32Array(size).fill(-1);
  // A heap of grid indices, including a reverse index for decrease-key.
  const entries = [],
    where = new Int32Array(size).fill(-1);
  function before(a, b) {
    return dist[a] < dist[b] || (dist[a] === dist[b] && a < b);
  }
  function write(i, cell) {
    entries[i] = cell;
    where[cell] = i;
  }
  function relax(cell, from, value) {
    if (value >= dist[cell]) return;
    parent[cell] = from;
    dist[cell] = value;
    let k = where[cell] < 0 ? entries.length : where[cell];
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (!before(cell, entries[p])) break;
      write(k, entries[p]);
      k = p;
    }
    write(k, cell);
  }
  function take() {
    const a = entries[0],
      tail = entries.pop();
    where[a] = -1;
    if (entries.length) {
      let k = 0;
      while (2 * k + 1 < entries.length) {
        let j = 2 * k + 1;
        if (j + 1 < entries.length && before(entries[j + 1], entries[j])) j++;
        if (!before(entries[j], tail)) break;
        write(k, entries[j]);
        k = j;
      }
      write(k, tail);
    }
    return a;
  }
  for (let id = 0; id < n; id++) {
    const i = centres[id];
    if (!Number.isInteger(i) || raster[i] !== id) throw new RangeError('Centre outside county');
    relax(i, -1, 0);
  }
  const shores = Array.from({ length: n }, () => []);
  const gates = new Map();
  const key = (a, b) => Math.min(a, b) * n + Math.max(a, b);
  function crossing(i, j, diag = false) {
    const slope = altitude ? Math.abs(altitude[i] - altitude[j]) : 0;
    return (diag ? 14 : 10) * ((cost ? cost[i] + cost[j] : 2) + Math.floor(slope / 24));
  }
  const offsets = [-width, 1, width, -1, -width + 1, width + 1, width - 1, -width - 1];
  while (entries.length) {
    const i = take(),
      a = raster[i],
      x = i % width;
    for (let d = 0; d < 8; d++) {
      const j = i + offsets[d];
      if (
        j < 0 ||
        j >= size ||
        ((d === 1 || d === 4 || d === 5) && x === width - 1) ||
        ((d === 3 || d === 6 || d === 7) && x === 0)
      )
        continue;
      const b = raster[j];
      if (d >= 4) {
        const dx = d < 6 ? 1 : -1;
        if (b !== a || raster[i + dx] !== a || raster[j - dx] !== a) continue;
      }
      if (b === a) relax(j, i, dist[i] + crossing(i, j, d >= 4));
      else if (b === -1) shores[a].push([i, j]);
      else if (Number.isFinite(dist[j])) {
        const id = key(a, b),
          score = dist[i] + dist[j] + crossing(i, j);
        const old = gates.get(id);
        if (!old || old.score > score) gates.set(id, { score, left: a < b ? i : j, right: a < b ? j : i });
      }
    }
  }
  function inland(i) {
    const cells = [];
    while (i !== -1) {
      cells.push(i);
      i = parent[i];
    }
    return cells;
  }
  // Start and land only on the two requested shores. A water search avoids
  // drawing a straight ferry across a headland or through a third county.
  function ferry(a, b) {
    const seen = new Int32Array(size).fill(-1),
      q = [];
    for (const [land, water] of shores[a])
      if (seen[water] < 0) {
        seen[water] = land;
        q.push(water);
      }
    for (const i of q) {
      for (let d = 0; d < 4; d++) {
        if ((d === 1 && i % width === width - 1) || (d === 3 && i % width === 0)) continue;
        const j = i + offsets[d];
        if (raster[j] === b && Number.isFinite(dist[j])) {
          const water = [];
          let k = i;
          while (raster[k] === -1) {
            water.push(k);
            k = seen[k];
          }
          return { left: k, right: j, water: water.reverse() };
        }
        if (raster[j] === -1 && seen[j] < 0) {
          q.push(j);
          seen[j] = i;
        }
      }
    }
    return null;
  }
  return links.map(({ a, b, sea = false }) => {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b || Math.min(a, b) < 0 || Math.max(a, b) >= n)
      throw new RangeError('Invalid corridor endpoints');
    const gate = sea ? ferry(a, b) : gates.get(key(a, b));
    if (!gate) return null;
    const left = sea || a < b ? gate.left : gate.right,
      right = sea || a < b ? gate.right : gate.left;
    const approach = inland(left).reverse(),
      water = gate.water ?? [];
    return {
      cells: Uint32Array.from([...approach, ...water, ...inland(right)]),
      departure: approach.length - 1,
      arrival: approach.length + water.length,
    };
  });
}



// ======== src/core/geopolitics.js ========
// Strict Zero-Invention Geopolitical & Spatial Placement Engine (512x512 Fast TypedArray Flood-Fill).
// Draws borders ONLY for territories/factions explicitly supplied by instructions or host engine (e.g. AllSim).
// Supports 0-faction Physical Terrain maps cleanly without fabricating empires, alliances, wars, or filler towns.


// High-speed TypedArray Binary Min-Heap (handles 512x512 geodesic flood-fill in ~25ms!)
class FastMinHeap {
  constructor(capacity = 65536) {
    this.keys = new Float32Array(capacity);
    this.vals = new Int32Array(capacity);
    this.size = 0;
  }
  _grow() {
    const nextCap = this.keys.length * 2;
    const nk = new Float32Array(nextCap);
    const nv = new Int32Array(nextCap);
    nk.set(this.keys);
    nv.set(this.vals);
    this.keys = nk;
    this.vals = nv;
  }
  push(key, val) {
    if (this.size >= this.keys.length) this._grow();
    const keys = this.keys;
    const vals = this.vals;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }
  pop() {
    const keys = this.keys;
    const vals = this.vals;
    const topVal = vals[0];
    const lastIdx = --this.size;
    if (lastIdx > 0) {
      const lastK = keys[lastIdx];
      const lastV = vals[lastIdx];
      let i = 0;
      const half = lastIdx >> 1;
      while (i < half) {
        let l = (i << 1) + 1;
        const r = l + 1;
        if (r < lastIdx && keys[r] < keys[l]) l = r;
        if (lastK <= keys[l]) break;
        keys[i] = keys[l];
        vals[i] = vals[l];
        i = l;
      }
      keys[i] = lastK;
      vals[i] = lastV;
    }
    return topVal;
  }
}

function hexToRgb(hex) {
  const clean = String(hex || '#c79232').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function findBestSite(terrain, anchor, opts, takenSites) {
  const { width: w, height: h, landMask, elevation, seaLevel, distToOcean, riverFlux, biome } = terrain;
  const ax = Math.round(clamp(anchor?.x ?? 0.5, 0.06, 0.94) * (w - 1));
  const ay = Math.round(clamp(anchor?.y ?? 0.5, 0.06, 0.94) * (h - 1));
  const step = Math.max(2, Math.round(w / 128));
  const minSpacing = Math.round((opts.minSpacing ?? 0.05) * w);

  let bestX = -1;
  let bestY = -1;
  let bestScore = -1e9;
  const coastThresh = w * 0.014;

  for (let y = step * 3; y < h - step * 3; y += step) {
    for (let x = step * 3; x < w - step * 3; x += step) {
      const i = y * w + x;
      if (!landMask[i]) continue;
      let tooClose = false;
      for (const s of takenSites) {
        if (Math.hypot(s.px - x, s.py - y) < minSpacing) { tooClose = true; break; }
      }
      if (tooClose) continue;

      const distAnchor = Math.hypot(x - ax, y - ay) / w;
      const alt = (elevation[i] - seaLevel) / (1 - seaLevel);
      const isCoastal = distToOcean[i] <= coastThresh;

      let score = -distAnchor * 8.0;
      if (opts.coastal) {
        score += isCoastal ? 2.6 : -(distToOcean[i] / w) * 18;
        score -= alt * 1.4;
      } else if (opts.mountain) {
        score += alt > 0.22 && alt < 0.70 ? 1.5 : -Math.abs(alt - 0.42) * 2.4;
      } else {
        score += riverFlux[i] * 1.2 + (isCoastal ? 0.4 : 0);
        if (alt > 0.56) score -= (alt - 0.56) * 4.2;
        if (biome[i] === BIOMES.GRASSLAND || biome[i] === BIOMES.TEMPERATE_FOREST) score += 0.3;
      }

      if (score > bestScore) { bestScore = score; bestX = x; bestY = y; }
    }
  }

  if (bestX < 0) {
    for (let y = step * 2; y < h - step * 2; y += step) {
      for (let x = step * 2; x < w - step * 2; x += step) {
        if (landMask[y * w + x]) { bestX = x; bestY = y; break; }
      }
      if (bestX >= 0) break;
    }
  }
  return { px: Math.max(0, bestX), py: Math.max(0, bestY) };
}

function recomputeBorderFields(geopolitics, terrain) {
  const { width: w, height: h, landMask } = terrain;
  const n = w * h;
  const { provinceMap, provinces, realms } = geopolitics;

  // If 0 realms (Physical Terrain Only), produce clean empty border/realm fields!
  if (!realms || realms.length === 0) {
    geopolitics.realmMap = new Uint8Array(n);
    geopolitics.realmBorderNorm = new Float32Array(n).fill(1.0);
    geopolitics.provBorderNorm = new Float32Array(n).fill(1.0);
    geopolitics.warMaskNorm = new Float32Array(n);
    return geopolitics;
  }

  const provToRealm = new Uint8Array(provinces.length + 1);
  const realmById = new Map();
  realms.forEach((r, idx) => realmById.set(r.id, idx + 1));
  for (const p of provinces) {
    provToRealm[p.index] = p.realmId ? (realmById.get(p.realmId) || 0) : 0;
  }

  const realmMap = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const pid = provinceMap[i];
    realmMap[i] = pid > 0 ? provToRealm[pid] : 0;
  }

  // Exact explicit war matrix (only pairs explicitly declared at war!)
  const numR = realms.length + 1;
  const atWar = new Uint8Array(numR * numR);
  for (let i = 0; i < realms.length; i++) {
    const r = realms[i];
    for (const [otherId, rel] of Object.entries(r.relations || {})) {
      if (rel === 'war') {
        const j = realmById.get(otherId);
        if (j) { atWar[(i + 1) * numR + j] = 1; atWar[j * numR + (i + 1)] = 1; }
      }
    }
  }

  const INF = 1e6;
  const realmBorderDist = new Float32Array(n).fill(INF);
  const provBorderDist = new Float32Array(n).fill(INF);
  const warBorderDist = new Float32Array(n).fill(INF);

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (!landMask[i]) continue;
      const rm = realmMap[i];
      const pm = provinceMap[i];
      if (!rm) continue;
      let isRBorder = false;
      let isPBorder = false;
      let isWarBorder = false;
      const nbrs = [i - 1, i + 1, i - w, i + w];
      for (let k = 0; k < 4; k++) {
        const ni = nbrs[k];
        // Strictly land-vs-land frontiers! Coastlines are shaded independently so peaceful coasts never glow salmon/red!
        if (!landMask[ni]) continue;
        const nrm = realmMap[ni];
        if (nrm > 0 && nrm !== rm) {
          isRBorder = true;
          if (atWar[rm * numR + nrm]) isWarBorder = true;
        }
        if (provinceMap[ni] > 0 && provinceMap[ni] !== pm) isPBorder = true;
      }
      if (isRBorder) realmBorderDist[i] = 0;
      if (isPBorder) provBorderDist[i] = 0;
      if (isWarBorder) warBorderDist[i] = 0;
    }
  }

  // True 2-pass Euclidean Chamfer Distance Transform across land pixels (eliminates Manhattan staircases!)
  const chamferPass = (dist) => {
    const D1 = 1.0;
    const D2 = 1.41421356;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (!landMask[idx]) continue;
        let d = dist[idx];
        if (d === 0) continue;
        if (x > 0 && landMask[idx - 1]) d = Math.min(d, dist[idx - 1] + D1);
        if (y > 0) {
          const prev = (y - 1) * w;
          if (landMask[prev + x]) d = Math.min(d, dist[prev + x] + D1);
          if (x > 0 && landMask[prev + x - 1]) d = Math.min(d, dist[prev + x - 1] + D2);
          if (x < w - 1 && landMask[prev + x + 1]) d = Math.min(d, dist[prev + x + 1] + D2);
        }
        dist[idx] = d;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      const row = y * w;
      for (let x = w - 1; x >= 0; x--) {
        const idx = row + x;
        if (!landMask[idx]) continue;
        let d = dist[idx];
        if (d === 0) continue;
        if (x < w - 1 && landMask[idx + 1]) d = Math.min(d, dist[idx + 1] + D1);
        if (y < h - 1) {
          const next = (y + 1) * w;
          if (landMask[next + x]) d = Math.min(d, dist[next + x] + D1);
          if (x > 0 && landMask[next + x - 1]) d = Math.min(d, dist[next + x - 1] + D2);
          if (x < w - 1 && landMask[next + x + 1]) d = Math.min(d, dist[next + x + 1] + D2);
        }
        dist[idx] = d;
      }
    }
  };

  chamferPass(realmBorderDist);
  chamferPass(provBorderDist);
  chamferPass(warBorderDist);

  const scaleFactor = w / 256;
  const maxR = 16 * scaleFactor;
  const maxP = 8 * scaleFactor;
  const maxW = 7 * scaleFactor;

  const realmBorderNorm = new Float32Array(n).fill(1.0);
  const provBorderNorm = new Float32Array(n).fill(1.0);
  const warMaskNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!landMask[i]) continue;
    realmBorderNorm[i] = clamp(realmBorderDist[i] / maxR, 0, 1);
    provBorderNorm[i] = clamp(provBorderDist[i] / maxP, 0, 1);
    warMaskNorm[i] = warBorderDist[i] <= maxW ? 1 - warBorderDist[i] / (maxW + 1) : 0;
  }

  // 2-pass land-masked 3x3 Gaussian blur on border SDFs so zoomed-in land frontiers curve like smooth vector splines!
  const blurTmp = new Float32Array(n);
  const smoothField = (field) => {
    for (let pass = 0; pass < 2; pass++) {
      blurTmp.set(field);
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          if (!landMask[i]) continue;
          let sum = blurTmp[i] * 4;
          let wSum = 4;
          const taps = [
            [i - w - 1, 1], [i - w, 2], [i - w + 1, 1],
            [i - 1, 2],                 [i + 1, 2],
            [i + w - 1, 1], [i + w, 2], [i + w + 1, 1],
          ];
          for (let k = 0; k < 8; k++) {
            const ti = taps[k][0];
            if (landMask[ti]) { sum += blurTmp[ti] * taps[k][1]; wSum += taps[k][1]; }
          }
          field[i] = sum / wSum;
        }
      }
    }
  };
  smoothField(realmBorderNorm);
  smoothField(provBorderNorm);

  // Recompute per-realm curved label placement along principal axis, nudged clear of Tier-1 capitals
  const realmStats = realms.map((r) => ({ realm: r, area: 0, sumX: 0, sumY: 0, sumXX: 0, sumYY: 0, sumXY: 0, provinces: [] }));
  for (const p of provinces) {
    if (!p.realmId) continue;
    const idx = realmById.get(p.realmId);
    if (idx) realmStats[idx - 1].provinces.push(p.index);
  }

  const stride = Math.max(2, Math.round(w / 128));
  for (let y = 0; y < h; y += stride) {
    const uvY = y / (h - 1);
    for (let x = 0; x < w; x += stride) {
      const rIdx = realmMap[y * w + x];
      if (!rIdx) continue;
      const uvX = x / (w - 1);
      const st = realmStats[rIdx - 1];
      st.area++;
      st.sumX += uvX; st.sumY += uvY;
      st.sumXX += uvX * uvX; st.sumYY += uvY * uvY; st.sumXY += uvX * uvY;
    }
  }

  const majorHubs = (geopolitics.settlements || []).filter((s) => s.tier !== 2);

  for (const st of realmStats) {
    const r = st.realm;
    r.provinceCount = st.provinces.length;
    if (st.area > 4) {
      const cx = st.sumX / st.area;
      const cy = st.sumY / st.area;
      const cxx = st.sumXX / st.area - cx * cx;
      const cyy = st.sumYY / st.area - cy * cy;
      const cxy = st.sumXY / st.area - cx * cy;
      let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      if (angle > Math.PI * 0.42) angle -= Math.PI;
      if (angle < -Math.PI * 0.42) angle += Math.PI;
      angle = clamp(angle, -0.46, 0.46);

      const trace = cxx + cyy;
      const det = Math.sqrt(Math.max(0, (cxx - cyy) ** 2 + 4 * cxy * cxy));
      const majorStd = Math.sqrt(Math.max(1e-5, (trace + det) * 0.5));

      let lx = cx;
      let ly = cy;
      const rNum = realmById.get(r.id);
      const ci = Math.round(ly * (h - 1)) * w + Math.round(lx * (w - 1));
      if (realmMap[ci] !== rNum && st.provinces.length) {
        const bestP = st.provinces.map((pid) => provinces[pid - 1]).sort((a, b) => b.area - a.area)[0];
        if (bestP) { lx = bestP.cx; ly = bestP.cy; }
      }

      // Gently nudge label centroid away from any major settlement emblem so curved title doesn't stamp over cities!
      for (const hub of majorHubs) {
        const dx = lx - hub.x;
        const dy = ly - hub.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.055) {
          const nx = d > 0.002 ? dx / d : 0;
          const ny = d > 0.002 ? dy / d : -1;
          const candX = clamp(lx + nx * 0.045, 0.08, 0.92);
          const candY = clamp(ly + ny * 0.045, 0.08, 0.92);
          const cIdx = Math.round(candY * (h - 1)) * w + Math.round(candX * (w - 1));
          if (realmMap[cIdx] === rNum) { lx = candX; ly = candY; }
        }
      }

      r.label = { x: lx, y: ly, angle, span: clamp(majorStd * 2.55, 0.08, 0.32), area: st.area };
    } else {
      r.label = null;
    }
  }

  geopolitics.realmMap = realmMap;
  geopolitics.realmBorderNorm = realmBorderNorm;
  geopolitics.provBorderNorm = provBorderNorm;
  geopolitics.warMaskNorm = warMaskNorm;
  return geopolitics;
}

function createRoadCostContext(terrain, seed) {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, vegetation, distToOcean } = terrain;
  const step = Math.max(2, Math.round(w / 128));
  const gw = Math.ceil(w / step);
  const gh = Math.ceil(h / step);
  const gn = gw * gh;
  const landCost = new Float32Array(gn);
  const traveled = new Uint8Array(gn);
  const meanderNoise = createNoise2D(seed ^ 0x6a09e667);

  for (let cy = 0; cy < gh; cy++) {
    const py = Math.min(h - 1, cy * step);
    const ny = (py / (h - 1)) * 2 - 1;
    for (let cx = 0; cx < gw; cx++) {
      const px = Math.min(w - 1, cx * step);
      const nx = (px / (w - 1)) * 2 - 1;
      const full = py * w + px;
      if (!landMask[full]) {
        landCost[cy * gw + cx] = 3.2;
        continue;
      }
      const alt = Math.max(0, (elevation[full] - seaLevel) / Math.max(0.001, 1 - seaLevel));
      // Strong multi-octave organic roughness field breaks flat-plain straight lines into natural curving historic roads!
      const fbm = meanderNoise.fbm(nx * 4.8 + 2.3, ny * 4.8 - 1.7, 3);
      const ridge = meanderNoise.fbm(nx * 10.5 - 5.1, ny * 10.5 + 3.9, 2);
      const organicVar = clamp(1.32 + fbm * 1.35 + ridge * 0.62, 0.42, 3.25);

      // Roads strongly prefer open fertile river-valley flanks while avoiding dense woods, marshes & deep water crossings
      const nearRiver = riverFlux[full] > 0.02 && riverFlux[full] < 0.16;
      const inRiver = riverFlux[full] >= 0.16;
      const valleyAffinity = nearRiver ? 0.72 : 1.0;
      const coastAffinity = distToOcean[full] > w * 0.008 && distToOcean[full] < w * 0.042 ? 0.84 : 1.0;
      const woodPenalty = vegetation[full] * 0.95;
      const altPenalty = alt > 0.36 ? (alt - 0.36) * 11.5 : alt * 0.85;
      const fordPenalty = inRiver ? 2.6 + riverFlux[full] * 2.4 : 0;

      landCost[cy * gw + cx] = organicVar * valleyAffinity * coastAffinity + woodPenalty + altPenalty + fordPenalty;
    }
  }
  return { step, gw, gh, gn, landCost, traveled };
}

function traceRouteAStar(terrain, from, to, mode = 'auto', roadCtx = null) {
  const { width: w, height: h, landMask, elevation, seaLevel, distToLand } = terrain;
  const ctx = roadCtx || createRoadCostContext(terrain, (from.px * 73856093) ^ (to.py * 19349663));
  const { step, gw, gh, gn, landCost, traveled } = ctx;

  const sx = clamp(Math.round(from.px / step), 1, gw - 2);
  const sy = clamp(Math.round(from.py / step), 1, gh - 2);
  const gx = clamp(Math.round(to.px / step), 1, gw - 2);
  const gy = clamp(Math.round(to.py / step), 1, gh - 2);
  const start = sy * gw + sx;
  const goal = gy * gw + gx;

  const gScore = new Float32Array(gn).fill(1e9);
  const cameFrom = new Int32Array(gn).fill(-1);
  const closed = new Uint8Array(gn);
  const heap = new FastMinHeap(4096);
  gScore[start] = 0;
  heap.push(Math.hypot(gx - sx, gy - sy) * 0.82, start);

  const dirs = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  const preferSea = mode === 'sea';
  const isLane = mode === 'lane';
  const allowSea = mode !== 'road' && mode !== 'pass' && !isLane;

  let found = false;
  let iters = 0;
  const maxIters = isLane ? 4500 : 12000;
  while (heap.size > 0 && iters++ < maxIters) {
    const cur = heap.pop();
    if (cur === goal) { found = true; break; }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cx = cur % gw;
    const cy = (cur / gw) | 0;
    const cFull = Math.min(h - 1, cy * step) * w + Math.min(w - 1, cx * step);
    const cElev = elevation[cFull];
    const cLand = landMask[cFull];

    for (let d = 0; d < 8; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < 1 || nx >= gw - 1 || ny < 1 || ny >= gh - 1) continue;
      const ni = ny * gw + nx;
      if (closed[ni]) continue;

      const nFull = Math.min(h - 1, ny * step) * w + Math.min(w - 1, nx * step);
      const nLand = landMask[nFull];
      let moveCost = dirs[d][2];

      if (nLand) {
        const slope = Math.abs(elevation[nFull] - cElev);
        // Shared Trunk Highway Discount: encourages organic branching crossroads rather than parallel straight chords!
        const trunkMult = traveled[ni] ? (isLane ? 0.42 : 0.48) : 1.0;
        const baseC = (preferSea ? 4.8 : landCost[ni]) + slope * 58;
        moveCost *= baseC * trunkMult;
      } else {
        if (!allowSea && ni !== goal) continue;
        const openPenalty = distToLand[nFull] > w * 0.08 ? 0.35 : 0;
        moveCost *= (preferSea ? 0.78 : 3.6) + openPenalty;
      }
      if (cLand !== nLand) moveCost += preferSea ? 0.8 : 5.2;

      const tentative = gScore[cur] + moveCost;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        cameFrom[ni] = cur;
        // Slightly admissible heuristic (< 0.85) lets organic valleys & shared trunks actually curve the road!
        heap.push(tentative + Math.hypot(gx - nx, gy - ny) * (preferSea ? 0.75 : 0.76), ni);
      }
    }
  }

  if (!found) return null;

  const rawPts = [];
  let cur = goal;
  let waterCount = 0;
  let maxAlt = 0;
  while (cur >= 0) {
    if (!isLane) traveled[cur] = 1;
    const cx = cur % gw;
    const cy = (cur / gw) | 0;
    const px = clamp(cx * step, 0, w - 1);
    const py = clamp(cy * step, 0, h - 1);
    const idx = py * w + px;
    if (!landMask[idx]) waterCount++;
    const alt = Math.max(0, (elevation[idx] - seaLevel) / (1 - seaLevel));
    if (alt > maxAlt) maxAlt = alt;
    rawPts.push({ x: px / (w - 1), y: py / (h - 1), isWater: !landMask[idx] });
    if (cur === start) break;
    cur = cameFrom[cur];
  }
  rawPts.reverse();

  // Preserve authentic organic curves (every 2nd A* cell) + gentle natural meander on flat stretches before Catmull-Rom!
  const sparse = rawPts.filter((_, i) => i === 0 || i === rawPts.length - 1 || i % 2 === 0);
  const phase = ((from.px * 13 + to.py * 29) % 17) * 0.37;
  for (let i = 1; i < sparse.length - 1; i++) {
    const p = sparse[i];
    if (p.isWater) continue;
    const prev = sparse[i - 1];
    const next = sparse[i + 1];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const env = Math.sin((i / (sparse.length - 1)) * Math.PI);
    const wiggle = (Math.sin(i * 0.85 + phase) * 0.0042 + Math.cos(i * 1.65 - phase * 0.7) * 0.0024) * env;
    const wx = clamp(p.x + (-dy / len) * wiggle, 0.01, 0.99);
    const wy = clamp(p.y + (dx / len) * wiggle, 0.01, 0.99);
    const wi = Math.round(wy * (h - 1)) * w + Math.round(wx * (w - 1));
    if (landMask[wi]) { p.x = wx; p.y = wy; }
  }
  const points = resampleCatmullRom(sparse, terrain, 0.0042);

  const waterRatio = waterCount / Math.max(1, rawPts.length);
  const kind = isLane ? 'lane' : waterRatio > 0.35 ? 'sea' : maxAlt > 0.42 ? 'pass' : 'road';
  const distanceKm = Math.max(8, Math.round(rawPts.length * (isLane ? 11.0 : 14.5)));
  const speedKmh = kind === 'sea' ? 14 : kind === 'pass' ? 4.2 : isLane ? 5.2 : 6.5;
  const travelMinutes = Math.max(15, Math.round((distanceKm / speedKmh) * 60));

  return { fromId: from.id, toId: to.id, kind, tier: isLane ? 2 : 1, distanceKm, travelMinutes, points };
}

function resampleCatmullRom(ctrl, terrain, stepUv = 0.0045) {
  if (!ctrl || ctrl.length < 2) return ctrl || [];
  const { width: w, height: h, landMask } = terrain;
  const out = [];
  const n = ctrl.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(n - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const sub = Math.max(1, Math.min(10, Math.ceil(segLen / stepUv)));
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = clamp(0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3), 0.005, 0.995);
      const y = clamp(0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3), 0.005, 0.995);
      const idx = Math.round(y * (h - 1)) * w + Math.round(x * (w - 1));
      out.push({ x, y, isWater: !landMask[idx] });
    }
  }
  const last = ctrl[n - 1];
  const li = Math.round(last.y * (h - 1)) * w + Math.round(last.x * (w - 1));
  out.push({ x: last.x, y: last.y, isWater: !landMask[li] });
  return out;
}

const WESTERN_MAJOR = [
  'Aurelion', 'Crownsbridge', 'Valencourt', 'Oakhaven', 'Westport', 'Silverton', 'Rivergate', 'Highspire',
  'Goldcrest', 'Eastmarch', 'Alderbrook', 'Sunhaven', 'Fairhaven', 'Ironford', 'Stonebridge', 'Whitehall',
  'Kingsford', 'Clearwater', 'Redfield', 'Southport', 'Northhaven', 'Brightwater', 'Marigold', 'Cinderport',
];
const WESTERN_LOCAL = [
  'Millford', 'Briarwood', 'Ashford', 'Greenhollow', 'Saltwick', 'Copperhill', 'Meadowbrook', 'Thornfield',
  'Oldbridge', 'Pinewatch', 'Barleyton', 'Coldwell', 'Hawkridge', 'Larkspur', 'Willowbend', 'Stonecross',
  'Flintford', 'Haymarket', 'Oakhill', 'Redmill', 'Timberfall', 'Creekside', 'Foxhollow', 'Sunnyside',
  'Moorgate', 'Waverly', 'Bellwatch', 'Grainford', 'Ferndale', 'Claybank', 'Bridgewater', 'Windswept',
  'Brambleton', 'Marshwick', 'Hilltop', 'Brookside', 'Vintner', 'Orchardton', 'Ferrycross', 'Chalkcliff',
  'Hearthstone', 'Westmill', 'Cloverton', 'Stonemill', 'Reedbank', 'Gables', 'Appleford', 'Crestwatch',
];
const CHINESE_MAJOR = [
  'Qinghe City', 'Yuncheng', 'Baishui Port', 'Lingshan', 'Fenglai', 'Longwan', 'Ziyang', 'Meilin',
  'Heshan', 'Jinyang', 'Cangzhou', 'Xuanwu Gate', 'Baiyun', 'Lanxi', 'Qingshan', 'Wuling',
  'Nanping', 'Donghai Port', 'Yuzhou', 'Suzhou Wharf',
];
const CHINESE_LOCAL = [
  'Bamboo Ferry', 'Stonebridge Village', 'Crane Pavilion', 'Pine Mist Hamlet', 'Jade Mill', 'Lotus Pond',
  'Willow Wharf', 'Cloud Watch', 'Riverford', 'Tea Terrace', 'Peach Grove', 'Bell Tower', 'Red Cliff Post',
  'Creek Crossing', 'Lantern Market', 'Plum Village', 'Moss Gate', 'South Ferry', 'Cypress Shrine', 'Salt Wharf',
  'Misty Ridge', 'White Reed Town', 'Orchid Valley', 'Iron Mine', 'East Pass', 'West Pagoda', 'Stillwater',
  'Green Terrace', 'Mulberry Village', 'Autumn Bridge', 'Gold Sand Wharf', 'Spring Pavilion', 'Dragonford',
  'Reed Ferry', 'Cloud Mill', 'Inkstone Hamlet', 'Jade Creek', 'Ginkgo Village', 'Silver Stream', 'North Watch',
  'Cedar Gate', 'Terrace Bend',
];

// Lay out lots in terrain coordinates, once per world. Rows follow a road or
// the local hillside contour. The same bent lanes shape both the gaps and paths.
function planDistrict(s, terrain, seed) {
  const favela = s.architecture === 'favela';
  const random = createRng(seed + ':' + s.id);
  const radius = favela ? 0.044 : s.kind === 'capital' ? 0.031 : 0.023;
  const sample = terrain.sampleElevation;
  const dx = sample(s.x + radius, s.y) - sample(s.x - radius, s.y);
  const dy = sample(s.x, s.y + radius) - sample(s.x, s.y - radius);
  const angle = favela ? Math.atan2(dx, -dy) : s.roadAngles[0] ?? random.range(-1, 1);
  const ca = Math.cos(angle), sa = Math.sin(angle), phase = random.range(0, 6);
  const bend = x => Math.sin(x * 3 + phase) * 0.12 + Math.sin(x * 7 - phase) * 0.04;
  const cross = y => favela ? 0.32 * Math.asin(Math.sin(y * 7)) : 0.13 * Math.sin(y * 5 + phase);
  const point = (x, y) => ({
    x: s.x + radius * (x * ca - y * sa),
    y: s.y + radius * (x * sa + y * ca),
  });
  const dry = p => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1 && sample(p.x, p.y) > terrain.seaLevel;
  const buildings = [], paths = [], wall = [];
  const rows = favela ? 12 : 7;
  const gates = s.roadAngles.length ? s.roadAngles : [angle + 0.9, angle + 3.5];
  // Leave wedge-shaped greens beside the roads that lead through the walls.
  const approach = (u, v) => gates.some(a => {
    const x = Math.cos(a - angle), y = Math.sin(a - angle);
    return u*x + v*y > 0 && Math.abs(u*y - v*x) < 0.045;
  });
  const step = 0.82 / rows;
  for (let j = -rows; j <= rows; j++) {
    const row = j * step;
    const edge = 1 - row * row * 0.85;
    const start = -edge * random.range(0.7, 1.18), end = edge * random.range(0.8, 1.34);
    const lane = [];
    for (let x = start; x < end; x += 0.04) {
      const p = point(x, row + bend(x));
      if (dry(p)) lane.push(p);
      else if (lane.length) { paths.push(lane.splice(0)); }
    }
    paths.push(lane);
    for (let x = start; x < end;) {
      const width = step * random.range(0.56, 1.38);
      x += width;
      const u = x - width / 2, v = row + step * 0.5;
      if (Math.abs(u - cross(v)) < width * 0.62 || Math.hypot(u, v) < 0.12) continue;
      if (!favela && (approach(u, v + bend(u)) || random.chance(0.13))) continue;
      const p = point(u, v + bend(u));
      if (!dry(p)) continue;
      const z = sample(p.x, p.y);
      const slope = Math.abs(sample(p.x + 0.002, p.y) - z) + Math.abs(sample(p.x, p.y + 0.002) - z);
      if (slope > (favela ? 0.052 : 0.025)) continue;
      const turn = !favela && Math.sin(u * 7 + phase) + Math.cos(v * 5) > 0.35;
      const rotation = angle + Math.atan2(bend(x) - bend(x - width), width)
        + random.range(-0.15, 0.15) + (turn ? Math.PI / 2 : 0);
      buildings.push({ ...p, rotation, width: radius * width * 0.87, depth: radius * step * random.range(0.48, 0.81),
        floors: random.int(1, favela ? 4 : 2), tone: random.int(0, 5), detail: random.next() });
    }
  }
  const main = [];
  for (let y = -0.8; y <= 0.8; y += 0.025) {
    const x = cross(y);
    const p = point(x, y + bend(x));
    if (dry(p)) main.push(p);
    else if (main.length) paths.push(main.splice(0));
  }
  paths.push(main);
  if (!favela) {
    // Unequal angled curtain sections, cut back against the shore.
    for (let i = 0; i < 13; i++) {
      const a = i * 2 * Math.PI / 13;
      let r = random.range(0.62, 1);
      const vertex = () => point(Math.cos(a) * r, Math.sin(a) * r * 0.68);
      while (r > 0.05 && !dry(vertex())) r -= 0.05;
      wall.push(vertex());
    }
  }
  return { buildings, paths: paths.filter(line => line.length > 1), wall, radius };
}

function buildCityQuarters(s, isChinese, terrain) {
  const { width: w, height: h, landMask } = terrain;
  const angles = [-0.6, 1.05, 2.55, -2.25];
  const dist = s.kind === 'capital' ? 0.0155 : 0.0125;

  // Preserve exact AllSim districts when supplied!
  if (Array.isArray(s.children) && s.children.length > 0) {
    return s.children.map((ch, idx) => {
      const angle = idx * 2.4 + (s.px % 9);
      let reach = dist * (0.74 + 0.54 * Math.sqrt((idx + 1) / s.children.length));
      const position = () => ({
        x: clamp(s.x + Math.cos(angle) * reach, 0, 1),
        y: clamp(s.y + Math.sin(angle) * reach, 0, 1),
      });
      while (reach > 0.001 && terrain.sampleElevation(position().x, position().y) <= terrain.seaLevel) reach *= 0.65;
      return { ...ch, id: ch.id || `${s.id}_q${idx}`, type: ch.type || 'district', ...position() };
    });
  }
  if (s.architecture === 'favela') return [];

  let labels;
  if (isChinese) {
    if (s.kind === 'capital') labels = ['Inner Palace', 'Spirit Market', 'East Gate Ward', s.isCoastal ? 'Jade Wharf' : 'Academy Precinct'];
    else if (s.kind === 'port') labels = ['River Wharf', 'Salt Guild', 'Lantern Docks'];
    else if (s.kind === 'sanctuary' || s.kind === 'fortress') labels = ['Mountain Gate', 'Dao Hall', 'Sword Terrace'];
    else labels = ['Tea Market', 'Stone Courtyard', 'Artisan Ward'];
  } else {
    if (s.kind === 'capital') labels = ['Citadel Keep', 'Grand Market', 'Old Quarter', s.isCoastal ? 'Harbor Docks' : 'Artisan Ward'];
    else if (s.kind === 'port') labels = ['Shipyards', 'Customs Quay', 'Sailors Quarter'];
    else if (s.kind === 'fortress' || s.kind === 'sanctuary') labels = ['Inner Keep', 'Garrison Yard', 'Outer Gate'];
    else labels = ['Market Square', 'Guild Quarter', 'Old Gate'];
  }

  const out = [];
  for (let i = 0; i < labels.length; i++) {
    const ang = angles[i % angles.length] + ((s.px + s.py) % 7) * 0.14;
    const qx = clamp(s.x + Math.cos(ang) * dist, 0.02, 0.98);
    const qy = clamp(s.y + Math.sin(ang) * dist, 0.02, 0.98);
    const qi = Math.round(qy * (h - 1)) * w + Math.round(qx * (w - 1));
    if (!landMask[qi] && !/wharf|docks|quay|shipyards/i.test(labels[i])) continue;
    out.push({ id: `${s.id}_q${i}`, name: labels[i], type: 'quarter', x: qx, y: qy });
  }
  return out;
}

function buildLocalLane(terrain, a, b) {
  const { width: w, height: h, landMask } = terrain;
  const pts = [];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const steps = Math.max(12, Math.min(36, Math.ceil(len / 0.005)));
  const bend = (((a.px * 31 + b.py * 17) % 11) - 5) * 0.0032;
  const nx = -dy / len;
  const ny = dx / len;
  let waterCount = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arch = 4 * t * (1 - t) * bend;
    const x = clamp(a.x + dx * t + nx * arch, 0.01, 0.99);
    const y = clamp(a.y + dy * t + ny * arch, 0.01, 0.99);
    const idx = Math.round(y * (h - 1)) * w + Math.round(x * (w - 1));
    const isWater = !landMask[idx];
    if (isWater) waterCount++;
    pts.push({ x, y, isWater });
  }
  const distanceKm = Math.max(8, Math.round(len * 480));
  const kind = waterCount > Math.max(2, steps * 0.25) ? 'sea' : 'lane';
  const travelMinutes = Math.max(15, Math.round((distanceKm / (kind === 'sea' ? 12 : 5.5)) * 60));
  return { fromId: a.id, toId: b.id, kind, tier: 2, distanceKm, travelMinutes, points: pts };
}

function generateGeopolitics(blueprint, terrain) {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, biome, distToOcean } = terrain;
  const n = w * h;
  const rng = createRng(blueprint.seed ^ 0x77b4d9);
  const coastThresh = w * 0.014;
  const isChinese = blueprint.style === 'xianxia' || blueprint.landform === 'karst_peaks';
  const urbanDensity = blueprint.urbanDensity || 'explicit';

  // 1. Strictly clone ONLY explicitly supplied realms (ZERO unrequested factions/alliances/wars!)
  const realms = (blueprint.realms || []).map((r, i) => ({
    ...r,
    index: i + 1,
    rgb: hexToRgb(r.color),
    relations: { ...(r.relations || {}) },
    provinceCount: 0,
    label: null,
  }));

  // 2. Place all explicitly named settlements / landmarks first (Tier 1)
  const settlements = [];
  const takenSites = [];
  const usedNames = new Set();

  for (const s of blueprint.settlements || []) {
    const realm = realms.find((r) => r.id === s.realmId) || null;
    const anchor = s.anchor || realm?.anchor || { x: 0.5, y: 0.5 };
    const site = findBestSite(terrain, anchor, {
      coastal: s.coastal || s.kind === 'port',
      mountain: s.mountain || s.kind === 'fortress' || s.kind === 'pass' || s.kind === 'sanctuary',
      minSpacing: s.kind === 'capital' ? 0.07 : 0.045,
    }, takenSites);
    takenSites.push(site);
    usedNames.add(s.name.toLowerCase());

    const idx = site.py * w + site.px;
    settlements.push({
      ...s,
      description: s.description || s.lore || '',
      children: s.children || s.districts || [],
      tier: 1,
      px: site.px,
      py: site.py,
      x: site.px / (w - 1),
      y: site.py / (h - 1),
      elevation: elevation[idx],
      isCoastal: distToOcean[idx] <= coastThresh,
      biome: BIOME_NAMES[biome[idx]] || 'Highlands',
    });
  }

  // 2b. Fulfill explicit urbanDensity / requestedCityCount ("busy empire with many cities", "20 cities", etc.)
  // Never fabricates settlements when urbanDensity === 'explicit' (e.g. AllSim or strict physical specs!)
  const requestedCount = blueprint.requestedCityCount || 0;
  const densityPlan = {
    explicit:   { major: 0,  local: 0 },
    sparse:     { major: 2,  local: 9 },
    moderate:   { major: 5,  local: 20 },
    busy:       { major: 11, local: 38 },
    metropolis: { major: 16, local: 54 },
  }[urbanDensity] || { major: 0, local: 0 };

  const targetMajor = urbanDensity === 'explicit'
    ? settlements.length
    : Math.max(settlements.length, requestedCount || densityPlan.major);
  const targetLocal = urbanDensity === 'explicit' ? 0 : densityPlan.local;

  const pickNextName = (pool, fallbackPrefix, count) => {
    for (let attempt = 0; attempt < pool.length * 2; attempt++) {
      const idx = Math.floor(rng.next() * pool.length);
      const name = pool[idx];
      if (!usedNames.has(name.toLowerCase())) {
        usedNames.add(name.toLowerCase());
        return name;
      }
    }
    return `${fallbackPrefix} ${count}`;
  };

  // Regional human-geography density field: clusters civilization along fertile valleys & harbors while leaving wild forests/moors natural!
  const popNoise = createNoise2D(blueprint.seed ^ 0x41c64e6d);

  const pickHabitableSite = (opts, minSpacingNorm) => {
    const minSpPx = minSpacingNorm * w;
    const step = Math.max(3, Math.round(w / 84));
    let best = null;
    let bestScore = -1e9;
    for (let y = step * 3; y < h - step * 3; y += step) {
      for (let x = step * 3; x < w - step * 3; x += step) {
        const i = y * w + x;
        if (!landMask[i]) continue;
        const alt = (elevation[i] - seaLevel) / (1 - seaLevel);
        if (opts.kind !== 'watchtower' && opts.kind !== 'mine' && opts.kind !== 'ruin' && alt > 0.48) continue;

        let tooClose = false;
        let minExisting = 1e9;
        for (const t of takenSites) {
          const d = Math.hypot(t.px - x, t.py - y);
          if (d < minSpPx) { tooClose = true; break; }
          if (d < minExisting) minExisting = d;
        }
        if (tooClose) continue;

        const isCoast = distToOcean[i] <= coastThresh * 1.3;
        const b = biome[i];
        const nx = (x / (w - 1)) * 2 - 1;
        const ny = (y / (h - 1)) * 2 - 1;
        const popCluster = popNoise.fbm(nx * 2.1 + 1.7, ny * 2.1 - 2.4, 2) * 1.85;
        let score = rng.next() * 0.72 + popCluster;

        if (opts.wantCoastal) {
          score += isCoast ? 4.8 : -(distToOcean[i] / w) * 26;
          score += riverFlux[i] * 3.5; // River mouths / estuaries make prime historical ports!
          score -= alt * 3.2;
        } else if (opts.kind === 'watchtower' || opts.kind === 'mine') {
          score += alt > 0.18 && alt < 0.56 ? 2.6 : -Math.abs(alt - 0.30) * 4.2;
        } else if (opts.kind === 'abbey') {
          score += (alt > 0.12 && alt < 0.36 ? 2.2 : 0) + (b === BIOMES.TEMPERATE_FOREST ? 1.4 : 0);
        } else if (opts.kind === 'mill') {
          score += riverFlux[i] * 6.5 + (b === BIOMES.GRASSLAND ? 1.8 : 0) - alt * 3.0;
        } else if (opts.kind === 'ruin') {
          score += (alt > 0.14 && alt < 0.44 ? 2.0 : 0) - popCluster * 1.1; // Ruins sit in wilder outskirts!
        } else {
          // Fertile river valleys, confluences & heartland basins drive natural human geography!
          const distCenter = Math.hypot(x / w - 0.5, y / h - 0.5);
          score += riverFlux[i] * 5.8 - (isCoast ? 0.55 : 0) - alt * 4.0 + (opts.wantInland ? (0.42 - distCenter) * 2.4 : 0);
          if (b === BIOMES.GRASSLAND) score += 1.4;
          if (b === BIOMES.TEMPERATE_FOREST) score += 0.55;
          if (b === BIOMES.DESERT || b === BIOMES.SNOW_PEAK || b === BIOMES.VOLCANIC_ASH) score -= 2.6;
        }
        if (opts.nearSite) {
          const dNear = Math.hypot(x - opts.nearSite.px, y - opts.nearSite.py) / w;
          const prefR = opts.prefDist ?? 0.068;
          score -= Math.abs(dNear - prefR) * 16.0;
        } else if (minExisting < 1e8) {
          // Gentle anti-clumping without forcing an artificial uniform Voronoi dot grid!
          score += Math.min(0.16, minExisting / w) * 1.65;
        }

        if (score > bestScore) { bestScore = score; best = { px: x, py: y }; }
      }
    }
    return best;
  };

  const majorPool = isChinese ? CHINESE_MAJOR : WESTERN_MAJOR;
  const localPool = isChinese ? CHINESE_LOCAL : WESTERN_LOCAL;
  const hasCapital = settlements.some((s) => s.kind === 'capital');

  for (let m = settlements.length; m < targetMajor; m++) {
    const isFirstCap = !hasCapital && m === 0 && realms.length > 0;
    const wantCoastal = !isFirstCap && (m % 3 === 1);
    const wantInland = isFirstCap || !wantCoastal;
    const kind = isFirstCap ? 'capital' : wantCoastal ? 'port' : (m % 5 === 4 ? 'fortress' : 'city');
    const site = pickHabitableSite({ wantCoastal, wantInland, kind }, targetMajor >= 14 ? 0.072 : 0.088);
    if (!site) break;
    takenSites.push(site);
    const idx = site.py * w + site.px;
    const isCoast = distToOcean[idx] <= coastThresh * 1.4;
    const resolvedKind = isFirstCap ? 'capital' : (isCoast && kind !== 'fortress' ? 'port' : kind);
    const name = pickNextName(majorPool, 'City', m + 1);
    settlements.push({
      id: `city_${m + 1}`,
      name,
      kind: resolvedKind,
      tier: 1,
      realmId: realms.length === 1 ? realms[0].id : null,
      px: site.px,
      py: site.py,
      x: site.px / (w - 1),
      y: site.py / (h - 1),
      elevation: elevation[idx],
      isCoastal: isCoast,
      biome: BIOME_NAMES[biome[idx]] || 'Plains & Steppe',
      population: null,
      description: resolvedKind === 'capital'
        ? `Imperial seat and walled administrative center set across fertile ${BIOME_NAMES[biome[idx]] || 'valleys'}.`
        : resolvedKind === 'port'
          ? 'Busy coastal trade harbor with shipyards, warehouses, and maritime approaches.'
          : resolvedKind === 'fortress'
            ? 'Walled citadel commanding the approaches across the surrounding province.'
            : 'Thriving regional city surrounded by cultivated fields and trade roads.',
    });
  }

  // Place rich Tier-2 rural hierarchy: market towns, farming villages, hamlets, windmills, abbeys, watchtowers, mines & ruins!
  const majorHubs = settlements.filter((s) => s.tier === 1);
  const ruralKinds = ['town', 'village', 'village', 'hamlet', 'mill', 'town', 'village', 'abbey', 'hamlet', 'watchtower', 'village', 'mine', 'mill', 'ruin'];
  for (let l = 0; l < targetLocal; l++) {
    const hub = majorHubs.length ? majorHubs[l % majorHubs.length] : null;
    const kind = ruralKinds[l % ruralKinds.length];
    const wantCoastal = (kind === 'village' || kind === 'hamlet') && l % 5 === 2;
    const prefDist = kind === 'town' ? 0.082 : kind === 'mill' || kind === 'hamlet' ? 0.048 : 0.068;
    const minSp = kind === 'hamlet' || kind === 'mill' ? 0.032 : 0.038;
    const site = pickHabitableSite({
      wantCoastal,
      kind,
      prefDist,
      nearSite: l < majorHubs.length * 3 ? hub : null,
    }, minSp);
    if (!site) break;
    takenSites.push(site);
    const idx = site.py * w + site.px;
    const isCoast = distToOcean[idx] <= coastThresh * 1.3;
    const name = pickNextName(localPool, kind === 'town' ? 'Town' : 'Hamlet', l + 1);
    settlements.push({
      id: `local_${l + 1}`,
      name,
      kind,
      tier: 2,
      parentHubId: hub?.id || null,
      realmId: realms.length === 1 ? realms[0].id : null,
      px: site.px,
      py: site.py,
      x: site.px / (w - 1),
      y: site.py / (h - 1),
      elevation: elevation[idx],
      isCoastal: isCoast,
      biome: BIOME_NAMES[biome[idx]] || 'Plains & Steppe',
      population: null,
      description: kind === 'watchtower'
        ? 'Frontier signal watchtower overlooking surrounding roads and valleys.'
        : kind === 'mine'
          ? 'Hillside quarry and mining settlement supplying stone and ore to nearby cities.'
          : kind === 'mill'
            ? 'Grain mill and surrounding farmsteads grinding harvests from valley fields.'
            : kind === 'abbey'
              ? 'Quiet hillside abbey and scriptorium overlooking wooded terraces.'
              : kind === 'ruin'
                ? 'Weathered ancient stonework standing among wild overgrowth.'
                : kind === 'town'
                  ? 'Regional market town connecting farming villages along local roads.'
                  : kind === 'hamlet'
                    ? 'Small cluster of rural cottages and orchards tucked off the main road.'
                    : isCoast ? 'Coastal fishing village nestled along a sheltered cove.' : 'Agricultural village surrounded by fields and pastures.',
    });
  }

  // Attach zoom-revealed City Quarters (Tier 3: visible ONLY on deep close-up zoom!) to major hubs & AllSim cities
  for (const s of settlements) {
    s.architecture ??= blueprint.architecture;
    if (s.tier === 1 && (s.kind === 'capital' || s.kind === 'city' || s.kind === 'port' || s.kind === 'fortress' || s.kind === 'sanctuary' || s.children?.length)) {
      s.quarters = buildCityQuarters(s, isChinese, terrain);
    } else {
      s.quarters = [];
    }
  }

  // 3. Build Geopolitical Territory Partition ONLY if realms were explicitly instructed!
  const provinceMap = new Uint8Array(n);
  let provinces = [];

  if (realms.length > 0) {
    const seeds = [];
    const seededRealmIds = new Set();

    for (const s of settlements.filter((x) => x.tier === 1)) {
      if (s.realmId) {
        seeds.push({ px: s.px, py: s.py, settlement: s, preferredRealmId: s.realmId, isAnchor: s.kind === 'capital' || !seededRealmIds.has(s.realmId) });
        seededRealmIds.add(s.realmId);
      }
    }
    for (const r of realms) {
      if (!seededRealmIds.has(r.id)) {
        const site = findBestSite(terrain, r.anchor || { x: 0.5, y: 0.5 }, {
          coastal: r.coastalPreference,
          mountain: r.mountainPreference,
          minSpacing: 0.07,
        }, takenSites);
        takenSites.push(site);
        seeds.push({ px: site.px, py: site.py, settlement: null, preferredRealmId: r.id, isAnchor: true });
      }
    }

    const targetSubdivisions = clamp(Math.max(seeds.length + 14, realms.length * 7), seeds.length, 48);
    const landCells = [];
    const sampleStep = Math.max(3, Math.round(w / 72));
    for (let y = sampleStep * 2; y < h - sampleStep * 2; y += sampleStep) {
      for (let x = sampleStep * 2; x < w - sampleStep * 2; x += sampleStep) {
        if (landMask[y * w + x]) landCells.push([x, y]);
      }
    }
    const minSubDist = w * 0.065;
    let attempts = 0;
    while (seeds.length < targetSubdivisions && landCells.length > 0 && attempts++ < 90) {
      let bestCand = null;
      let bestMinD = -1;
      for (let t = 0; t < 14; t++) {
        const cand = rng.pick(landCells);
        let minD = 1e9;
        for (const sd of seeds) {
          const d = Math.hypot(sd.px - cand[0], sd.py - cand[1]);
          if (d < minD) minD = d;
        }
        if (minD > bestMinD) { bestMinD = minD; bestCand = cand; }
      }
      if (!bestCand || bestMinD < minSubDist) break;
      seeds.push({ px: bestCand[0], py: bestCand[1], settlement: null, preferredRealmId: null, isAnchor: false });
    }

    // Fast 512x512 Organic Cost-Weighted Geodesic Watershed Flood-Fill!
    const borderNoise = createNoise2D(blueprint.seed ^ 0x3f8a21);
    const costMap = new Float32Array(n).fill(1e9);
    const heap = new FastMinHeap(Math.min(n, 131072));

    seeds.forEach((sd, idx) => {
      const pIndex = idx + 1;
      const cell = sd.py * w + sd.px;
      if (landMask[cell]) {
        provinceMap[cell] = pIndex;
        costMap[cell] = 0;
        heap.push(0, cell);
      }
    });

    // Precompute organic noise cost once per land pixel (8x faster than evaluating inside inner neighbor loop!)
    const noiseScale = 14.0 / w;
    const orgField = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const ny = y * noiseScale;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (landMask[idx]) {
          orgField[idx] = 0.45 + Math.max(0, borderNoise.noise(x * noiseScale, ny) + 0.55) * 1.45;
        }
      }
    }

    const N8 = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
    while (heap.size > 0) {
      const cur = heap.pop();
      const cx = cur % w;
      const cy = (cur / w) | 0;
      const curCost = costMap[cur];
      const curProv = provinceMap[cur];
      const curElev = elevation[cur];

      for (let d = 0; d < 8; d++) {
        const nx = cx + N8[d][0];
        const ny = cy + N8[d][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const ni = ny * w + nx;
        if (!landMask[ni]) continue;

        const dh = Math.abs(elevation[ni] - curElev);
        const alt = Math.max(0, (elevation[ni] - seaLevel) / (1 - seaLevel));
        const stepCost = N8[d][2] * (orgField[ni] + dh * 42.0 + (alt > 0.42 ? (alt - 0.42) * 5.6 : 0) + riverFlux[ni] * 4.5);
        const nc = curCost + stepCost;
        if (nc < costMap[ni]) {
          costMap[ni] = nc;
          provinceMap[ni] = curProv;
          heap.push(nc, ni);
        }
      }
    }

    // Assign any isolated land islands to nearest seed
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (landMask[i] && provinceMap[i] === 0 && seeds.length > 0) {
          let bestIdx = 1;
          let bestD = 1e9;
          for (let k = 0; k < seeds.length; k++) {
            const d = Math.hypot(seeds[k].px - x, seeds[k].py - y);
            if (d < bestD) { bestD = d; bestIdx = k + 1; }
          }
          provinceMap[i] = bestIdx;
        }
      }
    }

    // 1 pass of fast 3x3 cellular border smoothing (keeps crisp organic curving boundaries)
    const smoothBuf = new Uint8Array(provinceMap);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (!landMask[i]) continue;
        const cur = provinceMap[i];
        // Quick skip interior pixels (huge speed win on 512x512!)
        if (provinceMap[i - 1] === cur && provinceMap[i + 1] === cur && provinceMap[i - w] === cur && provinceMap[i + w] === cur) continue;
        let bestId = cur;
        let bestCnt = 0;
        let same = 0;
        const counts = new Map();
        for (let dy = -1; dy <= 1; dy++) {
          const rOff = (y + dy) * w;
          for (let dx = -1; dx <= 1; dx++) {
            const nid = provinceMap[rOff + x + dx];
            if (!nid) continue;
            if (nid === cur) same++;
            const c = (counts.get(nid) || 0) + 1;
            counts.set(nid, c);
            if (c > bestCnt) { bestCnt = c; bestId = nid; }
          }
        }
        if (bestId !== cur && bestCnt >= 5 && same <= 3) smoothBuf[i] = bestId;
      }
    }
    provinceMap.set(smoothBuf);

    // Build Subdivision Metadata & Adjacency
    provinces = seeds.map((sd, idx) => ({
      id: `prov_${idx + 1}`,
      index: idx + 1,
      name: sd.settlement ? sd.settlement.name : `District ${idx + 1}`,
      realmId: sd.preferredRealmId || null,
      capitalSettlementId: sd.settlement?.id || null,
      isRealmAnchor: !!sd.isAnchor,
      cx: sd.px / (w - 1),
      cy: sd.py / (h - 1),
      area: 0,
      sumX: 0,
      sumY: 0,
      avgElevation: 0,
      coastal: false,
      neighbors: new Set(),
      contested: false,
    }));

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const pid = provinceMap[i];
        if (!pid) continue;
        const p = provinces[pid - 1];
        p.area++;
        p.sumX += x / (w - 1);
        p.sumY += y / (h - 1);
        p.avgElevation += elevation[i];
        if (distToOcean[i] <= coastThresh) p.coastal = true;
        if (x + 1 < w) {
          const right = provinceMap[i + 1];
          if (right && right !== pid) { p.neighbors.add(right); provinces[right - 1].neighbors.add(pid); }
        }
        if (y + 1 < h) {
          const down = provinceMap[i + w];
          if (down && down !== pid) { p.neighbors.add(down); provinces[down - 1].neighbors.add(pid); }
        }
      }
    }

    for (const p of provinces) {
      if (p.area > 0) { p.cx = p.sumX / p.area; p.cy = p.sumY / p.area; p.avgElevation /= p.area; }
      const ci = clamp(Math.round(p.cy * (h - 1)), 0, h - 1) * w + clamp(Math.round(p.cx * (w - 1)), 0, w - 1);
      p.biome = BIOME_NAMES[biome[ci]] || 'Highlands';
      p.neighborIds = [...p.neighbors];
      delete p.sumX; delete p.sumY;
    }

    // Expand ONLY the explicitly supplied realms outward across contiguous natural basins
    const provDist = new Float32Array(provinces.length + 1).fill(1e9);
    const realmHeap = new FastMinHeap(256);
    const realmById = new Map(realms.map((r) => [r.id, r]));

    for (const p of provinces) {
      if (p.realmId && realmById.has(p.realmId)) {
        provDist[p.index] = 0;
        realmHeap.push(0, p.index);
      }
    }

    while (realmHeap.size > 0) {
      const pid = realmHeap.pop();
      const p = provinces[pid - 1];
      const r = realmById.get(p.realmId);
      const powerScale = 1.15 - clamp((r?.power ?? 6) / 18, 0.1, 0.55);

      for (const nid of p.neighborIds) {
        const np = provinces[nid - 1];
        if (np.isRealmAnchor && np.realmId && np.realmId !== p.realmId) continue;
        const d = Math.hypot(np.cx - p.cx, np.cy - p.cy);
        const elevPenalty = Math.abs(np.avgElevation - p.avgElevation) * 2.4;
        const nc = provDist[pid] + (d + 0.025 + elevPenalty) * powerScale;
        if (nc < provDist[nid]) {
          provDist[nid] = nc;
          np.realmId = p.realmId;
          realmHeap.push(nc, nid);
        }
      }
    }

    // Disconnected islands belong to nearest declared realm only if within reasonable maritime reach
    for (const p of provinces) {
      if (!p.realmId && realms.length > 0) {
        let bestR = realms[0];
        let bestD = 1e9;
        for (const r of realms) {
          const d = Math.hypot((r.anchor?.x ?? 0.5) - p.cx, (r.anchor?.y ?? 0.5) - p.cy);
          if (d < bestD) { bestD = d; bestR = r; }
        }
        p.realmId = bestR.id;
      }
    }

    for (const s of settlements) {
      const pid = provinceMap[s.py * w + s.px];
      s.provinceIndex = pid;
      s.provinceId = pid > 0 ? provinces[pid - 1].id : null;
      if (!s.realmId && pid > 0) s.realmId = provinces[pid - 1].realmId;
    }
  }

  // 4. Trace Primary Imperial Highways (Tier 1) + Winding Terrain-Following Country Lanes (Tier 2) + River Bridges!
  const roadCtx = createRoadCostContext(terrain, blueprint.seed);
  const routes = [];
  const routePairs = new Set();
  const addRoute = (a, b, mode = 'auto', tier = 1) => {
    if (!a || !b || a.id === b.id) return;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (routePairs.has(key)) return;
    routePairs.add(key);
    if (tier === 2) {
      const tracedLane = traceRouteAStar(terrain, a, b, 'lane', roadCtx);
      routes.push(tracedLane || buildLocalLane(terrain, a, b));
      return;
    }
    const traced = traceRouteAStar(terrain, a, b, mode, roadCtx);
    if (traced) {
      traced.tier = 1;
      routes.push(traced);
    }
  };

  const findSettlementByName = (name) => {
    const low = String(name || '').toLowerCase();
    return settlements.find((s) => s.name.toLowerCase() === low)
      || settlements.find((s) => s.name.toLowerCase().includes(low) || low.includes(s.name.toLowerCase()));
  };
  for (const er of blueprint.explicitRoutes || []) {
    const a = er.fromId ? settlements.find(s => s.id === er.fromId) : findSettlementByName(er.fromName);
    const b = er.toId ? settlements.find(s => s.id === er.toId) : findSettlementByName(er.toName);
    if (a && b) {
      const index = routes.length;
      addRoute(a, b, er.kind || 'auto', 1);
      if (routes[index] && Number.isFinite(er.travelMinutes) && er.travelMinutes >= 0) {
        routes[index].travelMinutes = er.travelMinutes;
      }
    }
  }

  const tier1 = settlements.filter((s) => s.tier === 1);
  const tier2 = settlements.filter((s) => s.tier === 2);

  if (blueprint.connectSettlements && tier1.length >= 2) {
    const inTree = new Set([tier1[0].id]);
    while (inTree.size < tier1.length) {
      let bestA = null, bestB = null, bestD = 1e9;
      for (const a of tier1) {
        if (!inTree.has(a.id)) continue;
        for (const b of tier1) {
          if (inTree.has(b.id)) continue;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < bestD) { bestD = d; bestA = a; bestB = b; }
        }
      }
      if (!bestB) break;
      inTree.add(bestB.id);
      addRoute(bestA, bestB, bestA.isCoastal && bestB.isCoastal && bestD > 0.28 ? 'sea' : 'auto', 1);
    }

    // Add organic regional trade loops in busy / metropolis worlds (shared trunks keep branches natural!)
    if (urbanDensity === 'busy' || urbanDensity === 'metropolis') {
      const extraLinks = urbanDensity === 'metropolis' ? 6 : 4;
      let added = 0;
      for (let i = 0; i < tier1.length && added < extraLinks; i++) {
        const a = tier1[i];
        let bestB = null;
        let bestD = 0.26;
        for (let j = i + 1; j < tier1.length; j++) {
          const b = tier1[j];
          const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
          if (routePairs.has(key)) continue;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < bestD) { bestD = d; bestB = b; }
        }
        if (bestB) {
          addRoute(a, bestB, a.isCoastal && bestB.isCoastal && bestD > 0.20 ? 'sea' : 'auto', 1);
          added++;
        }
      }
    }
  }

  // Place Wayside Crossroads Inns along long imperial land highways (ONLY when urbanDensity !== 'explicit')
  if (urbanDensity !== 'explicit') {
    const innNames = isChinese
      ? ['Stone Pavilion Inn', 'Pine Post House', 'Red Lantern Post', 'Willow Rest Inn', 'Cloud Tea House', 'River Bend Inn']
      : ['King\'s Cross Inn', 'Old Oak Tavern', 'Red Stag Post', 'Wayfarer\'s Rest', 'Stonebridge Inn', 'Green Man Post'];
    let innIdx = 0;
    for (const r of routes) {
      if (innIdx >= 5) break;
      if (r.tier !== 1 || r.kind === 'sea' || r.distanceKm < 240 || r.points.length < 16) continue;
      const midPt = r.points[Math.floor(r.points.length * 0.5)];
      if (midPt.isWater) continue;
      const px = clamp(Math.round(midPt.x * (w - 1)), 1, w - 2);
      const py = clamp(Math.round(midPt.y * (h - 1)), 1, h - 2);
      if (settlements.some((s) => Math.hypot(s.x - midPt.x, s.y - midPt.y) < 0.048)) continue;
      const idx = py * w + px;
      const pid = provinceMap[idx];
      const name = pickNextName(innNames, 'Waystation', innIdx + 1);
      settlements.push({
        id: `inn_${innIdx + 1}`,
        name,
        kind: 'inn',
        tier: 2,
        realmId: realms.length === 1 ? realms[0].id : (pid > 0 ? provinces[pid - 1]?.realmId : null),
        provinceIndex: pid,
        provinceId: pid > 0 ? provinces[pid - 1]?.id : null,
        px,
        py,
        x: midPt.x,
        y: midPt.y,
        elevation: elevation[idx],
        isCoastal: false,
        biome: BIOME_NAMES[biome[idx]] || 'Plains & Steppe',
        population: null,
        quarters: [],
        description: 'Wayside coaching inn and horse-change post serving caravans along the imperial highway.',
      });
      innIdx++;
    }
  }

  // Secondary Tier-2 winding terrain-following country lanes connecting towns, villages, mills & abbeys into the highway trunk!
  for (const loc of tier2) {
    if (loc.kind === 'ruin') continue; // Ancient ruins sit off-road in wild terrain!
    let nearest = null;
    let bestD = 1e9;
    // Allow villages to connect to nearby market towns as well as major hubs for authentic rural branching!
    const targets = loc.kind === 'town' ? tier1 : settlements.filter((x) => x.id !== loc.id && (x.tier === 1 || x.kind === 'town'));
    for (const hub of targets) {
      const d = Math.hypot(hub.x - loc.x, hub.y - loc.y);
      if (d < bestD) { bestD = d; nearest = hub; }
    }
    if (nearest) addRoute(loc, nearest, 'lane', 2);
  }

  // Detect River Bridges wherever traced roads cross rivers (revealed on mid/close zoom!)
  const bridges = [];
  for (const route of routes) {
    if (route.kind === 'sea') continue;
    const pts = route.points;
    for (let i = 1; i < pts.length - 1; i++) {
      const pt = pts[i];
      if (pt.isWater) continue;
      const px = clamp(Math.round(pt.x * (w - 1)), 0, w - 1);
      const py = clamp(Math.round(pt.y * (h - 1)), 0, h - 1);
      if (riverFlux[py * w + px] > 0.14) {
        if (!bridges.some((br) => Math.hypot(br.x - pt.x, br.y - pt.y) < 0.032)) {
          const angle = Math.atan2(pts[i + 1].y - pts[i - 1].y, pts[i + 1].x - pts[i - 1].x);
          bridges.push({ x: pt.x, y: pt.y, angle, tier: route.tier || 1 });
        }
      }
    }
  }

  // 5. GPU Urban Architecture (True Asymmetric Star-Ribbon Multi-Nucleus Cities + Road-Gate Faubourgs!), Farmlands & Roads!
  const settlementHeat = new Float32Array(n);
  const urbanCore = new Float32Array(n);
  const farmField = new Float32Array(n);
  const roadMask = new Float32Array(n);
  const scaleR = w / 256;
  const farmNoise = createNoise2D(blueprint.seed ^ 0x52c4a1);
  const urbanNoise = createNoise2D(blueprint.seed ^ 0x9e3779);

  // Collect actual incoming road tangent angles per settlement so suburban sprawl arms grow along REAL roads!
  const roadAngles = new Map();
  const pushRoadAng = (sid, ax, ay, bx, by) => {
    if (!roadAngles.has(sid)) roadAngles.set(sid, []);
    const arr = roadAngles.get(sid);
    if (arr.length < 6) arr.push(Math.atan2(by - ay, bx - ax));
  };

  // Stamp roadMask FIRST so organic suburban ribbon sprawl naturally stretches along incoming highways!
  for (const r of routes) {
    if (r.kind === 'sea') continue;
    const pts = r.points;
    if (pts.length >= 2) {
      const iNear = Math.min(pts.length - 1, 3);
      pushRoadAng(r.fromId, pts[0].x, pts[0].y, pts[iNear].x, pts[iNear].y);
      const jNear = Math.max(0, pts.length - 4);
      pushRoadAng(r.toId, pts[pts.length - 1].x, pts[pts.length - 1].y, pts[jNear].x, pts[jNear].y);
    }
    const rStrength = r.tier === 1 ? 0.96 : 0.62;
    for (let k = 0; k < pts.length - 1; k++) {
      const ax = pts[k].x * (w - 1);
      const ay = pts[k].y * (h - 1);
      const bx = pts[k + 1].x * (w - 1);
      const by = pts[k + 1].y * (h - 1);
      const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) * 1.4));
      for (let st = 0; st <= steps; st++) {
        const t = st / steps;
        const px = Math.round(ax + (bx - ax) * t);
        const py = Math.round(ay + (by - ay) * t);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const x = px + ox;
            const y = py + oy;
            if (x < 0 || x >= w || y < 0 || y >= h) continue;
            const i = y * w + x;
            if (!landMask[i]) continue;
            const wgt = (ox === 0 && oy === 0) ? rStrength : rStrength * 0.48;
            if (wgt > roadMask[i]) roadMask[i] = wgt;
          }
        }
      }
    }
  }

  // Helper: local elevation gradient magnitude (keeps houses & farms off sheer cliffs!)
  const slopeAt = (x, y) => {
    const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1);
    const y0 = Math.max(0, y - 1), y1 = Math.min(h - 1, y + 1);
    return Math.hypot(elevation[y * w + x1] - elevation[y * w + x0], elevation[y1 * w + x] - elevation[y0 * w + x]) * scaleR;
  };

  for (let si = 0; si < settlements.length; si++) {
    const s = settlements[si];
    if (s.kind === 'ruin' || s.kind === 'watchtower' || s.kind === 'mine') continue;

    const isMajor = s.tier === 1;
    const strength = s.kind === 'capital' ? 1.0 : s.kind === 'city' ? 0.90 : s.kind === 'port' ? 0.86 : isMajor ? 0.72 : s.kind === 'town' ? 0.54 : 0.34;
    const baseCorePx = (s.kind === 'capital' ? 7.2 : s.kind === 'city' || s.kind === 'port' ? 5.2 : isMajor ? 4.4 : s.kind === 'town' ? 3.2 : 1.9) * scaleR;
    s.cityRadiusUv = (baseCorePx * 0.68) / w;
    const sprawlRad = Math.ceil(baseCorePx * 2.55);
    const glowRad = Math.ceil(baseCorePx * 2.2);
    const farmRad = s.kind === 'abbey' || s.kind === 'inn'
      ? Math.round(9 * scaleR)
      : Math.round((s.kind === 'capital' ? 36 : s.kind === 'city' || s.kind === 'port' ? 28 : s.kind === 'town' ? 22 : s.kind === 'mill' ? 19 : 14) * scaleR);

    // Build ASYMMETRIC MULTI-NUCLEUS + ROAD-RIBBON ARM lobes (zero circular cookies!)
    const incomingAngs = roadAngles.get(s.id) || [];
    s.roadAngles = incomingAngs;
    if (isMajor && (s.architecture === 'favela' || (s.architecture === 'medieval' && ['capital', 'city', 'town', 'port', 'fortress'].includes(s.kind)))) {
      s.district = planDistrict(s, terrain, blueprint.seed);
      // Rasterize the actual blocks for distant views instead of a concentric heat map.
      for (const b of s.district.buildings) {
        const i = Math.round(b.y * (h - 1)) * w + Math.round(b.x * (w - 1));
        if (!landMask[i]) continue;
        urbanCore[i] = Math.min(0.45, urbanCore[i] + 0.26);
        settlementHeat[i] = Math.min(1, settlementHeat[i] + 0.42);
      }
    }
    const subNuclei = [
      // Main walled historic core (slightly elongated & offset, never symmetric disk!)
      { ox: 0, oy: 0, rx: baseCorePx * 0.92, ry: baseCorePx * (s.kind === 'port' ? 0.56 : 0.72), ang: (si * 1.17 + s.px * 0.05) % Math.PI, wgt: 1.0 },
    ];
    // Add elongated road-gate faubourg arms stretching outward along REAL incoming roads!
    for (let ri = 0; ri < incomingAngs.length; ri++) {
      const a = incomingAngs[ri];
      const armReach = baseCorePx * (0.95 + ((si + ri) % 3) * 0.34);
      subNuclei.push({
        ox: Math.cos(a) * armReach,
        oy: Math.sin(a) * armReach,
        rx: baseCorePx * 0.88,
        ry: baseCorePx * 0.34,
        ang: a,
        wgt: 0.62,
      });
    }
    // Add 1-2 asymmetric satellite market/dock/suburb quarters if few roads attached
    if (subNuclei.length < 3 && (isMajor || s.kind === 'town')) {
      for (let k = 0; k < 2; k++) {
        const a = ((si * 2.13 + k * 2.41) % 6.283);
        const reach = baseCorePx * (0.78 + k * 0.32);
        subNuclei.push({
          ox: Math.cos(a) * reach,
          oy: Math.sin(a) * reach,
          rx: baseCorePx * 0.66,
          ry: baseCorePx * 0.40,
          ang: a + 0.5,
          wgt: 0.58,
        });
      }
    }

    if (s.architecture === 'favela' && s.district) continue;
    for (let dy = -sprawlRad; dy <= sprawlRad; dy++) {
      const sy = s.py + dy;
      if (sy < 1 || sy >= h - 1) continue;
      const row = sy * w;
      for (let dx = -sprawlRad; dx <= sprawlRad; dx++) {
        const sx = s.px + dx;
        if (sx < 1 || sx >= w - 1) continue;
        const i = row + sx;
        if (!landMask[i]) continue;

        const rPx = Math.hypot(dx, dy);
        if (rPx <= glowRad) {
          const glow = Math.exp(-(rPx * rPx) / (glowRad * glowRad * 0.20)) * strength;
          if (glow > settlementHeat[i]) settlementHeat[i] = glow;
        }

        // Evaluate irregular union of asymmetric historic core + elongated road-arm faubourgs
        let field = 0;
        for (let k = 0; k < subNuclei.length; k++) {
          const nb = subNuclei[k];
          const relX = dx - nb.ox;
          const relY = dy - nb.oy;
          const ca = Math.cos(-nb.ang);
          const sa = Math.sin(-nb.ang);
          const lx = (relX * ca - relY * sa) / nb.rx;
          const ly = (relX * sa + relY * ca) / nb.ry;
          const d2 = lx * lx + ly * ly;
          if (d2 < 1.35) {
            const v = Math.max(0, 1.0 - Math.sqrt(d2)) * nb.wgt;
            if (v > field) field = v;
          }
        }

        // Strong ribbon sprawl stretching 2.4x out along actual highways, riverbanks & harbors!
        const roadSprawl = (roadMask[i] > 0.14 && rPx < sprawlRad * 0.96)
          ? roadMask[i] * Math.pow(1 - rPx / sprawlRad, 1.1) * 0.58
          : 0;
        const shorePull = (s.isCoastal && distToOcean[i] < w * 0.015 && rPx < baseCorePx * 1.85)
          ? (1 - rPx / (baseCorePx * 1.85)) * 0.42
          : 0;
        const riverPull = (riverFlux[i] > 0.04 && riverFlux[i] < 0.36 && rPx < baseCorePx * 1.65)
          ? (1 - rPx / (baseCorePx * 1.65)) * 0.24
          : 0;

        let raw = Math.max(field, field * 0.65 + roadSprawl + shorePull + riverPull);
        if (raw <= 0.04) continue;

        // Organic distortion + carved green meadows/gardens along outer suburbs so edges break into detached cottages!
        const nWarp = urbanNoise.fbm(sx * 0.14 + si * 3.1, sy * 0.14 - si * 1.9, 2);
        const outerBreakup = raw < 0.52 ? clamp(0.68 + nWarp * 0.95, 0, 1.15) : (0.92 + nWarp * 0.20);
        const sl = slopeAt(sx, sy);
        const slopeKeep = 1.0 - clamp((sl - 0.022) / 0.038, 0, 1);

        const core = clamp(Math.pow(raw, 0.72) * outerBreakup * strength * (0.20 + 0.80 * slopeKeep), 0, 1);
        if (!s.district && core > urbanCore[i]) urbanCore[i] = core;
      }
    }

    if (farmRad > 0) {
      for (let dy = -farmRad; dy <= farmRad; dy++) {
        const sy = s.py + dy;
        if (sy < 1 || sy >= h - 1) continue;
        const row = sy * w;
        for (let dx = -farmRad; dx <= farmRad; dx++) {
          const sx = s.px + dx;
          if (sx < 1 || sx >= w - 1) continue;
          const i = row + sx;
          if (!landMask[i]) continue;
          const alt = (elevation[i] - seaLevel) / (1 - seaLevel);
          if (alt > 0.34) continue;
          const b = biome[i];
          if (b === BIOMES.DESERT || b === BIOMES.SNOW_PEAK || b === BIOMES.ALPINE_ROCK || b === BIOMES.VOLCANIC_ASH) continue;
          const sl = slopeAt(sx, sy);
          if (sl > 0.042) continue;
          const d = Math.hypot(dx, dy) / farmRad;
          if (d >= 1.0) continue;
          // Organic parish patches broken up by natural woodland copses & hillslopes
          const patch = clamp(0.58 + farmNoise.fbm(sx * 0.036, sy * 0.036, 2) * 0.72, 0, 1);
          const slopeAtten = 1.0 - clamp((sl - 0.014) / 0.028, 0, 1);
          const fVal = (1 - d * d) * patch * slopeAtten * (1 - clamp((alt - 0.14) / 0.20, 0, 1)) * (isMajor ? 0.96 : 0.78);
          if (fVal > farmField[i]) farmField[i] = fVal;
        }
      }
    }
  }

  const geopolitics = {
    realms,
    provinces,
    settlements,
    routes,
    bridges,
    provinceMap,
    settlementHeat,
    urbanCore,
    farmField,
    roadMask,
    realmMap: null,
    realmBorderNorm: null,
    provBorderNorm: null,
    warMaskNorm: null,
    findShortestSettlementPath(fromId, toId, discoveredOnly = false) {
      const adj = new Map();
      for (const r of routes) {
        if (discoveredOnly && r.discovered !== true) continue;
        if (!adj.has(r.fromId)) adj.set(r.fromId, []);
        if (!adj.has(r.toId)) adj.set(r.toId, []);
        adj.get(r.fromId).push({ to: r.toId, route: r, cost: r.travelMinutes });
        adj.get(r.toId).push({ to: r.fromId, route: r, cost: r.travelMinutes });
      }
      const dist = new Map([[fromId, 0]]);
      const prev = new Map();
      const q = [fromId];
      while (q.length) {
        q.sort((a, b) => dist.get(a) - dist.get(b));
        const cur = q.shift();
        if (cur === toId) break;
        for (const edge of adj.get(cur) || []) {
          const nd = dist.get(cur) + edge.cost;
          if (!dist.has(edge.to) || nd < dist.get(edge.to)) {
            dist.set(edge.to, nd);
            prev.set(edge.to, { from: cur, route: edge.route });
            q.push(edge.to);
          }
        }
      }
      if (!dist.has(toId)) return null;
      const hops = [];
      let cur = toId;
      let totalKm = 0;
      while (cur !== fromId) {
        const p = prev.get(cur);
        if (!p) break;
        hops.unshift(p.route);
        totalKm += p.route.distanceKm;
        cur = p.from;
      }
      return { fromId, toId, totalMinutes: dist.get(toId), totalKm, routes: hops };
    },
  };

  return recomputeBorderFields(geopolitics, terrain);
}



// ======== src/core/allsim-adapter.js ========
// First-Class AllSim Adapter: converts an AllSim Run state directly into a living 3D ATLAS world!
// Ingests world/geography.json, world/settlements.json, world/factions.json,
// time/clock.json, and actors/places_known.json (driving real-time Fog of War!).




// Deterministic force-directed spatial embedding of AllSim's location graph using travelMinutes as spring length
function embedAllSimLocations(topLocations, seed) {
  const rng = createRng(seed ^ 0x9b31c2);
  const ids = Object.keys(topLocations);
  const pos = new Map();

  // Initialize along a golden-angle spiral for deterministic non-overlapping start
  ids.forEach((id, i) => {
    const angle = i * 2.399963 + rng.range(-0.15, 0.15);
    const rad = 0.12 + 0.24 * Math.sqrt((i + 0.5) / Math.max(1, ids.length));
    pos.set(id, {
      x: clamp(0.5 + Math.cos(angle) * rad, 0.16, 0.84),
      y: clamp(0.5 + Math.sin(angle) * rad, 0.16, 0.84),
      vx: 0,
      vy: 0,
    });
  });

  // Collect edges between top-level locations
  const edges = [];
  for (const id of ids) {
    const loc = topLocations[id];
    for (const c of loc.connections || []) {
      if (pos.has(c.to) && id < c.to) {
        const mins = Math.max(15, Number(c.travelMinutes) || 90);
        // Logarithmic distance mapping: 30m -> ~0.13, 180m -> ~0.24, 360m -> ~0.31
        const targetDist = clamp(0.08 + Math.log10(mins / 12 + 1) * 0.16, 0.11, 0.38);
        edges.push({ a: id, b: c.to, targetDist, mode: c.mode || 'road' });
      }
    }
  }

  // 140 iterations of spring-electrical relaxation
  for (let iter = 0; iter < 140; iter++) {
    const cool = 1 - iter / 160;
    // Repulsion between all pairs
    for (let i = 0; i < ids.length; i++) {
      const pa = pos.get(ids[i]);
      for (let j = i + 1; j < ids.length; j++) {
        const pb = pos.get(ids[j]);
        let dx = pb.x - pa.x;
        let dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const rep = (0.018 / (d * d + 0.01)) * 0.014;
        dx /= d;
        dy /= d;
        pa.vx -= dx * rep;
        pa.vy -= dy * rep;
        pb.vx += dx * rep;
        pb.vy += dy * rep;
      }
    }
    // Spring attraction along travel routes
    for (const e of edges) {
      const pa = pos.get(e.a);
      const pb = pos.get(e.b);
      let dx = pb.x - pa.x;
      let dy = pb.y - pa.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const diff = (d - e.targetDist) * 0.16;
      dx /= d;
      dy /= d;
      pa.vx += dx * diff;
      pa.vy += dy * diff;
      pb.vx -= dx * diff;
      pb.vy -= dy * diff;
    }
    // Mild centering pull & velocity integration
    for (const id of ids) {
      const p = pos.get(id);
      p.vx += (0.5 - p.x) * 0.015;
      p.vy += (0.5 - p.y) * 0.015;
      p.x = clamp(p.x + p.vx * cool * 0.45, 0.14, 0.86);
      p.y = clamp(p.y + p.vy * cool * 0.45, 0.14, 0.86);
      p.vx *= 0.65;
      p.vy *= 0.65;
    }
  }
  return pos;
}

/**
 * Compute a smooth 256x256 Fog-of-War visibility grid from known/visited locations.
 * Returns Float32Array in [0..1]:
 *   1.0 = visited / clearly charted
 *   0.52 = heard of / rumored outline
 *   0.0 = Terra Incognita (covered in drifting fog/clouds)
 */
function computeFogField(terrain, settlements, { knownIds = null, visitedIds = null, playerLocationId = null, visitedOnly = false } = {}) {
  const { width: w, height: h } = terrain;
  const fog = new Float32Array(w * h);

  if (!visitedOnly && !knownIds && !visitedIds) {
    fog.fill(1.0);
    return fog;
  }

  const visited = new Set(visitedIds || []);
  const known = new Set([...(knownIds || []), ...visited]);
  if (playerLocationId) {
    visited.add(playerLocationId);
    known.add(playerLocationId);
  }

  for (const s of settlements) {
    const isVisited = visited.has(s.id) || visited.has(s.allSimLocationId);
    const isKnown = known.has(s.id) || known.has(s.allSimLocationId);
    if (visitedOnly ? !isVisited : !isKnown) continue;

    const peakVal = isVisited ? 1.0 : 0.58;
    let rad = isVisited ? w * 0.20 : w * 0.13;
    if (visitedOnly) {
      rad = w * 0.06;
      // Do not uncover an adjacent unvisited site, even on dense maps.
      for (const other of settlements) {
        if (visited.has(other.id) || visited.has(other.allSimLocationId)) continue;
        rad = Math.min(rad, Math.hypot(s.px - other.px, s.py - other.py) * 0.60);
      }
      rad = Math.max(1, rad);
    }
    const r2 = rad * rad;
    const cx = s.px;
    const cy = s.py;
    const minX = Math.max(0, Math.floor(cx - rad * 1.4));
    const maxX = Math.min(w - 1, Math.ceil(cx + rad * 1.4));
    const minY = Math.max(0, Math.floor(cy - rad * 1.4));
    const maxY = Math.min(h - 1, Math.ceil(cy + rad * 1.4));

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 > r2 * 2.0) continue;
        const val = peakVal * Math.exp(-d2 / (r2 * 0.55));
        if (val > fog[row + x]) fog[row + x] = val;
      }
    }
  }
  return fog;
}

// Walk AllSim's multi-level location hierarchy (room -> building -> district -> settlement/region) with cycle guard!
function resolveTopLocationId(locId, allLocs) {
  if (!locId || !allLocs) return null;
  let cur = locId;
  const seen = new Set();
  while (cur && allLocs[cur]?.parentId && allLocs[allLocs[cur].parentId] && !seen.has(cur)) {
    seen.add(cur);
    cur = allLocs[cur].parentId;
  }
  return allLocs[cur] ? cur : null;
}

function computeAllSimTimeOfDay(S) {
  const hoursPerDay = Math.max(1, Number(S?.clock?.calendar?.hoursPerDay) || 24);
  const minsPerDay = hoursPerDay * 60;
  if (S?.clock?.hour !== undefined && Number.isFinite(Number(S.clock.hour))) {
    const rawMin = Number(S.clock.hour) * 60 + (Number(S.clock.minute) || 0);
    const totalMin = ((rawMin % minsPerDay) + minsPerDay) % minsPerDay;
    return (totalMin / minsPerDay) * 24;
  }
  const startMin = S?.clock?.calendar?.startMinuteOfDay ?? Math.round(minsPerDay / 3);
  const totalMin = ((startMin + (S?.clock?.minute || 0)) % minsPerDay + minsPerDay) % minsPerDay;
  return (totalMin / minsPerDay) * 24;
}

function collectAllSimKnowledge(S, actorId, allLocs, topLocations) {
  const activeActorId = actorId || S?.meta?.ui?.userActorId || Object.keys(S?.characters || {})[0];
  const rawPlayerLoc = activeActorId ? S?.characters?.[activeActorId]?.locationId : null;
  const playerTopLoc = resolveTopLocationId(rawPlayerLoc, allLocs) || rawPlayerLoc;

  const actorPlaces = (activeActorId && S?.places?.[activeActorId]) || { known: [], visited: [] };
  const knownSet = new Set();
  const visitedSet = new Set();
  for (const id of actorPlaces.known || []) {
    knownSet.add(id);
    const top = resolveTopLocationId(id, allLocs);
    if (top) knownSet.add(top);
  }
  for (const id of actorPlaces.visited || []) {
    visitedSet.add(id);
    knownSet.add(id);
    const top = resolveTopLocationId(id, allLocs);
    if (top) { visitedSet.add(top); knownSet.add(top); }
  }
  if (rawPlayerLoc) { knownSet.add(rawPlayerLoc); visitedSet.add(rawPlayerLoc); }
  if (playerTopLoc) { knownSet.add(playerTopLoc); visitedSet.add(playerTopLoc); }
  return { activeActorId, rawPlayerLoc, playerTopLoc, knownSet, visitedSet };
}

/**
 * Convert an AllSim Run state (`S`) into a complete ATLAS World ready for WebGL rendering!
 */
function fromAllSimState(S, { actorId = null, fogOfWar = true, size = 512, style = 'warroom', visitedOnly = false } = {}) {
  if (visitedOnly) fogOfWar = true;
  const seed = Number(S?.meta?.seed) || hashString(S?.meta?.id || S?.overview?.title || 'allsim');
  const allLocs = S?.geography?.locations || {};
  const tagBlob = Object.values(allLocs).flatMap((l) => l.tags || []).join(' ');
  const geoBlob = [
    S?.geography?.climate || '',
    S?.overview?.era || '',
    tagBlob,
    ...(S?.geography?.regions || []).map((r) => `${r.name}: ${r.description || ''}`),
  ].join(' ').toLowerCase();

  // Infer landform & climate strictly from explicit AllSim geography descriptors before defaulting
  const inferredLandform = /archipelago|island/i.test(geoBlob) ? 'archipelago'
    : /fjord|glacier/i.test(geoBlob) ? 'fjordland'
      : /karst|cultivation|xianxia/i.test(geoBlob) ? 'karst_peaks'
        : /plains|meadow|heartland|farmland/i.test(geoBlob) ? 'plains_heartland'
          : /delta|estuary|harbor|port|river|coast/i.test(geoBlob) ? 'river_delta'
            : 'continent';
  const inferredClimate = /frozen|arctic|snow|winter|nordic|cold/i.test(geoBlob) ? 'frozen_nordic'
    : /desert|arid|sand|dune|dry/i.test(geoBlob) ? 'arid_desert'
      : /tropical|jungle|monsoon/i.test(geoBlob) ? 'tropical_lush'
        : /volcan|ash|lava/i.test(geoBlob) ? 'volcanic'
          : /mediterranean|olive|warm\s+sea|lisbon|tagus/i.test(geoBlob) ? 'mediterranean'
            : /mist|fog|highland/i.test(geoBlob) ? 'misty_highland'
              : 'temperate';

  const promptText = [
    S?.overview?.title ? `Title: ${S.overview.title}` : '',
    S?.overview?.era || '',
    S?.geography?.climate || '',
    S?.meta?.playerPrompt || '',
    ...(S?.geography?.regions || []).map((r) => `${r.name}: ${r.description || ''}`),
  ].filter(Boolean).join('\n');

  const baseBlueprint = parseTextToBlueprint(promptText, {
    seed,
    landform: inferredLandform,
    climateId: inferredClimate,
    style,
    scope: Object.keys(S?.factions || {}).length > 0 ? 'political' : 'physical',
  });

  // Identify top-level settlements/regions vs arbitrarily deep child districts/buildings/rooms!
  const topLocations = {};
  const childrenByParent = {};
  for (const [id, loc] of Object.entries(allLocs)) {
    const topId = resolveTopLocationId(id, allLocs);
    if (!topId || topId === id) {
      topLocations[id] = loc;
    } else {
      (childrenByParent[topId] ||= []).push({ id, ...loc });
    }
  }

  // Fallback if all locations had circular parents
  if (Object.keys(topLocations).length === 0) {
    Object.assign(topLocations, allLocs);
  }

  const embeddedPos = embedAllSimLocations(topLocations, seed);

  // Build faction -> realm list from AllSim world/factions.json
  const rawFactions = Object.entries(S?.factions || {});
  const settlementByLocId = new Map();
  for (const [sid, st] of Object.entries(S?.settlements || {})) {
    if (st.locationId) {
      const topId = resolveTopLocationId(st.locationId, allLocs) || st.locationId;
      settlementByLocId.set(topId, { id: sid, ...st });
    }
  }

  // Compute each faction's spatial anchor from settlements where it is present
  const realms = rawFactions.length
    ? rawFactions.map(([fid, f], idx) => {
      const presentAnchors = [];
      for (const [locId, st] of settlementByLocId.entries()) {
        if ((st.factionsPresent || []).includes(fid) && embeddedPos.has(locId)) {
          presentAnchors.push(embeddedPos.get(locId));
        }
      }
      const anchor = presentAnchors.length
        ? {
          x: presentAnchors.reduce((a, p) => a + p.x, 0) / presentAnchors.length,
          y: presentAnchors.reduce((a, p) => a + p.y, 0) / presentAnchors.length,
        }
        : { x: 0.25 + (idx % 3) * 0.25, y: 0.30 + Math.floor(idx / 3) * 0.35 };

      return {
        id: fid,
        name: f.name || fid,
        government: f.type ? f.type[0].toUpperCase() + f.type.slice(1) : 'Faction',
        color: HERALDIC_PALETTE[idx % HERALDIC_PALETTE.length],
        anchor,
        power: 5 + presentAnchors.length,
        lore: [].concat(f.publicGoals || []).join(' · ') || f.reputation || '',
        relations: { ...(f.relations || {}) },
        coastalPreference: true,
        mountainPreference: false,
      };
    })
    : [];

  // Map AllSim top-level locations into ATLAS settlements (resolving multi-level player location & discovery!)
  const { activeActorId, playerTopLoc, knownSet, visitedSet } = collectAllSimKnowledge(S, actorId, allLocs, topLocations);
  if (visitedOnly) for (const id of knownSet) if (!visitedSet.has(id)) knownSet.delete(id);

  const settlements = Object.entries(topLocations).map(([locId, loc], idx) => {
    const stRec = settlementByLocId.get(locId);
    const p = embeddedPos.get(locId) || { x: 0.5, y: 0.5 };
    const primaryFaction = stRec?.factionsPresent?.[0] || null;
    const tags = [].concat(loc.tags || []).join(' ').toLowerCase();
    const isFort = /fort|citadel|keep|abbey|castle|bastion/i.test(`${loc.name} ${tags}`);
    const isPort = /harbor|port|dock|shipyard|cove|bay|coastal|ferry/i.test(`${loc.name} ${loc.description || ''} ${tags}`);
    const kind = idx === 0 ? 'capital' : isFort ? 'fortress' : isPort ? 'port' : (stRec?.population > 25000 ? 'city' : 'town');

    return {
      id: locId,
      allSimLocationId: locId,
      name: loc.name || locId,
      kind,
      realmId: primaryFaction,
      anchor: { x: p.x, y: p.y },
      coastal: isPort,
      mountain: /mountain|ridge|peak|citadel|hill/i.test(`${loc.name} ${loc.description || ''} ${tags}`),
      population: stRec?.population || null,
      prosperity: stRec?.ambient?.prosperity ?? null,
      unrest: stRec?.ambient?.unrest ?? null,
      safety: stRec?.ambient?.safety ?? null,
      food: stRec?.ambient?.food ?? null,
      description: loc.description || '',
      children: childrenByParent[locId] || [],
      discovery: visitedSet.has(locId) ? 'visited' : knownSet.has(locId) ? 'known' : 'unknown',
      isPlayerHere: locId === playerTopLoc,
    };
  });

  // Extract explicit routes & exact AllSim travelMinutes (lifting child endpoints to their top-level parent)
  const explicitRoutes = [];
  const seenPairs = new Set();
  const exactTravelMinutes = new Map();
  for (const [locId, loc] of Object.entries(topLocations)) {
    for (const c of loc.connections || []) {
      const targetTop = resolveTopLocationId(c.to, allLocs);
      if (!targetTop || targetTop === locId || !topLocations[targetTop]) continue;
      const key = locId < targetTop ? `${locId}|${targetTop}` : `${targetTop}|${locId}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      const isSea = /ferry|ship|boat|sea|sail/i.test(c.mode || '');
      explicitRoutes.push({
        fromName: loc.name,
        toName: topLocations[targetTop].name,
        kind: isSea ? 'sea' : 'road',
      });
      if (c.travelMinutes) exactTravelMinutes.set(key, Number(c.travelMinutes));
    }
  }

  const timeOfDay = computeAllSimTimeOfDay(S);

  // Build customized AllSim Blueprint (strictly explicit settlements — zero non-AllSim additions!)
  const blueprint = {
    ...baseBlueprint,
    visitedOnly,
    visitedIds: [...visitedSet],
    playerLocationId: playerTopLoc,
    title: S?.overview?.title || S?.meta?.name || baseBlueprint.title,
    subtitle: `${S?.overview?.era || 'AllSim World'} · ${settlements.length} Places · ${realms.length} Factions`,
    style,
    suggestedStyle: style,
    urbanDensity: 'explicit',
    requestedCityCount: null,
    reliefProfile: inferredLandform === 'fjordland' || inferredLandform === 'karst_peaks' ? 'mountainous' : 'lowland',
    connectSettlements: false,
    climate: {
      ...baseBlueprint.climate,
      timeOfDay,
    },
    realms,
    settlements,
    explicitRoutes,
    isAllSim: true,
    allSimMeta: {
      runId: S?.meta?.id || null,
      actorId: activeActorId,
      actorName: activeActorId ? S?.characters?.[activeActorId]?.name : null,
      playerLocationId: playerTopLoc,
      knownCount: [...knownSet].filter((id) => topLocations[id]).length,
      visitedCount: [...visitedSet].filter((id) => topLocations[id]).length,
      totalLocations: Object.keys(topLocations).length,
      topLocationIds: Object.keys(topLocations).sort(),
    },
  };

  const terrain = generateTerrain(blueprint, { size });
  const geopolitics = generateGeopolitics(blueprint, terrain);

  // Preserve exact AllSim travelMinutes & discovery metadata on routes/settlements
  for (const r of geopolitics.routes) {
    const key = r.fromId < r.toId ? `${r.fromId}|${r.toId}` : `${r.toId}|${r.fromId}`;
    if (exactTravelMinutes.has(key)) {
      r.travelMinutes = exactTravelMinutes.get(key);
    }
    const aKnown = knownSet.has(r.fromId);
    const bKnown = knownSet.has(r.toId);
    r.discovered = aKnown && bKnown;
  }

  const fogField = fogOfWar
    ? computeFogField(terrain, geopolitics.settlements, {
      visitedOnly, knownIds: [...knownSet],
      visitedIds: [...visitedSet],
      playerLocationId: playerTopLoc,
    })
    : new Float32Array(size * size).fill(1.0);

  return {
    blueprint,
    terrain,
    geopolitics,
    fogField,
    fogEnabled: fogOfWar,
  };
}

/**
 * Fast sub-5ms incremental turn sync for a live AllSim Run (`S`)!
 * Patches clock/sun hour, player location beacon, Fog of War discovery state,
 * faction diplomacy relations, and settlement ambient metrics WITHOUT regenerating terrain!
 * Falls back to a full rebuild only when the run ID changes or new top-level locations appear.
 */
function syncAllSimWorld(world, S, { actorId = null, fogOfWar = true, size = 512, style = 'warroom', visitedOnly = !!world?.blueprint?.visitedOnly } = {}) {
  if (visitedOnly) fogOfWar = true;
  const allLocs = S?.geography?.locations || {};
  const topIds = [];
  for (const id of Object.keys(allLocs)) {
    if (resolveTopLocationId(id, allLocs) === id) topIds.push(id);
  }
  topIds.sort();

  const prevMeta = world?.blueprint?.allSimMeta;
  const sameRun = Boolean(world?.blueprint?.isAllSim && prevMeta && prevMeta.runId === (S?.meta?.id || null));
  const sameTopology = sameRun
    && Array.isArray(prevMeta.topLocationIds)
    && prevMeta.topLocationIds.length === topIds.length
    && prevMeta.topLocationIds.every((id, i) => id === topIds[i]);

  if (!sameTopology || visitedOnly !== world.blueprint.visitedOnly) {
    const fresh = fromAllSimState(S, { actorId, fogOfWar, size, style, visitedOnly });
    return { rebuilt: true, world: fresh, fogChanged: true, diplomacyChanged: true, timeOfDay: fresh.blueprint.climate.timeOfDay };
  }

  const topLocations = {};
  for (const id of topIds) topLocations[id] = allLocs[id];
  const { activeActorId, playerTopLoc, knownSet, visitedSet } = collectAllSimKnowledge(S, actorId, allLocs, topLocations);
  if (visitedOnly) for (const id of knownSet) if (!visitedSet.has(id)) knownSet.delete(id);

  const settlementByLocId = new Map();
  for (const [sid, st] of Object.entries(S?.settlements || {})) {
    if (st.locationId) {
      const topId = resolveTopLocationId(st.locationId, allLocs) || st.locationId;
      settlementByLocId.set(topId, { id: sid, ...st });
    }
  }

  let fogChanged = world.fogEnabled !== fogOfWar;
  for (const s of world.geopolitics.settlements) {
    const nextDisc = visitedSet.has(s.id) ? 'visited' : knownSet.has(s.id) ? 'known' : 'unknown';
    const nextHere = s.id === playerTopLoc;
    if (s.discovery !== nextDisc || s.isPlayerHere !== nextHere) fogChanged = true;
    s.discovery = nextDisc;
    s.isPlayerHere = nextHere;
    const stRec = settlementByLocId.get(s.id);
    if (stRec) {
      s.population = stRec.population ?? s.population;
      s.prosperity = stRec.ambient?.prosperity ?? s.prosperity;
      s.unrest = stRec.ambient?.unrest ?? s.unrest;
      s.safety = stRec.ambient?.safety ?? s.safety;
      s.food = stRec.ambient?.food ?? s.food;
    }
  }

  for (const r of world.geopolitics.routes) {
    const disc = knownSet.has(r.fromId) && knownSet.has(r.toId);
    if (r.discovered !== disc) fogChanged = true;
    r.discovered = disc;
  }

  let diplomacyChanged = false;
  const rawFactions = S?.factions || {};
  for (const realm of world.geopolitics.realms) {
    const f = rawFactions[realm.id];
    if (!f) continue;
    const nextRel = f.relations || {};
    const prevKeys = Object.keys(realm.relations || {});
    const nextKeys = Object.keys(nextRel);
    if (prevKeys.length !== nextKeys.length || nextKeys.some((k) => realm.relations[k] !== nextRel[k])) {
      realm.relations = { ...nextRel };
      diplomacyChanged = true;
    }
  }

  if (fogChanged) {
    world.fogEnabled = fogOfWar;
    world.fogField = fogOfWar
      ? computeFogField(world.terrain, world.geopolitics.settlements, {
        visitedOnly, knownIds: [...knownSet],
        visitedIds: [...visitedSet],
        playerLocationId: playerTopLoc,
      })
      : new Float32Array(world.terrain.width * world.terrain.height).fill(1.0);
  }

  const timeOfDay = computeAllSimTimeOfDay(S);
  world.blueprint.climate.timeOfDay = timeOfDay;
  world.blueprint.visitedIds = [...visitedSet];
  world.blueprint.playerLocationId = playerTopLoc;
  prevMeta.actorId = activeActorId;
  prevMeta.actorName = activeActorId ? S?.characters?.[activeActorId]?.name : null;
  prevMeta.playerLocationId = playerTopLoc;
  prevMeta.knownCount = [...knownSet].filter((id) => topLocations[id]).length;
  prevMeta.visitedCount = [...visitedSet].filter((id) => topLocations[id]).length;

  return { rebuilt: false, world, fogChanged, diplomacyChanged, timeOfDay };
}



// ======== src/renderer/camera.js ========
// Smooth 3D Orbital / Tactical Skyrim Camera with Inertia, Zoom-to-Cursor,
// Touch Pinch/Tilt Support, and Accurate 3D Heightfield Raycasting.

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(0.01, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const c4 = col * 4;
    for (let row = 0; row < 4; row++) {
      out[c4 + row] =
        a[row] * b[c4] +
        a[row + 4] * b[c4 + 1] +
        a[row + 8] * b[c4 + 2] +
        a[row + 12] * b[c4 + 3];
    }
  }
  return out;
}

function mat4Invert(m) {
  const out = new Float32Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-10) return null;
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

class MapCamera {
  constructor() {
    this.minDistance = 0.13;
    this.maxDistance = 2.55;
    this.minPitch = 0.38; // Dramatic low-angle Skyrim horizon flight (~22 deg)
    this.maxPitch = 1.48; // Nearly top-down grand strategy view (~85 deg)
    this.fov = (42 * Math.PI) / 180;

    // Live smoothed state
    this.targetX = 0;
    this.targetY = 0.03;
    this.targetZ = 0.02;
    this.distance = 1.94;
    this.pitch = 1.04;
    this.yaw = 0;

    // Desired target state (exponentially damped toward every frame)
    this.goalX = 0;
    this.goalTargetY = 0.03;
    this.goalZ = 0.02;
    this.goalDistance = 1.94;
    this.goalPitch = 1.04;
    this.goalYaw = 0;
    this.autoTilt = true;

    // Tactile AAA drag-release momentum & parabolic long-distance flight arc
    this.velX = 0;
    this.velZ = 0;
    this._flyArc = null;

    this.width = 1280;
    this.height = 720;
    this.eye = new Float32Array(3);
    this.view = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);

    this.updateMatrices();
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.updateMatrices();
  }

  // Natural zoom fraction: 0 = fully zoomed out (orbital), 1 = fully zoomed in (tactical)
  get zoomNormalized() {
    const logMin = Math.log(this.minDistance);
    const logMax = Math.log(this.maxDistance);
    return clamp(1 - (Math.log(this.distance) - logMin) / (logMax - logMin), 0, 1);
  }

  get isMoving() {
    return Boolean(this._flyArc)
      || Math.hypot(this.velX, this.velZ) > 0.004
      || Math.abs(this.targetX - this.goalX) > 0.0008
      || Math.abs(this.targetZ - this.goalZ) > 0.0008
      || Math.abs(this.distance - this.goalDistance) > 0.0015
      || Math.abs(this.pitch - this.goalPitch) > 0.0015
      || Math.abs(this.yaw - this.goalYaw) > 0.0015;
  }

  getState() {
    return {
      u: clamp((this.goalX + 1) * 0.5, 0, 1),
      v: clamp((this.goalZ + 1) * 0.5, 0, 1),
      targetX: this.goalX,
      targetY: this.goalTargetY,
      targetZ: this.goalZ,
      distance: this.goalDistance,
      pitch: this.goalPitch,
      yaw: this.goalYaw,
      zoom: this.zoomNormalized,
    };
  }

  setState(cam = {}, { immediate = false } = {}) {
    this._flyArc = null;
    this.velX = 0;
    this.velZ = 0;
    if (cam.u !== undefined) this.goalX = clamp(cam.u * 2 - 1, -0.96, 0.96);
    if (cam.v !== undefined) this.goalZ = clamp(cam.v * 2 - 1, -0.96, 0.96);
    if (cam.targetX !== undefined) this.goalX = clamp(cam.targetX, -0.96, 0.96);
    if (cam.targetY !== undefined) this.goalTargetY = clamp(cam.targetY, 0.02, 0.45);
    if (cam.targetZ !== undefined) this.goalZ = clamp(cam.targetZ, -0.96, 0.96);
    if (cam.distance !== undefined) this.goalDistance = clamp(cam.distance, this.minDistance, this.maxDistance);
    if (cam.pitch !== undefined) {
      this.goalPitch = clamp(cam.pitch, this.minPitch, this.maxPitch);
      this.autoTilt = false;
    }
    if (cam.yaw !== undefined) this.goalYaw = cam.yaw;
    if (immediate) {
      this.targetX = this.goalX;
      this.targetY = this.goalTargetY;
      this.targetZ = this.goalZ;
      this.distance = this.goalDistance;
      this.pitch = this.goalPitch;
      this.yaw = this.goalYaw;
      this.updateMatrices();
    }
  }

  stopMomentum() {
    this.velX = 0;
    this.velZ = 0;
    this._flyArc = null;
  }

  addPanMomentum(screenVxPxPerSec, screenVyPxPerSec) {
    const worldPerPx = (2 * this.distance * Math.tan(this.fov * 0.5)) / Math.max(1, this.height);
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const pitchBoost = 1 / Math.max(0.40, Math.sin(this.pitch));
    const vx = (-screenVxPxPerSec * cosY - screenVyPxPerSec * pitchBoost * sinY) * worldPerPx;
    const vz = (screenVxPxPerSec * sinY - screenVyPxPerSec * pitchBoost * cosY) * worldPerPx;
    const maxV = this.distance * 2.2;
    const mag = Math.hypot(vx, vz);
    const scale = mag > maxV ? maxV / mag : 1;
    this.velX = vx * scale;
    this.velZ = vz * scale;
  }

  setViewportDefaults() {
    this.stopMomentum();
    this.goalX = 0;
    this.goalTargetY = 0.03;
    this.goalZ = 0.02;
    this.goalDistance = 1.94;
    this.goalPitch = 1.04;
    this.goalYaw = 0;
    this.autoTilt = true;
  }

  flyToUV(u, v, { distance = 0.62, pitch = 0.68, yaw = null, targetY = null } = {}) {
    this.velX = 0;
    this.velZ = 0;
    const endX = clamp(u * 2 - 1, -0.92, 0.92);
    const endZ = clamp(v * 2 - 1, -0.92, 0.92);
    const endDist = clamp(distance, this.minDistance, this.maxDistance);
    const endPitch = pitch !== null ? clamp(pitch, this.minPitch, this.maxPitch) : this.goalPitch;
    const endY = targetY !== null ? clamp(targetY, 0.02, 0.45) : this.goalTargetY;
    const span = Math.hypot(endX - this.targetX, endZ - this.targetZ);

    // Smooth parabolic camera swoop across longer city-to-city flights (orbital dives glide directly down!)
    if (span > 0.22 && endDist < 0.72 && this.distance < 0.95) {
      const peakDist = clamp(Math.max(this.distance, endDist) + span * 0.42, endDist, this.maxDistance * 0.88);
      this._flyArc = {
        elapsed: 0,
        duration: clamp(0.65 + span * 0.35, 0.65, 1.15),
        startX: this.targetX,
        startY: this.targetY,
        startZ: this.targetZ,
        startDist: this.distance,
        startPitch: this.pitch,
        peakDist,
        endX,
        endY,
        endZ,
        endDist,
        endPitch,
      };
    } else {
      this._flyArc = null;
    }

    this.goalX = endX;
    this.goalZ = endZ;
    this.goalTargetY = endY;
    this.goalDistance = endDist;
    if (pitch !== null) {
      this.goalPitch = endPitch;
      this.autoTilt = false;
    }
    if (yaw !== null) this.goalYaw = yaw;
  }

  panByScreenDelta(dxPx, dyPx) {
    this._flyArc = null;
    // Scale pan speed proportional to camera distance so ground tracks cursor 1:1
    const worldPerPx = (2 * this.distance * Math.tan(this.fov * 0.5)) / Math.max(1, this.height);
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    // Screen X moves along camera right, Screen Y moves along projected ground forward
    const pitchBoost = 1 / Math.max(0.38, Math.sin(this.pitch));
    const rightX = cosY;
    const rightZ = -sinY;
    const fwdX = -sinY;
    const fwdZ = -cosY;

    const moveX = (-dxPx * rightX + dyPx * pitchBoost * fwdX) * worldPerPx;
    const moveZ = (-dxPx * rightZ + dyPx * pitchBoost * fwdZ) * worldPerPx;
    this.goalX = clamp(this.goalX + moveX, -0.96, 0.96);
    this.goalZ = clamp(this.goalZ + moveZ, -0.96, 0.96);
  }

  orbitByScreenDelta(dxPx, dyPx) {
    this._flyArc = null;
    this.goalYaw -= dxPx * 0.0055;
    this.goalPitch = clamp(this.goalPitch + dyPx * 0.0052, this.minPitch, this.maxPitch);
    this.autoTilt = false;
  }

  zoomByFactor(factor, anchorScreenX = null, anchorScreenY = null) {
    this._flyArc = null;
    this.velX *= 0.4;
    this.velZ *= 0.4;
    const prevDist = this.goalDistance;
    const nextDist = clamp(prevDist * factor, this.minDistance, this.maxDistance);
    if (Math.abs(nextDist - prevDist) < 1e-5) return;

    // Exact 1:1 Zoom-to-Cursor anchor so the hovered city stays locked directly under the pointer!
    if (anchorScreenX !== null && anchorScreenY !== null) {
      const hitBefore = this.rayPlaneIntersect(anchorScreenX, anchorScreenY, this.targetY);
      this.goalDistance = nextDist;
      if (hitBefore) {
        const pull = 1 - nextDist / prevDist;
        this.goalX = clamp(this.goalX + (hitBefore.x - this.goalX) * pull * 0.92, -0.96, 0.96);
        this.goalZ = clamp(this.goalZ + (hitBefore.z - this.goalZ) * pull * 0.92, -0.96, 0.96);
      }
    } else {
      this.goalDistance = nextDist;
    }

    // Skyrim feel: zooming in naturally lowers pitch for dramatic 3D mountain horizons!
    if (this.autoTilt) {
      const zt = 1 - (Math.log(this.goalDistance) - Math.log(this.minDistance)) / (Math.log(this.maxDistance) - Math.log(this.minDistance));
      this.goalPitch = clamp(lerp(1.26, 0.56, Math.pow(zt, 0.85)), this.minPitch, this.maxPitch);
    }
  }

  resetNorth() {
    // Shortest angular path to 0
    const twoPi = Math.PI * 2;
    this.yaw = ((this.yaw % twoPi) + twoPi + Math.PI) % twoPi - Math.PI;
    this.goalYaw = 0;
  }

  step(dtSec) {
    const dt = Math.min(0.28, Math.max(0.001, dtSec));

    if (this._flyArc) {
      const arc = this._flyArc;
      arc.elapsed += dt;
      const u = clamp(arc.elapsed / arc.duration, 0, 1);
      // Cubic ease-in-out
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) * 0.5;
      this.targetX = lerp(arc.startX, arc.endX, e);
      this.targetY = lerp(arc.startY, arc.endY, e);
      this.targetZ = lerp(arc.startZ, arc.endZ, e);
      const baseDist = lerp(arc.startDist, arc.endDist, e);
      const lift = 4 * u * (1 - u) * Math.max(0, arc.peakDist - baseDist);
      this.distance = baseDist + lift;
      this.pitch = lerp(arc.startPitch, arc.endPitch, e);
      const kYaw = 1 - Math.exp(-dt * 10);
      this.yaw = lerp(this.yaw, this.goalYaw, kYaw);
      if (u >= 1) this._flyArc = null;
      this.updateMatrices();
      return;
    }

    // Smooth exponential flick-pan inertia decay
    if (Math.hypot(this.velX, this.velZ) > 0.002) {
      this.goalX = clamp(this.goalX + this.velX * dt, -0.96, 0.96);
      this.goalZ = clamp(this.goalZ + this.velZ * dt, -0.96, 0.96);
      const drag = Math.exp(-dt * 6.5);
      this.velX *= drag;
      this.velZ *= drag;
    } else {
      this.velX = 0;
      this.velZ = 0;
    }

    const k = 1 - Math.exp(-dt * 11.5);
    this.targetX = lerp(this.targetX, this.goalX, k);
    this.targetY = lerp(this.targetY, this.goalTargetY, k);
    this.targetZ = lerp(this.targetZ, this.goalZ, k);
    this.distance = lerp(this.distance, this.goalDistance, k);
    this.pitch = lerp(this.pitch, this.goalPitch, k);
    this.yaw = lerp(this.yaw, this.goalYaw, k);
    this.updateMatrices();
  }

  updateMatrices() {
    // A perpendicular view gives the Canvas renderer an affine map projection.
    if (this.flat) this.pitch = this.goalPitch = Math.PI / 2 - 0.000001;
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    this.eye[0] = this.targetX + this.distance * cosP * sinY;
    this.eye[1] = this.targetY + this.distance * sinP;
    this.eye[2] = this.targetZ + this.distance * cosP * cosY;

    // Detail views can be closer than the normal world near plane. Keep
    // the original depth precision at all standard camera distances.
    const near = Math.max(Math.min(0.012, this.distance * 0.16), Math.min(0.04, this.distance * 0.05));
    this.proj = mat4Perspective(this.fov, this.width / this.height, near, 18.0);
    this.view = mat4LookAt(this.eye, [this.targetX, this.targetY, this.targetZ], [0, 1, 0]);
    this.viewProj = mat4Multiply(this.proj, this.view);
    const inv = mat4Invert(this.viewProj);
    if (inv) this.invViewProj = inv;
  }

  // Project a 3D world point (wx, wy, wz) into CSS pixel screen coordinates
  projectWorldToScreen(wx, wy, wz) {
    const m = this.viewProj;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cz = m[2] * wx + m[6] * wy + m[10] * wz + m[14];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cw <= 0.001) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    const ndcZ = cz / cw;
    return {
      x: (ndcX * 0.5 + 0.5) * this.width,
      y: (0.5 - ndcY * 0.5) * this.height,
      depth: ndcZ,
      visible: ndcX >= -1.25 && ndcX <= 1.25 && ndcY >= -1.25 && ndcY <= 1.25 && ndcZ >= -1 && ndcZ <= 1,
    };
  }

  // Project normalized map UV (u, v) + elevation to screen pixel coordinates
  projectUVToScreen(u, v, elevation = 0, seaLevel = 0.42, reliefScale = 0.22) {
    const wx = u * 2 - 1;
    const wz = v * 2 - 1;
    const alt = Math.max(0, (elevation - seaLevel) / (1 - seaLevel));
    const wy = alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    return this.projectWorldToScreen(wx, wy, wz);
  }

  unprojectRay(screenX, screenY) {
    const ndcX = (screenX / this.width) * 2 - 1;
    const ndcY = 1 - (screenY / this.height) * 2;
    const m = this.invViewProj;

    const unproj = (z) => {
      const x = m[0] * ndcX + m[4] * ndcY + m[8] * z + m[12];
      const y = m[1] * ndcX + m[5] * ndcY + m[9] * z + m[13];
      const zz = m[2] * ndcX + m[6] * ndcY + m[10] * z + m[14];
      const w = m[3] * ndcX + m[7] * ndcY + m[11] * z + m[15] || 1;
      return [x / w, y / w, zz / w];
    };

    const nearPt = unproj(-1);
    const farPt = unproj(1);
    let dx = farPt[0] - nearPt[0];
    let dy = farPt[1] - nearPt[1];
    let dz = farPt[2] - nearPt[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    return { origin: nearPt, dir: [dx, dy, dz] };
  }

  rayPlaneIntersect(screenX, screenY, planeY = 0) {
    const { origin, dir } = this.unprojectRay(screenX, screenY);
    if (Math.abs(dir[1]) < 1e-5) return null;
    const t = (planeY - origin[1]) / dir[1];
    if (t < 0) return null;
    return {
      x: origin[0] + dir[0] * t,
      y: planeY,
      z: origin[2] + dir[2] * t,
    };
  }

  // Exact raymarching onto the 3D displaced heightfield for razor-sharp picking on mountain peaks!
  screenToTerrain(screenX, screenY, terrain, reliefScale = 0.22) {
    const { origin, dir } = this.unprojectRay(screenX, screenY);
    if (dir[1] >= -1e-4) return null;

    // Intersect bounding planes y = maxH and y = 0
    const maxH = reliefScale + 0.04;
    const tMin = Math.max(0.01, (maxH - origin[1]) / dir[1]);
    const tMax = Math.max(tMin + 0.05, (0 - origin[1]) / dir[1]);

    const heightAt = (wx, wz) => {
      const u = (wx + 1) * 0.5;
      const v = (wz + 1) * 0.5;
      if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
      const e = terrain.sampleElevation(u, v);
      const alt = Math.max(0, (e - terrain.seaLevel) / (1 - terrain.seaLevel));
      return alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    };

    const steps = 36;
    let prevT = tMin;
    let hitT = tMax;
    let found = false;

    for (let i = 1; i <= steps; i++) {
      const t = lerp(tMin, tMax, i / steps);
      const wx = origin[0] + dir[0] * t;
      const wy = origin[1] + dir[1] * t;
      const wz = origin[2] + dir[2] * t;
      const h = heightAt(wx, wz);
      if (h >= 0 && wy <= h) {
        // Binary refine between prevT and t
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 6; b++) {
          const mid = (lo + hi) * 0.5;
          const mx = origin[0] + dir[0] * mid;
          const my = origin[1] + dir[1] * mid;
          const mz = origin[2] + dir[2] * mid;
          if (my <= heightAt(mx, mz)) hi = mid;
          else lo = mid;
        }
        hitT = (lo + hi) * 0.5;
        found = true;
        break;
      }
      prevT = t;
    }

    const wx = origin[0] + dir[0] * hitT;
    const wz = origin[2] + dir[2] * hitT;
    const u = (wx + 1) * 0.5;
    const v = (wz + 1) * 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;

    const e = terrain.sampleElevation(u, v);
    const alt = Math.max(0, (e - terrain.seaLevel) / (1 - terrain.seaLevel));
    return {
      u, v,
      wx, wz,
      wy: alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0,
      elevation: e,
      found,
    };
  }
}



// ======== src/renderer/textures.js ========
// GPU Data Texture Packer + High-Frequency Mipmapped Geological/Forest/Ink Detail Atlas.
// Eliminates "blurry shapes from a distance" by supplying crisp rock crags, individual tree canopies,
// rough earth strata, and copperplate/sumi-e ink brush strokes directly to the fragment shader!

function createPeriodicNoise(seed) {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = p[i]; p[i] = p[j]; p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const grads = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
  ];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  function periodic(u, v, period) {
    const px = u * period;
    const py = v * period;
    const xi = Math.floor(px);
    const yi = Math.floor(py);
    const xf = px - xi;
    const yf = py - yi;
    const x0 = ((xi % period) + period) % period;
    const y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = fade(xf);
    const fy = fade(yf);

    const g00 = grads[perm[(perm[x0 & 255] + (y0 & 255)) & 255] & 7];
    const g10 = grads[perm[(perm[x1 & 255] + (y0 & 255)) & 255] & 7];
    const g01 = grads[perm[(perm[x0 & 255] + (y1 & 255)) & 255] & 7];
    const g11 = grads[perm[(perm[x1 & 255] + (y1 & 255)) & 255] & 7];

    const a = (g00[0] * xf + g00[1] * yf) * (1 - fx) + (g10[0] * (xf - 1) + g10[1] * yf) * fx;
    const b = (g01[0] * xf + g01[1] * (yf - 1)) * (1 - fx) + (g11[0] * (xf - 1) + g11[1] * (yf - 1)) * fx;
    return a * (1 - fy) + b * fy;
  }

  // Tileable cellular Worley crowns (for crisp individual forest tree canopies & rocky crags!)
  function periodicWorley(u, v, cells) {
    const px = u * cells;
    const py = v * cells;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    let minD = 9;
    let secondD = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const wx = ((cx % cells) + cells) % cells;
        const wy = ((cy % cells) + cells) % cells;
        const h1 = perm[(perm[wx & 255] + (wy & 255)) & 255] / 255;
        const h2 = perm[(perm[(wx + 41) & 255] + ((wy + 83) & 255)) & 255] / 255;
        const d = Math.hypot(cx + h1 - px, cy + h2 - py);
        if (d < minD) { secondD = minD; minD = d; }
        else if (d < secondD) secondD = d;
      }
    }
    return { f1: minD, edge: secondD - minD };
  }

  return { periodic, periodicWorley };
}

// 1. Tileable 256x256 Cloud & Atmospheric Texture (R=cloud bank, G=curl wisps, B=paper/silk fiber, A=water shimmer)
function createTileableNoiseTexture(gl, size = 256) {
  const nA = createPeriodicNoise(104729);
  const nB = createPeriodicNoise(224737);
  const nC = createPeriodicNoise(350377);
  const bytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r = 0.5 + 0.44 * nA.periodic(u, v, 4) + 0.24 * nA.periodic(u, v, 8) + 0.14 * nA.periodic(u, v, 16) + 0.08 * nA.periodic(u, v, 32);
      const g = 0.5 + 0.42 * nB.periodic(u, v, 6) + 0.24 * nB.periodic(u, v, 12) + 0.14 * nB.periodic(u, v, 24) + 0.08 * nB.periodic(u, v, 48);
      const b = 0.5 + 0.34 * nC.periodic(u, v, 8) + 0.24 * nC.periodic(u, v, 16) + 0.16 * nC.periodic(u, v, 32) + 0.12 * nC.periodic(u, v, 64);
      const a = 0.5 + 0.38 * nA.periodic(u + 0.37, v + 0.61, 24) + 0.28 * nB.periodic(u + 0.13, v + 0.83, 48) + 0.18 * nC.periodic(u, v, 96);
      const o = (y * size + x) * 4;
      bytes[o] = clamp(Math.round(r * 255), 0, 255);
      bytes[o + 1] = clamp(Math.round(g * 255), 0, 255);
      bytes[o + 2] = clamp(Math.round(b * 255), 0, 255);
      bytes[o + 3] = clamp(Math.round(a * 255), 0, 255);
    }
  }

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  return tex;
}

// 2. High-Frequency Mipmapped 256x256 Geological, Tree-Canopy & Brush-Stroke Detail Atlas!
// R = Sharp faceted mountain rock crags & vertical cliff strata (cunfa)
// G = Crisp dense individual forest tree-crown stipple domes (pine/bamboo canopies!)
// B = Rough eroded steppe / desert dune / terrain micro-grit
// A = Etched copperplate / sumi-e ink brush hatch & silk weave
function createDetailAtlasTexture(gl, size = 256) {
  const nR = createPeriodicNoise(611953);
  const nG = createPeriodicNoise(746773);
  const nB = createPeriodicNoise(882377);
  const bytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // R: Sharp faceted rock ridges + vertical striated cliff fractures (amazing on both Skyrim & Chinese karst cliffs!)
      const rid1 = 1 - Math.abs(nR.periodic(u, v, 8) * 1.6);
      const rid2 = 1 - Math.abs(nR.periodic(u * 1.0, v * 0.5, 16) * 1.6); // slightly elongated strata!
      const rid3 = 1 - Math.abs(nR.periodic(u, v, 32) * 1.6);
      const crag = clamp(rid1 * rid1 * 0.45 + rid2 * rid2 * 0.35 + rid3 * rid3 * 0.25, 0, 1);

      // G: Crisp individual tree crowns (Worley cellular domes at 24 & 48 density!)
      const wTree1 = nG.periodicWorley(u, v, 24);
      const wTree2 = nG.periodicWorley(u + 0.31, v + 0.57, 44);
      const crown1 = clamp(1 - wTree1.f1 * 1.55, 0, 1);
      const crown2 = clamp(1 - wTree2.f1 * 1.65, 0, 1);
      const canopy = clamp(Math.max(crown1 * crown1, crown2 * 0.78), 0, 1);

      // B: Eroded rough ground & wind-rippled terrain grit
      const grit = clamp(
        0.5 + 0.32 * nB.periodic(u, v, 12) + 0.24 * nB.periodic(u, v, 24) + 0.18 * nB.periodic(u, v, 48) + 0.12 * nR.periodic(u, v, 96),
        0, 1
      );

      // A: Directional hand-drawn hatching / sumi-e dry-brush strokes
      const diag = Math.sin((u * 48 + v * 24 + nB.periodic(u, v, 8) * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const silk = Math.sin(u * 128 * Math.PI * 2) * 0.12 + Math.sin(v * 128 * Math.PI * 2) * 0.12;
      const inkHatch = clamp(diag * 0.72 + (0.5 + silk) * 0.28, 0, 1);

      const o = (y * size + x) * 4;
      bytes[o] = clamp(Math.round(crag * 255), 0, 255);
      bytes[o + 1] = clamp(Math.round(canopy * 255), 0, 255);
      bytes[o + 2] = clamp(Math.round(grit * 255), 0, 255);
      bytes[o + 3] = clamp(Math.round(inkHatch * 255), 0, 255);
    }
  }

  return repeatTexture(gl, size, bytes);
}

// Fixed in world space. A dry brush splits into bristles as it lifts.
// R carries the sediment, G the shadow of a tuft, B its sunlit tips,
// A the tooth of the paper. Wrap the brush itself across tile seams.
function brushPigments() {
  const size = 256, data = new Uint8Array(size * size * 4);
  const rng = createRng('atlas/reed-pen');
  for (let i = 3; i < data.length; i += 4) data[i] = rng.int(0, 255);
  function stroke(x, y, dx, dy, width, channel, value) {
    const steps = Math.ceil(1.3 * Math.hypot(dx, dy));
    const bend = rng.range(-.21, .21);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, bow = bend * t * (1 - t);
      const u = x + t * dx + bow * dy, v = y + t * dy - bow * dx;
      const r = .55 + width * (1 - t) * (.58 + t);
      const strength = value * (.65 + .35 * rng.next()) * (1 - .43 * t);
      for (let j = Math.ceil(v - r); j <= v + r; j++) {
        for (let k = Math.ceil(u - r); k <= u + r; k++) {
          const d = 1 - ((u - k) ** 2 + (v - j) ** 2) / (r * r);
          if (d <= 0) continue;
          const o = 4 * ((k & 255) + size * (j & 255)) + channel;
          data[o] = Math.max(data[o], strength * d);
        }
      }
    }
  }
  for (let i = 0; i < 215; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    const dx = rng.range(7, 37), dy = rng.range(-11, 6);
    stroke(x, y, dx, dy, rng.range(3, 10), 0, rng.int(70, 165));
    for (let j = 0; j < 5; j++) {
      const t = rng.next() * .5, s = rng.range(.3, 1);
      stroke(x + t * dx, y + t * dy + rng.range(-4, 4), dx * s, dy * s, rng.range(.4, 1.8), 0, rng.int(70, 255));
    }
  }
  for (let i = 0; i < 246; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    for (let j = 0; j < 9; j++) {
      const u = x + rng.range(-9, 9), v = y + rng.range(-4, 4);
      const r = rng.range(1, 4);
      stroke(u, v, r * 1.5, -.8, 1.7, 1, rng.int(105, 235));
      stroke(u, v, rng.range(-1, 2), -r, 1, 2, rng.int(90, 255));
    }
  }
  return data;
}

function createBrushTexture(gl) {
  return repeatTexture(gl, 256, brushPigments());
}

function repeatTexture(gl, size, bytes) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

function __tex_createTex2D(gl, width, height, data, filter) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

function updateTex2D(gl, tex, width, height, data) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
}

const DIPLO_COLORS = {
  self: [232, 186, 84, 240],
  ally: [64, 192, 140, 225],
  war: [224, 62, 62, 245],
  rival: [226, 134, 52, 200],
  vassal: [68, 178, 194, 210],
  overlord: [86, 148, 224, 210],
  neutral: [96, 108, 126, 95],
};

// Fast IEEE-754 float32 [0..1] -> float16 (uint16) encoder for core WebGL2 RGBA16F heightfields!
// Gives ~8x finer elevation precision than 8-bit RGBA8 (eliminating mountain micro-terracing!) with linear filtering core in ES 3.0.
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
function floatToHalf(val) {
  _f32[0] = val;
  const x = _u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

function createHalfFloatTerrainTex(gl, width, height, terrain) {
  const n = width * height;
  if (gl.RGBA16F && gl.HALF_FLOAT) {
    try {
      const halfData = new Uint16Array(n * 4);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        halfData[o] = floatToHalf(clamp(terrain.elevation[i], 0, 1));
        halfData[o + 1] = floatToHalf(clamp(terrain.moisture[i], 0, 1));
        halfData[o + 2] = floatToHalf(clamp(terrain.temperature[i], 0, 1));
        halfData[o + 3] = floatToHalf(clamp(terrain.riverFlux[i], 0, 1));
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, halfData);
      if (gl.getError() === gl.NO_ERROR) return tex;
      gl.deleteTexture(tex);
    } catch {
      // Fallback cleanly to RGBA8 below
    }
  }
  const terrainBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    terrainBytes[o] = clamp(Math.round(terrain.elevation[i] * 255), 0, 255);
    terrainBytes[o + 1] = clamp(Math.round(terrain.moisture[i] * 255), 0, 255);
    terrainBytes[o + 2] = clamp(Math.round(terrain.temperature[i] * 255), 0, 255);
    terrainBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
  }
  return __tex_createTex2D(gl, width, height, terrainBytes, gl.LINEAR);
}

// Heights are in world units at a reference relief of 0.1. Store the two
// signed gradients and three horizon slopes (morning, noon, evening).
// Keeping slopes instead of lit colours lets the sun and relief change.
function bakeRelief(terrain) {
  const { width: w, height: h, elevation, seaLevel, vegetation, moisture, temperature } = terrain;
  const n = w * h;
  const heights = new Float32Array(n);
  const surface = new Uint8ClampedArray(n * 4);
  const minerals = new Uint8ClampedArray(n * 4);
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < n; i++)
    heights[i] = 0.1 * Math.pow(Math.max(0, (elevation[i] - seaLevel) / (1 - seaLevel)), 1.22);

  // Exponentially spaced taps over the near lip, adjacent ridge and skyline.
  const rays = [-1, 0, 1].map((side) =>
    [1, 2, 3, 5, 8, 13, 21, 34].map((d) => {
      const dx = side * d,
        dy = -Math.round(((d * h) / w) * (side ? 0.47 : 1));
      return [dx, dy, 1 / Math.hypot((2 * dx) / w, (2 * dy) / h)];
    }),
  );
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        j = i * 4;
      const gx = (heights[x ? i - 1 : i] - heights[x < w - 1 ? i + 1 : i]) * w * 0.25;
      const gz = (heights[y ? i - w : i] - heights[y < h - 1 ? i + w : i]) * h * 0.25;
      surface[j] = 128 + gx * 31;
      surface[j + 1] = 128 + gz * 31;
      if (elevation[i] < seaLevel) {
        minerals.set([228, 216, 185, 0], j);
        continue;
      }
      for (let k = 0; k < 3; k++) {
        let horizon = 0;
        for (const [dx, dy, inv] of rays[k]) {
          if (x + dx < 0 || x + dx >= w || y + dy < 0) break;
          horizon = Math.max(horizon, (heights[i + dy * w + dx] - heights[i]) * inv);
        }
        if (k === 2) minerals[j + 3] = horizon * 80;
        else surface[j + 2 + k] = horizon * 80;
      }
      // Silk, ochre, malachite, azurite. Leave brush grain, exposed faces,
      // snow, wet margins and vegetation changes to the moving camera.
      const a = (elevation[i] - seaLevel) / (1 - seaLevel);
      const ochre = smooth(0, 0.14, a);
      const green = smooth(0.08, 0.34, a + 0.14 * vegetation[i]);
      const blue = smooth(0.36, 0.68, a);
      const sand = (1 - smooth(0.12, 0.36, moisture[i])) * smooth(0.2, 0.4, temperature[i]) * 0.9;
      const wash = (s, o, g, b, d) => lerp(lerp(lerp(lerp(s, o, ochre), g, green), b, blue), d, sand);
      minerals[j] = wash(230, 204, 54, 36, 209);
      minerals[j + 1] = wash(217, 167, 138, 92, 166);
      minerals[j + 2] = wash(186, 105, 111, 128, 107);
    }
  return { surface, minerals };
}

function packWorldTextures(gl, world, selectedRealmId = null, { preferHalfFloat = true, baked = false, flowTexture = false } = {}) {
  const { terrain, geopolitics } = world;
  const w = terrain.width;
  const h = terrain.height;
  const n = w * h;

  const reliefBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    reliefBytes[o] = clamp(Math.round(terrain.coastDist[i] * 255), 0, 255);
    reliefBytes[o + 1] = clamp(Math.round(terrain.ao[i] * 255), 0, 255);
    reliefBytes[o + 2] = clamp(Math.round(terrain.vegetation[i] * 255), 0, 255);
    reliefBytes[o + 3] = clamp(Math.round((geopolitics.settlementHeat?.[i] || 0) * 255), 0, 255);
  }

  const flow = flowTexture && terrain.flow;
  if (flow && flow.bytes?.length !== flow.width * flow.height * 4) throw Error('Invalid ATLAS flow raster');
  const urbanBytes = flow ? null : new Uint8Array(n * 4);
  if (!flow) for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (flowTexture) {
      urbanBytes[o] = urbanBytes[o + 1] = 128;
      urbanBytes[o + 2] = urbanBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
      continue;
    }
    urbanBytes[o] = clamp(Math.round((geopolitics.urbanCore?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 1] = clamp(Math.round((geopolitics.farmField?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 2] = clamp(Math.round((geopolitics.roadMask?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 3] = clamp(Math.round((geopolitics.settlementHeat?.[i] || 0) * 255), 0, 255);
  }

  const borderBytes = buildBorderBytes(world);
  const idBytes = buildIdBytes(world);
  const lutBytes = buildRealmLutBytes(geopolitics, selectedRealmId);

  let terrainTex;
  if (preferHalfFloat) {
    terrainTex = createHalfFloatTerrainTex(gl, w, h, terrain);
  } else {
    const tBytes = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      tBytes[o] = clamp(Math.round(terrain.elevation[i] * 255), 0, 255);
      tBytes[o + 1] = clamp(Math.round(terrain.moisture[i] * 255), 0, 255);
      tBytes[o + 2] = clamp(Math.round(terrain.temperature[i] * 255), 0, 255);
      tBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
    }
    terrainTex = __tex_createTex2D(gl, w, h, tBytes, gl.LINEAR);
  }

  const fields = baked && bakeRelief(terrain);
  return {
    surfaceTex: fields ? __tex_createTex2D(gl, w, h, fields.surface, gl.LINEAR) : null,
    mineralTex: fields ? __tex_createTex2D(gl, w, h, fields.minerals, gl.LINEAR) : null,
    width: w,
    height: h,
    terrainTex,
    reliefTex: __tex_createTex2D(gl, w, h, reliefBytes, gl.LINEAR),
    borderTex: __tex_createTex2D(gl, w, h, borderBytes, gl.LINEAR),
    idTex: __tex_createTex2D(gl, w, h, idBytes, gl.NEAREST),
    realmLutTex: __tex_createTex2D(gl, 256, 2, lutBytes, gl.NEAREST),
    urbanTex: flow ? __tex_createTex2D(gl, flow.width, flow.height, flow.bytes, gl.LINEAR)
      : __tex_createTex2D(gl, w, h, urbanBytes, gl.LINEAR),
    dispose() {
      gl.deleteTexture(this.surfaceTex);
      gl.deleteTexture(this.mineralTex);
      gl.deleteTexture(this.terrainTex);
      gl.deleteTexture(this.reliefTex);
      gl.deleteTexture(this.borderTex);
      gl.deleteTexture(this.idTex);
      gl.deleteTexture(this.realmLutTex);
      gl.deleteTexture(this.urbanTex);
    },
  };
}

function buildBorderBytes(world) {
  const { terrain, geopolitics, fogField } = world;
  const n = terrain.width * terrain.height;
  const out = new Uint8Array(n * 4);
  const rb = geopolitics.realmBorderNorm;
  const pb = geopolitics.provBorderNorm;
  const wm = geopolitics.warMaskNorm;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = clamp(Math.round((rb ? rb[i] : 1) * 255), 0, 255);
    out[o + 1] = clamp(Math.round((pb ? pb[i] : 1) * 255), 0, 255);
    out[o + 2] = clamp(Math.round((wm ? wm[i] : 0) * 255), 0, 255);
    out[o + 3] = clamp(Math.round((fogField ? fogField[i] : 1.0) * 255), 0, 255);
  }
  return out;
}

function buildIdBytes(world) {
  const { terrain, geopolitics } = world;
  const n = terrain.width * terrain.height;
  const out = new Uint8Array(n * 4);
  const rm = geopolitics.realmMap;
  const pm = geopolitics.provinceMap;
  const bm = terrain.biome;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = rm ? rm[i] : 0;
    out[o + 1] = pm ? pm[i] : 0;
    out[o + 2] = bm[i];
    out[o + 3] = 0;
  }
  return out;
}

function buildRealmLutBytes(geopolitics, selectedRealmId = null) {
  const out = new Uint8Array(256 * 2 * 4);
  const realms = geopolitics.realms || [];
  const selected = realms.find((r) => r.id === selectedRealmId) || realms[0] || null;

  for (const r of realms) {
    const idx = clamp(r.index, 1, 255);
    const o0 = idx * 4;
    out[o0] = r.rgb[0];
    out[o0 + 1] = r.rgb[1];
    out[o0 + 2] = r.rgb[2];
    out[o0 + 3] = 255;

    const o1 = (256 + idx) * 4;
    let status = 'neutral';
    if (selected) {
      if (r.id === selected.id) status = 'self';
      else status = selected.relations?.[r.id] || 'neutral';
    }
    const dc = DIPLO_COLORS[status] || DIPLO_COLORS.neutral;
    out[o1] = dc[0];
    out[o1 + 1] = dc[1];
    out[o1 + 2] = dc[2];
    out[o1 + 3] = dc[3];
  }
  return out;
}

function refreshPoliticalGPU(gl, texPack, world, selectedRealmId) {
  if (!texPack) return;
  updateTex2D(gl, texPack.borderTex, texPack.width, texPack.height, buildBorderBytes(world));
  updateTex2D(gl, texPack.idTex, texPack.width, texPack.height, buildIdBytes(world));
  updateTex2D(gl, texPack.realmLutTex, 256, 2, buildRealmLutBytes(world.geopolitics, selectedRealmId));
}

function refreshDiplomacyLUT(gl, texPack, geopolitics, selectedRealmId) {
  if (!texPack) return;
  updateTex2D(gl, texPack.realmLutTex, 256, 2, buildRealmLutBytes(geopolitics, selectedRealmId));
}



// ======== src/renderer/shaders.js ========
// AAA Multi-Scale GLSL ES 3.00 Cartographic Shader Suite (Hydrogen Polish):
// - Camera-focused non-uniform vertex grid warp (3.1x local resolution around zoomed peaks & cities!)
// - Seamless infinite horizon ocean/vellum/silk skirt (zero floating trapezoid map edges!)
// - Depth-tested 3D terrain-hugging Catmull-Rom spline roads, passes & sea lanes (100% mountain-occluded!)
// - Analytical Voronoi multi-orientation parish strip farmlands + slope/forest attenuation
// - Organic multi-lobe cities with quantized suburban cottages, varied-angle streets & world-space shaded curtain walls
// - Natural deep-teal flowing rivers with fertile banks + fwidth() anti-aliased shorelines
// - Separated land-frontier borders, noise-feathered organic Fog of War, aerial perspective & Mie sun-rim

const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform float uNightFactor;
uniform float uPaperGrain;
uniform float uTime;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 col = mix(uSkyHorizon, uSkyTop, clamp(vUv.y * 1.15, 0.0, 1.0));
  col += (1.0 - smoothstep(0.0, 0.55, vUv.y)) * (1.0 - uPaperGrain) * vec3(0.04, 0.03, 0.025) * (1.0 - uNightFactor * 0.7);

  if (uNightFactor > 0.2 && uPaperGrain < 0.3) {
    vec2 gUv = vUv * vec2(220.0, 130.0);
    vec2 cell = floor(gUv);
    vec2 f = fract(gUv) - 0.5;
    float h = hash21(cell);
    if (h > 0.992) {
      float dotStar = smoothstep(0.30, 0.04, length(f));
      float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + h * 90.0);
      col += vec3(0.78, 0.88, 1.0) * dotStar * twinkle * smoothstep(0.2, 0.85, uNightFactor) * smoothstep(0.30, 0.85, vUv.y);
    }
  }

  if (uPaperGrain > 0.3) {
    float g = (hash21(floor(vUv * 420.0)) - 0.5) * 0.024 * uPaperGrain;
    float vig = 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.24;
    col = col * vig + g;
  }

  fragColor = vec4(col, 1.0);
}
`;

// ======================== INFINITE HORIZON OCEAN / PARCHMENT / SILK SKIRT ========================
const SKIRT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
out vec3 vWorldPos;
void main() {
  vec3 wp = vec3(aPos.x, 0.0, aPos.y);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const SKIRT_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;

uniform sampler2D uNoiseTex;
uniform sampler2D uDetailTex;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uWaterTint;
uniform vec3 uFogColor;
uniform vec3 uSkyHorizon;
uniform float uTime;
uniform float uNightFactor;
uniform float uPaperGrain;
uniform int uStyleMode;

out vec4 fragColor;

void main() {
  vec2 uv = vWorldPos.xz * 0.5 + 0.5;
  vec4 nSample = texture(uNoiseTex, uv * 4.5);
  vec4 det = texture(uDetailTex, uv * 9.5);
  vec3 col = uWaterTint;

  float wrapFlat = clamp((normalize(uSunDir).y + 0.30) / 1.30, 0.0, 1.0);
  if (uStyleMode == 1) {
    // Antique verdigris-vellum open sea + delicate compass rhumb grid
    col += (nSample.b - 0.5) * 0.055 + (det.a - 0.5) * 0.025;
    vec2 grid = abs(fract(uv * 10.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    col = mix(col, vec3(0.40, 0.36, 0.28), graticule * 0.13);
    col *= mix(0.90, 1.05, wrapFlat);
  } else if (uStyleMode == 4) {
    // Aged Imperial Silk Scroll open sea
    col += (det.a - 0.5) * 0.035 + (nSample.b - 0.5) * 0.05;
    col *= mix(0.92, 1.05, wrapFlat);
  } else if (uStyleMode == 3) {
    // War Room dark obsidian tactical grid
    vec2 grid = abs(fract(uv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    col += vec3(0.18, 0.26, 0.36) * graticule * 0.16;
  } else {
    // Living open ocean swells matching TERRAIN_FS seamlessly!
    vec2 w1 = texture(uNoiseTex, uv * 7.5 + vec2(uTime * 0.022, -uTime * 0.016)).ba - 0.5;
    vec2 w2 = texture(uNoiseTex, uv * 13.0 + vec2(-uTime * 0.018, uTime * 0.024)).ba - 0.5;
    vec3 wN = normalize(vec3((w1.x + w2.x) * 0.18, 1.0, (w1.y - w2.y) * 0.18));
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 H = normalize(L + V);
    float spec = pow(max(0.0, dot(wN, H)), 56.0);
    float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.2);
    if (uStyleMode == 2 || uStyleMode == 5) {
      vec2 grid = abs(fract(uv * 12.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
      col += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.16;
    }
    col = col * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L)))) + uSunColor * spec * 0.58;
    col = mix(col, uFogColor * 1.10, fresnel * 0.22);
  }

  if (uStyleMode == 4) col = mix(col, col * vec3(0.18, 0.30, 0.46) + vec3(0.012, 0.042, 0.073), uNightFactor);
  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.85, 4.4, camDist) * 0.44;
  vec3 hazeCol = mix(uFogColor, uSkyHorizon, 0.45);
  col = mix(col, hazeCol, haze);
  float farFade = smoothstep(1.45, 5.6, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  col = mix(col, mix(uFogColor, uSkyHorizon, 0.78), farFade * 0.95);
  fragColor = vec4(col, 1.0);
}
`;

// ======================== CAMERA-FOCUSED NON-UNIFORM TERRAIN VERTEX SHADER ========================
const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform vec2 uFocusUv;
uniform float uZoom;

out vec2 vUv;
out vec3 vWorldPos;
out float vElevation;

// Smooth strictly-monotonic 1D warp: pins [0, 1] edges while concentrating vertex density up to 4.5x around zoomed peaks/cities!
float warpAxis(float t, float focus, float strength) {
  float f = clamp(focus, 0.08, 0.92);
  float p = 1.0 + strength * 1.45;
  float warped = (t <= f)
    ? f * (1.0 - pow(max(0.0, 1.0 - t / f), p))
    : f + (1.0 - f) * pow(max(0.0, (t - f) / (1.0 - f)), p);
  return mix(t, warped, strength * 0.78);
}

void main() {
  float wStr = smoothstep(0.16, 0.76, uZoom);
  vec2 uv = wStr > 0.001
    ? vec2(warpAxis(aUv.x, uFocusUv.x, wStr), warpAxis(aUv.y, uFocusUv.y, wStr))
    : aUv;
  vUv = uv;
  float elev = texture(uTerrainTex, uv).r;
  vElevation = elev;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float wy = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;
  vec3 worldPos = vec3(uv.x * 2.0 - 1.0, wy, uv.y * 2.0 - 1.0);
  vWorldPos = worldPos;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const TERRAIN_FS = `#version 300 es
precision highp float;
uniform vec4 uSeason;
uniform vec3 uSite;
uniform sampler2D uGroundWash;
uniform sampler2D uBrushTex;

in vec2 vUv;
in vec3 vWorldPos;
in float vElevation;

uniform sampler2D uTerrainTex;
#ifdef ATLAS_BAKED
uniform sampler2D uSurfaceTex;
uniform sampler2D uMineralTex;
#endif
uniform sampler2D uReliefTex;
uniform sampler2D uBorderTex;
uniform sampler2D uIdTex;
uniform sampler2D uRealmLutTex;
uniform sampler2D uNoiseTex;  // Cloud & silk/water atlas
uniform sampler2D uDetailTex; // Mipmapped high-frequency rock crag / tree canopy / eroded grit / ink hatch atlas!
uniform sampler2D uUrbanTex;  // R=urbanCore, G=farmField, B=roadMask, A=settlementHeat

uniform vec2 uFocusUv;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform float uNightFactor;
uniform float uGoldenFactor;

uniform float uTime;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform float uTexelSize;
uniform float uZoom;          // 0.0 orbital -> 1.0 deep tactical close-up!

uniform int uStyleMode;       // 0=skyrim, 1=parchment, 2=political, 3=warroom, 4=xianxia (Chinese Scroll), 5=orbital
uniform int uMapMode;         // 0=hybrid, 1=terrain, 2=political, 3=diplomacy, 4=prosperity, 5=fog
uniform vec3 uWaterTint;
uniform vec3 uShallowTint;
uniform vec3 uFogColor;
uniform vec3 uSkyHorizon;
uniform float uBorderOpacity;
uniform float uFillOpacityHybrid;
uniform float uFillOpacityPolitical;
uniform float uContourStrength;
uniform float uPaperGrain;
uniform float uCoastalRipples;
uniform float uInkEdges;
uniform float uCityLightBoost;

uniform float uCloudDensity;
uniform vec2 uWindOffset;
uniform float uFogEnabled;
uniform float uShowBorders;
uniform float uHoveredProv;
uniform float uSelectedProv;
uniform float uSelectedRealm;
uniform int uShadowSteps;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Fast analytical 2x2 centered Voronoi cell ID for organic multi-orientation parish farmlands (2.25x faster on mobile/SW)!
vec2 voronoiParish(vec2 p) {
  vec2 q = p - 0.5;
  vec2 n = floor(q);
  vec2 f = fract(q);
  float md = 8.0;
  vec2 bestId = n;
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g) * 0.56 + 0.22;
      vec2 r = g + o - (f + 0.5);
      float d = dot(r, r);
      if (d < md) {
        md = d;
        bestId = n + g;
      }
    }
  }
  return bestId;
}

float sampleCloudShadow(vec2 uv) {
  vec2 p = uv * 1.25 + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.95 - uWindOffset * 0.35 + warp * 0.10).g;
  float n = c1 * 0.66 + c2 * 0.34;
  float thresh = mix(0.76, 0.42, clamp(uCloudDensity, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.17, n);
}

float sampleHeight(vec2 uv) {
  float e = texture(uTerrainTex, clamp(uv, 0.002, 0.998)).r;
  float alt = max(0.0, (e - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  return alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;
}

// Adaptive Raymarched Cast Terrain Shadow (crisp mountain valley shadows; scales cleanly on software & hardware GPUs!)
float computeTerrainShadow(vec2 uv, float h0, vec3 sunDir) {
  vec2 rayDir = normalize(sunDir.xz + vec2(0.0001));
  float slopePerUv = (sunDir.y / max(0.25, length(sunDir.xz))) * 2.0;
  float shade = 1.0;
  for (int i = 1; i <= 5; i++) {
    if (i > uShadowSteps) break;
    float fi = float(i);
    float dist = 0.0056 * fi * (1.0 + 0.24 * fi);
    float hSample = sampleHeight(uv + rayDir * dist);
    float rayH = h0 + dist * slopePerUv * 0.95;
    if (hSample > rayH) {
      float penumbra = clamp((hSample - rayH) * 28.0, 0.0, 1.0);
      shade = min(shade, 1.0 - penumbra * 0.68);
    }
  }
  return shade;
}

// High-Detail Natural Biome Coloration with Faceted Rock Crags & Individual Tree Canopy Stippling!
vec3 naturalBiomeColor(float alt, float moisture, float temp, float veg, float slope, float crag, float canopy, float grit) {
  vec3 beach = mix(vec3(0.66, 0.60, 0.46), vec3(0.76, 0.70, 0.56), grit);
  vec3 grass = mix(vec3(0.38, 0.46, 0.24), vec3(0.20, 0.35, 0.18), moisture);
  grass *= mix(0.85, 1.14, grit);

  vec3 forestBase = mix(vec3(0.07, 0.15, 0.09), vec3(0.18, 0.33, 0.19), canopy);
  vec3 taigaBase  = mix(vec3(0.07, 0.13, 0.12), vec3(0.17, 0.29, 0.23), canopy);
  vec3 tundra = mix(vec3(0.38, 0.40, 0.35), vec3(0.56, 0.57, 0.52), grit * 0.6 + crag * 0.4);
  vec3 desert = mix(vec3(0.64, 0.48, 0.30), vec3(0.80, 0.66, 0.44), grit * 0.7 + crag * 0.3);

  vec3 rock = mix(vec3(0.16, 0.17, 0.20), vec3(0.42, 0.40, 0.38), crag);
  vec3 snow = mix(vec3(0.82, 0.88, 0.94), vec3(0.97, 0.99, 1.00), crag * 0.5 + 0.5);

  vec3 lowCol = grass;
  float forestMask = smoothstep(0.32, 0.68, veg);
  lowCol = mix(lowCol, forestBase, forestMask);
  lowCol = mix(lowCol, desert, smoothstep(0.55, 0.76, temp) * (1.0 - smoothstep(0.16, 0.42, moisture)));
  lowCol = mix(lowCol, taigaBase, (1.0 - smoothstep(0.22, 0.44, temp)) * smoothstep(0.28, 0.58, moisture));
  lowCol = mix(lowCol, tundra, 1.0 - smoothstep(0.14, 0.30, temp));
  lowCol = mix(beach, lowCol, smoothstep(0.0, 0.015, alt));

  float rockMask = clamp(smoothstep(0.26, 0.48, alt) + smoothstep(0.20, 0.46, slope) * 0.82, 0.0, 1.0);
  vec3 col = mix(lowCol, rock, rockMask);

  float snowLine = mix(0.30, 0.64, clamp(temp, 0.0, 1.0));
  float snowMask = smoothstep(snowLine, snowLine + 0.14, alt + (crag - 0.45) * 0.12) * (1.0 - smoothstep(0.36, 0.68, slope) * 0.62);
  col = mix(col, snow, clamp(snowMask, 0.0, 1.0));
  return col;
}

vec3 shadeOcean(float ripplePixel, float coastDist, float temp, float crag, float grit, float hatch, vec4 nSample, vec3 L, vec3 V, float wrapLight, float totalShadow, float cloudShadow) {
  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float edgeFade = smoothstep(0.0, 0.085, edgeDist);
  float shoreProx = smoothstep(0.02, 0.50, coastDist) * edgeFade;
  vec3 waterCol = mix(uWaterTint, uShallowTint, pow(shoreProx, 2.05));

  float effPaperShadow = mix(1.0, totalShadow, edgeFade);
  if (uStyleMode == 1) {
    // PARCHMENT: Antique verdigris-vellum sea + tight coastal copperplate ink rings + rhumb grid!
    waterCol += (nSample.b - 0.5) * 0.055 + (hatch - 0.5) * 0.025;
    float rippleBand = smoothstep(0.34, 0.50, coastDist) * edgeFade;
    float ripples = smoothstep(0.84, 0.97, sin(coastDist * 260.0 - uTime * 0.35));
    waterCol = mix(waterCol, vec3(0.34, 0.28, 0.20), ripples * rippleBand * 0.38);
    vec2 grid = abs(fract(vUv * 10.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol = mix(waterCol, vec3(0.40, 0.36, 0.28), graticule * 0.13);
    return waterCol * mix(0.90, 1.05, wrapLight * effPaperShadow);
  }
  if (uStyleMode == 4) {
    // CHINESE CULTIVATION SCROLL (青绿山水): Aged Imperial Silk Sea + Curling Wave Scroll (水纹)!
    // From a distant ink chart to translucent green shallows. All of
    // the moving marks follow world coordinates, even during an orbit.
    waterCol += (hatch - 0.5) * 0.035 + (nSample.b - 0.5) * 0.05;
    float inlet = smoothstep(0.14, 0.50, coastDist) * edgeFade;
    float curl = nSample.r * 3.2 + nSample.g * 1.5;
    float waveLines = smoothstep(0.82, 0.96, sin(coastDist * 218.0 + curl - uTime * 0.45));
    waterCol = mix(waterCol, vec3(0.22, 0.42, 0.44), waveLines * inlet * 0.28);
    float close = smoothstep(0.21, 0.65, uZoom) * edgeFade;
    if (close > 0.001) {
      // Two offset washes. Short broken strokes catch the light between
      // them. Fade the ink at low resolution to suppress flicker.
      vec2 uv = vUv * vec2(5.5, 28.0);
      vec2 ripples = texture(uNoiseTex, uv + vec2(0.004,-0.014)*uTime).rg;
      float swell = ripples.r * 0.58 + ripples.g * 0.42;
      float depth = smoothstep(0.24, 0.51, coastDist + (nSample.r-0.5)*0.024);
      vec3 jade = mix(vec3(0.095,0.255,0.30),vec3(0.19,0.47,0.49),inlet);
      jade = mix(jade,vec3(0.54,0.77,0.67),depth*depth);
      jade += vec3(0.17,0.16,0.13)*(swell-0.5) + (grit-0.5)*0.046;
      float line = vUv.y*365.0 + vUv.x*47.0 + 1.8*swell + 0.48*nSample.g - uTime*0.19;
      float streak = 1.0-smoothstep(0.02,0.145,abs(fract(line)-0.5));
      float ink = smoothstep(0.53,0.78,ripples.g+0.36*(nSample.r-0.5));
      float visible = 1.0-smoothstep(0.18,0.55,ripplePixel);
      jade += vec3(0.43,0.39,0.25)*ink*streak*visible;
      // Broken cream lines approach the strand. Skip the fine line when
      // its spacing falls below the pixel footprint.
      float run = coastDist*37. + swell*.77 + curl*.11 - uTime*.33;
      float comb = 1.-smoothstep(.015,.14,abs(fract(run)-.5));
      float wash = comb*smoothstep(.372,.48,coastDist)*smoothstep(.38,.60,ripples.g);
      jade = mix(jade,vec3(.88,.96,.84),wash*visible*.54);
      // A sliver of reflected sky, broken by the moving brush marks. V is
      // the eye direction. Turning the camera moves the trail across the sea.
      float spec = smoothstep(.49,.98,dot(V,vec3(-L.x,L.y,-L.z)));
      float fleck = smoothstep(.53,.69,swell+.14*(grit-.5));
      float glint = spec*(.09+visible*fleck*(.27+.62*streak));
      vec3 reflection = mix(vec3(.82,.93,.87),vec3(1.,.63,.32),uGoldenFactor);
      reflection = mix(reflection,vec3(.41,.70,.97),uNightFactor);
      jade *= mix(vec3(1.),vec3(.94,.77,.8),uGoldenFactor);
      jade += glint*reflection*(.69+.87*uGoldenFactor+1.6*uNightFactor);
      float lace = coastDist + (grit-0.5)*0.009 + 0.0025*sin(uTime*1.6+curl*4.0);
      float breaking = smoothstep(0.476,0.501,lace);
      jade = mix(jade,vec3(0.92,0.91,0.72),breaking*0.72);
      waterCol = mix(waterCol, jade, close);
    }
    return waterCol * mix(0.92, 1.05, wrapLight * effPaperShadow);
  }
  if (uStyleMode == 3) {
    // WAR ROOM: Crisp bathymetric contour rings + dark obsidian grid
    float bathy = 1.0 - smoothstep(0.0, 0.055, abs(fract(coastDist * 20.0) - 0.5));
    waterCol += vec3(0.08, 0.16, 0.26) * bathy * shoreProx * 0.86;
    vec2 grid = abs(fract(vUv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol += vec3(0.18, 0.26, 0.36) * graticule * 0.16;
    return waterCol * mix(1.0, mix(0.80, 1.10, totalShadow), edgeFade);
  }

  // SKYRIM / POLITICAL / ORBITAL: Living animated ocean waves, shoal bathymetry & crisp coastal surf
  vec2 w1 = texture(uNoiseTex, vUv * 7.5 + vec2(uTime * 0.022, -uTime * 0.016)).ba - 0.5;
  vec2 w2 = texture(uNoiseTex, vUv * 13.0 + vec2(-uTime * 0.018, uTime * 0.024)).ba - 0.5;
  vec3 wN = normalize(vec3((w1.x + w2.x) * 0.18, 1.0, (w1.y - w2.y) * 0.18));
  vec3 H = normalize(L + V);
  float spec = pow(max(0.0, dot(wN, H)), 56.0) * (1.0 - cloudShadow * 0.8);
  float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.2);

  waterCol = mix(waterCol, waterCol * 1.15, smoothstep(0.40, 0.50, coastDist) * grit * 0.26 * edgeFade);

  float polarIce = (1.0 - smoothstep(0.06, 0.16, temp)) * smoothstep(0.36, 0.49, coastDist) * smoothstep(0.35, 0.68, crag) * edgeFade;
  waterCol = mix(waterCol, vec3(0.80, 0.90, 0.96), polarIce * 0.72);

  float surfWave = 0.5 + 0.5 * sin(coastDist * 220.0 - uTime * 2.2 + grit * 4.5);
  float foam = smoothstep(0.478, 0.50, coastDist) * (0.35 + 0.65 * surfWave) * edgeFade;
  waterCol = mix(waterCol, vec3(0.84, 0.92, 0.96), foam * 0.34);

  if (uStyleMode == 2 || uStyleMode == 5) {
    vec2 grid = abs(fract(vUv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.16;
  }

  float effOceanShadow = mix(1.0, totalShadow, edgeFade);
  vec3 lit = waterCol * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L))) * effOceanShadow);
  lit += uSunColor * spec * 0.58;
  lit = mix(lit, uFogColor * 1.10, fresnel * 0.22);
  return lit;
}

void main() {
  vec4 tData = texture(uTerrainTex, vUv);
  vec4 rData = texture(uReliefTex, vUv);
  vec4 bData = texture(uBorderTex, vUv);
  vec4 idData = texture(uIdTex, vUv);

#ifdef ATLAS_LOW
  vec4 detCoarse = texture(uDetailTex, vUv * 18.);
  vec4 detFine = detCoarse;
#else
  vec4 detCoarse = texture(uDetailTex, vUv * 9.5);
  vec4 detFine   = texture(uDetailTex, vUv * 24.0);
#endif
  vec4 nSample   = texture(uNoiseTex, vUv * 4.5);

  float crag   = clamp(detCoarse.r * 0.58 + detFine.r * 0.42, 0.0, 1.0);
  float canopy = clamp(detCoarse.g * 0.45 + detFine.g * 0.55, 0.0, 1.0);
  float grit   = clamp(detCoarse.b * 0.55 + detFine.b * 0.45, 0.0, 1.0);
  float hatch  = clamp(detCoarse.a * 0.50 + detFine.a * 0.50, 0.0, 1.0);

  float elev = tData.r;
  float moisture = tData.g;
  float temp = tData.b;
  // Hosts drawing their own towns may bind a flow map in the urban
  // slot. RG encode a unit phase vector, B channel depth, A coverage.
#ifdef ATLAS_FLOW_TEXTURE
  vec4 stream = texture(uUrbanTex, vUv);
  float river = clamp(stream.a*(1.+(grit-.5)*.24),0.,1.);
#else
  float river = tData.a;
#endif

  float coastDist = rData.r;
  float ao = rData.g;
  float veg = rData.b;
  float cityHeat = rData.a;

  float realmBorderDist = bData.r;
  float provBorderDist = bData.g;
  float warMask = bData.b;
  float fogVis = uFogEnabled > 0.5 ? bData.a : 1.0;

  float realmId = idData.r;
  float provId = idData.g;

#ifdef ATLAS_FLOW_TEXTURE
  vec4 uData = vec4(0.0);
#else
  vec4 uData = texture(uUrbanTex, vUv);
#endif
  float urbanCore = uData.r;

  // Sub-texel organic coastline curve strictly along shore edge + fwidth() anti-aliased shoreline blend!
  float shoreBand = exp(-pow((coastDist - 0.50) * 30.0, 2.0)) * (1.0 - smoothstep(0.08, 0.24, urbanCore));
  float shorePerturb = ((detCoarse.r - 0.5) * 0.0034 + (detFine.b - 0.5) * 0.0014) * shoreBand;
  float effElev = elev + shorePerturb;
  float shoreDelta = effElev - uSeaLevel;
  float shoreAA = max(0.0014, fwidth(shoreDelta) * 1.15);
  float ripplePixel = fwidth(vUv.y*365.0 + vUv.x*47.0);
  float landMix = smoothstep(-shoreAA, shoreAA, shoreDelta);

  float alt = max(0.0, shoreDelta / max(0.001, 1.0 - uSeaLevel));
#ifdef ATLAS_BAKED
  vec4 surface = texture(uSurfaceTex,vUv);
  vec4 mineral = texture(uMineralTex,vUv);
  vec2 slopeXZ = (surface.rg*255.-128.)*(uReliefScale/3.1);
  vec3 N = normalize(vec3(slopeXZ.x,1.,slopeXZ.y));
  float macroSlope = 1.-N.y;
#else
  float hCenter = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  // High-resolution terrain normal + micro-relief normal perturbation!
  float eps = uTexelSize * 1.1;
  float hL = sampleHeight(vUv - vec2(eps, 0.0));
  float hR = sampleHeight(vUv + vec2(eps, 0.0));
  float hD = sampleHeight(vUv - vec2(0.0, eps));
  float hU = sampleHeight(vUv + vec2(0.0, eps));
  float worldStep = eps * 4.0;
  vec3 N = normalize(vec3(hL - hR, worldStep, hD - hU));
  float macroSlope = clamp(1.0 - N.y, 0.0, 1.0);

  if (landMix > 0.01) {
    float dStep = 0.036;
    vec4 dRx = texture(uDetailTex, vUv * 24.0 + vec2(dStep, 0.0));
    vec4 dRy = texture(uDetailTex, vUv * 24.0 + vec2(0.0, dStep));

    float forestW = smoothstep(0.32, 0.68, veg) * (1.0 - smoothstep(0.28, 0.50, alt));
    float rockW   = clamp(smoothstep(0.20, 0.46, alt) + macroSlope * 1.4, 0.0, 1.0);

    float m0 = detFine.r * rockW * 1.35 + detFine.g * forestW * 0.95 + detFine.b * 0.45;
    float mx = dRx.r * rockW * 1.35 + dRx.g * forestW * 0.95 + dRx.b * 0.45;
    float my = dRy.r * rockW * 1.35 + dRy.g * forestW * 0.95 + dRy.b * 0.45;

    float bumpStrength = (uStyleMode == 1) ? 0.32 : (uStyleMode == 4 ? 0.40 : 0.60);
    N = normalize(N + vec3((m0 - mx) * bumpStrength, 0.0, (m0 - my) * bumpStrength));
  }

#endif
  float slope = clamp(1.0 - N.y, 0.0, 1.0);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndl = max(0.0, dot(N, L));
  float wrapLight = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);

#ifdef ATLAS_BAKED
  float side = L.x>0. ? mineral.a : surface.b;
  float horizon = mix(surface.a,side,smoothstep(.03,.85,abs(L.x))) * (31.875*uReliefScale);
  float occlusion = horizon*length(L.xz)-L.y;
  float terrainShadow = 1.-.66*smoothstep(-.12,.22,occlusion);
  vec2 cloudUV = vUv*2.2+uWindOffset*.55;
  vec2 vapour = texture(uNoiseTex,cloudUV).rg;
  float cloudShadow = smoothstep(.49,.75,vapour.x)*uCloudDensity;
#else
  float terrainShadow = landMix > 0.01 ? computeTerrainShadow(vUv, hCenter, L) : 1.0;
  vec2 shadowUv = vUv - L.xz * (0.045 / max(0.28, L.y));
  float cloudShadow = uCloudDensity > 0.01 ? sampleCloudShadow(shadowUv) * clamp(uCloudDensity * 1.15, 0.0, 0.92) : 0.0;
#endif
  float totalShadow = terrainShadow * mix(1.0, 0.42, cloudShadow * (1.0 - uNightFactor * 0.65));

  vec3 oceanCol = (landMix < 0.99)
    ? shadeOcean(ripplePixel, coastDist, temp, crag, grit, hatch, nSample, L, V, wrapLight, totalShadow, cloudShadow)
    : vec3(0.0);

  if (uStyleMode == 4)
    oceanCol = mix(oceanCol, oceanCol * vec3(0.18, 0.30, 0.46) + vec3(0.012, 0.042, 0.073), uNightFactor);
  vec3 landCol = vec3(0.0);

  // ======================== LAND / HIGH-DETAIL RELIEF SHADING ========================
  if (landMix > 0.01) {
    vec3 surf = naturalBiomeColor(alt, moisture, temp, veg, slope, crag, canopy, grit);

    // Natural deep-teal continuous rivers with darkened fertile riverbanks & subtle downstream shimmer (no neon cyan!)
#ifdef ATLAS_FLOW_TEXTURE
    float riverMask = smoothstep(0.22, 0.52, river);
    float riverFlow = 0.5 + 0.5 * dot(stream.rg*2.0-1.0,vec2(cos(uTime*1.6),sin(uTime*1.6)));
    // Even narrow reaches keep a dark thread through the middle.
    float shallows = 1.-smoothstep(.26,.86,stream.b*.43+river*.57);
#else
    float riverMask = smoothstep(0.10, 0.48, river);
    float shallows = 1.0-smoothstep(0.30,0.90,river);
    float riverFlow = 0.5 + 0.5 * sin(vUv.x * 180.0 + vUv.y * 160.0 - uTime * 2.6 + grit * 4.0 + nSample.g*7.);
#endif
    float riverBank = smoothstep(0.035, 0.22, river) * (1.0 - riverMask);
    vec3 riverCol = uStyleMode == 1 ? vec3(0.42, 0.52, 0.49)
      : uStyleMode == 4 ? vec3(0.19, 0.50, 0.53)
      : uStyleMode == 3 ? vec3(0.12, 0.34, 0.52)
      : mix(uWaterTint * 1.15, uShallowTint * 1.30, 0.62 + 0.14 * riverFlow);

    // Subtle darkened moist riverbank soil & riparian grass
    surf *= mix(1.0, 0.78, riverBank * 0.72);

    if (uStyleMode == 1) {
      // PARCHMENT: Aged vellum + delicate watercolor wash + engraved copperplate hatching + stippled trees!
      vec3 vellum = vec3(0.89, 0.82, 0.67) + (nSample.b - 0.5) * 0.07 + (grit - 0.5) * 0.035;
      vec3 wash = mix(vellum, surf * vec3(1.06, 1.00, 0.86), 0.42);
      float treeStipple = smoothstep(0.35, 0.72, veg) * smoothstep(0.45, 0.85, canopy) * (1.0 - smoothstep(0.28, 0.50, alt));
      wash = mix(wash, vec3(0.24, 0.30, 0.18), treeStipple * 0.42);
      float shadowSide = clamp(1.0 - ndl * 1.15, 0.0, 1.0);
      float ridgeHatch = smoothstep(0.16, 0.48, slope) * smoothstep(0.25, 0.80, shadowSide) * smoothstep(0.30, 0.72, hatch);
      float ridgeLine  = smoothstep(0.34, 0.65, slope) * smoothstep(0.45, 0.85, crag);
      wash = mix(wash, vec3(0.22, 0.15, 0.09), clamp(ridgeHatch * 0.62 + ridgeLine * 0.34, 0.0, 0.80));
      float shoreInk = 1.0 - smoothstep(0.50, 0.516, coastDist);
      wash = mix(wash, vec3(0.20, 0.14, 0.08), shoreInk * 0.72);
      wash = mix(wash, riverCol, riverMask * 0.86);
      landCol = wash * mix(0.75, 1.08, wrapLight * ao * totalShadow);
    } else if (uStyleMode == 4) {
      // CHINESE CULTIVATION SCROLL (青绿山水 — Qinglü Shanshui Mineral Landscape!)
      vec3 silk      = vec3(0.90, 0.85, 0.73) + (hatch - 0.5) * 0.03;
      vec3 ochre     = mix(vec3(0.76, 0.60, 0.36), vec3(0.84, 0.71, 0.46), grit);
      vec3 malachite = mix(vec3(0.14, 0.46, 0.38), vec3(0.28, 0.62, 0.49), crag * 0.6 + canopy * 0.4);
      vec3 azurite   = mix(vec3(0.10, 0.28, 0.42), vec3(0.18, 0.44, 0.58), crag);
      vec3 goldCrest = vec3(0.88, 0.74, 0.42);

#ifdef ATLAS_BAKED
      vec3 pigment = mineral.rgb + (grit-.5)*.10 + (crag-.5)*.08;
#else
      vec3 pigment = mix(silk, ochre, smoothstep(0.0, 0.14, alt + (grit - 0.5) * 0.05));
      pigment = mix(pigment, malachite, smoothstep(0.08, 0.34, alt + veg * 0.14));
      pigment = mix(pigment, azurite, smoothstep(0.36, 0.68, alt + (crag - 0.4) * 0.12));
#endif
      pigment = mix(pigment, goldCrest, smoothstep(0.72, 0.94, alt) * ndl * 0.42);

      float taidian = smoothstep(0.32, 0.68, veg) * smoothstep(0.54, 0.90, canopy) * (1.0 - smoothstep(0.42, 0.68, alt));
      pigment = mix(pigment, vec3(0.07, 0.17, 0.14), taidian * 0.60);

      float cunfa = smoothstep(0.20, 0.52, slope) * smoothstep(0.32, 0.78, crag) * smoothstep(0.15, 0.85, 1.0 - ndl + hatch * 0.38);
      // Mineral washes follow the slope. Project the brush across the
      // vertical face as well as the ground to avoid stretching a single
      // texel from a summit to the valley floor.
      float nearInk = smoothstep(0.19,0.67,uZoom);
      float cliff = smoothstep(0.065,0.41,macroSlope);
      float high = smoothstep(0.32,0.61,alt);
      float dryness = (1.0-smoothstep(0.12,0.36,moisture+0.07*(grit-0.5)))*smoothstep(0.2,0.4,temp);
      float exposure = clamp(dot(N,L)*0.54+0.46,0.,1.);
      vec2 faceUV = vec2((vUv.x*0.81 + vUv.y*0.59)*20.0,
                          (vUv.y*0.81 - vUv.x*0.59)*5.0 + alt*0.79);
#ifdef ATLAS_LOW
      vec4 brush = detFine;
#else
      vec4 brush = texture(uDetailTex,faceUV);
#endif
      float fissure = smoothstep(0.13,0.40,brush.r*0.67+crag*0.33);
      float ledge = smoothstep(0.55,0.77,brush.r*0.7+crag*0.3);
      float vein = (brush.a-0.5)*0.15 + (grit-0.5)*0.26;
      vec3 limestone = mix(vec3(0.17,0.26,0.29),vec3(0.80,0.75,0.58),exposure);
      vec3 shale = mix(vec3(0.11,0.19,0.25),vec3(0.52,0.62,0.62),exposure);
      vec3 sandstone = mix(vec3(0.35,0.21,0.18),vec3(0.86,0.57,0.34),exposure);
      vec3 stone = mix(mix(limestone,shale,high),sandstone,dryness);
      stone *= 0.63+0.28*fissure+0.26*ledge+vein;
      float moss = smoothstep(0.30,0.67,canopy+0.23*veg)*(1.0-high)*(1.0-dryness);
      stone = mix(stone,malachite*0.57,moss*0.84);
      // Wind-eroded ochre basins, forest duff, and cool reflected sky
      // on broken snow. Keep the steepest exposed ribs bare.
      vec3 sand = mix(vec3(0.70,0.49,0.30),vec3(0.94,0.81,0.54),grit+0.14*(brush.a-0.5));
      pigment = mix(pigment,sand,dryness*0.9);
      float grove = smoothstep(0.4,0.88,veg+0.4*(canopy-0.3))*(1.0-high);
      pigment = mix(pigment,vec3(0.11,0.26,0.21)+vec3(0.21,0.30,0.1)*canopy,grove*0.73);
      pigment = mix(pigment,stone,max(cliff,high*0.76)*(0.58+nearInk*0.38));
      float snowLine = alt + (0.32-temp)*0.28 + (brush.r-0.48)*0.19
                       + (crag-0.5)*0.14 - macroSlope*0.32;
      vec3 snow = mix(vec3(0.44,0.63,0.73),vec3(1.0,0.98,0.87),exposure);
      pigment = mix(pigment,snow+vein*0.46,smoothstep(0.58,0.73,snowLine));
      float shoreInk = 1.0 - smoothstep(0.50, 0.518, coastDist);
      pigment = mix(pigment,vec3(0.09,0.16,0.17),clamp(cunfa*0.65 + shoreInk*0.48,0.0,0.82));
      float strand = (1.0-smoothstep(0.001,0.035,alt+0.012*(grit-0.5)))*nearInk;
      pigment = mix(pigment, mix(vec3(0.86,0.75,0.53),vec3(0.50,0.50,0.38),cliff),strand*0.86);

#ifdef ATLAS_BAKED
      float mistN = vapour.r;
#else
      float mistN = texture(uNoiseTex, vUv * 2.2 + uWindOffset * 0.55).r;
#endif
      float valleyCloud = (1.0 - smoothstep(0.04, 0.34, alt)) * smoothstep(0.46, 0.80, mistN) * clamp(uCloudDensity * 1.15, 0.0, 1.0);
      // Mist pools below the cloud deck. Leave the bright crests bare,
      // with broken horizontal ribbons where the veil touches the rocks.
      float belt = 1.-smoothstep(.012,.091,abs(alt-.26-.21*(mistN-.5)-.055*(nSample.g-.5)));
      float wisp = belt*smoothstep(.41,.73,mistN+.14*(hatch-.5))*uCloudDensity;
      vec3 silkMist = mix(vec3(.89,.94,.87),vec3(1.,.78,.61),uGoldenFactor);
      pigment = mix(pigment,silkMist,.46*valleyCloud+.38*wisp);
      // Pigment gathers in the clefts. A pale edge on the sunward side
      // follows the grain of the cliff rather than a screen-space outline.
      float rib = smoothstep(.43,.64,brush.r+.28*(hatch-.5));
      float stroke = cliff*nearInk*(1.-smoothstep(.58,.76,snowLine))*(1.-wisp);
      pigment += stroke*vec3(.18,.155,.13)*(rib*(.64+.69*exposure)-.59);

      // Gravel at the margins, teal pools and short white strokes where
      // the river crosses a ledge. Reuse the terrain and brush samples.
      // Broken rims of silt with a mossy landward edge. The broad bed
      // is still in the coarse terrain channel when a flow map is bound.
#ifdef ATLAS_FLOW_TEXTURE
      float bed = max(tData.a*.39,river);
#else
      float bed = river;
#endif
      if (bed>.015) {
        float shoal = smoothstep(.02,.49,bed*(1.+.62*(grit-.5)))*(1.-riverMask);
        float reeds = smoothstep(.45,.69,canopy+.18*(hatch-.5));
        vec3 mud = mix(vec3(.33,.31,.22),vec3(.85,.76,.53),smoothstep(.23,.66,grit));
        vec3 bank = mix(mud,vec3(.32,.43,.20)*(.72+grit*.62),reeds*(1.-riverBank));
        pigment = mix(pigment,bank,.72*shoal);
        float riffle = smoothstep(0.68,0.94,riverFlow*0.49+grit*0.33+brush.r*0.27);
        float torrent = smoothstep(0.032,0.29,macroSlope);
        vec3 current = mix(vec3(.065,.31,.35),vec3(.33,.66,.56),shallows);
        vec4 ripple=textureLod(uBrushTex,vec2(vUv.x*31.,vUv.y*94.+riverFlow*.023),max(0.,3.8-4.2*uZoom));
        float sparkle=smoothstep(.32,.85,ripple.r*riverFlow+ripple.b*.55);
        current+=nearInk*(sparkle*vec3(.38,.41,.38)-.08*ripple.g);
        current += (grit-0.49)*0.18 + 0.045*riverFlow;
        current = mix(current,vec3(0.87,0.94,0.82),riffle*(0.27+0.59*torrent)+0.26*torrent);
        float foam = smoothstep(.46,.79,crag*.37+grit*.34+riverFlow*.29);
        current = mix(current,vec3(.88,.92,.79),foam*shallows*.71);
        pigment = mix(pigment,mud*1.12,riverBank*.91);
        // Traces of sky follow the flow vector through bends. Short pale
        // strokes collect on downhill steps and narrow to pinpoints in pools.
        vec3 gleam = mix(vec3(.74,.97,.91),vec3(1.,.62,.24),uGoldenFactor);
        gleam = mix(gleam,vec3(.48,.78,1.),uNightFactor);
        float flash = smoothstep(.73,.97,.62*riverFlow+.38*grit);
        current += gleam*(flash*(.24+.42*torrent)+riverFlow*riverFlow*.065);
        pigment = mix(pigment,current,riverMask);
      }

      landCol = pigment * mix(0.78, 1.08, wrapLight * ao * mix(0.58, 1.0, totalShadow));
    } else if (uStyleMode == 3) {
      // WAR ROOM: Dark carved slate crags + etched brass topographic contours!
      vec3 slate = mix(vec3(0.08, 0.13, 0.19), vec3(0.24, 0.32, 0.42), alt * 0.75 + crag * 0.25);
      slate = mix(slate, vec3(0.36, 0.43, 0.52), smoothstep(0.55, 0.86, alt));
      float forestTint = smoothstep(0.35, 0.72, veg) * canopy;
      slate = mix(slate, vec3(0.09, 0.19, 0.18), forestTint * 0.35);
      float contourFreq = 26.0;
      float cLine = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * contourFreq) - 0.5));
      float majorContour = 1.0 - smoothstep(0.0, 0.05, abs(fract(alt * contourFreq * 0.25) - 0.5));
      slate += vec3(0.86, 0.67, 0.30) * (cLine * 0.13 + majorContour * 0.28) * uContourStrength;
      float coastGlow = 1.0 - smoothstep(0.50, 0.524, coastDist);
      slate += vec3(0.32, 0.56, 0.78) * coastGlow * 0.38;
      slate = mix(slate, riverCol, riverMask * 0.90);
      landCol = slate * (0.50 + 0.72 * wrapLight * ao * totalShadow);
    } else {
      // SKYRIM (0) / POLITICAL (2) / ORBITAL (5): Ultra-crisp sculpted 3D terrain + wet shoreline + natural rivers!
      if (uStyleMode == 5) {
        surf = mix(surf, surf * vec3(0.84, 0.97, 1.05), 0.42);
        float cLine = 1.0 - smoothstep(0.0, 0.045, abs(fract(alt * 20.0) - 0.5));
        surf += vec3(0.18, 0.56, 0.68) * cLine * 0.14 * uContourStrength;
      }
      // Wet sand / coastal rock edge darkening right at the water's edge
      float wetShore = 1.0 - smoothstep(0.50, 0.514, coastDist);
      surf = mix(surf, surf * 0.74, wetShore * 0.48);
      surf = mix(surf, riverCol, riverMask * 0.92);

      vec3 diffuse = uSunColor * ndl * totalShadow * 1.15;
      vec3 skyFill = uAmbientColor * mix(0.52, 1.05, ao) * mix(0.82, 1.0, crag);
      vec3 H = normalize(L + V);
      float riverSpec = pow(max(0.0, dot(N, H)), 44.0) * riverMask * 0.48 * totalShadow;
      float snowSpec  = pow(max(0.0, dot(N, H)), 24.0) * smoothstep(0.55, 0.85, alt) * 0.16 * totalShadow;
      landCol = surf * (skyFill + diffuse) + uSunColor * (riverSpec + snowSpec);
    }

    // ======================== ORGANIC MULTI-ORIENTATION FARMLANDS, ROADS & WALLED CITIES ========================
    float farmMask  = uData.g * (1.0 - riverMask * 0.88) * (1.0 - smoothstep(0.10, 0.24, macroSlope));
    float roadSurf  = uData.b * (1.0 - riverMask * 0.75);
    float zoomMid   = smoothstep(0.18, 0.56, uZoom);
    float zoomClose = smoothstep(0.36, 0.80, uZoom);

    // 1. Multi-Angle Voronoi Parish Elongated Strip Farmlands (NO global 45-deg chessboard!)
    if (farmMask > 0.08 && uStyleMode != 3 && uStyleMode != 5) {
      float fm = smoothstep(0.08, 0.52, farmMask);
      if (uStyleMode == 4) {
        // Traditional Chinese terraced hillside rice paddies (梯田)
        float terrace = abs(fract(alt * 68.0 + grit * 0.35) - 0.5);
        float ridgeLine = 1.0 - smoothstep(0.0, 0.10, terrace);
        vec3 paddyCol = mix(vec3(0.45, 0.57, 0.33), vec3(0.68, 0.66, 0.38), smoothstep(0.3, 0.8, grit));
        paddyCol = mix(paddyCol, vec3(0.22, 0.34, 0.22), ridgeLine * (0.30 + 0.42 * zoomClose));
        landCol = mix(landCol, paddyCol * mix(0.84, 1.06, wrapLight * totalShadow), fm * (0.24 + 0.26 * zoomMid));
      } else {
        // Analytical Voronoi parish cell -> unique per-parish angle, irregular strip proportion & natural woodland copse breaks!
        vec2 pWarp = (nSample.rg - 0.5) * 0.012;
        vec2 parishId = voronoiParish((vUv + pWarp) * 14.0);
        float pAngle = hash21(parishId) * 3.14159;
        float pAspect = mix(2.2, 4.0, hash21(parishId + vec2(19.3, 7.1)));
        float ca = cos(pAngle);
        float sa = sin(pAngle);
        vec2 localUv = (mat2(ca, -sa, sa, ca) * (vUv + pWarp * 0.45)) * vec2(46.0, 46.0 * pAspect);
        vec2 cell = floor(localUv);
        vec2 cf = fract(localUv);
        float h = hash21(cell + parishId * 13.7);

        // Leave ~16% of parcels as untouched natural meadow/woodland copses so countryside breathes organically!
        if (h < 0.84) {
          vec3 cropCol = h < 0.28 ? vec3(0.55, 0.49, 0.24) // Golden wheat
            : h < 0.58 ? vec3(0.28, 0.42, 0.19)            // Verdant grazing pasture
            : h < 0.74 ? vec3(0.36, 0.45, 0.22)            // Spring barley / clover
            : vec3(0.41, 0.35, 0.23);                      // Tilled loam
          float hedgeX = 1.0 - smoothstep(0.02, 0.075, min(cf.x, 1.0 - cf.x));
          float hedgeY = 1.0 - smoothstep(0.04, 0.13, min(cf.y, 1.0 - cf.y));
          float hedge = clamp(max(hedgeX, hedgeY) * (0.7 + 0.4 * canopy), 0.0, 1.0);
          float furrow = sin(cf.y * 28.0) * 0.028 * zoomClose;
          cropCol = mix(cropCol + furrow, vec3(0.11, 0.20, 0.09), hedge * (0.30 + 0.50 * zoomMid));
          vec3 litCrop = uStyleMode == 1
            ? mix(vec3(0.84, 0.77, 0.58), cropCol * 1.15, 0.42)
            : cropCol * (uAmbientColor * ao + uSunColor * ndl * totalShadow * 1.06);
          landCol = mix(landCol, litCrop, fm * (0.28 + 0.36 * zoomMid));
        }
      }
    }

    // 2. Subtle Ground-Carved Earth Roadbed beneath the 3D WebGL Spline Roads!
    if (roadSurf > 0.16) {
      float rm = smoothstep(0.16, 0.62, roadSurf) * (0.18 + 0.36 * zoomMid);
      vec3 roadCol = uStyleMode == 4 ? vec3(0.68, 0.55, 0.38)
        : uStyleMode == 1 ? vec3(0.58, 0.47, 0.34)
        : uStyleMode == 3 ? vec3(0.32, 0.28, 0.20)
        : vec3(0.50, 0.44, 0.34) * (uAmbientColor + uSunColor * ndl * totalShadow);
      landCol = mix(landCol, roadCol, rm * 0.45);
    }

    // 3. Organic Multi-Lobe Walled Cities: Quantized Suburban Cottages, Per-Quarter Varied Streets & Shaded Curtain Wall!
    if (urbanCore > 0.10) {
      // Per-quarter subtle orientation variation so adjacent districts feel historically grown, not uniform tiles!
      vec2 qCell = floor(vUv * 42.0);
      float qAng = hash21(qCell) * 1.5708;
      float cq = cos(qAng);
      float sq = sin(qAng);
      vec2 warpOff = (nSample.rg - 0.5) * 0.0028;
      vec2 rotUv = mat2(cq, -sq, sq, cq) * (vUv + warpOff);

      vec2 avUv = fract(rotUv * 240.0);
      float mainAvenue = 1.0 - smoothstep(0.035, 0.085, min(min(avUv.x, 1.0 - avUv.x), min(avUv.y, 1.0 - avUv.y)));

      vec2 hUv = rotUv * vec2(680.0, 580.0);
      vec2 bCell = floor(hUv);
      vec2 bf = fract(hUv);
      float bh = hash21(bCell);
      float bh2 = hash21(bCell + vec2(37.2, 91.7));

      // Quantized detached cottages & green gardens in suburban outskirts (zero blurry or circular cookie-cutter blobs!)
      float isInnerWalled = smoothstep(0.46, 0.54, urbanCore);
      float padSuburb = mix(0.20, 0.06, isInnerWalled);
      float houseLot = step(padSuburb, bf.x) * step(padSuburb, 1.0 - bf.x) * step(padSuburb, bf.y) * step(padSuburb, 1.0 - bf.y);
      float suburbHouse = smoothstep(0.14, 0.21, urbanCore + (bh - 0.50) * 0.34) * houseLot * (1.0 - mainAvenue * 0.65);
      float uMask = mix(suburbHouse, 1.0, isInnerWalled);

      float alley = 1.0 - smoothstep(0.08, 0.18, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)));
      float isPlaza = smoothstep(0.76, 0.90, urbanCore) * (1.0 - smoothstep(0.16, 0.40, length(avUv - 0.5)));
      float street = clamp(mainAvenue * 0.95 + alley * 0.72 + isPlaza * 0.85, 0.0, 1.0);

      // 3D sunlit vs shadowed pitched roof ridge shading + varied building tones
      float pitchCoord = bh2 > 0.5 ? bf.x : bf.y;
      float roofShade = mix(0.70, 1.22, smoothstep(0.38, 0.62, pitchCoord));

      // World-space shaded defensive stone curtain wall & outer ditch strictly around the asymmetric inner core (urbanCore ~ 0.48..0.54)!
      float wallBand = exp(-pow((urbanCore - 0.51) * 34.0, 2.0));
      float wallShadow = exp(-pow((urbanCore - 0.465) * 42.0, 2.0));

      vec3 roofCol;
      vec3 streetCol;
      vec3 wallCol;
      if (uStyleMode == 4) {
        roofCol = (bh > 0.78 && urbanCore > 0.56) ? vec3(0.74, 0.24, 0.18) : mix(vec3(0.24, 0.28, 0.30), vec3(0.40, 0.43, 0.41), bh);
        streetCol = vec3(0.76, 0.70, 0.56);
        wallCol = vec3(0.28, 0.25, 0.22);
      } else if (uStyleMode == 1) {
        roofCol = mix(vec3(0.60, 0.34, 0.22), vec3(0.46, 0.33, 0.24), bh);
        streetCol = vec3(0.84, 0.76, 0.60);
        wallCol = vec3(0.32, 0.24, 0.16);
      } else if (uStyleMode == 3 || uStyleMode == 5) {
        roofCol = mix(vec3(0.24, 0.32, 0.42), vec3(0.56, 0.48, 0.30), bh);
        streetCol = vec3(0.10, 0.14, 0.20);
        wallCol = vec3(0.78, 0.64, 0.36);
      } else {
        roofCol = bh < 0.44 ? vec3(0.62, 0.33, 0.21)
          : bh < 0.76 ? vec3(0.51, 0.44, 0.34)
          : vec3(0.34, 0.39, 0.45);
        streetCol = vec3(0.65, 0.59, 0.48);
        wallCol = vec3(0.78, 0.74, 0.65);
      }
      roofCol *= mix(1.0, roofShade, zoomClose);

      // Reveal major cities & market towns gently from orbit, sharpening into individual cottages & streets on zoom!
      float tierVis = urbanCore > 0.46 ? mix(0.50, 0.98, zoomMid) : mix(0.22, 0.94, smoothstep(0.14, 0.52, uZoom));
      vec3 cityFar = mix(roofCol, streetCol, 0.34);
      vec3 cityNear = mix(roofCol, streetCol, street * mix(0.30, 0.86, isInnerWalled));
      vec3 cityCol = mix(cityFar, cityNear, smoothstep(0.16, 0.54, uZoom));

      // Apply shaded outer curtain-wall rampart & moat shadow
      cityCol = mix(cityCol, cityCol * 0.52, wallShadow * (0.35 + 0.45 * zoomClose));
      cityCol = mix(cityCol, wallCol * 1.06, wallBand * (0.48 + 0.48 * zoomClose));

      vec3 litCity = (uStyleMode == 1 || uStyleMode == 4)
        ? cityCol * mix(0.82, 1.08, wrapLight * totalShadow)
        : cityCol * (uAmbientColor * 1.12 + uSunColor * ndl * totalShadow * 1.16);
      landCol = mix(landCol, litCity, uMask * tierVis);
    }

    // 4. Zoom-Revealed Fine Topographic Elevation Contours (invisible from orbit, crisp relief reading up close!)
    if (uZoom > 0.46 && uStyleMode != 3) {
      float cVis = smoothstep(0.46, 0.86, uZoom) * smoothstep(0.08, 0.45, slope);
      float fineC = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * 34.0) - 0.5));
      vec3 cTint = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.06, 0.08, 0.10);
      landCol = mix(landCol, cTint, fineC * cVis * 0.22);
    }

    // ======================== SEPARATED FRONTIER vs COASTAL BORDERS (ZERO SALMON COAST HALO!) ========================
    if (uShowBorders > 0.5 && uMapMode != 1) {
      float lutRow = uMapMode == 3 ? 0.75 : 0.25;
      vec2 tc = vUv / uTexelSize - 0.5;
      vec2 tf = fract(tc);
      vec2 bUv = (floor(tc) + 0.5) * uTexelSize;
      float r00 = texture(uIdTex, bUv).r;
      float r10 = texture(uIdTex, bUv + vec2(uTexelSize, 0.0)).r;
      float r01 = texture(uIdTex, bUv + vec2(0.0, uTexelSize)).r;
      float r11 = texture(uIdTex, bUv + vec2(uTexelSize, uTexelSize)).r;

      float w00 = step(0.001, r00) * (1.0 - tf.x) * (1.0 - tf.y);
      float w10 = step(0.001, r10) * tf.x * (1.0 - tf.y);
      float w01 = step(0.001, r01) * (1.0 - tf.x) * tf.y;
      float w11 = step(0.001, r11) * tf.x * tf.y;
      float wSum = w00 + w10 + w01 + w11;

      if (wSum > 0.001) {
        vec4 l00 = w00 > 0.0 ? texture(uRealmLutTex, vec2((r00 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l10 = w10 > 0.0 ? texture(uRealmLutTex, vec2((r10 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l01 = w01 > 0.0 ? texture(uRealmLutTex, vec2((r01 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l11 = w11 > 0.0 ? texture(uRealmLutTex, vec2((r11 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 smoothLut = (l00 * w00 + l10 * w10 + l01 * w01 + l11 * w11) / wSum;

        vec3 fillCol = smoothLut.rgb;
        float fillAlpha = uFillOpacityHybrid;
        if (uMapMode == 2) fillAlpha = uFillOpacityPolitical;
        else if (uMapMode == 3) fillAlpha = smoothLut.a * 0.62;

        // Land-vs-land inter-realm frontier SDF (1.0 everywhere on a single-empire coast -> ZERO salmon shoreline glow!)
        float rDist = max(0.0, realmBorderDist + (detFine.b - 0.5) * 0.015);
        float pDist = max(0.0, provBorderDist + (detFine.b - 0.5) * 0.014);
        float fwR = max(fwidth(rDist), 0.007);
        float fwP = max(fwidth(pDist), 0.010);

        float frontierBevel = (1.0 - smoothstep(0.025, 0.28, rDist));
        // Subtle sovereign coastal ribbon ONLY in bold Political/Diplomacy modes (never garish on Relief + Borders!)
        float coastBevel = (1.0 - smoothstep(0.50, 0.545, coastDist)) * (uMapMode == 0 ? 0.14 : 0.34);

        float interiorFill = fillAlpha * (uMapMode == 0 ? 0.22 : 0.72);
        float bevelBoost = uMapMode == 0 ? 0.42 : 0.24;
        float combinedFill = clamp(interiorFill + frontierBevel * bevelBoost + coastBevel * 0.32, 0.0, 0.76);
        // Let zoomed-in cities & farmlands shine naturally without heavy political color wash
        combinedFill *= mix(1.0, 0.38, smoothstep(0.16, 0.52, urbanCore) * zoomMid);

        vec3 shadedFill = fillCol * mix(0.50, 1.22, clamp(wrapLight * ao * totalShadow, 0.0, 1.0));
        landCol = mix(landCol, shadedFill, combinedFill * uBorderOpacity);

        // Delicate dashed internal subdivision lines
        float provLine = 1.0 - smoothstep(0.02, 0.02 + fwP * 1.35, pDist);
        float provDash = smoothstep(0.32, 0.55, fract((vUv.x - vUv.y) * 140.0));
        vec3 provCol = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.05, 0.08, 0.12);
        landCol = mix(landCol, provCol, provLine * (0.12 + 0.14 * provDash) * uBorderOpacity);

        // Razor-sharp land-vs-land territorial frontier stroke (slimmer hand-inked nib on Parchment!)
        float lineEdge = uStyleMode == 1 ? 0.018 : 0.024;
        float outerLine = 1.0 - smoothstep(lineEdge, lineEdge + fwR * (uStyleMode == 1 ? 1.6 : 2.0), rDist);
        vec3 borderInk = uStyleMode == 3 ? mix(fillCol * 1.4, vec3(0.94, 0.78, 0.42), 0.48)
          : uStyleMode == 4 ? vec3(0.73, 0.19, 0.14)
          : uStyleMode == 5 ? mix(fillCol * 1.4, vec3(0.38, 0.90, 1.00), 0.38)
          : uStyleMode == 1 ? mix(fillCol * 0.42, vec3(0.22, 0.15, 0.09), 0.55)
          : mix(fillCol * 0.28, vec3(0.06, 0.05, 0.04), 0.66);
        landCol = mix(landCol, borderInk, outerLine * (uStyleMode == 1 ? 0.80 : 0.94) * uBorderOpacity);

        // Explicit war frontline highlight ONLY where two realms were explicitly declared at war
        if (warMask > 0.12) {
          float pulse = 0.68 + 0.32 * sin(uTime * 3.4 + (vUv.x + vUv.y) * 32.0);
          landCol = mix(landCol, vec3(0.90, 0.20, 0.16), warMask * outerLine * 0.88 * pulse);
        }

        if (uSelectedRealm > 0.001 && abs(realmId - uSelectedRealm) < 0.002) {
          landCol += fillCol * (frontierBevel * 0.16 + coastBevel * 0.12) + vec3(0.22, 0.18, 0.09) * outerLine * 0.45;
        }
        if (uSelectedProv > 0.001 && abs(provId - uSelectedProv) < 0.002) {
          landCol = mix(landCol, vec3(1.0, 0.93, 0.72), 0.16 + provLine * 0.42);
        }
        if (uHoveredProv > 0.001 && abs(provId - uHoveredProv) < 0.002) {
          landCol = mix(landCol, vec3(1.0, 0.96, 0.84), 0.11 + provLine * 0.26);
        }
      }
    }

    // Wash the pigment before city lights, shroud and selection overlays.
    if (uStyleMode == 4 && uMapMode == 1) {
      vec3 gold = mix(vec3(.67,.61,.77),vec3(1.42,.96,.58),wrapLight*totalShadow);
      landCol += vec3(.14,.059,.013)*uGoldenFactor*smoothstep(.47,.86,wrapLight)*totalShadow;
      landCol *= mix(vec3(1.),gold,uGoldenFactor);
      vec3 ink = landCol * vec3(0.24,0.36,0.56) + vec3(0.012,0.042,0.08);
      landCol = mix(landCol, ink, uNightFactor);
    }

    // ======================== TWINKLING LANTERN-LIT NIGHT CITY CONSTELLATIONS ========================
    if (cityHeat > 0.05 && uCityLightBoost > 0.04) {
      float nightGlow = mix(0.10, 1.48, uNightFactor);
      float lanternCluster = smoothstep(0.32, 0.82, detFine.g) * 0.72 + 0.28;
      float flicker = 0.92 + 0.08 * sin(uTime * 3.5 + vUv.x * 190.0 + vUv.y * 230.0);
      landCol += vec3(1.0, 0.74, 0.32) * pow(cityHeat, 1.35) * lanternCluster * flicker * nightGlow * uCityLightBoost * 0.82;
    }
  }

  // Smooth anti-aliased ocean-to-land transition (eliminates jagged pixel coastal edges at any zoom!)
  vec3 baseCol = mix(oceanCol, landCol, landMix);

  // Four Seasons pigment wash, before the observer's veil.
  if(uStyleMode==4 && uMapMode==1 && dot(uSeason,vec4(1.))>0.){
      // A sunlit meadow between rocky, blue-green ridges.
      float field=landMix*(uStyleMode==4?1.:0.)*smoothstep(.026,.085,alt)*(1.-smoothstep(.17,.35,alt))*(1.-smoothstep(.15,.43,macroSlope))*(1.-smoothstep(.05,.45,river));
      vec3 grass=mix(vec3(.19,.35,.21),vec3(.73,.73,.38),smoothstep(.27,.75,grit*.56+canopy*.44));
      vec3 tint=mix(vec3(1.),vec3(1.,.74,.61),uGoldenFactor);
      tint=mix(tint,vec3(.25,.39,.61),uNightFactor);
      field*=smoothstep(.15,.43,moisture)*(1.-smoothstep(.55,.95,veg)*.75);
      baseCol=mix(baseCol,tint*grass*(.58+.46*wrapLight)*(.75+.25*totalShadow),field*(.18+.59*smoothstep(.38,.81,uZoom)));
      {
        // Pigment breaks over the timberline. Only low, moist ground
        // flowers. Frost first settles on high ledges, leaving channels open.
        float dry=1.-smoothstep(.15,.43,moisture);
        float verdure=smoothstep(.28,.78,veg+.2*(canopy-.5))*(1.-smoothstep(.31,.61,alt))*(1.-dry);
        float bloom=uSeason.x*verdure*smoothstep(.48,.77,canopy+.16*(grit-.5));
        float autumn=uSeason.z*smoothstep(.12,.79,veg+.22*(grit-.5));
        float winter=smoothstep(.25,.97,uSeason.w+alt*.43-.94*temp+.27*(crag-.5));
        float dryLand=landMix*(1.-smoothstep(.05,.46,river));
        vec3 bankInk=mix(vec3(.74,.26,.115),vec3(.99,.74,.24),canopy);
        vec3 foliage=mix(baseCol,tint*vec3(.14,.46,.29),uSeason.y*verdure*.37);
        foliage=mix(foliage,tint*vec3(1.,.69,.62),bloom*.51);
        foliage=mix(foliage,tint*bankInk*(.63+.39*wrapLight),autumn*.55);
        foliage=mix(foliage,tint*vec3(.87,.94,.97)*(.57+.43*wrapLight),winter*(.78-.57*macroSlope)*(.79+.32*grit));
        baseCol=mix(baseCol,foliage,dryLand);
        // Broken ribbons of dry grass on the valley floor give way to
        // vertical ink strokes on steep faces. Mips dissolve both into
        // the wider wash independently as the footprint grows.
        float rock=smoothstep(.07,.38,macroSlope);
        vec2 page=vUv+vec2(.0011,-.0017)*(detCoarse.br-.5);
        vec2 wall=vec2(vUv.x*.56+vUv.y*.74,alt*.061+vUv.y*.36-vUv.x*.40);
        vec4 strokes=texture(uBrushTex,page*17.2);
#ifdef ATLAS_LOW
        vec4 reeds=texture(uBrushTex,vUv*129.);
#else
        vec4 ledges=texture(uBrushTex,wall.yx*31.);
        strokes=mix(strokes,ledges,rock);
        vec4 reeds=texture(uBrushTex,vUv*129.);
#endif
        float loam=smoothstep(.29,.72,grit*.54+crag*.25+strokes.r*.41);
        float clearing=(1.-rock)*(1.-smoothstep(.26,.55,alt))*(1.-winter);
        vec3 meadow=mix(vec3(.20,.29,.19),vec3(.69,.66,.35),loam);
        meadow=mix(meadow,vec3(.21,.41,.32),verdure*(1.-loam));
        vec3 wash=mix(baseCol,tint*meadow,clearing*(.24+.21*loam)*(.92-.38*autumn));
        vec4 fibre=strokes*.69+reeds*.62;
        float bristle=fibre.b*.79-fibre.g*.68;
        wash*=1.+(.21-fibre.r)*.36+bristle*.47;
        wash+=tint*(vec3(.29,.24,.13)*max(bristle,0.)+vec3((reeds.a-.5)*.084));
        baseCol=mix(baseCol,wash,dryLand*smoothstep(.04,.41,uZoom));
        vec2 siteUV=(vUv*2.-1.-uSite.xy)*uSite.z+.5;
        if(uSite.z>0. && all(lessThan(abs(siteUV-.5),vec2(.5)))) {
          // A single cached local wash. Red is occlusion, green ochre
          // pigment, blue lamplight. Capture texture grain in world space.
          vec3 paper=texture(uDetailTex,vUv*163.).rgb;
          vec3 marks=texture(uGroundWash,siteUV+(paper.rg-.5)*.002).rgb;
          float falloff=1.-smoothstep(.39,.485,length(siteUV-.5));
          float dry=falloff*(1.-smoothstep(.09,.40,river));
          vec3 soil=mix(vec3(.48,.38,.26),vec3(.89,.76,.53),paper.b);
          soil*=.96+.16*(reeds.a-.5)+.28*(.18-reeds.r);
          soil=mix(soil,vec3(.42,.37,.31),.48*smoothstep(.39,.8,reeds.g));
          float setts=smoothstep(.88,.985,marks.g);
          soil=mix(soil,vec3(.63,.59,.51)*(.78+.46*paper.b),setts*.84);
          baseCol=mix(baseCol,soil*tint,dry*smoothstep(.055,.91,marks.g));
          baseCol*=1.+dry*((paper.r-.5)*.22-.63*marks.r);
          baseCol+=dry*tint*(reeds.b-reeds.g)*vec3(.18,.21,.115)*(1.-marks.g);
          baseCol+=vec3(.98,.52,.12)*marks.b*dry*uNightFactor;
        }
      }
  }

  // ======================== NOISE-FEATHERED ORGANIC FOG OF WAR (ALLSIM DISCOVERY SHROUD) ========================
  if (uFogEnabled > 0.5 && uFogEnabled < 1.5) {
    float fogNoise = texture(uNoiseTex, vUv * 2.4 + uWindOffset * 0.45).r;
    float fogFine  = texture(uNoiseTex, vUv * 6.2 - uWindOffset * 0.25).g;
    float warpedFog = clamp(fogVis + (fogNoise - 0.5) * 0.22 + (fogFine - 0.5) * 0.10, 0.0, 1.0);
    float shroud = 1.0 - smoothstep(0.14, 0.66, warpedFog);
    float rumored = smoothstep(0.14, 0.52, warpedFog) * (1.0 - smoothstep(0.52, 0.86, warpedFog));
    float luma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    vec3 sepiaMuted = vec3(luma) * (uStyleMode == 1 || uStyleMode == 4 ? vec3(0.95, 0.88, 0.74) : vec3(0.55, 0.62, 0.72));
    baseCol = mix(baseCol, sepiaMuted, rumored * 0.58);
    vec3 terraIncognita = uStyleMode == 1 ? vec3(0.75, 0.70, 0.58)
      : uStyleMode == 4 ? vec3(0.86, 0.82, 0.72)
      : vec3(0.04, 0.07, 0.11);
    baseCol = mix(baseCol, terraIncognita + (fogNoise - 0.5) * 0.07 + (fogFine - 0.5) * 0.03, shroud * 0.94);
  }

  // ======================== AERIAL PERSPECTIVE & DAWN/GOLDEN HOUR MIE SUN-RIM ========================
  float camDist = length(uCameraPos - vWorldPos);
  float heightFactor = 1.0 - clamp(vWorldPos.y * 2.4, 0.0, 0.65);
  float haze = smoothstep(1.85, 4.4, camDist) * 0.44 * heightFactor;
  vec3 hazeCol = mix(uFogColor, uSkyHorizon, 0.45);
  // Subtle forward-scattered atmospheric sun glow during Dawn & Golden Hour!
  float mie = pow(max(0.0, dot(-V, L)), 4.0) * (1.0 - uPaperGrain * 0.75) * (1.0 - uNightFactor * 0.8);
  hazeCol += uSunColor * mie * 0.18;
  baseCol = mix(baseCol, hazeCol, clamp(haze, 0.0, 0.72));

  // Use depth relative to the focus plane. Nest cool, translucent washes
  // between ridges without whitening the near slope or the chart view.
  if (uStyleMode == 4 && uMapMode == 1) {
    float focus = 2.55*exp2(-4.294*uZoom);
    float depth = smoothstep(.95,1.81,camDist/focus)*smoothstep(.06,.32,uZoom);
    float crest = smoothstep(.26,.64,alt)*smoothstep(.38,.87,wrapLight)*totalShadow;
    baseCol += vec3(.115,.069,.021)*crest*(.32+.68*uGoldenFactor)*(1.-uNightFactor);
    vec3 pearl = mix(vec3(.71,.81,.81),uFogColor,.35);
    pearl = mix(pearl,vec3(1.,.68,.54),uGoldenFactor*.77);
    pearl = mix(pearl,vec3(.13,.21,.33),uNightFactor);
    baseCol = mix(baseCol,pearl,depth*(.33-.18*smoothstep(.18,.67,alt)));
#ifdef ATLAS_LOW
    // Low folds drifting cloud banks into the land pass. Peaks clear the
    // cloud deck and a small aperture stays open over the camera target.
    float bank = smoothstep(.5,.71,vapour.r*.71+vapour.g*.29);
    float part = mix(1.,smoothstep(.07,.24,length(vUv-uFocusUv)),uZoom);
    baseCol = mix(baseCol,pearl+.12*(1.-uNightFactor),bank*uCloudDensity*part*.50*(1.-smoothstep(.09,.5,alt)));
#endif
  }
  if (uFogEnabled > 1.5) baseCol *= smoothstep(0.25, 0.45, fogVis);
  fragColor = vec4(baseCol, 1.0);
}
`;

// ======================== DEPTH-TESTED 3D TERRAIN-HUGGING SPLINE ROADS & SEA LANES ========================
// Physically occluded by foreground mountain peaks via WebGL2 Z-buffer + polygonOffset!
const ROAD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;
layout(location = 1) in vec2 aNormal; // Perpendicular offset direction in UV space
layout(location = 2) in vec4 aMeta;   // x=across(-1..1), y=alongUvDist, z=kind(0=road,1=pass,2=lane,3=sea,4=highlight), w=discovered(0/1)

uniform mat4 uViewProj;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform bool uGroundRoads;
uniform float uReliefScale;
uniform float uRoadScale; // Scales gracefully with camera distance

out vec2 vUv;
out vec4 vMeta;
out vec3 vWorldPos;

void main() {
  float kind = aMeta.z;
  float widthMult = kind > 3.5 ? 2.15 : kind > 2.5 ? 0.92 : kind > 1.5 ? 0.68 : kind > 0.5 ? 0.92 : 1.15;
  vec2 uv = clamp(aUv + aNormal * (uRoadScale * widthMult), 0.002, 0.998);
  vUv = uv;
  vMeta = aMeta;

  float elev = texture(uTerrainTex, uv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  // Sea lanes float gently over water; land roads hug displaced mountain height with minimal lift
  float wy = (kind > 2.5 && kind < 3.5)
    ? (alt > 0.0 ? pow(alt, 1.22) * uReliefScale + 0.0012 : 0.0014)
    : (alt > 0.0 ? pow(alt, 1.22) * uReliefScale + 0.0014 : 0.0012);

  // The atlas lift can visibly detach a near lane from its verge.
  // Lower the ribbon at street scale, keeping its depth bias on ridges.
  if (uGroundRoads && kind < 2.5) {
    wy -= .001235 * (1.-smoothstep(.00052,.0011,uRoadScale));
  }
  vec3 wp = vec3(uv.x * 2.0 - 1.0, wy, uv.y * 2.0 - 1.0);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const ROAD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vMeta;
in vec3 vWorldPos;

uniform sampler2D uBorderTex;
uniform float uFogEnabled;
uniform bool uGroundRoads;
uniform vec3 uSite;
uniform bool uFlow;
uniform sampler2D uChannel;
uniform sampler2D uDetailTex;
uniform float uZoom;
uniform float uTime;
uniform vec4 uRoadColor;
uniform vec4 uRoadCasing;
uniform vec4 uSeaLaneColor;
uniform vec4 uHighlightColor;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;

out vec4 fragColor;

void main() {
  float across = abs(vMeta.x);
  float along = vMeta.y;
  float kind = vMeta.z;
  float discovered = vMeta.w;

  // The local grade is the change in height along the centreline.
  // Cancel the cross slope using the two columns of the screen Jacobian.
  // Compute derivatives before discard and fade grain below pixel scale.
  vec2 side = vec2(dFdx(vMeta.x),dFdy(vMeta.x));
  vec2 lengthwise = vec2(dFdx(along),dFdy(along));
  vec2 rise = vec2(dFdx(vWorldPos.y),dFdy(vWorldPos.y));
  float forward = lengthwise.x*side.y-lengthwise.y*side.x;
  float up = rise.x*side.y-rise.y*side.x;
  float grade = abs(up)/max(.00000001,2.*abs(forward));
  float pixel = length(lengthwise);
  float span = length(side);
  vec3 tooth = vec3(.5);
  if (uGroundRoads) tooth = texture(uDetailTex,vUv*116.).rgb;

  float fogFade = 1.0;
  if (uFogEnabled > 0.5) {
    if (discovered < 0.5) discard;
    float fVis = texture(uBorderTex, vUv).a;
    fogFade = smoothstep(0.28, 0.66, fVis);
    if (fogFade < 0.02) discard;
  }

  // Tier-2 local country lanes appear gently as delicate tracks even from orbit so miniature towns & villages connect organically, then sharpen as you zoom closer!
  float alpha = fogFade;
  if (kind > 1.5 && kind < 2.5) {
    alpha *= mix(0.32, 0.86, smoothstep(0.08, 0.40, uZoom));
    if (alpha < 0.02) discard;
  }

  // Organic hand-worn width modulation so roads look hand-drawn/medieval rather than machine-uniform bands
  float wear = (kind > 2.5) ? 1.0 : (0.86 + 0.16 * sin(along * 210.0) * cos(along * 87.0));
  if (uGroundRoads && kind<2.5) wear += .16*(tooth.g-.5);
  float acrossWorn = across / wear;

  // Smooth anti-aliased edge + cartographic dark casing stroke
  float aa = uGroundRoads && kind<2.5 ? clamp(span*.75,.11,.84) : max(0.08, fwidth(acrossWorn) * 1.4);
  float edgeMask = 1.0 - smoothstep(1.0 - aa, 1.0, acrossWorn);
  if (edgeMask < 0.02) discard;

  vec3 col;
  if (kind > 3.5) {
    // Highlighted planned itinerary route (animated marching gold dashes!)
    float dash = smoothstep(0.28, 0.38, fract(along * 85.0 - uTime * 0.95));
    float casing = smoothstep(0.44, 0.62, acrossWorn);
    col = mix(uHighlightColor.rgb, vec3(0.05, 0.06, 0.08), casing * 0.92);
    alpha *= mix(0.35, 1.0, dash) * edgeMask;
  } else if (kind > 2.5) {
    // Maritime sea lane (crisp dotted nautical track)
    float dash = smoothstep(0.42, 0.52, fract(along * 78.0));
    col = uSeaLaneColor.rgb;
    alpha *= uSeaLaneColor.a * dash * edgeMask * clamp(0.65 + uZoom * 0.35, 0.65, 1.0);
  } else if (uGroundRoads) {
    // The local street plan takes over at the outermost fields.
    float bridge=uFlow ? smoothstep(.21,.41,textureLod(uChannel,vUv,0.).a) : 0.;
    if(uSite.z>0.) alpha *= max(bridge,smoothstep(.355,.476,length((vWorldPos.xz-uSite.xy)*uSite.z)));
    float near = 1.-smoothstep(.28,1.15,span);
    float lane = step(1.5,kind);
    float stony = smoothstep(.16,.68,grade);
    float climb = max(stony,kind>.5 && kind<1.5 ? .68 : 0.);
    float grit = tooth.b-.5;
    float verge = smoothstep(.48,.96,acrossWorn+grit*.51);
    float gravel = smoothstep(.54,.86,tooth.r*.64+tooth.g*.36);
    vec3 dust = uRoadColor.rgb * vec3(.87,.86,.82);
    vec3 edge = dust * vec3(.40,.49,.46);
    vec3 cart = mix(dust,edge,verge*(.42+.45*near));
    cart *= 1.+near*(.73*grit-.08+gravel*.28);
    // Treads have a shadow on the riser and a thin bright upper lip.
    // Frequencies are fixed in map distance through orbit and zoom.
    const float frequency = 910.;
    float t = fract(along*frequency+.16*(tooth.r-.5));
    float face = smoothstep(.08,.38,t)*(1.-smoothstep(.77,1.,t));
    float lip = 1.-smoothstep(.04,.18,abs(t-.37));
    float resolved = 1.-smoothstep(.19,.62,pixel*frequency);
    vec3 stone = dust*vec3(.82,.96,1.25);
    stone *= .96+.32*grit+resolved*(.40*face+.22*lip-.24);
    stone *= 1.-verge*.52;
    col = mix(cart,stone,climb);
    if(bridge>0.) {
      float joints=1.-smoothstep(.08,.27,abs(fract(along*4600.)-.5));
      float timber=1.-smoothstep(.10,.36,pixel*4600.);
      vec3 deck=dust*vec3(.69,.61,.58)*(1.-.41*joints*timber);
      deck=mix(deck,dust*vec3(1.,.89,.81),smoothstep(.55,.72,acrossWorn));
      col=mix(col,deck,bridge);
    }
    alpha *= edgeMask * (.96-.10*lane) * (1.-.29*verge);
  } else if (kind > 1.5) {
    // Tier-2 secondary country lane (subtle weathered dashed cart track)
    float dash = smoothstep(0.26, 0.40, fract(along * 155.0));
    float casing = smoothstep(0.44, 0.68, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.82);
    alpha *= mix(0.20, 1.0, dash) * edgeMask * 0.86;
  } else if (kind > 0.5) {
    // Mountain pass trail (dashed imperial highway)
    float dash = smoothstep(0.24, 0.36, fract(along * 115.0));
    float casing = smoothstep(0.46, 0.68, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.86);
    alpha *= mix(0.25, 1.0, dash) * edgeMask * clamp(0.76 + uZoom * 0.22, 0.76, 0.98);
  } else {
    // Tier-1 Imperial Highway (gilded core + dark cartographic casing!)
    float casing = smoothstep(0.48, 0.70, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.88);
    alpha *= edgeMask * clamp(0.78 + uZoom * 0.20, 0.78, 0.98);
  }

  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.9, 4.4, camDist) * 0.42;
  col = mix(col, uFogColor, haze);

  if (alpha < 0.015) discard;
  fragColor = vec4(col, alpha);
}
`;

// ======================== SCULPTED, CRISP VOLUMETRIC MOVING CLOUD DECK ========================
const CLOUD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform float uCloudAltitude;
uniform float uTime;

out vec2 vUv;
out vec3 vWorldPos;

void main() {
  vUv = aUv;
  float swell = sin(aUv.x * 9.0 + uTime * 0.25) * cos(aUv.y * 8.0 - uTime * 0.2) * 0.014;
  vec3 wp = vec3(aUv.x * 2.0 - 1.0, uCloudAltitude + swell, aUv.y * 2.0 - 1.0);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const CLOUD_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vWorldPos;

uniform sampler2D uTerrainTex;
uniform sampler2D uBorderTex;
uniform sampler2D uNoiseTex;

uniform vec3 uSunDir;
uniform vec3 uCloudColor;
uniform vec3 uCloudShadowColor;
uniform vec2 uCameraTargetXZ;
uniform float uZoomParting;
uniform float uCloudDensity;
uniform float uCloudOpacity;
uniform float uLayerScale;
uniform vec2 uWindOffset;
uniform float uFogEnabled;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform float uCloudAltitude;
uniform int uStyleMode;

out vec4 fragColor;

float cloudDensityAt(vec2 uv) {
  vec2 p = uv * (1.25 * uLayerScale) + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.95 - uWindOffset * 0.35 + warp * 0.10).g;
  return c1 * 0.66 + c2 * 0.34;
}

void main() {
  float baseN = cloudDensityAt(vUv);
  vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.022;
  float sunN = cloudDensityAt(vUv + sunStep);

  float fogVis = uFogEnabled > 0.5 ? texture(uBorderTex, vUv).a : 1.0;
  float fogBoost = uFogEnabled > 0.5 ? (1.0 - smoothstep(0.10, 0.68, fogVis)) * 0.36 : 0.0;

  float effectiveDensity = clamp(uCloudDensity + fogBoost, 0.0, 1.0);
  float thresh = mix(0.76, 0.42, effectiveDensity);
  float alpha = smoothstep(thresh, thresh + 0.18, baseN);

  float elev = texture(uTerrainTex, vUv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float peakH = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  float peakClear = uStyleMode == 4
    ? smoothstep(uCloudAltitude + 0.01, uCloudAltitude - 0.06, peakH)
    : smoothstep(uCloudAltitude + 0.05, uCloudAltitude - 0.03, peakH);
  alpha *= mix(uStyleMode == 4 ? 0.06 : 0.25, 1.0, peakClear);

  float distToFocus = length(vWorldPos.xz - uCameraTargetXZ);
  float partAperture = mix(1.0, smoothstep(0.14, 0.56, distToFocus), uZoomParting * 0.90 * (1.0 - fogBoost * 2.0));
  alpha *= partAperture;

  float edge = 1.0 - smoothstep(0.80, 0.99, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  alpha *= edge * uCloudOpacity;

  if (alpha < 0.012) discard;

  float lightTerm = clamp((baseN - sunN) * 4.8 + 0.58, 0.0, 1.0);
  vec3 col = mix(uCloudShadowColor, uCloudColor, lightTerm);
  float silver = (1.0 - smoothstep(0.1, 0.65, alpha)) * lightTerm * 0.28;
  col += uCloudColor * silver;

  fragColor = vec4(col, alpha);
}
`;

// ======================== 3D ATMOSPHERIC WEATHER PARTICLES ========================
const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aSeed;

uniform mat4 uViewProj;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uParticleType;
uniform float uPointScale;

out float vAlpha;

void main() {
  float t = uTime * (0.12 + aSeed.w * 0.25);
  vec3 p;
  if (uParticleType > 1.5 && uParticleType < 2.5) {
    p.x = fract(aSeed.x + uWindDir.x * t * 0.35 + sin(t * 2.5 + aSeed.z * 9.0) * 0.03) * 2.0 - 1.0;
    p.z = fract(aSeed.y + uWindDir.y * t * 0.35) * 2.0 - 1.0;
    p.y = fract(aSeed.z + t * 0.22) * 0.38;
  } else {
    p.x = fract(aSeed.x + uWindDir.x * t * 0.65) * 2.0 - 1.0;
    p.z = fract(aSeed.y + uWindDir.y * t * 0.65) * 2.0 - 1.0;
    p.y = fract(aSeed.z - t * (uParticleType > 4.5 ? 0.55 : 0.14)) * 0.44 + 0.04;
  }
  float edge = 1.0 - smoothstep(0.75, 0.98, max(abs(p.x), abs(p.z)));
  vAlpha = edge * smoothstep(0.02, 0.10, p.y) * smoothstep(0.46, 0.30, p.y);
  gl_Position = uViewProj * vec4(p, 1.0);
  gl_PointSize = clamp((uPointScale * (0.7 + aSeed.w * 0.9)) / max(0.35, gl_Position.w), 1.5, 9.0);
}
`;

const PARTICLE_FS = `#version 300 es
precision highp float;
in float vAlpha;
uniform vec3 uParticleColor;
uniform float uParticleOpacity;
out vec4 fragColor;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float soft = smoothstep(0.5, 0.08, d);
  float a = soft * vAlpha * uParticleOpacity;
  if (a < 0.01) discard;
  fragColor = vec4(uParticleColor, a);
}
`;

// Instanced washes. Model space is Y-up, as in buildStructure(). A negative
// red component marks a window allowed to glow by the caller.
const INK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 local;
layout(location=1) in vec3 paint;
layout(location=2) in vec4 root;
layout(location=3) in vec4 traits;
uniform mat4 vp;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform vec4 season;
uniform vec2 wind;
uniform float time;
uniform float night;
uniform highp int kind;
out vec3 ink;
out vec3 position;
out float lamp;
void main(){
  vec2 xz=mat2(traits.xy,-traits.y,traits.x)*local.xz;
  vec3 p=root.xyz+root.w*vec3(xz.x,local.y,xz.y);
  float variant=traits.w;
  ink=abs(paint)*traits.z;
  lamp=0.;
  if(kind==5){
    // Project the corners onto the same relief as the roots. A
    // small bias holds the shadow on the ground through shallow slopes.
    float h=texture(uTerrainTex,p.xz*.5+.5).r;
    float alt=max(0.,(h-uSeaLevel)/(1.-uSeaLevel));
    p.y=pow(alt,1.22)*uReliefScale+.000066;
  } else if(kind==1 || kind==2) {
    // Wind runs against the UV sample offset of the moving clouds.
    float phase=time*1.94-dot(root.xz,wind)*76.;
    // A slower pulse passes through a grove. Individual crowns recover
    // at slightly different rates, with the original roots pinned.
    float pulse=sin(time*1.08-dot(root.xz,wind)*128.);
    float bend=(.047+.066*sin(phase)+.018*sin(phase*2.2+variant*6.))*(1.+.14*pulse);
    p.xz+=wind*bend*root.w*smoothstep(.15,1.,local.y);
    float up=clamp(local.y,0.,1.);
    float tip=smoothstep(.2,.82,up);
    if(kind==2 && up>.12 && paint.g>=0.){
      float flower=season.x*(1.-smoothstep(.16,.39,variant));
      ink=mix(ink,vec3(1.,.64,.58)*(.51+.45*up)*(.48+.92*ink.g),flower*.88);
      ink*=1.+season.y*vec3(-.12,.025,.02);
      vec3 copper=mix(vec3(.81,.17,.07),vec3(1.,.74,.17),variant);
      ink=mix(ink,copper*(.54+.49*up)*(.41+.85*ink.g),smoothstep(.06,.98,season.z+.26*(variant-.5)));
    }
    if(paint.g>=0.) ink=mix(ink,vec3(.86,.91,.92)*(.48+ink.g*.69),season.w*tip);
  } else if(kind==3) {
    ink=mix(ink,vec3(.32,.68,.26),season.y*.55);
    ink=mix(ink,vec3(.99,.71,.21),season.z*.79);
    ink=mix(ink,vec3(.78,.83,.76),season.w*.89);
    float wave=sin(time*2.45-dot(p.xz,wind)*1850.);
    ink*=1.+length(wind)*(.038*wave+.066*max(0.,wave))*(1.-season.w);
  } else if(kind==4 && paint.g<0.){
    float breeze=sin(time*2.43-dot(p.xz,wind)*612.);
    p.xz+=wind*root.w*(.14+.24*breeze)*max(0.,local.y);
  } else if(kind==0) {
    // Hosts can flag fabric hems (negative blue) or suspended lanterns
    // (negative green). Only the free ends of the cloth catch the wind.
    if(paint.b<0.) {
      float flap=sin(time*3.86+local.x*.89-dot(root.xz,wind)*392.);
      p.xz+=wind*root.w*(.19+.23*flap);
      p.y+=length(wind)*root.w*(.04+.07*flap);
    } else if(paint.g<0.) {
      float swing=sin(time*2.57+local.x*.13-dot(root.xz,wind)*441.);
      p.xz+=wind*root.w*(.08+.15*swing);
    }
    if(paint.r<0. && variant>.35) lamp=night;
    // Raised slate and teal ridges catch the first frost. Timber and
    // low paving retain their colour through the winter.
    float slate=smoothstep(.00,.09,abs(paint.b)-abs(paint.r))*smoothstep(2.,5.,local.y);
    ink=mix(ink,vec3(.67,.78,.81)*(.69+ink.g),season.w*slate*.85);
  }
  position=vec3(xz.x,local.y,xz.y);
  gl_Position=vp*vec4(p,1.);
  ink=mix(ink,vec3(.68,.76,.72),smoothstep(.13,.88,gl_Position.w)*.55);
  ink*=mix(vec3(1.),vec3(.24,.39,.61),night);
}`;

const INK_FS = `#version 300 es
precision highp float;
in vec3 ink;
in vec3 position;
in float lamp;
uniform highp int kind;
out vec4 color;
void main(){
  vec3 pigment=ink;
  if(kind==5){
    vec2 pad=position.xz-vec2(.26,-.17);
    float cover=1.-smoothstep(.012,.47,dot(pad,pad));
    float foot=1.-smoothstep(0.,.11,dot(position.xz,position.xz));
    color=vec4(ink,cover*.39+foot*.25);
    return;
  }
  if(kind==0){
    vec3 n=normalize(cross(dFdx(position),dFdy(position)));
    float facing=abs(dot(n,normalize(vec3(-.62,1.,.37))));
    vec3 sky=vec3(.51,.61,.68)+.13*abs(n.y);
    vec3 sun=vec3(.62,.47,.29)*(.38+.62*facing);
    float grain=fract(52.982*fract(dot(floor((position.xz+position.y*vec2(.47,.98))*2.3),vec2(.06711,.00583))));
    pigment=ink*(sky+sun)+vec3((grain-.5)*.047);
    pigment-=max(pigment-.84,0.)*.42;
    pigment=mix(pigment,vec3(1.,.78,.32),lamp);
  }
  if(kind==1 || kind==2) {
    float leaf=fract(52.982*fract(dot(floor(position.xz*93.+position.y*53.),vec2(.06711,.00583))));
    float cluster=fract(52.982*fract(dot(floor(position.xz*32.+position.y*14.),vec2(.06711,.00583))));
    pigment*=.78+.22*leaf+.22*cluster;
    pigment+=vec3(.08,.063,.029)*smoothstep(.77,1.,leaf)*cluster;
  }
  color=vec4(pigment,1.);
}`;



// ======== src/renderer/air.js ========
// Atmosphere uses the same eight-float instance layout as opaque ink.
// A single immutable strip serves every placement of a given material.
// Hosts supply world-space anchors, scale, two style parameters, opacity
// and a stable phase in [0,1). Nothing here advances the simulation.
const airKinds = Object.freeze({ curl: 6, steam: 7, leaf: 8, glow: 9, ripple: 10 });

function airStrip(steps, bands, vertex) {
  const mesh = [];
  for (let band = 0; band < bands; band++) {
    for (let i = 0; i < steps; i++) {
      const pair = n => [-1, 1].map(side => vertex(n / steps, side, band));
      const [a, b] = pair(i), [c, d] = pair(i + 1);
      mesh.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  }
  return new Float32Array(mesh);
}

// The pen first drags low, then lifts through a narrowing spiral. A
// shorter filament splits off the belly of the stroke. Evaluate once
// in the wind's coordinate system so no trigonometry is needed per frame.
function brushSpine(t, band) {
  if (band) {
    const [x,y] = brushSpine(.068 + .47*t, 0);
    return [x, y - .035 - .052*Math.sin(Math.PI*t)];
  }
  if (t <= .57) {
    const s = t/.57;
    return [-.55+.81*s, .104*Math.sin(s*Math.PI*2)*(1-s)+.048*(s-1)];
  }
  const u = (t-.57)/.43, angle = 6.94*u, r = .156*(1-.83*u);
  return [.26+r*Math.sin(angle), .156-r*Math.cos(angle)];
}

function strokeVertex(t, side, band) {
  const [x,y] = brushSpine(t, band);
  const a = brushSpine(Math.max(0,t-.004), band), b = brushSpine(Math.min(1,t+.004), band);
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const pressure = Math.sin(Math.PI*t)**.68 * (.9+.29*Math.sin(t*12-.6));
  const w = side * pressure * (band ? .012 : .019) / Math.hypot(dx,dy);
  return [x-w*dy, y+w*dx, t, side, band, pressure];
}

const airParameter = (t, side, band) => [t, side, band, 0, 0, 0];
const airMeshes = Object.freeze({
  curl: airStrip(48, 2, strokeVertex),
  steam: airStrip(18, 2, airParameter),
  leaf: airStrip(1, 3, airParameter),
  glow: airStrip(1, 1, airParameter),
  ripple: airStrip(1, 1, airParameter),
});

const AIR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 local;
layout(location=1) in vec3 pen;
layout(location=2) in vec4 root;
layout(location=3) in vec4 traits;
uniform mat4 vp;
uniform vec4 season;
uniform vec2 wind;
uniform float time;
uniform float night;
uniform highp int kind;
out vec2 uv;
out vec4 colour;
void main(){
  vec3 right=normalize(vec3(vp[0][0],vp[1][0],vp[2][0]));
  vec3 up=normalize(vec3(vp[0][1],vp[1][1],vp[2][1]));
  vec2 down=wind/max(.0001,length(wind));
  vec2 across=vec2(-down.y,down.x);
  float seed=traits.w;
  float t=local.x, edge=local.y, band=local.z;
  vec3 p=root.xyz;
  uv=vec2(2.*t-1.,edge);
  float alpha=traits.z;
  vec3 tint=mix(vec3(1.,.959,.82),vec3(.62,.85,.96),night);
  if(kind==6){
    // Draw from tail to tip. Erase in the same direction as the moving
    // pen. Alternate the direction of the curl across different gusts.
    float age=fract(time/11.2+seed)*4.0;
    float s=local.z;
    float head=age*1.94-.065*pen.y;
    float trail=(age-.45)*2.1;
    alpha*=(1.-smoothstep(head-.18,head,s))*smoothstep(trail,trail+.26,s);
    alpha*=1.-.36*pen.y;
    float shift=(age-.54)*1.27;
    float sweep=local.y*traits.x+sin(5.*age+s*4.+seed*8.)*.034;
    p.xz+=root.w*(down*(local.x+shift)+across*sweep);
    p.y+=root.w*(.048*sin(s*4.+age*2.)+.075*s);
    uv=vec2(s,pen.x);
  } else if(kind==7){
    // A continuous column sampled at progressively older emission times.
    // The feathered edges billow independently of the pinned chimney lip.
    float phase=time*(1.72+seed*.57)-t*7.8+seed*22.;
    float wave=sin(phase)+.42*sin(phase*1.7+band*2.7);
    float billow=.77+.21*cos(phase*1.43)+.11*sin(t*16.-time*2.1);
    float radius=(.057+.175*t)*billow*(1.-.55*band);
    p.y+=root.w*t*(.81+.17*seed+.07*band);
    p.xz+=root.w*(wind*(.11*t+t*t*(1.04+.26*seed))+
                 across*t*(.083*wave+.069*band));
    p+=right*root.w*(edge*radius+(.075+.078*band)*wave*t);
    p+=up*root.w*edge*radius*.36;
    alpha*=(.73+.27*cos(phase))*(1.-smoothstep(.24,1.,t))*(1.-.27*band);
    alpha*=.76+.24*season.w;
    tint=mix(vec3(.99,.961,.857),vec3(.57,.71,.83),night);
    uv=vec2(t,edge);
  } else if(kind==8){
    float age=fract(time*(.225+.053*seed)+seed+band*.337);
    float wave=age*6.283+seed*19.+band*2.7;
    float spin=time*3.4+seed*22.+band*4.;
    vec2 leaf=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*vec2(uv.x,uv.y*.57);
    float radius=.063+.029*sin(wave*3.);
    p+=root.w*radius*(right*leaf.x+up*leaf.y);
    p.xz+=root.w*(wind*(age*1.84+.13*sin(wave))+.29*across*sin(wave*1.62));
    p.y+=root.w*(.89-.83*age+.06*cos(wave*2.));
    alpha*=smoothstep(.02,.17,age)*(1.-smoothstep(.72,.99,age))*max(season.x,season.z);
    tint=mix(vec3(1.,.76,.71),mix(vec3(.985,.49,.11),vec3(.72,.16,.049),seed),season.z);
    tint*=1.-.47*night;
  } else if(kind==9){
    p+=root.w*(right*uv.x+up*uv.y);
    tint=vec3(1.,.51,.17);
    alpha*=night*(.91+.06*sin(time*2.8+seed*9.)+.03*sin(time*5.7+seed*16.));
  } else {
    float age=fract(time*.128+seed);
    p.xz+=uv*root.w*(.17+.86*age)+wind*root.w*.28*age;
    alpha*=smoothstep(.02,.23,age)*(1.-smoothstep(.56,.99,age));
  }
  gl_Position=vp*vec4(p,1.);
  colour=vec4(tint,alpha);
}`;

const AIR_FS = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 colour;
uniform highp int kind;
out vec4 color;
void main(){
  float ink=1.;
  if(kind==6){
    float fibre=.92+.08*sin(uv.x*96.+uv.y*8.);
    ink=(1.-smoothstep(.28,1.,abs(uv.y)))*fibre;
  } else if(kind==7){
    float d=1.-uv.y*uv.y;
    ink=d*d*smoothstep(.0,.08,uv.x);
  } else if(kind==8){
    ink=1.-smoothstep(.64,1.,abs(uv.x)+.64*abs(uv.y));
  } else if(kind==9){
    float glow=max(0.,1.-length(uv));
    ink=glow*glow;
  } else {
    float r=length(uv);
    float width=clamp(fwidth(r),.025,.18);
    float ring=min(abs(r-.84),abs(r-.55)*1.6);
    ink=(1.-smoothstep(0.,width,ring))*smoothstep(.025,.56,abs(uv.x-.43*uv.y));
  }
  color=vec4(colour.rgb,colour.a*ink);
}`;



// ======== src/renderer/webgl-renderer.js ========
// WebGL2 Real-Time 3D Cartographic Renderer (Hydrogen AAA Polish):
// Infinite Horizon Skirt + Camera-Focused Displaced Relief Mesh + Depth-Tested 3D Spline Roads
// + Dual-Layer Volumetric Moving Clouds + 3D Weather Particles + Context-Loss Auto-Recovery.





const MODE_INDEX = {
  hybrid: 0,
  terrain: 1,
  political: 2,
  diplomacy: 3,
  fog: 5,
};

const WEATHER_CONFIG = {
  clear: { type: 0, color: [1, 1, 1], opacity: 0 },
  clouds: { type: 4, color: [0.88, 0.92, 0.96], opacity: 0.14 },
  snow: { type: 1, color: [0.95, 0.98, 1.0], opacity: 0.72 },
  embers: { type: 2, color: [1.0, 0.52, 0.16], opacity: 0.85 },
  sandstorm: { type: 3, color: [0.92, 0.76, 0.48], opacity: 0.52 },
  mist: { type: 4, color: [0.94, 0.96, 0.94], opacity: 0.34 },
  storm: { type: 5, color: [0.74, 0.84, 0.94], opacity: 0.62 },
};

function parseCssColorRgba(str, fallback = [0.92, 0.80, 0.56, 0.88]) {
  if (!str) return fallback;
  const rgba = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgba) {
    return [
      Number(rgba[1]) / 255,
      Number(rgba[2]) / 255,
      Number(rgba[3]) / 255,
      rgba[4] !== undefined ? Number(rgba[4]) : 1.0,
    ];
  }
  const hex = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1.0];
  }
  return fallback;
}

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Shader compile error: ${log}`);
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, uniforms };
}

// Positive vertex test against each clip plane. Tiles span the full height
// envelope so a summit can never disappear behind its own footprint.
function intersectsRelief(m, x0, z0, x1, z1, height) {
  for (let k = 0; k < 3; k++)
    for (let s = -1; s <= 1; s += 2) {
      const a = m[3] + s * m[k],
        b = m[7] + s * m[k + 4],
        c = m[11] + s * m[k + 8];
      if (
        m[15] + s * m[k + 12] + a * (a > 0 ? x1 : x0) + Math.max(0, b * height) + c * (c > 0 ? z1 : z0) <
        -0.0001
      )
        return false;
    }
  return true;
}

// Same monotone warp as TERRAIN_VS. A shared vertex lattice on all tile
// edges avoids T-junctions and changes density continuously with zoom.
function gridBounds(target, zoom, tiles) {
  const f = clamp((target + 1) * 0.5, 0.08, 0.92);
  const t = clamp((zoom - 0.16) / 0.6, 0, 1);
  const strength = t * t * (3 - 2 * t);
  const power = 1 + strength * 1.45;
  return Array.from({ length: tiles + 1 }, (_, i) => {
    const u = i / tiles;
    const warped = u <= f ? f * (1 - (1 - u / f) ** power) : f + (1 - f) * ((u - f) / (1 - f)) ** power;
    return 2 * lerp(u, warped, strength > 0.001 ? strength * 0.78 : 0) - 1;
  });
}

function drawRelief(gl, mesh, camera, zoom, height) {
  const { tiles, indexCount } = mesh;
  gl.bindVertexArray(mesh.vao);
  if (tiles === 1 || zoom === 0) {
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
    return;
  }
  const xs = gridBounds(camera.targetX, zoom, tiles),
    zs = gridBounds(camera.targetZ, zoom, tiles);
  const count = indexCount / (tiles * tiles);
  let first = -1;
  // Combine consecutive visible chunks into a single draw.
  for (let i = 0; i <= tiles * tiles; i++) {
    const x = i % tiles,
      z = Math.floor(i / tiles);
    if (i < tiles * tiles && intersectsRelief(camera.viewProj, xs[x], zs[z], xs[x + 1], zs[z + 1], height)) {
      if (first < 0) first = i;
    } else if (first >= 0) {
      gl.drawElements(gl.TRIANGLES, (i - first) * count, gl.UNSIGNED_INT, first * count * 4);
      first = -1;
    }
  }
}

function createGridMesh(gl, segments, tiles = 1) {
  const verts = new Float32Array((segments + 1) * (segments + 1) * 2);
  let vi = 0;
  for (let y = 0; y <= segments; y++) {
    const v = y / segments;
    for (let x = 0; x <= segments; x++) {
      verts[vi++] = x / segments;
      verts[vi++] = v;
    }
  }
  const indices = new Uint32Array(segments * segments * 6);
  let ii = 0;
  const stride = segments + 1;
  const side = segments / tiles;
  for (let tile=0; tile<tiles*tiles; tile++) {
    const x0=tile%tiles*side, y0=Math.floor(tile/tiles)*side;
    for (let y = y0; y < y0+side; y++) for (let x = x0; x < x0+side; x++) {
      const a = y * stride + x;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
      indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
    }
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, tiles, indexCount: indices.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

// Lightweight 8-triangle outer horizon ring extending [-1, 1] seamlessly out to [-7, +7] at y=0!
function createHorizonSkirtMesh(gl) {
  const O = 7.2;
  const I = 0.996;
  const verts = new Float32Array([
    // Outer ring (0..3)
    -O, -O,   O, -O,   O, O,   -O, O,
    // Inner hole matching terrain perimeter (4..7)
    -I, -I,   I, -I,   I, I,   -I, I,
  ]);
  const indices = new Uint16Array([
    0, 4, 1,  1, 4, 5,
    1, 5, 2,  2, 5, 6,
    2, 6, 3,  3, 6, 7,
    3, 7, 0,  0, 7, 4,
  ]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, indexCount: indices.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

// Extrude smooth Catmull-Rom routes into a single batched depth-tested 3D WebGL ribbon mesh!
// Group quads once at upload. Both ends contribute to the bounds so long
// bridges and lanes that cross grid boundaries stay intact. Highlights
// use the second bank of bins, preserving their final draw order.
function roadChunks(vertices, indices) {
  const bins = new Array(128);
  for (let i = 0; i < indices.length; i += 6) {
    const a = indices[i] * 8,
      b = indices[i + 1] * 8;
    const x0 = 2 * vertices[a] - 1,
      x1 = 2 * vertices[b] - 1;
    const z0 = 2 * vertices[a + 1] - 1,
      z1 = 2 * vertices[b + 1] - 1;
    const x = clamp(Math.floor((x0 + x1 + 2) * 2), 0, 7);
    const z = clamp(Math.floor((z0 + z1 + 2) * 2), 0, 7);
    const cell = x + 8 * z + (vertices[a + 6] === 4 ? 64 : 0);
    const bin = (bins[cell] ??= {
      left: Infinity,
      right: -Infinity,
      near: Infinity,
      far: -Infinity,
      quads: [],
    });
    bin.left = Math.min(bin.left, x0, x1);
    bin.right = Math.max(bin.right, x0, x1);
    bin.near = Math.min(bin.near, z0, z1);
    bin.far = Math.max(bin.far, z0, z1);
    bin.quads.push(i);
  }
  const sorted = new Uint32Array(indices.length);
  const chunks = [];
  let end = 0;
  for (const bin of bins)
    if (bin) {
      const start = end;
      for (const i of bin.quads) for (let j = 0; j < 6; j++) sorted[end++] = indices[i + j];
      // Maximum ribbon half-width is .00265 * 2.15 * 2 in world units.
      chunks.push({
        start,
        end,
        x0: bin.left - 0.012,
        x1: bin.right + 0.012,
        z0: bin.near - 0.012,
        z1: bin.far + 0.012,
      });
    }
  return { sorted, chunks };
}

function drawRoutes(gl, mesh, camera, height) {
  gl.bindVertexArray(mesh.vao);
  if (!mesh.chunks || camera.distance > 1.3) {
    gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, 0);
    return;
  }
  let first = -1,
    end = 0;
  for (const b of mesh.chunks) {
    if (!intersectsRelief(camera.viewProj, b.x0, b.z0, b.x1, b.z1, height + 0.002)) continue;
    if (first >= 0 && b.start - end > mesh.indexCount / 24) {
      gl.drawElements(gl.TRIANGLES, end - first, gl.UNSIGNED_INT, first * 4);
      first = -1;
    }
    if (first < 0) first = b.start;
    end = b.end;
  }
  if (first >= 0) gl.drawElements(gl.TRIANGLES, end - first, gl.UNSIGNED_INT, first * 4);
}

function createRoadRibbonMesh(gl, routes, highlightedRoutes = null, partition = false) {
  if (!routes || routes.length === 0) return null;
  const hlSet = highlightedRoutes ? new Set(highlightedRoutes) : null;

  // Estimate vertex count: each segment -> 2 triangles (6 verts) or strip via indexed quads (4 verts, 6 indices)
  let totalPts = 0;
  for (const r of routes) {
    if (r.points && r.points.length >= 2) totalPts += r.points.length;
  }
  if (totalPts < 2) return null;

  // Interleaved per-vertex float layout: uv(2) + normal(2) + meta(4) = 8 floats
  const floats = [];
  const indices = [];
  let vBase = 0;

  const pushRoute = (r, isHighlight) => {
    if (!r.points || r.points.length < 2) return;
    // The vertex shader samples height at each section. Sparse control
    // points otherwise cut straight through ridges. Cap subdivision per
    // segment so malformed imports cannot allocate unbounded buffers.
    const pts = [r.points[0]];
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1], b = r.points[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const n = Math.min(64, Math.ceil(Math.hypot(dx, dy) * 512));
      for (let j = 1; j < n; j++) pts.push({ x: a.x + dx * j / n, y: a.y + dy * j / n });
      if (n > 0) pts.push(b);
    }
    if (pts.length < 2) return;
    const kindCode = isHighlight ? 4.0
      : r.kind === 'sea' ? 3.0
        : (r.tier === 2 || r.kind === 'lane') ? 2.0
          : r.kind === 'pass' ? 1.0
            : 0.0;
    const disc = r.discovered === false ? 0.0 : 1.0;

    let dist = 0;
    const startV = vBase;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) dist += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);

      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const nx = -ty;
      const ny = tx;

      // Left edge (-1) and right edge (+1)
      floats.push(p.x, p.y, -nx, -ny, -1.0, dist, kindCode, disc);
      floats.push(p.x, p.y, nx, ny, 1.0, dist, kindCode, disc);

      if (i > 0) {
        const i0 = startV + (i - 1) * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        const i3 = i0 + 3;
        indices.push(i0, i2, i1, i1, i2, i3);
      }
      vBase += 2;
    }
  };

  // Draw base routes first, then highlighted planned itinerary on top!
  for (const r of routes) {
    if (hlSet && hlSet.has(r)) continue;
    pushRoute(r, false);
  }
  if (hlSet && hlSet.size > 0) {
    for (const r of hlSet) pushRoute(r, true);
  }

  if (indices.length === 0) return null;

  const vertArr = new Float32Array(floats);
  const grouping = partition ? roadChunks(floats,indices) : null;
  const idxArr = grouping?.sorted ?? new Uint32Array(indices);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, vertArr, gl.STATIC_DRAW);

  const stride = 8 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, chunks: grouping?.chunks, indexCount: idxArr.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

function createParticleMesh(gl, count = 900) {
  const rng = createRng(918273);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = rng.next();
    data[i * 4 + 1] = rng.next();
    data[i * 4 + 2] = rng.next();
    data[i * 4 + 3] = rng.next();
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return {
    vao, vbo, count,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}

// Compute physically grounded lighting vectors & sky palette from Time of Day (0..24) + Style
function computeLighting(timeOfDay, style) {
  const h = ((timeOfDay % 24) + 24) % 24;
  const sunArc = ((h - 6) / 12) * Math.PI;
  const sunElevSin = Math.sin(sunArc);
  const isPaper = style.paperGrain > 0.5;

  const nightFactor = isPaper && style.shaderMode !== 4 ? clamp((-sunElevSin + 0.1) * 0.25, 0, 0.25) : clamp((-sunElevSin + 0.12) * 1.35, 0, 1);
  const goldenFactor = Math.exp(-Math.pow((h - 6.8) / 1.4, 2)) + Math.exp(-Math.pow((h - 17.6) / 1.5, 2));

  const az = sunElevSin >= -0.08 ? sunArc : sunArc + Math.PI;
  const elevAngle = isPaper ? 0.68 : clamp(0.26 + Math.abs(sunElevSin) * 0.85, 0.24, 1.15);
  const sunDir = [
    Math.cos(az) * Math.cos(elevAngle),
    Math.sin(elevAngle),
    -Math.sin(az) * Math.cos(elevAngle) * 0.55 - 0.35,
  ];
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  sunDir[0] /= sLen; sunDir[1] /= sLen; sunDir[2] /= sLen;

  let sunColor;
  let ambientColor;
  if (isPaper) {
    sunColor = [1.02, 0.96, 0.86];
    ambientColor = [0.46, 0.44, 0.40];
  } else {
    const daySun = [1.06, 1.00, 0.92];
    const goldSun = [1.22, 0.74, 0.40];
    const moonSun = [0.34, 0.46, 0.66];
    const g = clamp(goldenFactor, 0, 1);
    sunColor = [
      lerp(lerp(daySun[0], goldSun[0], g), moonSun[0], nightFactor),
      lerp(lerp(daySun[1], goldSun[1], g), moonSun[1], nightFactor),
      lerp(lerp(daySun[2], goldSun[2], g), moonSun[2], nightFactor),
    ];
    ambientColor = [
      lerp(lerp(0.42, 0.44, g), 0.14, nightFactor),
      lerp(lerp(0.46, 0.36, g), 0.19, nightFactor),
      lerp(lerp(0.54, 0.38, g), 0.28, nightFactor),
    ];
  }

  const duskShift = clamp(goldenFactor, 0, 1) * (1 - (isPaper ? 0.8 : 0));
  const skyTop = [
    lerp(style.skyTop[0], 0.02, nightFactor * 0.65) + duskShift * 0.10,
    lerp(style.skyTop[1], 0.04, nightFactor * 0.65) + duskShift * 0.04,
    lerp(style.skyTop[2], 0.09, nightFactor * 0.55),
  ];
  const skyHorizon = [
    lerp(style.skyHorizon[0], 0.05, nightFactor * 0.72) + duskShift * 0.32,
    lerp(style.skyHorizon[1], 0.08, nightFactor * 0.72) + duskShift * 0.14,
    lerp(style.skyHorizon[2], 0.15, nightFactor * 0.65) - duskShift * 0.04,
  ];
  const fogColor = [
    lerp(style.fogColor[0], 0.04, nightFactor * 0.72) + duskShift * 0.18,
    lerp(style.fogColor[1], 0.06, nightFactor * 0.72) + duskShift * 0.08,
    lerp(style.fogColor[2], 0.11, nightFactor * 0.65),
  ];
  const cloudColor = [
    lerp(style.cloudColor[0], 0.32, nightFactor * 0.72) + duskShift * 0.14,
    lerp(style.cloudColor[1], 0.39, nightFactor * 0.72) - duskShift * 0.02,
    lerp(style.cloudColor[2], 0.52, nightFactor * 0.68) - duskShift * 0.14,
  ];
  const cloudShadowColor = [
    lerp(style.cloudShadowColor[0], 0.08, nightFactor * 0.72) + duskShift * 0.08,
    lerp(style.cloudShadowColor[1], 0.11, nightFactor * 0.72),
    lerp(style.cloudShadowColor[2], 0.18, nightFactor * 0.65),
  ];

  return { sunDir, sunColor, ambientColor, nightFactor, goldenFactor, skyTop, skyHorizon, fogColor, cloudColor, cloudShadowColor };
}

// Cyclic smoothstep, using the four pigment peaks in Four Seasons.
// A missing calendar leaves the original terrain unchanged.
const pigmentCycle = Array.from({ length: 24 }, (_, term) => {
  function weight(peak, width) {
    const d = Math.abs(term - peak);
    const x = Math.max(0, 1 - Math.min(d, 24 - d) / width);
    return x * x * (3 - 2 * x);
  }
  return Object.freeze([weight(3, 4.5), weight(8, 6), weight(15.5, 4.8), weight(21.5, 5)]);
});
const noSeason = Object.freeze([0, 0, 0, 0]);
function seasonalPigments(term) {
  return Number.isInteger(term) ? pigmentCycle[((term % 24) + 24) % 24] : noSeason;
}

class WebGLMapRenderer {
  constructor(canvas, { quality = 'high', flowTexture = false, onContextLost = null, onContextRestored = null } = {}) {
    this.canvas = canvas;
    this.mobile = quality === 'medium' || quality === 'low';
    this.low = quality === 'low';
    this.terrainSource = this.mobile ? TERRAIN_FS.replace('#version 300 es',
      '#version 300 es\n#define ATLAS_BAKED' + (this.low ? '\n#define ATLAS_LOW' : '')) : TERRAIN_FS;
    // Hosts that draw their own towns can dedicate the urban sampler
    // to river phase, depth and coverage without another texture unit.
    this.flowTexture = flowTexture;
    if (flowTexture) this.terrainSource = this.terrainSource.replace('#version 300 es', '#version 300 es\n#define ATLAS_FLOW_TEXTURE');
    this._onContextLostCb = onContextLost;
    this._onContextRestoredCb = onContextRestored;
    this.contextLost = false;
    this.texPack = null;
    this.roadMesh = null;
    this.world = null;
    this._lastSelectedRealmId = null;
    this._lastHighlightedRoutes = null;
    this.dpr = 1;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is unavailable in this browser context.');
    }
    this.gl = gl;

    let rendererStr = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererStr = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    } catch { /* ignore */ }
    this.isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(rendererStr);

    this._initGpuResources();

    // Production Mobile WebView / Capacitor GPU Context-Loss Auto-Recovery!
    this._handleContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this._onContextLostCb?.();
    };
    this._handleContextRestored = () => {
      this.contextLost = false;
      this._initGpuResources();
      if (this.world) {
        this.texPack = packWorldTextures(this.gl, this.world, this._lastSelectedRealmId, { preferHalfFloat: !this.isSoftware, baked: this.mobile, flowTexture: this.flowTexture });
        this.roadMesh = createRoadRibbonMesh(this.gl, this.world.geopolitics.routes, this._lastHighlightedRoutes, this.mobile);
      }
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this._onContextRestoredCb?.();
    };
    canvas.addEventListener('webglcontextlost', this._handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this._handleContextRestored, false);
  }

  _initGpuResources() {
    const gl = this.gl;
    this.wash = null;
    this.washTexture = null;
    this.ink = null;
    this.air = null;
    this.skyProg = createProgram(gl, SKY_VS, SKY_FS);
    this.skirtProg = createProgram(gl, SKIRT_VS, SKIRT_FS);
    this.terrainProg = createProgram(gl, TERRAIN_VS, this.terrainSource);
    this.roadProg = createProgram(gl, ROAD_VS, ROAD_FS);
    this.cloudProg = createProgram(gl, CLOUD_VS, CLOUD_FS);
    this.particleProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS);

    this.noiseTex = createTileableNoiseTexture(gl, 256);
    this.detailTex = createDetailAtlasTexture(gl, 256);
    this.brushTex = createBrushTexture(gl);

    // Higher-density mesh amplified ~3.1x around camera focus by TERRAIN_VS non-uniform warp!
    this.terrainMesh = this.mobile ? createGridMesh(gl, this.low ? 128 : 192, 8) : createGridMesh(gl, this.isSoftware ? 148 : 280);
    this.skirtMesh = createHorizonSkirtMesh(gl);
    this.cloudMesh = createGridMesh(gl, this.isSoftware ? 28 : 44);
    this.particleMesh = createParticleMesh(gl, this.isSoftware ? 320 : 800);
    this.emptyVao = gl.createVertexArray();
  }

  resize(cssWidth, cssHeight, dpr = Math.min(2, window.devicePixelRatio || 1), still = false) {
    // When the host renders on demand, use the idle CPU budget for
    // sharper strokes, capped at 800k pixels on software rasterizers.
    const softCap = still ? Math.max(.65, Math.sqrt(800000 / Math.max(1, cssWidth * cssHeight))) : .65;
    const effectiveDpr = this.isSoftware ? Math.min(softCap, 2, dpr) : Math.min(2, dpr);
    this.dpr = effectiveDpr;
    const pw = Math.max(1, Math.round(cssWidth * effectiveDpr));
    const ph = Math.max(1, Math.round(cssHeight * effectiveDpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (!this.contextLost) this.gl.viewport(0, 0, pw, ph);
  }

  setWorld(world, selectedRealmId = null) {
    if (this.texPack) this.texPack.dispose();
    if (this.roadMesh) { this.roadMesh.dispose(); this.roadMesh = null; }
    this.world = world;
    this._lastSelectedRealmId = selectedRealmId;
    this._lastHighlightedRoutes = null;
    if (this.contextLost) return;
    this.texPack = packWorldTextures(this.gl, world, selectedRealmId, { preferHalfFloat: !this.isSoftware, baked: this.mobile, flowTexture: this.flowTexture });
    this.roadMesh = createRoadRibbonMesh(this.gl, world.geopolitics.routes, null, this.mobile);
  }

  refreshRoutes(highlightedRoutes = null) {
    this._lastHighlightedRoutes = highlightedRoutes;
    if (this.contextLost || !this.world) return;
    if (this.roadMesh) { this.roadMesh.dispose(); this.roadMesh = null; }
    this.roadMesh = createRoadRibbonMesh(this.gl, this.world.geopolitics.routes, highlightedRoutes, this.mobile);
  }

  refreshPolitical(selectedRealmId = null) {
    this._lastSelectedRealmId = selectedRealmId;
    if (!this.contextLost && this.world && this.texPack) {
      refreshPoliticalGPU(this.gl, this.texPack, this.world, selectedRealmId);
      // Rebuild road mesh discovery metadata when Fog of War updates
      this.refreshRoutes(this._lastHighlightedRoutes);
    }
  }

  refreshDiplomacy(selectedRealmId = null) {
    this._lastSelectedRealmId = selectedRealmId;
    if (!this.contextLost && this.world && this.texPack) {
      refreshDiplomacyLUT(this.gl, this.texPack, this.world.geopolitics, selectedRealmId);
    }
  }

  render(camera, state) {
    const gl = this.gl;
    if (this.contextLost || !this.world || !this.texPack) return;

    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const light = computeLighting(state.timeOfDay, style);
    const reliefScale = style.reliefScale * (state.reliefMultiplier ?? 1.0);
    const mapModeIdx = MODE_INDEX[state.mapMode] ?? 0;
    const blackout = this.world.blueprint.visitedOnly;
    const fogActive = blackout ? 2.0 : state.mapMode === 'fog' || !!state.fogOfWar ? 1.0 : 0.0;

    const windAngle = state.windAngle ?? 0.42;
    const windSpeed = (state.windSpeed ?? 1.0) * 0.016;
    const windDx = Math.cos(windAngle);
    const windDy = Math.sin(windAngle);
    const windX = windDx * state.elapsedSec * windSpeed;
    const windY = windDy * state.elapsedSec * windSpeed;

    if (blackout) gl.clearColor(0, 0, 0, 1);
    else gl.clearColor(light.fogColor[0], light.fogColor[1], light.fogColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. PASS 1: Atmospheric Sky & Starfield Backdrop
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skyProg.prog);
    const su = this.skyProg.uniforms;
    gl.uniform3fv(su.uSkyTop, light.skyTop);
    gl.uniform3fv(su.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(su.uNightFactor, light.nightFactor);
    gl.uniform1f(su.uPaperGrain, style.paperGrain);
    gl.uniform1f(su.uTime, state.elapsedSec);
    gl.bindVertexArray(this.emptyVao);
    if (!blackout) gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Bind World Data Textures + Precomputed Tileable Noise & Mipmapped Detail Atlases
    const tp = this.texPack;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tp.terrainTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tp.reliefTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tp.borderTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tp.idTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tp.realmLutTex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, this.brushTex);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tp.urbanTex);

    // 1b. PASS 1b: Seamless Infinite Horizon Ocean / Vellum / Silk Skirt (zero floating trapezoid!)
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skirtProg.prog);
    const sku = this.skirtProg.uniforms;
    gl.uniformMatrix4fv(sku.uViewProj, false, camera.viewProj);
    gl.uniform1i(sku.uNoiseTex, 5);
    gl.uniform1i(sku.uDetailTex, 6);
    gl.uniform3fv(sku.uCameraPos, camera.eye);
    gl.uniform3fv(sku.uSunDir, light.sunDir);
    gl.uniform3fv(sku.uSunColor, light.sunColor);
    gl.uniform3fv(sku.uAmbientColor, light.ambientColor);
    gl.uniform3fv(sku.uWaterTint, style.waterTint);
    gl.uniform3fv(sku.uFogColor, light.fogColor);
    gl.uniform3fv(sku.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(sku.uTime, state.elapsedSec);
    gl.uniform1f(sku.uNightFactor, light.nightFactor);
    gl.uniform1f(sku.uPaperGrain, style.paperGrain);
    gl.uniform1i(sku.uStyleMode, style.shaderMode);
    gl.bindVertexArray(this.skirtMesh.vao);
    if (!blackout) gl.drawElements(gl.TRIANGLES, this.skirtMesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // 2. PASS 2: Camera-Focused 3D Displaced Relief Terrain + Organic Cities + Voronoi Farmlands + fwidth() Borders
    gl.useProgram(this.terrainProg.prog);
    const tu = this.terrainProg.uniforms;

    gl.uniformMatrix4fv(tu.uViewProj, false, camera.viewProj);
    const season = seasonalPigments(state.solarTerm);
    gl.uniform4fv(tu.uSeason, season);
    const wash = state.groundWash;
    if (wash) {
      gl.activeTexture(gl.TEXTURE8);
      this.washTexture ??= gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.washTexture);
      if (wash !== this.wash) {
        this.wash = wash;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wash.canvas);
      }
      gl.uniform3f(tu.uSite, wash.x, wash.z, 1 / wash.span);
      gl.uniform1i(tu.uGroundWash, 8);
      gl.activeTexture(gl.TEXTURE0);
    } else {
      gl.uniform3f(tu.uSite, 0, 0, 0);
      gl.uniform1i(tu.uGroundWash, 0);
    }
    gl.uniform1i(tu.uTerrainTex, 0);
    gl.uniform1i(tu.uReliefTex, 1);
    gl.uniform1i(tu.uBorderTex, 2);
    gl.uniform1i(tu.uIdTex, 3);
    gl.uniform1i(tu.uRealmLutTex, 4);
    gl.uniform1i(tu.uNoiseTex, 5);
    gl.uniform1i(tu.uDetailTex, 6);
    gl.uniform1i(tu.uBrushTex, 9);
    gl.uniform1i(tu.uUrbanTex, 7);

    gl.uniform3fv(tu.uCameraPos, camera.eye);
    gl.uniform3fv(tu.uSunDir, light.sunDir);
    gl.uniform3fv(tu.uSunColor, light.sunColor);
    gl.uniform3fv(tu.uAmbientColor, light.ambientColor);
    gl.uniform1f(tu.uNightFactor, light.nightFactor);
    gl.uniform1f(tu.uGoldenFactor, light.goldenFactor);

    gl.uniform1f(tu.uTime, state.elapsedSec);
    gl.uniform1f(tu.uSeaLevel, this.world.terrain.seaLevel);
    gl.uniform1f(tu.uReliefScale, reliefScale);
    gl.uniform1f(tu.uTexelSize, 1.0 / tp.width);
    // Ground scale belongs to the terrain. A host may extend the camera
    // down to street level without delaying the regional detail pass.
    const surfaceZoom = clamp(Math.log(2.55 / camera.distance) / Math.log(2.55 / 0.13), 0, 1);
    gl.uniform1f(tu.uZoom, surfaceZoom);
    gl.uniform2f(tu.uFocusUv, clamp((camera.targetX + 1) * 0.5, 0.08, 0.92), clamp((camera.targetZ + 1) * 0.5, 0.08, 0.92));

    gl.uniform1i(tu.uStyleMode, style.shaderMode);
    gl.uniform1i(tu.uMapMode, mapModeIdx);
    gl.uniform3fv(tu.uWaterTint, style.waterTint);
    gl.uniform3fv(tu.uShallowTint, style.shallowTint);
    gl.uniform3fv(tu.uFogColor, light.fogColor);
    gl.uniform3fv(tu.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(tu.uBorderOpacity, style.borderOpacity);
    gl.uniform1f(tu.uFillOpacityHybrid, style.fillOpacityHybrid);
    gl.uniform1f(tu.uFillOpacityPolitical, style.fillOpacityPolitical);
    gl.uniform1f(tu.uContourStrength, style.contourStrength);
    gl.uniform1f(tu.uPaperGrain, style.paperGrain);
    gl.uniform1f(tu.uCoastalRipples, style.coastalRipples);
    gl.uniform1f(tu.uInkEdges, style.inkEdges);
    gl.uniform1f(tu.uCityLightBoost, style.cityLightBoost);

    const effCloudDensity = clamp(state.cloudDensity ?? 0.50, 0, 1);
    gl.uniform1f(tu.uCloudDensity, state.showClouds === false ? 0.0 : effCloudDensity);
    gl.uniform2f(tu.uWindOffset, windX, windY);
    gl.uniform1f(tu.uFogEnabled, fogActive);
    gl.uniform1f(tu.uShowBorders, state.showBorders === false ? 0.0 : 1.0);
    gl.uniform1f(tu.uHoveredProv, (state.hoveredProvinceIndex || 0) / 255.0);
    gl.uniform1f(tu.uSelectedProv, (state.selectedProvinceIndex || 0) / 255.0);
    gl.uniform1f(tu.uSelectedRealm, (state.selectedRealmIndex || 0) / 255.0);
    gl.uniform1i(tu.uShadowSteps, this.isSoftware ? 2 : 5);

    if (this.mobile) {
      gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, tp.surfaceTex);
      gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, tp.mineralTex);
      gl.uniform1i(tu.uSurfaceTex, 13);
      gl.uniform1i(tu.uMineralTex, 14);
      gl.activeTexture(gl.TEXTURE0);
    }
    drawRelief(gl, this.terrainMesh, camera, surfaceZoom, reliefScale);

    // 2b. PASS 2b: Depth-Tested 3D Terrain-Hugging Spline Roads, Passes & Sea Lanes (100% Mountain-Occluded!)
    if (state.showRoutes !== false && this.roadMesh) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2.0, -3.0);

      gl.useProgram(this.roadProg.prog);
      const ru = this.roadProg.uniforms;
      const ov = style.overlay;
      const roadCol = parseCssColorRgba(ov.roadColor, [0.92, 0.80, 0.56, 0.90]);
      const casingCol = parseCssColorRgba(ov.roadCasing ?? ov.labelStroke, [0.05, 0.07, 0.10, 0.92]);
      const seaCol = parseCssColorRgba(ov.seaLaneColor, [0.58, 0.80, 0.90, 0.65]);

      // In relief view the road pigment shares the sky colour. Keep
      // itineraries, maritime dashes and the political chart legible.
      if (style.shaderMode === 4 && mapModeIdx === 1) {
        roadCol[1] *= 1 - .19 * light.goldenFactor;
        roadCol[2] *= 1 - .33 * light.goldenFactor;
        for (let i = 0; i < 3; i++) {
          roadCol[i] = lerp(roadCol[i], [.32, .39, .46][i], light.nightFactor);
          casingCol[i] *= 1 - .46 * light.nightFactor;
        }
      }
      gl.uniformMatrix4fv(ru.uViewProj, false, camera.viewProj);
      gl.uniform1i(ru.uTerrainTex, 0);
      gl.uniform1i(ru.uGroundRoads, style.shaderMode === 4 && mapModeIdx === 1 ? 1 : 0);
      gl.uniform1i(ru.uDetailTex, 6);
      gl.uniform1i(ru.uFlow, this.flowTexture ? 1 : 0);
      gl.uniform1i(ru.uChannel, 7);
      if (wash?.streets) gl.uniform3f(ru.uSite, wash.x, wash.z, 1 / wash.span);
      else gl.uniform3f(ru.uSite, 0, 0, 0);
      gl.uniform1i(ru.uBorderTex, 2);
      gl.uniform1f(ru.uSeaLevel, this.world.terrain.seaLevel);
      gl.uniform1f(ru.uReliefScale, reliefScale);
      gl.uniform1f(ru.uRoadScale, clamp(camera.distance * 0.00142, state.roadMinWidth ?? 0.00050, 0.00265));
      gl.uniform1f(ru.uFogEnabled, fogActive);
      gl.uniform1f(ru.uZoom, surfaceZoom);
      gl.uniform1f(ru.uTime, state.elapsedSec);
      gl.uniform4fv(ru.uRoadColor, roadCol);
      gl.uniform4fv(ru.uRoadCasing, casingCol);
      gl.uniform4fv(ru.uSeaLaneColor, seaCol);
      gl.uniform4f(ru.uHighlightColor, 1.0, 0.88, 0.48, 1.0);
      gl.uniform3fv(ru.uFogColor, light.fogColor);
      gl.uniform3fv(ru.uCameraPos, camera.eye);

      drawRoutes(gl,this.roadMesh,camera,reliefScale);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // Depth-tested host geometry shares the terrain and cloud camera.
    if (!blackout && state.instances?.length) {
      this.ink ??= new InkInstances(gl);
      this.ink.draw(camera, state, season, light, windDx, windDy, reliefScale, this.world.terrain.seaLevel);
    }

    // Translucent atmospheric washes sit behind the cloud deck. Opaque
    // roofs, tree crowns and relief have already populated the depth buffer.
    if (!blackout && state.air?.length) {
      this.air ??= new InkInstances(gl, true);
      this.air.draw(camera, state, season, light, windDx, windDy);
    }

    // 3. PASS 3: Real-Time Volumetric Moving Clouds (Skyrim Dive-Through & Chinese Valley Cloud-Sea!)
    if ((!this.low || style.shaderMode !== 4 || mapModeIdx !== 1) && !blackout && state.showClouds !== false && (effCloudDensity > 0.02 || fogActive > 0.5)) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.cloudProg.prog);
      const cu = this.cloudProg.uniforms;

      gl.uniformMatrix4fv(cu.uViewProj, false, camera.viewProj);
      gl.uniform1i(cu.uTerrainTex, 0);
      gl.uniform1i(cu.uBorderTex, 2);
      gl.uniform1i(cu.uNoiseTex, 5);
      gl.uniform3fv(cu.uSunDir, light.sunDir);
      gl.uniform3fv(cu.uCloudColor, light.cloudColor);
      gl.uniform3fv(cu.uCloudShadowColor, light.cloudShadowColor);
      gl.uniform2f(cu.uCameraTargetXZ, camera.targetX, camera.targetZ);
      gl.uniform1f(cu.uZoomParting, clamp((camera.zoomNormalized - 0.25) / 0.65, 0, 1));
      gl.uniform1f(cu.uCloudDensity, effCloudDensity);
      gl.uniform1f(cu.uFogEnabled, fogActive);
      gl.uniform1f(cu.uSeaLevel, this.world.terrain.seaLevel);
      gl.uniform1f(cu.uReliefScale, reliefScale);
      gl.uniform1f(cu.uTime, state.elapsedSec);
      gl.uniform1i(cu.uStyleMode, style.shaderMode);

      gl.bindVertexArray(this.cloudMesh.vao);

      const isXianxia = style.shaderMode === 4;
      const lowerAlt = isXianxia ? (reliefScale * 0.34 + 0.025) : (reliefScale * 0.62 + 0.055);
      const upperAlt = isXianxia ? (reliefScale * 0.54 + 0.060) : (reliefScale * 0.90 + 0.12);

      gl.uniform1f(cu.uCloudAltitude, lowerAlt);
      gl.uniform1f(cu.uCloudOpacity, style.cloudOpacity * (this.isSoftware ? 0.85 : 0.65));
      gl.uniform1f(cu.uLayerScale, isXianxia ? 1.15 : 1.0);
      gl.uniform2f(cu.uWindOffset, windX, windY);
      gl.drawElements(gl.TRIANGLES, this.cloudMesh.indexCount, gl.UNSIGNED_INT, 0);

      if (!this.isSoftware && !this.mobile) {
        gl.uniform1f(cu.uCloudAltitude, upperAlt);
        gl.uniform1f(cu.uCloudOpacity, style.cloudOpacity * (isXianxia ? 0.42 : 0.55));
        gl.uniform1f(cu.uLayerScale, 0.78);
        gl.uniform2f(cu.uWindOffset, windX * 1.42 + 0.37, windY * 1.42 - 0.23);
        gl.drawElements(gl.TRIANGLES, this.cloudMesh.indexCount, gl.UNSIGNED_INT, 0);
      }
    }

    // 4. PASS 4: 3D Atmospheric Weather Particles (Snow, Embers, Storm, Mist, Sand)
    const weatherKey = state.weather ?? this.world.blueprint?.climate?.weather ?? 'clouds';
    const wCfg = WEATHER_CONFIG[weatherKey] || WEATHER_CONFIG.clouds;
    if (!blackout && state.showWeather !== false && wCfg.type > 0 && wCfg.opacity > 0.01) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.particleProg.prog);
      const pu = this.particleProg.uniforms;
      gl.uniformMatrix4fv(pu.uViewProj, false, camera.viewProj);
      gl.uniform1f(pu.uTime, state.elapsedSec * (0.6 + (state.windSpeed ?? 1.0) * 0.5));
      gl.uniform2f(pu.uWindDir, windDx, windDy);
      gl.uniform1f(pu.uParticleType, wCfg.type);
      gl.uniform1f(pu.uPointScale, 5.2 * this.dpr);
      gl.uniform3fv(pu.uParticleColor, wCfg.color);
      gl.uniform1f(pu.uParticleOpacity, wCfg.opacity * (style.paperGrain > 0.5 ? 0.55 : 1.0));
      gl.bindVertexArray(this.particleMesh.vao);
      gl.drawArrays(gl.POINTS, 0, this.particleMesh.count);
    }

    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    this.canvas.removeEventListener('webglcontextlost', this._handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._handleContextRestored, false);
    if (this.texPack) this.texPack.dispose();
    if (this.roadMesh) this.roadMesh.dispose();
    if (this.noiseTex) gl.deleteTexture(this.noiseTex);
    if (this.brushTex) gl.deleteTexture(this.brushTex);
    if (this.detailTex) gl.deleteTexture(this.detailTex);
    if (this.washTexture) gl.deleteTexture(this.washTexture);
    this.ink?.dispose();
    this.air?.dispose();
    this.terrainMesh.dispose();
    this.skirtMesh.dispose();
    this.cloudMesh.dispose();
    this.particleMesh.dispose();
    gl.deleteVertexArray(this.emptyVao);
    gl.deleteProgram(this.skyProg.prog);
    gl.deleteProgram(this.skirtProg.prog);
    gl.deleteProgram(this.terrainProg.prog);
    gl.deleteProgram(this.roadProg.prog);
    gl.deleteProgram(this.cloudProg.prog);
    gl.deleteProgram(this.particleProg.prog);
  }
}

// One immutable triangle mesh per batch, packed XYZ RGB. Instance rows
// contain world XYZ, scale, cos/sin yaw, brightness and a stable variation.
// Kinds are architecture (0), evergreen (1), deciduous (2), crop (3), soil (4).
// The host replaces rows only when visible placements change.
class InkInstances {
  constructor(gl, airborne = false) {
    this.gl = gl;
    this.airborne = airborne;
    this.program = airborne ? createProgram(gl, AIR_VS, AIR_FS) : createProgram(gl, INK_VS, INK_FS);
    this.models = new Map();
  }

  upload(mesh) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    function pair(index, size, divisor) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < 2; i++) {
        gl.enableVertexAttribArray(index + i);
        gl.vertexAttribPointer(index + i, size, gl.FLOAT, false, 8 * size, i * 4 * size);
        gl.vertexAttribDivisor(index + i, divisor);
      }
      return buffer;
    }
    const model = pair(0, 3, 0);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    const instances = pair(2, 4, 1);
    const record = { vao, model, instances, rows: null };
    this.models.set(mesh, record);
    return record;
  }

  draw(camera, state, season, light, dx, dy, reliefScale, seaLevel) {
    const gl = this.gl;
    const { prog, uniforms: u } = this.program;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.vp, false, camera.viewProj);
    if (!this.airborne) {
      gl.uniform1i(u.uTerrainTex, 0);
      gl.uniform1f(u.uSeaLevel, seaLevel);
      gl.uniform1f(u.uReliefScale, reliefScale);
    } else {
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.uniform4fv(u.season, season);
    gl.uniform1f(u.night, light.nightFactor);
    gl.uniform1f(u.time, state.elapsedSec);
    const strength = state.windSpeed ?? 1;
    gl.uniform2f(u.wind, -dx * strength, -dy * strength);
    const batches = this.airborne ? state.air : state.instances;
    for (const { mesh, rows, kind } of batches) {
      if (!rows.length) continue;
      if (this.airborne) {
        if (kind === airKinds.glow ? !light.nightFactor : !strength) continue;
        if (kind === airKinds.leaf && !season[0] && !season[2]) continue;
      }
      const batch = this.models.get(mesh) ?? this.upload(mesh);
      if (rows !== batch.rows) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances);
        gl.bufferData(gl.ARRAY_BUFFER, rows, gl.DYNAMIC_DRAW);
        batch.rows = rows;
      }
      gl.bindVertexArray(batch.vao);
      gl.uniform1i(u.kind, kind);
      if (kind === 5) {
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.length / 6, rows.length / 8);
      if (kind === 5) {
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }
    gl.bindVertexArray(null);
    if (this.airborne) {
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  dispose() {
    const gl = this.gl;
    for (const { vao, model, instances } of this.models.values()) {
      gl.deleteBuffer(model);
      gl.deleteBuffer(instances);
      gl.deleteVertexArray(vao);
    }
    gl.deleteProgram(this.program.prog);
  }
}



// ======== src/renderer/canvas-renderer.js ========


// Indexed by BIOMES. Cache the shaded terrain so camera motion only transforms a bitmap.
const canvasBiomes = [
  [15, 54, 80], [41, 111, 130], [178, 212, 219], [207, 183, 130],
  [101, 138, 108], [150, 162, 95], [80, 120, 78], [64, 101, 91],
  [150, 159, 138], [195, 154, 96], [49, 111, 76], [134, 128, 94],
  [136, 129, 121], [227, 233, 234], [92, 83, 80],
];

class CanvasMapRenderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.raster = document.createElement('canvas');
    this.isSoftware = true;
    this.dpr = 1;
  }

  resize(w, h, dpr) {
    this.dpr = dpr;
    this.ctx.canvas.width = Math.round(w * dpr);
    this.ctx.canvas.height = Math.round(h * dpr);
  }

  setWorld(world) {
    this.world = world;
    this.highlighted = new Set();
    this.cacheKey = null;
  }

  refreshPolitical() { this.cacheKey = null; }
  refreshDiplomacy() { this.cacheKey = null; }
  refreshRoutes(routes) { this.highlighted = new Set(routes); }
  dispose() { this.world = null; }

  paintTerrain(state, style, fog) {
    const { terrain: t, geopolitics: g, fogField, blueprint } = this.world;
    const { width: w, height: h, elevation: z } = t;
    this.raster.width = w;
    this.raster.height = h;
    const ctx = this.raster.getContext('2d');
    const pixels = ctx.createImageData(w, h);
    const paper = style.uiTheme === 'parchment';
    const borders = state.showBorders && state.mapMode !== 'terrain';
    const strength = state.mapMode === 'political' ? 0.62 : 0.23;
    const water = style.waterTint.map(c => c * 255);
    for (let i = 0; i < w * h; i++) {
      const land = t.landMask[i];
      const color = canvasBiomes[t.biome[i]];
      const realm = borders && g.realmMap[i];
      const tint = realm && g.realms[realm - 1]?.rgb;
      const edge = realm && (g.realmMap[i - 1] !== realm || g.realmMap[i - w] !== realm);
      const slope = (z[i - 1] ?? z[i]) + (z[i - w] ?? z[i]) - 2 * z[i];
      const shade = land ? clamp(1 + slope * 8 * state.reliefMultiplier, 0.55, 1.38)
        : 0.88 + 0.35 * Math.exp(-t.distToLand[i] / 8);
      const visibility = !fog ? 1 : blueprint.visitedOnly
        ? clamp((fogField[i] - 0.25) * 5, 0, 1) : 0.09 + 0.91 * fogField[i];
      for (let c = 0; c < 3; c++) {
        let v = land ? color[c] : water[c] * 0.78 + color[c] * 0.22;
        if (land && paper) v = v * 0.45 + (c === 2 ? 80 : 119);
        if (tint) v = edge ? 45 : v * (1 - strength) + tint[c] * strength;
        if (land && t.riverFlux[i] > 0.12) v = canvasBiomes[1][c];
        if (g.urbanCore[i] > 0.24) v = c === 0 ? 168 : 93;
        pixels.data[4*i + c] = v * shade * visibility;
      }
      pixels.data[4*i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }

  render(camera, state) {
    if (!this.world) return;
    const { ctx, dpr } = this;
    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const fog = state.mapMode === 'fog' || state.fogOfWar;
    const key = [style.id, state.mapMode, state.showBorders, state.reliefMultiplier, fog].join('/');
    if (this.cacheKey !== key) {
      this.paintTerrain(state, style, fog);
      this.cacheKey = key;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = fog ? '#000' : style.uiTheme === 'parchment' ? '#bcbba6' : '#102535';
    ctx.fillRect(0, 0, camera.width, camera.height);
    const origin = camera.projectWorldToScreen(-1, 0, -1);
    const east = camera.projectWorldToScreen(1, 0, -1);
    const south = camera.projectWorldToScreen(-1, 0, 1);
    const size = Math.hypot(east.x - origin.x, east.y - origin.y);
    ctx.transform(east.x-origin.x, east.y-origin.y, south.x-origin.x, south.y-origin.y, origin.x, origin.y);
    ctx.drawImage(this.raster, 0, 0, 1, 1);
    if (!state.showRoutes) return;
    const { terrain, fogField, geopolitics } = this.world;
    for (const route of geopolitics.routes) {
      if (fog && route.discovered === false) continue;
      ctx.beginPath();
      let moving = false;
      for (const { x, y } of route.points) {
        const i = Math.round(y * (terrain.height - 1)) * terrain.width + Math.round(x * (terrain.width - 1));
        if (fog && fogField[i] < 0.45) { moving = false; continue; }
        if (moving) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        moving = true;
      }
      ctx.strokeStyle = this.highlighted.has(route) ? '#ffd865'
        : route.kind === 'sea' ? style.overlay.seaLaneColor : style.overlay.roadColor;
      ctx.lineWidth = (route.tier === 2 ? 1 : 1.8) / size;
      ctx.setLineDash(route.kind === 'sea' ? [5 / size, 4 / size] : []);
      ctx.stroke();
    }
  }
}



// ======== src/renderer/structure.js ========

// A host supplies dimensions in its local units. Y is up, the entrance faces
// +Z. One unindexed buffer can be batched, exported or drawn without WebGL.
function buildStructure(spec = {}) {
  return assembleStructure(spec);
}

// Optional window ranges let hosts relight individual rooms without guessing
// from paint colours. Positions, including side screens, are in model space.
function buildStructureWithWindows(spec = {}) {
  const windows = [];
  const mesh = assembleStructure(spec, windows);
  return { mesh, windows };
}
function assembleStructure(spec, windows) {
  const num = (key, fallback, min, max, integer = false) => {
    const n = spec[key] === undefined ? fallback : spec[key];
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
      throw new RangeError('Invalid structure ' + key);
    return n;
  };
  const rng = createRng(num('seed', 1, 0, 0xffffffff, true));
  const w = num('width', 12, 0.01, 1e5),
    d = num('depth', 8, 0.01, 1e5),
    h = num('height', 5, 0.01, 1e5);
  const bays = num('bays', 3, 1, 9, true),
    levels = num('storeys', 1, 1, 4, true);
  const rise = num('pitch', 0.36, 0.06, 0.85),
    sweep = num('sweep', 0, 0, 0.4);
  const eaves = num('overhang', 0.12, 0, 0.4) * Math.min(d, w);
  const base = num('foundation', 0.09, 0, 1.5) * h;
  const near = num('detail', 1, 0, 1, true) === 1;
  const form = spec.roof === undefined ? 'hip' : spec.roof;
  const finish = spec.cover === undefined ? 'tile' : spec.cover;
  if (!['hip', 'gable'].includes(form) || !['thatch', 'tile', 'board'].includes(finish))
    throw new RangeError('Unknown roof or cover');
  const wood = num('frame', 0x773f28, 0, 0xffffff, true),
    plaster = num('wall', 0xe8cda0, 0, 0xffffff, true);
  const cover = num('surface', finish === 'thatch' ? 0xc29450 : 0x38545c, 0, 0xffffff, true);
  const trim = num('trim', 0xc89b59, 0, 0xffffff, true),
    screen = num('window', 0x584436, 0, 0xffffff, true);
  const wear = num('wear', 0.2, 0, 1);
  const finishRng = createRng(rng.seed ^ 0x96a71235);
  const data = [];
  function tri(a, b, c, col, k = 1) {
    const r = Math.min(1, ((col >> 16) * k) / 255),
      g = Math.min(1, (((col >> 8) & 255) * k) / 255),
      blue = Math.min(1, ((col & 255) * k) / 255);
    for (const p of [a, b, c]) data.push(p[0], p[1], p[2], r, g, blue);
  }
  function quad(a, b, c, d, col, k) {
    tri(a, b, c, col, k);
    tri(a, c, d, col, k);
  }
  // Closed timber members, including the soffits seen from the courtyard.
  function block(x, y, z, width, height, depth, col, gain = 1) {
    const l = x - width / 2,
      r = x + width / 2,
      f = z + depth / 2,
      b = z - depth / 2,
      t = y + height;
    const ring = [
        [l, y, f],
        [r, y, f],
        [r, y, b],
        [l, y, b],
      ],
      cap = ring.map(([a, , c]) => [a, t, c]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(ring[i], ring[j], cap[j], cap[i], col, gain * [1, 0.81, 0.74, 0.92][i]);
    }
    quad(cap[0], cap[1], cap[2], cap[3], col, gain * 1.04);
    quad(ring[3], ring[2], ring[1], ring[0], col, gain * 0.65);
  }
  function windowPanel(x, y, z, width, height, depth, nx, nz, brightness) {
    const first = data.length / 6;
    block(x, y, z, width, height, depth, screen, brightness);
    if (windows)
      windows.push({
        first,
        count: data.length / 6 - first,
        x,
        y: y + height / 2,
        z,
        nx,
        nz,
        width: nx ? depth : width,
        height,
      });
  }
  const thick = Math.min(h * 0.074, (w / bays) * 0.14, d * 0.1);
  function roof(y, width, depth, top) {
    const a = width / 2,
      b = depth / 2,
      peak = depth * rise;
    const ridge = form === 'hip' ? a - Math.min(b * 0.78, a * 0.72) : a;
    const straw = finish === 'thatch',
      tile = finish === 'tile';
    const strips = near ? Math.min(48, Math.max(14, Math.round((width / h) * 12))) : 6;
    const rings = near ? 6 : 2;
    const rim = Math.min(depth * 0.056, thick * (straw ? 1.7 : 0.95));
    // The four faces share hip lines. t is distance down the slope. A
    // fourth-power lift confines the flare to the ends of the eaves.
    function at(side, u, t, dy = 0) {
      const x = u * (ridge + (a - ridge) * t);
      const arc = 1 - t - (tile ? 0.54 : 0.14) * t * (1 - t);
      return [x, y + peak * (arc + sweep * t * u ** 4) + dy, side * b * t];
    }
    // Curl or lose the ends of small bundles while keeping adjacent edges
    // welded. A separate stream preserves the roof shape across repaints.
    const fringe = Array.from({ length: strips + 1 }, () => finishRng.range(0.21, 0.98) * wear);
    const below = ([x, p, z]) => [x, p - rim, z];
    for (const side of [-1, 1]) {
      for (let i = 0; i < strips; i++) {
        const l = (i * 2) / strips - 1,
          r = ((i + 1) * 2) / strips - 1;
        const tint = 1 + rng.range(-0.1, 0.07) * (1 + wear);
        const scuff = finishRng.range(0, 1) * wear;
        for (let j = 0; j < rings; j++) {
          const t = j / rings,
            v = (j + 1) / rings;
          const p = at(side, l, t),
            q = at(side, r, t),
            s = at(side, l, v),
            u = at(side, r, v);
          const band = (j % 2 ? 0.92 : 1) * (1 - 0.18 * scuff * finishRng.next());
          quad(p, q, u, s, cover, tint * (0.83 + 0.28 * t) * band);
          if (near && tile) {
            // Thin dark joint below each course. Offset above the slope.
            const gap = (v - t) * 0.085;
            quad(
              at(side, l, v - gap, rim * 0.052),
              at(side, r, v - gap, rim * 0.052),
              at(side, r, v, rim * 0.052),
              at(side, l, v, rim * 0.052),
              cover,
              0.56,
            );
          }
          if (near) {
            quad(below(p), below(q), below(u), below(s), wood, 0.62);
            if (tile) {
              // A raised seam and a narrow highlight alongside its shadow.
              const rib = (k, up) => at(side, l + 0.38 / strips, k, up);
              quad(p, rib(t, rim * 0.44), rib(v, rim * 0.44), s, cover, 1.3);
              quad(
                rib(t, rim * 0.44),
                at(side, l + 0.76 / strips, t),
                at(side, l + 0.76 / strips, v),
                rib(v, rim * 0.44),
                cover,
                0.71,
              );
            } else if (finish === 'board') {
              quad(p, at(side, l + 0.24 / strips, t), at(side, l + 0.24 / strips, v), s, cover, 0.59);
            } else if (straw) {
              const lip = rim * rng.range(0.24, 0.63);
              const edge = (u, k) => at(side, u, v + 0.028 + 0.039 * fringe[k], -lip * (1 + fringe[k]));
              quad(s, u, edge(r, i + 1), edge(l, i), cover, tint * 1.16);
              const tip = (l + r) / 2;
              tri(
                at(side, tip, t, rim * 0.09),
                edge(l, i),
                at(side, tip, v + 0.04, -lip),
                cover,
                tint * 0.81,
              );
            }
          }
        }
        const p = at(side, l, 1),
          q = at(side, r, 1);
        quad(p, q, below(q), below(p), straw ? cover : wood, straw ? tint * 0.73 : 0.77);
        if (near && !straw)
          quad(
            [p[0], p[1], p[2] + side * rim * 0.02],
            [q[0], q[1], q[2] + side * rim * 0.02],
            [q[0], q[1] - rim * 0.28, q[2] + side * rim * 0.02],
            [p[0], p[1] - rim * 0.28, p[2] + side * rim * 0.02],
            trim,
          );
      }
    }
    for (const sign of [-1, 1]) {
      if (form === 'gable') {
        // End wall fills the curved profile up to the verge.
        for (let j = 0; j < rings; j++) {
          const v = j / rings,
            t = (j + 1) / rings;
          const a = at(1, sign, v),
            b = at(-1, sign, v),
            c = at(-1, sign, t),
            f = at(1, sign, t);
          if (j === 0) tri(a, c, f, plaster, 0.84);
          else quad(a, b, c, f, plaster, 0.84);
        }
        const l = at(-1, sign, 1),
          r = at(1, sign, 1);
        quad(l, r, [r[0], y - rim, r[2]], [l[0], y - rim, l[2]], wood);
      } else {
        const steps = near ? 12 : 4;
        const end = (u, t) => {
          const p = at(1, sign, t);
          return [p[0], p[1] - peak * sweep * t * (1 - u ** 4), u * p[2]];
        };
        for (let i = 0; i < steps; i++) {
          const l = (2 * i) / steps - 1,
            r = (2 * (i + 1)) / steps - 1;
          for (let j = 0; j < rings; j++) {
            const t = j / rings,
              v = (j + 1) / rings;
            const p = end(l, t),
              q = end(r, t),
              a = end(r, v),
              b = end(l, v);
            if (j === 0) tri(p, a, b, cover, 0.8);
            else quad(p, q, a, b, cover, i % 2 ? 0.85 : 0.78);
          }
          const p = end(l, 1),
            q = end(r, 1);
          quad(p, q, below(q), below(p), wood, 0.76);
        }
      }
      if (near && tile)
        for (const side of [-1, 1])
          for (let j = 0; j < rings; j++) {
            const start = at(side, sign, j / rings),
              stop = at(side, sign, (j + 1) / rings);
            const rail = ([x, y, z], s) => [x + s * rim, y + rim * 0.72, z - side * sign * s * rim * 0.45];
            for (const s of [-1, 1])
              quad(start, stop, rail(stop, s), rail(start, s), cover, s === 1 ? 1.24 : 0.8);
            quad(rail(start, -1), rail(start, 1), rail(stop, 1), rail(stop, -1), trim, 0.88);
          }
    }
    block(0, y + peak - rim * 0.24, 0, ridge * 2 + rim * 2, rim * 1.4, rim * 1.75, straw ? wood : cover);
    if (near && tile && top) {
      block(0, y + peak + rim, 0, ridge * 2 + rim * 2, rim * 0.28, rim * 1.42, trim);
      if (sweep > 0.12)
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++)
            block(
              s * (ridge + rim * i * 0.53),
              y + peak + rim * (0.45 + i * 0.58),
              0,
              rim * 1.28,
              rim * 1.6,
              rim * 1.5,
              trim,
            );
    }
  }
  if (spec.roofOnly === true) {
    roof(0, w, d, true);
    return new Float32Array(data);
  }
  if (base > 0) {
    if (base > h * 0.25) {
      for (const z of [-0.42, 0.42])
        for (let i = 0; i <= bays; i++)
          block(w * 0.94 * (i / bays - 0.5), 0, d * z, thick * 1.24, base, thick * 1.24, wood);
    } else block(0, 0, 0, w * 1.03, base, d * 1.04, 0x897d68);
    block(0, base * 0.85, 0, w * 1.05, base * 0.15, d * 1.06, 0xb7aa8c);
  }
  for (let floor = 0; floor < levels; floor++) {
    const scale = 1 - floor * 0.105,
      W = w * scale,
      D = d * scale,
      H = h * (floor ? 0.84 : 1);
    const y = base + (floor ? 1 + (floor - 1) * 0.84 : 0) * h;
    const bay = W / bays,
      T = thick * scale,
      F = D * 0.39;
    block(0, y, 0, W, H, D * 0.78, plaster);
    // End frames and recessed side screens read from a street corner too.
    if (near)
      for (const side of [-1, 1]) {
        const x = side * W * 0.5;
        block(x, y + H * 0.84, 0, T, T * 1.6, D * 0.98, wood);
        windowPanel(x, y + H * 0.27, 0, T * 0.6, H * 0.47, D * 0.38, side, 0, 0.85);
        for (const s of [-1, 1]) {
          block(x, y, s * D * 0.34, T, H, T, wood);
          block(x + side * T * 0.32, y + H * 0.27, s * D * 0.18, T * 0.24, H * 0.47, T * 0.44, wood);
          block(x + side * T * 0.32, y + H * (0.49 + s * 0.235), 0, T * 0.38, T * 0.48, D * 0.43, wood);
        }
        block(x + side * T * 0.32, y + H * 0.27, 0, T * 0.34, H * 0.47, T * 0.32, wood);
      }
    for (const side of [-1, 1]) {
      for (let i = 0; i < bays; i++) {
        const x = (i + 0.5 - bays / 2) * bay;
        const door = floor === 0 && side === 1 && i === Math.floor(bays / 2);
        const start = door ? 0 : 0.26 * H,
          span = bay * (door ? 0.73 : 0.68),
          z = side * (F + T * 0.18);
        const value = rng.range(0.89, 1.04);
        if (door) {
          block(x, y, z, span, H * 0.78, T * 0.48, wood, value);
          // Broad vertical planks, narrow seams and two iron cross rails.
          if (near) {
            for (let k = 0; k < 6; k++) {
              const u = x + span * ((k + 0.5) / 6 - 0.5);
              // A thin finish on an already solid door only needs its front face.
              const at = (sign, t) => [u + sign * span * 0.0775, y + t * H, z + side * T * 0.29];
              quad(at(-1, 0), at(1, 0), at(1, 0.77), at(-1, 0.77), wood, finishRng.range(0.78, 1.18));
            }
            for (const t of [0.11, 0.54])
              block(x, y + t * H, z + side * T * 0.327, span, T * 0.32, T * 0.14, wood, 0.59);
          }
        } else windowPanel(x, y + start, z, span, H * 0.78 - start, T * 0.48, 0, side, value);
        if (near) {
          const front = z + side * T * 0.32;
          const bars = door ? 2 : 4;
          for (let k = 0; k <= bars; k++)
            block(
              x + span * (k / bars - 0.5),
              y + start,
              front,
              T * 0.23,
              H * 0.78 - start,
              T * 0.24,
              wood,
              0.74,
            );
          for (const k of [start, H * 0.62, H * 0.78])
            block(x, y + k, front, span + T * 0.6, T * 0.3, T * 0.28, wood, 0.81);
          if (door)
            for (const s of [-1, 1])
              block(
                x + s * T * 0.45,
                y + H * 0.36,
                front + side * T * 0.17,
                T * 0.3,
                T * 0.52,
                T * 0.25,
                trim,
              );
        }
      }
      const z = side * D * 0.477;
      block(0, y + H * 0.84, z, W + T, T * 1.6, T, wood);
      if (near) block(0, y + H * 0.876, z + side * T * 0.52, W + T, T * 0.27, T * 0.22, trim);
      for (let i = 0; i <= bays; i++) {
        const x = (i / bays - 0.5) * (W - T);
        block(x, y, z, T, H, T, wood, 1 - rng.next() * wear * 0.23);
        if (near) {
          block(x, y, z, T * 1.54, T * 1.32, T * 1.54, 0x897c69);
          block(x, y + H - T * 1.61, z, T * 2.15, T * 0.83, T * 2.15, wood);
          block(x, y + H - T * 0.92, z, T * 3.2, T * 0.93, T * 1.46, trim, 0.84);
          if (floor) block(x, y, z + side * T, T * 0.56, H * 0.36, T * 0.56, wood);
        }
      }
      if (floor) block(0, y + H * 0.31, z + side * T, W, T * 0.46, T * 0.65, wood);
    }
    // Water marks and joints at the foot of the wall. Low-cost angled
    // quads keep the perimeter irregular without increasing the footprint.
    if (near && floor === 0)
      for (const side of [-1, 1]) {
        const n = bays * 3;
        for (let j = 0; j < n; j++) {
          const a = W * (j / n - 0.5),
            b = W * ((j + 1) / n - 0.5),
            z = side * (F + T * 0.04);
          const patina = 0.81 - wear * finishRng.range(0.06, 0.27);
          const height = H * wear * finishRng.range(0.05, 0.21);
          if (height > 0)
            quad([a, y, z], [b, y, z], [b, y + height, z], [a, y + 0.62 * height, z], plaster, patina);
          if (base > 0 && base <= h * 0.25) {
            const x = W * 1.03 * ((j + 0.5) / n - 0.5);
            block(
              x,
              base * 0.03,
              side * D * 0.52,
              W / n,
              base * 0.76,
              T * 0.18,
              0x948677,
              finishRng.range(0.71, 1.12),
            );
          }
        }
      }
    const last = floor === levels - 1;
    if (near && last) {
      // Projecting rafters tie the columns into the eaves.
      for (let j = 0; j <= 2 * bays; j++)
        block(
          (j / bays - 1) * (W - T) * 0.5,
          y + H - T * 0.48,
          0,
          T * 0.44,
          T * 0.54,
          D + 1.86 * eaves,
          wood,
        );
    }
    if (last) roof(y + H, W + 2 * eaves, D + 2 * eaves, true);
    else {
      block(0, y + H - T, 0, W, T, D, wood);
      // Skirt roof stops at the next floor. Keep the centre clear.
      const ax = W / 2 + eaves,
        az = D / 2 + eaves;
      const corner = (s, t, k) => [
        s * (ax - eaves * k),
        y + H - T - eaves * 0.35 * (1 - k),
        t * (az - eaves * k),
      ];
      if (eaves > 0)
        for (const s of [-1, 1])
          for (const axis of [0, 1]) {
            const p = (j, k) => (axis ? corner(s, j, k) : corner(j, s, k));
            quad(p(-1, 0), p(1, 0), p(1, 1), p(-1, 1), cover);
          }
    }
  }
  return new Float32Array(data);
}

// Orthographic projection along a directional light. Store the highest
// occluder at each ground texel in model units. Reuse across camera moves.
function bakeHeightShadow(mesh, { size = 512, span = 32, dx = 0.74, dz = -0.48 } = {}) {
  if (!(mesh instanceof Float32Array) || mesh.length % 18 !== 0)
    throw new TypeError('Expected XYZ RGB triangles');
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 2048 ||
    !Number.isFinite(span) ||
    span <= 0 ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dz)
  )
    throw new RangeError('Invalid shadow projection');
  const heights = new Float32Array(size * size);
  const mid = (size - 1) / 2,
    scale = size / span;
  for (let i = 0; i < mesh.length; i += 18) {
    const ay = mesh[i + 1],
      by = mesh[i + 7],
      cy = mesh[i + 13];
    if (Math.max(ay, by, cy) <= 0) continue;
    const ax = (mesh[i] + ay * dx) * scale + mid,
      az = (mesh[i + 2] + ay * dz) * scale + mid;
    const bx = (mesh[i + 6] + by * dx) * scale + mid,
      bz = (mesh[i + 8] + by * dz) * scale + mid;
    const cx = (mesh[i + 12] + cy * dx) * scale + mid,
      cz = (mesh[i + 14] + cy * dz) * scale + mid;
    const ux = bx - ax,
      uz = bz - az,
      vx = cx - ax,
      vz = cz - az;
    const area = ux * vz - uz * vx;
    if (Math.abs(area) < 1e-8) continue;
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(az, bz, cz))),
      bottom = Math.min(size - 1, Math.floor(Math.max(az, bz, cz)));
    for (let z = top; z <= bottom; z++) {
      for (let x = left; x <= right; x++) {
        const s = ((x - ax) * vz - (z - az) * vx) / area,
          t = ((z - az) * ux - (x - ax) * uz) / area;
        if (s < 0 || t < 0 || s + t > 1) continue;
        const index = z * size + x;
        heights[index] = Math.max(heights[index], ay + (by - ay) * s + (cy - ay) * t);
      }
    }
  }
  return { size, span, dx, dz, heights };
}

// A compact light mask for a settlement. Each window can illuminate a half
// space along its outward normal. Free-standing lamps radiate in all directions.
function bakeLightField(lights, { size = 512, span = 32 } = {}) {
  if (!Number.isInteger(size) || size < 1 || size > 2048 || !Number.isFinite(span) || span <= 0)
    throw new RangeError('Invalid light field dimensions');
  const intensity = new Uint8Array(size * size);
  const scale = size / span,
    centre = (size - 1) / 2;
  for (const { x, z, radius, power = 1, nx = 0, nz = 0 } of lights) {
    if (![x, z, radius, power, nx, nz].every(Number.isFinite) || radius <= 0 || power < 0)
      throw new RangeError('Invalid lamp');
    const cx = centre + scale * x,
      cz = centre + scale * z,
      r = scale * radius;
    const direction = Math.hypot(nx, nz);
    const left = Math.max(0, Math.ceil(cx - r)),
      right = Math.min(size - 1, Math.floor(cx + r));
    const top = Math.max(0, Math.ceil(cz - r)),
      bottom = Math.min(size - 1, Math.floor(cz + r));
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        const u = (i - cx) / r,
          v = (j - cz) / r,
          d = u * u + v * v;
        if (d >= 1) continue;
        const cone = direction ? Math.min(1, Math.max(0, 0.32 + (4 * (nx * u + nz * v)) / direction)) : 1;
        const strength = (power * cone * (1 - d) ** 2) / (1 + 3 * d);
        const k = j * size + i;
        intensity[k] = Math.min(255, intensity[k] + Math.round(255 * strength));
      }
  }
  return { size, span, intensity };
}



// ======== src/renderer/assets.js ========
// ATLAS Illustrated Cartographic Asset Gallery (26+ Hand-Crafted Architectural, Rural, Maritime & Natural Vector Assets).
// Replaces sterile geometric circles with authentic medieval, historical, Chinese shanshui, and tactical illustrations!

function assetPalette(realmColor, overlay, styleMode, isChinese) {
  if (isChinese) {
    return {
      wall: '#ede2cb',
      wallShade: '#c6b698',
      roof: '#2d4547',
      roofAccent: '#b63426',
      roofLight: '#4e6f6e',
      wood: '#5e3d28',
      ink: '#1a201f',
      gold: '#d4a243',
      banner: realmColor || '#b63426',
      shadow: 'rgba(20, 18, 14, 0.34)',
      water: '#2b5e63',
    };
  }
  if (styleMode === 1) {
    // Illuminated Parchment — warm sepia ink & hand-tinted watercolor roofs
    return {
      wall: '#efe3c6',
      wallShade: '#ccb993',
      roof: '#8f3f2c',
      roofAccent: '#b04832',
      roofLight: '#b96548',
      wood: '#5c3c22',
      ink: '#24180d',
      gold: '#b88228',
      banner: realmColor || '#9e3828',
      shadow: 'rgba(38, 26, 12, 0.28)',
      water: '#4f6d69',
    };
  }
  if (styleMode === 3 || styleMode === 5) {
    // Obsidian War Room / Orbital Recon — crisp etched brass, slate & luminous beacons
    return {
      wall: '#263447',
      wallShade: '#16202e',
      roof: '#425975',
      roofAccent: overlay?.accentGold || '#d7a64a',
      roofLight: '#6883a3',
      wood: '#3a4c63',
      ink: '#080e16',
      gold: '#e7bd68',
      banner: realmColor || '#d7a64a',
      shadow: 'rgba(0, 0, 0, 0.56)',
      water: '#244d6e',
    };
  }
  // Skyrim / Political — realistic medieval stone, terracotta tiles, timber & slate
  return {
    wall: '#dcd3be',
    wallShade: '#a69a82',
    roof: '#9e4730',
    roofAccent: '#c45a3b',
    roofLight: '#c87152',
    wood: '#6b472b',
    ink: '#15120f',
    gold: '#e5bc69',
    banner: realmColor || '#c9463c',
    shadow: 'rgba(0, 0, 0, 0.46)',
    water: '#2a5f75',
  };
}

function drawVermilionSealChop(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const hs = size * 0.5;
  ctx.fillStyle = '#b93225';
  ctx.strokeStyle = '#7c1d14';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.roundRect(-hs, -hs, size, size, 1.8);
  ctx.fill();
  ctx.stroke();

  const ins = hs * 0.76;
  ctx.strokeStyle = 'rgba(248, 240, 222, 0.88)';
  ctx.lineWidth = 0.85;
  ctx.strokeRect(-ins, -ins, ins * 2, ins * 2);

  const g = ins * 0.60;
  ctx.beginPath();
  ctx.moveTo(0, -g);
  ctx.lineTo(0, g);
  ctx.moveTo(-g, -g * 0.36);
  ctx.lineTo(g, -g * 0.36);
  ctx.moveTo(-g * 0.72, g * 0.34);
  ctx.lineTo(g * 0.72, g * 0.34);
  ctx.moveTo(-g * 0.65, -g * 0.36);
  ctx.lineTo(-g * 0.65, g * 0.78);
  ctx.moveTo(g * 0.65, -g * 0.36);
  ctx.lineTo(g * 0.65, g * 0.78);
  ctx.stroke();
  ctx.restore();
}

// ======================== CHINESE SHANSHUI ARCHITECTURAL SILHOUETTES ========================
function drawChinesePalaceCapital(ctx, r, pal, elapsedSec) {
  // Imperial Forbidden Gatehouse (皇城) with sweeping double curved eaves & vermilion pillars!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.86, r * 1.65, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Stone terraced plinth
  ctx.fillStyle = pal.wall;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.0;
  ctx.fillRect(-r * 1.42, r * 0.32, r * 2.84, r * 0.50);
  ctx.strokeRect(-r * 1.42, r * 0.32, r * 2.84, r * 0.50);
  // Central arched palace gate
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.82, r * 0.30, Math.PI, 0);
  ctx.fill();

  // Vermilion hall walls
  ctx.fillStyle = pal.roofAccent;
  ctx.fillRect(-r * 1.05, -r * 0.20, r * 2.10, r * 0.54);
  ctx.strokeRect(-r * 1.05, -r * 0.20, r * 2.10, r * 0.54);

  // Lower sweeping curved eaves
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.moveTo(-r * 1.56, -r * 0.14);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.34, -r * 0.80, -r * 0.56);
  ctx.lineTo(r * 0.80, -r * 0.56);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.34, r * 1.56, -r * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Upper hall & imperial double-eave roof
  ctx.fillStyle = pal.roofAccent;
  ctx.fillRect(-r * 0.68, -r * 0.88, r * 1.36, r * 0.34);
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.moveTo(-r * 1.18, -r * 0.80);
  ctx.quadraticCurveTo(-r * 0.58, -r * 1.06, 0, -r * 1.42);
  ctx.quadraticCurveTo(r * 0.58, -r * 1.06, r * 1.18, -r * 0.80);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny waving imperial banner
  const wave = Math.sin(elapsedSec * 3.2) * r * 0.12;
  ctx.strokeStyle = pal.ink;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.42);
  ctx.lineTo(0, -r * 1.84);
  ctx.stroke();
  ctx.fillStyle = pal.banner;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.84);
  ctx.lineTo(r * 0.60, -r * 1.72 + wave);
  ctx.lineTo(0, -r * 1.54);
  ctx.closePath();
  ctx.fill();
}

function drawChinesePagoda(ctx, r, pal, isSanctuary) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.92, r * 1.15, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const tiers = 3;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const wHalf = r * (1.26 - frac * 0.34);
    const yBase = r * (0.76 - frac * 1.45);
    const hWall = r * 0.38;
    // Tier body
    ctx.fillStyle = t === 0 ? pal.wall : (isSanctuary ? pal.roofAccent : pal.wall);
    ctx.fillRect(-wHalf * 0.58, yBase - hWall, wHalf * 1.16, hWall);
    ctx.strokeRect(-wHalf * 0.58, yBase - hWall, wHalf * 1.16, hWall);
    // Upturned curved eave
    ctx.fillStyle = isSanctuary ? pal.roofAccent : pal.roof;
    ctx.beginPath();
    ctx.moveTo(-wHalf * 1.12, yBase - hWall + r * 0.04);
    ctx.quadraticCurveTo(-wHalf * 0.60, yBase - hWall - r * 0.14, -wHalf * 0.42, yBase - hWall - r * 0.32);
    ctx.lineTo(wHalf * 0.42, yBase - hWall - r * 0.32);
    ctx.quadraticCurveTo(wHalf * 0.60, yBase - hWall - r * 0.14, wHalf * 1.12, yBase - hWall + r * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Spire finial
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.12);
  ctx.lineTo(0, -r * 1.62);
  ctx.stroke();
}

function drawChineseCityGate(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.78, r * 1.38, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.wall;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;
  ctx.fillRect(-r * 1.18, r * 0.10, r * 2.36, r * 0.62);
  ctx.strokeRect(-r * 1.18, r * 0.10, r * 2.36, r * 0.62);
  // Gate arch
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.72, r * 0.28, Math.PI, 0);
  ctx.fill();
  // Gatehouse pavilion
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 0.74, -r * 0.44, r * 1.48, r * 0.56);
  ctx.strokeRect(-r * 0.74, -r * 0.44, r * 1.48, r * 0.56);
  // Sweeping tiled roof
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.24, -r * 0.36);
  ctx.quadraticCurveTo(-r * 0.58, -r * 0.66, 0, -r * 1.05);
  ctx.quadraticCurveTo(r * 0.58, -r * 0.66, r * 1.24, -r * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawChinesePortWharf(ctx, r, pal) {
  // Wooden pier pavilion + moored junk sail
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.72, r * 1.25, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  // Wharf deck
  ctx.fillStyle = pal.wood;
  ctx.fillRect(-r * 1.10, r * 0.32, r * 2.10, r * 0.24);
  // Small curved dock pavilion on left
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.92, -r * 0.24, r * 0.84, r * 0.56);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.18, -r * 0.18);
  ctx.quadraticCurveTo(-r * 0.50, -r * 0.48, -r * 0.50, -r * 0.68);
  ctx.quadraticCurveTo(-r * 0.50, -r * 0.48, r * 0.16, -r * 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Slatted junk sail on right
  ctx.fillStyle = '#f4ebd4';
  ctx.beginPath();
  ctx.moveTo(r * 0.40, -r * 0.92);
  ctx.lineTo(r * 1.04, -r * 0.66);
  ctx.lineTo(r * 0.94, r * 0.26);
  ctx.lineTo(r * 0.36, r * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawChineseCourtyard(ctx, r, pal, isTown) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.58, r * (isTown ? 1.15 : 0.88), r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  if (isTown) {
    // Paifang archway + side roof
    ctx.fillStyle = pal.wall;
    ctx.fillRect(-r * 0.95, -r * 0.12, r * 0.92, r * 0.66);
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(-r * 1.15, -r * 0.08);
    ctx.lineTo(-r * 0.48, -r * 0.58);
    ctx.lineTo(r * 0.18, -r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gate arch on right
    ctx.strokeStyle = pal.roofAccent;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(r * 0.28, r * 0.54);
    ctx.lineTo(r * 0.28, -r * 0.42);
    ctx.moveTo(r * 0.88, r * 0.54);
    ctx.lineTo(r * 0.88, -r * 0.42);
    ctx.moveTo(r * 0.10, -r * 0.34);
    ctx.lineTo(r * 1.06, -r * 0.34);
    ctx.stroke();
  } else {
    // Simple rural Chinese tiled house cluster
    ctx.fillStyle = pal.wall;
    ctx.fillRect(-r * 0.68, -r * 0.05, r * 1.36, r * 0.58);
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(-r * 0.94, 0);
    ctx.quadraticCurveTo(0, -r * 0.42, 0, -r * 0.68);
    ctx.quadraticCurveTo(0, -r * 0.42, r * 0.94, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

// ======================== WESTERN / SKYRIM / PARCHMENT ARCHITECTURAL SILHOUETTES ========================
function drawWesternCapitalCitadel(ctx, r, pal, elapsedSec) {
  // Multi-spired Gothic Imperial Keep + Flanking Turrets + Curtain Wall + Fluttering Heraldic Pennant!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.84, r * 1.68, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;

  // Flanking left & right castle towers
  for (const side of [-1, 1]) {
    const tx = side * r * 0.98;
    ctx.fillStyle = side < 0 ? pal.wall : pal.wallShade;
    ctx.fillRect(tx - r * 0.34, -r * 0.48, r * 0.68, r * 1.24);
    ctx.strokeRect(tx - r * 0.34, -r * 0.48, r * 0.68, r * 1.24);
    // Pointed turret roof
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(tx - r * 0.44, -r * 0.44);
    ctx.lineTo(tx, -r * 1.18);
    ctx.lineTo(tx + r * 0.44, -r * 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Central curtain wall & crenellations
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.86, r * 0.05, r * 1.72, r * 0.72);
  ctx.strokeRect(-r * 0.86, r * 0.05, r * 1.72, r * 0.72);

  // Tall Central Donjon / Cathedral Keep
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.48, -r * 0.95, r * 0.96, r * 1.72);
  ctx.strokeRect(-r * 0.48, -r * 0.95, r * 0.96, r * 1.72);

  // Steep Imperial Spire Roof
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.58, -r * 0.92);
  ctx.lineTo(0, -r * 1.76);
  ctx.lineTo(r * 0.58, -r * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Arched Stone Gatehouse Doorway
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.76, r * 0.28, Math.PI, 0);
  ctx.fill();

  // Fluttering Heraldic Pennant atop Keep
  const wave = Math.sin(elapsedSec * 3.4) * r * 0.14;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.76);
  ctx.lineTo(0, -r * 2.26);
  ctx.stroke();
  ctx.fillStyle = pal.banner;
  ctx.beginPath();
  ctx.moveTo(0, -r * 2.24);
  ctx.lineTo(r * 0.72, -r * 2.10 + wave);
  ctx.lineTo(0, -r * 1.92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternWalledCity(ctx, r, pal, seedHash = 0) {
  // Asymmetric Medieval Walled City Skyline (cathedral spire + varied timber gables + stone wall!)
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.44, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  const flip = (seedHash & 1) ? -1 : 1;

  // Back spire / belfry slightly off-center for organic silhouette!
  const sx = flip * r * 0.28;
  ctx.fillStyle = pal.wall;
  ctx.fillRect(sx - r * 0.26, -r * 0.84, r * 0.52, r * 1.44);
  ctx.strokeRect(sx - r * 0.26, -r * 0.84, r * 0.52, r * 1.44);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(sx - r * 0.34, -r * 0.82);
  ctx.lineTo(sx, -r * 1.46);
  ctx.lineTo(sx + r * 0.34, -r * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left & Right varied merchant townhouses
  const houses = [
    { x: -flip * r * 0.66, w: r * 0.76, h: r * 0.78, roofH: r * 0.50, col: pal.roofAccent },
    { x: flip * r * 0.78, w: r * 0.62, h: r * 0.64, roofH: r * 0.42, col: pal.roofLight },
    { x: -flip * r * 0.08, w: r * 0.68, h: r * 0.56, roofH: r * 0.38, col: pal.roof },
  ];
  for (const h of houses) {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(h.x - h.w * 0.5, r * 0.64 - h.h, h.w, h.h);
    ctx.strokeRect(h.x - h.w * 0.5, r * 0.64 - h.h, h.w, h.h);
    ctx.fillStyle = h.col;
    ctx.beginPath();
    ctx.moveTo(h.x - h.w * 0.62, r * 0.64 - h.h + r * 0.04);
    ctx.lineTo(h.x, r * 0.64 - h.h - h.roofH);
    ctx.lineTo(h.x + h.w * 0.62, r * 0.64 - h.h + r * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Low fortified stone curtain wall base
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 1.15, r * 0.36, r * 2.30, r * 0.34);
  ctx.strokeRect(-r * 1.15, r * 0.36, r * 2.30, r * 0.34);
  // Banner accent dot
  ctx.fillStyle = pal.banner;
  ctx.fillRect(sx - r * 0.14, -r * 0.56, r * 0.28, r * 0.22);
}

function drawWesternPortHarbor(ctx, r, pal, elapsedSec) {
  // Coastal Stone Lighthouse + Timber Wharf + Moored Sailing Vessel!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.40, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;

  // Tapered Stone Lighthouse Tower (left)
  ctx.fillStyle = pal.wall;
  ctx.beginPath();
  ctx.moveTo(-r * 0.92, r * 0.66);
  ctx.lineTo(-r * 0.78, -r * 0.92);
  ctx.lineTo(-r * 0.34, -r * 0.92);
  ctx.lineTo(-r * 0.20, r * 0.66);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Lantern room glow
  const glow = 0.75 + 0.25 * Math.sin(elapsedSec * 4.2);
  ctx.fillStyle = `rgba(255, 224, 130, ${glow})`;
  ctx.fillRect(-r * 0.74, -r * 1.16, r * 0.36, r * 0.26);
  // Conical cap
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.84, -r * 1.14);
  ctx.lineTo(-r * 0.56, -r * 1.48);
  ctx.lineTo(-r * 0.28, -r * 1.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Harbor warehouse & timber quay
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 0.16, r * 0.04, r * 0.74, r * 0.58);
  ctx.strokeRect(-r * 0.16, r * 0.04, r * 0.74, r * 0.58);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 0.24, r * 0.06);
  ctx.lineTo(r * 0.21, -r * 0.32);
  ctx.lineTo(r * 0.66, r * 0.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Moored Sailboat Hull & Billowing Sail (right)
  ctx.fillStyle = pal.wood;
  ctx.beginPath();
  ctx.moveTo(r * 0.44, r * 0.42);
  ctx.lineTo(r * 1.26, r * 0.42);
  ctx.lineTo(r * 1.08, r * 0.72);
  ctx.lineTo(r * 0.56, r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8f2e2';
  ctx.beginPath();
  ctx.moveTo(r * 0.82, -r * 0.66);
  ctx.quadraticCurveTo(r * 1.24, -r * 0.16, r * 1.14, r * 0.34);
  ctx.lineTo(r * 0.82, r * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternFortress(ctx, r, pal) {
  // Crenellated Stone Hill-Citadel & Corner Bastion Keep
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.76, r * 1.32, r * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;

  // Main notched battlement wall
  ctx.fillStyle = pal.wallShade;
  ctx.beginPath();
  ctx.moveTo(-r * 1.06, r * 0.70);
  ctx.lineTo(-r * 1.06, -r * 0.42);
  ctx.lineTo(-r * 0.72, -r * 0.42);
  ctx.lineTo(-r * 0.72, -r * 0.16);
  ctx.lineTo(-r * 0.36, -r * 0.16);
  ctx.lineTo(-r * 0.36, -r * 0.96);
  ctx.lineTo(r * 0.36, -r * 0.96);
  ctx.lineTo(r * 0.36, -r * 0.16);
  ctx.lineTo(r * 0.72, -r * 0.16);
  ctx.lineTo(r * 0.72, -r * 0.42);
  ctx.lineTo(r * 1.06, -r * 0.42);
  ctx.lineTo(r * 1.06, r * 0.70);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Battlement notches on central keep
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.36, -r * 0.96, r * 0.22, -r * 0.22);
  ctx.fillRect(-r * 0.11, -r * 0.96, r * 0.22, -r * 0.22);
  ctx.fillRect(r * 0.14, -r * 0.96, r * 0.22, -r * 0.22);

  // Portcullis arch
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.70, r * 0.30, Math.PI, 0);
  ctx.fill();

  // Heraldic shield on tower
  ctx.fillStyle = pal.banner;
  ctx.fillRect(-r * 0.18, -r * 0.64, r * 0.36, r * 0.34);
}

function drawWesternMarketTown(ctx, r, pal) {
  // Timber-framed Guildhall + Side Gable + Market Roofs
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.62, r * 1.18, r * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;

  // Main guildhall
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.88, -r * 0.24, r * 1.08, r * 0.82);
  ctx.strokeRect(-r * 0.88, -r * 0.24, r * 1.08, r * 0.82);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.02, -r * 0.20);
  ctx.lineTo(-r * 0.34, -r * 0.86);
  ctx.lineTo(r * 0.34, -r * 0.20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Second angled townhouse
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(r * 0.16, -r * 0.02, r * 0.74, r * 0.60);
  ctx.strokeRect(r * 0.16, -r * 0.02, r * 0.74, r * 0.60);
  ctx.fillStyle = pal.roofLight;
  ctx.beginPath();
  ctx.moveTo(r * 0.06, 0);
  ctx.lineTo(r * 0.53, -r * 0.54);
  ctx.lineTo(r * 1.00, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternVillageCottages(ctx, r, pal, isHamlet) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.52, r * (isHamlet ? 0.86 : 1.05), r * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.8;

  const drawCottage = (cx, cy, s, roofCol) => {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(cx - s * 0.52, cy - s * 0.45, s * 1.04, s * 0.72);
    ctx.strokeRect(cx - s * 0.52, cy - s * 0.45, s * 1.04, s * 0.72);
    ctx.fillStyle = roofCol;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.68, cy - s * 0.42);
    ctx.lineTo(cx, cy - s * 1.02);
    ctx.lineTo(cx + s * 0.68, cy - s * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  if (isHamlet) {
    drawCottage(-r * 0.12, r * 0.24, r * 0.92, pal.wood);
  } else {
    drawCottage(-r * 0.42, r * 0.22, r * 0.86, pal.roof);
    drawCottage(r * 0.44, r * 0.30, r * 0.72, pal.wood);
  }
}

function drawWindmillAsset(ctx, r, pal, elapsedSec) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.70, r * 0.88, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;

  // Tapered mill tower
  ctx.fillStyle = pal.wall;
  ctx.beginPath();
  ctx.moveTo(-r * 0.52, r * 0.68);
  ctx.lineTo(-r * 0.34, -r * 0.56);
  ctx.lineTo(r * 0.34, -r * 0.56);
  ctx.lineTo(r * 0.52, r * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Cap
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.arc(0, -r * 0.54, r * 0.36, Math.PI, 0);
  ctx.fill();
  ctx.stroke();

  // Slowly rotating 4-blade timber lattice sails!
  ctx.save();
  ctx.translate(0, -r * 0.48);
  ctx.rotate(elapsedSec * 0.65);
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.15;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r * 1.12);
    ctx.stroke();
    ctx.fillStyle = 'rgba(246, 236, 212, 0.88)';
    ctx.fillRect(0, -r * 1.06, r * 0.28, r * 0.74);
    ctx.strokeRect(0, -r * 1.06, r * 0.28, r * 0.74);
  }
  ctx.restore();
}

function drawAbbeySanctuary(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.18, r * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;

  // Nave & cloister wing
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.92, -r * 0.05, r * 1.84, r * 0.74);
  ctx.strokeRect(-r * 0.92, -r * 0.05, r * 1.84, r * 0.74);
  // Central Bell-Tower & Spire
  ctx.fillRect(-r * 0.34, -r * 0.88, r * 0.68, r * 1.56);
  ctx.strokeRect(-r * 0.34, -r * 0.88, r * 0.68, r * 1.56);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 0.42, -r * 0.86);
  ctx.lineTo(0, -r * 1.62);
  ctx.lineTo(r * 0.42, -r * 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Rose window / gold cross finial
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.arc(0, -r * 0.38, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawWatchtowerAsset(ctx, r, pal, elapsedSec) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.72, r * 0.78, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  ctx.fillStyle = pal.wallShade;
  ctx.beginPath();
  ctx.moveTo(-r * 0.48, r * 0.70);
  ctx.lineTo(-r * 0.36, -r * 0.88);
  ctx.lineTo(r * 0.36, -r * 0.88);
  ctx.lineTo(r * 0.48, r * 0.70);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Crenelated crown
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.46, -r * 1.06, r * 0.92, r * 0.24);
  ctx.strokeRect(-r * 0.46, -r * 1.06, r * 0.92, r * 0.24);
  // Flickering amber signal brazier
  const fl = 0.8 + 0.2 * Math.sin(elapsedSec * 7.5);
  ctx.fillStyle = `rgba(255, 166, 48, ${fl})`;
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, -r * 1.06);
  ctx.quadraticCurveTo(0, -r * (1.58 * fl), r * 0.22, -r * 1.06);
  ctx.closePath();
  ctx.fill();
}

function drawMineAsset(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.64, r * 0.96, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  // Rock hillside mound + dark arched shaft
  ctx.fillStyle = '#5a554e';
  ctx.beginPath();
  ctx.arc(0, r * 0.56, r * 0.92, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#151210';
  ctx.beginPath();
  ctx.arc(0, r * 0.56, r * 0.48, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  // Timber pithead framing beams
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-r * 0.54, r * 0.56);
  ctx.lineTo(-r * 0.46, -r * 0.14);
  ctx.lineTo(r * 0.46, -r * 0.14);
  ctx.lineTo(r * 0.54, r * 0.56);
  ctx.stroke();
  // Gold ore glint
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.arc(r * 0.48, r * 0.34, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawCrossroadsInn(ctx, r, pal) {
  // Coaching Inn / Waystation with steep roof, chimney & hanging sign
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.56, r * 0.95, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.64, -r * 0.12, r * 1.18, r * 0.66);
  ctx.strokeRect(-r * 0.64, -r * 0.12, r * 1.18, r * 0.66);
  // Warm amber tavern window
  ctx.fillStyle = '#ffcf70';
  ctx.fillRect(-r * 0.36, r * 0.10, r * 0.32, r * 0.24);
  // Roof
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.80, -r * 0.08);
  ctx.lineTo(-r * 0.05, -r * 0.68);
  ctx.lineTo(r * 0.70, -r * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hanging signpost on right
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(r * 0.54, -r * 0.04);
  ctx.lineTo(r * 0.96, -r * 0.04);
  ctx.stroke();
  ctx.fillStyle = pal.gold;
  ctx.fillRect(r * 0.68, -r * 0.02, r * 0.26, r * 0.24);
}

function drawRuinsAsset(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.62, r * 0.95, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.wallShade;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  // Two weathered broken columns + cracked architrave
  ctx.fillRect(-r * 0.72, -r * 0.68, r * 0.32, r * 1.24);
  ctx.strokeRect(-r * 0.72, -r * 0.68, r * 0.32, r * 1.24);
  ctx.fillRect(r * 0.28, -r * 0.34, r * 0.32, r * 0.90);
  ctx.strokeRect(r * 0.28, -r * 0.34, r * 0.32, r * 0.90);
  // Tilted broken lintel
  ctx.beginPath();
  ctx.moveTo(-r * 0.84, -r * 0.68);
  ctx.lineTo(r * 0.10, -r * 0.54);
  ctx.lineTo(r * 0.06, -r * 0.32);
  ctx.lineTo(-r * 0.84, -r * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// ======================== PUBLIC SETTLEMENT ASSET DISPATCHER ========================
function drawIllustratedSettlementAsset(ctx, sx, sy, s, realmColor, overlay, scale, isSelected, isHovered, elapsedSec, styleMode = 0, isChineseScroll = false, miniature = false) {
  ctx.save();
  ctx.translate(sx, sy);

  const pal = assetPalette(realmColor, overlay, styleMode, isChineseScroll);
  const kind = s.kind || 'city';
  const seedHash = ((s.px || 0) * 31 + (s.py || 0) * 17) | 0;

  // Compact base scale — miniature mode renders legible delicate small towns, mills & villages even from Orbital zoom!
  const baseR = miniature
    ? (kind === 'town' || kind === 'abbey' || kind === 'inn' ? 4.6 : 3.6)
    : (kind === 'capital' ? 7.8
      : kind === 'city' || kind === 'port' || kind === 'fortress' || kind === 'citadel' ? 6.6
        : kind === 'sanctuary' || kind === 'abbey' ? 6.2
          : kind === 'town' ? 5.2
            : 4.5);
  const r = baseR * scale;

  // Pulsing golden ring for AllSim Player Current Location ("YOU ARE HERE")
  if (s.isPlayerHere && !miniature) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.6);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.85 + pulse * 1.05), 0, Math.PI * 2);
    ctx.strokeStyle = overlay.accentGold;
    ctx.globalAlpha = 0.78 * (1 - pulse * 0.52);
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Selection / hover luminous ring
  if ((isSelected || isHovered) && !miniature) {
    ctx.beginPath();
    ctx.ellipse(0, r * 0.35, r * 1.85, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(229, 188, 105, 0.22)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? overlay.accentGold : '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  if (s.discovery === 'known') {
    ctx.globalAlpha *= 0.78;
  }

  if (isChineseScroll) {
    if (kind === 'capital') {
      drawChinesePalaceCapital(ctx, r, pal, elapsedSec);
      if (!miniature) drawVermilionSealChop(ctx, r * 1.48, -r * 0.92, r * 0.95);
    } else if (kind === 'sanctuary' || kind === 'abbey') {
      drawChinesePagoda(ctx, r * 1.02, pal, true);
    } else if (kind === 'fortress' || kind === 'citadel') {
      drawChineseCityGate(ctx, r * 0.95, pal);
    } else if (kind === 'port') {
      drawChinesePortWharf(ctx, r, pal);
    } else if (kind === 'city') {
      drawChineseCityGate(ctx, r, pal);
    } else if (kind === 'watchtower') {
      drawWatchtowerAsset(ctx, r, pal, elapsedSec);
    } else if (kind === 'mine') {
      drawMineAsset(ctx, r, pal);
    } else if (kind === 'ruin') {
      drawRuinsAsset(ctx, r, pal);
    } else if (kind === 'mill') {
      drawWindmillAsset(ctx, r, pal, elapsedSec);
    } else {
      drawChineseCourtyard(ctx, r, pal, kind === 'town' || kind === 'inn');
    }
    ctx.restore();
    return;
  }

  // Western / Skyrim / Parchment / War Room Architectural Silhouettes
  if (kind === 'capital') {
    drawWesternCapitalCitadel(ctx, r, pal, elapsedSec);
  } else if (kind === 'city') {
    drawWesternWalledCity(ctx, r, pal, seedHash);
  } else if (kind === 'port') {
    drawWesternPortHarbor(ctx, r, pal, elapsedSec);
  } else if (kind === 'fortress' || kind === 'citadel') {
    drawWesternFortress(ctx, r, pal);
  } else if (kind === 'sanctuary' || kind === 'abbey') {
    drawAbbeySanctuary(ctx, r, pal);
  } else if (kind === 'town') {
    drawWesternMarketTown(ctx, r, pal);
  } else if (kind === 'mill') {
    drawWindmillAsset(ctx, r, pal, elapsedSec);
  } else if (kind === 'watchtower') {
    drawWatchtowerAsset(ctx, r, pal, elapsedSec);
  } else if (kind === 'mine') {
    drawMineAsset(ctx, r, pal);
  } else if (kind === 'inn') {
    drawCrossroadsInn(ctx, r, pal);
  } else if (kind === 'ruin') {
    drawRuinsAsset(ctx, r, pal);
  } else {
    drawWesternVillageCottages(ctx, r, pal, kind === 'hamlet');
  }

  ctx.restore();
}

// ======================== ILLUSTRATED LANDSCAPE & WORLD ASSETS GALLERY ========================

// Hand-drawn illustrated forest tree cluster (Pine, Oak, Palm, Ink-Brush Pine, Bamboo)!
function drawIllustratedTreeCluster(ctx, sx, sy, species, scale, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;

  const isPaper = styleMode === 1;
  const isChinese = styleMode === 4;
  const isDark = styleMode === 3 || styleMode === 5;

  const r = 4.9 * scale;
  if (isChinese) {
    // Classical Song-dynasty sumi-e ink pine / bamboo brush strokes (松竹)
    ctx.strokeStyle = '#182b26';
    ctx.fillStyle = species === 'bamboo' ? '#2b5944' : '#1b3b34';
    ctx.lineWidth = 0.85;
    if (species === 'bamboo') {
      for (const ox of [-r * 0.45, 0, r * 0.45]) {
        ctx.beginPath();
        ctx.moveTo(ox, r * 0.5);
        ctx.lineTo(ox + r * 0.1, -r * 1.0);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(ox + r * 0.22, -r * 0.55, r * 0.34, r * 0.12, -0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Layered ink scholar pine crown
      ctx.beginPath();
      ctx.moveTo(0, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.12, 0, 0, -r * 0.65);
      ctx.stroke();
      for (const [ox, oy, rx, ry] of [[0, -r * 0.68, r * 0.82, r * 0.28], [-r * 0.38, -r * 0.24, r * 0.58, r * 0.22], [r * 0.36, -r * 0.36, r * 0.56, r * 0.22]]) {
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  // Soft ground shadow so illustrated groves pop cleanly over green forest terrain!
  ctx.fillStyle = isPaper ? 'rgba(40, 28, 12, 0.20)' : 'rgba(6, 12, 6, 0.32)';
  ctx.beginPath();
  ctx.ellipse(r * 0.12, r * 0.38, r * 1.15, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  if (species === 'pine') {
    // Layered Nordic / Alpine Pine Trio
    const pineCol = isPaper ? '#3a4a2c' : isDark ? '#1e3c3a' : '#183820';
    const pineHi = isPaper ? '#5c6f46' : isDark ? '#326460' : '#3d7444';
    const inkCol = isPaper ? 'rgba(38, 28, 16, 0.72)' : 'rgba(8, 14, 9, 0.78)';
    const trees = [[-r * 0.52, r * 0.14, 0.76], [r * 0.48, r * 0.18, 0.72], [0, 0, 1.0]];
    for (const [ox, oy, s] of trees) {
      const tr = r * s;
      ctx.fillStyle = pineCol;
      ctx.strokeStyle = inkCol;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(ox, oy - tr * 1.42);
      ctx.lineTo(ox + tr * 0.62, oy + tr * 0.35);
      ctx.lineTo(ox - tr * 0.62, oy + tr * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pineHi;
      ctx.beginPath();
      ctx.moveTo(ox, oy - tr * 1.42);
      ctx.lineTo(ox - tr * 0.52, oy + tr * 0.30);
      ctx.lineTo(ox, oy + tr * 0.12);
      ctx.closePath();
      ctx.fill();
    }
  } else if (species === 'palm') {
    // Tropical Palm Frond Cluster
    ctx.strokeStyle = isPaper ? '#4d3922' : '#4a3520';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.52);
    ctx.quadraticCurveTo(r * 0.20, -r * 0.10, r * 0.08, -r * 0.72);
    ctx.stroke();
    ctx.strokeStyle = isPaper ? '#3f572a' : '#3d7d38';
    ctx.lineWidth = 1.15;
    for (const a of [-2.4, -1.6, -0.8, -0.1, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.08, -r * 0.72);
      ctx.quadraticCurveTo(r * 0.08 + Math.cos(a) * r * 0.55, -r * 0.72 + Math.sin(a) * r * 0.45 - r * 0.15, r * 0.08 + Math.cos(a) * r * 0.92, -r * 0.72 + Math.sin(a) * r * 0.65);
      ctx.stroke();
    }
  } else {
    // Broadleaf Temperate Oak / Woodland Grove (rounded sunlit canopies + dark shaded under-boughs)
    const canopyDark = isPaper ? '#44522f' : isDark ? '#1c3932' : '#1b3a1c';
    const canopyLight = isPaper ? '#707d4c' : isDark ? '#346355' : '#4f823c';
    const inkCol = isPaper ? 'rgba(42, 30, 14, 0.70)' : 'rgba(9, 16, 8, 0.72)';
    const trunks = [[-r * 0.44, r * 0.18, 0.78], [r * 0.44, r * 0.22, 0.74], [0, 0, 0.96]];
    for (const [ox, oy, s] of trunks) {
      const tr = r * s;
      ctx.strokeStyle = '#3d2a19';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ox, oy + tr * 0.48);
      ctx.lineTo(ox, oy - tr * 0.06);
      ctx.stroke();

      ctx.fillStyle = canopyDark;
      ctx.strokeStyle = inkCol;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.arc(ox, oy - tr * 0.36, tr * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = canopyLight;
      ctx.beginPath();
      ctx.arc(ox - tr * 0.18, oy - tr * 0.52, tr * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Detailed Illustrated Sailing Ship / Chinese Junk with Animated Trailing V-Wake!
function drawIllustratedShip(ctx, sx, sy, angle, scale, isChineseScroll, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;

  const isPaper = styleMode === 1;
  // Subtle V-shaped sea wake aligned behind vessel travel direction
  ctx.save();
  ctx.rotate(angle);
  ctx.strokeStyle = isPaper || isChineseScroll ? 'rgba(65, 95, 95, 0.45)' : 'rgba(215, 240, 255, 0.48)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-4 * scale, 0);
  ctx.lineTo(-14 * scale, -4.4 * scale);
  ctx.moveTo(-4 * scale, 0);
  ctx.lineTo(-14 * scale, 4.4 * scale);
  ctx.stroke();
  ctx.restore();

  // Upright miniature vessel silhouette (facing right or left along travel direction!)
  const dir = Math.cos(angle) >= 0 ? 1 : -1;
  ctx.scale(dir * scale, scale);
  ctx.strokeStyle = isPaper || isChineseScroll ? '#231c15' : '#121820';
  ctx.lineWidth = 0.9;

  // Hull
  ctx.fillStyle = isChineseScroll ? '#5a3a22' : '#6c4428';
  ctx.beginPath();
  ctx.moveTo(-6.2, 1.0);
  ctx.lineTo(6.6, 0.5);
  ctx.lineTo(4.6, 3.6);
  ctx.lineTo(-4.8, 3.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isChineseScroll) {
    // Traditional slatted Chinese Junk sail
    ctx.fillStyle = '#f6eed7';
    ctx.beginPath();
    ctx.moveTo(-1.0, -7.8);
    ctx.lineTo(4.2, -5.6);
    ctx.lineTo(3.4, 0.6);
    ctx.lineTo(-1.4, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40, 32, 24, 0.45)';
    ctx.lineWidth = 0.6;
    for (const ry of [-4.6, -2.8, -1.0]) {
      ctx.beginPath();
      ctx.moveTo(-1.2, ry);
      ctx.lineTo(3.8, ry);
      ctx.stroke();
    }
  } else {
    // Twin-mast medieval carrack / billowing square sails
    ctx.fillStyle = isPaper ? '#f7efda' : '#eef5fb';
    ctx.beginPath();
    ctx.moveTo(0.2, -8.2);
    ctx.quadraticCurveTo(4.4, -4.0, 3.2, 0.6);
    ctx.lineTo(-0.4, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-3.2, -5.8);
    ctx.quadraticCurveTo(-0.4, -3.2, -1.2, 0.6);
    ctx.lineTo(-3.6, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Red masthead pennant
    ctx.fillStyle = '#c83e32';
    ctx.beginPath();
    ctx.moveTo(0.2, -8.2);
    ctx.lineTo(3.6, -7.4);
    ctx.lineTo(0.2, -6.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Illustrated Ancient Standing Stones / Wild Highland Monoliths (zero lore, pure natural archaeology!)
function drawStandingStones(ctx, sx, sy, scale, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 4.2 * scale;
  ctx.fillStyle = styleMode === 1 ? '#7d725d' : styleMode === 4 ? '#4d5b58' : '#7b828a';
  ctx.strokeStyle = 'rgba(18, 18, 18, 0.72)';
  ctx.lineWidth = 0.85;
  const stones = [
    [-r * 0.68, r * 0.20, r * 0.34, r * 0.82, -0.14],
    [0, 0, r * 0.42, r * 1.18, 0.05],
    [r * 0.64, r * 0.24, r * 0.32, r * 0.74, 0.18],
  ];
  for (const [x, y, w, h, rot] of stones) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, h * 0.35);
    ctx.lineTo(-w * 0.36, -h * 0.65);
    ctx.lineTo(w * 0.15, -h * 0.72);
    ctx.lineTo(w * 0.5, h * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// Animated River Waterfall Mist Cascade (where rivers plunge down cliffs!)
function drawWaterfallMist(ctx, sx, sy, scale, elapsedSec, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 4.0 * scale;
  ctx.strokeStyle = 'rgba(225, 246, 255, 0.82)';
  ctx.lineWidth = 1.2;
  const shimmer = (elapsedSec * 14) % 4;
  for (const ox of [-r * 0.38, 0, r * 0.38]) {
    ctx.beginPath();
    ctx.moveTo(ox, -r * 0.7);
    ctx.lineTo(ox, r * 0.4 + shimmer * 0.18);
    ctx.stroke();
  }
  const puff = 0.85 + 0.15 * Math.sin(elapsedSec * 4.5);
  ctx.fillStyle = 'rgba(240, 250, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.55, r * 0.95 * puff, r * 0.34 * puff, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Antique Engraved Cartographic Sea Compass / Song-Dynasty Sea Wave Scroll (Parchment & Chinese Scroll ocean!)
function drawCartographicSeaOrnament(ctx, sx, sy, scale, isChineseScroll, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 16 * scale;
  ctx.strokeStyle = isChineseScroll ? 'rgba(34, 68, 70, 0.46)' : 'rgba(62, 46, 28, 0.36)';
  ctx.lineWidth = 0.95;

  if (isChineseScroll) {
    // Classical Song-dynasty 3-row overlapping concentric fan-wave motif (传统海水纹)
    const rows = [
      { y: -r * 0.18, xs: [-r * 0.46, r * 0.46] },
      { y: r * 0.08, xs: [-r * 0.92, 0, r * 0.92] },
      { y: r * 0.34, xs: [-r * 0.46, r * 0.46] },
    ];
    for (const row of rows) {
      for (const cx of row.xs) {
        for (const frac of [0.46, 0.31, 0.16]) {
          ctx.beginPath();
          ctx.arc(cx, row.y, r * frac, Math.PI * 1.08, Math.PI * 1.92, false);
          ctx.stroke();
        }
      }
    }
  } else {
    // Delicate antique engraved 8-point mariner's rhumb compass rose
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? r * 1.12 : r * 0.74;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
  }
  ctx.restore();
}



// ======== src/renderer/overlay-2d.js ========
// High-DPI 2D Cartographic Vector & Typography Overlay synchronized frame-by-frame with 3D Camera!
// Renders curved Empire names, LOD-culled settlement emblems, 3D terrain-hugging roads & sea lanes,
// moving trade caravans, diplomatic relation arcs, route planner highlights, and AllSim player beacon.



function formatTravelTime(minutes) {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = minutes / 60;
  if (h < 24) return `${h >= 10 ? Math.round(h) : h.toFixed(1)} h`;
  const d = h / 24;
  return `${d >= 10 ? Math.round(d) : d.toFixed(1)} d`;
}

function drawCurvedEmpireLabel(ctx, text, pts, styleOverlay, fontSize, alpha, isSelected, isChineseScroll = false) {
  if (!text || pts.length < 2 || alpha <= 0.03) return;
  const upper = text.toUpperCase();

  // Compute total screen arc length along projected points
  const segLen = [0];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLen.push(totalLen);
  }
  if (totalLen < 28) return;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = `700 ${Math.round(fontSize)}px ${styleOverlay.empireFont.includes('Barlow') ? '"Barlow Condensed", sans-serif' : '"Cinzel", Georgia, serif'}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Measure tracked text width
  const chars = [...upper];
  const tracking = clamp(fontSize * 0.16, 1.5, 5.5);
  const widths = chars.map((ch) => ctx.measureText(ch).width + tracking);
  const textSpan = widths.reduce((a, b) => a + b, 0);

  // Shrink slightly if wider than empire axis
  const fitScale = textSpan > totalLen * 1.12 ? (totalLen * 1.12) / textSpan : 1.0;
  const effSize = Math.max(9, fontSize * fitScale);
  ctx.font = `700 ${Math.round(effSize)}px ${styleOverlay.empireFont.includes('Barlow') ? '"Barlow Condensed", sans-serif' : '"Cinzel", Georgia, serif'}`;

  const scaledWidths = chars.map((ch) => ctx.measureText(ch).width + tracking * fitScale);
  const scaledTotal = scaledWidths.reduce((a, b) => a + b, 0);
  let cursor = (totalLen - scaledTotal) * 0.5;

  const sampleAt = (dist) => {
    const d = clamp(dist, 0, totalLen);
    let idx = 0;
    while (idx < segLen.length - 2 && segLen[idx + 1] < d) idx++;
    const span = Math.max(1e-4, segLen[idx + 1] - segLen[idx]);
    const t = clamp((d - segLen[idx]) / span, 0, 1);
    const a = pts[idx];
    const b = pts[idx + 1];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  };

  // In Chinese Cultivation Scroll style, stamp a carved vermilion seal chop before the sect/dynasty name!
  if (isChineseScroll) {
    const sealPos = sampleAt(Math.max(0, cursor - effSize * 0.92));
    drawVermilionSealChop(ctx, sealPos.x, sealPos.y, clamp(effSize * 0.95, 11, 17));
  }

  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.6, effSize * 0.24);
  ctx.strokeStyle = styleOverlay.labelStroke;
  ctx.fillStyle = isSelected ? styleOverlay.accentGold : styleOverlay.labelColor;

  for (let i = 0; i < chars.length; i++) {
    const half = scaledWidths[i] * 0.5;
    const pos = sampleAt(cursor + half);
    cursor += scaledWidths[i];
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.angle);
    ctx.strokeText(chars[i], 0, 0);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// Zoom-revealed architectural bastion gatehouses & coastal harbor piers scaled to world-projected city walls (Tier 2–3!)
function drawArchitecturalCityPlan(ctx, sx, sy, s, overlay, zoom, isChineseScroll, projectedWallPx = 18) {
  const reveal = clamp((zoom - 0.44) / 0.30, 0, 1);
  if (reveal <= 0.02) return;
  const baseRad = clamp(projectedWallPx, 11, 46);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = reveal * 0.78;

  if (isChineseScroll) {
    // Traditional Chinese rectangular inner-ward gatehouses anchored to cardinal gates
    const hs = baseRad * 0.76;
    ctx.strokeStyle = 'rgba(45, 36, 29, 0.70)';
    ctx.lineWidth = 1.35;
    ctx.strokeRect(-hs * 1.06, -hs * 0.88, hs * 2.12, hs * 1.76);
    ctx.fillStyle = '#b93225';
    const gw = 3.4;
    ctx.fillRect(-gw * 0.5, -hs * 0.88 - 1.7, gw, 3.4);
    ctx.fillRect(-gw * 0.5, hs * 0.88 - 1.7, gw, 3.4);
    ctx.fillRect(-hs * 1.06 - 1.7, -gw * 0.5, 3.4, gw);
    ctx.fillRect(hs * 1.06 - 1.7, -gw * 0.5, 3.4, gw);
  } else {
    // Asymmetric road-gate barbicans & irregular angular bastion towers anchored to actual incoming highway angles!
    const roadGates = (s.roadAngles && s.roadAngles.length > 0)
      ? s.roadAngles
      : [0.35, 2.05, 3.85, 5.10];
    ctx.fillStyle = overlay.badgeBg;
    ctx.strokeStyle = 'rgba(245, 236, 214, 0.85)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < roadGates.length; i++) {
      const a = roadGates[i];
      const rad = baseRad * (0.86 + ((i * 37) % 10) * 0.028);
      const gx = Math.cos(a) * rad;
      const gy = Math.sin(a) * rad * 0.80;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(a);
      // Twin square gatehouse turrets flanking the road entry
      ctx.fillRect(-1.8, -3.4, 3.4, 2.4);
      ctx.strokeRect(-1.8, -3.4, 3.4, 2.4);
      ctx.fillRect(-1.8, 1.0, 3.4, 2.4);
      ctx.strokeRect(-1.8, 1.0, 3.4, 2.4);
      ctx.restore();
    }
  }

  // Coastal harbor piers / wooden jetties when zoomed close to a port!
  if (s.kind === 'port' || s.isCoastal) {
    ctx.strokeStyle = isChineseScroll ? '#4b3b2c' : '#dcc79e';
    ctx.lineWidth = 1.4;
    for (let j = -1; j <= 1; j++) {
      const yOff = baseRad * 0.82 + j * 3.4;
      ctx.beginPath();
      ctx.moveTo(baseRad * 0.30, yOff);
      ctx.lineTo(baseRad * 1.08, yOff + 2.4);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawStoneBridge(ctx, sx, sy, angle, overlay, alpha) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = overlay.labelStroke;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-6, -2.5); ctx.lineTo(6, -2.5);
  ctx.moveTo(-6, 2.5);  ctx.lineTo(6, 2.5);
  ctx.stroke();

  ctx.strokeStyle = '#f2dfba';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-6.5, -2.6); ctx.lineTo(6.5, -2.6);
  ctx.moveTo(-6.5, 2.6);  ctx.lineTo(6.5, 2.6);
  ctx.moveTo(-8, -4.4); ctx.lineTo(-6.5, -2.6);
  ctx.moveTo(-8, 4.4);  ctx.lineTo(-6.5, 2.6);
  ctx.moveTo(8, -4.4);  ctx.lineTo(6.5, -2.6);
  ctx.moveTo(8, 4.4);   ctx.lineTo(6.5, 2.6);
  ctx.stroke();
  ctx.restore();
}

// Host SDK custom marker icons (pin | star | shield | flag | camp | skull | dot)
function drawHostMarker(ctx, sx, sy, m, ov, elapsedSec) {
  const r = (m.size || 7.5);
  const col = m.color || ov.accentGold;
  ctx.save();
  ctx.translate(sx, sy);

  if (m.pulse) {
    const p = (elapsedSec * 1.4) % 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.1 + p * 1.7), 0, Math.PI * 2);
    ctx.strokeStyle = col;
    ctx.globalAlpha = (1 - p) * 0.72;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = col;
  ctx.strokeStyle = ov.labelStroke;
  ctx.lineWidth = 2.0;
  ctx.lineJoin = 'round';

  const icon = m.icon || 'pin';
  if (icon === 'star') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r * 1.15 : r * 0.48;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'shield') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, -r * 0.55);
    ctx.lineTo(r * 0.72, r * 0.35);
    ctx.lineTo(0, r * 1.1);
    ctx.lineTo(-r * 0.72, r * 0.35);
    ctx.lineTo(-r * 0.85, -r * 0.55);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'flag') {
    ctx.strokeStyle = '#f4ead2';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, r); ctx.lineTo(-r * 0.4, -r * 1.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 1.1);
    ctx.lineTo(r * 1.05, -r * 0.65);
    ctx.lineTo(-r * 0.4, -r * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (icon === 'camp') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.95, r * 0.75);
    ctx.lineTo(-r * 0.95, r * 0.75);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'dot') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke(); ctx.fill();
  } else {
    // Classic map pin teardrop
    ctx.beginPath();
    ctx.arc(0, -r * 0.55, r * 0.68, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(0, r * 0.85);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(0, -r * 0.55, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  if (m.label) {
    ctx.font = '600 11px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.0;
    ctx.strokeStyle = ov.labelStroke;
    ctx.fillStyle = '#fff8ea';
    ctx.strokeText(m.label, 0, -r - 8);
    ctx.fillText(m.label, 0, -r - 8);
  }
  ctx.restore();
}

// District silhouettes are sorted by depth so near facades cover distant roofs.
function drawDistrict(ctx, s, project, zoom, camera, fogAtUV) {
  const { buildings, paths, wall } = s.district;
  const flat = s.architecture === 'favela';
  const colors = flat ? ['#cf7353','#50a4a0','#dda955','#92adbf','#e3d3a9','#c87870']
    : ['#a14b32','#c87546','#76483a','#8e6560','#616f7a','#996046'];
  const opacity = clamp((zoom - 0.49) * 4, 0, 1);
  const scale = camera.height / (camera.distance * Math.tan(camera.fov / 2));
  const visible = p => fogAtUV(p.x, p.y) >= 0.28;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineJoin = 'round';
  function stroke(line, color, size) {
    ctx.beginPath();
    let started = false;
    for (const p of line) {
      const q = visible(p) && project(p.x, p.y, 0.0004);
      if (!q) { started = false; continue; }
      if (!started) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
      started = true;
    }
    ctx.lineWidth = size;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  for (const line of paths) stroke(line, flat ? '#71574a' : '#cbb68c', Math.max(0.85, scale * 0.00036));
  const lots = [];
  for (const b of buildings) {
    if (!visible(b)) continue;
    const p = project(b.x, b.y, 0.0005);
    if (p?.visible) lots.push({ b, p });
  }
  lots.sort((a,b) => b.p.depth - a.p.depth);
  for (const { b, p } of lots) {
    const w = b.width * scale, d = b.depth * scale * 0.78;
    const h = Math.min(d, 0.00042 * scale * b.floors);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(b.rotation + camera.yaw);
    ctx.fillStyle = '#37282288';
    ctx.fillRect(-w/2 + h*0.5, -d/2 + h, w, d);
    ctx.fillStyle = flat ? colors[b.tone] : '#edcf99';
    ctx.fillRect(-w/2, -d/2, w, d);
    if (w > 5) {
      ctx.fillStyle = '#47362b';
      ctx.fillRect(-w*0.32, d*0.21, w*0.13, d*0.29);
      ctx.fillRect(w*0.12, d*0.21, w*0.14, d*0.15);
    }
    ctx.translate(0, -h);
    ctx.fillStyle = flat && b.detail < 0.5 ? '#bcb1a3' : colors[b.tone];
    ctx.fillRect(-w/2, -d/2, w, d);
    ctx.fillStyle = flat ? '#fff4dc59' : '#291c195e';
    ctx.fillRect(-w/2, 0, w, d * (flat ? 0.12 : 0.5));
    if (!flat && w > 6) {
      ctx.fillStyle = '#ffcb8977';
      ctx.beginPath();
      ctx.moveTo(-w/2, -d/2);
      ctx.lineTo(-w*0.28, 0);
      ctx.lineTo(-w/2, d/2);
      ctx.fill();
      ctx.fillRect(-w*0.28, -0.5, w*0.56, 1);
    }
    ctx.strokeStyle = '#36251d91';
    ctx.lineWidth = 0.65;
    ctx.strokeRect(-w/2, -d/2, w, d);
    if (w > 5 && b.detail > 0.65) {
      ctx.fillStyle = flat ? '#345970' : '#664437';
      ctx.fillRect(w*0.15, -d*0.44, w*0.21, d*0.32);
    }
    ctx.restore();
  }
  if (wall.length) {
    const ring = [...wall, wall[0]];
    const weight = Math.max(1.8, scale * 0.0008);
    stroke(ring, '#504436', weight + 1.8);
    stroke(ring, '#dfca9e', weight);
    for (const p of wall) {
      const q = visible(p) && project(p.x, p.y, 0.0004);
      if (!q) continue;
      ctx.fillStyle = '#57483b';
      ctx.fillRect(q.x-weight, q.y-weight, weight*2, weight*2);
      ctx.fillStyle = '#f2d594';
      ctx.fillRect(q.x-weight*0.7, q.y-weight*0.8, weight*1.4, weight*1.3);
    }
  }
  ctx.restore();
}

class CartographicOverlay2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 1;
    this.height = 1;
    this.projectedSettlements = [];
    this.projectedMarkers = [];
  }

  resize(cssWidth, cssHeight, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    this.dpr = dpr;
    this.width = Math.max(1, cssWidth);
    this.height = Math.max(1, cssHeight);
    const pw = Math.round(this.width * dpr);
    const ph = Math.round(this.height * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  hitTestSettlement(sx, sy, radiusPx = 18) {
    let best = null;
    let bestD = radiusPx;
    for (const item of this.projectedSettlements) {
      const d = Math.hypot(item.sx - sx, item.sy - sy);
      if (d < bestD) {
        bestD = d;
        best = item.settlement;
      }
    }
    return best;
  }

  hitTestMarker(sx, sy, radiusPx = 20) {
    let best = null;
    let bestD = radiusPx;
    for (const item of this.projectedMarkers) {
      const d = Math.hypot(item.sx - sx, item.sy - sy);
      if (d < bestD) {
        bestD = d;
        best = item.marker;
      }
    }
    return best;
  }

  render(camera, world, state) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.projectedSettlements = [];
    this.projectedMarkers = [];

    if (!world) return;
    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const ov = style.overlay;
    const isChineseScroll = !!style.isChineseScroll;
    const { terrain, geopolitics, fogField } = world;
    const reliefScale = camera.flat ? 0 : style.reliefScale * (state.reliefMultiplier ?? 1.0);
    const zoom = camera.zoomNormalized; // 0 orbital -> 1 tactical
    const fogActive = state.mapMode === 'fog' || !!state.fogOfWar;
    const realmById = new Map(geopolitics.realms.map((r) => [r.id, r]));
    const resScaleSq = (terrain.width / 256) * (terrain.height / 256);

    const fogAtUV = (u, v) => {
      if (!fogActive || !fogField) return 1.0;
      const x = clamp(Math.round(u * (terrain.width - 1)), 0, terrain.width - 1);
      const y = clamp(Math.round(v * (terrain.height - 1)), 0, terrain.height - 1);
      return fogField[y * terrain.width + x];
    };

    const surfaceY = (u, v) => {
      const e = terrain.sampleElevation(u, v);
      const alt = Math.max(0, (e - terrain.seaLevel) / Math.max(0.001, 1 - terrain.seaLevel));
      return alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    };

    const projectUV = (u, v, lift = 0.004) => {
      const wy = camera.flat ? 0 : surfaceY(u, v) + lift;
      return camera.projectWorldToScreen(u * 2 - 1, wy, v * 2 - 1);
    };

    // Fast 8-step heightfield ray occlusion test: hides labels/markers/ships tucked behind foreground mountain peaks!
    const isOccluded = (u, v, lift = 0.006) => {
      // Only needed when camera is pitched down toward horizon or zoomed near tall ridges
      if (camera.pitch > 1.15 && zoom < 0.35) return false;
      const sx = u * 2 - 1;
      const sz = v * 2 - 1;
      const sy = surfaceY(u, v) + lift;
      const ex = camera.eye[0];
      const ey = camera.eye[1];
      const ez = camera.eye[2];
      const steps = 8;
      for (let k = 1; k < steps; k++) {
        const t = (k / steps) * 0.72;
        const px = sx + (ex - sx) * t;
        const py = sy + (ey - sy) * t;
        const pz = sz + (ez - sz) * t;
        if (px < -1 || px > 1 || pz < -1 || pz > 1) break;
        const pu = (px + 1) * 0.5;
        const pv = (pz + 1) * 0.5;
        if (surfaceY(pu, pv) > py + 0.012) return true;
      }
      return false;
    };

    // 0.5. ILLUSTRATED WORLD LANDSCAPE & MARITIME ASSETS (Forest Groves, Waterfalls, Standing Stones, Sea Ornaments)
    // Purely terrain-grounded natural illustrations that enrich every map style without inventing lore!
    const styleMode = style.shaderMode ?? 0;
    if ((styleMode === 1 || styleMode === 4) && zoom < 0.55 && terrain.seaOrnaments?.length) {
      const seaOrnAlpha = clamp(1 - (zoom - 0.25) / 0.30, 0, 0.72);
      for (const so of terrain.seaOrnaments) {
        if (fogActive && fogAtUV(so.x, so.y) < 0.35) continue;
        const sp = projectUV(so.x, so.y, 0.001);
        if (!sp || !sp.visible) continue;
        drawCartographicSeaOrnament(ctx, sp.x, sp.y, 0.9 + (1 - zoom) * 0.3, isChineseScroll, seaOrnAlpha);
      }
    }

    if (terrain.forestGroves?.length && styleMode !== 3 && styleMode !== 5 && zoom < 0.84) {
      const groveAlpha = clamp(0.46 + zoom * 0.45, 0.46, 0.78) * clamp((0.84 - zoom) / 0.16, 0, 1);
      const treeScale = clamp(0.76 + zoom * 0.52, 0.76, 1.24);
      const uCore = geopolitics.urbanCore;
      const rMask = geopolitics.roadMask;
      const tw = terrain.width;
      const th = terrain.height;
      for (let gi = 0; gi < terrain.forestGroves.length; gi++) {
        // At distant orbital zoom draw every 2nd grove for airy elegance; reveal full dense forest on zoom!
        if (zoom < 0.20 && (gi & 1) === 1) continue;
        const g = terrain.forestGroves[gi];
        if (fogActive && fogAtUV(g.x, g.y) < 0.35) continue;
        const gx = Math.round(g.x * (tw - 1));
        const gy = Math.round(g.y * (th - 1));
        const gIdx = gy * tw + gx;
        if ((uCore && uCore[gIdx] > 0.12) || (rMask && rMask[gIdx] > 0.14)) continue;
        if (isOccluded(g.x, g.y, 0.008)) continue;
        const sp = projectUV(g.x, g.y, 0.003);
        if (!sp || !sp.visible || sp.x < -16 || sp.x > this.width + 16 || sp.y < -16 || sp.y > this.height + 16) continue;
        drawIllustratedTreeCluster(ctx, sp.x, sp.y, g.species, g.scale * treeScale, styleMode, groveAlpha);
      }
    }

    if (zoom > 0.22 && terrain.waterfalls?.length) {
      const wfAlpha = clamp((zoom - 0.22) / 0.18, 0, 0.85);
      for (const wf of terrain.waterfalls) {
        if (fogActive && fogAtUV(wf.x, wf.y) < 0.35) continue;
        if (isOccluded(wf.x, wf.y, 0.008)) continue;
        const sp = projectUV(wf.x, wf.y, 0.004);
        if (!sp || !sp.visible) continue;
        drawWaterfallMist(ctx, sp.x, sp.y, 0.85 + zoom * 0.45, state.elapsedSec, wfAlpha);
      }
    }

    if (zoom > 0.30 && terrain.wildLandmarks?.length) {
      const wlAlpha = clamp((zoom - 0.30) / 0.18, 0, 0.86);
      for (const wl of terrain.wildLandmarks) {
        if (fogActive && fogAtUV(wl.x, wl.y) < 0.35) continue;
        if (isOccluded(wl.x, wl.y, 0.008)) continue;
        const sp = projectUV(wl.x, wl.y, 0.004);
        if (!sp || !sp.visible) continue;
        drawStandingStones(ctx, sp.x, sp.y, 0.85 + zoom * 0.4, styleMode, wlAlpha);
      }
    }

    // 1. LIVING WORLD ROUTE TRAFFIC (Detailed Galleons & Junks w/ Wakes + Warm Caravan Lanterns), STONE BRIDGES & TRAVEL BADGE
    // Note: The road/pass/sea-lane ribbons themselves are rendered in WebGL2 Pass 2b with full Z-buffer terrain occlusion!
    if (state.showRoutes !== false && geopolitics.routes.length > 0) {
      const activeRoutes = new Set((state.plannedRoute?.routes || []).map((r) => r));
      const tier2RouteAlpha = clamp((zoom - 0.18) / 0.20, 0, 1);

      for (let ri = 0; ri < geopolitics.routes.length; ri++) {
        const route = geopolitics.routes[ri];
        if (fogActive && route.discovered === false) continue;

        const isHighlighted = activeRoutes.has(route);
        const isTier2 = route.tier === 2 || route.kind === 'lane';
        if (isTier2 && !isHighlighted && tier2RouteAlpha <= 0.02) continue;

        const pts = route.points;
        if (pts.length >= 3 && ((!isTier2 && (zoom > 0.08 || route.kind === 'sea')) || (isTier2 && zoom > 0.44) || isHighlighted)) {
          const speed = route.kind === 'sea' ? 0.056 : isTier2 ? 0.038 : 0.048;
          const phase = (state.elapsedSec * speed + ri * 0.37) % 1.0;
          const fIdx = phase * (pts.length - 1);
          const idx0 = Math.floor(fIdx);
          const idx1 = Math.min(pts.length - 1, idx0 + 1);
          const frac = fIdx - idx0;
          const mu = pts[idx0].x + (pts[idx1].x - pts[idx0].x) * frac;
          const mv = pts[idx0].y + (pts[idx1].y - pts[idx0].y) * frac;

          if ((!fogActive || fogAtUV(mu, mv) >= 0.28) && !isOccluded(mu, mv, 0.008)) {
            const sp = projectUV(mu, mv, route.kind === 'sea' ? 0.003 : 0.004);
            const spNext = projectUV(pts[idx1].x, pts[idx1].y, route.kind === 'sea' ? 0.003 : 0.004);
            if (sp && sp.visible) {
              if (route.kind === 'sea') {
                const ang = spNext ? Math.atan2(spNext.y - sp.y, spNext.x - sp.x) : 0;
                drawIllustratedShip(ctx, sp.x, sp.y, ang, clamp(0.88 + zoom * 0.35, 0.88, 1.25), isChineseScroll, styleMode, isHighlighted ? 0.98 : 0.90);
              } else {
                // Warm trade caravan lantern pip with subtle dark halo
                ctx.save();
                ctx.globalAlpha = isHighlighted ? 0.96 : isTier2 ? tier2RouteAlpha * 0.72 : 0.84;
                ctx.fillStyle = ov.labelStroke;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, isHighlighted ? 4.2 : isTier2 ? 2.5 : 3.1, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = isHighlighted ? '#fff6cc' : ov.accentGold;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, isHighlighted ? 2.7 : isTier2 ? 1.5 : 2.0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }
          }
        }
      }

      // Zoom-revealed Stone Arch River Bridges wherever highways & lanes cross rivers (mountain-occluded!)
      if (zoom > 0.26 && geopolitics.bridges?.length) {
        const bridgeAlpha = clamp((zoom - 0.26) / 0.20, 0, 0.94);
        for (const br of geopolitics.bridges) {
          if (fogActive && fogAtUV(br.x, br.y) < 0.32) continue;
          if (isOccluded(br.x, br.y, 0.006)) continue;
          const sp = projectUV(br.x, br.y, 0.004);
          if (!sp || !sp.visible) continue;
          drawStoneBridge(ctx, sp.x, sp.y, br.angle, ov, bridgeAlpha);
        }
      }

      // Travel-time badge midway along Planned Route
      if (state.plannedRoute && state.plannedRoute.routes.length > 0) {
        const midRoute = state.plannedRoute.routes[Math.floor(state.plannedRoute.routes.length / 2)];
        const midPt = midRoute.points[Math.floor(midRoute.points.length / 2)];
        const sp = projectUV(midPt.x, midPt.y, 0.015);
        if (sp && sp.visible && fogAtUV(midPt.x, midPt.y) >= 0.28) {
          const txt = `${formatTravelTime(state.plannedRoute.totalMinutes)} · ${state.plannedRoute.totalKm} km`;
          ctx.save();
          ctx.font = '600 11px "JetBrains Mono", monospace';
          const tw = ctx.measureText(txt).width + 16;
          ctx.fillStyle = ov.badgeBg;
          ctx.strokeStyle = ov.accentGold;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(sp.x - tw * 0.5, sp.y - 12, tw, 24, 12);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ov.accentGold;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, sp.x, sp.y);
          ctx.restore();
        }
      }
    }

    // 1b. LIVING AMBIENCE: Circling Mountain Hawks / Immortal Cranes gliding gently over peaks (Regional/Local zoom!)
    if (zoom > 0.22 && zoom < 0.88 && (style.shaderMode === 0 || style.shaderMode === 4) && terrain.peaks?.length) {
      const birdAlpha = clamp((zoom - 0.22) / 0.18, 0, 1) * clamp((0.88 - zoom) / 0.20, 0, 1) * 0.55;
      if (birdAlpha > 0.05) {
        ctx.save();
        ctx.strokeStyle = isChineseScroll ? '#1e2726' : '#f2ece0';
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        ctx.globalAlpha = birdAlpha;
        const maxFlocks = Math.min(3, terrain.peaks.length);
        for (let f = 0; f < maxFlocks; f++) {
          const pk = terrain.peaks[f];
          if (fogActive && fogAtUV(pk.x, pk.y) < 0.40) continue;
          const orbitAng = state.elapsedSec * (0.28 + f * 0.07) + f * 2.1;
          for (let b = 0; b < 3; b++) {
            const ba = orbitAng + b * 0.22;
            const br = 0.020 + b * 0.005;
            const bu = clamp(pk.x + Math.cos(ba) * br, 0.02, 0.98);
            const bv = clamp(pk.y + Math.sin(ba) * br, 0.02, 0.98);
            const sp = projectUV(bu, bv, 0.028 + b * 0.004);
            if (!sp || !sp.visible) continue;
            const flap = Math.sin(state.elapsedSec * 7.5 + b * 1.9 + f) * 1.5;
            ctx.beginPath();
            ctx.moveTo(sp.x - 3.6, sp.y + flap);
            ctx.quadraticCurveTo(sp.x - 1.5, sp.y - 1.4, sp.x, sp.y);
            ctx.quadraticCurveTo(sp.x + 1.5, sp.y - 1.4, sp.x + 3.6, sp.y + flap);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 2. DIPLOMATIC RELATION ARCS (visible in Relations Mode for explicitly declared relations!)
    if (state.mapMode === 'diplomacy' && geopolitics.realms.length > 1) {
      const activeRealm = geopolitics.realms.find((r) => r.id === state.selectedRealmId) || geopolitics.realms[0];
      const capOf = (rid) => geopolitics.settlements.find((s) => s.realmId === rid && s.kind === 'capital')
        || geopolitics.settlements.find((s) => s.realmId === rid);
      const srcCap = activeRealm ? capOf(activeRealm.id) : null;
      const srcPos = srcCap ? { x: srcCap.x, y: srcCap.y } : activeRealm?.label || activeRealm?.anchor;
      const srcSp = srcPos ? projectUV(srcPos.x, srcPos.y, 0.014) : null;

      if (srcSp) {
        for (const other of geopolitics.realms) {
          if (other.id === activeRealm.id) continue;
          const rel = activeRealm.relations?.[other.id] || 'neutral';
          if (rel === 'neutral') continue;
          const dstCap = capOf(other.id);
          const dstPos = dstCap ? { x: dstCap.x, y: dstCap.y } : other.label || other.anchor;
          if (!dstPos) continue;
          const dstSp = projectUV(dstPos.x, dstPos.y, 0.014);
          if (!dstSp) continue;

          const midX = (srcSp.x + dstSp.x) * 0.5;
          const midY = (srcSp.y + dstSp.y) * 0.5 - Math.min(85, Math.hypot(dstSp.x - srcSp.x, dstSp.y - srcSp.y) * 0.24);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(srcSp.x, srcSp.y);
          ctx.quadraticCurveTo(midX, midY, dstSp.x, dstSp.y);
          ctx.strokeStyle = rel === 'war' ? '#ef5252' : rel === 'ally' ? '#49c39a' : rel === 'rival' ? '#e5923c' : '#5aa2f0';
          ctx.lineWidth = rel === 'war' ? 2.6 : 1.8;
          ctx.setLineDash(rel === 'war' ? [7, 5] : [4, 5]);
          ctx.lineDashOffset = -state.elapsedSec * (rel === 'war' ? 24 : 10);
          ctx.globalAlpha = 0.85;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 2b. HOST SDK CUSTOM ZONES & CUSTOM PATHS (Universal Drop-In Project Layer!)
    if (!world.blueprint.visitedOnly && state.customZones?.length) {
      for (const z of state.customZones) {
        if (z.minZoom !== undefined && zoom < z.minZoom) continue;
        if (z.maxZoom !== undefined && zoom > z.maxZoom) continue;
        if (fogActive && z.respectFog !== false && z.u !== undefined && fogAtUV(z.u, z.v) < 0.25) continue;
        ctx.save();
        ctx.beginPath();
        if (Array.isArray(z.points) && z.points.length >= 3) {
          let started = false;
          for (const pt of z.points) {
            const sp = projectUV(pt.u ?? pt.x, pt.v ?? pt.y, 0.005);
            if (!sp) continue;
            if (!started) { ctx.moveTo(sp.x, sp.y); started = true; }
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.closePath();
        } else if (z.u !== undefined && z.v !== undefined && z.radiusUv) {
          const segs = 28;
          for (let k = 0; k <= segs; k++) {
            const a = (k / segs) * Math.PI * 2;
            const sp = projectUV(clamp(z.u + Math.cos(a) * z.radiusUv, 0.01, 0.99), clamp(z.v + Math.sin(a) * z.radiusUv, 0.01, 0.99), 0.005);
            if (!sp) continue;
            if (k === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.closePath();
        }
        ctx.fillStyle = z.fill || 'rgba(215, 166, 74, 0.18)';
        ctx.fill();
        if (z.stroke !== false) {
          ctx.strokeStyle = z.stroke || ov.accentGold;
          ctx.lineWidth = z.lineWidth || 1.6;
          if (z.dash) ctx.setLineDash(z.dash);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (!world.blueprint.visitedOnly && state.customPaths?.length) {
      for (const cp of state.customPaths) {
        if (!cp.points || cp.points.length < 2) continue;
        if (cp.minZoom !== undefined && zoom < cp.minZoom) continue;
        if (cp.maxZoom !== undefined && zoom > cp.maxZoom) continue;
        ctx.save();
        ctx.beginPath();
        let started = false;
        for (const pt of cp.points) {
          const u = pt.u ?? pt.x;
          const v = pt.v ?? pt.y;
          if (fogActive && cp.respectFog !== false && fogAtUV(u, v) < 0.25) continue;
          const sp = projectUV(u, v, 0.006);
          if (!sp) continue;
          if (!started) { ctx.moveTo(sp.x, sp.y); started = true; }
          else ctx.lineTo(sp.x, sp.y);
        }
        if (started) {
          ctx.strokeStyle = cp.color || ov.accentGold;
          ctx.lineWidth = cp.width || 2.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (cp.dash) {
            ctx.setLineDash(cp.dash);
            if (cp.animated) ctx.lineDashOffset = -state.elapsedSec * 22;
          }
          ctx.globalAlpha = cp.opacity ?? 0.9;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Run pre-label custom overlay layer plugins (order < 0)
    const overlayLayers = world.blueprint.visitedOnly ? [] : state.overlayLayers || [];
    const layerCtx = { ctx, camera, world, state, projectUV, isOccluded, fogAtUV, width: this.width, height: this.height, dpr: this.dpr };
    for (const l of overlayLayers) {
      if ((l.order || 0) < 0) {
        ctx.save();
        l.render(layerCtx);
        ctx.restore();
      }
    }

    if (zoom > 0.49) {
      for (const s of geopolitics.settlements) {
        if (!s.district || (fogActive && s.discovery === 'unknown')) continue;
        const center = projectUV(s.x, s.y, 0.001);
        const margin = 2 * s.district.radius * this.height / (camera.distance * Math.tan(camera.fov / 2));
        if (!center || center.x < -margin || center.x > this.width + margin ||
          center.y < -margin || center.y > this.height + margin || isOccluded(s.x, s.y)) continue;
        drawDistrict(ctx, s, projectUV, zoom, camera, fogAtUV);
      }
    }

    if (state.showLabels !== false) {
      const topSafe = 66;
      const bottomSafe = this.height - 76;
      const placedBoxes = [];
      const collides = (box) => placedBoxes.some(
        (b) => !(box.x + box.w < b.x || box.x > b.x + b.w || box.y + box.h < b.y || box.y > b.y + b.h)
      );
      const inSafeFrame = (x, y) => x > 24 && x < this.width - 24 && y >= topSafe && y <= bottomSafe;

      // Separate owner-tagged emblem footprints so empire banners avoid capital icons WITHOUT blocking a settlement's own label!
      const emblemBoxes = [];
      for (const s of geopolitics.settlements) {
        if (s.tier === 2) continue;
        if (fogActive && (s.discovery === 'unknown' || (!s.discovery && fogAtUV(s.x, s.y) < 0.28))) continue;
        if (isOccluded(s.x, s.y, 0.010)) continue;
        const sp = projectUV(s.x, s.y, 0.008);
        if (sp && sp.visible && inSafeFrame(sp.x, sp.y)) {
          const pad = s.kind === 'capital' || s.isPlayerHere ? 14 : 10;
          emblemBoxes.push({ x: sp.x - pad, y: sp.y - pad, w: pad * 2, h: pad * 2, ownerId: s.id });
        }
      }
      const hitsEmblem = (box, ignoreId = null) => emblemBoxes.some(
        (b) => b.ownerId !== ignoreId && box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y
      );

      // 3. WATER / SEA LABELS (Italic serif cartographic ocean names)
      if (zoom < 0.78) {
        const waterAlpha = clamp(1 - (zoom - 0.45) / 0.35, 0, 1);
        ctx.save();
        ctx.font = ov.waterFont;
        ctx.fillStyle = ov.waterLabelColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const wl of terrain.waterLabels || []) {
          if (fogActive && fogAtUV(wl.x, wl.y) < 0.3) continue;
          const sp = projectUV(wl.x, wl.y, 0.002);
          if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
          ctx.globalAlpha = waterAlpha * 0.88;
          ctx.fillText(wl.name.toUpperCase().split('').join(' '), sp.x, sp.y);
        }
        ctx.restore();
      }

      // 4. CURVED EMPIRE / SECT / TERRITORY NAMES (ONLY for explicitly declared territories!)
      if (state.mapMode !== 'terrain' && state.showBorders !== false && geopolitics.realms.length > 0) {
        const empireAlpha = clamp(1.0 - (zoom - 0.58) / 0.36, 0.18, 0.96);
        for (const r of geopolitics.realms) {
          if (!r.label || r.provinceCount === 0) continue;
          if (fogActive && fogAtUV(r.label.x, r.label.y) < 0.35) continue;
          const { x: cx, y: cy, angle, span, area } = r.label;
          const dx = Math.cos(angle) * span * 0.85;
          const dy = Math.sin(angle) * span * 0.85;
          const rawCurve = [];
          for (let k = -3; k <= 3; k++) {
            const t = k / 3;
            const arch = (1 - t * t) * -0.022;
            const u = clamp(cx + dx * t - Math.sin(angle) * arch, 0.02, 0.98);
            const v = clamp(cy + dy * t + Math.cos(angle) * arch, 0.02, 0.98);
            const sp = projectUV(u, v, 0.014);
            if (sp) rawCurve.push(sp);
          }
          if (rawCurve.length >= 2) {
            const normArea = area / Math.max(1, resScaleSq);
            const sizeFactor = clamp(Math.sqrt(normArea) * 0.44, 11, 21) * (0.85 + (1 - zoom) * 0.24);
            // Try clean vertical offsets if banner crosses a capital emblem!
            let bestCurve = null;
            for (const yShift of [0, 28, -28, 46, -46]) {
              const cand = rawCurve.map((pt) => ({ x: pt.x, y: pt.y + yShift }));
              const midPt = cand[Math.floor(cand.length / 2)];
              if (!inSafeFrame(midPt.x, midPt.y)) continue;
              const clear = cand.every((pt) => {
                const bx = { x: pt.x - sizeFactor * 0.8, y: pt.y - sizeFactor * 0.65, w: sizeFactor * 1.6, h: sizeFactor * 1.3 };
                return !collides(bx) && !hitsEmblem(bx);
              });
              if (clear) { bestCurve = cand; break; }
            }
            if (!bestCurve) {
              const midPt = rawCurve[Math.floor(rawCurve.length / 2)];
              if (inSafeFrame(midPt.x, midPt.y)) bestCurve = rawCurve;
            }
            if (bestCurve) {
              const isSel = r.id === state.selectedRealmId;
              drawCurvedEmpireLabel(ctx, r.name, bestCurve, ov, sizeFactor, isSel ? 1.0 : empireAlpha, isSel, isChineseScroll);
              for (const pt of bestCurve) {
                placedBoxes.push({ x: pt.x - sizeFactor * 0.75, y: pt.y - sizeFactor * 0.55, w: sizeFactor * 1.5, h: sizeFactor * 1.1 });
              }
            }
          }
        }
      }

      // 5. GEOGRAPHIC FEATURE LABELS (Always visible on pure Physical maps; fade in on Political maps)
      const isPurePhysical = geopolitics.realms.length === 0 || state.mapMode === 'terrain';
      if (isPurePhysical || zoom > 0.16) {
        const featAlpha = isPurePhysical ? 0.92 : clamp((zoom - 0.16) / 0.25, 0, 0.84);
        ctx.save();
        ctx.font = isPurePhysical ? 'italic 600 13px "Spectral", Georgia, serif' : ov.featureFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = ov.labelStroke;
        ctx.lineWidth = 3.0;
        ctx.fillStyle = ov.labelColor;
        for (const gl of terrain.geographicLabels || []) {
          if (fogActive && fogAtUV(gl.x, gl.y) < 0.35) continue;
          if (isOccluded(gl.x, gl.y, 0.012)) continue;
          const sp = projectUV(gl.x, gl.y, 0.010);
          if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
          const tw = ctx.measureText(gl.name).width;
          const box = { x: sp.x - tw * 0.5 - 4, y: sp.y - 8, w: tw + 8, h: 16 };
          if (collides(box)) continue;
          placedBoxes.push(box);
          ctx.globalAlpha = featAlpha;
          ctx.strokeText(gl.name, sp.x, sp.y);
          ctx.fillText(gl.name, sp.x, sp.y);
        }
        ctx.restore();
      }

      // 6. ILLUSTRATED ARCHITECTURAL SETTLEMENTS (NO CIRCLES!), VISIBLE SMALL TOWNS AT ALL ZOOMS & COLLISION-FREE LABELS
      const priority = (s) => (s.isPlayerHere ? 120 : 0)
        + (s.id === state.selectedSettlementId ? 100 : 0)
        + (s.tier === 2 ? -35 : 0)
        + (s.kind === 'capital' ? 64 : s.kind === 'sanctuary' || s.kind === 'city' ? 46 : s.kind === 'port' || s.kind === 'fortress' ? 36 : s.kind === 'town' || s.kind === 'abbey' ? 24 : s.kind === 'inn' ? 18 : 12);

      const sortedSettlements = geopolitics.settlements.slice().sort((a, b) => priority(b) - priority(a));
      const emblemScale = clamp(0.86 + zoom * 0.42, 0.86, 1.24);
      const visibleTier1WithQuarters = [];

      for (const s of sortedSettlements) {
        if (fogActive) {
          if (s.discovery === 'unknown') continue;
          if (!s.discovery && fogAtUV(s.x, s.y) < 0.28) continue;
        }

        const isSelected = s.id === state.selectedSettlementId;
        const isHovered = s.id === state.hoveredSettlementId;
        const isTier2 = s.tier === 2;
        const isMidRural = s.kind === 'town' || s.kind === 'abbey' || s.kind === 'inn';
        const isTinyRural = isTier2 && !isMidRural;

        // Small towns, abbeys, mills & villages are ALREADY visible as delicate illustrated miniatures from Orbit!
        // Labels unlock smoothly as you zoom closer so Orbital stays crisp while feeling richly populated!
        let iconAlpha = 1.0;
        let labelAlpha = 1.0;
        let miniature = false;
        if (isTier2 && !isSelected && !isHovered) {
          if (isMidRural) {
            iconAlpha = clamp(0.76 + zoom * 0.65, 0.76, 1.0);
            miniature = zoom < 0.24;
            labelAlpha = clamp((zoom - 0.16) / 0.16, 0, 1);
          } else {
            // Villages, windmills, hamlets, watchtowers, mines, ruins: tiny architectural silhouettes from orbit, full crispness at Regional/Local!
            iconAlpha = s.kind === 'ruin' || s.kind === 'mine'
              ? clamp((zoom - 0.14) / 0.22, 0, 0.96)
              : clamp(0.56 + zoom * 0.85, 0.56, 1.0);
            miniature = zoom < 0.34;
            labelAlpha = clamp((zoom - 0.30) / 0.18, 0, 1);
          }
          if (iconAlpha <= 0.02) continue;
        } else if (!isTier2 && s.kind === 'fortress' && !isSelected && !s.isPlayerHere) {
          iconAlpha = clamp((zoom - 0.04) / 0.12, 0.78, 1);
        }

        const occluded = !isSelected && !s.isPlayerHere && isOccluded(s.x, s.y, 0.010);
        if (occluded) continue;

        const sp = projectUV(s.x, s.y, 0.008);
        if (!sp || !sp.visible) continue;

        const realm = realmById.get(s.realmId);
        this.projectedSettlements.push({ settlement: s, sx: sp.x, sy: sp.y });

        // Tier 2–3 Close-Up Reveal: Bastion towers & harbor piers scaled to world-projected city wall radius!
        if (!s.district && !isTier2 && zoom > 0.44 && (s.kind === 'capital' || s.kind === 'city' || s.kind === 'port' || s.kind === 'fortress' || s.kind === 'sanctuary')) {
          const edgeSp = projectUV(clamp(s.x + (s.cityRadiusUv || 0.012), 0.01, 0.99), s.y, 0.006);
          const wallPx = edgeSp ? Math.hypot(edgeSp.x - sp.x, edgeSp.y - sp.y) : 18;
          drawArchitecturalCityPlan(ctx, sp.x, sp.y, s, ov, zoom, isChineseScroll, wallPx);
        }

        // At deep District zoom (> 0.58), tuck architectural crest slightly so the detailed street plan & City Quarters shine!
        const districtTuck = s.district && zoom > 0.55 ? 0.54 : !isTier2 && zoom > 0.58 ? clamp(1.0 - (zoom - 0.58) * 0.55, 0.72, 1.0) : 1.0;
        const itemScale = (isTier2 ? emblemScale * 0.84 : emblemScale) * districtTuck;
        if (s.architecture === 'favela') {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, isSelected ? 5 : 3.5, 0, 2 * Math.PI);
          ctx.fillStyle = '#f9db8a';
          ctx.fill();
          ctx.strokeStyle = '#31221b';
          ctx.stroke();
          ctx.restore();
        } else if (iconAlpha < 0.99) {
          ctx.save();
          ctx.globalAlpha = iconAlpha;
          drawIllustratedSettlementAsset(ctx, sp.x, sp.y, s, realm?.color, ov, itemScale, isSelected, isHovered, state.elapsedSec, styleMode, isChineseScroll, miniature);
          ctx.restore();
        } else {
          drawIllustratedSettlementAsset(ctx, sp.x, sp.y, s, realm?.color, ov, itemScale, isSelected, isHovered, state.elapsedSec, styleMode, isChineseScroll, miniature);
        }

        if (!isTier2 && s.quarters?.length && zoom > 0.56) {
          visibleTier1WithQuarters.push({ s, sp });
        }

        if (labelAlpha <= 0.04) continue;
        if (!inSafeFrame(sp.x, sp.y) && !isSelected && !s.isPlayerHere) continue;

        const isMajor = !isTier2 && (s.kind === 'capital' || s.isPlayerHere || isSelected);
        ctx.save();
        ctx.font = isMajor
          ? `700 ${Math.round(12 + zoom * 2.2)}px "Cinzel", Georgia, serif`
          : isTier2
            ? `${isMidRural ? '600' : '500'} ${Math.round((isMidRural ? 10.5 : 9.8) + zoom * 1.3)}px "Spectral", Georgia, serif`
            : s.discovery === 'known'
              ? `italic 400 ${Math.round(11 + zoom * 1.5)}px "Spectral", Georgia, serif`
              : ov.cityFont;
        const label = s.isPlayerHere ? `★ ${s.name}` : s.name;
        const tw = ctx.measureText(label).width;
        const th = isTier2 ? 12 : 14;
        const playerLift = s.isPlayerHere ? 6 : 0;
        const offset = (s.kind === 'capital' ? 19.5 : s.kind === 'sanctuary' || s.kind === 'city' || s.kind === 'port' ? 15.5 : isTier2 ? 11.0 : 14.0) * itemScale + playerLift;

        const boxAbove = { x: sp.x - tw * 0.5 - 4, y: sp.y - offset - th * 0.5 - 2, w: tw + 8, h: th + 4 };
        const boxBelow = { x: sp.x - tw * 0.5 - 4, y: sp.y + offset * 0.85 - th * 0.5 - 2, w: tw + 8, h: th + 4 };
        let chosenBox = null;
        let ly = sp.y - offset;

        if (!collides(boxAbove) && !hitsEmblem(boxAbove, s.id) && boxAbove.y >= topSafe) {
          chosenBox = boxAbove;
          ly = sp.y - offset;
        } else if (!collides(boxBelow) && !hitsEmblem(boxBelow, s.id) && boxBelow.y + boxBelow.h <= bottomSafe) {
          chosenBox = boxBelow;
          ly = sp.y + offset * 0.85;
        } else if (isSelected || isHovered || s.isPlayerHere) {
          chosenBox = boxAbove;
          ly = sp.y - offset;
        }

        if (chosenBox) {
          placedBoxes.push(chosenBox);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.lineWidth = isTier2 ? 2.6 : 3.2;
          ctx.strokeStyle = ov.labelStroke;
          ctx.fillStyle = isSelected || s.isPlayerHere ? ov.accentGold : ov.labelColor;
          ctx.globalAlpha = (s.discovery === 'known' ? 0.78 : isTier2 ? 0.90 : 0.96) * labelAlpha;
          ctx.strokeText(label, sp.x, ly);
          ctx.fillText(label, sp.x, ly);
        }
        ctx.restore();
      }

      // 7. TIER-3 CITY QUARTERS / DISTRICTS (Revealed ONLY when zoomed deeply into a walled city!)
      if (zoom > 0.56 && visibleTier1WithQuarters.length > 0) {
        const quarterAlpha = clamp((zoom - 0.56) / 0.20, 0, 0.92);
        ctx.save();
        ctx.font = 'italic 600 10.5px "Spectral", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';

        for (const { s, sp: citySp } of visibleTier1WithQuarters) {
          if (citySp.x < -80 || citySp.x > this.width + 80 || citySp.y < -80 || citySp.y > this.height + 80) continue;
          for (const q of s.quarters) {
            if (world.blueprint.visitedOnly && !world.blueprint.visitedIds.includes(q.id)) continue;
            if (fogActive && fogAtUV(q.x, q.y) < 0.35) continue;
            if (isOccluded(q.x, q.y, 0.008)) continue;
            const qsp = projectUV(q.x, q.y, 0.006);
            if (!qsp || !qsp.visible || !inSafeFrame(qsp.x, qsp.y)) continue;

            const tw = ctx.measureText(q.name).width;
            const box = { x: qsp.x - tw * 0.5 - 4, y: qsp.y - 12, w: tw + 8, h: 15 };
            if (collides(box)) continue;
            placedBoxes.push(box);

            const dx = qsp.x - citySp.x;
            const dy = qsp.y - citySp.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 22) {
              const startFrac = Math.min(0.45, 16 / dist);
              ctx.save();
              ctx.globalAlpha = quarterAlpha * 0.55;
              ctx.strokeStyle = isChineseScroll ? '#8c3123' : ov.accentGold;
              ctx.lineWidth = 0.95;
              ctx.setLineDash([2.5, 2.5]);
              ctx.beginPath();
              ctx.moveTo(citySp.x + dx * startFrac, citySp.y + dy * startFrac);
              ctx.lineTo(qsp.x, qsp.y);
              ctx.stroke();
              ctx.restore();
            }

            ctx.globalAlpha = quarterAlpha;
            ctx.fillStyle = isChineseScroll ? '#b93225' : ov.accentGold;
            ctx.strokeStyle = ov.labelStroke;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(qsp.x, qsp.y - 3);
            ctx.lineTo(qsp.x + 3, qsp.y);
            ctx.lineTo(qsp.x, qsp.y + 3);
            ctx.lineTo(qsp.x - 3, qsp.y);
            ctx.closePath();
            ctx.stroke();
            ctx.fill();

            ctx.lineWidth = 2.8;
            ctx.strokeStyle = ov.labelStroke;
            ctx.fillStyle = isChineseScroll ? '#3b2419' : ov.labelColor;
            ctx.strokeText(q.name, qsp.x, qsp.y - 8.5);
            ctx.fillText(q.name, qsp.x, qsp.y - 8.5);
          }
        }
        ctx.restore();
      }

      // 8. ZOOM-REVEALED MOUNTAIN PEAK SPOT ELEVATIONS (▲ 3,420m — hugged tightly to true summit + occluded!)
      if (zoom > 0.34 && (terrain.peaks?.length || 0) > 0) {
        const peakAlpha = clamp((zoom - 0.34) / 0.20, 0, 0.86);
        ctx.save();
        ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = ov.labelStroke;

        for (const pk of terrain.peaks) {
          if (fogActive && fogAtUV(pk.x, pk.y) < 0.35) continue;
          if (isOccluded(pk.x, pk.y, 0.005)) continue;
          const sp = projectUV(pk.x, pk.y, 0.003);
          if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
          const label = `▲ ${pk.meters.toLocaleString()}m`;
          const tw = ctx.measureText(label).width;
          const box = { x: sp.x - tw * 0.5 - 3, y: sp.y - 7, w: tw + 6, h: 14 };
          if (collides(box)) continue;
          placedBoxes.push(box);
          ctx.globalAlpha = peakAlpha;
          ctx.fillStyle = isChineseScroll ? '#2b3e3b' : '#dfe7f2';
          ctx.strokeText(label, sp.x, sp.y);
          ctx.fillText(label, sp.x, sp.y);
        }
        ctx.restore();
      }

      // 9. PROVINCE SUB-LABELS (fade in gently when zoomed deeply into a political map!)
      if (zoom > 0.52 && state.mapMode !== 'terrain' && geopolitics.provinces.length > 0) {
        const provAlpha = clamp((zoom - 0.52) / 0.28, 0, 0.58);
        const minProvArea = 45 * resScaleSq;
        ctx.save();
        ctx.font = '600 9.5px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = ov.labelStroke;
        ctx.fillStyle = ov.labelColor;

        for (const p of geopolitics.provinces) {
          if (p.area < minProvArea) continue;
          if (!p.name || /^District\s+\d+$/i.test(p.name) || p.capitalSettlementId) continue;
          if (fogActive && fogAtUV(p.cx, p.cy) < 0.45) continue;
          if (isOccluded(p.cx, p.cy, 0.008)) continue;
          const sp = projectUV(p.cx, p.cy, 0.006);
          if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
          const tw = ctx.measureText(p.name.toUpperCase()).width;
          const box = { x: sp.x - tw * 0.5 - 3, y: sp.y - 7, w: tw + 6, h: 14 };
          if (collides(box)) continue;
          placedBoxes.push(box);
          ctx.globalAlpha = p.index === state.hoveredProvinceIndex ? 0.95 : provAlpha;
          ctx.strokeText(p.name.toUpperCase(), sp.x, sp.y);
          ctx.fillText(p.name.toUpperCase(), sp.x, sp.y);
        }
        ctx.restore();
      }
    }

    // 10. HOST SDK INTERACTIVE CUSTOM MARKERS (always drawn cleanly above terrain/labels!)
    if (state.customMarkers?.length) {
      for (const m of state.customMarkers) {
        if (m.minZoom !== undefined && zoom < m.minZoom) continue;
        if (m.maxZoom !== undefined && zoom > m.maxZoom) continue;
        const u = m.u ?? m.x;
        const v = m.v ?? m.y;
        if (u === undefined || v === undefined) continue;
        if (fogActive && (world.blueprint.visitedOnly || m.respectFog !== false) && fogAtUV(u, v) < 0.25) continue;
        if (isOccluded(u, v, 0.010)) continue;
        const sp = projectUV(u, v, 0.009);
        if (!sp || !sp.visible) continue;
        this.projectedMarkers.push({ marker: m, sx: sp.x, sy: sp.y });
        drawHostMarker(ctx, sp.x, sp.y, m, ov, state.elapsedSec);
      }
    }

    // Run post-label custom overlay layer plugins (order >= 0)
    for (const l of overlayLayers) {
      if ((l.order || 0) >= 0) {
        ctx.save();
        l.render(layerCtx);
        ctx.restore();
      }
    }
  }
}



// ======== src/engine/map-engine.js ========
// High-level Embeddable ATLAS MapEngine SDK.
// Drops into any DOM container (standalone studio, AllSim Android WebView, or any web app).
// Strict Zero-Invention Contract: renders ONLY explicit instructions/specs; asks for missing mandatory parameters.











function getZoomTierName(z) {
  return z < 0.22 ? 'ORBITAL' : z < 0.50 ? 'REGIONAL' : z < 0.78 ? 'LOCAL' : 'DISTRICT';
}

function applyVisits(world, ids, playerLocationId) {
  const { settlements, routes } = world.geopolitics;
  const visited = new Set(ids);
  if (playerLocationId) visited.add(playerLocationId);
  for (const s of settlements) {
    if (s.children?.some(c => c.id && visited.has(c.id))) visited.add(s.id);
    s.discovery = visited.has(s.id) ? 'visited' : 'unknown';
    s.isPlayerHere = s.id === playerLocationId || !!s.children?.some(c => c.id && c.id === playerLocationId);
  }
  for (const route of routes) route.discovered = visited.has(route.fromId) && visited.has(route.toId);
  world.fogEnabled = true;
  world.fogField = computeFogField(world.terrain, settlements, { visitedOnly: true, visitedIds: visited });
  world.blueprint = { ...world.blueprint, visitedOnly: true, visitedIds: [...visited], playerLocationId };
}

function buildWorldFromBlueprint(blueprint, { size = 512, fogOfWar = false } = {}) {
  const terrain = generateTerrain(blueprint, { size });
  const geopolitics = generateGeopolitics(blueprint, terrain);
  const fogField = new Float32Array(size * size).fill(1.0);
  const world = { blueprint, terrain, geopolitics, fogField, fogEnabled: fogOfWar };
  if (blueprint.visitedOnly) applyVisits(world, blueprint.visitedIds || [], blueprint.playerLocationId);
  return world;
}

function generateWorldFromText(text, options = {}) {
  const blueprint = parseTextToBlueprint(text, options);
  if (!blueprint.validation?.valid && !options.allowIncomplete) {
    throw new MissingMapSpecError(blueprint.validation?.missing || []);
  }
  return buildWorldFromBlueprint(blueprint, options);
}

class MapEngine {
  constructor(container, options = {}) {
    if (!container) throw new Error('MapEngine requires a DOM container element.');
    this.container = container;
    this.listeners = new Map();

    // Ensure container anchors stacked canvases cleanly
    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    container.style.overflow = 'hidden';
    container.style.touchAction = 'none';

    this.glCanvas = document.createElement('canvas');
    this.glCanvas.className = 'atlas-gl-canvas';
    Object.assign(this.glCanvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block',
    });

    this.ovCanvas = document.createElement('canvas');
    this.ovCanvas.className = 'atlas-overlay-canvas';
    Object.assign(this.ovCanvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none',
    });

    container.appendChild(this.glCanvas);
    container.appendChild(this.ovCanvas);

    this.camera = new MapCamera();
    try {
      this.renderer = new WebGLMapRenderer(this.glCanvas, {
        quality: options.quality,
        onContextLost: () => this._emit('contextLost', {}),
        onContextRestored: () => this._emit('contextRestored', {}),
      });
    } catch (error) {
      console.warn('ATLAS is using the 2D map because WebGL2 initialization failed.', error);
      // A shader failure can leave the canvas bound to a WebGL context.
      const replacement = this.glCanvas.cloneNode(false);
      this.glCanvas.replaceWith(replacement);
      this.glCanvas = replacement;
      this.renderer = new CanvasMapRenderer(replacement);
      this.camera.flat = true;
      this.camera.updateMatrices();
    }
    this.overlay = new CartographicOverlay2D(this.ovCanvas);

    this.world = null;

    this.state = {
      styleId: options.style || options.styleId || 'xianxia',
      mapMode: options.mode || options.mapMode || 'hybrid',
      timeOfDay: options.timeOfDay ?? 14.8,
      cloudDensity: options.cloudDensity ?? 0.50,
      windSpeed: options.windSpeed ?? 1.0,
      windAngle: options.windAngle ?? 0.38,
      reliefMultiplier: options.reliefMultiplier ?? 1.0,
      weather: options.weather ?? null,
      showClouds: options.showClouds !== false,
      showWeather: options.showWeather !== false,
      showBorders: options.showBorders !== false,
      showLabels: options.showLabels !== false,
      showRoutes: options.showRoutes !== false,
      fogOfWar: !!options.fogOfWar,
      elapsedSec: 0,
      hoveredProvinceIndex: 0,
      hoveredSettlementId: null,
      selectedProvinceIndex: 0,
      selectedRealmIndex: 0,
      selectedRealmId: null,
      selectedSettlementId: null,
      plannedRoute: null,
      // Host SDK custom overlays
      customMarkers: Array.isArray(options.markers) ? [...options.markers] : [],
      customPaths: Array.isArray(options.customPaths) ? [...options.customPaths] : [],
      customZones: Array.isArray(options.customZones) ? [...options.customZones] : [],
      overlayLayers: [],
    };

    // Pointer / touch / keyboard / lifecycle state
    this._keys = new Set();
    this._drag = null;
    this._touches = new Map();
    this._pinchPrev = null;
    this._lastHoverEmit = 0;
    this._lastHoverMarkerId = null;
    this._rafId = null;
    this._paceTimer = null;
    this._lastTs = 0;
    this._disposed = false;
    this._paused = !!options.paused;
    this._autoPauseOnHidden = options.autoPauseOnHidden !== false;
    this._lastZoomTier = null;
    this._wasMoving = false;

    this._bindEvents();
    this._resize();
    if (!this._paused) this._startLoop();
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  _emit(event, payload) {
    const fns = this.listeners.get(event);
    if (!fns) return;
    for (const fn of fns) {
      try { fn(payload); } catch (err) { console.error(err); }
    }
  }

  // ======================== WORLD LOADING & STRICT VALIDATION API ========================
  validateTextSpec(text, options = {}) {
    const blueprint = parseTextToBlueprint(text, options);
    return {
      valid: blueprint.validation.valid,
      missing: blueprint.validation.missing,
      blueprint,
    };
  }

  loadWorld(world, { applySuggestedStyle = false, resetCamera = true, mode = null } = {}) {
    this.world = world;

    const bp = world.blueprint;
    const styleChoice = bp?.style || bp?.suggestedStyle;
    if (applySuggestedStyle && styleChoice && MAP_STYLES[styleChoice]) {
      this.state.styleId = styleChoice;
    }
    if (bp?.climate) {
      this.state.timeOfDay = bp.climate.timeOfDay ?? this.state.timeOfDay;
      this.state.cloudDensity = bp.climate.cloudDensity ?? 0.50;
      this.state.weather = bp.climate.weather ?? 'clouds';
    }
    this.state.fogOfWar = !!world.fogEnabled;

    if (bp.visitedOnly) {
      this.state.mapMode = 'fog';
    } else if (mode) {
      this.state.mapMode = mode;
    } else if (world.fogEnabled) {
      this.state.mapMode = 'fog';
    } else if (world.geopolitics.realms.length === 0) {
      this.state.mapMode = 'terrain';
    } else if (this.state.mapMode === 'fog' || this.state.mapMode === 'terrain') {
      this.state.mapMode = 'hybrid';
    }

    // Reset selection cleanly
    this.state.hoveredProvinceIndex = 0;
    this.state.hoveredSettlementId = null;
    this.state.selectedProvinceIndex = 0;
    this.state.selectedSettlementId = null;
    this.state.plannedRoute = null;
    const firstRealm = world.geopolitics.realms[0] || null;
    this.state.selectedRealmId = firstRealm?.id || null;
    this.state.selectedRealmIndex = firstRealm?.index || 0;

    this.renderer.setWorld(world, this.state.selectedRealmId);
    if (resetCamera) {
      this.camera.setViewportDefaults();
      const start = world.geopolitics.settlements.find(s => s.isPlayerHere)
        || world.geopolitics.settlements.find(s => s.discovery === 'visited' || s.architecture === 'favela');
      if (world.terrain.islands?.length) this.camera.setState({ distance: 2.55, pitch: 1.36 });
      if (start && !bp.isAllSim && (bp.visitedOnly || start.architecture === 'favela')) {
        this.camera.flyToUV(start.x, start.y, {
          distance: start.architecture === 'favela' ? 0.30 : 0.36,
          pitch: 0.78, targetY: this._surfaceHeightAtUV(start.x, start.y),
        });
      }
    }

    this._emit('worldLoaded', { world, state: { ...this.state } });
    return world;
  }

  loadBlueprint(blueprint, options = {}) {
    const check = validateMapSpec(blueprint);
    if (!check.valid && !options.allowIncomplete) {
      this._emit('validationError', { blueprint, missing: check.missing });
      if (options.throwOnMissing) throw new MissingMapSpecError(check.missing);
      return { ok: false, missing: check.missing, blueprint };
    }
    const world = buildWorldFromBlueprint(blueprint, {
      size: options.size || 512,
      fogOfWar: !!options.fogOfWar,
    });
    this.loadWorld(world, {
      applySuggestedStyle: options.autoStyle !== false,
      resetCamera: options.resetCamera !== false,
      mode: options.mode || null,
    });
    return { ok: true, world, blueprint };
  }

  loadFromText(text, options = {}) {
    const blueprint = parseTextToBlueprint(text, options);
    if (!blueprint.validation.valid && !options.allowIncomplete) {
      this._emit('validationError', { blueprint, missing: blueprint.validation.missing });
      if (options.throwOnMissing) throw new MissingMapSpecError(blueprint.validation.missing);
      return { ok: false, missing: blueprint.validation.missing, blueprint };
    }
    const world = buildWorldFromBlueprint(blueprint, {
      size: options.size || 512,
      fogOfWar: !!options.fogOfWar,
    });
    this.loadWorld(world, {
      applySuggestedStyle: options.autoStyle !== false,
      resetCamera: options.resetCamera !== false,
      mode: options.mode || null,
    });
    return { ok: true, world, blueprint };
  }

  loadAllSim(allSimRunState, options = {}) {
    const world = fromAllSimState(allSimRunState, { size: options.size || 512, ...options });
    this.loadWorld(world, { applySuggestedStyle: options.autoStyle !== false, resetCamera: true });
    const playerLoc = world.geopolitics.settlements.find((s) => s.isPlayerHere);
    if (playerLoc && options.focusPlayer !== false) {
      const targetY = this._surfaceHeightAtUV(playerLoc.x, playerLoc.y);
      this.camera.flyToUV(playerLoc.x, playerLoc.y, { distance: 1.15, pitch: 0.88, targetY });
    }
    return world;
  }

  // Fast sub-5ms incremental turn sync for live host simulations (e.g. AllSim)!
  // Patches clock, Fog of War, player beacon, diplomacy & settlement ambient metrics without rebuilding terrain.
  syncAllSim(allSimRunState, options = {}) {
    if (!this.world) {
      const world = this.loadAllSim(allSimRunState, options);
      return { rebuilt: true, world, fogChanged: true, diplomacyChanged: true, timeOfDay: this.state.timeOfDay };
    }
    const res = syncAllSimWorld(this.world, allSimRunState, {
      actorId: options.actorId ?? null,
      visitedOnly: options.visitedOnly,
      fogOfWar: options.fogOfWar ?? this.state.fogOfWar,
      size: options.size || 512,
      style: options.style || this.state.styleId || 'warroom',
    });
    if (res.rebuilt) {
      this.loadWorld(res.world, {
        applySuggestedStyle: options.autoStyle !== false,
        resetCamera: options.resetCamera !== false,
      });
      const playerLoc = res.world.geopolitics.settlements.find((s) => s.isPlayerHere);
      if (playerLoc && options.focusPlayer !== false) {
        const targetY = this._surfaceHeightAtUV(playerLoc.x, playerLoc.y);
        this.camera.flyToUV(playerLoc.x, playerLoc.y, { distance: 1.15, pitch: 0.88, targetY });
      }
      return res;
    }

    this.state.timeOfDay = res.timeOfDay;
    this.state.fogOfWar = !!this.world.fogEnabled;
    if (res.fogChanged) {
      if (this.world.blueprint.visitedOnly) this.clearSelection();
      this.renderer.refreshPolitical(this.state.selectedRealmId);
    } else if (res.diplomacyChanged) {
      this.renderer.refreshDiplomacy(this.state.selectedRealmId);
    }
    if (options.focusPlayer) {
      const playerLoc = this.world.geopolitics.settlements.find((s) => s.isPlayerHere);
      if (playerLoc) {
        this.flyTo(playerLoc.x, playerLoc.y, { distance: options.focusDistance ?? 0.95, pitch: 0.84 });
      }
    }
    this._emit('worldUpdated', {
      world: this.world,
      state: { ...this.state },
      incremental: true,
      fogChanged: res.fogChanged,
      diplomacyChanged: res.diplomacyChanged,
    });
    return res;
  }

  // ======================== HOST-AUTHORITATIVE TERRITORY / DIPLOMACY UPDATES ========================
  // ATLAS never invents geopolitical changes itself; host simulations (e.g. AllSim) push authoritative updates here.
  updateTerritories(mutatorFn) {
    if (!this.world || typeof mutatorFn !== 'function') return;
    mutatorFn(this.world.geopolitics, this.world.terrain);
    recomputeBorderFields(this.world.geopolitics, this.world.terrain);
    this.renderer.refreshPolitical(this.state.selectedRealmId);
    this._emit('worldUpdated', { world: this.world, state: { ...this.state } });
  }

  updateRelations(realmId, relationsMap = {}) {
    if (!this.world) return;
    const realm = this.world.geopolitics.realms.find((r) => r.id === realmId);
    if (!realm) return;
    realm.relations = { ...(realm.relations || {}), ...relationsMap };
    recomputeBorderFields(this.world.geopolitics, this.world.terrain);
    this.renderer.refreshPolitical(this.state.selectedRealmId);
    this._emit('worldUpdated', { world: this.world, state: { ...this.state } });
  }

  // ======================== LIVE SETTINGS, PLUGINS & MODES API ========================
  registerStyle(styleDef) {
    return registerStyle(styleDef);
  }

  setStyle(styleId) {
    if (!MAP_STYLES[styleId]) return;
    this.state.styleId = styleId;
    this._emit('stateChange', { ...this.state });
  }

  setMode(modeId) {
    if (this.world?.blueprint.visitedOnly) return;
    this.state.mapMode = modeId;
    if (modeId === 'fog') {
      if (this.world && !this.world.blueprint?.isAllSim) {
        const anchorLoc = this.world.geopolitics.settlements.find((s) => s.kind === 'capital') || this.world.geopolitics.settlements[0];
        if (anchorLoc) {
          const connected = this.world.geopolitics.routes
            .filter((r) => r.fromId === anchorLoc.id || r.toId === anchorLoc.id)
            .map((r) => (r.fromId === anchorLoc.id ? r.toId : r.fromId));
          this.setFogOfWar([anchorLoc.id, ...connected], [anchorLoc.id], anchorLoc.id);
        }
      }
      this.state.fogOfWar = true;
    } else {
      this.state.fogOfWar = false;
    }
    this._emit('stateChange', { ...this.state });
  }

  setVisitedLocations(visitedIds, playerLocationId = null) {
    if (!this.world) return;
    applyVisits(this.world, visitedIds, playerLocationId);
    this.state.mapMode = 'fog';
    this.state.fogOfWar = true;
    this.clearSelection();
    this.renderer.refreshPolitical(this.state.selectedRealmId);
    this._emit('stateChange', { ...this.state });
  }

  visitLocation(id) {
    const places = this.world?.geopolitics.settlements;
    if (!id || !places?.some(s => s.id === id || s.children?.some(c => c.id === id))) return false;
    const history = this.world.blueprint.visitedIds || [];
    this.setVisitedLocations([...history, ...places.filter(s => s.discovery === 'visited').map(s => s.id)], id);
    return true;
  }

  setFogOfWar(knownIds, visitedIds = [], playerLocationId = null) {
    if (this.world?.blueprint.visitedOnly) return this.setVisitedLocations(visitedIds, playerLocationId);
    if (!this.world) return;
    this.world.fogField = computeFogField(this.world.terrain, this.world.geopolitics.settlements, {
      knownIds, visitedIds, playerLocationId,
    });
    const knownSet = new Set([...(knownIds || []), ...(visitedIds || [])]);
    const visitedSet = new Set(visitedIds || []);
    for (const s of this.world.geopolitics.settlements) {
      s.discovery = visitedSet.has(s.id) ? 'visited' : knownSet.has(s.id) ? 'known' : 'unknown';
    }
    this.renderer.refreshPolitical(this.state.selectedRealmId);
  }

  setTimeOfDay(hours) {
    this.state.timeOfDay = ((Number(hours) % 24) + 24) % 24;
    this._emit('stateChange', { ...this.state });
  }

  setCloudDensity(val) {
    this.state.cloudDensity = clamp(Number(val), 0, 1);
    this._emit('stateChange', { ...this.state });
  }

  setWindSpeed(val) {
    this.state.windSpeed = clamp(Number(val), 0, 3);
    this._emit('stateChange', { ...this.state });
  }

  setReliefMultiplier(val) {
    this.state.reliefMultiplier = clamp(Number(val), 0.25, 2.0);
    this._emit('stateChange', { ...this.state });
  }

  setWeather(weatherKey) {
    this.state.weather = weatherKey;
    this._emit('stateChange', { ...this.state });
  }

  setLayerFlags(flags = {}) {
    for (const k of ['showClouds', 'showWeather', 'showBorders', 'showLabels', 'showRoutes']) {
      if (flags[k] !== undefined) this.state[k] = !!flags[k];
    }
    this._emit('stateChange', { ...this.state });
  }

  // Reactive batch setter for frameworks (React, Vue, Svelte, Web Components)
  setOptions(patch = {}) {
    if (!patch || typeof patch !== 'object') return;
    const styleVal = patch.style ?? patch.styleId;
    if (styleVal && MAP_STYLES[styleVal]) this.state.styleId = styleVal;
    const modeVal = patch.mode ?? patch.mapMode;
    if (modeVal !== undefined && modeVal !== this.state.mapMode) {
      this.setMode(modeVal);
    }
    if (patch.timeOfDay !== undefined && Number.isFinite(Number(patch.timeOfDay))) {
      this.state.timeOfDay = ((Number(patch.timeOfDay) % 24) + 24) % 24;
    }
    if (patch.cloudDensity !== undefined) this.state.cloudDensity = clamp(Number(patch.cloudDensity), 0, 1);
    if (patch.windSpeed !== undefined) this.state.windSpeed = clamp(Number(patch.windSpeed), 0, 3);
    if (patch.windAngle !== undefined) this.state.windAngle = Number(patch.windAngle) || 0;
    if (patch.reliefMultiplier !== undefined) this.state.reliefMultiplier = clamp(Number(patch.reliefMultiplier), 0.25, 2.0);
    if (patch.weather !== undefined) this.state.weather = patch.weather;
    if (patch.fogOfWar !== undefined && !this.world?.blueprint.visitedOnly) this.state.fogOfWar = !!patch.fogOfWar;
    for (const k of ['showClouds', 'showWeather', 'showBorders', 'showLabels', 'showRoutes']) {
      if (patch[k] !== undefined) this.state[k] = !!patch[k];
    }
    if (patch.markers !== undefined) this.setMarkers(patch.markers);
    if (patch.customPaths !== undefined) this.setCustomPaths(patch.customPaths);
    if (patch.customZones !== undefined) this.setCustomZones(patch.customZones);
    if (patch.paused !== undefined) {
      if (patch.paused) this.pause();
      else this.resume();
    }
    this._emit('stateChange', { ...this.state });
  }

  // ======================== HOST CUSTOM MARKERS, PATHS, ZONES & LAYER PLUGINS ========================
  setMarkers(markers = []) {
    this.state.customMarkers = Array.isArray(markers) ? markers.map((m) => ({ ...m })) : [];
    return this.state.customMarkers;
  }

  addMarker(marker) {
    if (!marker) return null;
    const id = marker.id ?? `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = { ...marker, id };
    const idx = this.state.customMarkers.findIndex((m) => m.id === id);
    if (idx >= 0) this.state.customMarkers[idx] = entry;
    else this.state.customMarkers.push(entry);
    return entry;
  }

  removeMarker(id) {
    this.state.customMarkers = this.state.customMarkers.filter((m) => m.id !== id);
  }

  clearMarkers() {
    this.state.customMarkers = [];
  }

  setCustomPaths(paths = []) {
    this.state.customPaths = Array.isArray(paths) ? [...paths] : [];
    return this.state.customPaths;
  }

  setCustomZones(zones = []) {
    this.state.customZones = Array.isArray(zones) ? [...zones] : [];
    return this.state.customZones;
  }

  addOverlayLayer(id, renderFn, { order = 0 } = {}) {
    if (!id || typeof renderFn !== 'function') return () => {};
    this.removeOverlayLayer(id);
    this.state.overlayLayers.push({ id, render: renderFn, order });
    this.state.overlayLayers.sort((a, b) => (a.order || 0) - (b.order || 0));
    return () => this.removeOverlayLayer(id);
  }

  removeOverlayLayer(id) {
    this.state.overlayLayers = this.state.overlayLayers.filter((l) => l.id !== id);
  }

  // ======================== LIFECYCLE / BATTERY CONTROLS ========================
  get isPaused() {
    return this._paused;
  }

  pause() {
    if (this._paused) return;
    this._paused = true;
    this._stopLoop();
    this._emit('paused', { paused: true });
  }

  resume() {
    if (!this._paused || this._disposed) return;
    this._paused = false;
    this._lastTs = 0;
    if (!(this._autoPauseOnHidden && typeof document !== 'undefined' && document.hidden)) {
      this._startLoop();
    }
    this._emit('paused', { paused: false });
  }

  // ======================== CAMERA & NAVIGATION API ========================
  _surfaceHeightAtUV(u, v) {
    if (!this.world) return 0.03;
    const { terrain } = this.world;
    const style = MAP_STYLES[this.state.styleId] || MAP_STYLES.skyrim;
    const reliefScale = this.camera.flat ? 0 : style.reliefScale * (this.state.reliefMultiplier ?? 1.0);
    const e = terrain.sampleElevation(clamp(u, 0, 1), clamp(v, 0, 1));
    const alt = Math.max(0, (e - terrain.seaLevel) / Math.max(0.001, 1 - terrain.seaLevel));
    return (alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0) + 0.015;
  }

  flyTo(u, v, { distance = 0.56, pitch = 0.72, yaw = null } = {}) {
    const cu = clamp(u, 0.02, 0.98);
    const cv = clamp(v, 0.02, 0.98);
    const targetY = this._surfaceHeightAtUV(cu, cv);
    this.camera.flyToUV(cu, cv, { distance, pitch, yaw, targetY });
  }

  getCameraState() {
    return this.camera.getState();
  }

  setCameraState(cam = {}, opts = {}) {
    this.camera.setState(cam, opts);
  }

  getCenterTelemetry() {
    if (!this.world) return null;
    const { terrain, geopolitics } = this.world;
    const u = clamp((this.camera.targetX + 1) * 0.5, 0, 1);
    const v = clamp((this.camera.targetZ + 1) * 0.5, 0, 1);
    const px = clamp(Math.round(u * (terrain.width - 1)), 0, terrain.width - 1);
    const py = clamp(Math.round(v * (terrain.height - 1)), 0, terrain.height - 1);
    const idx = py * terrain.width + px;
    const lat = (0.5 - v) * 110;
    const lon = (u - 0.5) * 160;

    const fogActive = this.state.mapMode === 'fog' || !!this.state.fogOfWar;
    if (fogActive && this.world.fogField && this.world.fogField[idx] < 0.25) {
      return {
        u, v, lat, lon,
        elevationMeters: 0,
        biomeName: 'Terra Incognita',
        shrouded: true,
        province: null,
        realm: null,
      };
    }

    const elev = terrain.elevation[idx];
    const altM = elev > terrain.seaLevel
      ? Math.round(((elev - terrain.seaLevel) / Math.max(0.001, 1 - terrain.seaLevel)) * 4800)
      : Math.round(((elev - terrain.seaLevel) / Math.max(0.001, terrain.seaLevel)) * 1800);
    const provIdx = geopolitics.provinceMap[idx];
    const province = provIdx > 0 && !this.world.blueprint.visitedOnly ? geopolitics.provinces[provIdx - 1] : null;
    const realm = province ? geopolitics.realms.find((r) => r.id === province.realmId) : null;

    return {
      u, v, lat, lon,
      elevationMeters: altM,
      biomeName: BIOME_NAMES[terrain.biome[idx]] || 'Open Sea',
      shrouded: false,
      province,
      realm,
    };
  }

  flyToSettlement(settlementId, distance = null) {
    const s = this.world?.geopolitics.settlements.find((x) => x.id === settlementId);
    if (!s || (this.world.blueprint.visitedOnly && s.discovery !== 'visited')) return;
    this.selectSettlement(s.id);
    const targetDist = distance ?? (s.tier === 2 ? 0.24 : 0.31);
    const targetPitch = targetDist < 0.36 ? 0.78 : 0.68;
    const targetY = this._surfaceHeightAtUV(s.x, s.y);
    this.camera.flyToUV(s.x, s.y, { distance: targetDist, pitch: targetPitch, targetY });
  }

  flyToRealm(realmId, distance = 0.92) {
    if (this.world?.blueprint.visitedOnly) return;
    const r = this.world?.geopolitics.realms.find((x) => x.id === realmId);
    if (!r) return;
    this.selectRealm(r.id);
    const lx = r.label?.x ?? r.anchor?.x ?? 0.5;
    const ly = r.label?.y ?? r.anchor?.y ?? 0.5;
    const targetY = this._surfaceHeightAtUV(lx, ly);
    this.camera.flyToUV(lx, ly, { distance, pitch: 0.86, targetY });
  }

  zoomIn() { this.camera.zoomByFactor(0.76); }
  zoomOut() { this.camera.zoomByFactor(1.32); }
  resetView() { this.camera.setViewportDefaults(); }
  resetNorth() { this.camera.resetNorth(); }
  adjustPitch(deltaRad) {
    this.camera.goalPitch = clamp(this.camera.goalPitch + deltaRad, this.camera.minPitch, this.camera.maxPitch);
    this.camera.autoTilt = false;
  }

  // ======================== SELECTION & ROUTE PLANNER ========================
  selectSettlement(settlementId) {
    const s = this.world?.geopolitics.settlements.find((x) => x.id === settlementId) || null;
    if (this.world?.blueprint.visitedOnly && s?.discovery !== 'visited') return;
    this.state.selectedSettlementId = s?.id || null;
    this.state.selectedProvinceIndex = s?.provinceIndex || 0;
    const realm = s ? this.world.geopolitics.realms.find((r) => r.id === s.realmId) : null;
    if (realm) {
      this.state.selectedRealmId = realm.id;
      this.state.selectedRealmIndex = realm.index;
      this.renderer.refreshDiplomacy(realm.id);
    }
    const prov = s?.provinceIndex && !this.world.blueprint.visitedOnly ? this.world.geopolitics.provinces[s.provinceIndex - 1] : null;
    this._emit('select', { kind: 'settlement', settlement: s, province: prov, realm });
  }

  selectProvince(provIndex) {
    if (this.world?.blueprint.visitedOnly) return;
    if (!this.world || !provIndex) {
      this.clearSelection();
      return;
    }
    const prov = this.world.geopolitics.provinces[provIndex - 1] || null;
    const realm = prov ? this.world.geopolitics.realms.find((r) => r.id === prov.realmId) : null;
    const settlement = prov?.capitalSettlementId
      ? this.world.geopolitics.settlements.find((s) => s.id === prov.capitalSettlementId)
      : null;

    this.state.selectedProvinceIndex = prov?.index || 0;
    this.state.selectedSettlementId = settlement?.id || null;
    if (realm) {
      this.state.selectedRealmId = realm.id;
      this.state.selectedRealmIndex = realm.index;
      this.renderer.refreshDiplomacy(realm.id);
    }
    this._emit('select', { kind: settlement ? 'settlement' : 'province', settlement, province: prov, realm });
  }

  selectRealm(realmId) {
    if (this.world?.blueprint.visitedOnly) return;
    const realm = this.world?.geopolitics.realms.find((r) => r.id === realmId) || null;
    this.state.selectedRealmId = realm?.id || null;
    this.state.selectedRealmIndex = realm?.index || 0;
    this.state.selectedProvinceIndex = 0;
    this.state.selectedSettlementId = null;
    this.renderer.refreshDiplomacy(this.state.selectedRealmId);
    this._emit('select', { kind: 'realm', settlement: null, province: null, realm });
  }

  clearSelection() {
    this.state.selectedProvinceIndex = 0;
    this.state.selectedSettlementId = null;
    this.state.plannedRoute = null;
    this.renderer.refreshRoutes(null);
    this._emit('select', { kind: 'none', settlement: null, province: null, realm: null });
  }

  planRoute(fromSettlementId, toSettlementId) {
    if (!this.world) return null;
    if (!fromSettlementId || !toSettlementId || fromSettlementId === toSettlementId) {
      this.state.plannedRoute = null;
      this.renderer.refreshRoutes(null);
      this._emit('routePlanned', null);
      return null;
    }
    const res = this.world.geopolitics.findShortestSettlementPath(fromSettlementId, toSettlementId, this.world.blueprint.visitedOnly);
    this.state.plannedRoute = res;
    this.renderer.refreshRoutes(res?.routes || null);
    this._emit('routePlanned', res);
    return res;
  }

  clearRoute() {
    this.state.plannedRoute = null;
    this.renderer.refreshRoutes(null);
    this._emit('routePlanned', null);
  }

  // ======================== EXPORTS ========================
  exportPNG() {
    this.renderer.render(this.camera, this.state);
    this.overlay.render(this.camera, this.world, this.state);

    const out = document.createElement('canvas');
    out.width = this.glCanvas.width;
    out.height = this.glCanvas.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(this.glCanvas, 0, 0);
    ctx.drawImage(this.ovCanvas, 0, 0);

    const title = this.world?.blueprint?.title || 'ATLAS';
    const style = MAP_STYLES[this.state.styleId] || MAP_STYLES.skyrim;
    const scale = this.renderer.dpr;
    ctx.save();
    ctx.font = `700 ${Math.round(18 * scale)}px "Cinzel", Georgia, serif`;
    ctx.fillStyle = style.overlay.labelColor;
    ctx.strokeStyle = style.overlay.labelStroke;
    ctx.lineWidth = 4 * scale;
    ctx.strokeText(title.toUpperCase(), 24 * scale, out.height - 28 * scale);
    ctx.fillText(title.toUpperCase(), 24 * scale, out.height - 28 * scale);
    ctx.restore();

    return out.toDataURL('image/png');
  }

  exportBlueprintJSON() {
    if (!this.world) return '{}';
    const { blueprint, geopolitics } = this.world;
    return JSON.stringify({
      engine: 'ATLAS Map-Generator v2.0 (Strict Zero-Invention)',
      style: this.state.styleId,
      mode: this.state.mapMode,
      blueprint: { ...blueprint, validation: undefined },
      summary: {
        realms: geopolitics.realms.map((r) => ({
          id: r.id, name: r.name, government: r.government, color: r.color,
          provinces: r.provinceCount, relations: r.relations,
        })),
        settlements: geopolitics.settlements.map((s) => ({
          id: s.id, name: s.name, kind: s.kind, realmId: s.realmId, x: +s.x.toFixed(4), y: +s.y.toFixed(4),
          ...(s.population !== null && s.population !== undefined ? { population: s.population } : {}),
        })),
        routeCount: geopolitics.routes.length,
      },
    }, null, 2);
  }

  // ======================== INTERNAL EVENTS & RENDER LOOP ========================
  _resize() {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.camera.resize(w, h);
    this.renderer.resize(w, h, dpr);
    this.overlay.resize(w, h, dpr);
  }

  _pickAt(clientX, clientY) {
    if (!this.world) return null;
    const rect = this.glCanvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;

    const marker = this.overlay.hitTestMarker(sx, sy, 20);
    let settlement = this.overlay.hitTestSettlement(sx, sy, 20);
    if (this.world.blueprint.visitedOnly && settlement?.discovery !== 'visited') settlement = null;

    const style = MAP_STYLES[this.state.styleId] || MAP_STYLES.skyrim;
    const reliefScale = this.camera.flat ? 0 : style.reliefScale * (this.state.reliefMultiplier ?? 1.0);
    const hit = this.camera.screenToTerrain(sx, sy, this.world.terrain, reliefScale);
    if (!hit) return { sx, sy, marker, settlement, hit: null, province: null, realm: null, shrouded: false };

    const { terrain, geopolitics } = this.world;
    const px = clamp(Math.round(hit.u * (terrain.width - 1)), 0, terrain.width - 1);
    const py = clamp(Math.round(hit.v * (terrain.height - 1)), 0, terrain.height - 1);
    const idx = py * terrain.width + px;
    const lat = (0.5 - hit.v) * 110;
    const lon = (hit.u - 0.5) * 160;

    // Sacred Information Firewall (e.g. AllSim): NEVER leak undiscovered territories, biomes, or settlements under Fog of War!
    const fogActive = this.state.mapMode === 'fog' || !!this.state.fogOfWar;
    if (fogActive && this.world.fogField && this.world.fogField[idx] < 0.25) {
      return {
        sx, sy,
        marker: null,
        settlement: null,
        hit: this.world.blueprint.visitedOnly ? null : hit,
        province: null,
        realm: null,
        elevationMeters: 0,
        biomeName: 'Terra Incognita',
        shrouded: true,
        lat,
        lon,
      };
    }

    const provIdx = geopolitics.provinceMap[idx];
    const province = provIdx > 0 && !this.world.blueprint.visitedOnly ? geopolitics.provinces[provIdx - 1] : null;
    const realm = province ? geopolitics.realms.find((r) => r.id === province.realmId) : null;
    const altM = hit.elevation > terrain.seaLevel
      ? Math.round(((hit.elevation - terrain.seaLevel) / Math.max(0.001, 1 - terrain.seaLevel)) * 4800)
      : Math.round(((hit.elevation - terrain.seaLevel) / Math.max(0.001, terrain.seaLevel)) * 1800);

    return {
      sx, sy, marker, settlement, hit, province, realm,
      elevationMeters: altM,
      biomeName: BIOME_NAMES[terrain.biome[idx]] || 'Open Sea',
      shrouded: false,
      lat,
      lon,
    };
  }

  _bindEvents() {
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.container);

    const el = this.glCanvas;

    this._onContextMenu = (e) => e.preventDefault();
    el.addEventListener('contextmenu', this._onContextMenu);

    this._onPointerDown = (e) => {
      el.setPointerCapture(e.pointerId);
      this.camera.stopMomentum();
      this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this._touches.size === 1) {
        const mode = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'orbit' : 'pan';
        this._drag = {
          pointerId: e.pointerId,
          mode,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          lastTime: performance.now(),
          vx: 0,
          vy: 0,
          moved: false,
        };
      } else if (this._touches.size === 2) {
        const pts = [...this._touches.values()];
        this._pinchPrev = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          angle: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x),
          midX: (pts[0].x + pts[1].x) * 0.5,
          midY: (pts[0].y + pts[1].y) * 0.5,
        };
        this._drag = null;
      }
    };

    this._onPointerMove = (e) => {
      if (this._touches.has(e.pointerId)) {
        this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this._touches.size === 2 && this._pinchPrev) {
        const pts = [...this._touches.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;

        const rect = el.getBoundingClientRect();
        this.camera.zoomByFactor(this._pinchPrev.dist / dist, midX - rect.left, midY - rect.top);
        const dAng = angle - this._pinchPrev.angle;
        if (Math.abs(dAng) < 0.8) this.camera.goalYaw += dAng;
        const dMidY = midY - this._pinchPrev.midY;
        this.camera.orbitByScreenDelta(0, dMidY * 0.5);

        this._pinchPrev = { dist, angle, midX, midY };
        return;
      }

      if (this._drag && this._drag.pointerId === e.pointerId) {
        const now = performance.now();
        const dx = e.clientX - this._drag.lastX;
        const dy = e.clientY - this._drag.lastY;
        const dtSec = Math.max(0.004, (now - this._drag.lastTime) / 1000);
        if (Math.hypot(e.clientX - this._drag.startX, e.clientY - this._drag.startY) > 4) {
          this._drag.moved = true;
        }
        if (this._drag.mode === 'orbit') {
          this.camera.orbitByScreenDelta(dx, dy);
        } else {
          this.camera.panByScreenDelta(dx, dy);
          // Smooth instantaneous drag velocity for tactile AAA flick inertia
          this._drag.vx = this._drag.vx * 0.52 + (dx / dtSec) * 0.48;
          this._drag.vy = this._drag.vy * 0.52 + (dy / dtSec) * 0.48;
        }
        this._drag.lastX = e.clientX;
        this._drag.lastY = e.clientY;
        this._drag.lastTime = now;
        return;
      }

      const now = performance.now();
      if (now - this._lastHoverEmit > 28) {
        this._lastHoverEmit = now;
        const info = this._pickAt(e.clientX, e.clientY);
        this.state.hoveredProvinceIndex = info?.province?.index || 0;
        this.state.hoveredSettlementId = info?.settlement?.id || null;
        el.style.cursor = (info?.marker || info?.settlement) ? 'pointer' : info?.province ? 'grab' : 'default';

        const nextMarkerId = info?.marker?.id ?? null;
        if (nextMarkerId !== this._lastHoverMarkerId) {
          this._lastHoverMarkerId = nextMarkerId;
          this._emit('markerHover', { marker: info?.marker || null, info });
        }
        this._emit('hover', info);
      }
    };

    this._onPointerUp = (e) => {
      this._touches.delete(e.pointerId);
      if (this._touches.size < 2) this._pinchPrev = null;

      if (this._drag && this._drag.pointerId === e.pointerId) {
        const drag = this._drag;
        this._drag = null;
        const wasClick = !drag.moved && e.button === 0;
        if (wasClick) {
          const info = this._pickAt(e.clientX, e.clientY);
          if (info?.marker) {
            this._emit('markerClick', { marker: info.marker, info });
          } else if (info?.settlement) {
            this.selectSettlement(info.settlement.id);
          } else if (info?.province) {
            this.selectProvince(info.province.index);
          } else {
            this.clearSelection();
          }
        } else if (drag.moved && drag.mode === 'pan') {
          const ageMs = performance.now() - drag.lastTime;
          if (ageMs < 90 && Math.hypot(drag.vx, drag.vy) > 45) {
            this.camera.addPanMomentum(drag.vx, drag.vy);
          }
        }
      }
    };

    this._onDblClick = (e) => {
      const info = this._pickAt(e.clientX, e.clientY);
      if (info?.settlement) {
        this.flyToSettlement(info.settlement.id, info.settlement.tier === 2 ? 0.22 : 0.28);
      } else if (info?.hit) {
        const targetY = this._surfaceHeightAtUV(info.hit.u, info.hit.v);
        this.camera.flyToUV(info.hit.u, info.hit.v, { distance: Math.max(0.20, this.camera.distance * 0.52), pitch: 0.72, targetY });
      }
    };

    this._onWheel = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = Math.exp(clamp(e.deltaY, -160, 160) * 0.0018);
      this.camera.zoomByFactor(factor, e.clientX - rect.left, e.clientY - rect.top);
    };

    this._onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      this._keys.add(k);
      if (k === 'r') this.resetView();
      else if (k === '=' || k === '+') this.zoomIn();
      else if (k === '-' || k === '_') this.zoomOut();
    };
    this._onKeyUp = (e) => this._keys.delete(e.key.toLowerCase());

    this._onVisibilityChange = () => {
      if (!this._autoPauseOnHidden || this._disposed) return;
      if (document.hidden) {
        this._stopLoop();
      } else if (!this._paused) {
        this._lastTs = 0;
        this._startLoop();
      }
    };

    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointercancel', this._onPointerUp);
    el.addEventListener('dblclick', this._onDblClick);
    el.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  _stopLoop() {
    if (this._paceTimer) { clearTimeout(this._paceTimer); this._paceTimer = null; }
    if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
  }

  _startLoop() {
    if (this._disposed || this._paused || this._rafId || this._paceTimer) return;

    const scheduleNext = (delayMs) => {
      if (this._disposed || this._paused) return;
      if (this._autoPauseOnHidden && typeof document !== 'undefined' && document.hidden) return;
      if (delayMs > 0) {
        this._paceTimer = setTimeout(() => {
          this._paceTimer = null;
          if (!this._disposed && !this._paused) this._rafId = requestAnimationFrame(tick);
        }, delayMs);
      } else {
        this._rafId = requestAnimationFrame(tick);
      }
    };

    const tick = (ts) => {
      this._rafId = null;
      if (this._disposed || this._paused) return;
      if (this._autoPauseOnHidden && typeof document !== 'undefined' && document.hidden) return;

      const t0 = performance.now();
      const maxDt = this.renderer.isSoftware ? 0.28 : 0.08;
      const dt = this._lastTs ? Math.min(maxDt, (ts - this._lastTs) / 1000) : 0.016;
      this._lastTs = ts;
      this.state.elapsedSec += dt;

      const panSpeed = 420 * dt;
      if (this._keys.has('w') || this._keys.has('arrowup')) this.camera.panByScreenDelta(0, panSpeed);
      if (this._keys.has('s') || this._keys.has('arrowdown')) this.camera.panByScreenDelta(0, -panSpeed);
      if (this._keys.has('a') || this._keys.has('arrowleft')) this.camera.panByScreenDelta(panSpeed, 0);
      if (this._keys.has('d') || this._keys.has('arrowright')) this.camera.panByScreenDelta(-panSpeed, 0);
      if (this._keys.has('q')) this.camera.goalYaw -= 1.4 * dt;
      if (this._keys.has('e')) this.camera.goalYaw += 1.4 * dt;

      // Gently glide camera focus height over terrain elevation when zoomed in (prevents clipping into mountain peaks!)
      if (this.world) {
        const focusU = clamp((this.camera.goalX + 1) * 0.5, 0, 1);
        const focusV = clamp((this.camera.goalZ + 1) * 0.5, 0, 1);
        const surfY = this._surfaceHeightAtUV(focusU, focusV);
        const blend = clamp((this.camera.zoomNormalized - 0.18) / 0.35, 0, 1);
        this.camera.goalTargetY = 0.03 * (1 - blend) + surfY * blend;
      }

      this.camera.step(dt);

      const zoom = this.camera.zoomNormalized;
      const tier = getZoomTierName(zoom);
      if (tier !== this._lastZoomTier) {
        this._lastZoomTier = tier;
        this._emit('zoomTierChange', { tier, zoom, distance: this.camera.distance });
      }

      const movingNow = this.camera.isMoving;
      if (this._wasMoving && !movingNow) {
        this._emit('cameraIdle', this.camera.getState());
      }
      this._wasMoving = movingNow;

      if (this.world) {
        this.renderer.render(this.camera, this.state);
        this.overlay.render(this.camera, this.world, this.state);
        this._emit('frame', {
          yaw: this.camera.yaw,
          pitch: this.camera.pitch,
          distance: this.camera.distance,
          zoom,
          tier,
        });
      }

      const frameMs = performance.now() - t0;
      const yieldMs = this.renderer.isSoftware || frameMs > 30 ? Math.min(240, Math.max(120, frameMs * 1.4)) : 0;
      scheduleNext(yieldMs);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this._disposed = true;
    this._stopLoop();
    this._ro?.disconnect();
    const el = this.glCanvas;
    el.removeEventListener('contextmenu', this._onContextMenu);
    el.removeEventListener('pointerdown', this._onPointerDown);
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerup', this._onPointerUp);
    el.removeEventListener('pointercancel', this._onPointerUp);
    el.removeEventListener('dblclick', this._onDblClick);
    el.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.renderer.dispose();
    this.glCanvas.remove();
    this.ovCanvas.remove();
  }
}

function createMapEngine(container, options = {}) {
  return new MapEngine(container, options);
}



// ======== src/sdk/atlas-element.js ========
// Native Shadow-DOM Web Component (<atlas-map>) for Universal Drop-In Embedding!
// Works with zero build step in vanilla HTML, AllSim (Capacitor/Android WebView), React, Vue, Svelte, or Lit.
// Complete CSS isolation via Shadow DOM + full reactive attributes, JS properties, and bubbling CustomEvents.

const BaseHTMLElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

const SHADOW_STYLES = `
:host {
  display: block;
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 200px;
  contain: layout style size;
  background: #0d141d;
  overflow: hidden;
}
.atlas-host-stage {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.atlas-mini-controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 4;
  display: none;
  flex-direction: column;
  gap: 6px;
}
:host([controls]) .atlas-mini-controls {
  display: flex;
}
.atlas-mini-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid rgba(212, 175, 106, 0.36);
  background: rgba(12, 18, 28, 0.78);
  color: #f3e6c8;
  font: 600 14px/1 system-ui, -apple-system, sans-serif;
  cursor: pointer;
  display: grid;
  place-items: center;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.atlas-mini-btn:hover {
  background: rgba(24, 34, 48, 0.92);
  border-color: rgba(226, 192, 126, 0.72);
}
.atlas-mini-btn:active {
  transform: scale(0.94);
}
`;

const BOOL_ATTRS = new Set([
  'fog-of-war',
  'show-borders',
  'show-labels',
  'show-routes',
  'show-clouds',
  'paused',
  'controls',
]);

const WORLD_SPEC_ATTRS = new Set([
  'prompt',
  'landform',
  'climate',
  'scope',
  'urban-density',
  'relief',
  'seed',
]);

function parseBoolAttr(raw, defaultWhenPresent = true) {
  if (raw === null || raw === undefined) return false;
  const s = String(raw).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  if (s === 'true' || s === '1' || s === 'yes' || s === 'on' || s === '') return defaultWhenPresent;
  return defaultWhenPresent;
}

class AtlasMapElement extends BaseHTMLElement {
  static get observedAttributes() {
    return [
      'style-id',
      'mode',
      'prompt',
      'landform',
      'climate',
      'scope',
      'urban-density',
      'relief',
      'seed',
      'time-of-day',
      'cloud-density',
      'wind-speed',
      'weather',
      'fog-of-war',
      'show-borders',
      'show-labels',
      'show-routes',
      'show-clouds',
      'paused',
      'controls',
    ];
  }

  constructor() {
    super();
    this._engine = null;
    this._stageEl = null;
    this._pendingAllSim = null;
    this._pendingAllSimOpts = null;
    this._pendingMarkers = null;
    this._pendingPaths = null;
    this._pendingZones = null;
    this._promptTimer = null;

    if (typeof this.attachShadow === 'function') {
      const root = this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = SHADOW_STYLES;
      root.appendChild(style);

      const stage = document.createElement('div');
      stage.className = 'atlas-host-stage';
      root.appendChild(stage);
      this._stageEl = stage;

      const ctrls = document.createElement('div');
      ctrls.className = 'atlas-mini-controls';
      ctrls.setAttribute('part', 'controls');
      ctrls.innerHTML = [
        '<button type="button" class="atlas-mini-btn" data-act="zoomIn" title="Zoom In" aria-label="Zoom In">+</button>',
        '<button type="button" class="atlas-mini-btn" data-act="zoomOut" title="Zoom Out" aria-label="Zoom Out">−</button>',
        '<button type="button" class="atlas-mini-btn" data-act="resetNorth" title="Reset North" aria-label="Reset North">N</button>',
        '<button type="button" class="atlas-mini-btn" data-act="resetView" title="Reset View" aria-label="Reset View">⟲</button>',
      ].join('');
      ctrls.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('button[data-act]');
        const act = btn?.dataset?.act;
        if (act && typeof this._engine?.[act] === 'function') this._engine[act]();
      });
      root.appendChild(ctrls);
    }
  }

  connectedCallback() {
    if (this._engine || !this._stageEl) return;

    const opts = this._readInitialOptions();
    this._engine = new MapEngine(this._stageEl, opts);

    // Bridge MapEngine events to bubbling composed CustomEvents
    const bridge = (engineEvent, domEvent) => {
      this._engine.on(engineEvent, (detail) => {
        this.dispatchEvent(new CustomEvent(domEvent, {
          detail,
          bubbles: true,
          composed: true,
        }));
      });
    };
    bridge('worldLoaded', 'atlas-world-loaded');
    bridge('worldUpdated', 'atlas-world-updated');
    bridge('select', 'atlas-select');
    bridge('hover', 'atlas-hover');
    bridge('markerClick', 'atlas-marker-click');
    bridge('markerHover', 'atlas-marker-hover');
    bridge('routePlanned', 'atlas-route-planned');
    bridge('zoomTierChange', 'atlas-zoom-tier');
    bridge('cameraIdle', 'atlas-camera-idle');
    bridge('validationError', 'atlas-validation-error');
    bridge('contextLost', 'atlas-context-lost');
    bridge('contextRestored', 'atlas-context-restored');

    if (this._pendingMarkers) {
      this._engine.setMarkers(this._pendingMarkers);
      this._pendingMarkers = null;
    }
    if (this._pendingPaths) {
      this._engine.setCustomPaths(this._pendingPaths);
      this._pendingPaths = null;
    }
    if (this._pendingZones) {
      this._engine.setCustomZones(this._pendingZones);
      this._pendingZones = null;
    }

    if (this._pendingAllSim) {
      const s = this._pendingAllSim;
      const o = this._pendingAllSimOpts || {};
      this._pendingAllSim = null;
      this._pendingAllSimOpts = null;
      this._engine.syncAllSim(s, o);
    } else if (this.hasAttribute('prompt')) {
      this._loadFromAttributes();
    }

    this.dispatchEvent(new CustomEvent('atlas-ready', {
      detail: { engine: this._engine },
      bubbles: true,
      composed: true,
    }));
  }

  disconnectedCallback() {
    if (this._promptTimer) {
      clearTimeout(this._promptTimer);
      this._promptTimer = null;
    }
    if (this._engine) {
      this._engine.dispose();
      this._engine = null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal || !this._engine) return;

    if (WORLD_SPEC_ATTRS.has(name)) {
      if (this._promptTimer) clearTimeout(this._promptTimer);
      this._promptTimer = setTimeout(() => {
        this._promptTimer = null;
        if (this._engine && this.hasAttribute('prompt')) this._loadFromAttributes();
      }, 0);
      return;
    }

    const patch = {};
    if (name === 'style-id') patch.style = newVal;
    else if (name === 'mode') patch.mode = newVal;
    else if (name === 'time-of-day' && newVal !== null) patch.timeOfDay = Number(newVal);
    else if (name === 'cloud-density' && newVal !== null) patch.cloudDensity = Number(newVal);
    else if (name === 'wind-speed' && newVal !== null) patch.windSpeed = Number(newVal);
    else if (name === 'weather') patch.weather = newVal || null;
    else if (name === 'fog-of-war') patch.fogOfWar = parseBoolAttr(newVal);
    else if (name === 'show-borders') patch.showBorders = newVal === null ? true : parseBoolAttr(newVal);
    else if (name === 'show-labels') patch.showLabels = newVal === null ? true : parseBoolAttr(newVal);
    else if (name === 'show-routes') patch.showRoutes = newVal === null ? true : parseBoolAttr(newVal);
    else if (name === 'show-clouds') patch.showClouds = newVal === null ? true : parseBoolAttr(newVal);
    else if (name === 'paused') patch.paused = parseBoolAttr(newVal);

    if (Object.keys(patch).length > 0) {
      this._engine.setOptions(patch);
    }
  }

  _readInitialOptions() {
    const opts = {};
    if (this.hasAttribute('style-id')) opts.style = this.getAttribute('style-id');
    if (this.hasAttribute('mode')) opts.mode = this.getAttribute('mode');
    if (this.hasAttribute('time-of-day')) opts.timeOfDay = Number(this.getAttribute('time-of-day'));
    if (this.hasAttribute('cloud-density')) opts.cloudDensity = Number(this.getAttribute('cloud-density'));
    if (this.hasAttribute('wind-speed')) opts.windSpeed = Number(this.getAttribute('wind-speed'));
    if (this.hasAttribute('weather')) opts.weather = this.getAttribute('weather');
    if (this.hasAttribute('fog-of-war')) opts.fogOfWar = parseBoolAttr(this.getAttribute('fog-of-war'));
    if (this.hasAttribute('show-borders')) opts.showBorders = parseBoolAttr(this.getAttribute('show-borders'));
    if (this.hasAttribute('show-labels')) opts.showLabels = parseBoolAttr(this.getAttribute('show-labels'));
    if (this.hasAttribute('show-routes')) opts.showRoutes = parseBoolAttr(this.getAttribute('show-routes'));
    if (this.hasAttribute('show-clouds')) opts.showClouds = parseBoolAttr(this.getAttribute('show-clouds'));
    if (this.hasAttribute('paused')) opts.paused = parseBoolAttr(this.getAttribute('paused'));
    return opts;
  }

  _loadFromAttributes() {
    if (!this._engine) return null;
    const text = this.getAttribute('prompt') || '';
    const opts = {
      style: this.getAttribute('style-id') || undefined,
      landform: this.getAttribute('landform') || undefined,
      climateId: this.getAttribute('climate') || undefined,
      scope: this.getAttribute('scope') || undefined,
      urbanDensity: this.getAttribute('urban-density') || undefined,
      reliefProfile: this.getAttribute('relief') || undefined,
      seed: this.hasAttribute('seed') ? Number(this.getAttribute('seed')) : undefined,
      fogOfWar: this.hasAttribute('fog-of-war') ? parseBoolAttr(this.getAttribute('fog-of-war')) : false,
      autoStyle: !this.hasAttribute('style-id'),
    };
    return this._engine.loadFromText(text, opts);
  }

  // ======================== REACTIVE PROPERTIES ========================
  get engine() {
    return this._engine;
  }

  get world() {
    return this._engine?.world ?? null;
  }

  set allsim(runState) {
    if (!runState) return;
    if (this._engine) {
      this._engine.syncAllSim(runState);
    } else {
      this._pendingAllSim = runState;
    }
  }

  set markers(arr) {
    if (this._engine) this._engine.setMarkers(arr);
    else this._pendingMarkers = Array.isArray(arr) ? [...arr] : [];
  }

  get markers() {
    return this._engine ? this._engine.state.customMarkers : (this._pendingMarkers || []);
  }

  set customPaths(arr) {
    if (this._engine) this._engine.setCustomPaths(arr);
    else this._pendingPaths = Array.isArray(arr) ? [...arr] : [];
  }

  set customZones(arr) {
    if (this._engine) this._engine.setCustomZones(arr);
    else this._pendingZones = Array.isArray(arr) ? [...arr] : [];
  }

  // ======================== DIRECT SDK FORWARDERS ========================
  loadFromText(text, options) { return this._engine?.loadFromText(text, options) ?? null; }
  setVisitedLocations(ids, playerId) { this._engine?.setVisitedLocations(ids, playerId); }
  visitLocation(id) { return this._engine?.visitLocation(id) ?? false; }
  loadBlueprint(bp, options) { return this._engine?.loadBlueprint(bp, options) ?? null; }
  loadAllSim(S, options) {
    if (!this._engine) {
      this._pendingAllSim = S;
      this._pendingAllSimOpts = options;
      return null;
    }
    return this._engine.loadAllSim(S, options);
  }
  syncAllSim(S, options) {
    if (!this._engine) {
      this._pendingAllSim = S;
      this._pendingAllSimOpts = options;
      return null;
    }
    return this._engine.syncAllSim(S, options);
  }
  setOptions(patch) { return this._engine?.setOptions(patch); }
  setMarkers(arr) { this.markers = arr; return this.markers; }
  addMarker(m) { return this._engine?.addMarker(m) ?? null; }
  removeMarker(id) { this._engine?.removeMarker(id); }
  clearMarkers() { this._engine?.clearMarkers(); }
  addOverlayLayer(id, fn, opts) { return this._engine?.addOverlayLayer(id, fn, opts) ?? (() => {}); }
  removeOverlayLayer(id) { this._engine?.removeOverlayLayer(id); }
  flyTo(u, v, opts) { this._engine?.flyTo(u, v, opts); }
  flyToSettlement(id, dist) { this._engine?.flyToSettlement(id, dist); }
  flyToRealm(id, dist) { this._engine?.flyToRealm(id, dist); }
  getCameraState() { return this._engine?.getCameraState() ?? null; }
  setCameraState(cam, opts) { this._engine?.setCameraState(cam, opts); }
  getCenterTelemetry() { return this._engine?.getCenterTelemetry() ?? null; }
  pause() { this._engine?.pause(); }
  resume() { this._engine?.resume(); }
  exportPNG() { return this._engine?.exportPNG() ?? null; }
  exportBlueprintJSON() { return this._engine?.exportBlueprintJSON() ?? '{}'; }
}

function registerAtlasElement(tagName = 'atlas-map') {
  if (typeof customElements === 'undefined') return false;
  if (!customElements.get(tagName)) {
    customElements.define(tagName, AtlasMapElement);
  }
  return true;
}

// Auto-register `<atlas-map>` in browser environments so a single <script type="module"> works immediately!
if (typeof customElements !== 'undefined') {
  registerAtlasElement('atlas-map');
}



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
