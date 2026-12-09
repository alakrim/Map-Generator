// Semantic Text-to-Blueprint Parser + optional OpenRouter AI Architect.
// Turns arbitrary natural prose into a structured cartographic & geopolitical blueprint
// deterministically, with zero required external APIs.

import { createRng, hashString, clamp } from './rng.js';

// Harmonious, high-contrast heraldic realm palette (muted-regal jewel tones, never garish neon)
export const HERALDIC_PALETTE = [
  '#b83b3b', // Imperial Crimson
  '#2f6690', // Prussian Cobalt
  '#3a7d5c', // Pine Emerald
  '#c79232', // Sovereign Gold
  '#8c4a6b', // Tyrian Plum
  '#2c848a', // Byzantine Teal
  '#b55d2f', // Terracotta Rust
  '#5a67a6', // Slate Indigo
  '#6e8b3d', // Olive Laurel
  '#a64d56', // Venetian Rose
  '#3e7c9e', // Cerulean Maritime
  '#9c7a44', // Burnished Bronze
];

const ARCHETYPE_RULES = [
  { id: 'fjordland', re: /\b(fjord|nordic|nord|glacier|glacial|frost|frozen|skyr|viking|snowy|tundra|ice|winter|cold|boreal|jarl|hold)\b/gi, weight: 1.5 },
  { id: 'archipelago', re: /\b(archipelago|islands?|isles?|atoll|coral|pirate|corsair|strait|chain of islands|maritime|shattered sea)\b/gi, weight: 1.45 },
  { id: 'inland_sea', re: /\b(inland sea|mediterranean|ringed sea|great sea|gulf|mare|bay of|around the sea|sea between|across the sea)\b/gi, weight: 1.5 },
  { id: 'twin_continents', re: /\b(twin\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?continents?|two\s+(?:\w+\s+)?lands|east and west|eastern continent|western continent|across the ocean|split by|sundered|divided sea)\b/gi, weight: 1.75 },
  { id: 'volcanic_rim', re: /\b(volcan|caldera|ash|obsidian|magma|lava|cinder|scorch|blight|ember|ashen|fire mountain)\b/gi, weight: 1.4 },
  { id: 'mountain_basin', re: /\b(basin|plateau|highland|alpine|peaks?|jade mountains?|misty peaks?|valley|gorge|canyon|sect|cultivation|monastery|citadel)\b/gi, weight: 1.3 },
  { id: 'river_delta', re: /\b(delta|great river|nile|riverlands?|floodplain|estuary|marsh|swamp|wetland|bayou|canal)\b/gi, weight: 1.35 },
  { id: 'peninsula', re: /\b(peninsula|cape|promontory|headland|isthmus|coastal strip)\b/gi, weight: 1.3 },
  { id: 'pangaea', re: /\b(supercontinent|pangaea|heartland|steppe|vast empire|inland empire|continental)\b/gi, weight: 1.15 },
];

const STYLE_RULES = [
  { id: 'celestial', re: /\b(jade|sect|cultivat|xianxia|wuxia|bamboo|scroll|dynasty|lotus|dragon|celestial|shogun|samurai|imperial court|misty peak|silk|ink|tael)\b/gi, weight: 1.8 },
  { id: 'orbital', re: /\b(sci-?fi|cyber|orbital|colony|planet|terrafor|megacity|syndicate|corporate|rail|1920|1930|1940|1950|modern|neon|sector|reactor|metro|industrial|noir|diesel|nuclear|bunker)\b/gi, weight: 1.75 },
  { id: 'parchment', re: /\b(parchment|ancient|antiquity|bronze age|renaissance|myth|tolkien|expedition|uncharted|chronicle|scroll|classical|mediterranean|sultanate|caliphate|republic|cartograph|old world)\b/gi, weight: 1.25 },
  { id: 'political', re: /\b(empires?|kingdoms?|wars?|borders?|diplomac|alliance|treaty|vassal|federation|coalition|republic|age of|conquest|frontline|province|dynast)\b/gi, weight: 1.2 },
  { id: 'warroom', re: /\b(war room|siege|tactical|command|front|campaign|iron|fortress|citadel|obsidian|dark|grim|shadow|dread|ash|ruin|post-?apocalyp)\b/gi, weight: 1.3 },
  { id: 'skyrim', re: /\b(skyrim|nord|fjord|mountain|pine|valley|snow|dragon|wilderness|hold|jarl|highland|forest|wilds|fantasy|realm)\b/gi, weight: 1.25 },
];

const COMPASS_ANCHORS = [
  { re: /\b(north[-\s]?west|northwest|nw)\b/i, x: 0.24, y: 0.24 },
  { re: /\b(north[-\s]?east|northeast|ne)\b/i, x: 0.76, y: 0.24 },
  { re: /\b(south[-\s]?west|southwest|sw)\b/i, x: 0.24, y: 0.76 },
  { re: /\b(south[-\s]?east|southeast|se)\b/i, x: 0.76, y: 0.76 },
  { re: /\b(far north|northernmost|arctic|frozen north)\b/i, x: 0.50, y: 0.16 },
  { re: /\b(far south|southernmost)\b/i, x: 0.50, y: 0.84 },
  { re: /\b(north|northern)\b/i, x: 0.50, y: 0.22 },
  { re: /\b(south|southern)\b/i, x: 0.50, y: 0.78 },
  { re: /\b(west|western)\b/i, x: 0.22, y: 0.50 },
  { re: /\b(east|eastern)\b/i, x: 0.78, y: 0.50 },
  { re: /\b(center|centre|central|heartland|middle|inner|core)\b/i, x: 0.50, y: 0.50 },
];

const STOP_WORDS = new Set([
  'The', 'A', 'An', 'In', 'On', 'At', 'Of', 'To', 'From', 'By', 'With', 'And', 'Or', 'But',
  'Across', 'Between', 'Through', 'Along', 'Around', 'Near', 'Beyond', 'Under', 'Over',
  'North', 'South', 'East', 'West', 'Northern', 'Southern', 'Eastern', 'Western', 'Central',
  'Great', 'Vast', 'Ancient', 'Frozen', 'Shattered', 'Trade', 'Roads', 'Connect', 'Lies',
  'Where', 'When', 'While', 'Into', 'Their', 'Its', 'This', 'That', 'These', 'Those',
  'There', 'Here', 'Once', 'Upon', 'After', 'Before', 'During', 'Against', 'Locked',
]);

// Rich thematic name generators for filling out worlds cleanly when text is brief
const NAME_BANKS = {
  nordic: {
    realms: ['Jarlhold of Skarvik', 'Iron Crown of Vaelor', 'Frostmarch Compact', 'Highland Thaneate', 'Stormfjord League', 'Whitepeak Dominion'],
    cities: ['Coldspire', 'Frosthaven', 'Rimewatch', 'Pinehollow', 'Skaldburg', 'Hearthstone', 'Ironcrag', 'Wolfsgate', 'Boreal Keep', 'Kestrel Bay', 'Galeport', 'Stoneridge'],
    seas: ['Sea of Shards', 'Frostbite Sound', 'Pale Gulf', 'Rime Strait'],
    ranges: ['Dragonspine Peaks', 'Whitefang Ridge', 'Jotun Crest', 'Bleakhorn Alps'],
    forests: ['Whisperwood', 'Blackpine Reach', 'Hearthwood', 'Frostbough'],
  },
  mediterranean: {
    realms: ['Sunlit Republic of Aurelia', 'Sovereign League of Solis', 'Valerian Empire', 'Qadiri Sultanate', 'Thalassan Hegemony', 'Cyprian Merchant Guild'],
    cities: ['Aurelia', 'Saltmere', 'Solis Port', 'Vespera', 'Oakhaven', 'Maris Hold', 'Kallisto', 'Cyrene', 'Caldora', 'Belmont', 'Palmyra', 'Ostrava'],
    seas: ['Azure Sea', 'Gulf of Glass', 'Saffron Strait', 'Sunlit Mare'],
    ranges: ['Sienna Spine', 'Crown Highlands', 'Aurelian Heights', 'Redstone Sierra'],
    forests: ['Cypress Vale', 'Laurel Grove', 'Silverwood', 'Myrtle Reach'],
  },
  xianxia: {
    realms: ['Azure Crane Sect', 'Crimson Lotus Dynasty', 'Jade Peak Pavilion', 'Obsidian River Syndicate', 'Cloudspire Imperium', 'Golden Bell Prefecture'],
    cities: ['Mistwatch', 'Cloudrest', 'Jade Harbor', 'Vermilion Gate', 'Lianhua', 'Bamboovale', 'Crane Spire', 'Nine-Bridges', 'Willow Crossing', 'White Lotus Keep'],
    seas: ['Celadon Sea', 'Mist-Veiled Bay', 'Dragon Pearl Gulf', 'Silent Strait'],
    ranges: ['Nine-Heavens Peaks', 'Cloud-Piercing Ridge', 'Emerald Dragon Range', 'White Tiger Crags'],
    forests: ['Whispering Bamboo', 'Plum Blossom Valley', 'Misty Pines', 'Jade Canopy'],
  },
  volcanic: {
    realms: ['Ashborn Clans', 'Obsidian Concord', 'Cinderfall Empire', 'Brimstone Pact', 'Basalt Republic', 'Pyrewatch Dominion'],
    cities: ['Cinderhold', 'Ashport', 'Obsidian Spire', 'Emberforge', 'Caldera Keep', 'Sootmere', 'Slagwater', 'Redgate', 'Pyrewatch', 'Kilnhaven'],
    seas: ['Ashen Sea', 'Boiling Strait', 'Sulfur Gulf', 'Cinder Sound'],
    ranges: ['Shattered Caldera', 'Ember Spine', 'Obsidian Teeth', 'Brimstone Ridge'],
    forests: ['Charred Timber', 'Ironbark Grove', 'Smokewood', 'Grey Canopy'],
  },
  industrial: {
    realms: ['Meridian Syndicate', 'Ironrail Directorate', 'Harbor Freeholds', 'Vanguard Combine', 'Crown Admiralty', 'foundry Republic'],
    cities: ['Port Brass', 'New Veridia', 'Coalwick', 'Ironbridge', 'Dockside Nine', 'Foundry Point', 'Gaslight Bay', 'Bellwether', 'North Yard', 'Redstack'],
    seas: ['Fog Channel', 'Meridian Basin', 'Iron Sound', 'Outer Reach'],
    ranges: ['Quarry Heights', 'Blackridge', 'Cinder Uplands', 'Signal Crags'],
    forests: ['Old Timber', 'Briar Moor', 'Briarwood', 'Foglands'],
  },
  arid: {
    realms: ['Qadiri Sultanate', 'Saffron Caliphate', 'Duneward Emirates', 'Sunstone League', 'Mirage Free Cities', 'Red Canyon Confederation'],
    cities: ['Al-Qadir', 'Saffron Gate', 'Oasishold', 'Sunspire', 'Mirage Well', 'Amber Port', 'Sandwatch', 'Caravan Rest', 'Goldwater', 'Kharim'],
    seas: ['Glass Sea', 'Spice Gulf', 'Red Crescent Bay', 'Pearl Strait'],
    ranges: ['Sandstone Wall', 'Sun-Bleached Ridge', 'Scorpion Teeth', 'Ochre Mesa'],
    forests: ['Date Palm Oasis', 'Cedar Terraces', 'Green Basin', 'Wadi Palms'],
  },
};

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
  return raw
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/[,.;:!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCapitalizedPhrases(sentence) {
  // Finds Proper Noun sequences like "Iron Crown of Vaelor", "Sunlit Republic of Aurelia", "Coldspire"
  const re = /\b([A-Z][a-zA-Z'-]+(?:\s+(?:of|the|de|al-|von|van)?\s*[A-Z][a-zA-Z'-]+){0,4})\b/g;
  const results = [];
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const phrase = cleanEntityName(m[1]);
    if (!phrase || phrase.length < 3) continue;
    const words = phrase.split(/\s+/);
    if (words.length === 1 && STOP_WORDS.has(words[0])) continue;
    if (words.every((w) => STOP_WORDS.has(w))) continue;
    results.push({ name: phrase, index: m.index, raw: m[0] });
  }
  return results;
}

function inferGovernment(name, context) {
  const s = `${name} ${context}`.toLowerCase();
  if (/empire|imperium|imperial/.test(s)) return 'Empire';
  if (/republic|commonwealth|free cities/.test(s)) return 'Republic';
  if (/sultanate|caliphate|emirate/.test(s)) return 'Sultanate';
  if (/sect|order|monastery|pavilion|temple/.test(s)) return 'Sect';
  if (/syndicate|guild|league|compact|combine|company|cartel/.test(s)) return 'Merchant League';
  if (/clan|tribe|horde|jarl|thane/.test(s)) return 'Confederacy';
  if (/dominion|crown|kingdom|realm|duchy|principality/.test(s)) return 'Kingdom';
  if (/directorate|federation|coalition|union/.test(s)) return 'Federation';
  return 'Realm';
}

function classifyPhrase(name, sentence) {
  const lower = name.toLowerCase();
  const sLower = sentence.toLowerCase();
  const idx = sLower.indexOf(lower);
  const windowBefore = sLower.slice(Math.max(0, idx - 35), Math.max(0, idx));
  const windowAfter = sLower.slice(idx + lower.length, idx + lower.length + 35);
  const ctx = `${windowBefore} ${lower} ${windowAfter}`;

  if (/\b(sea|ocean|bay|gulf|strait|sound|channel|fjord|lake|mare)\b/.test(lower)) {
    return { category: 'water', kind: /bay|gulf|sound/.test(lower) ? 'bay' : 'sea' };
  }
  if (/\b(mountains?|peaks?|ridge|alps|sierra|crags?|heights?|caldera|volcano|range|spine|teeth)\b/.test(lower)) {
    return { category: 'terrain', kind: /volcan|caldera|ember|ash|fire/.test(ctx) ? 'volcano' : 'mountain_range' };
  }
  if (/\b(forest|woods?|timber|grove|jungle|canopy|bamboo|glade)\b/.test(lower) && !/\bpass\b/.test(lower)) {
    return { category: 'terrain', kind: 'forest' };
  }
  if (/\b(desert|wastes?|dunes?|sands?|steppe|badlands?|sahara)\b/.test(lower)) {
    return { category: 'terrain', kind: 'desert' };
  }
  if (/\b(river|delta|stream|waters)\b/.test(lower) && !/\b(syndicate|clan|empire|kingdom|republic|city|town|port)\b/.test(lower)) {
    return { category: 'terrain', kind: 'river' };
  }
  if (/\b(empire|kingdom|republic|crown|clans?|sects?|order|league|syndicate|sultanate|caliphate|dominion|federation|dynasty|compact|pact|imperium|jarlhold|confederacy|directorate|combine|freeholds|house|realm|duchy|emirates?|horde|tribes?|union|coalition|admiralty|hegemony|prefecture)\b/.test(lower)) {
    return { category: 'realm' };
  }
  if (/\b(pass|gap|crossing|bridge)\b/.test(lower)) {
    return { category: 'settlement', kind: 'pass' };
  }
  if (/\b(capital|citadel|fortress|keep|bastion|port|harbor|harbour|city|town|village|settlement|ruins?|sanctuary|spire|watch|hold|haven|gate|mere|burg|heim|grad|wick|oasis|monastery)\b/.test(ctx)) {
    let kind = 'town';
    if (/\bcapital\b/.test(ctx)) kind = 'capital';
    else if (/\b(citadel|fortress|keep|bastion|watch|fort)\b/.test(ctx)) kind = 'fortress';
    else if (/\b(port|harbor|harbour|dock|bay|mere)\b/.test(ctx)) kind = 'port';
    else if (/\b(ruins?|shattered|fallen|ancient)\b/.test(windowBefore + ' ' + lower)) kind = 'ruin';
    else if (/\b(sanctuary|temple|monastery|shrine|pavilion)\b/.test(ctx)) kind = 'sanctuary';
    else if (/\b(city|metropolis|megacity)\b/.test(ctx)) kind = 'city';
    else if (/\b(village|hamlet|outpost)\b/.test(ctx)) kind = 'village';
    return { category: 'settlement', kind };
  }
  // Context fallback: if preceded by "ruled by / realm of / land of"
  if (/\b(ruled by|land of|realm of|territory of|controlled by|war against|allied with|rivals of)\s*$/.test(windowBefore)) {
    return { category: 'realm' };
  }
  if (/\b(in|at|to|from|near|through)\s+(?:the\s+)?(?:port|city|town|fortress|capital|citadel|village|ruins?)\s+of\s*$/.test(windowBefore)) {
    return { category: 'settlement', kind: 'city' };
  }
  return { category: 'unknown' };
}

function chooseBank(text, archetype, climate) {
  const lower = text.toLowerCase();
  if (/\b(jade|sect|sects|xianxia|wuxia|dynasty|lotus|bamboo|celestial|cultivat\w*|shogun|tael)\b/.test(lower)) return 'xianxia';
  if (/\b(1920s?|1930s?|noir|syndicate|industrial|rail|modern|cyber\w*|sci-?fi|megacity|metro|diesel)\b/.test(lower)) return 'industrial';
  if (archetype === 'fjordland' || climate.temperatureBias < -0.22) return 'nordic';
  if (archetype === 'volcanic_rim' || climate.volcanism > 0.55) return 'volcanic';
  if (climate.temperatureBias > 0.3 && climate.moistureBias < -0.1) return 'arid';
  return 'mediterranean';
}

function deriveTitle(text, realms, archetype, rng) {
  // Check for explicit title line ("Title: ..." or first short line before colon)
  const titleMatch = text.match(/^(?:title|world|map)\s*:\s*([^\n.]{3,52})/i);
  if (titleMatch) return titleMatch[1].trim();
  const quoted = text.match(/["“]([^"”]{4,42})["”]/);
  if (quoted) return quoted[1].trim();

  if (realms.length >= 2) {
    const first = realms[0].name.replace(/^(Iron Crown|Sunlit Republic|Kingdom|Empire|Sovereign League|Azure|Crimson)\s+of\s+/i, '');
    if (archetype === 'fjordland') return `The Northern Marches of ${first}`;
    if (archetype === 'archipelago') return `The Shattered Isles`;
    if (archetype === 'inland_sea') return `Realms of the Inner Sea`;
    if (archetype === 'volcanic_rim') return `The Ashen Reach`;
    return `Atlas of ${first} & Beyond`;
  }
  if (realms.length === 1) return `The Lands of ${realms[0].name}`;

  const fallbackTitles = {
    fjordland: 'The Frozen Marches',
    archipelago: 'The Shattered Archipelago',
    inland_sea: 'Crown of the Inner Sea',
    twin_continents: 'The Sundered Continents',
    volcanic_rim: 'The Caldera Kingdoms',
    mountain_basin: 'Peaks of the Mist',
    river_delta: 'The Great Riverlands',
    peninsula: 'The Sovereign Peninsula',
    pangaea: 'The Imperial Heartland',
    continental: 'The Known Realms',
  };
  return fallbackTitles[archetype] || rng.pick(['The Known World', 'Atlas of the Frontier', 'The Sovereign Reach']);
}

export function parseTextToBlueprint(rawText, options = {}) {
  const text = String(rawText || '').trim() || 'A northern kingdom of fjords, mountains, and rival coastal republics.';
  const seed = options.seed !== undefined && options.seed !== null
    ? (typeof options.seed === 'number' ? options.seed >>> 0 : hashString(options.seed))
    : hashString(text);
  const rng = createRng(seed);
  const lower = text.toLowerCase();

  // 1. Detect World Archetype
  let archetype = 'continental';
  let bestArchScore = 0.6;
  for (const rule of ARCHETYPE_RULES) {
    const score = countMatches(text, rule.re) * rule.weight;
    if (score > bestArchScore) {
      bestArchScore = score;
      archetype = rule.id;
    }
  }
  if (options.archetype) archetype = options.archetype;

  // 2. Detect Suggested Artistic Style
  let suggestedStyle = 'skyrim';
  let bestStyleScore = 0;
  for (const rule of STYLE_RULES) {
    const score = countMatches(text, rule.re) * rule.weight;
    if (score > bestStyleScore) {
      bestStyleScore = score;
      suggestedStyle = rule.id;
    }
  }

  // 3. Detect Era
  let era = 'medieval';
  if (/sci-?fi|orbital|cyber|colony|planet|neon|reactor/.test(lower)) era = 'scifi';
  else if (/1920|1930|1940|industrial|steam|rail|noir|modern|diesel|syndicate/.test(lower)) era = 'industrial';
  else if (/jade|sect|xianxia|wuxia|cultivat|dynasty|celestial/.test(lower)) era = 'xianxia';
  else if (/ancient|bronze|classical|antiquity|sultanate|pharaoh|rome/.test(lower)) era = 'ancient';
  else if (/renaissance|galleon|colonial|armada|pirate|merchant republic/.test(lower)) era = 'renaissance';

  // 4. Climate & Atmospheric Parameters
  const coldHits = countMatches(text, /\b(frozen|frost|snow|ice|winter|glacier|tundra|arctic|cold|fjord|blizzard|boreal|pine)\b/gi);
  const hotHits = countMatches(text, /\b(desert|arid|sand|dune|sunlit|oasis|savanna|tropic|jungle|scorch|volcan|lava|sultanate|equator|warm|mediterranean)\b/gi);
  const wetHits = countMatches(text, /\b(rain|mist|fog|swamp|marsh|jungle|forest|river|fjord|sea|ocean|storm|lush|green|bamboo|delta|bayou|coastal)\b/gi);
  const dryHits = countMatches(text, /\b(desert|arid|dry|barren|wasteland|sand|dune|canyon|mesa|steppe|dust|parched)\b/gi);
  const mountainHits = countMatches(text, /\b(mountain|peak|ridge|alpine|crag|highland|cliff|fjord|volcan|pass|citadel|spire|canyon)\b/gi);
  const volcHits = countMatches(text, /\b(volcan|ash|ashen|lava|magma|caldera|ember|cinder|obsidian|scorch|blight)\b/gi);

  const temperatureBias = clamp((hotHits - coldHits) * 0.18, -0.65, 0.65);
  const moistureBias = clamp((wetHits - dryHits) * 0.16, -0.55, 0.55);
  const ruggedness = clamp(0.65 + mountainHits * 0.14 + (archetype === 'mountain_basin' || archetype === 'fjordland' ? 0.25 : 0), 0.45, 1.38);
  const volcanism = clamp(volcHits * 0.28, 0, 1);

  let seaLevel = 0.42;
  if (archetype === 'archipelago') seaLevel = 0.54;
  else if (archetype === 'inland_sea') seaLevel = 0.44;
  else if (archetype === 'pangaea') seaLevel = 0.34;
  else if (archetype === 'mountain_basin') seaLevel = 0.31;
  else if (archetype === 'fjordland') seaLevel = 0.45;
  else if (archetype === 'twin_continents') seaLevel = 0.46;

  let weather = 'clouds';
  if (volcanism >= 0.45) weather = 'embers';
  else if (temperatureBias <= -0.3) weather = 'snow';
  else if (temperatureBias >= 0.3 && moistureBias <= -0.2) weather = 'sandstorm';
  else if (/\b(storm|tempest|thunder|squall|monsoon)\b/i.test(text)) weather = 'storm';
  else if (/\b(mist|fog|haze|celestial|noir)\b/i.test(text) || era === 'xianxia') weather = 'mist';

  const cloudDensity = clamp(
    weather === 'storm' ? 0.82 : weather === 'mist' ? 0.68 : weather === 'sandstorm' ? 0.35 : 0.54 + moistureBias * 0.25,
    0.22, 0.88
  );
  const timeOfDay = /\b(night|midnight|moon|nocturn|shadow|noir)\b/i.test(text)
    ? 21.5
    : /\b(dawn|sunrise|morning)\b/i.test(text)
      ? 7.2
      : /\b(dusk|sunset|twilight|golden)\b/i.test(text)
        ? 17.4
        : 15.2;

  const climate = {
    temperatureBias,
    moistureBias,
    ruggedness,
    seaLevel,
    volcanism,
    weather,
    cloudDensity,
    timeOfDay,
  };

  // 5. Parse Sentences for Named Realms, Settlements, Terrain Features, Waters, Relations, Routes
  const sentences = text.split(/(?<=[.!?\n;])\s+/).map((s) => s.trim()).filter(Boolean);
  const realmsMap = new Map();
  const settlementsMap = new Map();
  const terrainFeatures = [];
  const waterNames = [];
  const explicitRoutes = [];
  const rawRelations = [];

  const registerRealm = (name, sentence, anchor) => {
    const key = name.toLowerCase();
    if (!realmsMap.has(key)) {
      const idx = realmsMap.size;
      realmsMap.set(key, {
        id: `realm_${idx + 1}`,
        name,
        government: inferGovernment(name, sentence),
        color: HERALDIC_PALETTE[idx % HERALDIC_PALETTE.length],
        anchor: anchor ? { ...anchor } : null,
        power: 5 + rng.int(-1, 3),
        lore: sentence.slice(0, 180),
        relations: {},
        coastalPreference: /\b(port|sea|republic|maritime|island|bay|fjord|harbor|corsair|admiralty)\b/i.test(`${name} ${sentence}`),
        mountainPreference: /\b(mountain|peak|crag|highland|volcan|clan|sect|citadel|iron|ash)\b/i.test(`${name} ${sentence}`),
      });
    } else if (anchor && !realmsMap.get(key).anchor) {
      realmsMap.get(key).anchor = { ...anchor };
    }
    return realmsMap.get(key);
  };

  const registerSettlement = (name, kind, sentence, anchor, realmId = null) => {
    const key = name.toLowerCase();
    if (!settlementsMap.has(key)) {
      settlementsMap.set(key, {
        id: `loc_${settlementsMap.size + 1}`,
        name,
        kind,
        realmId,
        anchor: anchor ? { ...anchor } : null,
        coastal: kind === 'port' || /\b(port|harbor|bay|coast|shore|sea|island|fjord)\b/i.test(sentence),
        mountain: kind === 'fortress' || kind === 'pass' || /\b(mountain|peak|ridge|crag|high|pass|spire|citadel)\b/i.test(`${name} ${sentence}`),
        population: kind === 'capital' ? rng.int(45000, 140000)
          : kind === 'city' ? rng.int(22000, 75000)
            : kind === 'port' ? rng.int(16000, 58000)
              : kind === 'fortress' ? rng.int(4500, 18000)
                : kind === 'pass' || kind === 'ruin' ? rng.int(400, 3200)
                  : rng.int(3500, 19000),
        description: sentence.slice(0, 180),
      });
    } else {
      const existing = settlementsMap.get(key);
      if (kind === 'capital') existing.kind = 'capital';
      if (realmId && !existing.realmId) existing.realmId = realmId;
      if (anchor && !existing.anchor) existing.anchor = { ...anchor };
    }
    return settlementsMap.get(key);
  };

  let lastRealmId = null;

  for (const sentence of sentences) {
    const sAnchor = detectCompassAnchor(sentence);
    const phrases = extractCapitalizedPhrases(sentence);
    const sentenceRealms = [];
    const sentenceSettlements = [];

    for (const p of phrases) {
      const cls = classifyPhrase(p.name, sentence);
      // Detect local anchor right near this phrase if sentence mentions multiple directions
      const localSlice = sentence.slice(Math.max(0, p.index - 45), p.index + p.name.length + 35);
      const localAnchor = detectCompassAnchor(localSlice) || sAnchor;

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
          radius: cls.kind === 'bay' ? 0.17 : 0.24,
          strength: 0.85,
        });
      } else if (cls.category === 'terrain') {
        if (!terrainFeatures.some((f) => f.name.toLowerCase() === p.name.toLowerCase())) {
          terrainFeatures.push({
            kind: cls.kind,
            name: p.name,
            anchor: localAnchor || { x: rng.range(0.24, 0.76), y: rng.range(0.24, 0.76) },
            radius: cls.kind === 'volcano' ? 0.16 : 0.24,
            strength: 0.85,
          });
        }
      }
    }

    // Also extract unnamed directional terrain directives ("a vast volcanic ridge splits the east", "southern desert", "northern fjords")
    const unnamedRules = [
      { re: /\b(volcan\w*\s+(?:ridge|range|peaks?|mountains?|chain|caldera))\b/i, kind: 'volcano', radius: 0.22 },
      { re: /\b(mountain\w*\s+(?:range|ridge|chain|spine|wall)|high\s+peaks?|alpine\s+ridge)\b/i, kind: 'mountain_range', radius: 0.24 },
      { re: /\b(frozen\s+fjords?|glaciers?|ice\s+peaks?)\b/i, kind: 'fjord', radius: 0.24 },
      { re: /\b(vast\s+desert|great\s+desert|arid\s+desert|sand\s+dunes?|sandstone\s+canyons?)\b/i, kind: 'desert', radius: 0.26 },
      { re: /\b(dense\s+forest|ancient\s+woods?|pine\s+valleys?|bamboo\s+valleys?|jungle)\b/i, kind: 'forest', radius: 0.22 },
      { re: /\b(inland\s+sea|central\s+sea|great\s+bay)\b/i, kind: 'sea', radius: 0.24 },
    ];
    for (const ur of unnamedRules) {
      if (ur.re.test(sentence) && sAnchor) {
        const alreadyNear = terrainFeatures.some(
          (f) => f.kind === ur.kind && Math.hypot(f.anchor.x - sAnchor.x, f.anchor.y - sAnchor.y) < 0.22
        );
        if (!alreadyNear) {
          terrainFeatures.push({
            kind: ur.kind,
            name: '',
            anchor: { ...sAnchor },
            radius: ur.radius,
            strength: 0.8,
          });
        }
      }
    }

    // Diplomacy relations between realms mentioned in the same sentence
    if (sentenceRealms.length >= 2) {
      let rel = null;
      if (/\b(war|battle|conflict|fight|besiege|invad|clash|blood|locked in war|enemies|hostile)\b/i.test(sentence)) rel = 'war';
      else if (/\b(allied|alliance|pact|treaty|friends|united|coalition|aligned)\b/i.test(sentence)) rel = 'ally';
      else if (/\b(vassal|tributary|subject|client)\b/i.test(sentence)) rel = 'vassal';
      else if (/\b(rival|competing|tense|feud|distrust|border dispute|opposed)\b/i.test(sentence)) rel = 'rival';
      if (rel) {
        for (let i = 0; i < sentenceRealms.length - 1; i++) {
          rawRelations.push({ a: sentenceRealms[i].id, b: sentenceRealms[i + 1].id, type: rel });
        }
      }
    }

    // Explicit routes ("connect X through Y to Z" or "road from X to Y")
    if (sentenceSettlements.length >= 2 && /\b(connect|road|route|trade|trail|highway|rail|sea lane|passage|link|bridge|through)\b/i.test(sentence)) {
      const routeKind = /\b(sea|ship|maritime|ferry|canal|ocean)\b/i.test(sentence) ? 'sea'
        : /\b(pass|mountain|alpine)\b/i.test(sentence) ? 'pass' : 'road';
      for (let i = 0; i < sentenceSettlements.length - 1; i++) {
        explicitRoutes.push({
          fromName: sentenceSettlements[i].name,
          toName: sentenceSettlements[i + 1].name,
          kind: routeKind,
        });
      }
    }
  }

  // 6. Enrich & Complete the World so even a 5-word prompt generates a rich, balanced geopolitical map!
  const bankKey = chooseBank(text, archetype, climate);
  const bank = NAME_BANKS[bankKey];
  const realms = [...realmsMap.values()];
  const settlements = [...settlementsMap.values()];

  const targetRealmCount = clamp(Math.max(realms.length, rng.int(4, 6)), 3, 9);
  const usedRealmNames = new Set(realms.map((r) => r.name.toLowerCase()));
  const bankRealms = rng.shuffle(bank.realms);
  for (const candidate of bankRealms) {
    if (realms.length >= targetRealmCount) break;
    if (usedRealmNames.has(candidate.toLowerCase())) continue;
    usedRealmNames.add(candidate.toLowerCase());
    const idx = realms.length;
    realms.push({
      id: `realm_${idx + 1}`,
      name: candidate,
      government: inferGovernment(candidate, ''),
      color: HERALDIC_PALETTE[idx % HERALDIC_PALETTE.length],
      anchor: null,
      power: 4 + rng.int(0, 4),
      lore: `A prominent ${inferGovernment(candidate, '').toLowerCase()} shaping trade and borders across the region.`,
      relations: {},
      coastalPreference: /port|republic|league|bay|sea|harbor|fjord/i.test(candidate),
      mountainPreference: /peak|crag|clan|sect|iron|highland|ash/i.test(candidate),
    });
  }

  // Spread realm anchors nicely across compass slots without collapsing on top of one another
  const defaultSlots = [
    { x: 0.22, y: 0.30 }, { x: 0.76, y: 0.32 }, { x: 0.26, y: 0.72 },
    { x: 0.74, y: 0.72 }, { x: 0.50, y: 0.24 }, { x: 0.50, y: 0.74 },
    { x: 0.50, y: 0.48 }, { x: 0.18, y: 0.52 }, { x: 0.82, y: 0.50 },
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
        const jitterScore = minD + rng.range(0, 0.08);
        if (jitterScore > bestMinD) {
          bestMinD = jitterScore;
          bestSlot = slot;
        }
      }
      r.anchor = {
        x: clamp(bestSlot.x + rng.range(-0.06, 0.06), 0.14, 0.86),
        y: clamp(bestSlot.y + rng.range(-0.06, 0.06), 0.14, 0.86),
      };
      usedAnchors.push(r.anchor);
    } else {
      // Gently separate two explicitly placed realms that share an identical compass anchor
      for (const other of realms) {
        if (other === r || !other.anchor) continue;
        const d = Math.hypot(other.anchor.x - r.anchor.x, other.anchor.y - r.anchor.y);
        if (d < 0.12) {
          r.anchor.x = clamp(r.anchor.x + rng.range(-0.09, 0.09), 0.14, 0.86);
          r.anchor.y = clamp(r.anchor.y + rng.range(-0.09, 0.09), 0.14, 0.86);
        }
      }
    }
  }

  // Apply parsed relations + generate plausible geopolitical tensions so Diplomacy mode is immediately alive!
  for (const rel of rawRelations) {
    const ra = realms.find((r) => r.id === rel.a);
    const rb = realms.find((r) => r.id === rel.b);
    if (ra && rb && ra !== rb) {
      ra.relations[rb.id] = rel.type;
      rb.relations[ra.id] = rel.type === 'vassal' ? 'overlord' : rel.type;
    }
  }
  // Ensure at least one active conflict and one alliance exist for lively diplomacy if none were specified
  let hasWar = realms.some((r) => Object.values(r.relations).includes('war'));
  let hasAlly = realms.some((r) => Object.values(r.relations).includes('ally'));
  for (let i = 0; i < realms.length; i++) {
    for (let j = i + 1; j < realms.length; j++) {
      const a = realms[i];
      const b = realms[j];
      if (a.relations[b.id]) continue;
      const dist = Math.hypot(a.anchor.x - b.anchor.x, a.anchor.y - b.anchor.y);
      let rel = 'neutral';
      if (!hasWar && dist < 0.56) {
        rel = 'war';
        hasWar = true;
      } else if (!hasAlly && dist >= 0.35) {
        rel = 'ally';
        hasAlly = true;
      } else if (dist < 0.42 && rng.chance(0.45)) {
        rel = rng.chance(0.42) ? 'war' : 'rival';
      } else if (rng.chance(0.28)) {
        rel = 'ally';
      } else if (rng.chance(0.24)) {
        rel = 'rival';
      }
      a.relations[b.id] = rel;
      b.relations[a.id] = rel;
    }
  }

  // Ensure every realm has a capital and additional thematic settlements
  const usedCityNames = new Set(settlements.map((s) => s.name.toLowerCase()));
  const bankCities = rng.shuffle(bank.cities);
  let cityCursor = 0;
  const nextCityName = () => {
    while (cityCursor < bankCities.length) {
      const c = bankCities[cityCursor++];
      if (!usedCityNames.has(c.toLowerCase())) {
        usedCityNames.add(c.toLowerCase());
        return c;
      }
    }
    const prefixes = ['High', 'Stone', 'Silver', 'Iron', 'North', 'Red', 'Storm', 'Gold', 'White', 'Oak', 'Shadow', 'Sun'];
    const suffixes = ['hold', 'watch', 'port', 'haven', 'spire', 'vale', 'gate', 'keep', 'ford', 'reach', 'crest', 'mere'];
    for (let k = 0; k < 40; k++) {
      const cand = `${rng.pick(prefixes)}${rng.pick(suffixes)}`;
      if (!usedCityNames.has(cand.toLowerCase())) {
        usedCityNames.add(cand.toLowerCase());
        return cand;
      }
    }
    return `Settlement ${settlements.length + 1}`;
  };

  for (const r of realms) {
    const owned = settlements.filter((s) => s.realmId === r.id);
    let cap = owned.find((s) => s.kind === 'capital');
    if (!cap) {
      if (owned.length) {
        owned[0].kind = 'capital';
        cap = owned[0];
      } else {
        cap = {
          id: `loc_${settlements.length + 1}`,
          name: nextCityName(),
          kind: 'capital',
          realmId: r.id,
          anchor: { ...r.anchor },
          coastal: r.coastalPreference,
          mountain: r.mountainPreference,
          population: rng.int(52000, 150000),
          description: `Capital seat of ${r.name}.`,
        };
        settlements.push(cap);
      }
    }
    // Add 2-3 secondary towns/fortresses/ports per realm so the world feels genuinely inhabited
    const extras = Math.max(0, rng.int(2, 3) - Math.max(0, owned.length - 1));
    for (let e = 0; e < extras; e++) {
      const kind = e === 0 && r.coastalPreference ? 'port'
        : e === 1 ? 'fortress'
          : rng.pick(['town', 'city', 'port', 'village', 'sanctuary', 'ruin']);
      settlements.push({
        id: `loc_${settlements.length + 1}`,
        name: nextCityName(),
        kind,
        realmId: r.id,
        anchor: {
          x: clamp(r.anchor.x + rng.range(-0.17, 0.17), 0.1, 0.9),
          y: clamp(r.anchor.y + rng.range(-0.17, 0.17), 0.1, 0.9),
        },
        coastal: kind === 'port',
        mountain: kind === 'fortress' || kind === 'sanctuary',
        population: kind === 'city' ? rng.int(22000, 62000)
          : kind === 'port' ? rng.int(14000, 48000)
            : kind === 'fortress' ? rng.int(5000, 16000)
              : kind === 'ruin' ? rng.int(0, 900)
                : rng.int(3500, 18000),
        description: `${kind[0].toUpperCase() + kind.slice(1)} within ${r.name}.`,
      });
    }
  }

  // Ensure named seas & ranges for cartographic labels
  if (waterNames.length === 0) {
    waterNames.push(
      { name: bank.seas[0], kind: 'sea', anchor: archetype === 'inland_sea' ? { x: 0.5, y: 0.5 } : { x: 0.14, y: 0.82 } },
      { name: bank.seas[1], kind: 'sea', anchor: { x: 0.85, y: 0.16 } },
    );
  }
  const hasMountainLabel = terrainFeatures.some((f) => (f.kind === 'mountain_range' || f.kind === 'volcano') && f.name);
  if (!hasMountainLabel) {
    const existingUnnamed = terrainFeatures.find((f) => f.kind === 'mountain_range' || f.kind === 'volcano');
    if (existingUnnamed) {
      existingUnnamed.name = bank.ranges[0];
    } else {
      terrainFeatures.push({
        kind: climate.volcanism > 0.45 ? 'volcano' : 'mountain_range',
        name: bank.ranges[0],
        anchor: { x: rng.range(0.32, 0.68), y: rng.range(0.28, 0.68) },
        radius: 0.22,
        strength: 0.72,
      });
    }
  }
  if (!terrainFeatures.some((f) => f.kind === 'forest' && f.name)) {
    terrainFeatures.push({
      kind: 'forest',
      name: bank.forests[0],
      anchor: { x: rng.range(0.25, 0.75), y: rng.range(0.28, 0.72) },
      radius: 0.2,
      strength: 0.65,
    });
  }

  const title = deriveTitle(text, realms, archetype, rng);
  const subtitle = `${realms.length} Realms · ${archetype.replace(/_/g, ' ')} · ${era}`;

  return {
    title,
    subtitle,
    seed,
    sourceText: text,
    archetype,
    suggestedStyle,
    era,
    climate,
    terrainFeatures,
    realms,
    settlements,
    explicitRoutes,
    waterNames,
  };
}

/**
 * Optional LLM Architect (OpenRouter / OpenAI-compatible).
 * Expands a short prompt into a richly detailed structured blueprint and merges it cleanly
 * with deterministic defaults so failures always gracefully fall back to the local parser.
 */
export async function enhanceBlueprintWithLLM(text, { apiKey, model = 'openai/gpt-4o-mini', endpoint = 'https://openrouter.ai/api/v1/chat/completions', seed } = {}) {
  const base = parseTextToBlueprint(text, { seed });
  if (!apiKey) return base;

  const systemPrompt = `You are a master fantasy & historical cartographer. Convert the user's world description into strict JSON matching this shape:
{
  "title": "World Title",
  "archetype": "continental|twin_continents|archipelago|inland_sea|fjordland|peninsula|pangaea|volcanic_rim|mountain_basin|river_delta",
  "suggestedStyle": "skyrim|parchment|political|warroom|celestial|orbital",
  "era": "ancient|medieval|renaissance|industrial|modern|scifi|xianxia",
  "climate": {"temperatureBias": -0.6..0.6, "moistureBias": -0.5..0.5, "ruggedness": 0.5..1.35, "volcanism": 0..1, "weather": "clear|clouds|snow|storm|mist|embers|sandstorm", "timeOfDay": 6..23},
  "terrainFeatures": [{"kind":"mountain_range|volcano|sea|bay|forest|desert|fjord|river","name":"Name","anchor":{"x":0.1..0.9,"y":0.1..0.9},"radius":0.15..0.3,"strength":0.6..1.0}],
  "waterNames": [{"name":"Sea Name","kind":"sea|bay","anchor":{"x":0.1..0.9,"y":0.1..0.9}}],
  "realms": [{"id":"r1","name":"Realm Name","government":"Empire|Kingdom|Republic|Sect|Confederacy|Sultanate|Merchant League","anchor":{"x":0.15..0.85,"y":0.15..0.85},"power":3..10,"lore":"1 sentence","coastalPreference":true,"mountainPreference":false,"relations":{"r2":"war|ally|rival|neutral"}}],
  "settlements": [{"id":"s1","name":"City Name","kind":"capital|city|fortress|port|town|village|ruin|sanctuary|pass","realmId":"r1","anchor":{"x":0.15..0.85,"y":0.15..0.85},"coastal":false,"mountain":false,"population":25000,"description":"1 sentence"}],
  "explicitRoutes": [{"fromName":"City A","toName":"City B","kind":"road|sea|pass"}]
}
Create 4-7 distinct realms, 14-22 settlements with capitals, rich geographic features, and realistic diplomatic rivalries. Output JSON only.`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed.realms) || !parsed.realms.length) return base;

    const realms = parsed.realms.slice(0, 10).map((r, i) => ({
      id: r.id || `realm_${i + 1}`,
      name: r.name || `Realm ${i + 1}`,
      government: r.government || 'Realm',
      color: HERALDIC_PALETTE[i % HERALDIC_PALETTE.length],
      anchor: {
        x: clamp(Number(r.anchor?.x) || base.realms[i % base.realms.length].anchor.x, 0.12, 0.88),
        y: clamp(Number(r.anchor?.y) || base.realms[i % base.realms.length].anchor.y, 0.12, 0.88),
      },
      power: clamp(Number(r.power) || 6, 1, 10),
      lore: String(r.lore || ''),
      relations: r.relations && typeof r.relations === 'object' ? r.relations : {},
      coastalPreference: !!r.coastalPreference,
      mountainPreference: !!r.mountainPreference,
    }));

    const settlements = (Array.isArray(parsed.settlements) ? parsed.settlements : []).slice(0, 32).map((s, i) => ({
      id: s.id || `loc_${i + 1}`,
      name: s.name || `Place ${i + 1}`,
      kind: s.kind || 'town',
      realmId: realms.some((r) => r.id === s.realmId) ? s.realmId : realms[i % realms.length].id,
      anchor: s.anchor ? { x: clamp(Number(s.anchor.x) || 0.5, 0.08, 0.92), y: clamp(Number(s.anchor.y) || 0.5, 0.08, 0.92) } : null,
      coastal: !!s.coastal || s.kind === 'port',
      mountain: !!s.mountain || s.kind === 'fortress',
      population: Math.max(200, Number(s.population) || 12000),
      description: String(s.description || ''),
    }));

    return {
      ...base,
      title: parsed.title || base.title,
      archetype: parsed.archetype || base.archetype,
      suggestedStyle: parsed.suggestedStyle || base.suggestedStyle,
      era: parsed.era || base.era,
      climate: { ...base.climate, ...(parsed.climate || {}) },
      terrainFeatures: Array.isArray(parsed.terrainFeatures) && parsed.terrainFeatures.length ? parsed.terrainFeatures : base.terrainFeatures,
      waterNames: Array.isArray(parsed.waterNames) && parsed.waterNames.length ? parsed.waterNames : base.waterNames,
      realms,
      settlements: settlements.length ? settlements : base.settlements,
      explicitRoutes: Array.isArray(parsed.explicitRoutes) ? parsed.explicitRoutes : base.explicitRoutes,
      llmEnhanced: true,
    };
  } catch {
    return base;
  }
}
