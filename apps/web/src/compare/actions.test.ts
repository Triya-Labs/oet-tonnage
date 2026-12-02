// Compare actions (PRD §18, ADR-0094): two packages, or a project against a package, through the kernel's
// `diffPackages`. The numbers are the kernel's (its diff tests derive them); here: reading the sources, the
// scope, the rows the dialog shows and the failure paths.
import { exportPackage, type EvaluationEnvironment, type ProjectDoc } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { ENV, fixtureProject } from '../reports/__fixtures__/project';
import { comparePackages, equipmentRows, statusCounts, type PackageSource } from './actions';

const SENDER = { name: 'A. Estimator' };

function source(
  name: string,
  project: ProjectDoc,
  extra: Partial<Parameters<typeof exportPackage>[2]> = {},
  env: EvaluationEnvironment = ENV,
): PackageSource {
  const r = exportPackage(project, env, {
    kind: 'project',
    exportedAt: '2026-12-02T09:00:00Z',
    appVersion: '0.0.1',
    sender: SENDER,
    ...extra,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return { name, bytes: r.bytes };
}

/** The fixture with 2300 kg of loose empty-weight added to V-101 (the vendor's addition). */
function vendorProject(): ProjectDoc {
  const doc = fixtureProject();
  doc.equipment[0]!.attachments.push({
    id: '0190a1b2-0000-7000-8000-000000000f09',
    loose: { description: 'Vendor internals', kg: 2300, bucket: 'empty' },
  });
  return doc;
}

describe('comparePackages', () => {
  it('diffs a project package against a returned one equipment by equipment', () => {
    const r = comparePackages(source('EPC', fixtureProject()), source('Vendor', vendorProject()), {
      env: ENV,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.names).toEqual({ a: 'EPC', b: 'Vendor' });
    // V-101: loose empty weight +2300 kg modelled (+10 % allowance, the default matrix), V-102 unchanged.
    expect(statusCounts(r.compare.diff)).toEqual({ added: 0, removed: 0, changed: 1, unchanged: 1 });
    expect(r.compare.diff.totals.empty.delta.modelled).toBeCloseTo(2300, 9);
    const rows = equipmentRows(r.compare, false);
    expect(rows.map((x) => [x.tag, x.status, x.qty])).toEqual([['V-101', 'changed', '1']]);
    // The loose weight is in the empty bucket (and every bucket above it), not in fabrication.
    expect(rows[0]!.fabricationKg).toBe(0);
    expect(rows[0]!.operatingKg).toBeCloseTo(2530, 9); // 2300 + 230 allowance
    expect(r.tampered).toEqual({ a: false, b: false });
  });

  it('lists unchanged equipment when asked, in the kernel order', () => {
    const r = comparePackages(source('EPC', fixtureProject()), source('Vendor', vendorProject()), {
      env: ENV,
    });
    if (!r.ok) throw new Error(r.message);
    expect(equipmentRows(r.compare, true).map((x) => [x.tag, x.status])).toEqual([
      ['V-101', 'changed'],
      ['V-102', 'unchanged'],
    ]);
  });

  it('reports a qty change as `3 → 2` and a cost delta only when both sides carry a rate card', () => {
    const b = fixtureProject();
    b.equipment[1]!.qty = 3;
    const r = comparePackages(source('A', fixtureProject()), source('B', b), { env: ENV });
    if (!r.ok) throw new Error(r.message);
    const rows = equipmentRows(r.compare, false);
    expect(rows.map((x) => [x.tag, x.qty])).toEqual([['V-102', '2 → 3']]);
    expect(rows[0]!.costDelta).toBeUndefined();
    expect(r.compare.diff.cost).toBeUndefined();
  });

  it('compares only the equipment an equipment package carries unless told to compare all', () => {
    const v = vendorProject();
    const e1 = v.equipment[0]!.id;
    const equipmentPkg = source('Returned', v, { kind: 'equipment', equipmentIds: [e1] });
    const auto = comparePackages(source('EPC', fixtureProject()), equipmentPkg, { env: ENV });
    if (!auto.ok) throw new Error(auto.message);
    expect(auto.compare.scope.outOfScope).toEqual([fixtureProject().equipment[1]!.id]);
    expect(equipmentRows(auto.compare, true).map((x) => x.tag)).toEqual(['V-101']);
    const all = comparePackages(source('EPC', fixtureProject()), equipmentPkg, { env: ENV, scope: 'all' });
    if (!all.ok) throw new Error(all.message);
    expect(equipmentRows(all.compare, true).map((x) => [x.tag, x.status])).toEqual([
      ['V-101', 'changed'],
      ['V-102', 'removed'],
    ]);
  });

  it('says which side is not a package', () => {
    const bad = { name: 'x', bytes: new Uint8Array([1, 2, 3]) };
    const a = comparePackages(bad, source('B', fixtureProject()), { env: ENV });
    expect(a).toMatchObject({ ok: false, side: 'a', code: 'package.not-a-zip' });
    const b = comparePackages(source('A', fixtureProject()), bad, { env: ENV });
    expect(b).toMatchObject({ ok: false, side: 'b' });
  });
});
