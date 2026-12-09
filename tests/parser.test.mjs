import assert from 'node:assert/strict';
import { parseTextToBlueprint } from '../src/core/parser.js';

const prompt = `A shattered northern empire of frozen fjords and pine valleys.
In the west lies the Iron Crown of Vaelor with its fortress capital Coldspire, locked in war against the Sunlit Republic of Aurelia in the south across the Ashen Sea.
A vast volcanic ridge splits the east where the Ashborn Clans hold the mountain citadel of Highwatch.
Trade roads connect the port of Saltmere through Whisperwood Pass to Highwatch.`;

const bp1 = parseTextToBlueprint(prompt);
const bp2 = parseTextToBlueprint(prompt);

// 1. Strict determinism for identical text
assert.equal(bp1.seed, bp2.seed, 'Same text must hash to identical seed');
assert.deepEqual(bp1.realms.map((r) => r.name), bp2.realms.map((r) => r.name), 'Deterministic realm extraction');

// 2. Named realms, diplomacy, water & settlements extracted faithfully
const realmNames = bp1.realms.map((r) => r.name);
assert.ok(realmNames.some((n) => /Vaelor/i.test(n)), `Expected Vaelor realm, got: ${realmNames}`);
assert.ok(realmNames.some((n) => /Aurelia/i.test(n)), `Expected Aurelia realm, got: ${realmNames}`);
assert.ok(realmNames.some((n) => /Ashborn/i.test(n)), `Expected Ashborn realm, got: ${realmNames}`);

const vaelor = bp1.realms.find((r) => /Vaelor/i.test(r.name));
const aurelia = bp1.realms.find((r) => /Aurelia/i.test(r.name));
assert.equal(vaelor.relations[aurelia.id], 'war', 'Vaelor and Aurelia should be at war');
assert.ok(vaelor.anchor.x < 0.4, 'Western realm should anchor in the west');

const cityNames = bp1.settlements.map((s) => s.name);
assert.ok(cityNames.some((n) => /Coldspire/i.test(n)), `Expected Coldspire, got: ${cityNames}`);
assert.ok(cityNames.some((n) => /Highwatch/i.test(n)), `Expected Highwatch, got: ${cityNames}`);
assert.ok(cityNames.some((n) => /Saltmere/i.test(n)), `Expected Saltmere, got: ${cityNames}`);
assert.ok(bp1.waterNames.some((w) => /Ashen Sea/i.test(w.name)), 'Expected Ashen Sea');
assert.ok(bp1.explicitRoutes.length >= 1, 'Expected explicit trade route extracted');

// 3. Genre / Style inference
const xianxia = parseTextToBlueprint('Jade mountain sects of the Celestial Mist, bamboo valleys and cultivation dynasties.');
assert.equal(xianxia.suggestedStyle, 'celestial');

const noir = parseTextToBlueprint('A sprawling 1920s industrial archipelago of fog-shrouded harbors and rival rail syndicates.');
assert.equal(noir.suggestedStyle, 'orbital');
assert.equal(noir.archetype, 'archipelago');

console.log('PASS parser.test.mjs');
