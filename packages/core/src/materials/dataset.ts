// The `materials` dataset → material catalogue (docs/KERNEL.md §14.1, ADR-0026). Pure; never throws.
// oet-datasets `materials` 1.0.0 keeps two row kinds keyed by `id`: `family` (name, density kg/m³ or empty when
// the family has no single value, aliases) and `spec` (name, familyId, form, density or empty for the family
// density, aliases). Aliases are one text cell, "; "-separated.
import type { DatasetIndex, DatasetRow } from '../datasets/file';
import type { Diagnostic } from '../model/lines';
import { MATERIAL_FORMS, type MaterialForm } from '../model/scalars';
import type { MaterialSpec } from '../model/settings';
import type { MaterialCatalog, MaterialFamily } from './library';

/** The dataset name the catalogue is read from (DATASETS §3, group `materials`). */
export const MATERIALS_DATASET = 'materials';

const FORMS: ReadonlySet<string> = new Set(MATERIAL_FORMS);

function text(row: DatasetRow, column: string): string | undefined {
  const v = row.values[column];
  if (v === undefined) return undefined;
  const t = String(v).trim();
  return t === '' ? undefined : t;
}

function aliases(row: DatasetRow): string[] {
  const t = text(row, 'aliases');
  if (t === undefined) return [];
  return t
    .split(';')
    .map((a) => a.trim())
    .filter((a) => a !== '');
}

/** Density cell: absent → `undefined` (ok); a positive finite number → it; anything else → `null` (invalid). */
function density(row: DatasetRow): number | undefined | null {
  const v = row.values['density'];
  if (v === undefined) return undefined;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Families and built-in specs from the `materials` dataset of `index`, in file (catalogue display) order, with
 * the dataset version and name for provenance. Densities kg/m³. A row whose kind is not `family`/`spec`, a spec
 * without `familyId` or with a form outside `MATERIAL_FORMS`, or a non-positive density is left out with a
 * `material.dataset-row-invalid` warning (path `materials|<id>`). No `materials` dataset → an empty catalogue.
 * Whether a spec's family exists is checked later by `createMaterialLibrary`.
 */
export function materialCatalogFromDataset(index: DatasetIndex): {
  catalog: Omit<MaterialCatalog, 'project' | 'library'>;
  diagnostics: Diagnostic[];
} {
  const ds = index.datasets.get(MATERIALS_DATASET);
  if (!ds) return { catalog: { families: [], builtin: [] }, diagnostics: [] };

  const diagnostics: Diagnostic[] = [];
  const invalid = (row: DatasetRow, why: string) =>
    diagnostics.push({
      severity: 'warning',
      code: 'material.dataset-row-invalid',
      message: `${ds.name} row ${row.key}: ${why}; the row is left out.`,
      path: `${ds.name}|${row.key}`,
    });

  const families: MaterialFamily[] = [];
  const builtin: MaterialSpec[] = [];
  const rows = [...ds.rows.values()].sort((a, b) => a.index - b.index);
  for (const row of rows) {
    const kind = text(row, 'kind');
    const name = text(row, 'name') ?? row.key;
    const rho = density(row);
    if (rho === null) {
      invalid(row, 'density must be a positive number (kg/m³)');
      continue;
    }
    if (kind === 'family') {
      const f: MaterialFamily = { id: row.key, name, aliases: aliases(row) };
      if (rho !== undefined) f.density = rho;
      families.push(f);
    } else if (kind === 'spec') {
      const familyId = text(row, 'familyId');
      const form = text(row, 'form');
      if (familyId === undefined) {
        invalid(row, 'a spec needs a familyId');
        continue;
      }
      if (form === undefined || !FORMS.has(form)) {
        invalid(row, `form "${form ?? ''}" is not one of ${MATERIAL_FORMS.join(', ')}`);
        continue;
      }
      const s: MaterialSpec = {
        id: row.key,
        name,
        familyId,
        form: form as MaterialForm,
        aliases: aliases(row),
        scope: 'builtin',
      };
      if (rho !== undefined) s.density = rho;
      builtin.push(s);
    } else {
      invalid(row, `kind "${kind ?? ''}" is neither family nor spec`);
    }
  }
  return {
    catalog: { families, builtin, datasetVersion: ds.version, source: ds.name },
    diagnostics,
  };
}
