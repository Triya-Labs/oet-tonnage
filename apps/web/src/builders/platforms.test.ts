// Platforms tab model (ADR-0034): cells, the ladder object, computed weight and diagnostics.
import type { PlatformItem } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import { newPlatform, platformColumns, platformDiagnostics } from './platforms';

const gratings = ['BAR GRATING 1 X 1/8 IN 19-W-4', 'BAR GRATING 1 X 3/16 IN 19-W-4'];
const p: PlatformItem = { id: 'p1', elevation: 8000, spanDeg: 180, width: 900, presetId: gratings[0]! };

function cols(lines = new Map<string, { kg: number; labels: string[] }>()) {
  const c = platformColumns({ unitSystem: 'metric', gratings, lines, kernel: new Map() });
  return (id: string) => c.find((x) => x.id === id) as Column<PlatformItem>;
}

describe('platform rows', () => {
  it('a new platform copies the last one at the same elevation, else uses defaults', () => {
    expect(newPlatform('n', [p], gratings)).toEqual({ ...p, id: 'n' });
    expect(newPlatform('n', [], gratings)).toEqual({
      id: 'n',
      elevation: 0,
      spanDeg: 360,
      width: 900,
      presetId: gratings[0],
    });
  });
});

describe('platform columns', () => {
  it('span accepts plain degrees and rejects 0 and more than 360', () => {
    const s = cols()('spanDeg');
    expect(parseCell(s, '90°', p)).toEqual({ ok: true, value: 90 });
    expect(validateCell(s, p, [])).toBeUndefined();
    expect(validateCell(s, { ...p, spanDeg: 0 }, [])).toBe('Span must be more than 0 and at most 360°.');
    expect(validateCell(s, { ...p, spanDeg: 361 }, [])).toBe('Span must be more than 0 and at most 360°.');
  });

  it('optional cells drop their key; handrail empty shows the preset, 0 is a value', () => {
    const h = cols()('handrailKgPerM');
    expect(formatCell(h, p)).toBe('preset');
    const zero = h.set!(p, 0);
    expect(zero).toMatchObject({ handrailKgPerM: 0 });
    expect(formatCell(h, zero)).toBe('0.00');
    expect(h.set!(zero, null)).not.toHaveProperty('handrailKgPerM');
    expect(cols()('clearance').set!({ ...p, clearance: 80 }, null)).not.toHaveProperty('clearance');
  });

  it('the ladder exists only while a height is entered', () => {
    const height = cols()('ladderHeight');
    const withLadder = height.set!(p, 6000);
    expect(withLadder.ladder).toEqual({ kgPerM: 0, height: 6000 });
    // Rate 0 weighs nothing: flagged until entered.
    expect(validateCell(cols()('ladderRate'), withLadder, [])).toBe(
      'Enter the ladder weight per length; 0 weighs nothing.',
    );
    const rated = cols()('ladderRate').set!(withLadder, 12.5);
    expect(validateCell(cols()('ladderRate'), rated, [])).toBeUndefined();
    const caged = cols()('cageRate').set!(rated, 8);
    expect(caged.ladder).toEqual({ kgPerM: 12.5, height: 6000, cageKgPerM: 8 });
    expect(cols()('cageRate').set!(caged, null).ladder).toEqual({ kgPerM: 12.5, height: 6000 });
    // Height cleared removes the whole ladder; a rate on a ladder-less row is refused.
    expect(height.set!(caged, null)).not.toHaveProperty('ladder');
    expect(cols()('ladderRate').set!(p, 5)).toBe(p);
    expect(validateCell(cols()('cageRate'), { ...p }, [])).toBeUndefined();
  });

  it('grating is required and typed text matches the preset keys', () => {
    const g = cols()('presetId');
    expect(parseCell(g, 'bar grating 1 x 3/16 in 19-w-4', p)).toEqual({ ok: true, value: gratings[1] });
    expect(validateCell(g, { ...p, presetId: '' }, [])).toBe('Required');
  });

  it('weight sums the platform and clip lines; clips are shown, not edited', () => {
    const lines = new Map([['p1', { kg: 850.25, labels: ['Platform EL 8000, 180° × 900 mm'] }]]);
    const c = cols(lines);
    expect(c('weight').get(p)).toBe(850.25);
    expect(c('weight').basis!(p)).toBe('Platform EL 8000, 180° × 900 mm');
    const clips = { partId: 'builtin.clip', partVersion: '1.0.0', qty: 8 };
    expect(formatCell(c('clips'), { ...p, clips })).toBe('8 × builtin.clip');
    expect(formatCell(c('clips'), p)).toBe('none');
  });

  it('kernel diagnostics land on the platform and column', () => {
    const d = platformDiagnostics(
      [
        {
          severity: 'error',
          code: 'dataset.row-missing',
          message: 'no grating',
          path: 'platforms.0.presetId',
        },
        { severity: 'warning', code: 'platform.shell-missing', message: 'no shell', path: 'platforms.0' },
      ],
      [p],
    );
    expect(d.get('p1')?.get('presetId')).toBe('no grating');
    expect(d.get('p1')?.get('elevation')).toBe('no shell');
  });
});
