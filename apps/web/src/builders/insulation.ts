// Insulation/lining tab model (PRD §8.9, ADR-0041): rows are the model's `InsulationLayer`s and `LiningLayer`s;
// an "applies to" cell edits `elementIds`; insulation and cladding pickers fill density and cladding mass from
// the preset datasets. A cleared optional cell removes its key, a cleared required number is refused. Area and
// weight cells read the kernel's result; nothing here computes a weight.
import {
  createDatasetResolver,
  display,
  unitLabel,
  type DatasetIndex,
  type Diagnostic,
  type Element,
  type EquipmentResult,
  type EvaluatedLine,
  type InsulationLayer,
  type LiningLayer,
  type MaterialSpec,
  type Quantity,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  computedColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import {
  QUICKSTART_CLADDING_PRESET,
  QUICKSTART_INSULATION_EXTRA,
  QUICKSTART_INSULATION_PRESET,
} from './quickstart';
import {
  decimalColumn,
  elementRefs,
  elementSetColumn,
  refuseEmpty,
  sectionDiagnostics,
  setOptionalNumber,
  without,
} from './sectionTable';

/** Thickness of a new insulation layer, mm (product choice, editable in the row; ADR-0041). */
export const NEW_INSULATION_THICKNESS_MM = 50;

// ── presets ──────────────────────────────────────────────────────────────────────────────────

export interface PresetChoice {
  key: string;
  value: number;
}

/** Rows of `preset.<group>` with their numeric `column`, in dataset order; none without the dataset. */
export function presetChoices(
  index: DatasetIndex | undefined,
  group: string,
  column: string,
): PresetChoice[] {
  if (!index) return [];
  const out: PresetChoice[] = [];
  for (const r of createDatasetResolver(index).rows(`preset.${group}`)) {
    const v = r.values[column];
    const key = r.key.split('|').pop() ?? r.key;
    if (typeof v === 'number' && Number.isFinite(v)) out.push({ key, value: v });
  }
  return out;
}

/** The preset whose value equals `value` (to 0.01 %), else undefined: the picker then reads "Custom". */
export function matchPreset(
  choices: readonly PresetChoice[],
  value: number | undefined,
): PresetChoice | undefined {
  if (value === undefined) return undefined;
  return choices.find((c) => Math.abs(c.value - value) <= 1e-4 * Math.max(1, Math.abs(c.value)));
}

/** Insulation density and cladding mass of a new layer from the quick-start presets, else 0. */
export function newLayerRates(
  insulation: readonly PresetChoice[],
  cladding: readonly PresetChoice[],
): { density: number; claddingKgPerM2: number } {
  const d = insulation.find((c) => c.key === QUICKSTART_INSULATION_PRESET.key)?.value;
  const c = cladding.find((x) => x.key === QUICKSTART_CLADDING_PRESET.key)?.value;
  return { density: d ?? 0, claddingKgPerM2: c ?? 0 };
}

// ── rows ─────────────────────────────────────────────────────────────────────────────────────

/** A new insulation layer like the last one, else a hot layer from the quick-start presets. */
export function newInsulationLayer(
  id: string,
  rows: readonly InsulationLayer[],
  rates: { density: number; claddingKgPerM2: number },
): InsulationLayer {
  const like = rows[rows.length - 1];
  return {
    id,
    elementIds: [],
    kind: like?.kind ?? 'hot',
    thickness: like?.thickness ?? NEW_INSULATION_THICKNESS_MM,
    density: like?.density ?? rates.density,
    claddingKgPerM2: like?.claddingKgPerM2 ?? rates.claddingKgPerM2,
    extraPct: like?.extraPct ?? QUICKSTART_INSULATION_EXTRA,
  };
}

/** A new lining layer: whole body, 3 mm of the plate form-default's material is left to the user (empty rate). */
export function newLiningLayer(id: string): LiningLayer {
  return { id, elementIds: [] };
}

// ── kernel results ───────────────────────────────────────────────────────────────────────────

export interface LayerResults {
  lines: ReadonlyMap<string, EvaluatedLine>;
  /** Surface area, m², of the layer's main primitive. */
  areaM2: ReadonlyMap<string, number>;
}

function layerResults(
  result: EquipmentResult | null,
  source: 'insulation' | 'lining',
  primitive: string,
): LayerResults {
  const lines = new Map<string, EvaluatedLine>();
  const areaM2 = new Map<string, number>();
  const rowOf = new Map<string, string>();
  for (const l of result?.lines ?? []) {
    if (l.source !== source || !l.sourceId) continue;
    lines.set(l.sourceId, l);
    rowOf.set(l.id, l.sourceId);
  }
  for (const p of result?.primitives ?? []) {
    const row = rowOf.get(p.lineId);
    if (row !== undefined && p.id === `${p.lineId}:${primitive}` && p.areaM2 !== undefined)
      areaM2.set(row, p.areaM2);
  }
  return { lines, areaM2 };
}

export const insulationResults = (r: EquipmentResult | null) => layerResults(r, 'insulation', 'insulation');
export const liningResults = (r: EquipmentResult | null) => layerResults(r, 'lining', 'lining');

export const insulationDiagnostics = (d: readonly Diagnostic[], rows: readonly InsulationLayer[]) =>
  sectionDiagnostics(
    d,
    'insulation',
    rows.map((r) => r.id),
  );
export const liningDiagnostics = (d: readonly Diagnostic[], rows: readonly LiningLayer[]) =>
  sectionDiagnostics(
    d,
    'lining',
    rows.map((r) => r.id),
  );

// ── columns ──────────────────────────────────────────────────────────────────────────────────

interface CommonOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  elements: readonly Element[];
  results: LayerResults;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export interface InsulationColumnsOptions extends CommonOptions {
  insulationPresets: readonly PresetChoice[];
  claddingPresets: readonly PresetChoice[];
  /** A tank body (ADR-0076): "Applies to" is the surfaces choice (`tankSurfaces`), not a list of elements. */
  tank?: boolean | undefined;
}

export const TANK_SURFACE_CHOICES = ['both', 'shell', 'roof'] as const;
export type TankSurfaceChoice = (typeof TANK_SURFACE_CHOICES)[number];

/** The choice a layer's `tankSurfaces` stands for: omitted or both → `both`; a single surface → it. */
export function surfaceChoice(layer: Pick<InsulationLayer, 'tankSurfaces'>): TankSurfaceChoice {
  const s = layer.tankSurfaces;
  if (s === undefined) return 'both';
  const shell = s.includes('shell');
  const roof = s.includes('roof');
  return shell && roof ? 'both' : shell ? 'shell' : roof ? 'roof' : 'both';
}

/** Writes a surfaces choice: `both` removes the key (the default), a single surface stores it. */
export function withSurfaceChoice(layer: InsulationLayer, choice: TankSurfaceChoice): InsulationLayer {
  const { tankSurfaces: _drop, ...rest } = layer;
  return choice === 'both' ? rest : { ...rest, tankSurfaces: [choice] };
}

function surfacesColumn(o: InsulationColumnsOptions): Column<InsulationLayer> {
  return {
    ...selectColumn<InsulationLayer>({
      id: 'applies',
      field: 'kind',
      header: t('insulation.col.surfaces'),
      description: t('insulation.col.surfacesHelp'),
      width: 150,
      required: true,
      options: TANK_SURFACE_CHOICES.map((c) => ({
        value: c,
        label: t(`insulation.surfaces.${c}`),
        aliases: [c, ...(c === 'both' ? ['shell and roof', 'all'] : [])],
      })),
      validate: (_v, row) =>
        [...(o.kernel.get(row.id)?.entries() ?? [])].find(([f]) => f.startsWith('tankSurfaces'))?.[1],
    }),
    get: (row) => surfaceChoice(row),
    set: (row, value) =>
      value === 'both' || value === 'shell' || value === 'roof' ? withSurfaceChoice(row, value) : row,
  };
}

export const INSULATION_COLUMN_ORDER = [
  'applies',
  'kind',
  'material',
  'thickness',
  'density',
  'cladding',
  'claddingKg',
  'extra',
  'area',
  'weight',
] as const;

const NOT_NEGATIVE = (value: CellValue) =>
  typeof value === 'number' && value < 0 ? t('insulation.error.notNegative') : undefined;

/** The kernel's message about the layer's element list (`elementIds` or `elementIds.<k>`), if any. */
const elementsMessage = (byField: ReadonlyMap<string, string> | undefined): string | undefined =>
  [...(byField?.entries() ?? [])].find(([field]) => field.startsWith('elementIds'))?.[1];

/** Setter of a required number ≥ 0: a number is stored, a cleared cell keeps the value (parse refuses empty). */
const setRequired =
  <R extends object>(field: string) =>
  (row: R, value: CellValue): R =>
    typeof value === 'number' ? ({ ...row, [field]: value } as R) : row;

export function insulationColumns(o: InsulationColumnsOptions): Column<InsulationLayer>[] {
  const { unitSystem, rounding } = o;
  const refs = elementRefs(o.elements);
  const kernel = (row: InsulationLayer, field: string) => o.kernel.get(row.id)?.get(field);
  const fmt = (v: number, q: Quantity) => display(v, q, unitSystem, rounding ? { rounding } : {}).text;
  const choiceOptions = (choices: readonly PresetChoice[]): SelectOption[] =>
    choices.map((c) => ({ value: c.key, label: c.key, aliases: [c.key.toLowerCase()] }));
  const required = (
    field: 'thickness' | 'density' | 'claddingKgPerM2',
    quantity: Quantity,
    id: string,
    header: Parameters<typeof t>[0],
    help: Parameters<typeof t>[0],
    width: number,
    aliases: readonly string[],
  ): Column<InsulationLayer> => {
    const col = refuseEmpty(
      quantityColumn<InsulationLayer>({
        id,
        field,
        header: t(header),
        description: t(help),
        width,
        quantity,
        unitSystem,
        ...(rounding && { rounding }),
        aliases,
        validate: (value, row) => NOT_NEGATIVE(value) ?? kernel(row, field),
      }),
    );
    return { ...col, set: setRequired<InsulationLayer>(field) };
  };
  /** A preset picker that writes `field` from the chosen row and reads "Custom" when no row matches. */
  const picker = (
    id: string,
    header: Parameters<typeof t>[0],
    help: Parameters<typeof t>[0],
    width: number,
    field: 'density' | 'claddingKgPerM2',
    choices: readonly PresetChoice[],
  ): Column<InsulationLayer> => {
    const options = choiceOptions(choices);
    return {
      ...selectColumn<InsulationLayer>({
        id,
        field: 'kind',
        header: t(header),
        description: t(help),
        width,
        options,
      }),
      get: (row) => matchPreset(choices, row[field])?.key ?? null,
      set: (row, value) => {
        const hit = choices.find((c) => c.key === value);
        return hit ? { ...row, [field]: hit.value } : row;
      },
      format: (value) => (typeof value === 'string' ? value : t('insulation.custom')),
    };
  };
  const columns: Column<InsulationLayer>[] = [
    o.tank
      ? surfacesColumn(o)
      : elementSetColumn<InsulationLayer>({
          id: 'applies',
          header: t('insulation.col.applies'),
          description: t('insulation.col.appliesHelp'),
          width: 190,
          refs,
          validate: (_v, row) => elementsMessage(o.kernel.get(row.id)),
        }),
    {
      ...selectColumn<InsulationLayer>({
        id: 'kind',
        field: 'kind',
        header: t('insulation.col.kind'),
        description: t('insulation.col.kindHelp'),
        width: 72,
        required: true,
        options: (['hot', 'cold'] as const).map((k) => ({
          value: k,
          label: t(`insulation.kind.${k}`),
          aliases: [k, k === 'hot' ? 'heat' : 'cryo'],
        })),
      }),
      set: (row, value) => (value === 'hot' || value === 'cold' ? { ...row, kind: value } : row),
    },
    picker(
      'material',
      'insulation.col.material',
      'insulation.col.materialHelp',
      190,
      'density',
      o.insulationPresets,
    ),
    required(
      'thickness',
      'thickness',
      'thickness',
      'insulation.col.thickness',
      'insulation.col.thicknessHelp',
      84,
      ['t', 'thk'],
    ),
    required('density', 'density', 'density', 'insulation.col.density', 'insulation.col.densityHelp', 84, [
      'rho',
    ]),
    picker(
      'cladding',
      'insulation.col.cladding',
      'insulation.col.claddingHelp',
      170,
      'claddingKgPerM2',
      o.claddingPresets,
    ),
    required(
      'claddingKgPerM2',
      'arealMass',
      'claddingKg',
      'insulation.col.claddingKg',
      'insulation.col.claddingKgHelp',
      84,
      ['cladding kg/m2'],
    ),
    {
      ...decimalColumn<InsulationLayer>({
        id: 'extra',
        header: t('insulation.col.extra'),
        unit: '%',
        description: t('insulation.col.extraHelp'),
        width: 64,
        aliases: ['extra %', 'nozzles %'],
        min: 0,
        max: 100,
        get: (row) => Math.round(row.extraPct * 1e6) / 1e4,
        set: (row, value) => (typeof value === 'number' ? { ...row, extraPct: value / 100 } : row),
      }),
    },
    computedColumn<InsulationLayer>({
      id: 'area',
      header: t('insulation.col.area'),
      unit: unitLabel('area', unitSystem),
      description: t('insulation.col.areaHelp'),
      width: 76,
      get: (row) => o.results.areaM2.get(row.id) ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'area') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
    computedColumn<InsulationLayer>({
      id: 'weight',
      header: t('insulation.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('insulation.col.weightHelp'),
      width: 84,
      get: (row) => o.results.lines.get(row.id)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
  ];
  return INSULATION_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!);
}

export interface LiningColumnsOptions extends CommonOptions {
  /** Plate specs offered in the material column. */
  plateSpecs: readonly MaterialSpec[];
}

export const LINING_COLUMN_ORDER = [
  'applies',
  'thickness',
  'density',
  'kgPerM2',
  'material',
  'area',
  'weight',
] as const;

export function liningColumns(o: LiningColumnsOptions): Column<LiningLayer>[] {
  const { unitSystem, rounding } = o;
  const refs = elementRefs(o.elements);
  const kernel = (row: LiningLayer, field: string) => o.kernel.get(row.id)?.get(field);
  const fmt = (v: number, q: Quantity) => display(v, q, unitSystem, rounding ? { rounding } : {}).text;
  /** The layer has a usable rate: kg/m², or a thickness with a density or a material. */
  const hasRate = (r: LiningLayer) =>
    r.kgPerM2 !== undefined ||
    (r.thickness !== undefined && (r.density !== undefined || r.materialSpecId !== undefined));
  const optional = (
    field: 'thickness' | 'density' | 'kgPerM2',
    quantity: Quantity,
    id: string,
    header: Parameters<typeof t>[0],
    help: Parameters<typeof t>[0],
    width: number,
    aliases: readonly string[],
  ): Column<LiningLayer> => ({
    ...quantityColumn<LiningLayer>({
      id,
      field,
      header: t(header),
      description: t(help),
      width,
      quantity,
      unitSystem,
      ...(rounding && { rounding }),
      aliases,
      validate: (value, row) =>
        NOT_NEGATIVE(value) ?? (hasRate(row) ? kernel(row, field) : t('lining.error.rate')),
    }),
    set: setOptionalNumber<LiningLayer>(field),
  });
  const specOptions: SelectOption[] = o.plateSpecs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));
  const columns: Column<LiningLayer>[] = [
    elementSetColumn<LiningLayer>({
      id: 'applies',
      header: t('lining.col.applies'),
      description: t('lining.col.appliesHelp'),
      width: 190,
      refs,
      validate: (_v, row) => elementsMessage(o.kernel.get(row.id)),
    }),
    optional('thickness', 'thickness', 'thickness', 'lining.col.thickness', 'lining.col.thicknessHelp', 84, [
      't',
    ]),
    optional('density', 'density', 'density', 'lining.col.density', 'lining.col.densityHelp', 84, ['rho']),
    optional('kgPerM2', 'arealMass', 'kgPerM2', 'lining.col.kgPerM2', 'lining.col.kgPerM2Help', 84, [
      'kg/m2',
    ]),
    {
      ...selectColumn<LiningLayer>({
        id: 'material',
        field: 'materialSpecId',
        header: t('lining.col.material'),
        description: t('lining.col.materialHelp'),
        width: 176,
        options: specOptions,
        aliases: ['moc', 'spec'],
      }),
      format: (value) =>
        typeof value === 'string' ? (specOptions.find((s) => s.value === value)?.label ?? value) : '—',
      set: (row, value) =>
        typeof value === 'string' && value !== ''
          ? { ...row, materialSpecId: value }
          : without(row, 'materialSpecId'),
    },
    computedColumn<LiningLayer>({
      id: 'area',
      header: t('lining.col.area'),
      unit: unitLabel('area', unitSystem),
      description: t('lining.col.areaHelp'),
      width: 76,
      get: (row) => o.results.areaM2.get(row.id) ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'area') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
    computedColumn<LiningLayer>({
      id: 'weight',
      header: t('lining.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('lining.col.weightHelp'),
      width: 84,
      get: (row) => o.results.lines.get(row.id)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
  ];
  return LINING_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!);
}
