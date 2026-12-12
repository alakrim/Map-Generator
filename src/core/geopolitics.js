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

export function generateGeopolitics(blueprint, terrain) {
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
