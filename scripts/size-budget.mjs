// Fails if apps/web/dist initial assets exceed the budget (docs/PRD.md §23: 2 MB gzipped incl. datasets).
// Also fails if the retired UI font (Inter, ADR-0101) is still referenced by the shipped UI assets.
// The total is printed twice: as built, and with the faces of the two other styles added (ADR-0100), which
// M8 items 9b and 10 will ship. Their sizes are the woff2 sizes recorded in ADR-0100 (woff2 does not gzip further).
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
const dist = 'apps/web/dist';
const BUDGET = 2 * 1024 * 1024;
const PROJECTED_FONTS = [
  { style: 'instrument', faces: 'Geist + Geist Mono Variable, Latin', kb: 52 },
  { style: 'workshop', faces: 'Archivo + Source Serif 4 + JetBrains Mono Variable, Latin', kb: 181 },
];
if (!existsSync(dist)) {
  console.log('size-budget: no dist yet, skipping');
  process.exit(0);
}
let total = 0;
const inter = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    const s = statSync(p);
    if (s.isDirectory()) {
      walk(p);
      continue;
    }
    if (/\.(js|css|html|json|woff2)$/.test(f) && !/lazy|chunk-ds/.test(f))
      total += gzipSync(readFileSync(p)).length;
    // The PDF report font (Inter subset, `pdf/fonts`) is replaced by M8 R8, not by the UI font change.
    if (/^inter[-.]/i.test(f) && f.endsWith('.woff2')) inter.push(p);
    else if (
      /\.(css|html)$/.test(f) &&
      /Inter Variable|fontsource-variable\/inter/.test(readFileSync(p, 'utf8'))
    )
      inter.push(p);
  }
};
walk(dist);
const projected = PROJECTED_FONTS.reduce((n, x) => n + x.kb * 1024, 0);
console.log(`size-budget: ${(total / 1024).toFixed(0)} kB gz of ${(BUDGET / 1024).toFixed(0)} kB`);
console.log(
  `size-budget: ${((total + projected) / 1024).toFixed(0)} kB gz with projected faces ` +
    PROJECTED_FONTS.map((x) => `${x.style} +${x.kb} kB (${x.faces})`).join(', '),
);
let failed = total + projected > BUDGET;
if (failed) console.log('size-budget: over budget once the projected faces are added');
if (inter.length > 0) {
  console.log(`size-budget: Inter is retired (ADR-0101) but still shipped: ${inter.join(', ')}`);
  failed = true;
}
process.exit(failed ? 1 : 0);
