// TUMBLEWORKS smoke check.
// Verifies the main game files exist and are non-empty, and reports
// their sizes. Run it from the project root:
//
//   node tools/shots.mjs

import { statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'game/index.html',
  'game/style.css',
  'game/main.js',
  'main.ts',
  'serve.ts',
  'LICENSE',
];

let ok = true;
for (const rel of files) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    console.log(`MISSING  ${rel}`);
    ok = false;
    continue;
  }
  const size = statSync(p).size;
  if (size === 0) {
    console.log(`EMPTY    ${rel}`);
    ok = false;
    continue;
  }
  console.log(`ok       ${rel}  ${size} bytes`);
}

console.log(ok ? 'smoke check passed' : 'smoke check FAILED');
process.exit(ok ? 0 : 1);
