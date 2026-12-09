// ATLAS Studio Application Controller.
// Connects the floating cartographic HUD to the embeddable MapEngine SDK.

import {
  createMapEngine,
  MAP_STYLES,
  STYLE_LIST,
  MAP_MODES,
  WORLD_PRESETS,
  createSampleAllSimRun,
  formatTravelTime,
} from '../index.js';

const $ = (id) => document.getElementById(id);

function formatHour(h) {
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.floor((norm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatPop(n) {
  if (!n) return 'Uninhabited';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function showToast(msg) {
  const el = $('studio-toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

// Boot the live 3D WebGL2 MapEngine inside #map-viewport
const viewport = $('map-viewport');
const engine = createMapEngine(viewport, {
  style: 'skyrim',
  mode: 'hybrid',
  cloudDensity: 0.56,
  windSpeed: 1.0,
});

let activePresetId = WORLD_PRESETS[0].id;
let selectedTarget = null;

// ---------------- POPULATE DYNAMIC HUD CONTROLS ----------------
function renderQuickBars() {
  const stylesWrap = $('quick-styles');
  stylesWrap.innerHTML = '';
  for (const s of STYLE_LIST) {
    const btn = document.createElement('button');
    btn.className = `pill-btn${engine.state.styleId === s.id ? ' active' : ''}`;
    btn.textContent = s.shortName;
    btn.title = s.tagline;
    btn.dataset.style = s.id;
    btn.addEventListener('click', () => engine.setStyle(s.id));
    stylesWrap.appendChild(btn);
  }

  const modesWrap = $('quick-modes');
  modesWrap.innerHTML = '';
  for (const m of MAP_MODES) {
    const btn = document.createElement('button');
    btn.className = `pill-btn${engine.state.mapMode === m.id ? ' active' : ''}`;
    btn.textContent = m.label;
    btn.title = m.desc;
    btn.dataset.mode = m.id;
    btn.addEventListener('click', () => engine.setMode(m.id));
    modesWrap.appendChild(btn);
  }
}

function renderStyleGallery() {
  const wrap = $('style-gallery');
  wrap.innerHTML = '';
  for (const s of STYLE_LIST) {
    const btn = document.createElement('button');
    btn.className = `style-card${engine.state.styleId === s.id ? ' active' : ''}`;
    btn.dataset.style = s.id;
    btn.innerHTML = `
      <div class="style-swatches">${s.swatch.map((c) => `<span style="background:${c}"></span>`).join('')}</div>
      <div class="style-card-name">${s.name}</div>
      <div class="style-card-tag">${s.tagline}</div>
    `;
    btn.addEventListener('click', () => engine.setStyle(s.id));
    wrap.appendChild(btn);
  }
}

function renderPresets() {
  const wrap = $('preset-list');
  wrap.innerHTML = '';
  for (const p of WORLD_PRESETS) {
    const btn = document.createElement('button');
    btn.className = `preset-card${p.id === activePresetId ? ' active' : ''}`;
    btn.dataset.presetId = p.id;
    btn.innerHTML = `
      <div class="preset-top">
        <span class="preset-name">${p.name}</span>
        <span class="preset-badge">${p.badge}</span>
      </div>
    `;
    btn.addEventListener('click', () => loadPreset(p));
    wrap.appendChild(btn);
  }
}

function loadPreset(preset) {
  activePresetId = preset.id;
  renderPresets();
  $('prompt-input').value = preset.prompt;
  $('seed-input').value = preset.seed ? String(preset.seed) : '';

  if (preset.isAllSimDemo) {
    const sampleRun = createSampleAllSimRun();
    engine.loadAllSim(sampleRun, { fogOfWar: true, autoStyle: false });
    engine.setStyle(preset.style || 'warroom');
    engine.setMode('fog');
    showToast('Loaded AllSim Run with Live Fog of War');
  } else {
    engine.loadFromText(preset.prompt, { seed: preset.seed, autoStyle: false });
    engine.setStyle(preset.style || 'skyrim');
    engine.setMode(preset.mode || 'hybrid');
    showToast(`Forged ${preset.name}`);
  }
}

function syncUIState() {
  const st = engine.state;
  const style = MAP_STYLES[st.styleId] || MAP_STYLES.skyrim;
  document.body.dataset.uiTheme = style.uiTheme || 'dark';

  // Quick pills & gallery active states
  document.querySelectorAll('#quick-styles .pill-btn, #style-gallery .style-card').forEach((el) => {
    el.classList.toggle('active', el.dataset.style === st.styleId);
  });
  document.querySelectorAll('#quick-modes .pill-btn').forEach((el) => {
    el.classList.toggle('active', el.dataset.mode === st.mapMode);
  });

  // Sliders & checkboxes
  $('slider-time').value = st.timeOfDay.toFixed(1);
  $('val-time').textContent = formatHour(st.timeOfDay);
  $('slider-clouds').value = st.cloudDensity.toFixed(2);
  $('val-clouds').textContent = `${Math.round(st.cloudDensity * 100)}%`;
  $('slider-wind').value = st.windSpeed.toFixed(2);
  $('val-wind').textContent = `${st.windSpeed.toFixed(1)}×`;
  $('slider-relief').value = st.reliefMultiplier.toFixed(2);
  $('val-relief').textContent = `${st.reliefMultiplier.toFixed(1)}×`;
  if (st.weather) $('select-weather').value = st.weather;

  $('chk-borders').checked = st.showBorders;
  $('chk-labels').checked = st.showLabels;
  $('chk-routes').checked = st.showRoutes;
  $('chk-clouds').checked = st.showClouds;
  $('chk-weather').checked = st.showWeather;
}

function renderAtlasIndex(filter = '') {
  if (!engine.world) return;
  const q = filter.trim().toLowerCase();
  const { realms, settlements } = engine.world.geopolitics;
  const realmById = new Map(realms.map((r) => [r.id, r]));

  const rWrap = $('realm-index');
  rWrap.innerHTML = '';
  for (const r of realms) {
    if (q && !r.name.toLowerCase().includes(q) && !r.government.toLowerCase().includes(q)) continue;
    const btn = document.createElement('button');
    btn.className = 'index-row';
    btn.innerHTML = `
      <span class="index-left">
        <span class="swatch-dot" style="background:${r.color}"></span>
        <strong>${r.name}</strong>
      </span>
      <span class="index-meta">${r.provinceCount} prov · ${formatPop(r.population)}</span>
    `;
    btn.addEventListener('click', () => engine.flyToRealm(r.id));
    rWrap.appendChild(btn);
  }

  const sWrap = $('settlement-index');
  sWrap.innerHTML = '';
  for (const s of settlements) {
    if (engine.state.fogOfWar && s.discovery === 'unknown') continue;
    if (q && !s.name.toLowerCase().includes(q) && !s.kind.toLowerCase().includes(q)) continue;
    const r = realmById.get(s.realmId);
    const btn = document.createElement('button');
    btn.className = 'index-row';
    btn.innerHTML = `
      <span class="index-left">
        <span class="swatch-dot" style="background:${r?.color || '#d7a64a'}"></span>
        <strong>${s.isPlayerHere ? '★ ' : ''}${s.name}</strong>
      </span>
      <span class="index-meta">${s.kind} · ${formatPop(s.population)}</span>
    `;
    btn.addEventListener('click', () => engine.flyToSettlement(s.id));
    sWrap.appendChild(btn);
  }
}

function renderDossier(payload) {
  const card = $('dossier-card');
  if (!payload || payload.kind === 'none' || (!payload.settlement && !payload.province && !payload.realm)) {
    card.hidden = true;
    selectedTarget = null;
    return;
  }
  selectedTarget = payload;
  card.hidden = false;

  const { settlement, province, realm } = payload;
  const { realms, settlements, routes } = engine.world.geopolitics;
  const realmById = new Map(realms.map((r) => [r.id, r]));

  $('dossier-swatch').style.background = realm?.color || '#d7a64a';

  if (settlement) {
    $('dossier-kind').textContent = `${settlement.kind.toUpperCase()}${settlement.isPlayerHere ? ' · YOU ARE HERE' : ''}${settlement.discovery === 'known' ? ' · RUMORED' : ''}`;
    $('dossier-name').textContent = settlement.name;
    $('dossier-sub').textContent = realm ? `${realm.name} · ${settlement.biome}` : settlement.biome;
    $('dossier-desc').textContent = settlement.description || `A strategic ${settlement.kind} nestled in ${province?.name || 'the frontier'}.`;

    const altM = Math.max(0, Math.round(((settlement.elevation - engine.world.terrain.seaLevel) / (1 - engine.world.terrain.seaLevel)) * 4600));
    $('dossier-metrics').innerHTML = `
      <div class="metric-box"><span class="metric-label">Population</span><span class="metric-val">${formatPop(settlement.population)}</span></div>
      <div class="metric-box"><span class="metric-label">Prosperity</span><span class="metric-val">${settlement.prosperity ?? 55}%</span></div>
      <div class="metric-box"><span class="metric-label">Elevation</span><span class="metric-val">${altM} m</span></div>
      <div class="metric-box"><span class="metric-label">Province</span><span class="metric-val">${province?.name || 'Frontier'}</span></div>
    `;
  } else if (province) {
    $('dossier-kind').textContent = province.contested ? 'CONTESTED PROVINCE' : 'PROVINCE';
    $('dossier-name').textContent = province.name;
    $('dossier-sub').textContent = realm ? `${realm.name} · ${province.biome}` : province.biome;
    $('dossier-desc').textContent = realm?.lore || 'A territorial subdivision bounded by natural ridges and rivers.';

    $('dossier-metrics').innerHTML = `
      <div class="metric-box"><span class="metric-label">Population</span><span class="metric-val">${formatPop(province.population)}</span></div>
      <div class="metric-box"><span class="metric-label">Garrison</span><span class="metric-val">${formatPop(province.garrison)}</span></div>
      <div class="metric-box"><span class="metric-label">Prosperity</span><span class="metric-val">${province.prosperity}%</span></div>
      <div class="metric-box"><span class="metric-label">Coastline</span><span class="metric-val">${province.coastal ? 'Maritime' : 'Inland'}</span></div>
    `;
  } else if (realm) {
    $('dossier-kind').textContent = realm.government.toUpperCase();
    $('dossier-name').textContent = realm.name;
    $('dossier-sub').textContent = `${realm.provinceCount} Provinces · Power ${realm.power}/10`;
    $('dossier-desc').textContent = realm.lore || '';
    $('dossier-metrics').innerHTML = `
      <div class="metric-box"><span class="metric-label">Population</span><span class="metric-val">${formatPop(realm.population)}</span></div>
      <div class="metric-box"><span class="metric-label">Provinces</span><span class="metric-val">${realm.provinceCount}</span></div>
    `;
  }

  // Build Extra Section: Diplomacy, Connected Routes, Route Planner, and AllSim Sub-Locations
  const extra = $('dossier-extra');
  extra.innerHTML = '';

  if (realm) {
    const relEntries = Object.entries(realm.relations || {}).filter(([, v]) => v && v !== 'neutral');
    if (relEntries.length) {
      const h = document.createElement('div');
      h.className = 'section-heading';
      h.textContent = 'Diplomatic Stance';
      extra.appendChild(h);

      const list = document.createElement('div');
      list.className = 'diplo-list';
      for (const [otherId, rel] of relEntries) {
        const other = realmById.get(otherId);
        if (!other) continue;
        const chip = document.createElement('button');
        chip.className = `diplo-chip ${rel}`;
        chip.innerHTML = `<span class="swatch-dot" style="background:${other.color}"></span>${other.name} · ${rel.toUpperCase()}`;
        chip.addEventListener('click', () => {
          engine.setMode('diplomacy');
          engine.flyToRealm(other.id);
        });
        list.appendChild(chip);
      }
      extra.appendChild(list);
    }
  }

  if (settlement) {
    // Route Planner
    const h = document.createElement('div');
    h.className = 'section-heading';
    h.textContent = 'Route & Travel Planner';
    extra.appendChild(h);

    const row = document.createElement('div');
    row.className = 'route-planner-row';
    const sel = document.createElement('select');
    sel.innerHTML = `<option value="">Measure route to…</option>` + settlements
      .filter((x) => x.id !== settlement.id && (!engine.state.fogOfWar || x.discovery !== 'unknown'))
      .map((x) => `<option value="${x.id}"${engine.state.plannedRoute?.toId === x.id ? ' selected' : ''}>${x.name} (${x.kind})</option>`)
      .join('');
    sel.addEventListener('change', () => {
      if (!sel.value) engine.clearRoute();
      else engine.planRoute(settlement.id, sel.value);
      renderDossier(selectedTarget);
    });
    row.appendChild(sel);
    extra.appendChild(row);

    if (engine.state.plannedRoute && engine.state.plannedRoute.fromId === settlement.id) {
      const pr = engine.state.plannedRoute;
      const sum = document.createElement('div');
      sum.className = 'route-summary';
      sum.textContent = `Shortest path: ${formatTravelTime(pr.totalMinutes)} · ${pr.totalKm} km (${pr.routes.length} leg${pr.routes.length === 1 ? '' : 's'})`;
      extra.appendChild(sum);
    }

    // Direct Connections
    const direct = routes.filter((r) => r.fromId === settlement.id || r.toId === settlement.id);
    if (direct.length) {
      const ch = document.createElement('div');
      ch.className = 'section-heading';
      ch.textContent = 'Direct Ways Out';
      extra.appendChild(ch);
      const ul = document.createElement('div');
      ul.className = 'index-list';
      for (const r of direct.slice(0, 5)) {
        const otherId = r.fromId === settlement.id ? r.toId : r.fromId;
        const other = settlements.find((x) => x.id === otherId);
        if (!other || (engine.state.fogOfWar && other.discovery === 'unknown')) continue;
        const b = document.createElement('button');
        b.className = 'index-row';
        b.innerHTML = `<strong>${other.name}</strong><span class="index-meta">${r.kind} · ${formatTravelTime(r.travelMinutes)}</span>`;
        b.addEventListener('click', () => {
          engine.planRoute(settlement.id, other.id);
          engine.flyToSettlement(other.id, 0.58);
        });
        ul.appendChild(b);
      }
      extra.appendChild(ul);
    }

    // AllSim child locations (districts/buildings inside a settlement!)
    if (settlement.children?.length) {
      const ih = document.createElement('div');
      ih.className = 'section-heading';
      ih.textContent = 'Local Districts (AllSim)';
      extra.appendChild(ih);
      const ul = document.createElement('div');
      ul.className = 'index-list';
      for (const child of settlement.children) {
        const div = document.createElement('div');
        div.className = 'index-row';
        div.innerHTML = `<strong>${child.name}</strong><span class="index-meta">${child.type || 'district'}</span>`;
        ul.appendChild(div);
      }
      extra.appendChild(ul);
    }
  }
}

function syncHistoryUI(info) {
  if (!engine.history) return;
  const snap = info?.snap || engine.history.current;
  const cursor = info?.cursor ?? engine.history.cursor;
  const len = info?.length ?? engine.history.length;
  const playing = info?.playing ?? engine.isPlayingHistory;

  $('val-year').textContent = String(snap.year);
  $('chronicle-ticker').textContent = snap.eventText || '';
  const slider = $('slider-history');
  slider.max = String(Math.max(0, len - 1));
  slider.value = String(cursor);
  $('btn-hist-play').textContent = playing ? '⏸' : '▶';
}

// ---------------- ENGINE EVENTS ----------------
engine.on('worldLoaded', ({ world }) => {
  $('world-title-badge').textContent = `${world.blueprint.title} · ${world.blueprint.subtitle}`;
  syncUIState();
  syncHistoryUI();
  renderAtlasIndex($('atlas-search').value);
  $('dossier-card').hidden = true;
});

engine.on('stateChange', () => {
  syncUIState();
  renderAtlasIndex($('atlas-search').value);
});

engine.on('select', (payload) => {
  renderDossier(payload);
});

engine.on('historyUpdate', (info) => {
  syncHistoryUI(info);
  renderAtlasIndex($('atlas-search').value);
  if (selectedTarget) renderDossier(selectedTarget);
});

engine.on('hover', (info) => {
  if (!info || !info.hit) {
    $('telemetry-place').textContent = 'Open Atlas';
    return;
  }
  const latStr = `${Math.abs(info.lat).toFixed(1)}°${info.lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(info.lon).toFixed(1)}°${info.lon >= 0 ? 'E' : 'W'}`;
  const elevStr = info.elevationMeters >= 0 ? `${info.elevationMeters}m` : `${info.elevationMeters}m`;
  $('telemetry-coords').textContent = `${latStr} · ${lonStr} · ${elevStr}`;
  if (info.settlement) {
    $('telemetry-place').textContent = `${info.settlement.name} (${info.settlement.kind})`;
  } else if (info.province && info.realm) {
    $('telemetry-place').textContent = `${info.province.name} · ${info.realm.name}`;
  } else {
    $('telemetry-place').textContent = info.biomeName;
  }
});

engine.on('frame', ({ yaw }) => {
  const deg = (yaw * 180) / Math.PI;
  $('compass-svg').style.transform = `rotate(${deg.toFixed(1)}deg)`;
});

// ---------------- STUDIO UI INTERACTIONS ----------------
$('btn-toggle-drawer').addEventListener('click', () => {
  const drawer = $('studio-drawer');
  const collapsed = drawer.classList.toggle('collapsed');
  $('btn-toggle-drawer').setAttribute('aria-expanded', String(!collapsed));
});

document.querySelectorAll('.drawer-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.drawer-tab').forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    document.querySelectorAll('.drawer-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `tab-${tab.dataset.tab}`);
    });
  });
});

function triggerForge({ randomizeSeed = false } = {}) {
  const prompt = $('prompt-input').value.trim();
  if (!prompt) {
    showToast('Enter a world description first');
    return;
  }
  let seed = $('seed-input').value.trim();
  if (randomizeSeed) {
    seed = String(Math.floor(Math.random() * 999999));
    $('seed-input').value = seed;
  }
  const autoStyle = $('chk-autostyle').checked;
  activePresetId = null;
  renderPresets();
  engine.loadFromText(prompt, {
    seed: seed ? Number(seed) || seed : undefined,
    autoStyle,
  });
  showToast(`Forged ${engine.world.blueprint.title}`);
}

$('btn-forge').addEventListener('click', () => triggerForge({ randomizeSeed: false }));
$('btn-variant').addEventListener('click', () => triggerForge({ randomizeSeed: true }));
$('prompt-input').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    triggerForge({ randomizeSeed: false });
  }
});

$('btn-forge-llm').addEventListener('click', async () => {
  const apiKey = $('llm-key').value.trim();
  const model = $('llm-model').value.trim() || 'openai/gpt-4o-mini';
  const prompt = $('prompt-input').value.trim();
  if (!apiKey) {
    showToast('Add an OpenRouter API key or use instant offline Forge');
    return;
  }
  $('btn-forge-llm').disabled = true;
  $('btn-forge-llm').textContent = 'Drafting Blueprint…';
  try {
    await engine.loadFromTextWithLLM(prompt, { apiKey, model, autoStyle: $('chk-autostyle').checked });
    showToast(engine.world.blueprint.llmEnhanced ? 'AI Architect Blueprint Forged' : 'Used Local Semantic Fallback');
  } finally {
    $('btn-forge-llm').disabled = false;
    $('btn-forge-llm').textContent = 'Forge with AI Architect';
  }
});

// Atmosphere controls
document.querySelectorAll('.time-presets .mini-pill').forEach((btn) => {
  btn.addEventListener('click', () => engine.setTimeOfDay(Number(btn.dataset.hour)));
});
$('slider-time').addEventListener('input', (e) => engine.setTimeOfDay(Number(e.target.value)));
$('slider-clouds').addEventListener('input', (e) => engine.setCloudDensity(Number(e.target.value)));
$('slider-wind').addEventListener('input', (e) => engine.setWindSpeed(Number(e.target.value)));
$('slider-relief').addEventListener('input', (e) => engine.setReliefMultiplier(Number(e.target.value)));
$('select-weather').addEventListener('change', (e) => engine.setWeather(e.target.value));

$('chk-borders').addEventListener('change', (e) => engine.setLayerFlags({ showBorders: e.target.checked }));
$('chk-labels').addEventListener('change', (e) => engine.setLayerFlags({ showLabels: e.target.checked }));
$('chk-routes').addEventListener('change', (e) => engine.setLayerFlags({ showRoutes: e.target.checked }));
$('chk-clouds').addEventListener('change', (e) => engine.setLayerFlags({ showClouds: e.target.checked }));
$('chk-weather').addEventListener('change', (e) => engine.setLayerFlags({ showWeather: e.target.checked }));

$('atlas-search').addEventListener('input', (e) => renderAtlasIndex(e.target.value));
$('btn-close-dossier').addEventListener('click', () => engine.clearSelection());

// History controls
$('btn-hist-play').addEventListener('click', () => engine.toggleHistoryPlay());
$('btn-hist-step').addEventListener('click', () => engine.stepHistory());
$('btn-hist-reset').addEventListener('click', () => engine.scrubHistory(0));
$('slider-history').addEventListener('input', (e) => engine.scrubHistory(Number(e.target.value)));

// Navigation instruments
$('compass-rose').addEventListener('click', () => engine.resetNorth());
$('btn-zoom-in').addEventListener('click', () => engine.zoomIn());
$('btn-zoom-out').addEventListener('click', () => engine.zoomOut());
$('btn-tilt-low').addEventListener('click', () => engine.adjustPitch(-0.22));
$('btn-tilt-top').addEventListener('click', () => engine.adjustPitch(0.28));
$('btn-reset-view').addEventListener('click', () => engine.resetView());

// Export Modal
const SDK_SNIPPET = `import { createMapEngine } from './Map-Generator/src/index.js';

const map = createMapEngine(document.getElementById('map-root'), {
  style: 'warroom', // skyrim | parchment | political | warroom | celestial | orbital
  mode: 'fog',      // hybrid | terrain | political | diplomacy | prosperity | fog
});

// Option A: Generate directly from text prompt
map.loadFromText("A shattered northern empire of frozen fjords...");

// Option B: Feed an AllSim Run state directly (auto Fog of War from places_known.json!)
map.loadAllSim(allSimRunState, {
  actorId: allSimRunState.meta.ui.userActorId,
  fogOfWar: true,
});

map.on('select', ({ settlement, realm }) => {
  console.log('Clicked:', settlement?.name, realm?.name);
});`;

$('btn-export-open').addEventListener('click', () => {
  $('sdk-snippet').textContent = SDK_SNIPPET;
  $('export-modal').hidden = false;
});
$('btn-export-close').addEventListener('click', () => { $('export-modal').hidden = true; });
$('export-modal').addEventListener('click', (e) => {
  if (e.target === $('export-modal')) $('export-modal').hidden = true;
});

$('btn-dl-png').addEventListener('click', () => {
  const url = engine.exportPNG();
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(engine.world?.blueprint?.title || 'atlas-map').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  a.click();
  showToast('PNG Snapshot Exported');
});

$('btn-dl-json').addEventListener('click', () => {
  const blob = new Blob([engine.exportBlueprintJSON()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(engine.world?.blueprint?.title || 'atlas-world').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Blueprint JSON Exported');
});

$('btn-copy-snippet').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(SDK_SNIPPET);
    showToast('SDK Snippet Copied');
  } catch {
    showToast('Select & copy snippet manually');
  }
});

// Collapse drawer automatically on very small viewports so the 3D map owns the screen
if (window.innerWidth < 860) {
  $('studio-drawer').classList.add('collapsed');
  $('btn-toggle-drawer').setAttribute('aria-expanded', 'false');
}

// Initial render & showcase load
renderQuickBars();
renderStyleGallery();
renderPresets();
loadPreset(WORLD_PRESETS[0]);
