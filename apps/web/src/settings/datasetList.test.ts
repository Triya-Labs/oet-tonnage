import type { DatasetIndex, IndexedDataset } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { summariseDatasets } from './datasetList';

const ds = (name: string, version: string, kind: IndexedDataset['kind'], rows: number): IndexedDataset => ({
  name,
  group: name,
  version,
  kind,
  source: `${name} source`,
  columns: ['a'],
  rows: new Map(
    Array.from({ length: rows }, (_, i) => [String(i), { key: String(i), index: i, values: {}, meta: {} }]),
  ),
});

describe('summariseDatasets', () => {
  it('lists each dataset by name with version, kind, row count and source', () => {
    const index: DatasetIndex = {
      datasets: new Map([
        ['pipe.b36', ds('pipe.b36', '1.0.0', 'computed', 3)],
        ['bolting.b165', ds('bolting.b165', '2.1.0', 'transcribed', 5)],
      ]),
    };
    expect(summariseDatasets(index)).toEqual([
      { name: 'bolting.b165', version: '2.1.0', kind: 'transcribed', rows: 5, source: 'bolting.b165 source' },
      { name: 'pipe.b36', version: '1.0.0', kind: 'computed', rows: 3, source: 'pipe.b36 source' },
    ]);
  });
  it('is empty before the datasets are loaded', () => {
    expect(summariseDatasets(undefined)).toEqual([]);
  });
});
