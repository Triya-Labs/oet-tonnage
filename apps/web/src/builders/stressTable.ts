// The S table in the app (PRD §15, §8.11, ADR-0089): the resolver the helper and the Settings editor read, the
// rows of one spec as the table shows them, and how an edited row becomes a project-layer dataset override.
// Nothing here computes S: lookup and interpolation are the kernel's `allowableStress`.
import {
  STRESS_DATASET,
  buildDatasetIndex,
  createDatasetResolver,
  datasetKey,
  stressSpecs,
  type DatasetOverride,
  type DatasetResolver,
  type EvaluationEnvironment,
  type OverrideLayer,
  type ResolvedRow,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { computedColumn, type CellValue, type Column } from '../components/table';
import { parseStressMpa, parseTempC } from './thicknessHelper';

/** The dataset resolver the evaluation uses: built-in rows ← pack ← library ← project overrides (KERNEL §16.4). */
export function datasetResolverFor(
  env: EvaluationEnvironment | null,
  projectOverrides: readonly DatasetOverride[],
): DatasetResolver {
  const layers: OverrideLayer[] = [];
  if (env?.datasetOverrides?.pack?.length)
    layers.push({ layer: 'pack', overrides: env.datasetOverrides.pack });
  if (env?.datasetOverrides?.library?.length)
    layers.push({ layer: 'library', overrides: env.datasetOverrides.library });
  if (projectOverrides.length) layers.push({ layer: 'project', overrides: projectOverrides });
  return createDatasetResolver(env?.datasets ?? buildDatasetIndex([]).index, layers);
}

/** One row of the S table editor. `id` is the natural key (`SA-516 GR.70|100 C`). */
export interface StressRow {
  id: string;
  spec: string;
  /** Temperature label as printed (`RT`, `100 C`). */
  temp: string;
  /** Upper bound of the row, °C; `undefined` for a room-temperature column the source gives no number for. */
  tempC: number | undefined;
  stressMPa: number | undefined;
  /** Highest layer that changed the row: `builtin`, `pack`, `library` or `project`. */
  layer: string;
  /** Dataset, version and row (and override layer), for the basis tooltip. */
  note: string;
  /** The row exists only in an override (a row the user added). */
  custom: boolean;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** Specs of the table (as printed), in key order. */
export function stressSpecNames(resolver: DatasetResolver, dataset: string = STRESS_DATASET): string[] {
  return stressSpecs(resolver, dataset);
}

function rowOf(r: ResolvedRow, dataset: string, builtinKeys: ReadonlySet<string>): StressRow {
  const spec = typeof r.values.spec === 'string' ? r.values.spec : r.key.split('|')[0]!;
  const temp = typeof r.values.temp === 'string' ? r.values.temp : r.key.split('|')[1]!;
  return {
    id: r.key,
    spec,
    temp,
    tempC: num(r.values.tempC),
    stressMPa: num(r.values.stressMPa),
    layer: r.provenance.layer ?? 'builtin',
    note: `${dataset}${r.provenance.datasetVersion ? ` v${r.provenance.datasetVersion}` : ''} row ${r.key}${r.provenance.layer && r.provenance.layer !== 'builtin' ? ` (${r.provenance.layer} override)` : ''}`,
    custom: !builtinKeys.has(r.key),
  };
}

/** The rows of `spec` after layering, hottest last (rows without a bound first, as the source prints RT first). */
export function stressRows(
  resolver: DatasetResolver,
  base: DatasetResolver,
  spec: string,
  dataset: string = STRESS_DATASET,
): StressRow[] {
  const builtinKeys = new Set(base.rows(dataset).map((r) => r.key));
  const want = norm(spec);
  return resolver
    .rows(dataset)
    .filter((r) => norm(typeof r.values.spec === 'string' ? r.values.spec : r.key.split('|')[0]!) === want)
    .map((r) => rowOf(r, dataset, builtinKeys))
    .sort((a, b) => (a.tempC ?? -Infinity) - (b.tempC ?? -Infinity));
}

/** The label a typed row gets when none is typed: `<n> C`, the form the source tables use. */
export const defaultTempLabel = (tempC: number): string =>
  `${Number.isInteger(tempC) ? tempC : tempC.toFixed(1)} C`;

/** Natural key of (spec, temp label), or undefined when either is empty. */
export function stressKey(spec: string, temp: string, dataset: string = STRESS_DATASET): string | undefined {
  if (spec.trim() === '' || temp.trim() === '') return undefined;
  const k = datasetKey(dataset, [spec, temp]);
  return k.ok ? k.key : undefined;
}

const sameValues = (a: DatasetOverride['values'], b: DatasetOverride['values']) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/**
 * `overrides` with the project-layer override of `key` set to `values` (the columns that differ from the row
 * underneath). Empty `values` removes the override; an unchanged one returns the same array. `newId` mints the id
 * of a new override.
 */
export function withStressOverride(
  overrides: readonly DatasetOverride[],
  key: string,
  values: DatasetOverride['values'],
  newId: () => string,
  dataset: string = STRESS_DATASET,
): readonly DatasetOverride[] {
  const i = overrides.findIndex((o) => o.dataset === dataset && o.key === key);
  const current = i >= 0 ? overrides[i]! : undefined;
  if (Object.keys(values).length === 0) {
    return current ? overrides.filter((o) => o !== current) : overrides;
  }
  if (current && sameValues(current.values, values)) return overrides;
  const next: DatasetOverride = { ...(current ?? { id: newId(), dataset, key }), values: { ...values } };
  return current ? overrides.map((o) => (o === current ? next : o)) : [...overrides, next];
}

/**
 * The columns of a row that differ from the layers below the project: `edit` on top of what a row would be
 * without its project override (`below`, undefined for a row the user adds).
 */
export function overrideValues(
  below: { tempC: number | undefined; stressMPa: number | undefined } | undefined,
  edit: { tempC?: number | undefined; stressMPa?: number | undefined },
): DatasetOverride['values'] {
  const out: Record<string, number> = {};
  if (edit.tempC !== undefined && edit.tempC !== below?.tempC) out.tempC = edit.tempC;
  if (edit.stressMPa !== undefined && edit.stressMPa !== below?.stressMPa) out.stressMPa = edit.stressMPa;
  return out;
}

// ── editor columns ─────────────────────────────────────────────────────────────────────────────

const fmtNum = (v: number): string => String(Number(v.toPrecision(6)));

/** Columns of the S table editor for one spec: row name, bound °C, S MPa, the layer the value comes from. */
export function stressColumns(): Column<StressRow>[] {
  return [
    computedColumn<StressRow>({
      id: 'temp',
      header: t('stress.col.temp'),
      width: 130,
      get: (row) => row.temp,
      basis: (row) => row.note,
    }),
    {
      id: 'tempC',
      header: t('stress.col.tempC'),
      unit: '°C',
      kind: 'number',
      width: 96,
      description: t('stress.col.tempCDescription'),
      get: (row) => row.tempC ?? null,
      format: (v) => (typeof v === 'number' ? fmtNum(v) : '—'),
      parse: (text) => {
        if (text.trim() === '') return { ok: true, value: null };
        const r = parseTempC(text);
        return r.ok ? { ok: true, value: r.value } : { ok: false, message: t('stress.error.tempC') };
      },
      set: (row, value: CellValue) => {
        if (typeof value === 'number') return { ...row, tempC: value };
        const next: StressRow = { ...row, tempC: undefined };
        return next;
      },
    },
    {
      id: 'stressMPa',
      header: t('stress.col.stress'),
      unit: 'MPa',
      kind: 'number',
      width: 96,
      description: t('stress.col.stressDescription'),
      aliases: ['S', 'stress'],
      get: (row) => row.stressMPa ?? null,
      format: (v) => (typeof v === 'number' ? fmtNum(v) : '—'),
      parse: (text) => {
        const r = parseStressMpa(text);
        return r.ok ? { ok: true, value: r.value } : { ok: false, message: t('stress.error.stress') };
      },
      validate: (v) => (typeof v === 'number' && v > 0 ? undefined : t('stress.error.stress')),
      set: (row, value: CellValue) => (typeof value === 'number' ? { ...row, stressMPa: value } : row),
    },
    computedColumn<StressRow>({
      id: 'layer',
      header: t('stress.col.layer'),
      width: 90,
      get: (row) => t(`stress.layer.${row.layer}` as StringKey),
      basis: (row) => row.note,
    }),
  ];
}
