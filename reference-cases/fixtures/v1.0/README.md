# Files made with release 1.0

Written by the kernel and the app code of release 1.0 (commit c00bb34) from two reference cases, and never regenerated:
they show that what a user of release 1.0 has on disk still opens with the same weights
(`packages/core/test/package/release-1.0.test.ts`, `apps/web/src/settings/MyData.test.tsx`).

- `project.tonnage.zip`: a reactor with three parts of its own and a drum with a lifting lug, a plate grade and a flange
  weight from the user's library, a part and a table of a company standard, and one issued revision.
- `my-library.json`: what "Export library" saved. `company-standard.json`: the file that was read as a standard pack.
- `weights.json`: the weights release 1.0 worked out for them.

All parts, grades and the standard are made up for this test.

Made in a checkout of that commit, from `packages/core`, with `tsx`:

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as core from './src/index';
import { loadDatasetsDir, DEFAULT_DATASETS_DIR } from './bin/env';
import { buildLibraryFile } from '../../apps/web/src/library/model';

const out = process.argv[2]!;
mkdirSync(out, { recursive: true });
const get = (n: string): any => { const r: any = core.migrate(JSON.parse(readFileSync(`../../reference-cases/${n}/case.json`, 'utf8'))); if (!r.ok) throw new Error(r.error.message); return structuredClone(r.doc); };
const reactor = get('reactor-internals');
const drum = get('drum-horizontal-cs');

const lug: any = { id: 'acme.lug', name: 'ACME lifting lug', version: '1.0.0', scope: 'library',
  inputs: [{ name: 'W', unit: 'mm', default: 200 }, { name: 't', unit: 'mm', default: 25 }],
  tables: [{ name: 'lug_plate', keyInput: 'W', mode: 'step', rows: [{ key: 0, values: { t: 25 } }, { key: 300, values: { t: 32 } }] }],
  primitives: [{ id: 'plate', kind: 'plate-rect', params: { w: 'W', h: '1.5*W', t: 't' }, qty: 1 }],
  category: 'welded-external', tags: ['lug'] };
const grade: any = { id: 'acme.plate', name: 'ACME plate', familyId: 'cs', form: 'plate', density: 7900, aliases: [], scope: 'library' };
const override: any = { id: '01937a00-0000-7000-8000-0000000002b1', dataset: 'flange.texasflange', key: '6|150|WN', values: { massKg: 12.5 }, note: 'vendor drawing' };
const pack: any = { id: 'acme-standard', name: 'ACME standard', version: '1.0.0', attribution: 'Made for this test, no real company standard.', license: 'MIT',
  parts: [{ id: 'acme.bracket', name: 'ACME bracket', version: '1.0.0', scope: 'library', inputs: [{ name: 'kg', unit: 'kg', default: 4 }], primitives: [{ id: 'mass', kind: 'fixed', params: { kg: 'kg' }, qty: 1 }], category: 'welded-external', tags: [] }],
  tables: [{ name: 'ring_dims', keyInput: 'D', mode: 'step', rows: [{ key: 0, values: { w: 75, t: 14, n_beams: 3, h_beam: 180, t_beam: 12 } }] }] };

const e2 = structuredClone(drum.equipment[0]);
e2.subCategoryId = reactor.equipment[0].subCategoryId;
e2.formDefaultsOverride = { ...(e2.formDefaultsOverride ?? {}), plate: 'acme.plate' };
e2.attachments = [
  { id: '0190a1b2-0000-7000-8000-0000000004a1', part: { partId: 'acme.lug', partVersion: '1.0.0', qty: 2, inputValues: { W: 320 } } },
  { id: '0190a1b2-0000-7000-8000-0000000004a2', part: { partId: 'acme.bracket', partVersion: '1.0.0', qty: 3 } },
];
let project: any = { ...reactor, name: 'Made with release 1.0', equipment: [reactor.equipment[0], e2],
  scoped: { parts: [...reactor.scoped.parts, ...drum.scoped.parts], specs: [...reactor.scoped.specs, ...drum.scoped.specs], datasetOverrides: [], packs: [{ packId: pack.id, name: pack.name, version: pack.version }] } };
const { index } = loadDatasetsDir(DEFAULT_DATASETS_DIR) as any;
const env: any = { datasets: index, parts: { library: [lug] }, packs: [pack], datasetOverrides: { library: [override] } };
const cat = (core as any).materialCatalogFromDataset(index).catalog;
env.materials = { ...cat, library: [grade] };
const issued = core.issueRevision(core.createEvaluationContext(project, env), e2.id, { id: '0190a1b2-0000-7000-8000-0000000005a1', rev: 'A', issuedAt: '2026-12-20T10:00:00+05:30', preparedBy: { name: 'A. Estimator' }, appVersion: '1.0.0', reason: 'Issued for bid' } as any);
if (!issued.ok) throw new Error(JSON.stringify(issued.diagnostics));
project = issued.project;
const res: any = core.evaluateProject(project, env);
const w = core.exportPackage(project, env, { kind: 'project', exportedAt: '2026-12-20T10:00:00+05:30', appVersion: '1.0.0', sender: { name: 'A. Estimator' } });
if (!w.ok) throw new Error(JSON.stringify(w.diagnostics));
writeFileSync(`${out}/project.tonnage.zip`, w.bytes);
writeFileSync(`${out}/my-library.json`, JSON.stringify(buildLibraryFile({ parts: [lug], specs: [grade], overrides: [override] }, '2026-12-20T10:00:00.000Z', '1.0.0'), null, 2) + '\n');
writeFileSync(`${out}/company-standard.json`, JSON.stringify(pack, null, 2) + '\n');
const list = res.equipment.map((x: any) => ({ ...x.result, tag: x.resolved?.tag ?? project.equipment.find((q: any) => q.id === x.result.equipmentId)?.tag }));
const weights = Object.fromEntries(list.map((r: any) => [r.tag ?? project.equipment.find((x: any) => x.id === r.equipmentId).tag, { weights: r.weights ?? r.buckets, lines: Object.fromEntries((r.lines ?? []).map((l: any) => [l.id, l.finishedKg])) }]));
writeFileSync(`${out}/weights.json`, JSON.stringify({ equipment: weights, issued: issued.snapshot.result.weights }, null, 2) + '\n');
```
