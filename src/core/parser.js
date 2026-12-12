// Strict Zero-Invention Instruction-to-Map Parser.
// Extracts ONLY what is explicitly described in the user's text or structured spec.
// Never invents filler factions, alliances, wars, settlements, or unrequested features.
// Reports any missing mandatory parameters via validateMapSpec().

import { hashString, clamp } from './rng.js';
import { validateMapSpec, climatePresetById, VALID_STYLE_IDS, URBAN_DENSITY_SET, RELIEF_PROFILE_SET } from './spec.js';

// Harmonious, refined heraldic & mineral pigment palette (assigned deterministically to explicitly named territories)
export const HERALDIC_PALETTE = [
  '#b83b3b', // Cinnabar Crimson
  '#2f6690', // Azurite Cobalt
  '#357a5c', // Malachite Pine
  '#c79232', // Imperial Ochre Gold
  '#864c6e', // Plum Garnet
  '#2c848a', // Jade Teal
  '#b55d2f', // Terracotta Rust
  '#5664a2', // Indigo Slate
  '#6c873d', // Moss Laurel
  '#9c7844', // Burnished Bronze
];

const LANDFORM_DETECT = [
  { id: 'karst_peaks',      re: /\b(karst|immortal peaks?|cultivation|xianxia|wuxia|spirit\w*\s+peaks?|misty\s+peaks?|jade\s+peaks?|tian|shenzhou|sect\s+peaks?|shanshui)\b/gi, weight: 1.7 },
  { id: 'fjordland',        re: /\b(fjords?|nordic|glacier|glacial|viking|ice\s+coast|frozen\s+north|northern\s+fjords?)\b/gi, weight: 1.6 },
  { id: 'twin_continents',  re: /\b(twin\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?lands|eastern\s+continent|western\s+continent|sundered\s+continents?)\b/gi, weight: 1.75 },
  { id: 'inland_sea',       re: /\b(inland\s+sea|mediterranean|ringed\s+sea|inner\s+sea|mare\s+\w+|surrounding\s+the\s+(?:great\s+)?sea)\b/gi, weight: 1.6 },
  { id: 'archipelago',      re: /\b(archipelago|islands|isles|chain\s+of\s+islands?|shattered\s+isles?|island\s+chain|atolls?|islands?\s+of)\b/gi, weight: 1.5 },
  { id: 'river_delta',      re: /\b(river\s+delta|estuary|alluvial|great\s+river|floodplain|marsh\s+delta)\b/gi, weight: 1.5 },
  { id: 'plains_heartland', re: /\b(fertile\s+plains?|river\s+plains?|imperial\s+heartland|vast\s+plains?|rolling\s+hills?|farmlands?|lowlands?|grassland\s+empire|plains\s+empire|breadbasket)\b/gi, weight: 1.7 },
  { id: 'mountain_basin',   re: /\b(mountain\s+basin|highland\s+basin|alpine\s+basin|ringed\s+valley|plateau)\b/gi, weight: 1.45 },
  { id: 'peninsula',        re: /\b(peninsula|promontory|isthmus|cape\s+of)\b/gi, weight: 1.4 },
  { id: 'pangaea',          re: /\b(supercontinent|pangaea|vast\s+heartland|inland\s+continent)\b/gi, weight: 1.35 },
  { id: 'continent',        re: /\b(continent|mainland|landmass|coastal\s+realm|world\s+map)\b/gi, weight: 1.0 },
];

const CLIMATE_DETECT = [
  { id: 'frozen_nordic',  re: /\b(frozen|frost|snow|snow-capped|ice|winter|glacier|tundra|arctic|cold|blizzard|boreal|nordic)\b/gi, weight: 1.5 },
  { id: 'misty_highland', re: /\b(mist|misty|fog|foggy|cloud\s*sea|sea\s+of\s+clouds|bamboo|jade\s+peaks?|cultivation|xianxia|highland\s+mist)\b/gi, weight: 1.45 },
  { id: 'arid_desert',    re: /\b(desert|arid|sand|dunes?|canyon|mesa|parched|wasteland|steppe|oasis|sultanate)\b/gi, weight: 1.5 },
  { id: 'volcanic',       re: /\b(volcan\w*|caldera|lava|magma|ashen|cinder|scorch\w*|obsidian\s+wastes?)\b/gi, weight: 1.5 },
  { id: 'tropical_lush',  re: /\b(tropical|jungle|rainforest|monsoon|equatorial|coral|lush\s+canopy)\b/gi, weight: 1.5 },
  { id: 'mediterranean',  re: /\b(mediterranean|sunlit|olive|cypress|marble|warm\s+sea|wine|coastal\s+sun)\b/gi, weight: 1.35 },
  { id: 'temperate',      re: /\b(temperate|green\s+valleys?|pine\s+valleys?|meadows?|oak|woodland|mild|autumn|spring|grassland|fertile|farmland|plains?)\b/gi, weight: 1.15 },
];

const STYLE_DETECT = [
  { id: 'xianxia',   re: /\b(chinese|xianxia|wuxia|cultivation|shanshui|qinglu|ink\s+scroll|celestial\s+scroll|immortal\s+scroll|jade\s+scroll|sect)\b/gi, weight: 1.9 },
  { id: 'parchment', re: /\b(parchment|vellum|hand-drawn|renaissance|antique|aged\s+map|tolkien|illuminated)\b/gi, weight: 1.6 },
  { id: 'warroom',   re: /\b(war\s+room|tactical\s+table|obsidian|brass\s+contours?|allsim|codex)\b/gi, weight: 1.6 },
  { id: 'orbital',   re: /\b(orbital|satellite|sci-?fi|recon|modern\s+radar|cyber|holographic|night\s+lights?)\b/gi, weight: 1.6 },
  { id: 'political', re: /\b(age\s+of\s+civilizations|political\s+map|grand\s+strategy|atlas\s+borders)\b/gi, weight: 1.4 },
  { id: 'skyrim',    re: /\b(skyrim|nordic\s+atlas|3d\s+relief|realistic\s+terrain)\b/gi, weight: 1.5 },
];

const COMPASS_ANCHORS = [
  { re: /\b(north[-\s]?west|northwest|nw)\b/i, x: 0.25, y: 0.26 },
  { re: /\b(north[-\s]?east|northeast|ne)\b/i, x: 0.75, y: 0.26 },
  { re: /\b(south[-\s]?west|southwest|sw)\b/i, x: 0.25, y: 0.74 },
  { re: /\b(south[-\s]?east|southeast|se)\b/i, x: 0.75, y: 0.74 },
  { re: /\b(far\s+north|northernmost|arctic)\b/i, x: 0.50, y: 0.18 },
  { re: /\b(far\s+south|southernmost)\b/i, x: 0.50, y: 0.82 },
  { re: /\b(north|northern)\b/i, x: 0.50, y: 0.24 },
  { re: /\b(south|southern)\b/i, x: 0.50, y: 0.76 },
  { re: /\b(west|western)\b/i, x: 0.24, y: 0.50 },
  { re: /\b(east|eastern)\b/i, x: 0.76, y: 0.50 },
  { re: /\b(center|centre|central|heartland|middle|inner|core)\b/i, x: 0.50, y: 0.50 },
];

const STOP_WORDS = new Set([
  'The', 'A', 'An', 'In', 'On', 'At', 'Of', 'To', 'From', 'By', 'With', 'And', 'Or', 'But',
  'Across', 'Between', 'Through', 'Along', 'Around', 'Near', 'Beyond', 'Under', 'Over',
  'North', 'South', 'East', 'West', 'Northern', 'Southern', 'Eastern', 'Western', 'Central',
  'Great', 'Vast', 'Ancient', 'Frozen', 'Shattered', 'Trade', 'Roads', 'Connect', 'Lies',
  'Where', 'When', 'While', 'Into', 'Their', 'Its', 'This', 'That', 'These', 'Those',
  'There', 'Here', 'Once', 'Upon', 'After', 'Before', 'During', 'Against', 'Locked',
  'Pure', 'No', 'Zero', 'Physical', 'Political', 'Only', 'Map', 'World', 'Style', 'Landform', 'Climate',
  'Sea', 'Ocean', 'Lake', 'Bay', 'River', 'Mountain', 'Mountains', 'Forest', 'Desert', 'Island', 'Islands',
]);

function countMatches(text, regex) {
  const m = text.match(regex);
  return m ? m.length : 0;
}

function detectCompassAnchor(sentence) {
  for (const c of COMPASS_ANCHORS) {
    if (c.re.test(sentence)) return { x: c.x, y: c.y };
  }
  return null;
}

function cleanEntityName(raw) {
  return String(raw || '')
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/[,.;:!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCapitalizedPhrases(sentence) {
  const re = /\b([A-Z][a-zA-Z'-]+(?:\s+(?:of|the|de|al-|von|van)?\s*[A-Z][a-zA-Z'-]+){0,4})\b/g;
  const results = [];
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const phrase = cleanEntityName(m[1]);
    if (!phrase || phrase.length < 3) continue;
    const words = phrase.split(/\s+/);
    if (words.length === 1 && STOP_WORDS.has(words[0])) continue;
    if (words.every((w) => STOP_WORDS.has(w))) continue;
    results.push({ name: phrase, index: m.index });
  }
  return results;
}

function inferGovernment(name, context) {
  const s = `${name} ${context}`.toLowerCase();
  if (/empire|imperium|imperial|dynasty/.test(s)) return 'Empire';
  if (/sect|pavilion|palace|order|monastery|temple|hall|academy|court/.test(s)) return 'Sect';
  if (/republic|commonwealth|free cities/.test(s)) return 'Republic';
  if (/sultanate|caliphate|emirate/.test(s)) return 'Sultanate';
  if (/syndicate|guild|league|compact|combine|company|chamber/.test(s)) return 'League';
  if (/clan|tribe|horde|jarl|thane|family|house/.test(s)) return 'Clan';
  if (/dominion|crown|kingdom|realm|duchy|principality|prefecture/.test(s)) return 'Kingdom';
  if (/directorate|federation|coalition|union|admiralty/.test(s)) return 'Federation';
  return 'Territory';
}

function classifyPhrase(name, sentence) {
  const lower = name.toLowerCase();
  const sLower = sentence.toLowerCase();
  const idx = sLower.indexOf(lower);
  const windowBefore = sLower.slice(Math.max(0, idx - 40), Math.max(0, idx));
  const windowAfter = sLower.slice(idx + lower.length, idx + lower.length + 40);
  const ctx = `${windowBefore} ${lower} ${windowAfter}`;

  if (/\b(sea|ocean|bay|gulf|strait|sound|channel|fjord|lake|mare)\b/.test(lower)) {
    return { category: 'water', kind: /bay|gulf|sound/.test(lower) ? 'bay' : 'sea' };
  }
  if (/\b(mountains?|peaks?|ridge|alps|sierra|crags?|heights?|caldera|volcano|range|spine|teeth|cliffs?|gorge|canyon|summit)\b/.test(lower)
    && !/\b(sect|pavilion|palace|court|clan|empire|kingdom|dominion|order|city|fortress|citadel)\b/.test(lower)) {
    return { category: 'terrain', kind: /volcan|caldera|ember|ash|fire/.test(ctx) ? 'volcano' : 'mountain_range' };
  }
  if (/\b(forest|woods?|timber|grove|jungle|canopy|bamboo|glade)\b/.test(lower) && !/\bpass\b/.test(lower)) {
    return { category: 'terrain', kind: 'forest' };
  }
  if (/\b(desert|wastes?|dunes?|sands?|steppe|badlands?|sahara)\b/.test(lower)) {
    return { category: 'terrain', kind: 'desert' };
  }
  if (/\b(river|delta|stream|waters)\b/.test(lower) && !/\b(syndicate|clan|sect|empire|kingdom|republic|city|town|port|pavilion)\b/.test(lower)) {
    return { category: 'terrain', kind: 'river' };
  }
  if (/\b(empire|kingdom|republic|crown|clans?|sects?|pavilion|palace|court|order|league|syndicate|sultanate|caliphate|dominion|federation|dynasty|compact|pact|imperium|jarlhold|confederacy|directorate|combine|freeholds|house|realm|duchy|emirates?|horde|tribes?|union|coalition|admiralty|hegemony|prefecture|territory|province)\b/.test(lower)) {
    return { category: 'realm' };
  }
  if (/\b(pass|gap|crossing|bridge|gate)\b/.test(lower) && !/\b(city|capital)\b/.test(windowBefore)) {
    return { category: 'settlement', kind: /\bgate\b/.test(lower) ? 'fortress' : 'pass' };
  }
  if (/\b(capital|citadel|fortress|keep|bastion|port|harbor|harbour|city|town|village|settlement|ruins?|sanctuary|monastery|temple|pagoda|spire|watch|hold|haven|mere|burg|heim|grad|wick|oasis|dock|yard)\b/.test(ctx)) {
    let kind = 'town';
    if (/\bcapital\b/.test(ctx)) kind = 'capital';
    else if (/\b(citadel|fortress|keep|bastion|watch|fort)\b/.test(ctx)) kind = 'fortress';
    else if (/\b(port|harbor|harbour|dock|bay|mere)\b/.test(ctx)) kind = 'port';
    else if (/\b(ruins?|shattered|fallen|ancient)\b/.test(windowBefore + ' ' + lower)) kind = 'ruin';
    else if (/\b(sanctuary|temple|monastery|shrine|pagoda|altar|peak)\b/.test(ctx)) kind = 'sanctuary';
    else if (/\b(city|metropolis|megacity)\b/.test(ctx)) kind = 'city';
    else if (/\b(village|hamlet|outpost)\b/.test(ctx)) kind = 'village';
    return { category: 'settlement', kind };
  }
  if (/\b(ruled by|land of|realm of|territory of|controlled by|held by|war against|allied with|rivals of)\s*$/.test(windowBefore)) {
    return { category: 'realm' };
  }
  return { category: 'unknown' };
}

function detectBest(text, rules) {
  let bestId = null;
  let bestScore = 0;
  for (const r of rules) {
    const score = countMatches(text, r.re) * r.weight;
    if (score > bestScore) {
      bestScore = score;
      bestId = r.id;
    }
  }
  return bestId;
}

// Treat JSON as structured data. It must never be scanned as narrative prose.
function readGameSpec(text) {
  const input = JSON.parse(text);
  const spec = input.blueprint ?? input;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new TypeError('Expected a map specification object.');
  for (const key of ['realms', 'settlements', 'islands', 'explicitRoutes', 'terrainFeatures', 'waterNames', 'visitedIds']) {
    if (spec[key] !== undefined && !Array.isArray(spec[key])) throw new TypeError(`${key} must be an array.`);
  }
  for (const key of ['realms', 'settlements', 'terrainFeatures', 'waterNames', 'islands']) {
    for (const item of spec[key] || []) {
      if (!item || typeof item !== 'object') throw new TypeError(`Expected an object in ${key}.`);
      if (item.anchor && ![item.anchor.x, item.anchor.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
        throw new RangeError(`Use x and y between 0 and 1 for ${key} anchors.`);
      }
      if (item.radius != null && !(Number.isFinite(item.radius) && item.radius > 0 && item.radius <= 1)) {
        throw new RangeError(`Use a positive radius up to 1 for ${key}.`);
      }
    }
  }
  for (const key of ['realms', 'settlements']) {
    const ids = new Set(), names = new Set();
    for (const item of spec[key] || []) {
      if (typeof item?.name !== 'string' || !item.name.trim()) throw new TypeError(`Each entry in ${key} needs a name.`);
      const name = item.name.toLowerCase();
      if (names.has(name) || (item.id && ids.has(item.id))) throw new Error(`Duplicate name or ID in ${key}.`);
      names.add(name);
      if (item.id) ids.add(item.id);
      if (item.color && !/^#[0-9a-f]{6}$/i.test(item.color)) throw new Error('Use #rrggbb for realm colors.');
      const children = item.children ?? item.districts ?? [];
      if (!Array.isArray(children) || children.some(c => typeof c?.name !== 'string')) throw new Error('Each district needs a name.');
      for (const field of ['kind', 'id', 'government']) {
        if (item[field] != null && typeof item[field] !== 'string') throw new TypeError(`${field} must be a string.`);
      }
    }
  }
  return spec;
}

function deriveTitle(text, explicitTitle, realms, landform) {
  if (explicitTitle) return String(explicitTitle).trim();
  const titleMatch = text.match(/^(?:title|world|map)\s*:\s*([^\n.]{2,60})/im);
  if (titleMatch) return titleMatch[1].trim();
  const quoted = text.match(/["“]([^"”]{3,48})["”]/);
  if (quoted) return quoted[1].trim();
  if (realms.length === 1) return realms[0].name;
  if (realms.length >= 2) return `${realms[0].name} & Neighboring Lands`;
  if (landform) return `Atlas of the ${landform.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`;
  return 'Untitled Map';
}

/**
 * Strictly parses user text + explicit structured overrides into a validated Map Blueprint.
 * ZERO INVENTION: Never invents factions, alliances, wars, settlements, or missing mandatory fields.
 */
export function parseTextToBlueprint(rawText, options = {}) {
  let text = String(rawText || '').trim();
  const structured = text.startsWith('{');
  if (structured) {
    const spec = readGameSpec(text);
    const overrides = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
    options = { ...spec, ...overrides };
    text = String(spec.prompt || '').trim();
  }
  // Keep story text out of geographic keyword matching.
  const notes = [];
  text = text.replace(/^(Lore|District|Visited):[ \t]*(.*)$/gim, (_, kind, value) => {
    notes.push([kind.toLowerCase(), value.trim()]);
    return '';
  }).trim();
  const seed = options.seed !== undefined && options.seed !== null && options.seed !== ''
    ? (typeof options.seed === 'number' ? options.seed >>> 0 : hashString(options.seed))
    : hashString(`${text}|${options.landform || ''}|${options.climateId || ''}|${options.style || ''}`);

  // Game shortcuts are opt-in. Strict callers still get the normal missing-field questions.
  const hillside = /\bfavelas?\b/i.test(text) || options.architecture === 'favela';
  const medieval = /\bmedieval\b/i.test(text) || options.architecture === 'medieval';
  const mystery = /\b(mystery|black fog|visited[- ]only)\b/i.test(text);
  const pirate = /\b(pirates?|privateers?|buccaneers?)\b/i.test(text);
  const architecture = options.architecture || (hillside ? 'favela' : medieval ? 'medieval' : null);
  const visitedOnly = options.visitedOnly ?? (mystery || notes.some(([kind]) => kind === 'visited'));
  const count = text.match(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:pirate|tropical|volcanic|small|large)\s+)*(?:islands|isles)\b/i)?.[1];
  const numberWords = 'zero one two three four five six seven eight nine ten'.split(' ');
  const requestedIslands = options.islandCount ?? (count ? Number(count) || numberWords.indexOf(count.toLowerCase()) : null);
  const islandWorld = pirate || requestedIslands || options.islands?.length;
  const shortcut = options.gameDefaults && (hillside || medieval || visitedOnly || islandWorld
    || /\b(islands|archipelago|isles)\b/i.test(text));

  const detectedLandform = detectBest(text, LANDFORM_DETECT);
  const detectedClimate = detectBest(text, CLIMATE_DETECT);
  const detectedStyle = detectBest(text, STYLE_DETECT);

  const landform = options.landform || options.archetype || detectedLandform || (islandWorld ? 'archipelago' : shortcut ? 'plains_heartland' : null);
  const climateId = options.climateId || detectedClimate || (shortcut ? (hillside || landform === 'archipelago' ? 'tropical_lush' : 'temperate') : null);
  const style = (options.style && VALID_STYLE_IDS.has(options.style)) ? options.style : (detectedStyle || (shortcut ? (hillside ? 'skyrim' : visitedOnly ? 'warroom' : 'parchment') : null));

  // 2. Parse sentences strictly for explicitly named entities (split reliably on bare newlines too!)
  const sentences = text.split(/(?:\n+|(?<=[.!?;])\s+)/).map((s) => s.trim()).filter(Boolean);
  const realmsMap = new Map();
  const settlementsMap = new Map();
  const terrainFeatures = [...(options.terrainFeatures || [])];
  const waterNames = [...(options.waterNames || [])];
  const explicitRoutes = [];
  const rawRelations = [];

  const registerRealm = (name, sentence, anchor, extra = {}) => {
    const key = name.toLowerCase();
    if (!realmsMap.has(key)) {
      const idx = realmsMap.size;
      realmsMap.set(key, {
        id: extra.id || `realm_${idx + 1}`,
        name,
        government: extra.government || inferGovernment(name, sentence),
        color: extra.color || HERALDIC_PALETTE[idx % HERALDIC_PALETTE.length],
        anchor: anchor ? { ...anchor } : null,
        power: clamp(Number(extra.power) || 6, 1, 10),
        lore: extra.lore || sentence.slice(0, 180),
        relations: { ...(extra.relations || {}) },
        coastalPreference: /\b(port|sea|republic|maritime|island|bay|fjord|harbor|admiralty|coast)\b/i.test(`${name} ${sentence}`),
        mountainPreference: /\b(mountain|peak|crag|highland|volcan|clan|sect|citadel|pavilion|immortal)\b/i.test(`${name} ${sentence}`),
      });
    } else if (anchor && !realmsMap.get(key).anchor) {
      realmsMap.get(key).anchor = { ...anchor };
    }
    return realmsMap.get(key);
  };

  const registerSettlement = (name, kind, sentence, anchor, realmId = null, extra = {}) => {
    const key = name.toLowerCase();
    if (!settlementsMap.has(key)) {
      settlementsMap.set(key, {
        id: extra.id || `loc_${settlementsMap.size + 1}`,
        name,
        kind: extra.kind || kind || 'town',
        realmId: extra.realmId !== undefined ? extra.realmId : realmId,
        anchor: anchor ? { ...anchor } : null,
        coastal: extra.coastal ?? (kind === 'port' || /\b(port|harbor|bay|coast|shore|sea|island|fjord)\b/i.test(sentence)),
        mountain: extra.mountain ?? (kind === 'fortress' || kind === 'pass' || kind === 'sanctuary' || /\b(mountain|peak|ridge|crag|high|pass|spire|citadel|sect)\b/i.test(`${name} ${sentence}`)),
        population: extra.population ?? null,
        description: extra.description || extra.lore || sentence.slice(0, 180),
        discovery: extra.discovery,
        children: [...(extra.children || extra.districts || [])],
        architecture: extra.architecture || architecture,
      });
    } else {
      const existing = settlementsMap.get(key);
      if (kind === 'capital') existing.kind = 'capital';
      if (realmId && !existing.realmId) existing.realmId = realmId;
      if (anchor && !existing.anchor) existing.anchor = { ...anchor };
    }
    return settlementsMap.get(key);
  };

  // Register authored IDs first so prose references, routes and visits use the same keys.
  for (const r of options.realms || []) {
    if (r?.name) registerRealm(r.name, r.lore || '', r.anchor || detectCompassAnchor(r.direction || ''), r);
  }
  for (const s of options.settlements || []) {
    if (s?.name) registerSettlement(s.name, s.kind || 'town', s.description || '', s.anchor || detectCompassAnchor(s.direction || ''), s.realmId, s);
  }

  let lastRealmId = null;

  for (const sentence of sentences) {
    if (/^(?:title|world|map|style|landform|climate|scope)\s*:/i.test(sentence)) continue;
    const sAnchor = detectCompassAnchor(sentence);
    const phrases = extractCapitalizedPhrases(sentence);
    const sentenceRealms = [];
    const sentenceSettlements = [];

    for (const p of phrases) {
      const pKey = p.name.toLowerCase();
      const localSlice = sentence.slice(Math.max(0, p.index - 45), p.index + p.name.length + 35);
      const localAnchor = detectCompassAnchor(localSlice) || sAnchor;

      if (realmsMap.has(pKey)) {
        const r = realmsMap.get(pKey);
        if (!sentenceRealms.includes(r)) sentenceRealms.push(r);
        lastRealmId = r.id;
        continue;
      }
      if (settlementsMap.has(pKey)) {
        const st = settlementsMap.get(pKey);
        if (!sentenceSettlements.includes(st)) sentenceSettlements.push(st);
        continue;
      }

      const cls = classifyPhrase(p.name, sentence);

      if (cls.category === 'realm') {
        const r = registerRealm(p.name, sentence, localAnchor);
        sentenceRealms.push(r);
        lastRealmId = r.id;
      } else if (cls.category === 'settlement') {
        const ownerId = sentenceRealms.length ? sentenceRealms[sentenceRealms.length - 1].id : lastRealmId;
        const st = registerSettlement(p.name, cls.kind, sentence, localAnchor, ownerId);
        sentenceSettlements.push(st);
      } else if (cls.category === 'water') {
        if (!waterNames.some((w) => w.name.toLowerCase() === p.name.toLowerCase())) {
          waterNames.push({ name: p.name, kind: cls.kind, anchor: localAnchor || { x: 0.5, y: 0.5 } });
        }
        terrainFeatures.push({
          kind: cls.kind,
          name: p.name,
          anchor: localAnchor || { x: 0.5, y: 0.5 },
          radius: cls.kind === 'bay' ? 0.16 : 0.22,
          strength: 0.85,
        });
      } else if (cls.category === 'terrain') {
        if (!terrainFeatures.some((f) => (f.name || '').toLowerCase() === p.name.toLowerCase())) {
          terrainFeatures.push({
            kind: cls.kind,
            name: p.name,
            anchor: localAnchor || { x: 0.5, y: 0.5 },
            radius: cls.kind === 'volcano' ? 0.16 : 0.22,
            strength: 0.85,
          });
        }
      }
    }

    // Directional unnamed terrain directives directly stated in text ("eastern volcanic ridge", "southern desert")
    const unnamedRules = [
      { re: /\b(volcan\w*\s+(?:ridge|range|peaks?|mountains?|chain|caldera))\b/i, kind: 'volcano', radius: 0.20 },
      { re: /\b(karst\s+(?:peaks?|mountains?|spires?)|immortal\s+peaks?|jade\s+peaks?)\b/i, kind: 'mountain_range', radius: 0.22 },
      { re: /\b(mountain\w*\s+(?:range|ridge|chain|spine|wall)|high\s+peaks?|alpine\s+ridge)\b/i, kind: 'mountain_range', radius: 0.22 },
      { re: /\b(frozen\s+fjords?|glaciers?|ice\s+peaks?)\b/i, kind: 'fjord', radius: 0.22 },
      { re: /\b(vast\s+desert|great\s+desert|arid\s+desert|sand\s+dunes?|sandstone\s+canyons?)\b/i, kind: 'desert', radius: 0.24 },
      { re: /\b(dense\s+forest|ancient\s+woods?|pine\s+valleys?|bamboo\s+valleys?|jungle)\b/i, kind: 'forest', radius: 0.22 },
      { re: /\b(inland\s+sea|central\s+sea|great\s+bay)\b/i, kind: 'sea', radius: 0.23 },
    ];
    for (const ur of unnamedRules) {
      if (ur.re.test(sentence) && sAnchor) {
        const alreadyNear = terrainFeatures.some(
          (f) => f.kind === ur.kind && Math.hypot(f.anchor.x - sAnchor.x, f.anchor.y - sAnchor.y) < 0.20
        );
        if (!alreadyNear) {
          terrainFeatures.push({ kind: ur.kind, name: '', anchor: { ...sAnchor }, radius: ur.radius, strength: 0.82 });
        }
      }
    }

    // Diplomatic relations ONLY when explicitly stated in the user's text!
    if (sentenceRealms.length >= 2) {
      let rel = null;
      if (/\b(war|battle|conflict|fight|besiege|invad|clash|locked in war|enemies|hostile)\b/i.test(sentence)) rel = 'war';
      else if (/\b(allied|alliance|pact|treaty|united|coalition|aligned)\b/i.test(sentence)) rel = 'ally';
      else if (/\b(vassal|tributary|subject|client)\b/i.test(sentence)) rel = 'vassal';
      else if (/\b(rival|competing|tense|feud|border dispute|opposed)\b/i.test(sentence)) rel = 'rival';
      if (rel) {
        for (let i = 0; i < sentenceRealms.length - 1; i++) {
          rawRelations.push({ a: sentenceRealms[i].id, b: sentenceRealms[i + 1].id, type: rel });
        }
      }
    }

    // Explicit routes ONLY when stated in text!
    if (sentenceSettlements.length >= 2 && /\b(connect|road|route|trade|trail|highway|rail|sea lane|passage|link|bridge|through|ferry)\b/i.test(sentence)) {
      const routeKind = /\b(sea|ship|maritime|ferry|canal|ocean)\b/i.test(sentence) ? 'sea'
        : /\b(pass|mountain|alpine)\b/i.test(sentence) ? 'pass' : 'road';
      for (let i = 0; i < sentenceSettlements.length - 1; i++) {
        explicitRoutes.push({ fromName: sentenceSettlements[i].name, toName: sentenceSettlements[i + 1].name, kind: routeKind });
      }
    }
  }

  for (const er of options.explicitRoutes || []) {
    if ((er?.fromId && er.toId) || (er?.fromName && er.toName)) explicitRoutes.push(er);
  }
  if (hillside && !settlementsMap.size && /\bfavela\b/i.test(text)) {
    registerSettlement(options.title || 'Favela', 'city', '', { x: 0.5, y: 0.5 }, null, { mountain: true });
  }

  // If the user explicitly asked for a single unnamed empire/kingdom/dynasty/republic in lowercase prose
  // (e.g. "a busy empire with many cities"), register ONLY that 1 explicitly requested territory —
  // NEVER fabricating rival factions, alliances, or wars!
  const explicitPhysicalText = /\b(no\s+factions?|no\s+borders?|physical\s+only|uncharted\s+wilderness|pure\s+terrain|unclaimed\s+lands?)\b/i.test(text);
  if (realmsMap.size === 0 && !explicitPhysicalText && options.scope !== 'physical') {
    const singlePolityMatch = text.replace(/^medieval kingdom\b/i, 'a medieval kingdom').match(/\b(?:a|an|one|the)\s+(?:(?:medieval|busy|bustling|vast|great|rich|prosperous|ancient|sprawling|fertile|coastal|northern|southern|eastern|western|central|grand|golden|jade|celestial|imperial|merchant|trading|temperate|crowded|thriving|populated)\s+){0,3}(empire|kingdom|dynasty|republic|sultanate|realm|principality|duchy|commonwealth|federation|sect|dominion)\b/i);
    if (singlePolityMatch) {
      const polityNoun = singlePolityMatch[1];
      const titleMatch = text.match(/^(?:title|world|map)\s*:\s*([^\n.]{2,60})/im);
      const explicitTitle = options.title ? String(options.title).trim() : (titleMatch ? titleMatch[1].trim() : null);
      const capNoun = polityNoun.charAt(0).toUpperCase() + polityNoun.slice(1).toLowerCase();
      const realmName = explicitTitle || `The ${capNoun}`;
      registerRealm(realmName, text.slice(0, 180), detectCompassAnchor(text) || { x: 0.5, y: 0.5 }, {
        government: inferGovernment(capNoun, text),
      });
    }
  }

  const realms = [...realmsMap.values()];
  const settlements = [...settlementsMap.values()];

  const notedVisits = [];
  for (const [kind, value] of notes) {
    if (kind === 'visited') {
      for (const name of value.split(',')) {
        const site = settlementsMap.get(name.trim().toLowerCase());
        if (!site) throw new Error(`Declare the visited place “${name.trim()}” first.`);
        notedVisits.push(site.id);
      }
      continue;
    }
    const [name, detail, ...story] = value.split('|').map(v => v.trim());
    const site = settlementsMap.get(name.toLowerCase());
    const realm = realmsMap.get(name.toLowerCase());
    if (!detail || (!site && (!realm || kind === 'district'))) {
      throw new Error(`Use ${kind}: existing name | ${kind === 'district' ? 'district name | ' : ''}story`);
    }
    if (kind === 'district') site.children.push({ name: detail, lore: story.join('|') });
    else if (site) site.description = detail;
    else realm.lore = detail;
  }

  // Apply ONLY explicit relations (NEVER fabricate random wars or alliances!)
  for (const rel of rawRelations) {
    const ra = realms.find((r) => r.id === rel.a);
    const rb = realms.find((r) => r.id === rel.b);
    if (ra && rb && ra !== rb) {
      ra.relations[rb.id] = rel.type;
      rb.relations[ra.id] = rel.type === 'vassal' ? 'overlord' : rel.type;
    }
  }
  for (const rel of options.relations || []) {
    const ra = realms.find((r) => r.id === rel.a || r.name.toLowerCase() === String(rel.a || '').toLowerCase());
    const rb = realms.find((r) => r.id === rel.b || r.name.toLowerCase() === String(rel.b || '').toLowerCase());
    if (ra && rb && ra !== rb && rel.type) {
      ra.relations[rb.id] = rel.type;
      rb.relations[ra.id] = rel.type === 'vassal' ? 'overlord' : rel.type;
    }
  }

  // Spread any explicit realm that didn't include a compass direction across clean non-overlapping slots
  const defaultSlots = [
    { x: 0.26, y: 0.34 }, { x: 0.74, y: 0.34 }, { x: 0.50, y: 0.26 },
    { x: 0.28, y: 0.70 }, { x: 0.72, y: 0.70 }, { x: 0.50, y: 0.52 },
    { x: 0.20, y: 0.52 }, { x: 0.80, y: 0.52 },
  ];
  const usedAnchors = realms.filter((r) => r.anchor).map((r) => r.anchor);
  for (const r of realms) {
    if (!r.anchor) {
      let bestSlot = defaultSlots[0];
      let bestMinD = -1;
      for (const slot of defaultSlots) {
        const minD = usedAnchors.length
          ? Math.min(...usedAnchors.map((a) => Math.hypot(a.x - slot.x, a.y - slot.y)))
          : 1;
        if (minD > bestMinD) { bestMinD = minD; bestSlot = slot; }
      }
      r.anchor = { ...bestSlot };
      usedAnchors.push(r.anchor);
    }
  }

  // Determine explicit Scope: Physical Only vs Political & Borders
  let scope = options.scope || null;
  if (!scope) {
    if (explicitPhysicalText) scope = 'physical';
    else if (realms.length > 0) scope = 'political';
    else if (shortcut) scope = 'physical';
  }
  const finalRealms = scope === 'physical' ? [] : realms;

  // Detect explicitly requested Urbanization / Settlement Density & optional exact city count!
  let requestedCityCount = options.requestedCityCount ? clamp(Number(options.requestedCityCount), 0, 40) : 0;
  const countMatch = text.match(/\b(\d{1,2})\s+(?:major\s+|bustling\s+|busy\s+|great\s+|walled\s+|coastal\s+)?(cities|towns|settlements|ports|harbors|villages|fortresses)\b/i);
  if (!requestedCityCount && countMatch) {
    requestedCityCount = clamp(parseInt(countMatch[1], 10) || 0, 1, 36);
  }

  let detectedUrbanDensity = 'explicit';
  if (explicitPhysicalText || scope === 'physical') {
    detectedUrbanDensity = 'explicit';
  } else if (/\b(megacit\w*|metropolis|sprawling\s+cities|urban\s+sprawl|countless\s+cities|overpopulated|dozens\s+of\s+cities)\b/i.test(text) || requestedCityCount >= 18) {
    detectedUrbanDensity = 'metropolis';
  } else if (/\b(busy|bustling|many\s+cities|numerous\s+cities|densely\s+populated|dense\s+cities|crowded|thriving\s+(?:empire|kingdom|realm|cities)|full\s+of\s+cities|lots\s+of\s+cities|many\s+towns|many\s+settlements|rich\s+trade\s+cities|imperial\s+heartland)\b/i.test(text) || requestedCityCount >= 8) {
    detectedUrbanDensity = 'busy';
  } else if (/\b(settled|populated|several\s+cities|towns\s+and\s+villages|farming\s+villages|trade\s+towns|farmlands?|many\s+villages|villages\s+and\s+towns)\b/i.test(text) || requestedCityCount >= 3) {
    detectedUrbanDensity = 'moderate';
  } else if (/\b(sparse|frontier\s+outposts?|scattered\s+villages|few\s+towns)\b/i.test(text) || requestedCityCount >= 1) {
    detectedUrbanDensity = 'sparse';
  }

  const urbanDensity = (options.urbanDensity && URBAN_DENSITY_SET.has(options.urbanDensity))
    ? options.urbanDensity
    : detectedUrbanDensity;

  // Detect Relief / Topography Profile (prevents busy plains empires from becoming wall-to-wall snow Alps!)
  const wantsMountains = /\b(mountainous|towering\s+peaks?|alpine|jagged\s+peaks?|crags?|karst|immortal\s+peaks?|fjord|glacier|snow-capped|high\s+peaks?|volcan\w*)\b/i.test(text);
  const wantsLowlands = /\b(plains?|flat|lowlands?|fertile|farmlands?|meadows?|rolling\s+hills?|river\s+valleys?|river\s+delta|floodplain|breadbasket|steppe)\b/i.test(text);

  let detectedRelief = 'balanced';
  if (landform === 'karst_peaks' || landform === 'fjordland' || landform === 'mountain_basin' || wantsMountains) {
    detectedRelief = 'mountainous';
  } else if (hillside || landform === 'plains_heartland' || landform === 'river_delta' || wantsLowlands || ((urbanDensity === 'busy' || urbanDensity === 'metropolis') && !wantsMountains)) {
    detectedRelief = 'lowland';
  }

  const reliefProfile = (options.reliefProfile && RELIEF_PROFILE_SET.has(options.reliefProfile))
    ? options.reliefProfile
    : detectedRelief;

  // Climate parameters derived strictly from chosen climate preset, landform, and relief profile
  const cPreset = climateId ? climatePresetById(climateId) : null;
  const seaLevel = landform === 'archipelago' ? 0.54
    : landform === 'inland_sea' ? 0.44
      : landform === 'pangaea' || landform === 'mountain_basin' || landform === 'plains_heartland' ? 0.35
        : landform === 'karst_peaks' ? 0.36
          : 0.43;
  const ruggedness = reliefProfile === 'lowland' ? 0.58
    : landform === 'karst_peaks' ? 1.28
      : landform === 'fjordland' || landform === 'mountain_basin' || reliefProfile === 'mountainous' ? 1.15
        : 0.88;

  const timeOfDay = /\b(night|midnight|moon|nocturn)\b/i.test(text) ? 21.5
    : /\b(dawn|sunrise|morning)\b/i.test(text) ? 7.0
      : /\b(dusk|sunset|twilight|golden)\b/i.test(text) ? 17.4
        : 14.8;

  const climate = {
    id: climateId,
    temperatureBias: cPreset ? cPreset.tempBias : 0,
    moistureBias: cPreset ? cPreset.moistBias : 0,
    ruggedness,
    seaLevel,
    volcanism: cPreset ? cPreset.volcanism : 0,
    weather: cPreset ? cPreset.weather : 'clouds',
    cloudDensity: climateId === 'arid_desert' ? 0.25 : climateId === 'misty_highland' ? 0.58 : 0.44,
    timeOfDay,
  };

  const title = deriveTitle(text, options.title, finalRealms, landform);
  const subtitle = [
    landform ? landform.replace(/_/g, ' ') : null,
    climateId ? climateId.replace(/_/g, ' ') : null,
    urbanDensity !== 'explicit' ? urbanDensity : null,
    scope === 'political' ? `${finalRealms.length} ${finalRealms.length === 1 ? 'territory' : 'territories'}` : scope === 'physical' ? 'physical terrain' : null,
  ].filter(Boolean).join(' · ');

  const connectSettlements = options.connectSettlements !== undefined
    ? !!options.connectSettlements
    : (urbanDensity !== 'explicit' || /\b(busy|bustling|trade\s+network|roads?|highways?|connected)\b/i.test(text));

  const blueprint = {
    title,
    subtitle,
    seed,
    sourceText: structured ? options.sourceText || text : String(rawText || '').trim(),
    landform,
    archetype: landform,
    climateId,
    style,
    suggestedStyle: style,
    scope,
    urbanDensity,
    requestedCityCount,
    architecture,
    visitedOnly,
    visitedIds: options.visitedIds ?? [...notedVisits, ...settlements.filter(s => s.discovery === 'visited').map(s => s.id)],
    playerLocationId: options.playerLocationId ?? (!structured && shortcut && visitedOnly && !notedVisits.length && !options.visitedIds
      && !settlements.some(s => s.discovery) ? settlements[0]?.id : null),
    islands: options.islands || [],
    islandCount: options.islands?.length || (requestedIslands ?? (shortcut && landform === 'archipelago' ? 7 : null)),
    reliefProfile,
    connectSettlements,
    climate,
    terrainFeatures,
    realms: finalRealms,
    settlements,
    explicitRoutes,
    waterNames,
  };

  if (structured) {
    const ids = new Set(settlements.map(s => s.id));
    if (ids.size !== settlements.length) throw new Error('Use unique settlement IDs.');
    for (const route of explicitRoutes) {
      if (route.fromId && (!ids.has(route.fromId) || !ids.has(route.toId))) {
        throw new Error('Route endpoints must reference declared settlement IDs.');
      }
    }
  }
  const { valid, missing } = validateMapSpec(blueprint);
  blueprint.validation = { valid, missing };
  return blueprint;
}
