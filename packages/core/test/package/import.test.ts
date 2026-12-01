// Project-scoped import (docs/KERNEL.md §18.4, PRD §18): landing a package, merging equipment as revisions,
// adding copies under new ids, merging scoped data.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  ProjectDocSchema,
  createEvaluationContext,
  importEquipment,
  issueRevision,
  landPackage,
  remapEquipmentIds,
  type DatasetOverride,
  type ProjectDoc,
  type TonnagePackage,
} from '../../src/index';
import { drumBody, project } from '../fixtures/evaluate';
import { PACK } from '../fixtures/parts';
import {
  ATT1,
  E1,
  E2,
  LIB_OVERRIDE,
  LIB_PLATE,
  LIB_SPEC,
  PACK_OVERRIDE,
  PROFILE,
  SENDER_ENV,
  SUBCAT_A,
  SUBCAT_B,
  SUP1,
  e1,
  e2,
  idCounter,
  senderProject,
  uid,
} from '../fixtures/package';

function pkg(patch: Partial<TonnagePackage> = {}): TonnagePackage {
  return {
    manifest: {
      format: 'tonnage-package',
      formatVersion: 1,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: '0.1.0',
      kind: 'project',
      exportedAt: '2026-12-03T10:00:00Z',
      sender: PROFILE,
      datasetVersions: { 'pipe.b36': '1.0.0', 'flange.x': '2.0.0' },
      contents: [],
      stripped: { cost: false },
      contentHash: `sha256-${'0'.repeat(64)}`,
    },
    project: senderProject(),
    parts: [LIB_PLATE],
    packs: [PACK],
    datasetOverrides: { pack: [PACK_OVERRIDE], library: [LIB_OVERRIDE] },
    specs: [LIB_SPEC],
    assets: {},
    reports: {},
    ...patch,
  };
}

const IMPORTED_AT = '2026-12-04T08:00:00Z';

/** Issue `rev` of `id` in `p` with snapshot id `sid`. */
function issueIn(p: ProjectDoc, id: string, sid: string, rev?: string): ProjectDoc {
  const r = issueRevision(createEvaluationContext(p, SENDER_ENV), id, {
    id: sid,
    issuedAt: '2026-12-02T09:30:00Z',
    preparedBy: PROFILE,
    appVersion: '0.1.0',
    rev,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.project;
}

describe('landPackage', () => {
  it('lands library parts and specs as project-scoped copies and returns packs uninstalled', () => {
    const landed = landPackage(pkg());
    expect(landed.diagnostics).toEqual([]);
    expect(landed.project.scoped.parts).toEqual([{ ...LIB_PLATE, scope: 'project' }]);
    expect(landed.project.scoped.specs).toEqual([{ ...LIB_SPEC, scope: 'project' }]);
    expect(landed.packs).toEqual([PACK]);
    expect(ProjectDocSchema.safeParse(landed.project).success).toBe(true);
  });

  it('collapses pack ← library ← project overrides of one row into one project override', () => {
    // pack {odMm 110}, library {wallMm 5}, project {wallMm 6, standard 'X'} on row 6|40 →
    // {odMm 110, wallMm 6, standard 'X'} under the project override's id.
    const mine: DatasetOverride = {
      id: uid('0fa'),
      dataset: 'pipe.b36',
      key: '6|40',
      values: { wallMm: 6, standard: 'X' },
    };
    const other: DatasetOverride = {
      id: uid('0fb'),
      dataset: 'pipe.b36',
      key: '1/2|STD',
      values: { wallMm: 3 },
    };
    const p = senderProject();
    p.scoped.datasetOverrides = [other, mine];
    const landed = landPackage(pkg({ project: p }));
    expect(landed.project.scoped.datasetOverrides).toEqual([
      other,
      { ...mine, values: { odMm: 110, wallMm: 6, standard: 'X' } },
    ]);
  });

  it('without a project override, the library override (top layer) carries the merged values and its id', () => {
    const landed = landPackage(pkg());
    expect(landed.project.scoped.datasetOverrides).toEqual([
      { ...LIB_OVERRIDE, values: { odMm: 110, wallMm: 5 } },
    ]);
  });

  it('keeps the project copy of a part or spec that conflicts with the packaged one', () => {
    const p = senderProject();
    p.scoped.parts = [{ ...LIB_PLATE, scope: 'project', name: 'Edited' }];
    p.scoped.specs = [{ ...LIB_SPEC, scope: 'project', density: 7800 }];
    const landed = landPackage(pkg({ project: p }));
    expect(landed.project.scoped.parts.map((x) => x.name)).toEqual(['Edited']);
    expect(landed.project.scoped.specs.map((x) => x.density)).toEqual([7800]);
    expect(landed.diagnostics.map((d) => d.code)).toEqual(['package.part-conflict', 'package.spec-conflict']);
  });

  it('accepts an identical project copy silently', () => {
    const p = senderProject();
    p.scoped.parts = [{ ...LIB_PLATE, scope: 'project' }];
    expect(landPackage(pkg({ project: p })).diagnostics).toEqual([]);
  });

  it('reports datasets loaded here at another version or not at all', () => {
    const landed = landPackage(pkg(), { datasetVersions: { 'pipe.b36': '1.1.0' } });
    expect(landed.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([
      ['package.dataset-version', 'pipe.b36'],
      ['package.dataset-missing', 'flange.x'],
    ]);
  });

  it('does not modify the package', () => {
    const p = pkg();
    landPackage(p).project.scoped.parts[0]!.name = 'changed';
    expect(p.parts[0]!.name).toBe('Library plate');
    expect(p.project.scoped.parts).toEqual([]);
  });
});

describe('importEquipment', () => {
  /** EPC side: E1 issued at rev A. Vendor side: same project, E1 edited and issued at rev B. */
  function epcAndVendor() {
    const epc = issueIn(senderProject(), E1, uid('5001'), 'A');
    let vendor = structuredClone(epc);
    vendor.equipment[0] = { ...e1({ workingRev: 'B', notes: 'vendor checked' }), id: E1 };
    vendor = issueIn(vendor, E1, uid('5002'), 'B');
    return { epc, vendor };
  }

  it('adds equipment the target lacks with its ids, revisions and sub-category', () => {
    const target = project([], { subCategories: [] });
    const source = issueIn(senderProject(), E1, uid('5001'));
    const r = importEquipment(target, source, { mode: 'merge', importedAt: IMPORTED_AT });
    expect(r.added).toEqual([E1, E2]);
    expect(r.project.equipment.map((e) => e.id)).toEqual([E1, E2]);
    expect(r.project.snapshots.map((s) => s.id)).toEqual([uid('5001')]);
    expect(r.project.subCategories.map((s) => [s.id, s.order])).toEqual([
      [SUBCAT_A, 0],
      [SUBCAT_B, 1],
    ]);
    expect(r.project.updatedAt).toBe(IMPORTED_AT);
    expect(r.project.scoped.packs).toEqual(source.scoped.packs);
    expect(ProjectDocSchema.safeParse(r.project).success).toBe(true);
    // The target is untouched.
    expect(target.equipment).toEqual([]);
  });

  it('merge: same id → working state replaced, the returned revision added ("EPC rev A vs vendor rev B")', () => {
    const { epc, vendor } = epcAndVendor();
    const r = importEquipment(epc, vendor, { mode: 'merge', importedAt: IMPORTED_AT, equipmentIds: [E1] });
    expect(r.merged).toEqual([E1]);
    expect(r.diagnostics).toEqual([]);
    const eq = r.project.equipment.find((e) => e.id === E1)!;
    expect(eq.notes).toBe('vendor checked');
    expect(eq.workingRev).toBe('C');
    expect(r.project.snapshots.map((s) => [s.rev, s.id])).toEqual([
      ['A', uid('5001')],
      ['B', uid('5002')],
    ]);
    // E2 was not selected: unchanged.
    expect(r.project.equipment.find((e) => e.id === E2)).toEqual(epc.equipment.find((e) => e.id === E2));
  });

  it('merge keeps the target’s copy of a snapshot id with different content and keeps both of a duplicated rev', () => {
    const { epc, vendor } = epcAndVendor();
    vendor.snapshots[0] = { ...vendor.snapshots[0]!, contentHash: `sha256-${'1'.repeat(64)}` };
    const twin = issueIn(structuredClone(senderProject()), E1, uid('5009'), 'B');
    vendor.snapshots.push(twin.snapshots[0]!);
    const r = importEquipment(epc, vendor, { mode: 'merge', importedAt: IMPORTED_AT, equipmentIds: [E1] });
    expect(r.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([
      ['package.snapshot-conflict', uid('5001')],
      ['package.rev-duplicate', uid('5009')],
    ]);
    expect(r.project.snapshots.map((s) => s.id)).toEqual([uid('5001'), uid('5002'), uid('5009')]);
    expect(r.project.snapshots[0]).toEqual(epc.snapshots[0]);
  });

  it('copy: same id → added under new ids with references following; revisions stay with the original', () => {
    const { epc, vendor } = epcAndVendor();
    const r = importEquipment(epc, vendor, {
      mode: 'copy',
      importedAt: IMPORTED_AT,
      equipmentIds: [E1],
      newId: idCounter(),
    });
    // Order: the equipment id, then sorted keys: attachments (ATT1) before supports (SUP1).
    expect(r.copied).toEqual([{ from: E1, to: uid('c1') }]);
    const copy = r.project.equipment.at(-1)!;
    expect(copy.id).toBe(uid('c1'));
    expect(copy.attachments[0]!.id).toBe(uid('c2'));
    expect(copy.supports[0]!.id).toBe(uid('c3'));
    expect(copy.subCategoryId).toBe(SUBCAT_A);
    expect(r.project.equipment.map((e) => e.id)).toEqual([E1, E2, uid('c1')]);
    expect(r.project.snapshots.map((s) => s.id)).toEqual([uid('5001')]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['package.copy-revisions-skipped']);
  });

  it('copy without an id factory skips the collision with an error', () => {
    const { epc, vendor } = epcAndVendor();
    const r = importEquipment(epc, vendor, { mode: 'copy', importedAt: IMPORTED_AT, equipmentIds: [E1] });
    expect(r.copied).toEqual([]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['package.copy-needs-ids']);
    expect(r.project.equipment).toEqual(epc.equipment);
  });

  it('reports an id the source lacks', () => {
    const r = importEquipment(senderProject(), senderProject(), {
      mode: 'merge',
      importedAt: IMPORTED_AT,
      equipmentIds: [uid('fff')],
    });
    expect(r.diagnostics.map((d) => d.code)).toEqual(['package.equipment-unknown']);
  });

  it('merges scoped data by identity; the target wins conflicts', () => {
    const target = senderProject();
    const source = senderProject();
    target.scoped.parts = [{ ...LIB_PLATE, scope: 'project' }];
    source.scoped.parts = [
      { ...LIB_PLATE, scope: 'project', name: 'Theirs' },
      { ...LIB_PLATE, id: 'new-part', scope: 'project' },
    ];
    target.scoped.specs = [{ ...LIB_SPEC, scope: 'project' }];
    source.scoped.specs = [{ ...LIB_SPEC, scope: 'project', density: 7800 }];
    const row = (id: string, wallMm: number): DatasetOverride => ({
      id: uid(id),
      dataset: 'pipe.b36',
      key: '6|40',
      values: { wallMm },
    });
    target.scoped.datasetOverrides = [row('0f1', 5)];
    // Same row written as a non-canonical key; different value → conflict, target kept.
    source.scoped.datasetOverrides = [{ ...row('0f2', 6), key: ' 6 | 40 ' }];
    source.scoped.packs = [{ packId: PACK.id, name: PACK.name, version: '2.0.0' }];
    const r = importEquipment(target, source, { mode: 'merge', importedAt: IMPORTED_AT, equipmentIds: [] });
    expect(r.project.scoped.parts.map((p) => [p.id, p.name])).toEqual([
      ['lib-plate', 'Library plate'],
      ['new-part', 'Library plate'],
    ]);
    expect(r.project.scoped.specs).toEqual(target.scoped.specs);
    expect(r.project.scoped.datasetOverrides).toEqual(target.scoped.datasetOverrides);
    expect(r.project.scoped.packs).toEqual(target.scoped.packs);
    expect(r.diagnostics.map((d) => d.code)).toEqual([
      'package.part-conflict',
      'package.spec-conflict',
      'package.override-conflict',
      'package.pack-version',
    ]);
  });

  it('notes when the source project settings differ (rate card aside)', () => {
    const source = senderProject();
    source.settings.rateCard = { currency: 'USD', material: [], fabrication: [], extras: [] };
    const quiet = importEquipment(senderProject(), source, { mode: 'merge', importedAt: IMPORTED_AT });
    expect(quiet.diagnostics).toEqual([]);
    source.settings.testWaterDensity = 1025;
    const noisy = importEquipment(senderProject(), source, { mode: 'merge', importedAt: IMPORTED_AT });
    expect(noisy.diagnostics.map((d) => d.code)).toEqual(['package.settings-differ']);
  });
});

describe('remapEquipmentIds', () => {
  it('replaces every UUID id and every reference to it, and nothing else', () => {
    const body = drumBody();
    if (body.kind === 'vessel') body.elements[0]!.id = uid('e7');
    const eq = e1({
      body,
      supports: [
        { id: SUP1, part: { partId: 'lib-plate', partVersion: '1.0.0', qty: 1, elementId: uid('e7') } },
      ],
    });
    const { equipment, map } = remapEquipmentIds(eq, idCounter('d'));
    // Order: E1, then sorted keys: attachments (ATT1), body.elements (e7), supports (SUP1).
    expect([...map]).toEqual([
      [E1, uid('d1')],
      [ATT1, uid('d2')],
      [uid('e7'), uid('d3')],
      [SUP1, uid('d4')],
    ]);
    expect(equipment.supports[0]!.part.elementId).toBe(uid('d3'));
    expect(equipment.subCategoryId).toBe(SUBCAT_A);
    expect(equipment.supports[0]!.part.partId).toBe('lib-plate');
    expect(eq.id).toBe(E1);
  });

  it('treats any string equal to a replaced id as a reference to it', () => {
    const eq = e2({ attachments: [{ id: uid('a9'), loose: { description: E2, kg: 1, bucket: 'empty' } }] });
    const { equipment } = remapEquipmentIds(eq, idCounter('d'));
    // The description equals the equipment id, so it follows it: a reference is any exact string match.
    expect(equipment.attachments[0]!.loose!.description).toBe(equipment.id);
  });
});
