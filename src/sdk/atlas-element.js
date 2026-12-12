// Native Shadow-DOM Web Component (<atlas-map>) for Universal Drop-In Embedding!
// Works with zero build step in vanilla HTML, AllSim (Capacitor/Android WebView), React, Vue, Svelte, or Lit.
// Complete CSS isolation via Shadow DOM + full reactive attributes, JS properties, and bubbling CustomEvents.

import { MapEngine } from '../engine/map-engine.js';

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

export class AtlasMapElement extends BaseHTMLElement {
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

export function registerAtlasElement(tagName = 'atlas-map') {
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
