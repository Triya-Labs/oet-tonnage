// Rate card editor model (PRD §16, ADR-0091): the three blocks of `settings.rateCard` as table rows, the empty
// template, the CSV paste, and the columns. A row here is the stored row (material and fabrication rows have no id
// of their own, so the table's row id is its position); nothing here computes a cost: `equipmentCost` and
// `projectCost` (KERNEL §19.6) do, and `rateCardIssues` reports repeated keys.
import {
  COST_BUNDLE_CLASS,
  EQUIPMENT_TYPES,
  MATERIAL_FORMS,
  type MaterialForm,
  type RateCard,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { selectColumn, type Column, type ParseResult, type SelectOption } from '../components/table';
import { matchOption } from '../components/table/columns';
import { tf } from '../components/table/text';

export type RateBlock = 'material' | 'fabrication' | 'extras';
export const RATE_BLOCKS: readonly RateBlock[] = ['material', 'fabrication', 'extras'];

/** Material rate row: family × form (× spec), currency per kg of ordered weight (+ scrap). */
export interface MaterialRateRow {
  id: string;
  familyId: string;
  form: MaterialForm;
  specId?: string;
  ratePerKg: number;
}

/** Fabrication rate row: equipment class × family, currency per kg of fabrication weight. */
export interface FabricationRateRow {
  id: string;
  equipmentClass: string;
  familyId: string;
  ratePerKg: number;
}

/** Extra: a lump sum (currency) or a percentage (stored as a fraction). */
export interface ExtraRateRow {
  /** The extra's own id (a UUID), which the kernel reports duplicates by. */
  id: string;
  label: string;
  kind: 'lump' | 'percent';
  value: number;
  scope: 'equipment' | 'project';
}

export type RateRow = MaterialRateRow | FabricationRateRow | ExtraRateRow;

/** The empty template (PRD §16): a currency label and three empty blocks, no prices. */
export const emptyRateCard = (currency: string): RateCard => ({
  currency: currency.trim(),
  material: [],
  fabrication: [],
  extras: [],
});

// ── card ⇄ rows ─────────────────────────────────────────────────────────────────────────────────

export const materialRows = (card: RateCard): MaterialRateRow[] =>
  card.material.map((r, i) => ({
    id: `m${i}`,
    familyId: r.familyId,
    form: r.form,
    ...(r.specId !== undefined && { specId: r.specId }),
    ratePerKg: r.ratePerKg,
  }));

export const fabricationRows = (card: RateCard): FabricationRateRow[] =>
  card.fabrication.map((r, i) => ({ id: `f${i}`, ...r }));

export const extraRows = (card: RateCard): ExtraRateRow[] => card.extras.map((r) => ({ ...r }));

/** `card` with one block replaced by the table's rows (ids and unset optional keys dropped). */
export function withMaterial(card: RateCard, rows: readonly MaterialRateRow[]): RateCard {
  return {
    ...card,
    material: rows.map((r) => ({
      familyId: r.familyId,
      form: r.form,
      ...(r.specId !== undefined && r.specId !== '' && { specId: r.specId }),
      ratePerKg: r.ratePerKg,
    })),
  };
}

export const withFabrication = (card: RateCard, rows: readonly FabricationRateRow[]): RateCard => ({
  ...card,
  fabrication: rows.map((r) => ({
    equipmentClass: r.equipmentClass,
    familyId: r.familyId,
    ratePerKg: r.ratePerKg,
  })),
});

export const withExtras = (card: RateCard, rows: readonly ExtraRateRow[]): RateCard => ({
  ...card,
  extras: rows.map((r) => ({ id: r.id, label: r.label, kind: r.kind, value: r.value, scope: r.scope })),
});

/** Append rows (CSV paste, "append") or replace the block (CSV paste, "replace"). */
export function withBlock(
  card: RateCard,
  block: RateBlock,
  rows: readonly RateRow[],
  mode: 'append' | 'replace',
): RateCard {
  const keep = (existing: readonly RateRow[]) => (mode === 'replace' ? rows : [...existing, ...rows]);
  if (block === 'material') return withMaterial(card, keep(materialRows(card)) as MaterialRateRow[]);
  if (block === 'fabrication')
    return withFabrication(card, keep(fabricationRows(card)) as FabricationRateRow[]);
  return withExtras(card, keep(extraRows(card)) as ExtraRateRow[]);
}

/** Total rows of the card, for the "N rates" summary. */
export const rateCount = (card: RateCard): number =>
  card.material.length + card.fabrication.length + card.extras.length;

// ── options ─────────────────────────────────────────────────────────────────────────────────────

export interface FamilyChoice {
  id: string;
  name: string;
}

export interface SpecChoice {
  id: string;
  name: string;
  form: MaterialForm;
  aliases?: readonly string[];
}

export const familyOptions = (
  families: readonly FamilyChoice[],
  extra: readonly string[] = [],
): SelectOption[] => {
  const out: SelectOption[] = families.map((f) => ({ value: f.id, label: f.name, aliases: [f.id] }));
  // A family the card names that the materials dataset does not (an old card, another pack): kept, not dropped.
  for (const id of extra) if (!out.some((o) => o.value === id)) out.push({ value: id, label: id });
  return out;
};

export const formOptions = (): SelectOption[] =>
  MATERIAL_FORMS.map((f) => ({ value: f, label: t(`settings.form.${f}` as StringKey), aliases: [f] }));

/** The equipment classes of KERNEL §19.6: every equipment type plus the exchanger bundle. */
export const classOptions = (): SelectOption[] => [
  ...EQUIPMENT_TYPES.map((c) => ({ value: c, label: t(`type.${c}` as StringKey), aliases: [c] })),
  { value: COST_BUNDLE_CLASS, label: t('rates.class.bundle'), aliases: [COST_BUNDLE_CLASS] },
];

export const specOptions = (specs: readonly SpecChoice[]): SelectOption[] =>
  specs.map((s) => ({ value: s.id, label: s.name, aliases: [s.id, ...(s.aliases ?? [])] }));

// ── duplicate keys (the kernel's `rateCardIssues`, for the cell the repeat is in) ───────────────

export const materialKey = (r: Pick<MaterialRateRow, 'familyId' | 'form' | 'specId'>): string =>
  `${r.familyId}|${r.form}${r.specId !== undefined && r.specId !== '' ? `|${r.specId}` : ''}`;
export const fabricationKey = (r: Pick<FabricationRateRow, 'equipmentClass' | 'familyId'>): string =>
  `${r.equipmentClass}|${r.familyId}`;

/** True when an earlier row of `rows` has the same key (the first row is the one the kernel uses). */
const repeats = <R>(row: R, rows: readonly R[], key: (r: R) => string): boolean => {
  const i = rows.indexOf(row);
  return i > 0 && rows.slice(0, i).some((r) => key(r) === key(row));
};

// ── columns ─────────────────────────────────────────────────────────────────────────────────────

const fmtNum = (v: number): string => String(Number(v.toPrecision(8)));

/** A non-negative number; `5,000` and `5 000` read as 5000 only when there is no decimal part. */
export function parseAmount(text: string): ParseResult {
  const trimmed = text.trim().replace(/\s/g, '');
  if (trimmed === '') return { ok: false, message: t('table.error.required') };
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed) ? trimmed.replace(/,/g, '') : trimmed;
  const n = Number(plain);
  if (!/^[+]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain) || !Number.isFinite(n))
    return { ok: false, message: tf('rates.error.number', { text: text.trim() }) };
  return { ok: true, value: n };
}

/** A percentage typed as `5`, `5 %` or `5%` (a percent of the base), stored as 0.05. */
export function parsePercent(text: string): ParseResult {
  const r = parseAmount(text.trim().replace(/\s*%$/, ''));
  return r.ok && typeof r.value === 'number' ? { ok: true, value: r.value / 100 } : r;
}

const rateColumn = <R extends { ratePerKg: number }>(currency: string): Column<R> => ({
  id: 'ratePerKg',
  header: t('rates.col.rate'),
  unit: `${currency}/kg`,
  kind: 'number',
  width: 130,
  description: t('rates.col.rateDescription'),
  aliases: ['rate', 'price', 'rate per kg', 'currency/kg'],
  get: (row) => row.ratePerKg,
  format: (v) => (typeof v === 'number' ? fmtNum(v) : '—'),
  parse: (text) => parseAmount(text),
  set: (row, value) => (typeof value === 'number' ? { ...row, ratePerKg: value } : row),
});

export function materialColumns(o: {
  currency: string;
  families: readonly SelectOption[];
  specs: readonly SelectOption[];
  specInfo: ReadonlyMap<string, SpecChoice>;
}): Column<MaterialRateRow>[] {
  return [
    {
      ...selectColumn<MaterialRateRow>({
        id: 'familyId',
        field: 'familyId',
        header: t('rates.col.family'),
        description: t('rates.col.familyDescription'),
        width: 200,
        options: o.families,
        required: true,
        aliases: ['family', 'material family'],
        validate: (_v, row, rows) =>
          repeats(row, rows, materialKey) ? t('rates.error.duplicateMaterial') : undefined,
      }),
    },
    selectColumn<MaterialRateRow>({
      id: 'form',
      field: 'form',
      header: t('rates.col.form'),
      width: 110,
      options: formOptions(),
      required: true,
      aliases: ['form', 'product form'],
    }),
    {
      ...selectColumn<MaterialRateRow>({
        id: 'specId',
        field: 'specId',
        header: t('rates.col.spec'),
        description: t('rates.col.specDescription'),
        width: 200,
        options: o.specs,
        aliases: ['spec', 'specification', 'grade'],
        validate: (value, row) => {
          if (typeof value !== 'string' || value === '') return undefined;
          const spec = o.specInfo.get(value);
          if (!spec) return tf('rates.error.specUnknown', { id: value });
          return spec.form === row.form
            ? undefined
            : tf('rates.error.specForm', { name: spec.name, form: spec.form, want: row.form });
        },
      }),
    },
    rateColumn<MaterialRateRow>(o.currency),
  ];
}

export function fabricationColumns(o: {
  currency: string;
  families: readonly SelectOption[];
}): Column<FabricationRateRow>[] {
  return [
    {
      ...selectColumn<FabricationRateRow>({
        id: 'equipmentClass',
        field: 'equipmentClass',
        header: t('rates.col.class'),
        description: t('rates.col.classDescription'),
        width: 220,
        options: classOptions(),
        required: true,
        aliases: ['class', 'equipment class', 'equipment'],
        validate: (_v, row, rows) =>
          repeats(row, rows, fabricationKey) ? t('rates.error.duplicateFabrication') : undefined,
      }),
    },
    selectColumn<FabricationRateRow>({
      id: 'familyId',
      field: 'familyId',
      header: t('rates.col.family'),
      description: t('rates.col.familyDescription'),
      width: 200,
      options: o.families,
      required: true,
      aliases: ['family', 'material family'],
    }),
    rateColumn<FabricationRateRow>(o.currency),
  ];
}

const KINDS: SelectOption[] = [
  { value: 'lump', label: 'Lump sum', aliases: ['lump', 'lump sum', 'sum'] },
  { value: 'percent', label: 'Percentage', aliases: ['percent', 'percentage', '%', 'pct'] },
];
const SCOPES: SelectOption[] = [
  { value: 'equipment', label: 'Each equipment', aliases: ['equipment', 'each', 'per equipment'] },
  { value: 'project', label: 'Project', aliases: ['project', 'whole project'] },
];

export const kindOptions = (): SelectOption[] =>
  KINDS.map((o) => ({ ...o, label: t(`rates.kind.${o.value}` as StringKey) }));
export const scopeOptions = (): SelectOption[] =>
  SCOPES.map((o) => ({ ...o, label: t(`rates.scope.${o.value}` as StringKey) }));

export function extraColumns(o: { currency: string }): Column<ExtraRateRow>[] {
  return [
    {
      id: 'label',
      header: t('rates.col.label'),
      description: t('rates.col.labelDescription'),
      kind: 'text',
      width: 240,
      aliases: ['label', 'name', 'description', 'item'],
      get: (row) => row.label,
      set: (row, value) => (typeof value === 'string' ? { ...row, label: value } : row),
      validate: (value) =>
        typeof value === 'string' && value.trim() !== '' ? undefined : t('table.error.required'),
    },
    selectColumn<ExtraRateRow>({
      id: 'kind',
      field: 'kind',
      header: t('rates.col.kind'),
      width: 120,
      options: kindOptions(),
      required: true,
      aliases: ['kind', 'type'],
    }),
    {
      id: 'value',
      header: t('rates.col.value'),
      unit: `${o.currency} or %`,
      kind: 'number',
      width: 130,
      description: t('rates.col.valueDescription'),
      aliases: ['value', 'amount'],
      get: (row) => row.value,
      format: (v, row) =>
        typeof v !== 'number' ? '—' : row.kind === 'percent' ? `${fmtNum(v * 100)} %` : fmtNum(v),
      // Text is in the row's own unit: a percentage for a percentage row, currency for a lump sum.
      parse: (text, row) => (row.kind === 'percent' ? parsePercent(text) : parseAmount(text)),
      set: (row, value) => (typeof value === 'number' ? { ...row, value } : row),
    },
    selectColumn<ExtraRateRow>({
      id: 'scope',
      field: 'scope',
      header: t('rates.col.scope'),
      description: t('rates.col.scopeDescription'),
      width: 140,
      options: scopeOptions(),
      required: true,
      aliases: ['scope', 'applies to'],
    }),
  ];
}

// ── CSV paste ───────────────────────────────────────────────────────────────────────────────────

/** Split one CSV line on `delimiter`, honouring double quotes (`""` is a quote). */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Tab, then semicolon, then comma: whichever the first line uses (a pasted spreadsheet block is tab-separated). */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  for (const d of ['\t', ';', ',']) if (first.includes(d)) return d;
  return ',';
}

export interface CsvContext {
  families: readonly SelectOption[];
  specs: readonly SelectOption[];
  specInfo: ReadonlyMap<string, SpecChoice>;
  newId: () => string;
}

export interface CsvResult {
  rows: RateRow[];
  /** One message per refused line (`Line 3: …`); any message means nothing is imported. */
  errors: string[];
}

interface FieldDef {
  id: string;
  aliases: readonly string[];
  required: boolean;
}

const FIELDS: Record<RateBlock, readonly FieldDef[]> = {
  material: [
    { id: 'family', aliases: ['family', 'material family', 'familyid'], required: true },
    { id: 'form', aliases: ['form', 'product form'], required: true },
    { id: 'spec', aliases: ['spec', 'specification', 'grade', 'specid'], required: false },
    { id: 'rate', aliases: ['rate', 'price', 'rate per kg', 'rateperkg', 'currency/kg'], required: true },
  ],
  fabrication: [
    { id: 'class', aliases: ['class', 'equipment class', 'equipment', 'equipmentclass'], required: true },
    { id: 'family', aliases: ['family', 'material family', 'familyid'], required: true },
    { id: 'rate', aliases: ['rate', 'price', 'rate per kg', 'rateperkg', 'currency/kg'], required: true },
  ],
  extras: [
    { id: 'label', aliases: ['label', 'name', 'description', 'item'], required: true },
    { id: 'kind', aliases: ['kind', 'type'], required: true },
    { id: 'value', aliases: ['value', 'amount'], required: true },
    { id: 'scope', aliases: ['scope', 'applies to'], required: true },
  ],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Column order of a block's CSV (the header a template shows). */
export const csvHeader = (block: RateBlock): string[] => FIELDS[block].map((f) => f.id);

/**
 * Rows of a block from pasted CSV (comma, semicolon or tab separated). A first line that names the block's
 * columns sets their order (any subset order; unknown names are an error); otherwise the columns are in
 * `csvHeader` order. Every cell goes through the same matching as the table (`matchOption`), so a family is its id
 * or name, a form its name, a class its type or label. All or nothing: a refused line is reported with its number
 * and nothing is imported.
 */
export function parseRateCsv(block: RateBlock, text: string, ctx: CsvContext): CsvResult {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  const errors: string[] = [];
  if (lines.length === 0) return { rows: [], errors: [t('rates.csv.empty')] };
  const delimiter = detectDelimiter(text);
  const fields = FIELDS[block];
  let order = fields.map((f) => f.id);
  let start = 0;
  const first = splitCsvLine(lines[0]!, delimiter).map(norm);
  const named = first.map((h) => fields.find((f) => f.aliases.includes(h))?.id);
  if (named.some((n) => n !== undefined)) {
    // A header row: every name must be known and every required field present.
    const bad = first.filter((_, i) => named[i] === undefined);
    if (bad.length > 0) errors.push(tf('rates.csv.unknownColumn', { name: bad.join(', ') }));
    const missing = fields.filter((f) => f.required && !named.includes(f.id)).map((f) => f.id);
    if (missing.length > 0) errors.push(tf('rates.csv.missingColumn', { name: missing.join(', ') }));
    if (errors.length > 0) return { rows: [], errors };
    order = named as string[];
    start = 1;
  }
  const rows: RateRow[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!, delimiter);
    const get = (id: string) => cells[order.indexOf(id)]?.trim() ?? '';
    const fail = (message: string) => errors.push(tf('rates.csv.line', { n: i + 1, message }));
    const rate = (id: string): number | undefined => {
      const r = parseAmount(get(id));
      if (!r.ok) fail(r.message);
      else if (typeof r.value === 'number') return r.value;
      return undefined;
    };
    const pick = (id: string, options: readonly SelectOption[], what: string): string | undefined => {
      const hit = matchOption(options, get(id));
      if (!hit) fail(tf('rates.csv.unknownValue', { what, text: get(id) || '—' }));
      return hit?.value;
    };
    if (block === 'material') {
      const familyId = pick('family', ctx.families, t('rates.col.family'));
      const form = pick('form', formOptions(), t('rates.col.form')) as MaterialForm | undefined;
      let specId: string | undefined;
      if (get('spec') !== '') {
        specId = pick('spec', ctx.specs, t('rates.col.spec'));
        const info = specId === undefined ? undefined : ctx.specInfo.get(specId);
        if (info && form && info.form !== form)
          fail(tf('rates.error.specForm', { name: info.name, form: info.form, want: form }));
      }
      const ratePerKg = rate('rate');
      if (familyId !== undefined && form !== undefined && ratePerKg !== undefined)
        rows.push({ id: '', familyId, form, ...(specId !== undefined && { specId }), ratePerKg });
    } else if (block === 'fabrication') {
      const equipmentClass = pick('class', classOptions(), t('rates.col.class'));
      const familyId = pick('family', ctx.families, t('rates.col.family'));
      const ratePerKg = rate('rate');
      if (equipmentClass !== undefined && familyId !== undefined && ratePerKg !== undefined)
        rows.push({ id: '', equipmentClass, familyId, ratePerKg });
    } else {
      const label = get('label');
      if (label === '') fail(tf('rates.csv.unknownValue', { what: t('rates.col.label'), text: '—' }));
      const kind = pick('kind', kindOptions(), t('rates.col.kind')) as ExtraRateRow['kind'] | undefined;
      const scope = pick('scope', scopeOptions(), t('rates.col.scope')) as ExtraRateRow['scope'] | undefined;
      const v = kind === 'percent' ? parsePercent(get('value')) : parseAmount(get('value'));
      if (!v.ok) fail(v.message);
      if (label !== '' && kind && scope && v.ok && typeof v.value === 'number')
        rows.push({ id: ctx.newId(), label, kind, value: v.value, scope });
    }
  }
  if (errors.length > 0) return { rows: [], errors };
  return { rows, errors };
}

/** The header line a block's CSV starts with (shown as the paste hint). */
export const csvTemplate = (block: RateBlock): string => csvHeader(block).join(',');
