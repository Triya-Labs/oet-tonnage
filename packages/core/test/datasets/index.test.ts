// Loading dataset files into an index (docs/DATASETS.md §1, §3): file shape, units, key uniqueness, and
// provenance presence. Bad files and rows become Diagnostics; nothing throws.
import { describe, expect, it } from 'vitest';
import { buildDatasetIndex, datasetVersions, indexDataset, parseDatasetFile } from '../../src/index';
import { ALL, FLANGE, PIPE, TUBE, clone } from './fixtures';

const codes = (ds: { code: string }[]): string[] => ds.map((d) => d.code);

describe('parseDatasetFile', () => {
  it('accepts the oet-datasets file format', () => {
    const r = parseDatasetFile(PIPE);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.name).toBe('pipe.b36');
      expect(r.file.columns).toHaveLength(8);
      expect(r.file.rows).toHaveLength(4);
    }
  });

  it.each([
    ['not an object', 42, ''],
    ['missing name', { ...clone(PIPE), name: undefined }, 'name'],
    ['bad name', { ...clone(PIPE), name: 'Pipe B36' }, 'name'],
    ['bad version', { ...clone(PIPE), version: 'v1' }, 'version'],
    ['bad kind', { ...clone(PIPE), kind: 'guessed' }, 'kind'],
    ['empty columns', { ...clone(PIPE), columns: [] }, 'columns'],
    ['duplicate columns', { ...clone(PIPE), columns: ['nps', 'nps'] }, 'columns'],
    ['rows not arrays', { ...clone(PIPE), rows: [{ nps: '6' }] }, 'rows.0'],
    ['object cell', { ...clone(PIPE), rows: [['6', '40', 'B36.10M', { v: 1 }, 10, '', '', '']] }, 'rows.0.3'],
  ])('rejects %s with dataset.invalid at %j', (_label, input, path) => {
    const r = parseDatasetFile(input);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostic.code).toBe('dataset.invalid');
      expect(r.diagnostic.severity).toBe('error');
      expect(r.diagnostic.path ?? '').toBe(path);
    }
  });
});

describe('indexDataset', () => {
  it('indexes rows by canonical natural key and splits off provenance columns', () => {
    const r = indexDataset(PIPE);
    expect(r.diagnostics).toEqual([]);
    const ds = r.dataset!;
    expect(ds.name).toBe('pipe.b36');
    expect(ds.group).toBe('pipe');
    expect(ds.version).toBe('1.0.0');
    expect([...ds.rows.keys()]).toEqual(['6|40', '1-1/4|80', '1/2|STD', '1/2|10S']);
    expect(ds.rows.get('1-1/4|80')).toEqual({
      key: '1-1/4|80',
      index: 1,
      values: { nps: '1-1/4', schedule: '80', standard: 'B36.10M', odMm: 40, wallMm: 5 },
      meta: { srcValue: 'synthetic', verifiedBy: 'script:test', verifiedOn: '2026-12-01' },
    });
  });

  it('indexes every fixture file without diagnostics except the unverified flange row', () => {
    for (const f of ALL) {
      const r = indexDataset(f);
      expect(r.dataset?.name).toBe(f.name);
      if (f === FLANGE) {
        expect(r.diagnostics).toEqual([
          {
            severity: 'warning',
            code: 'dataset.unverified-row',
            message: 'flange.testcat row 8|150|WN is transcribed but has no verifiedBy.',
            sourceId: 'flange.testcat',
            path: 'rows.3',
          },
        ]);
      } else expect(r.diagnostics, f.name).toEqual([]);
    }
  });

  it('skips a file whose group has no key layout', () => {
    const r = indexDataset({ ...clone(PIPE), name: 'widgets.acme' });
    expect(r.dataset).toBeUndefined();
    expect(codes(r.diagnostics)).toEqual(['dataset.unknown-group']);
  });

  it('skips a file that lacks a key column or a required value column', () => {
    const noKey = clone(TUBE);
    noKey.columns[1] = 'gauge';
    expect(codes(indexDataset(noKey).diagnostics)).toEqual(['dataset.missing-column']);
    expect(indexDataset(noKey).dataset).toBeUndefined();

    const noValue = clone(PIPE);
    noValue.columns[4] = 'thk';
    const r = indexDataset(noValue);
    expect(r.dataset).toBeUndefined();
    expect(r.diagnostics[0]).toMatchObject({ code: 'dataset.missing-column', path: 'columns' });
    expect(r.diagnostics[0]!.message).toContain('wallMm');
  });

  it('refuses units other than mm and kg (DATASETS rule: normalise at import)', () => {
    const r = indexDataset({ ...clone(FLANGE), units: { mass: 'lb', length: 'mm' } });
    expect(r.dataset).toBeUndefined();
    expect(r.diagnostics).toEqual([
      {
        severity: 'error',
        code: 'dataset.units',
        message: 'flange.testcat stores mass in "lb"; datasets are normalised to kg and mm.',
        sourceId: 'flange.testcat',
        path: 'units.mass',
      },
    ]);
  });

  it('drops bad rows one by one and keeps the rest', () => {
    const f = clone(PIPE) as { rows: unknown[][] } & typeof PIPE;
    f.rows.push(['6', '40', 'B36.10M', 101, 10, 'dup', 'script:test', '2026-12-01']); // duplicate key
    f.rows.push(['0.3', '40', 'B36.10M', 1, 1, 'bad nps', 'script:test', '2026-12-01']); // bad key
    f.rows.push(['8', '40']); // wrong length
    f.rows.push(['8', '40', 'B36.10M', 'wide', 10, '', '', '']); // value column not a number
    const r = indexDataset(f);
    expect(r.dataset!.rows.size).toBe(4);
    expect(r.dataset!.rows.get('6|40')!.values['odMm']).toBe(100); // first row wins
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ['dataset.duplicate-key', 'rows.4'],
      ['dataset.bad-key', 'rows.5'],
      ['dataset.row-length', 'rows.6'],
      ['dataset.bad-value', 'rows.7'],
    ]);
    expect(r.diagnostics.every((d) => d.severity === 'error')).toBe(true);
  });

  it('treats null and empty cells as absent values', () => {
    const f = clone(TUBE) as { rows: unknown[][] } & typeof TUBE;
    f.rows.push(['7/8', 20, 22.225, 1, null, '', null]);
    const r = indexDataset(f);
    expect(r.diagnostics).toEqual([]);
    expect(r.dataset!.rows.get('7/8|20')!.meta).toEqual({});
  });
});

describe('buildDatasetIndex', () => {
  it('indexes several files and lists their versions', () => {
    const r = buildDatasetIndex(ALL);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['dataset.unverified-row']);
    expect([...r.index.datasets.keys()]).toEqual(ALL.map((f) => f.name));
    expect(datasetVersions(r.index)).toEqual({
      'bolting.b165': '1.0.0',
      'fitting.b169': '1.0.0',
      'flange.testcat': '2.1.0',
      materials: '1.0.0',
      'pipe.b36': '1.0.0',
      'preset.trays': '0.1.0',
      'section.aa': '1.0.0',
      'section.bb': '1.0.0',
      'tube.tema': '1.0.0',
    });
  });

  it('keeps the first of two files with the same name', () => {
    const r = buildDatasetIndex([PIPE, { ...clone(PIPE), version: '9.9.9' }]);
    expect(r.index.datasets.get('pipe.b36')!.version).toBe('1.0.0');
    expect(r.diagnostics).toEqual([
      {
        severity: 'error',
        code: 'dataset.duplicate-name',
        message: 'pipe.b36 9.9.9 ignored: pipe.b36 1.0.0 is already loaded.',
        sourceId: 'pipe.b36',
      },
    ]);
  });

  it('does not mutate its inputs and is deterministic', () => {
    const input = clone(ALL);
    const a = buildDatasetIndex(input);
    const b = buildDatasetIndex(input);
    expect(input).toEqual(ALL);
    expect(a.diagnostics).toEqual(b.diagnostics);
    expect([...a.index.datasets.entries()]).toEqual([...b.index.datasets.entries()]);
  });
});
