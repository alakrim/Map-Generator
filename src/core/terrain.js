// Procedural Geological, Hydrological & Climatic Terrain Generator (256x256).
// Shapes continents from world archetypes + text-derived spatial directives,
// carves ridged tectonic mountains, solves steepest-descent river networks,
// and computes signed shoreline distance + ambient occlusion for AAA rendering.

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

// Fast 2-pass Chamfer Euclidean Distance Transform on a boolean mask
function computeDistanceField(mask, w, h) {
  const INF = 1e6;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = mask[i] ? 0 : INF;

  const D1 = 1.0;
  const D2 = 1.41421356;

  // Forward pass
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
  // Backward pass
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

function archetypeHeight(archetype, nx, ny, noiseA, noiseB) {
  // nx, ny in [-1, 1] — frame landmasses gracefully inside the atlas with surrounding navigable seas
  const r = Math.hypot(nx * 1.04, ny * 1.12);
  const edgeFalloff = 1 - smoothstep(0.56, 0.92, Math.max(Math.abs(nx) * 0.96, Math.abs(ny) * 1.08) * 0.56 + r * 0.50);

  switch (archetype) {
    case 'twin_continents': {
      const left = Math.exp(-(((nx + 0.42) / 0.28) ** 2 + ((ny + 0.03) / 0.48) ** 2));
      const right = Math.exp(-(((nx - 0.42) / 0.28) ** 2 + ((ny - 0.04) / 0.48) ** 2));
      const straitCut = Math.exp(-((nx / 0.16) ** 2)) * 0.48;
      return (Math.max(left, right) * 0.95 - straitCut) * edgeFalloff;
    }
    case 'inland_sea': {
      const outerRing = Math.exp(-(((r - 0.49) / 0.21) ** 2)) * 0.98;
      const innerCut = Math.exp(-((r / 0.28) ** 2)) * 0.68;
      const straitOpen = Math.exp(-(((nx + 0.52) / 0.22) ** 2 + ((ny - 0.12) / 0.12) ** 2)) * 0.38;
      return (outerRing - innerCut - straitOpen) * edgeFalloff;
    }
    case 'archipelago': {
      const cells = noiseA.worley(nx * 2.5 + 3.1, ny * 2.5 + 1.9);
      const islands = clamp(1 - cells.f1 * 1.44, 0, 1);
      const chain = Math.exp(-(((ny - Math.sin(nx * 2.4) * 0.24) / 0.36) ** 2)) * 0.46;
      return (islands * 0.76 + chain) * edgeFalloff;
    }
    case 'fjordland': {
      const mainLand = Math.exp(-(((nx + 0.02) / 0.62) ** 2 + ((ny + 0.08) / 0.50) ** 2)) * 0.96;
      const southIsle = Math.exp(-(((nx - 0.22) / 0.30) ** 2 + ((ny - 0.46) / 0.20) ** 2)) * 0.68;
      const fjordCarve = Math.max(0, noiseB.ridged(nx * 4.4 + 2.0, ny * 3.6 - 1.5, 4) - 0.40) * 0.62;
      const seaBay = Math.exp(-(((nx + 0.06) / 0.26) ** 2 + ((ny - 0.36) / 0.24) ** 2)) * 0.46;
      return (Math.max(mainLand, southIsle) - fjordCarve * smoothstep(0.22, 0.72, r) - seaBay) * edgeFalloff;
    }
    case 'volcanic_rim': {
      const rim = Math.exp(-(((r - 0.39) / 0.21) ** 2)) * 0.90;
      const centralPeak = Math.exp(-((r / 0.19) ** 2)) * 0.80;
      return Math.max(rim, centralPeak) * edgeFalloff;
    }
    case 'mountain_basin': {
      const basin = Math.exp(-(((nx / 0.66) ** 2) + ((ny / 0.56) ** 2))) * 0.98;
      const rimLift = Math.exp(-(((r - 0.48) / 0.16) ** 2)) * 0.28;
      return (basin + rimLift) * edgeFalloff;
    }
    case 'river_delta': {
      const westMass = Math.exp(-(((nx + 0.12) / 0.60) ** 2 + ((ny + 0.04) / 0.56) ** 2)) * 0.95;
      const eastBay = Math.exp(-(((nx - 0.58) / 0.32) ** 2 + ((ny - 0.18) / 0.40) ** 2)) * 0.58;
      return (westMass - eastBay) * edgeFalloff;
    }
    case 'peninsula': {
      const spine = Math.exp(-(((nx - ny * 0.35) / 0.34) ** 2 + ((ny + 0.06) / 0.64) ** 2)) * 0.96;
      const eastIsle = Math.exp(-(((nx - 0.52) / 0.20) ** 2 + ((ny - 0.22) / 0.22) ** 2)) * 0.68;
      return Math.max(spine, eastIsle) * edgeFalloff;
    }
    case 'pangaea': {
      const core = Math.exp(-(((nx / 0.66) ** 2) + ((ny / 0.56) ** 2))) * 1.02;
      return core * edgeFalloff;
    }
    case 'continental':
    default: {
      const main = Math.exp(-(((nx + 0.08) / 0.58) ** 2 + ((ny - 0.02) / 0.50) ** 2)) * 0.96;
      const flank = Math.exp(-(((nx - 0.48) / 0.24) ** 2 + ((ny + 0.22) / 0.26) ** 2)) * 0.74;
      const gulf = Math.exp(-(((nx - 0.08) / 0.22) ** 2 + ((ny - 0.46) / 0.22) ** 2)) * 0.44;
      return (Math.max(main, flank) - gulf) * edgeFalloff;
    }
  }
}

export function generateTerrain(blueprint, { size = 256 } = {}) {
  const w = size;
  const h = size;
  const n = w * h;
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

  const seaLevel = blueprint.climate?.seaLevel ?? 0.44;
  const ruggedness = blueprint.climate?.ruggedness ?? 0.92;
  const tempBias = blueprint.climate?.temperatureBias ?? 0;
  const moistBias = blueprint.climate?.moistureBias ?? 0;
  const volcanism = blueprint.climate?.volcanism ?? 0;
  const features = blueprint.terrainFeatures || [];
  const realms = blueprint.realms || [];

  // Randomize slight tectonic ridge orientation per seed
  const ridgeAngle = rng.range(0, Math.PI);
  const cosA = Math.cos(ridgeAngle);
  const sinA = Math.sin(ridgeAngle);

  // 1. Base Tectonic Elevation Field
  for (let y = 0; y < h; y++) {
    const uvY = y / (h - 1);
    const ny = uvY * 2 - 1;
    for (let x = 0; x < w; x++) {
      const uvX = x / (w - 1);
      const nx = uvX * 2 - 1;
      const idx = y * w + x;

      // Macro continent mask + organic domain-warped coastline noise
      const macro = archetypeHeight(blueprint.archetype, nx, ny, continentNoise, ridgeNoise);
      const warp = continentNoise.warpedFbm(nx * 2.25, ny * 2.25, 0.78, 5);
      const fine = detailNoise.fbm(nx * 6.8, ny * 6.8, 4);

      let elev = macro * 0.80 + (warp * 0.48 + 0.27) * 0.58 + fine * 0.08;

      // Apply spatial directives from the parsed text!
      for (const f of features) {
        if (!f.anchor) continue;
        const dx = uvX - f.anchor.x;
        const dy = uvY - f.anchor.y;
        const d2 = dx * dx + dy * dy;
        const rad = f.radius || 0.19;
        if (d2 > rad * rad * 4.5) continue;
        const falloff = Math.exp(-d2 / (rad * rad * 0.88));
        const str = f.strength ?? 0.8;

        if (f.kind === 'sea' || f.kind === 'bay') {
          elev -= falloff * 0.44 * str;
        } else if (f.kind === 'fjord') {
          const cut = ridgeNoise.ridged(nx * 6.0, ny * 5.0, 3);
          elev += falloff * (0.10 - cut * 0.26) * str;
        } else if (f.kind === 'mountain_range') {
          const rVal = ridgeNoise.ridged(nx * 3.6 + 4.1, ny * 3.6 - 2.3, 5);
          elev += falloff * (0.18 + rVal * 0.40) * str;
        } else if (f.kind === 'volcano') {
          const caldera = Math.exp(-d2 / (rad * rad * 0.12));
          const rVal = ridgeNoise.ridged(nx * 4.5, ny * 4.5, 4);
          elev += falloff * (0.20 + rVal * 0.34) * str + caldera * 0.22;
        } else if (f.kind === 'island') {
          elev += falloff * 0.34 * str;
        } else if (f.kind === 'forest' || f.kind === 'desert' || f.kind === 'valley') {
          elev += falloff * 0.08 * str;
        }
      }

      // Gently lift land beneath explicitly positioned realm anchors (keeping within scenic bounds)
      for (const r of realms) {
        if (!r.anchor) continue;
        const dx = uvX - r.anchor.x;
        const dy = uvY - r.anchor.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.065) continue;
        const lift = Math.exp(-d2 / 0.016);
        elev += lift * 0.18;
      }

      // Add heroic Skyrim tectonic ridged mountain spines on land!
      if (elev > seaLevel - 0.04) {
        const rx = nx * cosA - ny * sinA;
        const ry = nx * sinA + ny * cosA;
        const spine = ridgeNoise.ridged(rx * 2.75, ry * 3.3, 5);
        const foothill = ridgeNoise.ridged(nx * 5.8 + 11.2, ny * 5.8 - 4.7, 4);
        const landWeight = smoothstep(seaLevel - 0.01, seaLevel + 0.16, elev);
        const mountainMask = smoothstep(0.22, 0.78, continentNoise.fbm(nx * 1.75 - 5.2, ny * 1.75 + 3.8, 3) + 0.50);
        elev += landWeight * (spine * 0.42 * mountainMask + foothill * 0.14) * ruggedness;
      }

      // Clean scenic ocean border frame so continents never clip abruptly at edges
      const borderMargin = Math.max(Math.abs(nx), Math.abs(ny) * 1.06);
      if (borderMargin > 0.76) {
        const t = smoothstep(0.76, 0.94, borderMargin);
        elev = lerp(elev, seaLevel * 0.30, t);
      }

      elevation[idx] = Math.max(0.02, elev);
    }
  }

  // 2. Normalize land fraction gracefully so continents sit heroically inside open oceans (34%–52% land)
  let landCount = 0;
  for (let i = 0; i < n; i++) if (elevation[i] > seaLevel) landCount++;
  const landRatio = landCount / n;
  const targetMin = blueprint.archetype === 'archipelago' ? 0.24 : 0.34;
  const targetMax = blueprint.archetype === 'pangaea' || blueprint.archetype === 'mountain_basin' ? 0.56 : 0.49;
  if (landRatio < targetMin || landRatio > targetMax) {
    const sorted = Float32Array.from(elevation).sort();
    const desiredRatio = clamp(landRatio, targetMin + 0.04, targetMax - 0.03);
    const pivot = sorted[Math.floor((1 - desiredRatio) * (n - 1))];
    const shift = seaLevel - pivot;
    for (let i = 0; i < n; i++) {
      elevation[i] = Math.max(0.02, elevation[i] + shift);
    }
  }

  // 2b. Sculpted Alpine Distribution: normalize land peak range smoothly into [seaLevel .. 0.96]
  // with zero tabletop clamping so valleys stay lush/low and ridged spines soar into crisp peaks!
  let maxLandElev = seaLevel + 0.05;
  for (let i = 0; i < n; i++) {
    if (elevation[i] > maxLandElev) maxLandElev = elevation[i];
  }
  const landSpan = Math.max(0.08, maxLandElev - seaLevel);
  for (let i = 0; i < n; i++) {
    const e = elevation[i];
    if (e > seaLevel) {
      // Slightly concave power curve carves wide habitable valleys & dramatic steep alpine spires!
      const normAlt = clamp((e - seaLevel) / landSpan, 0, 1);
      const sculpted = Math.pow(normAlt, 1.48);
      elevation[i] = seaLevel + sculpted * (0.96 - seaLevel);
    } else {
      elevation[i] = clamp(e, 0.02, seaLevel);
    }
  }

  // 3. Mild Thermal Erosion (3 passes) for realistic talus slopes while preserving sharp peaks
  const tempElev = new Float32Array(n);
  const talus = 0.018;
  for (let pass = 0; pass < 3; pass++) {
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
          if (d > talus) {
            sumDiff += d - talus;
            if (d > maxDiff) maxDiff = d;
          }
        }
        if (sumDiff > 0) {
          const move = Math.min(0.28 * (maxDiff - talus), c - seaLevel);
          elevation[idx] -= move;
          for (let k = 0; k < 4; k++) {
            const d = c - tempElev[nbrs[k]];
            if (d > talus) {
              elevation[nbrs[k]] += move * ((d - talus) / sumDiff);
            }
          }
        }
      }
    }
  }

  // Re-evaluate land mask after erosion
  for (let i = 0; i < n; i++) landMask[i] = elevation[i] > seaLevel ? 1 : 0;

  // 4. Signed Shoreline Distance Field (for coastal foam, bathymetry, parchment wave ripples!)
  const oceanMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) oceanMask[i] = landMask[i] ? 0 : 1;
  const distToOcean = computeDistanceField(oceanMask, w, h); // >0 inland, 0 on ocean
  const distToLand = computeDistanceField(landMask, w, h);   // >0 in ocean, 0 on land
  const coastDist = new Float32Array(n);
  const maxShoreRange = w * 0.14;
  for (let i = 0; i < n; i++) {
    if (landMask[i]) {
      coastDist[i] = 0.5 + 0.5 * clamp(distToOcean[i] / maxShoreRange, 0, 1);
    } else {
      coastDist[i] = 0.5 - 0.5 * clamp(distToLand[i] / maxShoreRange, 0, 1);
    }
  }

  // 5. Hydrological Flow & River Carving (steepest descent from mountain springs to coast)
  // Fill micro-pits slightly via priority-flood-lite so rivers flow smoothly to sea
  const hydroElev = Float32Array.from(elevation);
  for (let pass = 0; pass < 6; pass++) {
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (!landMask[i]) continue;
        const minNbr = Math.min(
          hydroElev[i - 1], hydroElev[i + 1], hydroElev[i - w], hydroElev[i + w],
          hydroElev[i - w - 1], hydroElev[i - w + 1], hydroElev[i + w - 1], hydroElev[i + w + 1]
        );
        if (hydroElev[i] <= minNbr) hydroElev[i] = minNbr + 0.0012;
      }
    }
  }

  const downIdx = new Int32Array(n).fill(-1);
  const order = [];
  const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
  const DY = [-1, -1, -1, 0, 0, 1, 1, 1];
  const DCOST = [1.414, 1, 1.414, 1, 1, 1.414, 1, 1.414];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!landMask[i]) continue;
      order.push(i);
      let bestSlope = 0;
      let bestN = -1;
      const e = hydroElev[i];
      for (let d = 0; d < 8; d++) {
        const ni = (y + DY[d]) * w + (x + DX[d]);
        const slope = (e - hydroElev[ni]) / DCOST[d];
        if (slope > bestSlope) {
          bestSlope = slope;
          bestN = ni;
        }
      }
      downIdx[i] = bestN;
    }
  }

  // Sort highest to lowest and accumulate rainfall downslope
  order.sort((a, b) => hydroElev[b] - hydroElev[a]);
  const flow = new Float32Array(n);
  for (let i = 0; i < n; i++) if (landMask[i]) flow[i] = 1.0;

  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const target = downIdx[i];
    if (target >= 0) flow[target] += flow[i];
  }

  // Extract major rivers and carve graceful riverbeds
  const riverThreshold = blueprint.archetype === 'river_delta' ? 42 : 68;
  const rivers = [];
  const visitedRiver = new Uint8Array(n);

  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (!landMask[i] || flow[i] < riverThreshold) continue;
    const normFlux = clamp(Math.log2(flow[i] / riverThreshold + 1) / 5.4, 0, 1);
    riverFlux[i] = normFlux;
    // Gently incise valley along major rivers
    elevation[i] = Math.max(seaLevel + 0.004, elevation[i] - normFlux * 0.035);
  }

  // Trace clean top river paths for labeling / vector highlights
  const riverHeads = order.filter((i) => landMask[i] && flow[i] > riverThreshold * 1.4 && elevation[i] > seaLevel + 0.14);
  for (const head of riverHeads) {
    if (rivers.length >= 12) break;
    if (visitedRiver[head]) continue;
    const pts = [];
    let cur = head;
    let guard = 0;
    while (cur >= 0 && landMask[cur] && guard++ < 220) {
      if (visitedRiver[cur] && pts.length > 6) break;
      visitedRiver[cur] = 1;
      pts.push({ x: (cur % w) / (w - 1), y: Math.floor(cur / w) / (h - 1), flux: riverFlux[cur] });
      cur = downIdx[cur];
    }
    if (pts.length >= 14) {
      rivers.push({ id: `river_${rivers.length + 1}`, points: pts });
    }
  }

  // Soft 1-pixel widen of major rivers for crisp visibility at 256x256
  const fluxCopy = Float32Array.from(riverFlux);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!landMask[i] || fluxCopy[i] < 0.35) continue;
      const splash = fluxCopy[i] * 0.58;
      for (const ni of [i - 1, i + 1, i - w, i + w]) {
        if (landMask[ni] && riverFlux[ni] < splash) riverFlux[ni] = splash;
      }
    }
  }

  // 6. Climate Simulation (Latitude + Altitude Lapse Rate + Coast Moisture + Rain Shadow + Features)
  for (let y = 0; y < h; y++) {
    const uvY = y / (h - 1);
    const ny = uvY * 2 - 1;
    // Cooler in far north (like Skyrim/Northern Hemisphere), warmer south
    const latTemp = 0.25 + uvY * 0.62 - Math.pow(Math.abs(ny), 2.4) * 0.22;
    for (let x = 0; x < w; x++) {
      const uvX = x / (w - 1);
      const nx = uvX * 2 - 1;
      const idx = y * w + x;
      const e = elevation[idx];
      const alt = Math.max(0, (e - seaLevel) / (1 - seaLevel));

      let t = latTemp + tempBias - alt * 0.72 + climateNoise.fbm(nx * 2.2, ny * 2.2, 3) * 0.16;
      let m = 0.45 + moistBias + (1 - Math.min(1, distToOcean[idx] / (w * 0.24))) * 0.26
        + riverFlux[idx] * 0.36
        + climateNoise.fbm(nx * 2.8 + 14.3, ny * 2.8 - 6.1, 4) * 0.32;

      // Apply named climate features (desert, forest, volcano, fjord)
      let volcanicBoost = 0;
      for (const f of features) {
        if (!f.anchor) continue;
        const d2 = (uvX - f.anchor.x) ** 2 + (uvY - f.anchor.y) ** 2;
        const rad = f.radius || 0.22;
        if (d2 > rad * rad * 4) continue;
        const falloff = Math.exp(-d2 / (rad * rad * 0.9));
        if (f.kind === 'desert') { t += falloff * 0.32; m -= falloff * 0.48; }
        else if (f.kind === 'forest') { m += falloff * 0.36; }
        else if (f.kind === 'fjord') { t -= falloff * 0.28; }
        else if (f.kind === 'volcano') { volcanicBoost = Math.max(volcanicBoost, falloff); }
      }

      t = clamp(t, 0, 1);
      m = clamp(m, 0, 1);
      temperature[idx] = t;
      moisture[idx] = m;

      // Assign Biome & Vegetation Density
      let b = BIOMES.GRASSLAND;
      let veg = 0;
      if (!landMask[idx]) {
        if (t < 0.14 && distToLand[idx] < 10) b = BIOMES.ICE_SEA;
        else if (e > seaLevel - 0.085) b = BIOMES.SHALLOW_WATER;
        else b = BIOMES.DEEP_OCEAN;
      } else if (volcanicBoost > 0.48 || (volcanism > 0.55 && alt > 0.46 && climateNoise.noise(nx * 5, ny * 5) > 0.05)) {
        b = BIOMES.VOLCANIC_ASH;
        veg = 0.05;
      } else if (alt > 0.64 || (alt > 0.46 && t < 0.28)) {
        b = BIOMES.SNOW_PEAK;
        veg = 0;
      } else if (alt > 0.48) {
        b = BIOMES.ALPINE_ROCK;
        veg = 0.08;
      } else if (alt > 0.34) {
        b = BIOMES.HIGHLAND;
        veg = clamp(m * 0.45, 0, 0.5);
      } else if (distToOcean[idx] <= 2.2 && alt < 0.06 && t > 0.32) {
        b = BIOMES.BEACH;
        veg = 0.1;
      } else if (t < 0.24) {
        b = BIOMES.TUNDRA;
        veg = clamp(m * 0.28, 0, 0.3);
      } else if (t < 0.44) {
        if (m > 0.42) { b = BIOMES.TAIGA; veg = clamp(0.55 + m * 0.4, 0, 1); }
        else { b = BIOMES.TUNDRA; veg = 0.25; }
      } else if (t > 0.68 && m < 0.36) {
        b = BIOMES.DESERT;
        veg = 0.02;
      } else if (m > 0.72 && alt < 0.10) {
        b = BIOMES.MARSH;
        veg = 0.65;
      } else if (t > 0.62 && m > 0.60) {
        b = BIOMES.JUNGLE;
        veg = clamp(0.75 + m * 0.25, 0, 1);
      } else if (m > 0.48) {
        b = BIOMES.TEMPERATE_FOREST;
        veg = clamp(0.55 + m * 0.42, 0, 1);
      } else {
        b = BIOMES.GRASSLAND;
        veg = clamp(0.2 + m * 0.35, 0, 0.6);
      }

      biome[idx] = b;
      vegetation[idx] = veg;
    }
  }

  // 7. Ambient Occlusion (sculptural valley depth + peak brightness)
  const ao = new Float32Array(n);
  const dirs = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const e = elevation[idx];
      let occ = 0;
      for (let d = 0; d < 8; d++) {
        const sx = clamp(x + dirs[d][0], 0, w - 1);
        const sy = clamp(y + dirs[d][1], 0, h - 1);
        const diff = elevation[sy * w + sx] - e;
        if (diff > 0) occ += Math.min(1, diff * 14);
      }
      ao[idx] = clamp(1.0 - (occ / 8) * 0.65, 0.32, 1.0);
    }
  }

  // Extract notable mountain peaks & forest labels at real elevated / forested coordinates
  const geographicLabels = [];
  for (const f of features) {
    if (!f.name || !f.anchor) continue;
    if (f.kind === 'sea' || f.kind === 'bay') continue;
    // Find best matching cell near anchor
    let bestX = Math.round(f.anchor.x * (w - 1));
    let bestY = Math.round(f.anchor.y * (h - 1));
    let bestScore = -1e9;
    const radPx = Math.round((f.radius || 0.2) * w * 0.8);
    for (let dy = -radPx; dy <= radPx; dy += 3) {
      for (let dx = -radPx; dx <= radPx; dx += 3) {
        const sx = clamp(bestX + dx, 8, w - 9);
        const sy = clamp(bestY + dy, 8, h - 9);
        const i = sy * w + sx;
        if (!landMask[i]) continue;
        let score = -Math.hypot(dx, dy) * 0.01;
        if (f.kind === 'mountain_range' || f.kind === 'volcano') score += elevation[i] * 3.0;
        else if (f.kind === 'forest') score += vegetation[i] * 2.5 - Math.abs(elevation[i] - seaLevel - 0.14);
        else if (f.kind === 'desert') score += (biome[i] === BIOMES.DESERT ? 2.0 : 0) + temperature[i];
        if (score > bestScore) {
          bestScore = score;
          bestX = sx;
          bestY = sy;
        }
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

  // Place water labels over actual open water cells nearest their anchor
  const waterLabels = [];
  for (const wn of blueprint.waterNames || []) {
    let bestX = Math.round((wn.anchor?.x ?? 0.5) * (w - 1));
    let bestY = Math.round((wn.anchor?.y ?? 0.5) * (h - 1));
    let bestScore = -1e9;
    for (let y = 14; y < h - 14; y += 6) {
      for (let x = 14; x < w - 14; x += 6) {
        const i = y * w + x;
        if (landMask[i]) continue;
        const dAnchor = Math.hypot(x / w - (wn.anchor?.x ?? 0.5), y / h - (wn.anchor?.y ?? 0.5));
        const openWater = Math.min(28, distToLand[i]);
        const score = openWater * 0.14 - dAnchor * 3.2;
        if (score > bestScore) {
          bestScore = score;
          bestX = x;
          bestY = y;
        }
      }
    }
    if (bestScore > -5) {
      waterLabels.push({
        name: wn.name,
        kind: wn.kind || 'sea',
        x: bestX / (w - 1),
        y: bestY / (h - 1),
      });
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
    const a = lerp(elevation[y0 * w + x0], elevation[y0 * w + x1], tx);
    const b = lerp(elevation[y1 * w + x0], elevation[y1 * w + x1], tx);
    return lerp(a, b, ty);
  }

  return {
    width: w,
    height: h,
    seaLevel,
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
    geographicLabels,
    waterLabels,
    sampleElevation,
  };
}
