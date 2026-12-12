// High-Resolution (512x512) Procedural Geological, Hydrological & Climatic Terrain Engine.
// Produces crisp craggy tectonic ridges, eroded valleys, dendritic rivers, karst cultivation peaks,
// sharp coastal shelves, signed shoreline distance fields, and multi-angle ambient occlusion.

import { createRng, createNoise2D, clamp, lerp, smoothstep } from './rng.js';

export const BIOMES = {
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

export const BIOME_NAMES = [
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

export function generateTerrain(blueprint, { size = 512 } = {}) {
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
