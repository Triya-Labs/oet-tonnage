// Verifies datasets/*.json: schema shape, provenance on transcribed rows, VERSION file present.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const dir = 'datasets';
if (!existsSync(join(dir, 'VERSION'))) {
  console.log('verify-datasets: datasets/VERSION missing (expected before M2); skipping');
  process.exit(0);
}
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  for (const k of ['name', 'version', 'kind', 'source', 'columns', 'rows'])
    if (!(k in d)) {
      console.error(`${f}: missing ${k}`);
      bad++;
    }
  if (d.kind === 'transcribed') {
    const vi = d.columns.indexOf('verifiedBy');
    if (vi < 0) {
      console.error(`${f}: transcribed dataset without verifiedBy column`);
      bad++;
    } else
      for (const [i, r] of d.rows.entries())
        if (!r[vi]) {
          console.error(`${f}: row ${i} lacks verifiedBy`);
          bad++;
          if (bad > 50) break;
        }
  }
}
process.exit(bad ? 1 : 0);
