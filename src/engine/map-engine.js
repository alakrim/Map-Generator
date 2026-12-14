// High-level Embeddable ATLAS MapEngine SDK.
// Drops into any DOM container (standalone studio, AllSim Android WebView, or any web app).
// Strict Zero-Invention Contract: renders ONLY explicit instructions/specs; asks for missing mandatory parameters.

import { parseTextToBlueprint } from '../core/parser.js';
import { validateMapSpec, MissingMapSpecError } from '../core/spec.js';
import { generateTerrain, BIOME_NAMES } from '../core/terrain.js';
import { generateGeopolitics, recomputeBorderFields } from '../core/geopolitics.js';
import { fromAllSimState, syncAllSimWorld, computeFogField } from '../core/allsim-adapter.js';
import { MAP_STYLES, registerStyle } from '../styles/themes.js';
import { MapCamera } from '../renderer/camera.js';
import { CanvasMapRenderer } from '../renderer/canvas-renderer.js';
import { WebGLMapRenderer } from '../renderer/webgl-renderer.js';
import { CartographicOverlay2D } from '../renderer/overlay-2d.js';
import { clamp } from '../core/rng.js';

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

export function buildWorldFromBlueprint(blueprint, { size = 512, fogOfWar = false } = {}) {
  const terrain = generateTerrain(blueprint, { size });
  const geopolitics = generateGeopolitics(blueprint, terrain);
  const fogField = new Float32Array(size * size).fill(1.0);
  const world = { blueprint, terrain, geopolitics, fogField, fogEnabled: fogOfWar };
  if (blueprint.visitedOnly) applyVisits(world, blueprint.visitedIds || [], blueprint.playerLocationId);
  return world;
}

export function generateWorldFromText(text, options = {}) {
  const blueprint = parseTextToBlueprint(text, options);
  if (!blueprint.validation?.valid && !options.allowIncomplete) {
    throw new MissingMapSpecError(blueprint.validation?.missing || []);
  }
  return buildWorldFromBlueprint(blueprint, options);
}

export class MapEngine {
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

export function createMapEngine(container, options = {}) {
  return new MapEngine(container, options);
}
