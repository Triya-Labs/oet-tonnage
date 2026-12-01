// Fails if apps/web/dist initial assets exceed the budget (docs/PRD.md §23: 2 MB gzipped incl. datasets).
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
const dist = 'apps/web/dist';
const BUDGET = 2 * 1024 * 1024;
if (!existsSync(dist)) {
  console.log('size-budget: no dist yet, skipping');
  process.exit(0);
}
let total = 0;
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.(js|css|html|json|woff2)$/.test(f) && !/lazy|chunk-ds/.test(f))
      total += gzipSync(readFileSync(p)).length;
  }
};
walk(dist);
console.log(`size-budget: ${(total / 1024).toFixed(0)} kB gz of ${(BUDGET / 1024).toFixed(0)} kB`);
process.exit(total > BUDGET ? 1 : 0);
