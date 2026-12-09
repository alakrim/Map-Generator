// High-level Embeddable ATLAS MapEngine SDK.
// Drops into any DOM container (standalone studio, AllSim Android WebView, or any web app).
// Coordinates world generation, WebGL2 3D rendering, 2D cartographic overlay, touch/mouse/keyboard camera,
// interactive picking, Fog of War, Route Planning, Era Chronicle playback, and PNG/JSON exports.

import { parseTextToBlueprint, enhanceBlueprintWithLLM } from '../core/parser.js';
import { generateTerrain, BIOME_NAMES } from '../core/terrain.js';
import { generateGeopolitics } from '../core/geopolitics.js';
import { createHistorySimulator } from '../core/simulation.js';
import { fromAllSimState, computeFogField } from '../core/allsim-adapter.js';
import { MAP_STYLES } from '../styles/themes.js';
import { MapCamera } from '../renderer/camera.js';
import { WebGLMapRenderer } from '../renderer/webgl-renderer.js';
import { CartographicOverlay2D } from '../renderer/overlay-2d.js';
import { clamp } from '../core/rng.js';

export function buildWorldFromBlueprint(blueprint, { size = 256, fogOfWar = false } = {}) {
  const terrain = generateTerrain(blueprint, { size });
  const geopolitics = generateGeopolitics(blueprint, terrain);
  const fogField = new Float32Array(size * size).fill(1.0);
  return { blueprint, terrain, geopolitics, fogField, fogEnabled: fogOfWar };
}

export function generateWorldFromText(text, options = {}) {
  const blueprint = parseTextToBlueprint(text, options);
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
    this.renderer = new WebGLMapRenderer(this.glCanvas);
    this.overlay = new CartographicOverlay2D(this.ovCanvas);

    this.world = null;
    this.history = null;
    this.historyTimer = null;
    this.isPlayingHistory = false;

    this.state = {
      styleId: options.style || 'skyrim',
      mapMode: options.mode || 'hybrid',
      timeOfDay: options.timeOfDay ?? 15.2,
      cloudDensity: options.cloudDensity ?? 0.56,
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
    };

    // Pointer / touch / keyboard interaction state
    this._keys = new Set();
    this._drag = null;
    this._touches = new Map();
    this._pinchPrev = null;
    this._lastHoverEmit = 0;
    this._rafId = null;
    this._lastTs = 0;
    this._disposed = false;

    this._bindEvents();
    this._resize();
    this._startLoop();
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

  // ======================== WORLD LOADING API ========================
  loadWorld(world, { applySuggestedStyle = false, resetCamera = true } = {}) {
    this.pauseHistory();
    this.world = world;
    this.history = createHistorySimulator(world);

    const bp = world.blueprint;
    if (applySuggestedStyle && bp?.suggestedStyle && MAP_STYLES[bp.suggestedStyle]) {
      this.state.styleId = bp.suggestedStyle;
    }
    if (bp?.climate) {
      this.state.timeOfDay = bp.climate.timeOfDay ?? this.state.timeOfDay;
      this.state.cloudDensity = bp.climate.cloudDensity ?? 0.56;
      this.state.weather = bp.climate.weather ?? 'clouds';
    }
    this.state.fogOfWar = !!world.fogEnabled;
    if (world.fogEnabled && this.state.mapMode !== 'fog') {
      this.state.mapMode = 'fog';
    } else if (!world.fogEnabled && this.state.mapMode === 'fog') {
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
    if (resetCamera) this.camera.setViewportDefaults();

    this._emit('worldLoaded', { world, history: this.history, state: { ...this.state } });
    return world;
  }

  loadFromText(text, options = {}) {
    const world = generateWorldFromText(text, options);
    return this.loadWorld(world, { applySuggestedStyle: !!options.autoStyle, resetCamera: options.resetCamera !== false });
  }

  async loadFromTextWithLLM(text, llmOptions = {}) {
    const bp = await enhanceBlueprintWithLLM(text, llmOptions);
    const world = buildWorldFromBlueprint(bp, llmOptions);
    return this.loadWorld(world, { applySuggestedStyle: !!llmOptions.autoStyle, resetCamera: true });
  }

  loadAllSim(allSimRunState, options = {}) {
    const world = fromAllSimState(allSimRunState, options);
    this.loadWorld(world, { applySuggestedStyle: options.autoStyle !== false, resetCamera: true });
    // Gently focus toward the player's location if available
    const playerLoc = world.geopolitics.settlements.find((s) => s.isPlayerHere);
    if (playerLoc && options.focusPlayer !== false) {
      this.camera.flyToUV(playerLoc.x, playerLoc.y, { distance: 1.15, pitch: 0.88 });
    }
    return world;
  }

  // ======================== LIVE SETTINGS & MODES API ========================
  setStyle(styleId) {
    if (!MAP_STYLES[styleId]) return;
    this.state.styleId = styleId;
    this._emit('stateChange', { ...this.state });
  }

  setMode(modeId) {
    this.state.mapMode = modeId;
    if (modeId === 'fog') {
      // If loading non-AllSim map into Fog of War mode, synthesize a dramatic starting discovery around capital 1!
      if (this.world && !this.world.blueprint?.isAllSim) {
        const cap = this.world.geopolitics.settlements.find((s) => s.kind === 'capital') || this.world.geopolitics.settlements[0];
        if (cap) {
          const connected = this.world.geopolitics.routes
            .filter((r) => r.fromId === cap.id || r.toId === cap.id)
            .map((r) => (r.fromId === cap.id ? r.toId : r.fromId));
          this.setFogOfWar([cap.id, ...connected], [cap.id], cap.id);
        }
      }
      this.state.fogOfWar = true;
    } else {
      this.state.fogOfWar = false;
    }
    this._emit('stateChange', { ...this.state });
  }

  setFogOfWar(knownIds, visitedIds = [], playerLocationId = null) {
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

  // ======================== CAMERA & NAVIGATION API ========================
  flyToSettlement(settlementId, distance = 0.56) {
    const s = this.world?.geopolitics.settlements.find((x) => x.id === settlementId);
    if (!s) return;
    this.selectSettlement(s.id);
    this.camera.flyToUV(s.x, s.y, { distance, pitch: 0.66 });
  }

  flyToRealm(realmId, distance = 0.92) {
    const r = this.world?.geopolitics.realms.find((x) => x.id === realmId);
    if (!r) return;
    this.selectRealm(r.id);
    const lx = r.label?.x ?? r.anchor?.x ?? 0.5;
    const ly = r.label?.y ?? r.anchor?.y ?? 0.5;
    this.camera.flyToUV(lx, ly, { distance, pitch: 0.86 });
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
    this.state.selectedSettlementId = s?.id || null;
    this.state.selectedProvinceIndex = s?.provinceIndex || 0;
    const realm = s ? this.world.geopolitics.realms.find((r) => r.id === s.realmId) : null;
    if (realm) {
      this.state.selectedRealmId = realm.id;
      this.state.selectedRealmIndex = realm.index;
      this.renderer.refreshDiplomacy(realm.id);
    }
    const prov = s?.provinceIndex ? this.world.geopolitics.provinces[s.provinceIndex - 1] : null;
    this._emit('select', { kind: 'settlement', settlement: s, province: prov, realm });
  }

  selectProvince(provIndex) {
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
    this._emit('select', { kind: 'none', settlement: null, province: null, realm: null });
  }

  planRoute(fromSettlementId, toSettlementId) {
    if (!this.world) return null;
    if (!fromSettlementId || !toSettlementId || fromSettlementId === toSettlementId) {
      this.state.plannedRoute = null;
      this._emit('routePlanned', null);
      return null;
    }
    const res = this.world.geopolitics.findShortestSettlementPath(fromSettlementId, toSettlementId);
    this.state.plannedRoute = res;
    this._emit('routePlanned', res);
    return res;
  }

  clearRoute() {
    this.state.plannedRoute = null;
    this._emit('routePlanned', null);
  }

  // ======================== ERA CHRONICLE PLAYBACK ========================
  stepHistory() {
    if (!this.history) return null;
    const snap = this.history.stepForward();
    this.renderer.refreshPolitical(this.state.selectedRealmId);
    this._emit('historyUpdate', { snap, cursor: this.history.cursor, length: this.history.length, playing: this.isPlayingHistory });
    return snap;
  }

  scrubHistory(index) {
    if (!this.history) return null;
    const snap = this.history.scrubTo(index);
    this.renderer.refreshPolitical(this.state.selectedRealmId);
    this._emit('historyUpdate', { snap, cursor: this.history.cursor, length: this.history.length, playing: this.isPlayingHistory });
    return snap;
  }

  playHistory(intervalMs = 1350) {
    if (this.isPlayingHistory) return;
    this.isPlayingHistory = true;
    this.historyTimer = setInterval(() => {
      if (this.history && this.history.length >= 80 && this.history.cursor >= this.history.length - 1) {
        this.pauseHistory();
        return;
      }
      this.stepHistory();
    }, intervalMs);
    this._emit('historyUpdate', {
      snap: this.history?.current, cursor: this.history?.cursor ?? 0, length: this.history?.length ?? 1, playing: true,
    });
  }

  pauseHistory() {
    this.isPlayingHistory = false;
    if (this.historyTimer) {
      clearInterval(this.historyTimer);
      this.historyTimer = null;
    }
    this._emit('historyUpdate', {
      snap: this.history?.current, cursor: this.history?.cursor ?? 0, length: this.history?.length ?? 1, playing: false,
    });
  }

  toggleHistoryPlay() {
    if (this.isPlayingHistory) this.pauseHistory();
    else this.playHistory();
  }

  // ======================== EXPORTS ========================
  exportPNG() {
    // Render one fresh frame synchronously to guarantee exact synchronization
    this.renderer.render(this.camera, this.state);
    this.overlay.render(this.camera, this.world, this.state);

    const out = document.createElement('canvas');
    out.width = this.glCanvas.width;
    out.height = this.glCanvas.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(this.glCanvas, 0, 0);
    ctx.drawImage(this.ovCanvas, 0, 0);

    // Subtle cartographer title watermark in lower-left corner of export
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
      engine: 'ATLAS Map-Generator v1.0',
      style: this.state.styleId,
      mode: this.state.mapMode,
      year: this.history?.year ?? null,
      blueprint,
      summary: {
        realms: geopolitics.realms.map((r) => ({
          id: r.id, name: r.name, government: r.government, color: r.color,
          provinces: r.provinceCount, population: r.population, relations: r.relations,
        })),
        settlements: geopolitics.settlements.map((s) => ({
          id: s.id, name: s.name, kind: s.kind, realmId: s.realmId, x: +s.x.toFixed(4), y: +s.y.toFixed(4), population: s.population,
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

    // Priority 1: Settlement emblem hit test
    const settlement = this.overlay.hitTestSettlement(sx, sy, 20);

    // Priority 2: 3D Heightfield terrain raymarch
    const style = MAP_STYLES[this.state.styleId] || MAP_STYLES.skyrim;
    const reliefScale = style.reliefScale * (this.state.reliefMultiplier ?? 1.0);
    const hit = this.camera.screenToTerrain(sx, sy, this.world.terrain, reliefScale);
    if (!hit) return { settlement, hit: null, province: null, realm: null };

    const { terrain, geopolitics } = this.world;
    const px = clamp(Math.round(hit.u * (terrain.width - 1)), 0, terrain.width - 1);
    const py = clamp(Math.round(hit.v * (terrain.height - 1)), 0, terrain.height - 1);
    const idx = py * terrain.width + px;
    const provIdx = geopolitics.provinceMap[idx];
    const province = provIdx > 0 ? geopolitics.provinces[provIdx - 1] : null;
    const realm = province ? geopolitics.realms.find((r) => r.id === province.realmId) : null;
    const altM = hit.elevation > terrain.seaLevel
      ? Math.round(((hit.elevation - terrain.seaLevel) / (1 - terrain.seaLevel)) * 4800)
      : Math.round(((hit.elevation - terrain.seaLevel) / terrain.seaLevel) * 1800);

    return {
      sx, sy, settlement, hit, province, realm,
      elevationMeters: altM,
      biomeName: BIOME_NAMES[terrain.biome[idx]] || 'Open Sea',
      lat: (0.5 - hit.v) * 110,
      lon: (hit.u - 0.5) * 160,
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

      // Two-finger touch pinch-zoom + rotate + tilt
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
        const dx = e.clientX - this._drag.lastX;
        const dy = e.clientY - this._drag.lastY;
        if (Math.hypot(e.clientX - this._drag.startX, e.clientY - this._drag.startY) > 4) {
          this._drag.moved = true;
        }
        if (this._drag.mode === 'orbit') {
          this.camera.orbitByScreenDelta(dx, dy);
        } else {
          this.camera.panByScreenDelta(dx, dy);
        }
        this._drag.lastX = e.clientX;
        this._drag.lastY = e.clientY;
        return;
      }

      // Live hover feedback (throttled cleanly)
      const now = performance.now();
      if (now - this._lastHoverEmit > 28) {
        this._lastHoverEmit = now;
        const info = this._pickAt(e.clientX, e.clientY);
        this.state.hoveredProvinceIndex = info?.province?.index || 0;
        this.state.hoveredSettlementId = info?.settlement?.id || null;
        el.style.cursor = info?.settlement ? 'pointer' : info?.province ? 'grab' : 'default';
        this._emit('hover', info);
      }
    };

    this._onPointerUp = (e) => {
      this._touches.delete(e.pointerId);
      if (this._touches.size < 2) this._pinchPrev = null;

      if (this._drag && this._drag.pointerId === e.pointerId) {
        const wasClick = !this._drag.moved && e.button === 0;
        this._drag = null;
        if (wasClick) {
          const info = this._pickAt(e.clientX, e.clientY);
          if (info?.settlement) this.selectSettlement(info.settlement.id);
          else if (info?.province) this.selectProvince(info.province.index);
          else this.clearSelection();
        }
      }
    };

    this._onDblClick = (e) => {
      const info = this._pickAt(e.clientX, e.clientY);
      if (info?.settlement) {
        this.flyToSettlement(info.settlement.id, 0.48);
      } else if (info?.hit) {
        this.camera.flyToUV(info.hit.u, info.hit.v, { distance: Math.max(0.45, this.camera.distance * 0.58), pitch: 0.65 });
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
      else if (k === ' ') { e.preventDefault(); this.toggleHistoryPlay(); }
    };
    this._onKeyUp = (e) => this._keys.delete(e.key.toLowerCase());

    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointercancel', this._onPointerUp);
    el.addEventListener('dblclick', this._onDblClick);
    el.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  _startLoop() {
    const scheduleNext = (delayMs) => {
      if (this._disposed) return;
      if (delayMs > 0) {
        this._paceTimer = setTimeout(() => {
          if (!this._disposed) this._rafId = requestAnimationFrame(tick);
        }, delayMs);
      } else {
        this._rafId = requestAnimationFrame(tick);
      }
    };

    const tick = (ts) => {
      if (this._disposed) return;
      const t0 = performance.now();
      const dt = this._lastTs ? Math.min(0.08, (ts - this._lastTs) / 1000) : 0.016;
      this._lastTs = ts;
      this.state.elapsedSec += dt;

      // Smooth keyboard camera flight
      const panSpeed = 420 * dt;
      if (this._keys.has('w') || this._keys.has('arrowup')) this.camera.panByScreenDelta(0, panSpeed);
      if (this._keys.has('s') || this._keys.has('arrowdown')) this.camera.panByScreenDelta(0, -panSpeed);
      if (this._keys.has('a') || this._keys.has('arrowleft')) this.camera.panByScreenDelta(panSpeed, 0);
      if (this._keys.has('d') || this._keys.has('arrowright')) this.camera.panByScreenDelta(-panSpeed, 0);
      if (this._keys.has('q')) this.camera.goalYaw -= 1.4 * dt;
      if (this._keys.has('e')) this.camera.goalYaw += 1.4 * dt;

      this.camera.step(dt);

      if (this.world) {
        this.renderer.render(this.camera, this.state);
        this.overlay.render(this.camera, this.world, this.state);
        this._emit('frame', {
          yaw: this.camera.yaw,
          pitch: this.camera.pitch,
          distance: this.camera.distance,
          zoom: this.camera.zoomNormalized,
        });
      }

      const frameMs = performance.now() - t0;
      // On hardware GPUs (frameMs < 18ms), run unthrottled 60fps+ rAF.
      // On CPU/software renderers (SwiftShader), yield briefly so pointer events and compositor never starve.
      const yieldMs = this.renderer.isSoftware || frameMs > 28 ? Math.min(60, Math.max(24, frameMs * 0.5)) : 0;
      scheduleNext(yieldMs);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this._disposed = true;
    this.pauseHistory();
    if (this._paceTimer) clearTimeout(this._paceTimer);
    if (this._rafId) cancelAnimationFrame(this._rafId);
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
    this.renderer.dispose();
    this.glCanvas.remove();
    this.ovCanvas.remove();
  }
}

export function createMapEngine(container, options = {}) {
  return new MapEngine(container, options);
}
