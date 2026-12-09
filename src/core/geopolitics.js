// Age-of-Civilizations Geopolitical Partitioning, Organic Borders, Diplomacy & A* Routes.
// Uses cost-weighted geodesic flood-fill so borders naturally hug mountain ridges,
// follow rivers, and respect coastlines — never artificial straight lines.

import { createRng, createNoise2D, clamp } from './rng.js';
import { BIOME_NAMES, BIOMES } from './terrain.js';

// Fast binary min-heap for multi-source Dijkstra & A* pathfinding
class MinHeap {
  constructor() {
    this.keys = [];
    this.vals = [];
  }
  get size() { return this.keys.length; }
  push(key, val) {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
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
    const lastK = keys.pop();
    const lastV = vals.pop();
    if (keys.length > 0) {
      let i = 0;
      const half = keys.length >> 1;
      while (i < half) {
        let l = (i << 1) + 1;
        const r = l + 1;
        if (r < keys.length && keys[r] < keys[l]) l = r;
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

// Snap a desired settlement anchor onto the best valid terrain cell (coastal for ports, elevated for fortresses, habitable land for cities)
function findBestSite(terrain, anchor, opts, takenSites) {
  const { width: w, height: h, landMask, elevation, seaLevel, distToOcean, riverFlux, biome } = terrain;
  const ax = Math.round(clamp(anchor?.x ?? 0.5, 0.06, 0.94) * (w - 1));
  const ay = Math.round(clamp(anchor?.y ?? 0.5, 0.06, 0.94) * (h - 1));
  const minSpacing = opts.minSpacing ?? 12;

  let bestX = -1;
  let bestY = -1;
  let bestScore = -1e9;

  for (let y = 8; y < h - 8; y += 2) {
    for (let x = 8; x < w - 8; x += 2) {
      const i = y * w + x;
      if (!landMask[i]) continue;
      // Check minimum distance from already placed settlements
      let tooClose = false;
      for (const s of takenSites) {
        const d = Math.hypot(s.px - x, s.py - y);
        if (d < minSpacing) { tooClose = true; break; }
      }
      if (tooClose) continue;

      const distAnchor = Math.hypot(x - ax, y - ay) / w;
      const alt = (elevation[i] - seaLevel) / (1 - seaLevel);
      const isCoastal = distToOcean[i] <= 3.2;

      let score = -distAnchor * 7.5;
      if (opts.coastal) {
        score += isCoastal ? 2.4 : -distToOcean[i] * 0.08;
        score -= alt * 1.4;
      } else if (opts.mountain) {
        score += alt > 0.18 && alt < 0.62 ? 1.4 : -Math.abs(alt - 0.35) * 2.2;
      } else {
        // Cities thrive near rivers, coasts, and moderate valleys (avoid extreme snow peaks)
        score += riverFlux[i] * 1.2 + (isCoastal ? 0.5 : 0);
        if (alt > 0.55) score -= (alt - 0.55) * 4.5;
        if (biome[i] === BIOMES.GRASSLAND || biome[i] === BIOMES.TEMPERATE_FOREST) score += 0.35;
      }

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  // Fallback if land is very small/crowded
  if (bestX < 0) {
    for (let y = 8; y < h - 8; y += 3) {
      for (let x = 8; x < w - 8; x += 3) {
        if (landMask[y * w + x]) { bestX = x; bestY = y; break; }
      }
      if (bestX >= 0) break;
    }
  }
  return { px: Math.max(0, bestX), py: Math.max(0, bestY) };
}

// Multi-source BFS border distance & war frontline computation (fast! < 4ms on 256x256)
export function recomputeBorderFields(geopolitics, terrain) {
  const { width: w, height: h, landMask } = terrain;
  const n = w * h;
  const { provinceMap, provinces, realms } = geopolitics;

  // Map provinceId (1-based) -> realmIndex (1-based, 0 = ocean/unclaimed)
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

  // Build fast war lookup matrix between realm indices
  const numR = realms.length + 1;
  const atWar = new Uint8Array(numR * numR);
  for (let i = 0; i < realms.length; i++) {
    const r = realms[i];
    for (const [otherId, rel] of Object.entries(r.relations || {})) {
      if (rel === 'war') {
        const j = realmById.get(otherId);
        if (j) {
          atWar[(i + 1) * numR + j] = 1;
          atWar[j * numR + (i + 1)] = 1;
        }
      }
    }
  }

  // Identify realm border cells, province border cells, and war-frontline border cells
  const INF = 255;
  const realmBorderDist = new Uint8Array(n).fill(INF);
  const provBorderDist = new Uint8Array(n).fill(INF);
  const warBorderDist = new Uint8Array(n).fill(INF);

  const rQueue = new Int32Array(n);
  const pQueue = new Int32Array(n);
  const wQueue = new Int32Array(n);
  let rHead = 0, rTail = 0;
  let pHead = 0, pTail = 0;
  let wHead = 0, wTail = 0;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (!landMask[i]) {
        realmBorderDist[i] = 0;
        provBorderDist[i] = 0;
        continue;
      }
      const rm = realmMap[i];
      const pm = provinceMap[i];
      const nbrs = [i - 1, i + 1, i - w, i + w];
      let isRBorder = false;
      let isPBorder = false;
      let isWarBorder = false;

      for (let k = 0; k < 4; k++) {
        const ni = nbrs[k];
        const nrm = realmMap[ni];
        const npm = provinceMap[ni];
        if (nrm !== rm) {
          isRBorder = true;
          if (rm > 0 && nrm > 0 && atWar[rm * numR + nrm]) isWarBorder = true;
        }
        if (npm !== pm) isPBorder = true;
      }

      if (isRBorder) { realmBorderDist[i] = 0; rQueue[rTail++] = i; }
      if (isPBorder) { provBorderDist[i] = 0; pQueue[pTail++] = i; }
      if (isWarBorder) { warBorderDist[i] = 0; wQueue[wTail++] = i; }
    }
  }

  const maxDepth = 18;
  const bfsExpand = (distArr, queue, head, tail, limit) => {
    while (head < tail) {
      const i = queue[head++];
      const d = distArr[i];
      if (d >= limit) continue;
      const nd = d + 1;
      const x = i % w;
      const y = (i / w) | 0;
      if (x > 0 && landMask[i - 1] && distArr[i - 1] > nd) { distArr[i - 1] = nd; queue[tail++] = i - 1; }
      if (x < w - 1 && landMask[i + 1] && distArr[i + 1] > nd) { distArr[i + 1] = nd; queue[tail++] = i + 1; }
      if (y > 0 && landMask[i - w] && distArr[i - w] > nd) { distArr[i - w] = nd; queue[tail++] = i - w; }
      if (y < h - 1 && landMask[i + w] && distArr[i + w] > nd) { distArr[i + w] = nd; queue[tail++] = i + w; }
    }
  };

  bfsExpand(realmBorderDist, rQueue, rHead, rTail, maxDepth);
  bfsExpand(provBorderDist, pQueue, pHead, pTail, 10);
  bfsExpand(warBorderDist, wQueue, wHead, wTail, 8);

  // Pack normalized Float32 arrays [0..1] for GPU texture upload
  const realmBorderNorm = new Float32Array(n);
  const provBorderNorm = new Float32Array(n);
  const warMaskNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    realmBorderNorm[i] = clamp(realmBorderDist[i] / maxDepth, 0, 1);
    provBorderNorm[i] = clamp(provBorderDist[i] / 10, 0, 1);
    warMaskNorm[i] = warBorderDist[i] <= 4 ? 1 - warBorderDist[i] / 5 : 0;
  }

  // Recompute per-realm summary stats & curved label axis from current province ownership
  const realmStats = realms.map((r) => ({
    realm: r,
    area: 0,
    sumX: 0,
    sumY: 0,
    sumXX: 0,
    sumYY: 0,
    sumXY: 0,
    provinces: [],
    population: 0,
  }));

  for (const p of provinces) {
    if (!p.realmId) continue;
    const idx = realmById.get(p.realmId);
    if (!idx) continue;
    const st = realmStats[idx - 1];
    st.provinces.push(p.index);
    st.population += p.population;
  }

  for (let y = 0; y < h; y += 2) {
    const uvY = y / (h - 1);
    for (let x = 0; x < w; x += 2) {
      const i = y * w + x;
      const rIdx = realmMap[i];
      if (!rIdx) continue;
      const uvX = x / (w - 1);
      const st = realmStats[rIdx - 1];
      st.area++;
      st.sumX += uvX;
      st.sumY += uvY;
      st.sumXX += uvX * uvX;
      st.sumYY += uvY * uvY;
      st.sumXY += uvX * uvY;
    }
  }

  for (const st of realmStats) {
    const r = st.realm;
    r.provinceCount = st.provinces.length;
    r.population = st.population;
    if (st.area > 4) {
      const cx = st.sumX / st.area;
      const cy = st.sumY / st.area;
      const cxx = st.sumXX / st.area - cx * cx;
      const cyy = st.sumYY / st.area - cy * cy;
      const cxy = st.sumXY / st.area - cx * cy;
      // Principal axis orientation via 2x2 covariance eigenvector (clamped to readable left-to-right angle)
      let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      if (angle > Math.PI * 0.42) angle -= Math.PI;
      if (angle < -Math.PI * 0.42) angle += Math.PI;
      angle = clamp(angle, -0.52, 0.52);

      // Compute major axis span
      const trace = cxx + cyy;
      const det = Math.sqrt(Math.max(0, (cxx - cyy) ** 2 + 4 * cxy * cxy));
      const majorStd = Math.sqrt(Math.max(1e-5, (trace + det) * 0.5));

      // Verify centroid is on this realm's land; otherwise snap to its largest owned province centroid
      let lx = cx;
      let ly = cy;
      const ci = Math.round(ly * (h - 1)) * w + Math.round(lx * (w - 1));
      if (realmMap[ci] !== realmById.get(r.id) && st.provinces.length) {
        const bestP = st.provinces
          .map((pid) => provinces[pid - 1])
          .sort((a, b) => b.area - a.area)[0];
        if (bestP) { lx = bestP.cx; ly = bestP.cy; }
      }

      r.label = {
        x: lx,
        y: ly,
        angle,
        span: clamp(majorStd * 2.8, 0.08, 0.34),
        area: st.area,
      };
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

// Terrain-aware A* pathfinder between two settlements (supports both land roads and maritime sea lanes!)
function traceRouteAStar(terrain, from, to, mode = 'auto') {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, distToLand } = terrain;
  const step = 2; // 128x128 search grid for snappy <2ms routing!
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
  const heap = new MinHeap();
  gScore[start] = 0;
  heap.push(Math.hypot(gx - sx, gy - sy), start);

  const dirs = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  const preferSea = mode === 'sea';
  const allowSea = mode !== 'road' && mode !== 'pass';

  let found = false;
  let iters = 0;
  while (heap.size > 0 && iters++ < 9000) {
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
        // Prefer coastal shipping lanes slightly over deep open ocean
        const openPenalty = distToLand[nFull] > 18 ? 0.35 : 0;
        moveCost *= (preferSea ? 0.85 : 3.2) + openPenalty;
      }
      // Small transition cost when embarking/disembarking
      if (cLand !== nLand) moveCost += preferSea ? 0.8 : 4.5;

      const tentative = gScore[cur] + moveCost;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        cameFrom[ni] = cur;
        const hEst = Math.hypot(gx - nx, gy - ny) * (preferSea ? 0.85 : 1.0);
        heap.push(tentative + hEst, ni);
      }
    }
  }

  if (!found) return null;

  // Reconstruct path and classify sea vs road segments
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

  // Smooth path with Chaikin corner smoothing while anchoring endpoints
  const smooth = [rawPts[0]];
  for (let i = 1; i < rawPts.length - 1; i++) {
    const prev = rawPts[i - 1];
    const curr = rawPts[i];
    const next = rawPts[i + 1];
    smooth.push({
      x: prev.x * 0.2 + curr.x * 0.6 + next.x * 0.2,
      y: prev.y * 0.2 + curr.y * 0.6 + next.y * 0.2,
      isWater: curr.isWater,
    });
  }
  smooth.push(rawPts[rawPts.length - 1]);
  // Decimate slightly for clean rendering
  const decimated = smooth.filter((_, i) => i === 0 || i === smooth.length - 1 || i % 2 === 0);

  const waterRatio = waterCount / Math.max(1, rawPts.length);
  const kind = waterRatio > 0.35 ? 'sea' : maxAlt > 0.42 ? 'pass' : 'road';
  const distanceKm = Math.round(rawPts.length * 14.5);
  const speedKmh = kind === 'sea' ? 14 : kind === 'pass' ? 4.2 : 6.5;
  const travelMinutes = Math.max(15, Math.round((distanceKm / speedKmh) * 60));

  return {
    fromId: from.id,
    toId: to.id,
    kind,
    distanceKm,
    travelMinutes,
    points: decimated,
  };
}

const PROVINCE_PREFIXES = [
  'North', 'South', 'East', 'West', 'Upper', 'Lower', 'High', 'Frost', 'Sun', 'Iron',
  'Green', 'Red', 'White', 'Mist', 'Storm', 'Stone', 'Silver', 'Gold', 'Oak', 'Ash', 'Pine', 'Salt',
];
const PROVINCE_SUFFIXES = [
  'march', 'vale', 'reach', 'hold', 'shire', 'coast', 'downs', 'heath', 'fen', 'crag',
  'moor', 'plains', 'ridge', 'bay', 'sound', 'steppe', 'basin', 'glade', 'heights', 'lands',
];

export function generateGeopolitics(blueprint, terrain) {
  const { width: w, height: h, landMask, elevation, seaLevel, riverFlux, biome, distToOcean } = terrain;
  const n = w * h;
  const rng = createRng(blueprint.seed ^ 0x77b4d9);

  // 1. Clone realms cleanly
  const realms = blueprint.realms.map((r, i) => ({
    ...r,
    index: i + 1,
    rgb: hexToRgb(r.color),
    relations: { ...(r.relations || {}) },
    provinceCount: 0,
    population: 0,
    label: null,
  }));

  // 2. Place Settlements on optimal matching terrain
  const settlements = [];
  const takenSites = [];
  for (const s of blueprint.settlements || []) {
    const realm = realms.find((r) => r.id === s.realmId) || realms[0];
    const anchor = s.anchor || realm?.anchor || { x: rng.range(0.18, 0.82), y: rng.range(0.18, 0.82) };
    const site = findBestSite(terrain, anchor, {
      coastal: s.coastal || s.kind === 'port',
      mountain: s.mountain || s.kind === 'fortress' || s.kind === 'pass',
      minSpacing: s.kind === 'capital' ? 18 : 12,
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
      isCoastal: distToOcean[idx] <= 3.5,
      biome: BIOME_NAMES[biome[idx]] || 'Highlands',
      prosperity: clamp(Math.round(52 + (s.kind === 'capital' ? 24 : 0) + (s.kind === 'port' ? 14 : 0) + rng.range(-18, 20)), 18, 98),
      unrest: clamp(Math.round(20 + rng.range(-10, 32)), 5, 85),
    });
  }

  // 3. Generate Province Seeds (1 per settlement + Poisson-filled land provinces up to ~74 total)
  const seeds = [];
  for (const s of settlements) {
    seeds.push({ px: s.px, py: s.py, settlement: s, preferredRealmId: s.realmId });
  }

  const targetProvinces = clamp(Math.max(seeds.length + 18, 66), 40, 88);
  const landCells = [];
  for (let y = 6; y < h - 6; y += 3) {
    for (let x = 6; x < w - 6; x += 3) {
      if (landMask[y * w + x]) landCells.push([x, y]);
    }
  }

  // Mitchell's best-candidate sampling for uniform, well-proportioned provinces
  let attempts = 0;
  while (seeds.length < targetProvinces && landCells.length > 0 && attempts++ < 120) {
    let bestCand = null;
    let bestMinD = -1;
    for (let t = 0; t < 18; t++) {
      const cand = rng.pick(landCells);
      let minD = 1e9;
      for (const sd of seeds) {
        const d = Math.hypot(sd.px - cand[0], sd.py - cand[1]);
        if (d < minD) minD = d;
      }
      if (minD > bestMinD) {
        bestMinD = minD;
        bestCand = cand;
      }
    }
    if (!bestCand || bestMinD < 10) break;
    seeds.push({ px: bestCand[0], py: bestCand[1], settlement: null, preferredRealmId: null });
  }

  // 4. Cost-Weighted Geodesic Watershed Flood-Fill (borders follow mountains, rivers, coasts & curve organically!)
  const borderNoise = createNoise2D(blueprint.seed ^ 0x3f8a21);
  const provinceMap = new Uint8Array(n); // 0 = ocean, 1..M = province index
  const costMap = new Float32Array(n).fill(1e9);
  const heap = new MinHeap();

  seeds.forEach((sd, idx) => {
    const pIndex = idx + 1;
    const cell = sd.py * w + sd.px;
    if (landMask[cell]) {
      provinceMap[cell] = pIndex;
      costMap[cell] = 0;
      heap.push(0, cell);
    }
  });

  const N4 = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  while (heap.size > 0) {
    const cur = heap.pop();
    const cx = cur % w;
    const cy = (cur / w) | 0;
    const curCost = costMap[cur];
    const curProv = provinceMap[cur];
    const curElev = elevation[cur];

    for (let d = 0; d < 8; d++) {
      const nx = cx + N4[d][0];
      const ny = cy + N4[d][1];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const ni = ny * w + nx;
      if (!landMask[ni]) continue;

      const dh = Math.abs(elevation[ni] - curElev);
      const alt = Math.max(0, (elevation[ni] - seaLevel) / (1 - seaLevel));
      // Smooth organic noise eliminates straight octagonal/rectangular borders on flat plains!
      const org = 0.45 + Math.max(0, borderNoise.fbm(nx * 0.055, ny * 0.055, 3) + 0.65) * 1.45;
      const stepCost = N4[d][2] * (org + dh * 32.0 + (alt > 0.42 ? (alt - 0.42) * 5.4 : 0) + riverFlux[ni] * 4.2);
      const nc = curCost + stepCost;
      if (nc < costMap[ni]) {
        costMap[ni] = nc;
        provinceMap[ni] = curProv;
        heap.push(nc, ni);
      }
    }
  }

  // Assign any isolated tiny islands that couldn't be reached by land flood-fill to nearest seed
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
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

  // 2 passes of 3x3 majority-vote cellular smoothing to remove pixel jaggies & sharp corners
  const smoothBuf = new Uint8Array(n);
  const seedCells = new Set(seeds.map((sd) => sd.py * w + sd.px));
  for (let pass = 0; pass < 2; pass++) {
    smoothBuf.set(provinceMap);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (!landMask[i] || seedCells.has(i)) continue;
        const cur = provinceMap[i];
        let same = 0;
        let bestId = cur;
        let bestCnt = 0;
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
        if (bestId !== cur && bestCnt >= 5 && same <= 3) {
          smoothBuf[i] = bestId;
        }
      }
    }
    provinceMap.set(smoothBuf);
  }

  // 5. Build Province Metadata & Province Adjacency Graph
  const usedProvNames = new Set(settlements.map((s) => s.name.toLowerCase()));
  const nextProvName = () => {
    for (let k = 0; k < 40; k++) {
      const cand = `${rng.pick(PROVINCE_PREFIXES)}${rng.pick(PROVINCE_SUFFIXES)}`;
      if (!usedProvNames.has(cand.toLowerCase())) {
        usedProvNames.add(cand.toLowerCase());
        return cand;
      }
    }
    return `Province ${usedProvNames.size + 1}`;
  };

  const provinces = seeds.map((sd, idx) => ({
    id: `prov_${idx + 1}`,
    index: idx + 1,
    name: sd.settlement ? `${sd.settlement.name} Reach` : nextProvName(),
    realmId: sd.preferredRealmId || null,
    capitalSettlementId: sd.settlement?.id || null,
    isRealmCapital: sd.settlement?.kind === 'capital',
    seedX: sd.px / (w - 1),
    seedY: sd.py / (h - 1),
    cx: sd.px / (w - 1),
    cy: sd.py / (h - 1),
    area: 0,
    sumX: 0,
    sumY: 0,
    avgElevation: 0,
    biomeCounts: {},
    coastal: false,
    neighbors: new Set(),
    contested: false,
    population: sd.settlement ? sd.settlement.population : rng.int(4000, 28000),
    prosperity: sd.settlement ? sd.settlement.prosperity : rng.int(30, 76),
    garrison: sd.settlement?.kind === 'fortress' ? rng.int(2200, 5800) : rng.int(450, 2400),
  }));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const pid = provinceMap[i];
      if (!pid) continue;
      const p = provinces[pid - 1];
      p.area++;
      p.sumX += x / (w - 1);
      p.sumY += y / (h - 1);
      p.avgElevation += elevation[i];
      const bName = BIOME_NAMES[biome[i]] || 'Plains';
      p.biomeCounts[bName] = (p.biomeCounts[bName] || 0) + 1;
      if (distToOcean[i] <= 2.5) p.coastal = true;

      if (x + 1 < w) {
        const right = provinceMap[i + 1];
        if (right && right !== pid) {
          p.neighbors.add(right);
          provinces[right - 1].neighbors.add(pid);
        }
      }
      if (y + 1 < h) {
        const down = provinceMap[i + w];
        if (down && down !== pid) {
          p.neighbors.add(down);
          provinces[down - 1].neighbors.add(pid);
        }
      }
    }
  }

  for (const p of provinces) {
    if (p.area > 0) {
      p.cx = p.sumX / p.area;
      p.cy = p.sumY / p.area;
      p.avgElevation /= p.area;
    }
    let topB = 'Plains';
    let topC = -1;
    for (const [bName, cnt] of Object.entries(p.biomeCounts)) {
      if (cnt > topC) { topC = cnt; topB = bName; }
    }
    p.biome = topB;
    p.neighborIds = [...p.neighbors];
    delete p.sumX;
    delete p.sumY;
    delete p.biomeCounts;
  }

  // Link settlements to their containing province
  for (const s of settlements) {
    const pid = provinceMap[s.py * w + s.px];
    s.provinceIndex = pid;
    s.provinceId = pid > 0 ? provinces[pid - 1].id : null;
  }

  // 6. Contiguous Geopolitical Realm Expansion across the Province Graph!
  // Realms expand outward from their capital/seeded provinces with power-weighted geodesic reach
  const provDist = new Float32Array(provinces.length + 1).fill(1e9);
  const realmHeap = new MinHeap();
  const realmById = new Map(realms.map((r) => [r.id, r]));

  for (const p of provinces) {
    if (p.realmId && realmById.has(p.realmId)) {
      const initCost = p.isRealmCapital ? 0 : 0.08;
      provDist[p.index] = initCost;
      realmHeap.push(initCost, p.index);
    }
  }

  while (realmHeap.size > 0) {
    const pid = realmHeap.pop();
    const p = provinces[pid - 1];
    const r = realmById.get(p.realmId);
    const powerScale = 1.15 - clamp((r?.power ?? 5) / 16, 0.1, 0.65);

    for (const nid of p.neighborIds) {
      const np = provinces[nid - 1];
      if (np.isRealmCapital && np.realmId && np.realmId !== p.realmId) continue;
      const d = Math.hypot(np.cx - p.cx, np.cy - p.cy);
      const elevPenalty = Math.abs(np.avgElevation - p.avgElevation) * 2.2;
      const nc = provDist[pid] + (d + 0.03 + elevPenalty) * powerScale;
      if (nc < provDist[nid]) {
        provDist[nid] = nc;
        np.realmId = p.realmId;
        realmHeap.push(nc, nid);
      }
    }
  }

  // Ensure disconnected island provinces still receive their nearest realm (maritime claim)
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

  // Sync each settlement's realm to its province & mark contested borderlands along war fronts
  for (const s of settlements) {
    if (s.provinceIndex > 0) {
      const p = provinces[s.provinceIndex - 1];
      if (!s.realmId) s.realmId = p.realmId;
      else if (s.kind === 'capital') p.realmId = s.realmId;
    }
  }
  let contestedCount = 0;
  for (const p of provinces) {
    if (contestedCount >= 2 || p.isRealmCapital) continue;
    const r = realmById.get(p.realmId);
    if (!r) continue;
    for (const nid of p.neighborIds) {
      const np = provinces[nid - 1];
      if (np.realmId && np.realmId !== p.realmId && r.relations[np.realmId] === 'war') {
        if (rng.chance(0.24)) {
          p.contested = true;
          contestedCount++;
          break;
        }
      }
    }
  }

  // 7. Build Connected Trade Roads, Mountain Passes & Sea Lanes (Minimum Spanning Tree + Explicit Routes + Trade Loops)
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

  // Explicit prompt routes first!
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

  // Connect settlements within each realm + major capitals via nearest-neighbor MST
  if (settlements.length >= 2) {
    const inTree = new Set([settlements[0].id]);
    while (inTree.size < settlements.length) {
      let bestA = null;
      let bestB = null;
      let bestD = 1e9;
      for (const a of settlements) {
        if (!inTree.has(a.id)) continue;
        for (const b of settlements) {
          if (inTree.has(b.id)) continue;
          const sameRealmBonus = a.realmId === b.realmId ? 0.72 : 1.0;
          const d = Math.hypot(a.x - b.x, a.y - b.y) * sameRealmBonus;
          if (d < bestD) { bestD = d; bestA = a; bestB = b; }
        }
      }
      if (!bestB) break;
      inTree.add(bestB.id);
      const preferredMode = bestA.isCoastal && bestB.isCoastal && bestD > 0.28 ? 'sea' : 'auto';
      addRoute(bestA, bestB, preferredMode);
    }

    // Add 3-5 strategic maritime trade lanes between coastal ports
    const ports = settlements.filter((s) => s.isCoastal || s.kind === 'port');
    for (let i = 0; i < ports.length; i++) {
      let nearest = null;
      let bestD = 1e9;
      for (let j = i + 1; j < ports.length; j++) {
        const d = Math.hypot(ports[i].x - ports[j].x, ports[i].y - ports[j].y);
        if (d > 0.14 && d < 0.52 && d < bestD) { bestD = d; nearest = ports[j]; }
      }
      if (nearest && routes.length < settlements.length + 7) {
        addRoute(ports[i], nearest, 'sea');
      }
    }
  }

  // Build Settlement Heat Field (powers warm hearth glow & orbital city night-lights!)
  const settlementHeat = new Float32Array(n);
  for (const s of settlements) {
    const strength = s.kind === 'capital' ? 1.0 : s.kind === 'city' ? 0.85 : s.kind === 'port' ? 0.78 : 0.55;
    const rad = s.kind === 'capital' ? 11 : s.kind === 'city' ? 8 : 6;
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
    // Helper: shortest route across the settlement graph (for interactive Route Planner)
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
      return {
        fromId,
        toId,
        totalMinutes: dist.get(toId),
        totalKm,
        routes: hops,
      };
    },
  };

  return recomputeBorderFields(geopolitics, terrain);
}
