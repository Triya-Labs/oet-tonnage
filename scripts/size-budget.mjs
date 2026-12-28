// Performance budget, size half (docs/PRD.md §23, M8 P, ADR-0109). Reads the production build in apps/web/dist.
//
// The budgeted number is the first visit: every file the service worker precaches (the whole app, every dataset,
// the report generator and its fonts, and all four styles' faces) plus the worker itself, gzipped. That is what
// a browser downloads before Tonnage works offline, so it is the honest reading of "initial load under 2 MB
// gzipped including datasets". The critical path (index.html, its scripts, preloads and stylesheets, and the
// default Drafting faces) is printed as well, as are the groups loaded later.
//
// Lazy-load checks (each fails the script):
//   - no dataset, built-in part, report generator (jsPDF, the workbook writer) or part editor code in the
//     critical path (from the chunks' source maps);
//   - every vendored dataset and built-in part is its own `chunk-ds-*` chunk;
//   - no dataset chunk over 64 kB gz and all of them under 256 kB gz: past either, datasets must be split per
//     equipment family (ADR-0109) instead of loading after the shell paints;
//   - the retired UI font (Inter, ADR-0101) is not shipped.
// Fonts per style and the report generator on demand are checked at run time by e2e/perf.spec.ts.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = 'apps/web/dist';
const KB = 1024;
const BUDGET = 2 * 1024 * KB;
const DATASET_CHUNK_MAX = 64 * KB;
const DATASETS_MAX = 256 * KB;

if (!existsSync(dist)) {
  console.log('size-budget: no dist yet, skipping');
  process.exit(0);
}

const failures = [];
const fail = (msg) => failures.push(msg);
const gz = (rel) => gzipSync(readFileSync(join(dist, rel))).length;
const kb = (n) => `${(n / KB).toFixed(0)} kB`;

// First visit: the precache manifest of the generated worker, plus the worker and its runtime.
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
const precached = [...new Set([...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]))];
const workbox = readdirSync(dist).filter((f) => /^workbox-.*\.js$/.test(f));
const firstVisit = [...precached, 'sw.js', ...workbox];
const missing = firstVisit.filter((f) => !existsSync(join(dist, f)));
if (missing.length) fail(`precached files missing from dist: ${missing.join(', ')}`);
const size = new Map(firstVisit.filter((f) => !missing.includes(f)).map((f) => [f, gz(f)]));
const sum = (files) => files.reduce((n, f) => n + (size.get(f) ?? 0), 0);

// Critical path: what index.html loads before the shell paints, and the default (Drafting) faces.
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const linked = [...html.matchAll(/(?:src|href)="\/([^"]+)"/g)].map((m) => m[1]);
const critical = [...new Set(['index.html', ...linked])].filter((f) => size.has(f));
const STYLE_FACES = {
  drafting: /^assets\/ibm-plex-/,
  instrument: /^assets\/geist-/,
  workshop: /^assets\/(archivo|source-serif-4|jetbrains-mono)-/,
  professional: /^assets\/atkinson-hyperlegible-/,
};
const faces = Object.fromEntries(
  Object.entries(STYLE_FACES).map(([style, re]) => [style, firstVisit.filter((f) => re.test(f))]),
);
for (const [style, files] of Object.entries(faces))
  if (files.length === 0) fail(`no ${style} faces in the precache`);
const criticalWithFaces = [...critical, ...faces.drafting];

const datasets = firstVisit.filter((f) => /^assets\/chunk-ds-/.test(f));
const reports = firstVisit.filter((f) => /^assets\/(generate-|Plex(Sans|Mono)-)/.test(f));
const grouped = new Set([...criticalWithFaces, ...Object.values(faces).flat(), ...datasets, ...reports]);
const rest = firstVisit.filter((f) => !grouped.has(f));

// Source-map check of the critical-path scripts: none of the lazy code may be pulled into them.
const LAZY_SOURCES = [
  [/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?jspdf/, 'jsPDF'],
  [/src\/reports\/(pdf|xlsx)\//, 'the report generator'],
  [/src\/parts\/PartEditor/, 'the part editor'],
  [/(^|\/)datasets\/(parts\/)?[^/]+\.json$/, 'a dataset or built-in part'],
];
for (const f of critical.filter((x) => x.endsWith('.js'))) {
  const map = join(dist, `${f}.map`);
  if (!existsSync(map)) {
    // Only the tiny bundler runtime and theme-init.js ship without a map; anything larger must have one.
    if (size.get(f) > 4 * KB) fail(`${f}: no source map, cannot check what it contains`);
    continue;
  }
  const { sources } = JSON.parse(readFileSync(map, 'utf8'));
  for (const [re, what] of LAZY_SOURCES) {
    const hit = sources.find((s) => re.test(s));
    if (hit) fail(`${f} is on the critical path but contains ${what} (${hit})`);
  }
}

// Every dataset and built-in part is its own lazy chunk, and none is large enough to need per-family loading.
const jsonIn = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).length : 0);
const expectedDatasetChunks = jsonIn('datasets') + jsonIn('datasets/parts');
if (datasets.length < expectedDatasetChunks)
  fail(`${datasets.length} dataset chunks for ${expectedDatasetChunks} dataset and part files`);
for (const f of datasets)
  if (size.get(f) > DATASET_CHUNK_MAX)
    fail(`${f} is ${kb(size.get(f))} gz (> ${kb(DATASET_CHUNK_MAX)}): load datasets per family (ADR-0109)`);
if (sum(datasets) > DATASETS_MAX)
  fail(`datasets total ${kb(sum(datasets))} gz (> ${kb(DATASETS_MAX)}): load datasets per family (ADR-0109)`);

// Inter is retired (ADR-0101); the PDF report font is Plex since M8 R8.
const inter = [];
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/^inter[-.]/i.test(e.name) && /\.(woff2|ttf)$/.test(e.name)) inter.push(p);
    else if (
      /\.(css|html)$/.test(e.name) &&
      /Inter Variable|fontsource-variable\/inter/.test(readFileSync(p, 'utf8'))
    )
      inter.push(p);
  }
};
walk(dist);
if (inter.length) fail(`Inter is retired (ADR-0101) but still shipped: ${inter.join(', ')}`);

const total = sum(firstVisit);
if (total > BUDGET) fail(`first visit ${kb(total)} gz is over the ${kb(BUDGET)} budget`);

const row = (label, files) =>
  console.log(`  ${label.padEnd(44)} ${kb(sum(files)).padStart(8)}  (${files.length} files)`);
console.log(`size-budget: first visit, all four styles precached: ${kb(total)} gz of ${kb(BUDGET)}`);
row('critical path (shell + Drafting faces)', criticalWithFaces);
row('datasets and built-in parts (after paint)', datasets);
row('report generator + PDF fonts (on demand)', reports);
row('Instrument panel faces (when chosen)', faces.instrument);
row('Workshop ticket faces (when chosen)', faces.workshop);
row('Professional faces (when chosen)', faces.professional);
row('other (custom parts, icons, worker)', rest);
if (failures.length) {
  for (const m of failures) console.log(`size-budget: FAIL ${m}`);
  process.exit(1);
}
