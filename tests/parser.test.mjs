import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';
import { MissingMapSpecError } from '../src/core/spec.js';
import { generateWorldFromText } from '../src/engine/map-engine.js';

// 1. Strict Zero-Invention: incomplete prompt MUST fail validation and report exact missing mandatory fields
const vague = parseTextToBlueprint('A map with a river');
assert.equal(vague.validation.valid, false, 'Vague prompt must fail mandatory spec validation');
const missingFields = vague.validation.missing.map((m) => m.field);
assert.ok(missingFields.includes('landform'), 'Missing landform must be asked');
assert.ok(missingFields.includes('climateId'), 'Missing climateId must be asked');
assert.ok(missingFields.includes('style'), 'Missing style must be asked');
assert.ok(missingFields.includes('scope'), 'Missing scope must be asked');
assert.equal(vague.realms.length, 0, 'Must NEVER fabricate factions for vague prompt');
assert.equal(vague.settlements.length, 0, 'Must NEVER fabricate settlements for vague prompt');

assert.throws(
  () => generateWorldFromText('A map with a river'),
  MissingMapSpecError,
  'generateWorldFromText must throw MissingMapSpecError when mandatory info is absent'
);

// 2. Political scope with 0 explicit realms MUST ask for explicit territories instead of fabricating them
const noRealmsPolitical = parseTextToBlueprint('A temperate continent in skyrim style.', {
  landform: 'continent',
  climateId: 'temperate',
  style: 'skyrim',
  scope: 'political',
});
assert.equal(noRealmsPolitical.validation.valid, false);
assert.ok(noRealmsPolitical.validation.missing.some((m) => m.field === 'realms'));

// 3. Explicit Physical-Only map succeeds cleanly with ZERO realms and ZERO borders
const physicalBp = parseTextToBlueprint(
  'Pure physical terrain only, no factions. A temperate continent with the Ironback Mountains in the north.',
  { style: 'skyrim' }
);
assert.equal(physicalBp.validation.valid, true, 'Physical-only map with landform/climate/style/scope must validate');
assert.equal(physicalBp.scope, 'physical');
assert.equal(physicalBp.realms.length, 0, 'Physical-only map must have 0 realms');

// 4. Full political prompt extracts ONLY explicitly stated realms, relations, settlements & routes (deterministically!)
const prompt = `Title: Northern Marches of Vaelor
A frozen Nordic fjordland of snow-capped mountains and deep pine valleys in skyrim style.
In the west lies the Iron Crown of Vaelor with its fortress capital Coldspire, locked in war against the Sunlit Republic of Aurelia in the south across the Ashen Sea.
In the east the Ashborn Clans hold the mountain citadel of Highwatch along the Dragonspine Peaks.
Trade roads connect Coldspire through Whisperwood Pass to Highwatch.`;

const bp1 = parseTextToBlueprint(prompt);
const bp2 = parseTextToBlueprint(prompt);

assert.equal(bp1.validation.valid, true, `Expected valid blueprint, missing: ${JSON.stringify(bp1.validation.missing)}`);
assert.equal(bp1.seed, bp2.seed, 'Same text must hash to identical seed');
assert.deepEqual(bp1.realms.map((r) => r.name), bp2.realms.map((r) => r.name));
assert.equal(bp1.realms.length, 3, `Expected EXACTLY 3 explicitly named realms, got: ${bp1.realms.map((r) => r.name)}`);

const vaelor = bp1.realms.find((r) => /Vaelor/i.test(r.name));
const aurelia = bp1.realms.find((r) => /Aurelia/i.test(r.name));
const ashborn = bp1.realms.find((r) => /Ashborn/i.test(r.name));
assert.equal(vaelor.relations[aurelia.id], 'war', 'Explicit war preserved');
assert.equal(vaelor.relations[ashborn.id], undefined, 'Unmentioned relation MUST NOT be fabricated');
assert.ok(vaelor.anchor.x < 0.4, 'Western realm anchors in the west');

const cityNames = bp1.settlements.map((s) => s.name);
assert.ok(cityNames.some((n) => /Coldspire/i.test(n)));
assert.ok(cityNames.some((n) => /Highwatch/i.test(n)));
assert.ok(bp1.waterNames.some((w) => /Ashen Sea/i.test(w.name)));
assert.ok(bp1.explicitRoutes.length >= 1, 'Explicit route extracted');

// 5. Authentic Chinese Cultivation detection (karst_peaks + misty_highland + xianxia)
const xianxia = parseTextToBlueprint(
  'A Chinese cultivation continent of misty karst peaks and bamboo valleys. Pure physical terrain only, no factions.'
);
assert.equal(xianxia.validation.valid, true);
assert.equal(xianxia.landform, 'karst_peaks');
assert.equal(xianxia.climateId, 'misty_highland');
assert.equal(xianxia.style, 'xianxia');
assert.equal(xianxia.realms.length, 0);

// 6. Phase 3: Lowercase "a busy empire with many cities" honors explicit urban density & lowland relief WITHOUT fabricating rivals!
const busyEmpire = parseTextToBlueprint('A busy empire with many cities', {
  landform: 'continent',
  climateId: 'temperate',
  style: 'skyrim',
});
assert.equal(busyEmpire.validation.valid, true, `Busy empire should validate cleanly: ${JSON.stringify(busyEmpire.validation.missing)}`);
assert.equal(busyEmpire.scope, 'political');
assert.equal(busyEmpire.realms.length, 1, 'Must create ONLY the 1 explicitly requested empire (never invent rival factions)');
assert.equal(busyEmpire.urbanDensity, 'busy', 'Must detect busy urban density from "busy ... many cities"');
assert.equal(busyEmpire.reliefProfile, 'lowland', 'Must default to habitable lowland plains/valleys rather than wall-to-wall mountains');
assert.equal(busyEmpire.connectSettlements, true, 'Busy empire auto-connects its trade highway network');

// 7. Exact numeric city count ("16 cities") + fertile plains landform detection
const numbered = parseTextToBlueprint('Title: Solaria\nA sprawling temperate kingdom across fertile plains with 16 cities in skyrim style.');
assert.equal(numbered.validation.valid, true);
assert.equal(numbered.landform, 'plains_heartland');
assert.equal(numbered.realms.length, 1);
assert.equal(numbered.realms[0].name, 'Solaria');
assert.equal(numbered.requestedCityCount, 16);
assert.equal(numbered.reliefProfile, 'lowland');

console.log('PASS parser.test.mjs');
