// M3.8 package export/import (PRD §18, KERNEL §18, ADR-0031): the app's calls into the kernel's package API.
// Expected values come from the kernel itself (the UI never computes a weight); what is tested here is the
// wiring: file names, what lands where, the choices offered, and that a round trip changes nothing.
import {
  evaluateProject,
  migrate,
  readPackage,
  readZip,
  utf8,
  writeZip,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { beforeAll, describe, expect, it } from 'vitest';
import drumCase from '../../../../reference-cases/drum-horizontal-cs/case.json';
import { loadEnvironment, type LoadedEnvironment } from '../datasets/environment';
import { createEquipment, createProject } from '../store/defaults';
import {
  buildPackageFile,
  importIntoProject,
  openAsProject,
  packageFileName,
  previewImport,
  type ImportPreview,
} from './actions';

let env: LoadedEnvironment['env'];
let drum: ProjectDoc;
const sender = { name: 'A. Estimator', company: 'EPC Ltd' };
const NOW = Date.parse('2026-12-01T10:00:00Z');

beforeAll(async () => {
  env = (await loadEnvironment()).env;
  const m = migrate(drumCase);
  if (!m.ok) throw new Error(m.error.message);
  drum = m.doc;
});

const ids = (prefix: string) => {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${prefix}${(++n).toString(16).padStart(12 - prefix.length, '0')}`;
};

async function exportDrum(
  doc: ProjectDoc = drum,
  extra: Partial<Parameters<typeof buildPackageFile>[1]> = {},
) {
  const r = await buildPackageFile(
    doc,
    { kind: 'project', stripCost: false, sender, now: NOW, appVersion: '0.0.1', ...extra },
    env,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r;
}

async function preview(bytes: Uint8Array, current: ProjectDoc | null, local: string[] = []) {
  const p = await previewImport(bytes, 'x.tonnage.zip', { env, current, localProjectIds: new Set(local) });
  if (!p.ok) throw new Error(p.message);
  return p.preview;
}

describe('packageFileName', () => {
  it('names a project package after the project, with the stable extension (PRD §18)', () => {
    expect(packageFileName({ name: 'Hydrocracker revamp' }, 'project', [])).toBe(
      'Hydrocracker revamp.tonnage.zip',
    );
  });
  it('adds the tag of a one-equipment package and the count of a larger one', () => {
    expect(packageFileName({ name: 'HCU' }, 'equipment', ['V-101'])).toBe('HCU V-101.tonnage.zip');
    expect(packageFileName({ name: 'HCU' }, 'equipment', ['V-101', 'V-102', 'E-201'])).toBe(
      'HCU 3 equipment.tonnage.zip',
    );
  });
  it('replaces characters no file system accepts and never returns an empty name', () => {
    expect(packageFileName({ name: 'A/B: "rev" <1>?' }, 'project', [])).toBe('A-B- -rev- -1--.tonnage.zip');
    expect(packageFileName({ name: '  ' }, 'project', [])).toBe('project.tonnage.zip');
  });
});

describe('export', () => {
  it('writes a readable package whose manifest names the sender, the app version and the cost choice', async () => {
    const r = await exportDrum(drum, { stripCost: true });
    expect(r.fileName).toBe('Reference case drum-horizontal-cs.tonnage.zip');
    const read = readPackage(r.bytes);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.package.manifest).toMatchObject({
      kind: 'project',
      sender,
      appVersion: '0.0.1',
      exportedAt: '2026-12-01T10:00:00.000Z',
      stripped: { cost: true },
    });
    expect(read.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('exports only the chosen equipment in an equipment package', async () => {
    const eq = drum.equipment[0]!;
    const r = await exportDrum(drum, { kind: 'equipment', equipmentIds: [eq.id] });
    expect(r.fileName).toBe(`Reference case drum-horizontal-cs ${eq.tag}.tonnage.zip`);
    const read = readPackage(r.bytes);
    expect(read.ok && read.package.manifest.kind).toBe('equipment');
    expect(read.ok && read.package.project.equipment.map((e) => e.id)).toEqual([eq.id]);
  });
});

describe('import', () => {
  it('refuses bytes that are not a package with a reason', async () => {
    const p = await previewImport(new Uint8Array([1, 2, 3]), 'notes.txt', {
      env,
      current: null,
      localProjectIds: new Set(),
    });
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.message).toBe('this is not a Tonnage project file.');
  });

  it('previews what the package holds and which equipment the open project already has', async () => {
    const { bytes } = await exportDrum();
    const p = await preview(bytes, drum, [drum.id]);
    expect(p.manifest.sender).toEqual(sender);
    expect(p.project.equipment.map((e) => e.tag)).toEqual(drum.equipment.map((e) => e.tag));
    expect(p.collisions).toEqual(drum.equipment.map((e) => e.id));
    expect(p.localCopy).toBe(true);
    expect(p.tampered).toBe(false);
    const fresh = await preview(bytes, null);
    expect(fresh.collisions).toEqual([]);
    expect(fresh.localCopy).toBe(false);
  });

  it('flags a package changed after export', async () => {
    const { bytes } = await exportDrum();
    const zip = readZip(bytes);
    if (!zip.ok) throw new Error(zip.message);
    const project = JSON.parse(new TextDecoder().decode(zip.files['project.json'])) as ProjectDoc;
    project.name = 'Edited after export';
    const p = await preview(writeZip({ ...zip.files, 'project.json': utf8(JSON.stringify(project)) }), null);
    expect(p.tampered).toBe(true);
    expect(p.diagnostics.some((d) => d.code === 'package.hash-mismatch')).toBe(true);
  });

  it('round trip: open as a new project → same weights, and re-export → same content hash (PRD §3 integrity)', async () => {
    const first = await exportDrum();
    const p = await preview(first.bytes, null);
    const opened = openAsProject(p);
    expect(opened).toEqual(p.project);
    expect(opened.id).toBe(drum.id);
    const a = evaluateProject(drum, env).totals;
    const b = evaluateProject(opened, env).totals;
    expect(b).toEqual(a);
    const second = await exportDrum(opened);
    expect(second.manifest.contentHash).toBe(first.manifest.contentHash);
  });

  it('round trip of a project made in this session (keys in edit order) keeps the content hash', async () => {
    let n = 0;
    const newId = () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
    const fresh = createProject({ newId, now: '2026-12-01T10:00:00.000Z', name: 'Fresh' });
    const eq = { ...createEquipment({ newId, subCategoryId: fresh.subCategories[0]!.id, tag: 'V-1' }) };
    const doc: ProjectDoc = { ...fresh, equipment: [{ ...eq, service: 'Late field' }] };
    const first = await exportDrum(doc);
    const opened = openAsProject(await preview(first.bytes, null));
    const second = await exportDrum(opened);
    expect(second.manifest.contentHash).toBe(first.manifest.contentHash);
  });

  it('opens a copy beside an existing local project: new project id, equipment ids kept (diff relies on them)', async () => {
    const { bytes } = await exportDrum();
    const p = await preview(bytes, null, [drum.id]);
    const copy = openAsProject(p, { newProjectId: ids('c')(), name: 'Drum (from vendor)' });
    expect(copy.id).not.toBe(drum.id);
    expect(copy.name).toBe('Drum (from vendor)');
    expect(copy.equipment.map((e) => e.id)).toEqual(drum.equipment.map((e) => e.id));
  });

  it('adds equipment to the open project: merge keeps ids, copy mints new ones', async () => {
    const eq = drum.equipment[0]!;
    const { bytes } = await exportDrum(drum, { kind: 'equipment', equipmentIds: [eq.id] });
    const p: ImportPreview = await preview(bytes, drum);
    const merged = importIntoProject(drum, p, { mode: 'merge', now: NOW, newId: ids('d') });
    expect(merged.merged).toEqual([eq.id]);
    expect(merged.project.equipment).toHaveLength(drum.equipment.length);
    expect(merged.project.updatedAt).toBe('2026-12-01T10:00:00.000Z');
    const copied = importIntoProject(drum, p, { mode: 'copy', now: NOW, newId: ids('e') });
    expect(copied.copied).toEqual([{ from: eq.id, to: '0190a1b2-0000-7000-8000-e00000000001' }]);
    expect(copied.project.equipment).toHaveLength(drum.equipment.length + 1);
  });
});
