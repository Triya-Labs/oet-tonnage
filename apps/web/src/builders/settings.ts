// Settings tab model (PRD §8.11, ADR-0033): equipment-level overrides of the project settings, as four small
// tables — form-default materials, allowance cells, rule-matrix rows and the nozzle rules (shell cut-out, pad
// rule). A table row here is a view of "what this equipment uses"; the stored override holds only what differs
// from the project, so an equipment with nothing overridden stores nothing (keys are removed, never null) and
// Delete on a row resets it to the project value. The kernel (`resolveSettings`, `allowancePct`, material
// resolution) applies the overrides; nothing here evaluates a weight.
import {
  BUCKETS,
  CATEGORIES,
  DEFAULT_ALLOWANCE_MATRIX,
  MATERIAL_FORMS,
  MATURITIES,
  RULE_ROWS,
  type AllowanceOverride,
  type BucketFlags,
  type Equipment,
  type MaterialForm,
  type MaterialSpec,
  type Maturity,
  type PadRule,
  type ProjectSettings,
  type RuleRow,
  type Category,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  checkboxColumn,
  computedColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type ParseResult,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';
import type { RoundingTable, UnitSystem } from '@oet/tonnage-core';

// ── helpers on the stored override ───────────────────────────────────────────────────────────────

const isEmpty = (o: object | undefined): boolean => o === undefined || Object.keys(o).length === 0;

/** `equipment` with `key` set to `value`, or removed when `value` is undefined/empty. */
function setKey<K extends 'formDefaultsOverride' | 'allowanceOverride' | 'settingsOverride'>(
  equipment: Equipment,
  key: K,
  value: Equipment[K],
): Equipment {
  const { [key]: _drop, ...rest } = equipment;
  return (
    value === undefined || (typeof value === 'object' && isEmpty(value)) ? rest : { ...rest, [key]: value }
  ) as Equipment;
}

// ── 1. form defaults ─────────────────────────────────────────────────────────────────────────────

export interface FormDefaultRow {
  id: MaterialForm;
  /** The equipment's own default spec for the form, when it overrides the project's. */
  specId?: string;
}

export const formDefaultRows = (e: Equipment): FormDefaultRow[] =>
  MATERIAL_FORMS.map((id) => {
    const specId = e.formDefaultsOverride?.[id];
    return specId === undefined ? { id } : { id, specId };
  });

export function setFormDefault(e: Equipment, form: MaterialForm, specId: string | undefined): Equipment {
  const next = { ...e.formDefaultsOverride };
  if (specId === undefined) delete next[form];
  else next[form] = specId;
  return setKey(e, 'formDefaultsOverride', next);
}

export interface FormDefaultColumnsOptions {
  specs: readonly MaterialSpec[];
  /** Project form → spec id. */
  project: Readonly<Partial<Record<MaterialForm, string>>>;
}

export function formDefaultColumns(o: FormDefaultColumnsOptions): Column<FormDefaultRow>[] {
  const options: SelectOption[] = o.specs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [s.id, ...s.aliases],
  }));
  const nameOf = (id: string | undefined) =>
    id === undefined ? '—' : (o.specs.find((s) => s.id === id)?.name ?? id);
  return [
    computedColumn<FormDefaultRow>({
      id: 'form',
      header: t('settings.col.form'),
      width: 110,
      get: (row) => t(`settings.form.${row.id}` as StringKey),
      basis: () => undefined,
    }),
    computedColumn<FormDefaultRow>({
      id: 'project',
      header: t('settings.col.projectDefault'),
      description: t('settings.col.projectDefaultDescription'),
      width: 200,
      get: (row) => nameOf(o.project[row.id]),
      basis: (row) => tf('settings.basis.projectForm', { form: row.id }),
    }),
    {
      ...selectColumn<FormDefaultRow>({
        id: 'override',
        field: 'specId',
        header: t('settings.col.override'),
        description: t('settings.col.formOverrideDescription'),
        width: 240,
        options,
        aliases: ['override', 'equipment default', 'spec', 'material'],
        validate: (value, row) => {
          if (typeof value !== 'string') return undefined;
          const spec = o.specs.find((s) => s.id === value);
          if (!spec) return tf('settings.error.specUnknown', { id: value });
          return spec.form === row.id
            ? undefined
            : tf('settings.error.specForm', { name: spec.name, form: spec.form, want: row.id });
        },
      }),
      format: (value) => (typeof value === 'string' ? nameOf(value) : t('settings.inherit')),
      set: (row, value) => {
        const { specId: _drop, ...rest } = row;
        return typeof value === 'string' && value !== '' ? { ...rest, specId: value } : rest;
      },
    },
  ];
}

// ── 2. allowance cells ───────────────────────────────────────────────────────────────────────────

export interface AllowanceRow {
  id: Category;
  /** Overridden cells only, fractions (0.1 = 10 %). */
  cells: Partial<Record<Maturity, number>>;
}

export const allowanceRows = (e: Equipment): AllowanceRow[] =>
  CATEGORIES.map((id) => ({ id, cells: { ...e.allowanceOverride?.[id] } }));

/** Replaces the equipment's overridden cells of one category (an empty `cells` clears the category). */
export function setAllowanceRow(
  e: Equipment,
  category: Category,
  cells: Partial<Record<Maturity, number>>,
): Equipment {
  const next: AllowanceOverride = { ...e.allowanceOverride };
  if (isEmpty(cells)) delete next[category];
  else next[category] = { ...cells };
  return setKey(e, 'allowanceOverride', next);
}

/** Percent text: `12`, `12 %`, `12%`, `0,5`. Returns a fraction. */
export function parsePercent(text: string): ParseResult {
  const s = text.trim().replace(/\s*%$/, '').replace(',', '.');
  if (s === '') return { ok: true, value: null };
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s))
    return { ok: false, message: tf('settings.error.percent', { text: text.trim() }) };
  return { ok: true, value: Math.round(Number(s) * 1e6) / 1e8 };
}

export const formatPercent = (fraction: number): string => `${Math.round(fraction * 1e6) / 1e4}`;

export interface AllowanceColumnsOptions {
  /** Project allowance matrix (category → maturity → fraction). */
  project: ProjectSettings['allowanceMatrix'];
}

export function allowanceColumns(o: AllowanceColumnsOptions): Column<AllowanceRow>[] {
  const projectCell = (c: Category, m: Maturity) => o.project[c]?.[m] ?? DEFAULT_ALLOWANCE_MATRIX[c][m];
  return [
    computedColumn<AllowanceRow>({
      id: 'category',
      header: t('settings.col.category'),
      width: 150,
      get: (row) => t(`settings.category.${row.id}` as StringKey),
      basis: () => undefined,
    }),
    ...MATURITIES.map((m): Column<AllowanceRow> => ({
      id: m,
      header: t(`maturity.${m}`),
      unit: '%',
      kind: 'number',
      width: 104,
      description: tf('settings.col.allowanceDescription', { maturity: t(`maturity.${m}`) }),
      aliases: [m, t(`maturity.${m}`)],
      get: (row) => row.cells[m] ?? null,
      format: (value) => (typeof value === 'number' ? formatPercent(value) : t('settings.inheritShort')),
      parse: (text) => parsePercent(text),
      validate: (value) =>
        typeof value === 'number' && (value < 0 || value > 1) ? t('settings.error.percentRange') : undefined,
      set: (row, value: CellValue) => {
        const cells = { ...row.cells };
        if (typeof value === 'number') cells[m] = value;
        else delete cells[m];
        return { ...row, cells };
      },
    })),
    computedColumn<AllowanceRow>({
      id: 'project',
      header: t('settings.col.projectValues'),
      unit: '%',
      description: t('settings.col.projectValuesDescription'),
      width: 150,
      get: (row) => MATURITIES.map((m) => formatPercent(projectCell(row.id, m))).join(' · '),
      basis: (row) =>
        MATURITIES.map((m) => `${t(`maturity.${m}`)}: ${formatPercent(projectCell(row.id, m))} %`).join('\n'),
    }),
  ];
}

// ── 3. rule matrix rows ──────────────────────────────────────────────────────────────────────────

export interface RuleMatrixRow {
  id: RuleRow;
  overridden: boolean;
  flags: BucketFlags;
}

export function ruleMatrixRows(e: Equipment, project: ProjectSettings['ruleMatrix']): RuleMatrixRow[] {
  return RULE_ROWS.map((id) => {
    const own = e.settingsOverride?.ruleMatrix?.[id];
    return { id, overridden: own !== undefined, flags: { ...(own ?? project[id]) } };
  });
}

/** Sets (or, with `flags` undefined, removes) the equipment's own flags for a rule row. */
export function setRuleRow(e: Equipment, row: RuleRow, flags: BucketFlags | undefined): Equipment {
  const rules = { ...e.settingsOverride?.ruleMatrix };
  if (flags === undefined) delete rules[row];
  else rules[row] = flags;
  const { ruleMatrix: _drop, ...others } = e.settingsOverride ?? {};
  return setKey(e, 'settingsOverride', isEmpty(rules) ? others : { ...others, ruleMatrix: rules });
}

export function ruleMatrixColumns(): Column<RuleMatrixRow>[] {
  const flagColumn = (bucket: (typeof BUCKETS)[number]): Column<RuleMatrixRow> => ({
    ...checkboxColumn<RuleMatrixRow>({
      id: bucket,
      field: 'overridden', // placeholder; get/set replaced below
      header: t(`weight.${bucket}`),
      width: 96,
      description: tf('settings.col.flagDescription', { bucket: t(`weight.${bucket}`) }),
      aliases: [bucket, t(`weight.${bucket}`)],
    }),
    get: (row) => row.flags[bucket],
    // Editing a flag overrides the row (copying the project's other flags, already in `row.flags`).
    set: (row, value) => ({ ...row, overridden: true, flags: { ...row.flags, [bucket]: value === true } }),
  });
  return [
    computedColumn<RuleMatrixRow>({
      id: 'row',
      header: t('settings.col.category'),
      width: 150,
      get: (row) => t(`settings.category.${row.id}` as StringKey),
      basis: () => undefined,
    }),
    {
      ...checkboxColumn<RuleMatrixRow>({
        id: 'overridden',
        field: 'overridden',
        header: t('settings.col.overridden'),
        description: t('settings.col.overriddenDescription'),
        width: 88,
        aliases: ['override', 'overridden'],
      }),
      // Unticking resets the row to the project's flags (the tab restores them from the project).
      set: (row, value) => ({ ...row, overridden: value === true }),
    },
    ...BUCKETS.map(flagColumn),
  ];
}

// ── 4. nozzle rules ──────────────────────────────────────────────────────────────────────────────

export type CutoutChoice = 'project' | 'deduct' | 'keep';

export interface NozzleRulesRow {
  id: 'nozzle-rules';
  cutout: CutoutChoice;
  /** `true` when the equipment has its own pad rule. */
  padOverridden: boolean;
  pad: PadRule;
}

export function nozzleRulesRow(e: Equipment, project: ProjectSettings): NozzleRulesRow {
  const o = e.settingsOverride;
  return {
    id: 'nozzle-rules',
    cutout: o?.cutoutDeduction === undefined ? 'project' : o.cutoutDeduction ? 'deduct' : 'keep',
    padOverridden: o?.padRule !== undefined,
    pad: { ...(o?.padRule ?? project.padRule) },
  };
}

/** Writes an edited row back: only what differs from the project is stored. */
export function setNozzleRules(e: Equipment, row: NozzleRulesRow): Equipment {
  const { cutoutDeduction: _c, padRule: _p, ...others } = e.settingsOverride ?? {};
  const next = { ...others };
  if (row.cutout !== 'project') Object.assign(next, { cutoutDeduction: row.cutout === 'deduct' });
  if (row.padOverridden) Object.assign(next, { padRule: normalisePad(row.pad) });
  return setKey(e, 'settingsOverride', next);
}

/** A pad rule with `fixedMm` only when the thickness mode needs it. */
export function normalisePad(pad: PadRule): PadRule {
  const { fixedMm, ...rest } = pad;
  return pad.thicknessMode === 'fixed' && fixedMm !== undefined ? { ...rest, fixedMm } : rest;
}

const CUTOUT_OPTIONS = (project: boolean): SelectOption[] => [
  {
    value: 'project',
    label: tf('settings.cutout.project', {
      state: t(project ? 'settings.cutout.deduct' : 'settings.cutout.keep'),
    }),
    aliases: ['project', 'default', 'inherit'],
  },
  { value: 'deduct', label: t('settings.cutout.deduct'), aliases: ['yes', 'on', 'deduct', 'true'] },
  { value: 'keep', label: t('settings.cutout.keep'), aliases: ['no', 'off', 'keep', 'false'] },
];

export interface NozzleRulesColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  project: ProjectSettings;
}

export function nozzleRulesColumns(o: NozzleRulesColumnsOptions): Column<NozzleRulesRow>[] {
  const padEdit =
    (fn: (pad: PadRule, value: CellValue) => PadRule) =>
    (row: NozzleRulesRow, value: CellValue): NozzleRulesRow => ({
      ...row,
      padOverridden: true,
      pad: normalisePad(fn(row.pad, value)),
    });
  const fixed = quantityColumn<NozzleRulesRow>({
    id: 'padFixed',
    field: 'id', // placeholder; get/set replaced below
    header: t('settings.col.padFixed'),
    description: t('settings.col.padFixedDescription'),
    width: 110,
    quantity: 'thickness',
    unitSystem: o.unitSystem,
    ...(o.rounding && { rounding: o.rounding }),
    above: 0,
    aliases: ['pad fixed', 'pad thickness'],
    validate: (value, row) => {
      if (row.pad.thicknessMode === 'fixed' && typeof value !== 'number')
        return t('settings.error.padFixedNeeded');
      if (row.pad.thicknessMode === 'shell' && value !== null) return t('settings.error.padFixedUnused');
      return undefined;
    },
  });
  return [
    {
      ...selectColumn<NozzleRulesRow>({
        id: 'cutout',
        field: 'cutout',
        header: t('settings.col.cutout'),
        description: t('settings.col.cutoutDescription'),
        width: 180,
        options: CUTOUT_OPTIONS(o.project.cutoutDeduction),
        aliases: ['cut-out', 'cutout', 'shell cut-out'],
      }),
      set: (row, value) => ({ ...row, cutout: value === 'deduct' || value === 'keep' ? value : 'project' }),
    },
    {
      ...checkboxColumn<NozzleRulesRow>({
        id: 'padOverridden',
        field: 'padOverridden',
        header: t('settings.col.padOverridden'),
        description: t('settings.col.padOverriddenDescription'),
        width: 100,
        aliases: ['pad override'],
      }),
      set: (row, value) => ({ ...row, padOverridden: value === true }),
    },
    {
      id: 'padOdFactor',
      header: t('settings.col.padOdFactor'),
      description: t('settings.col.padOdFactorDescription'),
      kind: 'number',
      width: 100,
      aliases: ['pad od factor', 'od factor'],
      get: (row) => row.pad.odFactor,
      parse: (text) => {
        const v = Number(text.trim().replace(',', '.'));
        return text.trim() !== '' && Number.isFinite(v)
          ? { ok: true, value: v }
          : text.trim() === ''
            ? { ok: true, value: null }
            : { ok: false, message: tf('settings.error.number', { text: text.trim() }) };
      },
      validate: (value) =>
        typeof value === 'number' && value > 0 ? undefined : t('quickstart.error.positive'),
      set: padEdit((pad, value) => ({ ...pad, odFactor: typeof value === 'number' ? value : pad.odFactor })),
    },
    {
      ...selectColumn<NozzleRulesRow>({
        id: 'padMode',
        field: 'id', // placeholder; get/set replaced below
        header: t('settings.col.padMode'),
        description: t('settings.col.padModeDescription'),
        width: 130,
        options: [
          { value: 'shell', label: t('settings.padMode.shell'), aliases: ['shell t', 'shell thickness'] },
          { value: 'fixed', label: t('settings.padMode.fixed'), aliases: ['fixed t'] },
        ],
        aliases: ['pad thickness mode', 'pad mode'],
      }),
      get: (row) => row.pad.thicknessMode,
      set: padEdit((pad, value) => {
        if (value === 'fixed') return { ...pad, thicknessMode: 'fixed', fixedMm: pad.fixedMm ?? 10 };
        const { fixedMm: _drop, ...rest } = pad;
        return { ...rest, thicknessMode: 'shell' };
      }),
    },
    {
      ...fixed,
      get: (row) => row.pad.fixedMm ?? null,
      set: (row, value) =>
        padEdit((pad, v) => {
          const { fixedMm: _drop, ...rest } = pad;
          return typeof v === 'number' ? { ...rest, fixedMm: v } : rest;
        })(row, value),
    },
  ];
}
