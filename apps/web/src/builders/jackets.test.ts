// Jackets table model (ADR-0086): the new-row defaults, cell write-back (a cleared optional cell removes the field),
// the kernel's lines and diagnostics by row, and when the panel shows.
import type { Diagnostic, Equipment, EvaluatedLine, VesselJacket } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { jacketColumns, jacketDiagnostics, jacketLines, newJacket, showsJackets } from './jackets';

const J: VesselJacket = {
  id: 'j1',
  kind: 'conventional',
  bottomHead: true,
  top: 2400,
  gap: 50,
  thickness: 8,
};
const columns = jacketColumns({ unitSystem: 'metric', lines: new Map(), kernel: new Map() });
const col = (id: string) => columns.find((c) => c.id === id)!;

describe('jackets table', () => {
  it('a new jacket covers the bottom head when it is dished, else starts at the datum; top at 80 % of the top TL', () => {
    // 0.8 × 3000 = 2400
    expect(newJacket('a', { dishedBottom: true, topTangentMm: 3000 })).toEqual({
      id: 'a',
      kind: 'conventional',
      bottomHead: true,
      top: 2400,
      gap: 50,
      thickness: 8,
    });
    expect(newJacket('b', { dishedBottom: false, topTangentMm: 5000 })).toMatchObject({
      bottom: 0,
      top: 4000,
    });
  });

  it('writes cells back; a cleared optional cell removes the field', () => {
    expect(col('thickness').set!(J, null)).not.toHaveProperty('thickness');
    expect(col('kgPerM2').set!(J, 30)).toMatchObject({ kgPerM2: 30 });
    expect(col('fluidDensity').set!(J, 980)).toMatchObject({ fluidDensity: 980 });
    expect(col('bottomHead').set!(J, false)).not.toHaveProperty('bottomHead');
    expect(col('testFill').get(J)).toBe('full');
    expect(col('testFill').set!(J, 'none')).toMatchObject({ testFill: 'none' });
    expect(col('testFill').set!({ ...J, testFill: 'none' }, 'full')).not.toHaveProperty('testFill');
    expect(col('kind').set!(J, 'dimple')).toMatchObject({ kind: 'dimple' });
    expect(col('label').set!(J, '  Lower zone ')).toMatchObject({ label: 'Lower zone' });
  });

  it('flags cells the kind does not use', () => {
    expect(col('kgPerM2').validate!(30, J, [J])).toBe('Not used by this jacket kind.');
    expect(col('thickness').validate!(8, { ...J, kind: 'limpet' }, [J])).toBe(
      'Not used by this jacket kind.',
    );
    // dimple: the jacket sheet thickness (ADR-0097)
    expect(col('thickness').validate!(2, { ...J, kind: 'dimple' }, [J])).toBeUndefined();
    expect(col('bottom').validate!(100, J, [J])).toBe('Not used by this jacket kind.');
    expect(col('gap').validate!(50, J, [J])).toBeUndefined();
  });

  it('collects the kernel lines and diagnostics by jacket', () => {
    const line = (id: string, kg: number) => ({ id, sourceId: 'j1', finishedKg: kg }) as EvaluatedLine;
    const m = jacketLines([
      line('j1:jacket', 1352),
      line('j1:jacket:fluid', 2100),
      line('j1:jacket:test-water:shop', 2200),
      line('j1:jacket:test-water:site', 2200),
      { id: 'e1:element', sourceId: 'e1', finishedKg: 5 } as EvaluatedLine,
    ]);
    expect(m.get('j1')?.steel?.finishedKg).toBe(1352);
    expect(m.get('j1')?.fluid?.finishedKg).toBe(2100);
    expect(m.get('j1')?.test?.id).toBe('j1:jacket:test-water:shop');
    expect(m.has('e1')).toBe(false);
    const d: Diagnostic = {
      severity: 'error',
      code: 'jacket.band-invalid',
      message: 'x',
      path: 'body.jackets.0.top',
    };
    expect(jacketDiagnostics([d], [J]).get('j1')?.get('top')).toBe('x');
  });

  it('shows the panel for a reactor or a vessel with a jacket', () => {
    const vessel = (type: Equipment['type'], jackets?: VesselJacket[]) =>
      ({
        type,
        body: { kind: 'vessel', orientation: 'vertical', elements: [], ...(jackets ? { jackets } : {}) },
      }) as unknown as Equipment;
    expect(showsJackets(vessel('reactor'))).toBe(true);
    expect(showsJackets(vessel('vessel-vertical'))).toBe(false);
    expect(showsJackets(vessel('vessel-vertical', [J]))).toBe(true);
  });
});
