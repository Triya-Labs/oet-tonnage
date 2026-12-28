// Outer tube limit (docs/KERNEL.md §6, ADR-0055): OTL = shell ID − diametral clearance from
// preset.otl-clearance by rear head. Synthetic preset rows mirror the vendored FIXED / U-TUBE rule
// (600, 16, 24); the SPLIT-RING row is a synthetic test value, not a catalogue value. Hand-derived values in
// the comments.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  exchangerOtl,
  otlClearanceMm,
  type Element,
  type ExchangerBody,
} from '../../src/index';
import { uid } from '../fixtures/evaluate';

const OTL = {
  name: 'preset.otl-clearance',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'idBreakMm', 'clearanceSmallMm', 'clearanceLargeMm'],
  rows: [
    ['FIXED', 600, 16, 24],
    ['U-TUBE', 600, 16, 24],
    ['PULL-THROUGH', 1000, 100, null],
  ],
};
const INDEX = buildDatasetIndex([OTL]).index;

const shell = (patch: Partial<Element> = {}): Element => ({
  id: uid('e1'),
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 6000,
  ...patch,
});

function body(letters: string, elements: Element[] = [shell()]): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements,
    tema: { front: letters[0]!, shell: letters[1]!, rear: letters[2]! },
    tubes: {
      od: 19.05,
      wall: 2.11,
      wallBasis: 'mm',
      length: 6000,
      pitch: 25.4,
      layoutDeg: 30,
      passes: 2,
      uTube: letters[2] === 'U',
    },
    tubesheets: [],
    baffles: { type: 'single', thickness: 6 },
  };
}

describe('otlClearanceMm', () => {
  it('small clearance up to and including the break, large above', () => {
    const row = { idBreakMm: 600, clearanceSmallMm: 16, clearanceLargeMm: 24 };
    expect(otlClearanceMm(row, 400)).toBe(16);
    expect(otlClearanceMm(row, 600)).toBe(16);
    expect(otlClearanceMm(row, 600.5)).toBe(24);
    expect(otlClearanceMm(row, 1500)).toBe(24);
  });
});

describe('exchangerOtl', () => {
  it('BEM, shell ID 600: 600 − 16 = 584 mm', () => {
    const r = exchangerOtl(createDatasetResolver(INDEX), body('BEM', [shell({ diameter: 600 })]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ otlMm: 584, clearanceMm: 16, shellIdMm: 600, key: 'FIXED' });
    expect(r.value.note).toBe('OTL = 600 − 16 = 584 mm (shell ID ≤ 600)');
    expect(r.value.provenance).toEqual({
      source: 'preset.otl-clearance',
      datasetVersion: '0.1.0',
      rowId: 'FIXED',
      layer: 'builtin',
    });
  });

  it('BEU, shell ID 1000: 1000 − 24 = 976 mm, row recorded as used', () => {
    const ds = createDatasetResolver(INDEX);
    const r = exchangerOtl(ds, body('BEU'));
    expect(r.ok && r.value.otlMm).toBe(976);
    expect(r.ok && r.value.note).toBe('OTL = 1000 − 24 = 976 mm (shell ID > 600)');
    expect(Object.keys(ds.used())).toEqual(['preset.otl-clearance|U-TUBE']);
  });

  it('uses the first shell, ID from an OD basis, after channels and covers', () => {
    // OD 1020 × 10 → ID 1020 − 2 × 10 = 1000 → OTL 976. The 1200 kettle shell after it is not used.
    const els: Element[] = [
      { id: uid('e7'), type: 'head-flat', diameterBasis: 'ID', diameter: 800, thickness: 30 },
      { id: uid('e8'), type: 'spool', diameterBasis: 'ID', diameter: 800, thickness: 10, length: 400 },
      shell({ diameterBasis: 'OD', diameter: 1020 }),
      shell({ id: uid('e9'), diameter: 1200 }),
    ];
    const r = exchangerOtl(createDatasetResolver(INDEX), body('AKU', els));
    expect(r.ok && r.value.shellIdMm).toBe(1000);
    expect(r.ok && r.value.otlMm).toBe(976);
  });

  it('a rear head without a row is the resolver diagnostic on body.tema.rear', () => {
    const r = exchangerOtl(createDatasetResolver(INDEX), body('AES'));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.diagnostic).toMatchObject({
      severity: 'error',
      code: 'dataset.row-missing',
      path: 'body.tema.rear',
    });
    expect(r.diagnostic.message).toBe(
      'The gap between the shell and the tubes is not known for a rear head S. Enter the number of tubes.',
    );
  });

  it('a project override row supplies the split-ring rule', () => {
    // Synthetic row: ID ≤ 1200 → 80, else 100. Shell ID 1000 → 1000 − 80 = 920.
    const ds = createDatasetResolver(INDEX, [
      {
        layer: 'project',
        overrides: [
          {
            id: uid('d1'),
            dataset: 'preset.otl-clearance',
            key: 'SPLIT-RING',
            values: { idBreakMm: 1200, clearanceSmallMm: 80, clearanceLargeMm: 100 },
          },
        ],
      },
    ]);
    const r = exchangerOtl(ds, body('AES'));
    expect(r.ok && r.value.otlMm).toBe(920);
    expect(r.ok && r.value.provenance.layer).toBe('project');
  });

  it('a row missing a number is dataset.value-missing', () => {
    const r = exchangerOtl(createDatasetResolver(INDEX), body('AET'));
    expect(!r.ok && r.diagnostic).toMatchObject({ code: 'dataset.value-missing', path: 'body.tema.rear' });
  });

  it('no shell, an unknown rear letter, no dataset, a clearance that leaves no OTL', () => {
    const ds = createDatasetResolver(INDEX);
    expect(exchangerOtl(ds, body('BEU', [])) as unknown).toMatchObject({
      ok: false,
      diagnostic: { code: 'exchanger.shell-missing', path: 'body.elements' },
    });
    expect(exchangerOtl(ds, body('BEQ')) as unknown).toMatchObject({
      ok: false,
      diagnostic: { code: 'tema.letter-unknown', path: 'body.tema.rear' },
    });
    expect(
      exchangerOtl(createDatasetResolver(buildDatasetIndex([]).index), body('BEU')) as unknown,
    ).toMatchObject({
      ok: false,
      diagnostic: { code: 'dataset.not-loaded' },
    });
    // ID 12 − 16 = −4.
    expect(exchangerOtl(ds, body('BEM', [shell({ diameter: 12 })])) as unknown).toMatchObject({
      ok: false,
      diagnostic: { code: 'exchanger.otl-invalid' },
    });
  });

  it('with the vendored oet-datasets row: BEM 600 → 584, AEL 1000 → 976', () => {
    const file = fileURLToPath(new URL('../../../../datasets/preset.otl-clearance.json', import.meta.url));
    const ds = createDatasetResolver(buildDatasetIndex([JSON.parse(readFileSync(file, 'utf8'))]).index);
    const a = exchangerOtl(ds, body('BEM', [shell({ diameter: 600 })]));
    const b = exchangerOtl(ds, body('AEL'));
    expect(a.ok && a.value.otlMm).toBe(584);
    expect(b.ok && b.value.otlMm).toBe(976);
  });

  it('a split-ring head uses the estimated gap and says so: AES 800 → 740, 1000 → 940, 1200 → 1090', () => {
    const file = fileURLToPath(new URL('../../../../datasets/preset.otl-clearance.json', import.meta.url));
    const ds = createDatasetResolver(buildDatasetIndex([JSON.parse(readFileSync(file, 'utf8'))]).index);
    const at = (diameter: number) => {
      const r = exchangerOtl(ds, body('AES', [shell({ diameter })]));
      return r.ok ? r.value : undefined;
    };
    // 60 mm up to ID 1000, 110 mm above.
    expect(at(800)?.otlMm).toBe(740);
    expect(at(1000)?.otlMm).toBe(940);
    expect(at(1200)?.otlMm).toBe(1090);
    expect(at(800)?.note).toBe('OTL = 800 − 60 = 740 mm (shell ID ≤ 1000), gap estimated');
    // A pull-through head has no figure: the number of tubes is asked for.
    expect(exchangerOtl(ds, body('AET', [shell({ diameter: 800 })]))).toMatchObject({ ok: false });
  });
});
