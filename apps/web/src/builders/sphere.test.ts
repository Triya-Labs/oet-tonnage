// Sphere columns panel (ADR-0083): the field edits on `VesselBody.sphere`, the seed for a sphere without columns,
// and the lines and diagnostics the panel reads from the kernel.
import type { Diagnostic, Equipment, EvaluatedLine, SphereSupports } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  defaultSphereSupports,
  hasSpherePanel,
  setSphereField,
  sphereDiagnostics,
  sphereLines,
} from './sphere';
import { defaultSphereQuickStart, sphereQuickStartEquipment } from './sphereQuickstart';

let n = 0;
const ctx = {
  newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
};
const S: SphereSupports = {
  equatorHeight: 8540,
  columns: { sectionId: 'ISHB 450', count: 8 },
  bracing: { sectionId: 'ISA 100X100X10' },
};

describe('setSphereField', () => {
  it('sets required fields and ignores a blank or missing value for them', () => {
    expect(setSphereField(S, 'equatorHeight', 9000).equatorHeight).toBe(9000);
    expect(setSphereField(S, 'equatorHeight', undefined)).toBe(S);
    expect(setSphereField(S, 'columns.count', 10).columns.count).toBe(10);
    expect(setSphereField(S, 'columns.sectionId', ' ISHB 400 ').columns.sectionId).toBe('ISHB 400');
    expect(setSphereField(S, 'columns.sectionId', ' ')).toBe(S);
  });

  it('sets and clears optional lengths', () => {
    const a = setSphereField(S, 'columns.length', 9200);
    expect(a.columns).toEqual({ sectionId: 'ISHB 450', count: 8, length: 9200 });
    expect(setSphereField(a, 'columns.length', undefined).columns).toEqual(S.columns);
    const b = setSphereField(S, 'bracing.height', 5000);
    expect(b.bracing).toEqual({ sectionId: 'ISA 100X100X10', height: 5000 });
    expect(setSphereField(b, 'bracing.height', undefined).bracing).toEqual(S.bracing);
    expect(setSphereField(S, 'bracing.bays', 4).bracing?.bays).toBe(4);
  });

  it('a blank bracing section removes the bracing; a new section adds it; sizes need bracing', () => {
    const none = setSphereField(S, 'bracing.sectionId', '');
    expect(none.bracing).toBeUndefined();
    expect('bracing' in none).toBe(false);
    expect(setSphereField(none, 'bracing.length', 7000)).toBe(none);
    expect(setSphereField(none, 'bracing.sectionId', 'ISA 90X90X8').bracing).toEqual({
      sectionId: 'ISA 90X90X8',
    });
  });
});

describe('panel helpers', () => {
  const sphere = sphereQuickStartEquipment(defaultSphereQuickStart('TK-1'), ctx);
  const bare: Equipment =
    sphere.body.kind === 'vessel'
      ? { ...sphere, body: { kind: 'vessel', orientation: 'vertical', elements: sphere.body.elements } }
      : sphere;

  it('seeds a sphere without columns from the kernel defaults (OD 12 080 → 8 columns, equator 8540)', () => {
    expect(defaultSphereSupports(bare)).toEqual(S);
    const shell: Equipment = {
      ...bare,
      body: { kind: 'vessel', orientation: 'vertical', elements: [] },
    };
    expect(defaultSphereSupports(shell)).toBeUndefined();
  });

  it('shows the panel for a vessel with a sphere shell or sphere columns, not for other bodies', () => {
    expect(hasSpherePanel(sphere)).toBe(true);
    expect(hasSpherePanel(bare)).toBe(true);
    expect(hasSpherePanel({ ...bare, body: { kind: 'vessel', orientation: 'vertical', elements: [] } })).toBe(
      false,
    );
    expect(hasSpherePanel({ ...bare, body: { kind: 'custom', lump: {} } })).toBe(false);
  });

  it('reads the kernel lines by id and the sphere diagnostics', () => {
    const line = (id: string) => ({ id, finishedKg: 1 }) as unknown as EvaluatedLine;
    const r = sphereLines('E', [line('E:sphere:columns'), line('E:other'), line('E:sphere:bracing')]);
    expect(r.columns?.id).toBe('E:sphere:columns');
    expect(r.bracing?.id).toBe('E:sphere:bracing');
    expect(sphereLines('E', [])).toEqual({});
    const d = (code: string, path?: string) =>
      ({ severity: 'warning', code, message: code, path }) as Diagnostic;
    expect(
      sphereDiagnostics([
        d('sphere.equator-low'),
        d('geometry.dataset-missing', 'body.sphere.columns'),
        d('x.y'),
      ]).map((x) => x.code),
    ).toEqual(['sphere.equator-low', 'geometry.dataset-missing']);
  });
});
