import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const suites = [
  'parser.test.mjs',
  'terrain.test.mjs',
  'relief.test.mjs',
  'geopolitics.test.mjs',
  'allsim-adapter.test.mjs',
  'sdk.test.mjs',
  'structure.test.mjs',
  'corridors.test.mjs',
  'game-maps.test.mjs',
];

for (const file of suites) {
  execFileSync(process.execPath, [path.join(dir, file)], { stdio: 'inherit' });
}

console.log(`\nAll ${suites.length} ATLAS test suites passed.`);
