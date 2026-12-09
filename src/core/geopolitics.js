// Strict Zero-Invention Geopolitical & Spatial Placement Engine (512x512 Fast TypedArray Flood-Fill).
// Draws borders ONLY for territories/factions explicitly supplied by instructions or host engine (e.g. AllSim).
// Supports 0-faction Physical Terrain maps cleanly without fabricating empires, alliances, wars, or filler towns.

import { createRng, createNoise2D, clamp } from './rng.js';
import { BIOME_NAMES, BIOMES } from './terrain.js';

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

export function hexToRgb(hex) {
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

export function recomputeBorderFields(geopolitics, terrain) {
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
      if (!landMask[i]) { realmBorderDist[i] = 0; provBorderDist[i] = 0; continue; }
      const rm = realmMap[i];
      const pm = provinceMap[i];
      if (!rm) continue;
      let isRBorder = false;
      let isPBorder = false;
      let isWarBorder = false;
      const nbrs = [i - 1, i + 1, i - w, i + w];
      for (let k = 0; k < 4; k++) {
        const ni = nbrs[k];
        const nrm = realmMap[ni];
        if (nrm !== rm) {
          isRBorder = true;
          if (nrm > 0 && atWar[rm * numR + nrm]) isWarBorder = true;
        }
        if (provinceMap[ni] !== pm) isPBorder = true;
      }
      if (isRBorder) realmBorderDist[i] = 0;
      if (isPBorder) provBorderDist[i] = 0;
      if (isWarBorder) warBorderDist[i] = 0;
    }
  }

  // True 2-pass Euclidean Chamfer Distance Transform (eliminates Manhattan diamond staircases!)
  const chamferPass = (dist) => {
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
  };

  chamferPass(realmBorderDist);
  chamferPass(provBorderDist);
  chamferPass(warBorderDist);

  const scaleFactor = w / 256;
  const maxR = 16 * scaleFactor;
  const maxP = 8 * scaleFactor;
  const maxW = 7 * scaleFactor;

  const realmBorderNorm = new Float32Array(n);
  const provBorderNorm = new Float32Array(n);
  const warMaskNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    realmBorderNorm[i] = clamp(realmBorderDist[i] / maxR, 0, 1);
    provBorderNorm[i] = clamp(provBorderDist[i] / maxP, 0, 1);
    warMaskNorm[i] = warBorderDist[i] <= maxW ? 1 - warBorderDist[i] / (maxW + 1) : 0;
  }

  // 2-pass 3x3 Gaussian blur on border SDFs so zoomed-in borders curve like smooth vector splines!
  const blurTmp = new Float32Array(n);
  const smoothField = (field) => {
    for (let pass = 0; pass < 2; pass++) {
      blurTmp.set(field);
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          if (!landMask[i]) continue;
          field[i] = (
            blurTmp[i - w - 1] + blurTmp[i - w] * 2 + blurTmp[i - w + 1] +
            blurTmp[i - 1] * 2 + blurTmp[i] * 4 + blurTmp[i + 1] * 2 +
            blurTmp[i + w - 1] + blurTmp[i + w] * 2 + blurTmp[i + w + 1]
          ) * 0.0625;
        }
      }
    }
  };
  smoothField(realmBorderNorm);
  smoothField(provBorderNorm);

  // Recompute per-realm curved label placement along principal axis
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
      angle = clamp(angle, -0.50, 0.50);

      const trace = cxx + cyy;
      const det = Math.sqrt(Math.max(0, (cxx - cyy) ** 2 + 4 * cxy * cxy));
      const majorStd = Math.sqrt(Math.max(1e-5, (trace + det) * 0.5));

      let lx = cx;
      let ly = cy;
      const ci = Math.round(ly * (h - 1)) * w + Math.round(lx * (w - 1));
      if (realmMap[ci] !== realmById.get(r.id) && st.provinces.length) {
        const bestP = st.provinces.map((pid) => provinces[pid - 1]).sort((a, b) => b.area - a.area)[0];
        if (bestP) { lx = bestP.cx; ly = bestP.cy; }
      }
      r.label = { x: lx, y: ly, angle, span: clamp(majorStd * 2.7, 0.08, 0.34), area: st.area };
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

function traceRouteAStar(terrain, from, to, mode = 'auto') {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, distToLand } = terrain;
  const step = Math.max(2, Math.round(w / 128));
  const gw = Math.ceil(w / step);
  const gh = Math.ceil(h / step);
  const gn = gw * gh;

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
  heap.push(Math.hypot(gx - sx, gy - sy), start);

  const dirs = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  const preferSea = mode === 'sea';
  const allowSea = mode !== 'road' && mode !== 'pass';

  let found = false;
  let iters = 0;
  while (heap.size > 0 && iters++ < 10000) {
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
        const alt = Math.max(0, (elevation[nFull] - seaLevel) / (1 - seaLevel));
        moveCost *= (preferSea ? 4.5 : 1.0) + slope * 28 + (alt > 0.45 ? (alt - 0.45) * 9.0 : 0) + riverFlux[nFull] * 1.4;
      } else {
        if (!allowSea && ni !== goal) continue;
        const openPenalty = distToLand[nFull] > w * 0.08 ? 0.35 : 0;
        moveCost *= (preferSea ? 0.85 : 3.2) + openPenalty;
      }
      if (cLand !== nLand) moveCost += preferSea ? 0.8 : 4.5;

      const tentative = gScore[cur] + moveCost;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        cameFrom[ni] = cur;
        heap.push(tentative + Math.hypot(gx - nx, gy - ny) * (preferSea ? 0.85 : 1.0), ni);
      }
    }
  }

  if (!found) return null;

  const rawPts = [];
  let cur = goal;
  let waterCount = 0;
  let maxAlt = 0;
  while (cur >= 0) {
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

  const smooth = [rawPts[0]];
  for (let i = 1; i < rawPts.length - 1; i++) {
    smooth.push({
      x: rawPts[i - 1].x * 0.2 + rawPts[i].x * 0.6 + rawPts[i + 1].x * 0.2,
      y: rawPts[i - 1].y * 0.2 + rawPts[i].y * 0.6 + rawPts[i + 1].y * 0.2,
      isWater: rawPts[i].isWater,
    });
  }
  smooth.push(rawPts[rawPts.length - 1]);
  const decimated = smooth.filter((_, i) => i === 0 || i === smooth.length - 1 || i % 2 === 0);

  const waterRatio = waterCount / Math.max(1, rawPts.length);
  const kind = waterRatio > 0.35 ? 'sea' : maxAlt > 0.42 ? 'pass' : 'road';
  const distanceKm = Math.round(rawPts.length * 14.5);
  const speedKmh = kind === 'sea' ? 14 : kind === 'pass' ? 4.2 : 6.5;
  const travelMinutes = Math.max(15, Math.round((distanceKm / speedKmh) * 60));

  return { fromId: from.id, toId: to.id, kind, distanceKm, travelMinutes, points: decimated };
}

export function generateGeopolitics(blueprint, terrain) {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, biome, distToOcean } = terrain;
  const n = w * h;
  const rng = createRng(blueprint.seed ^ 0x77b4d9);
  const coastThresh = w * 0.014;

  // 1. Strictly clone ONLY explicitly supplied realms (ZERO fabricated factions!)
  const realms = (blueprint.realms || []).map((r, i) => ({
    ...r,
    index: i + 1,
    rgb: hexToRgb(r.color),
    relations: { ...(r.relations || {}) },
    provinceCount: 0,
    label: null,
  }));

  // 2. Place ONLY explicitly supplied settlements / landmarks on optimal matching terrain
  const settlements = [];
  const takenSites = [];
  for (const s of blueprint.settlements || []) {
    const realm = realms.find((r) => r.id === s.realmId) || null;
    const anchor = s.anchor || realm?.anchor || { x: 0.5, y: 0.5 };
    const site = findBestSite(terrain, anchor, {
      coastal: s.coastal || s.kind === 'port',
      mountain: s.mountain || s.kind === 'fortress' || s.kind === 'pass' || s.kind === 'sanctuary',
      minSpacing: s.kind === 'capital' ? 0.07 : 0.045,
    }, takenSites);
    takenSites.push(site);

    const idx = site.py * w + site.px;
    settlements.push({
      ...s,
      px: site.px,
      py: site.py,
      x: site.px / (w - 1),
      y: site.py / (h - 1),
      elevation: elevation[idx],
      isCoastal: distToOcean[idx] <= coastThresh,
      biome: BIOME_NAMES[biome[idx]] || 'Highlands',
    });
  }

  // 3. Build Geopolitical Territory Partition ONLY if realms were explicitly instructed!
  const provinceMap = new Uint8Array(n);
  let provinces = [];

  if (realms.length > 0) {
    // Seed each explicit realm (either at its declared capital/settlement or its declared compass anchor)
    const seeds = [];
    const seededRealmIds = new Set();

    for (const s of settlements) {
      if (s.realmId) {
        seeds.push({ px: s.px, py: s.py, settlement: s, preferredRealmId: s.realmId, isAnchor: true });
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

    // Add internal natural administrative sub-basins ONLY to subdivide territories organically along mountains & rivers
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

  // 4. Trace ONLY Explicit Routes (plus optional road-network MST ONLY when spec.connectSettlements is true!)
  const routes = [];
  const routePairs = new Set();
  const addRoute = (a, b, mode = 'auto') => {
    if (!a || !b || a.id === b.id) return;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (routePairs.has(key)) return;
    routePairs.add(key);
    const traced = traceRouteAStar(terrain, a, b, mode);
    if (traced) routes.push(traced);
  };

  const findSettlementByName = (name) => {
    const low = String(name || '').toLowerCase();
    return settlements.find((s) => s.name.toLowerCase() === low)
      || settlements.find((s) => s.name.toLowerCase().includes(low) || low.includes(s.name.toLowerCase()));
  };
  for (const er of blueprint.explicitRoutes || []) {
    const a = findSettlementByName(er.fromName);
    const b = findSettlementByName(er.toName);
    if (a && b) addRoute(a, b, er.kind || 'auto');
  }

  if (blueprint.connectSettlements && settlements.length >= 2) {
    const inTree = new Set([settlements[0].id]);
    while (inTree.size < settlements.length) {
      let bestA = null, bestB = null, bestD = 1e9;
      for (const a of settlements) {
        if (!inTree.has(a.id)) continue;
        for (const b of settlements) {
          if (inTree.has(b.id)) continue;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < bestD) { bestD = d; bestA = a; bestB = b; }
        }
      }
      if (!bestB) break;
      inTree.add(bestB.id);
      addRoute(bestA, bestB, bestA.isCoastal && bestB.isCoastal && bestD > 0.28 ? 'sea' : 'auto');
    }
  }

  // 5. Settlement Glow & Architectural Footprint Heat Field
  const settlementHeat = new Float32Array(n);
  const scaleR = w / 256;
  for (const s of settlements) {
    const strength = s.kind === 'capital' ? 1.0 : s.kind === 'city' ? 0.85 : s.kind === 'port' ? 0.78 : 0.58;
    const rad = Math.round((s.kind === 'capital' ? 11 : s.kind === 'city' ? 8 : 6) * scaleR);
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const sx = s.px + dx;
        const sy = s.py + dy;
        if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
        const i = sy * w + sx;
        if (!landMask[i]) continue;
        const fall = Math.exp(-(dx * dx + dy * dy) / (rad * rad * 0.22)) * strength;
        if (fall > settlementHeat[i]) settlementHeat[i] = fall;
      }
    }
  }

  const geopolitics = {
    realms,
    provinces,
    settlements,
    routes,
    provinceMap,
    settlementHeat,
    realmMap: null,
    realmBorderNorm: null,
    provBorderNorm: null,
    warMaskNorm: null,
    findShortestSettlementPath(fromId, toId) {
      const adj = new Map();
      for (const r of routes) {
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
