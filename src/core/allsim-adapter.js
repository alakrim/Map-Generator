// First-Class AllSim Adapter: converts an AllSim Run state directly into a living 3D ATLAS world!
// Ingests world/geography.json, world/settlements.json, world/factions.json,
// time/clock.json, and actors/places_known.json (driving real-time Fog of War!).

import { createRng, hashString, clamp } from './rng.js';
import { HERALDIC_PALETTE, parseTextToBlueprint } from './parser.js';
import { generateTerrain } from './terrain.js';
import { generateGeopolitics } from './geopolitics.js';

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
export function computeFogField(terrain, settlements, { knownIds = null, visitedIds = null, playerLocationId = null, visitedOnly = false } = {}) {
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
export function resolveTopLocationId(locId, allLocs) {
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
export function fromAllSimState(S, { actorId = null, fogOfWar = true, size = 512, style = 'warroom', visitedOnly = false } = {}) {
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
export function syncAllSimWorld(world, S, { actorId = null, fogOfWar = true, size = 512, style = 'warroom', visitedOnly = !!world?.blueprint?.visitedOnly } = {}) {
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
