// Settings → Datasets: what the app evaluates with (vendored from oet-datasets, ADR-0028), read from the loaded index.
import type { DatasetIndex, IndexedDataset } from '@oet/tonnage-core';

export interface DatasetSummary {
  name: string;
  version: string;
  kind: IndexedDataset['kind'];
  rows: number;
  source: string;
}

export function summariseDatasets(index: DatasetIndex | undefined): DatasetSummary[] {
  if (!index) return [];
  return [...index.datasets.values()]
    .map((d) => ({ name: d.name, version: d.version, kind: d.kind, rows: d.rows.size, source: d.source }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
