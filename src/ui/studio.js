// ATLAS Studio Application Controller.
// Enforces the Strict Zero-Invention Charter: asks for missing mandatory map specs, never fabricates factions/stats.

import {
  createMapEngine,
  MAP_STYLES,
  STYLE_LIST,
  MAP_MODES,
  LANDFORMS,
  CLIMATES,
  SCOPES,
  URBAN_DENSITIES,
  RELIEF_PROFILES,
  WORLD_PRESETS,
  createSampleAllSimRun,
  formatTravelTime,
} from '../index.js';

const $ = (id) => document.getElementById(id);

// Escape authored names, IDs and lore wherever Studio uses HTML templates.
function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function formatHour(h) {
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.floor((norm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatPop(n) {
  if (n === null || n === undefined) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function showToast(msg) {
  const el = $('studio-toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2600);
}

// Boot the live 3D WebGL2 MapEngine inside #map-viewport
const viewport = $('map-viewport');
const engine = createMapEngine(viewport, {
  style: WORLD_PRESETS[0].style || 'skyrim',
  mode: 'hybrid',
  cloudDensity: 0.44,
  windSpeed: 1.0,
});

let activePresetId = WORLD_PRESETS[0].id;
let selectedTarget = null;
let explicitRealms = [];

// ---------------- MANDATORY & OPTIONAL SPEC CONTROLS ----------------
function populateSpecDropdowns() {
  const fill = (selectEl, items, placeholder) => {
    selectEl.innerHTML = `<option value="">${placeholder}</option>` + items
      .map((item) => `<option value="${item.id}">${item.label || item.name}</option>`)
      .join('');
  };
  fill($('spec-landform'), LANDFORMS, '— Auto or Select —');
  fill($('spec-climate'), CLIMATES, '— Auto or Select —');
  fill($('spec-style'), STYLE_LIST.map((s) => ({ id: s.id, label: s.name })), '— Auto or Select —');
  fill($('spec-scope'), SCOPES, '— Auto or Select —');
  fill($('spec-urban'), URBAN_DENSITIES, '— Auto from text —');
  fill($('spec-relief'), RELIEF_PROFILES, '— Auto from text —');
}

function buildCurrentSpecOptions({ randomizeSeed = false } = {}) {
  let seed = $('seed-input').value.trim();
  if (randomizeSeed) {
    seed = String(Math.floor(Math.random() * 999999));
    $('seed-input').value = seed;
  }
  const opts = {
    gameDefaults: true,
    seed: seed ? (Number(seed) || seed) : undefined,
    landform: $('spec-landform').value || undefined,
    climateId: $('spec-climate').value || undefined,
    style: $('spec-style').value || undefined,
    scope: $('spec-scope').value || undefined,
    urbanDensity: $('spec-urban').value || undefined,
    reliefProfile: $('spec-relief').value || undefined,
    realms: explicitRealms.length ? explicitRealms.map((r) => ({ ...r })) : undefined,
    connectSettlements: $('chk-connect-roads').checked ? true : undefined,
    autoStyle: true,
  };
  return opts;
}

function updateSpecStatusHints() {
  const prompt = $('prompt-input').value.trim();
  const opts = buildCurrentSpecOptions();
  let res;
  try {
    res = engine.validateTextSpec(prompt, opts);
  } catch (error) {
    $('game-hint').textContent = error.message;
    return;
  }
  $('game-hint').textContent = prompt
    ? [res.blueprint.landform, res.blueprint.climateId, res.blueprint.style, res.blueprint.architecture,
       res.blueprint.visitedOnly && 'Visited only'].filter(Boolean).join(' · ') || 'Choose the required fields below.'
    : 'Try “seven pirate islands” or paste a JSON map spec. New Blank clears preset overrides.';
  const bp = res.blueprint;
  if (bp.visitedOnly && !bp.settlements.length && !bp.requestedCityCount) {
    $('game-hint').textContent = 'Name a starting place, for example “A mystery in the town of Greyhaven”.';
  }

  const updateHint = (hintId, selectedVal, detectedVal, optional = false) => {
    const el = $(hintId);
    if (!el) return;
    if (selectedVal) {
      el.textContent = 'Set';
      el.classList.remove('missing');
      el.classList.remove('auto');
    } else if (detectedVal) {
      el.textContent = optional ? detectedVal : 'From text';
      el.classList.remove('missing');
      el.classList.toggle('auto', optional);
    } else {
      el.textContent = optional ? 'Auto' : 'Required';
      el.classList.toggle('missing', !optional);
      el.classList.toggle('auto', optional);
    }
  };

  updateHint('hint-landform', opts.landform, bp.landform);
  updateHint('hint-climate', opts.climateId, bp.climateId);
  updateHint('hint-style', opts.style, bp.style);
  updateHint('hint-scope', opts.scope, bp.scope);
  updateHint('hint-urban', opts.urbanDensity, bp.urbanDensity, true);
  updateHint('hint-relief', opts.reliefProfile, bp.reliefProfile, true);

  // If the validation alert is already visible, refresh it dynamically as the user fills in answers!
  if (!$('validation-panel').hidden) {
    if (res.valid) {
      clearValidationErrors();
    } else {
      renderValidationErrors(res.missing);
    }
  }
}

function clearValidationErrors() {
  const panel = $('validation-panel');
  panel.hidden = true;
  panel.innerHTML = '';
  document.querySelectorAll('.spec-field').forEach((f) => f.classList.remove('is-missing'));
}

function renderValidationErrors(missing) {
  const panel = $('validation-panel');
  panel.hidden = false;
  const missingFields = new Set(missing.map((m) => m.field));

  document.querySelectorAll('.spec-field').forEach((f) => {
    f.classList.toggle('is-missing', missingFields.has(f.dataset.field));
  });

  panel.innerHTML = `<div class="val-title">Mandatory Information Required (${missing.length})</div>`;

  const fieldToSelect = {
    landform: 'spec-landform',
    climateId: 'spec-climate',
    style: 'spec-style',
    scope: 'spec-scope',
  };

  for (const item of missing) {
    const wrap = document.createElement('div');
    wrap.className = 'val-item';
    wrap.innerHTML = `<strong>${item.label}</strong><p>${item.prompt}</p>`;

    const chips = document.createElement('div');
    chips.className = 'val-chips';

    if (item.field === 'realms') {
      const physBtn = document.createElement('button');
      physBtn.type = 'button';
      physBtn.className = 'val-chip';
      physBtn.textContent = 'Use Physical Only (0 Factions)';
      physBtn.addEventListener('click', () => {
        $('spec-scope').value = 'physical';
        updateSpecStatusHints();
      });
      chips.appendChild(physBtn);

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'val-chip';
      addBtn.textContent = '+ Add Explicit Territory Below';
      addBtn.addEventListener('click', () => {
        $('territories-details').open = true;
        $('input-realm-name').focus();
      });
      chips.appendChild(addBtn);
    } else if (item.options?.length) {
      const selectId = fieldToSelect[item.field];
      for (const opt of item.options.slice(0, 8)) {
        const label = item.field === 'style' ? (MAP_STYLES[opt.id]?.shortName || opt.label) : opt.label;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'val-chip';
        btn.textContent = label;
        btn.addEventListener('click', () => {
          if (selectId && $(selectId)) $(selectId).value = opt.id;
          updateSpecStatusHints();
        });
        chips.appendChild(btn);
      }
    }

    wrap.appendChild(chips);
    panel.appendChild(wrap);
  }
}

function renderExplicitRealms() {
  $('explicit-count').textContent = String(explicitRealms.length);
  const wrap = $('explicit-realm-list');
  wrap.innerHTML = '';
  for (let i = 0; i < explicitRealms.length; i++) {
    const r = explicitRealms[i];
    const tag = document.createElement('span');
    tag.className = 'realm-tag';
    tag.innerHTML = `<span>${escapeHtml(r.name)}${r.direction ? ` (${escapeHtml(r.direction)})` : ''}</span><button type="button" aria-label="Remove ${escapeHtml(r.name)}">✕</button>`;
    tag.querySelector('button').addEventListener('click', () => {
      explicitRealms.splice(i, 1);
      renderExplicitRealms();
      updateSpecStatusHints();
    });
    wrap.appendChild(tag);
  }
}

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
      <div class="style-card-name">${escapeHtml(s.name)}</div>
      <div class="style-card-tag">${s.tagline}</div>
    `;
    btn.addEventListener('click', () => engine.setStyle(s.id));
    wrap.appendChild(btn);
  }
}

function renderPresets() {
  const wrap = $('preset-list');
  wrap.innerHTML = '';
  const examples = WORLD_PRESETS.slice().sort((a, b) => Number(b.prompt.startsWith('{')) - Number(a.prompt.startsWith('{')));
  for (const p of examples) {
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
  explicitRealms = [];
  renderExplicitRealms();
  clearValidationErrors();
  renderPresets();

  $('prompt-input').value = preset.prompt;
  $('seed-input').value = preset.seed ? String(preset.seed) : '';
  $('spec-landform').value = preset.landform || '';
  $('spec-climate').value = preset.climateId || '';
  $('spec-style').value = preset.style || '';
  $('spec-scope').value = preset.scope || '';
  $('spec-urban').value = preset.urbanDensity || '';
  $('spec-relief').value = preset.reliefProfile || '';
  $('chk-connect-roads').checked = !!preset.connectSettlements;

  if (preset.isAllSimDemo) {
    const sampleRun = createSampleAllSimRun();
    engine.loadAllSim(sampleRun, { fogOfWar: true, autoStyle: false });
    engine.setStyle(preset.style || 'warroom');
    engine.setMode('fog');
    updateSpecStatusHints();
    showToast('Loaded AllSim Live Run (Zero Invented Entities)');
  } else {
    const res = engine.loadFromText(preset.prompt, {
      seed: preset.seed,
      landform: preset.landform,
      climateId: preset.climateId,
      style: preset.style,
      scope: preset.scope,
      urbanDensity: preset.urbanDensity || undefined,
      reliefProfile: preset.reliefProfile || undefined,
      connectSettlements: preset.connectSettlements,
      autoStyle: true,
      mode: preset.mode || null,
    });
    updateSpecStatusHints();
    if (res.ok) {
      showToast(`Forged ${preset.name}`);
    } else {
      renderValidationErrors(res.missing);
    }
  }
}

function syncUIState() {
  const st = engine.state;
  const mystery = engine.world?.blueprint.visitedOnly;
  $('btn-visit').hidden = !mystery || !engine.world.geopolitics.settlements.some(s => s.discovery === 'unknown');
  const style = MAP_STYLES[st.styleId] || MAP_STYLES.skyrim;
  document.body.dataset.uiTheme = style.uiTheme || 'dark';

  document.querySelectorAll('#quick-styles .pill-btn, #style-gallery .style-card').forEach((el) => {
    el.classList.toggle('active', el.dataset.style === st.styleId);
  });
  document.querySelectorAll('#quick-modes .pill-btn').forEach((el) => {
    el.disabled = !!mystery && el.dataset.mode !== 'fog';
    el.classList.toggle('active', el.dataset.mode === st.mapMode);
  });

  const timeStr = formatHour(st.timeOfDay);
  const cloudPct = `${Math.round(st.cloudDensity * 100)}%`;

  $('slider-time').value = st.timeOfDay.toFixed(1);
  $('val-time').textContent = timeStr;
  $('bar-time').value = st.timeOfDay.toFixed(1);
  $('bar-time-val').textContent = timeStr;

  $('slider-clouds').value = st.cloudDensity.toFixed(2);
  $('val-clouds').textContent = cloudPct;
  $('bar-clouds').value = st.cloudDensity.toFixed(2);
  $('bar-clouds-val').textContent = cloudPct;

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
  if (engine.world.blueprint.visitedOnly) {
    rWrap.textContent = 'Visited places only';
  } else if (realms.length === 0) {
    rWrap.innerHTML = '<p class="small-copy">Pure physical map — 0 territories declared.</p>';
  } else {
    for (const r of realms) {
      if (q && !r.name.toLowerCase().includes(q) && !r.government.toLowerCase().includes(q)) continue;
      const popStr = formatPop(r.population);
      const meta = [
        `${r.provinceCount} ${r.provinceCount === 1 ? 'region' : 'regions'}`,
        popStr ? `pop ${popStr}` : r.government,
      ].join(' · ');
      const btn = document.createElement('button');
      btn.className = 'index-row';
      btn.innerHTML = `
        <span class="index-left">
          <span class="swatch-dot" style="background:${escapeHtml(r.color)}"></span>
          <strong>${escapeHtml(r.name)}</strong>
        </span>
        <span class="index-meta">${escapeHtml(meta)}</span>
      `;
      btn.addEventListener('click', () => engine.flyToRealm(r.id));
      rWrap.appendChild(btn);
    }
  }

  const sWrap = $('settlement-index');
  sWrap.innerHTML = '';
  const visiblePlaces = settlements.filter((s) => {
    if (engine.state.fogOfWar && s.discovery === 'unknown') return false;
    if (q && !s.name.toLowerCase().includes(q) && !s.kind.toLowerCase().includes(q)) return false;
    return true;
  });

  if (visiblePlaces.length === 0) {
    sWrap.innerHTML = '<p class="small-copy">No settlements declared in this specification.</p>';
  } else {
    const tier1 = visiblePlaces.filter((s) => s.tier !== 2);
    const tier2 = visiblePlaces.filter((s) => s.tier === 2);

    const appendGroup = (heading, items) => {
      if (!items.length) return;
      if (tier2.length > 0) {
        const sub = document.createElement('div');
        sub.className = 'index-subhead';
        sub.textContent = `${heading} (${items.length})`;
        sWrap.appendChild(sub);
      }
      for (const s of items) {
        const r = realmById.get(s.realmId);
        const popStr = formatPop(s.population);
        const meta = popStr ? `${s.kind} · ${popStr}` : s.kind;
        const btn = document.createElement('button');
        btn.className = 'index-row';
        btn.innerHTML = `
          <span class="index-left">
            <span class="swatch-dot" style="background:${escapeHtml(r?.color || '#d7a64a')}"></span>
            <strong>${s.isPlayerHere ? '★ ' : ''}${escapeHtml(s.name)}</strong>
          </span>
          <span class="index-meta">${escapeHtml(meta)}</span>
        `;
        btn.addEventListener('click', () => engine.flyToSettlement(s.id));
        sWrap.appendChild(btn);
      }
    };

    appendGroup('Major Cities & Hubs', tier1);
    appendGroup('Local Towns, Villages & Outposts (Zoom Detail)', tier2);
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

  const makeMetric = (label, val) => `<div class="metric-box"><span class="metric-label">${label}</span><span class="metric-val">${escapeHtml(val)}</span></div>`;

  if (settlement) {
    $('dossier-kind').textContent = `${settlement.kind.toUpperCase()}${settlement.isPlayerHere ? ' · YOU ARE HERE' : ''}${settlement.discovery === 'known' ? ' · RUMORED' : ''}`;
    $('dossier-name').textContent = settlement.name;
    $('dossier-sub').textContent = realm ? `${realm.name} · ${settlement.biome}` : settlement.biome;
    $('dossier-desc').textContent = settlement.description || '';

    const altM = Math.max(0, Math.round(((settlement.elevation - engine.world.terrain.seaLevel) / (1 - engine.world.terrain.seaLevel)) * 4600));
    const boxes = [
      makeMetric('Elevation', `${altM} m`),
      makeMetric('Terrain', settlement.biome),
    ];
    if (settlement.population !== null && settlement.population !== undefined) {
      boxes.unshift(makeMetric('Population', formatPop(settlement.population)));
    }
    if (settlement.prosperity !== null && settlement.prosperity !== undefined) {
      boxes.push(makeMetric('Prosperity', `${settlement.prosperity}%`));
    }
    if (province?.name) {
      boxes.push(makeMetric('Region', province.name));
    }
    $('dossier-metrics').innerHTML = boxes.join('');
  } else if (province) {
    $('dossier-kind').textContent = 'TERRITORIAL REGION';
    $('dossier-name').textContent = province.name;
    $('dossier-sub').textContent = realm ? `${realm.name} · ${province.biome}` : province.biome;
    $('dossier-desc').textContent = realm?.lore || '';

    const boxes = [
      makeMetric('Biome', province.biome),
      makeMetric('Coastline', province.coastal ? 'Maritime' : 'Inland'),
    ];
    if (province.population !== null && province.population !== undefined) {
      boxes.unshift(makeMetric('Population', formatPop(province.population)));
    }
    $('dossier-metrics').innerHTML = boxes.join('');
  } else if (realm) {
    $('dossier-kind').textContent = realm.government.toUpperCase();
    $('dossier-name').textContent = realm.name;
    $('dossier-sub').textContent = `${realm.provinceCount} ${realm.provinceCount === 1 ? 'Region' : 'Regions'}`;
    $('dossier-desc').textContent = realm.lore || '';

    const boxes = [
      makeMetric('Regions', String(realm.provinceCount)),
      makeMetric('Type', realm.government),
    ];
    if (realm.population !== null && realm.population !== undefined) {
      boxes.unshift(makeMetric('Population', formatPop(realm.population)));
    }
    $('dossier-metrics').innerHTML = boxes.join('');
  }

  const extra = $('dossier-extra');
  extra.innerHTML = '';

  if (realm && !engine.world.blueprint.visitedOnly) {
    const relEntries = Object.entries(realm.relations || {}).filter(([, v]) => v && v !== 'neutral');
    if (relEntries.length) {
      const h = document.createElement('div');
      h.className = 'section-heading';
      h.textContent = 'Declared Relations';
      extra.appendChild(h);

      const list = document.createElement('div');
      list.className = 'diplo-list';
      for (const [otherId, rel] of relEntries) {
        const other = realmById.get(otherId);
        if (!other) continue;
        const chip = document.createElement('button');
        chip.className = `diplo-chip ${rel}`;
        chip.innerHTML = `<span class="swatch-dot" style="background:${escapeHtml(other.color)}"></span>${escapeHtml(other.name)} · ${escapeHtml(rel.toUpperCase())}`;
        chip.addEventListener('click', () => {
          engine.setMode('diplomacy');
          engine.flyToRealm(other.id);
        });
        list.appendChild(chip);
      }
      extra.appendChild(list);
    }
  }

  if (settlement && routes.length > 0) {
    const h = document.createElement('div');
    h.className = 'section-heading';
    h.textContent = 'Route & Travel Planner';
    extra.appendChild(h);

    const row = document.createElement('div');
    row.className = 'route-planner-row';
    const sel = document.createElement('select');
    sel.innerHTML = `<option value="">Measure route to…</option>` + settlements
      .filter((x) => x.id !== settlement.id && (!engine.state.fogOfWar || x.discovery !== 'unknown'))
      .map((x) => `<option value="${escapeHtml(x.id)}"${engine.state.plannedRoute?.toId === x.id ? ' selected' : ''}>${escapeHtml(x.name)} (${escapeHtml(x.kind)})</option>`)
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

    const direct = routes.filter((r) => r.fromId === settlement.id || r.toId === settlement.id);
    if (direct.length) {
      const ch = document.createElement('div');
      ch.className = 'section-heading';
      ch.textContent = 'Connected Routes';
      extra.appendChild(ch);
      const ul = document.createElement('div');
      ul.className = 'index-list';
      for (const r of direct.slice(0, 5)) {
        const otherId = r.fromId === settlement.id ? r.toId : r.fromId;
        const other = settlements.find((x) => x.id === otherId);
        if (!other || (engine.state.fogOfWar && other.discovery === 'unknown')) continue;
        const b = document.createElement('button');
        b.className = 'index-row';
        b.innerHTML = `<strong>${escapeHtml(other.name)}</strong><span class="index-meta">${escapeHtml(r.kind)} · ${formatTravelTime(r.travelMinutes)}</span>`;
        b.addEventListener('click', () => {
          engine.planRoute(settlement.id, other.id);
          engine.flyToSettlement(other.id, 0.58);
        });
        ul.appendChild(b);
      }
      extra.appendChild(ul);
    }
  }

  const allDistricts = settlement?.children?.length ? settlement.children : settlement?.quarters;
  const districts = engine.world.blueprint.visitedOnly
    ? allDistricts?.filter(d => engine.world.blueprint.visitedIds.includes(d.id)) : allDistricts;
  if (districts?.length) {
    const ih = document.createElement('div');
    ih.className = 'section-heading';
    ih.textContent = settlement.children?.length ? 'Local Districts' : 'City Quarters (Close-Up Detail)';
    extra.appendChild(ih);
    const ul = document.createElement('div');
    ul.className = 'index-list';
    for (const child of districts) {
      const div = document.createElement('div');
      div.className = 'index-row';
      div.innerHTML = `<strong>${escapeHtml(child.name)}</strong><span class="index-meta">${escapeHtml(child.type || 'quarter')}</span>`;
      ul.appendChild(div);
      if (child.lore || child.description) {
        const lore = document.createElement('p');
        lore.className = 'small-copy';
        lore.textContent = child.lore || child.description;
        ul.appendChild(lore);
      }
    }
    extra.appendChild(ul);
    const zoomBtn = document.createElement('button');
    zoomBtn.className = 'btn-secondary full-w';
    zoomBtn.style.marginTop = '8px';
    zoomBtn.textContent = 'Zoom In to Street & Quarter Level';
    zoomBtn.addEventListener('click', () => engine.flyToSettlement(settlement.id, 0.20));
    extra.appendChild(zoomBtn);
  }
}

// ---------------- ENGINE EVENTS ----------------
engine.on('worldLoaded', ({ world }) => {
  $('world-title-badge').textContent = `${engine.camera.flat ? '2D · ' : ''}${world.blueprint.title}${world.blueprint.subtitle ? ` · ${world.blueprint.subtitle}` : ''}`;
  syncUIState();
  renderAtlasIndex($('atlas-search').value);
  selectedTarget = null;
  $('dossier-card').hidden = true;
});

engine.on('worldUpdated', () => {
  renderAtlasIndex($('atlas-search').value);
  if (selectedTarget) renderDossier(selectedTarget);
});

engine.on('stateChange', () => {
  syncUIState();
  renderAtlasIndex($('atlas-search').value);
});

engine.on('select', (payload) => {
  renderDossier(payload);
});

function updateTelemetryUI(info) {
  if (!info) return;
  const latStr = `${Math.abs(info.lat).toFixed(1)}°${info.lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(info.lon).toFixed(1)}°${info.lon >= 0 ? 'E' : 'W'}`;
  if (info.shrouded) {
    $('telemetry-coords').textContent = `${latStr} · ${lonStr} · ???`;
    $('telemetry-place').textContent = 'Terra Incognita';
    return;
  }
  const elevStr = `${info.elevationMeters}m`;
  $('telemetry-coords').textContent = `${latStr} · ${lonStr} · ${elevStr}`;
  if (info.marker?.label) {
    $('telemetry-place').textContent = info.marker.label;
  } else if (info.settlement) {
    $('telemetry-place').textContent = `${info.settlement.name} (${info.settlement.kind})`;
  } else if (info.province && info.realm) {
    const provLabel = /^District\s+\d+$/i.test(info.province.name || '') ? (info.biomeName || info.province.name) : info.province.name;
    $('telemetry-place').textContent = `${provLabel} · ${info.realm.name}`;
  } else {
    $('telemetry-place').textContent = info.biomeName || 'Open Atlas';
  }
}

let isCursorOverMap = false;
let lastCenterTeleMs = 0;

engine.glCanvas.addEventListener('pointerleave', () => {
  isCursorOverMap = false;
  updateTelemetryUI(engine.getCenterTelemetry());
});

engine.on('hover', (info) => {
  isCursorOverMap = true;
  if (info?.shrouded) return updateTelemetryUI(info);
  if (!info || !info.hit) {
    updateTelemetryUI(engine.getCenterTelemetry());
    return;
  }
  updateTelemetryUI(info);
});

let lastLodKey = '';
engine.on('frame', ({ yaw, zoom = 0, distance = 1.94 }) => {
  const deg = (yaw * 180) / Math.PI;
  $('compass-svg').style.transform = `rotate(${deg.toFixed(1)}deg)`;

  if (!isCursorOverMap) {
    const now = performance.now();
    if (now - lastCenterTeleMs > 180) {
      lastCenterTeleMs = now;
      updateTelemetryUI(engine.getCenterTelemetry());
    }
  }

  let tier = 'ORBITAL';
  let desc = 'Continents · Major Cities';
  if (zoom >= 0.58) {
    tier = 'DISTRICT';
    desc = 'City Walls · Streets · Quarters';
  } else if (zoom >= 0.38) {
    tier = 'LOCAL';
    desc = 'Villages · Bridges · Fields · Peaks';
  } else if (zoom >= 0.24) {
    tier = 'REGIONAL';
    desc = 'Market Towns · Lanes · Caravans';
  }

  // Approximate real-world scale bar corresponding to ~48px on screen
  const rawKm = Math.max(1, distance * 135);
  const niceSteps = [2, 5, 10, 15, 25, 40, 60, 100, 150, 200, 300, 400];
  let niceKm = niceSteps[niceSteps.length - 1];
  for (const s of niceSteps) {
    if (s >= rawKm * 0.72) { niceKm = s; break; }
  }
  const barW = Math.round(Math.max(28, Math.min(64, (niceKm / rawKm) * 44)));
  const key = `${tier}|${niceKm}|${barW}`;
  if (key !== lastLodKey) {
    lastLodKey = key;
    $('zoom-tier-badge').textContent = tier;
    $('zoom-tier-desc').textContent = desc;
    $('scale-bar-val').textContent = `${niceKm} km`;
    $('scale-bar-line').style.width = `${barW}px`;
  }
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
  const opts = buildCurrentSpecOptions({ randomizeSeed });

  activePresetId = null;
  renderPresets();

  let res;
  try {
    res = engine.loadFromText(prompt, opts);
  } catch (error) {
    $('game-hint').textContent = error.message;
    showToast('Check the map instructions');
    return;
  }
  if (!res.ok) {
    renderValidationErrors(res.missing);
    showToast(`Missing ${res.missing.length} mandatory parameter${res.missing.length === 1 ? '' : 's'}`);
    return;
  }
  clearValidationErrors();
  updateSpecStatusHints();
  showToast(`Forged ${res.world.blueprint.title}`);
}

$('btn-visit').addEventListener('click', () => {
  const next = engine.world?.geopolitics.settlements.find(s => s.discovery === 'unknown');
  if (next && engine.visitLocation(next.id)) engine.flyToSettlement(next.id, 0.36);
});

$('btn-forge').addEventListener('click', () => triggerForge({ randomizeSeed: false }));
$('btn-variant').addEventListener('click', () => triggerForge({ randomizeSeed: true }));
$('prompt-input').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    triggerForge({ randomizeSeed: false });
  }
});

function resetOverrides() {
  $('seed-input').value = '';
  $('spec-landform').value = '';
  $('spec-climate').value = '';
  $('spec-style').value = '';
  $('spec-scope').value = '';
  $('spec-urban').value = '';
  $('spec-relief').value = '';
  $('chk-connect-roads').checked = false;
  explicitRealms = [];
  activePresetId = null;
  renderExplicitRealms();
  renderPresets();
  clearValidationErrors();
}

$('prompt-input').addEventListener('beforeinput', ({ target }) => {
  // Replacing an entire example should not silently reuse its climate, style or density.
  if (activePresetId && target.selectionStart === 0 && target.selectionEnd === target.value.length) resetOverrides();
});

$('btn-clear-spec').addEventListener('click', () => {
  $('prompt-input').value = '';
  resetOverrides();
  updateSpecStatusHints();
  $('prompt-input').focus();
  showToast('Blank spec ready — mandatory fields will be verified before forging');
});

for (const id of ['prompt-input', 'spec-landform', 'spec-climate', 'spec-style', 'spec-scope', 'spec-urban', 'spec-relief']) {
  $(id).addEventListener('input', updateSpecStatusHints);
  $(id).addEventListener('change', updateSpecStatusHints);
}

$('btn-add-realm').addEventListener('click', () => {
  const name = $('input-realm-name').value.trim();
  if (!name) return;
  const dir = $('input-realm-dir').value;
  explicitRealms.push({ name, direction: dir || undefined });
  $('input-realm-name').value = '';
  renderExplicitRealms();
  updateSpecStatusHints();
});
$('input-realm-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    $('btn-add-realm').click();
  }
});

// Atmosphere controls (drawer + bottom live strip synchronized!)
document.querySelectorAll('.time-presets .mini-pill, .atmo-hour-btn').forEach((btn) => {
  btn.addEventListener('click', () => engine.setTimeOfDay(Number(btn.dataset.hour)));
});
$('slider-time').addEventListener('input', (e) => engine.setTimeOfDay(Number(e.target.value)));
$('bar-time').addEventListener('input', (e) => engine.setTimeOfDay(Number(e.target.value)));
$('slider-clouds').addEventListener('input', (e) => engine.setCloudDensity(Number(e.target.value)));
$('bar-clouds').addEventListener('input', (e) => engine.setCloudDensity(Number(e.target.value)));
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

// Navigation instruments
$('compass-rose').addEventListener('click', () => engine.resetNorth());
$('btn-zoom-in').addEventListener('click', () => engine.zoomIn());
$('btn-zoom-out').addEventListener('click', () => engine.zoomOut());
$('btn-tilt-low').addEventListener('click', () => engine.adjustPitch(-0.22));
$('btn-tilt-top').addEventListener('click', () => engine.adjustPitch(0.28));
$('btn-reset-view').addEventListener('click', () => engine.resetView());

// Export Modal
const SDK_SNIPPET = `<!-- Option A: 3-Line Universal Shadow-DOM Web Component (Vanilla, React, Vue, Capacitor) -->
<script type="module" src="./dist/atlas-sdk.js"></script>
<atlas-map
  id="world-map"
  style-id="xianxia"
  landform="karst_peaks"
  climate="misty_highland"
  scope="political"
  prompt="Title: Cloudrest Peaks. Faction: Azure Cloud Sect in the east."
  controls
></atlas-map>

<!-- Option B: JavaScript SDK & Sub-5ms Live AllSim Turn Sync -->
<script type="module">
  import { createMapEngine } from './dist/atlas-sdk.js'; // or './src/index.js'

  const map = createMapEngine(document.getElementById('map-root'), {
    style: 'warroom', // xianxia | skyrim | parchment | political | warroom | orbital
    mode: 'fog',
  });

  // Initial load + incremental turn sync (patches clock, Fog of War & diplomacy in <5ms!)
  map.syncAllSim(allSimRunState, {
    actorId: allSimRunState.player?.characterId,
    fogOfWar: true,
  });

  // Host interactive markers & zero-battery background pause
  map.setMarkers([{ id: 'fleet', u: 0.48, v: 0.52, label: 'Royal Fleet', glyph: '⚓', pulse: true }]);
  map.on('markerClick', ({ marker }) => console.log('Clicked marker:', marker.id));
</script>`;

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
  showToast('Spec JSON Exported');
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
populateSpecDropdowns();
renderExplicitRealms();
renderQuickBars();
renderStyleGallery();
renderPresets();
loadPreset(WORLD_PRESETS[0]);
