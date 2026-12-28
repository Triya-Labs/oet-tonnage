// Attachments tab model (PRD §8.10, ADR-0042): rows are the model's `AttachmentItem`s, each either a library
// part instance (lifting lugs, trunnions, clips, custom parts) or a loose fixed weight. Part inputs are one
// text cell (`n_lugs=4; w=250`) as on the Supports tab, whose helpers are reused. The table never expands a
// part or weighs anything: the kernel's `<id>:part` and `<id>:loose` lines are shown.
import {
  display,
  unitLabel,
  type AttachmentItem,
  type Diagnostic,
  type Element,
  type EvaluatedLine,
  type Part,
  type RoundingTable,
  type SupportItem,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';
import { sectionDiagnostics } from './sectionTable';
import { describeInputs, formatInputs, parseInputs, partOf, unknownInputs, withPart } from './supports';

export type AttachmentKind = 'part' | 'loose';
export const ATTACHMENT_KINDS: readonly AttachmentKind[] = ['part', 'loose'];
export const kindOf = (row: AttachmentItem): AttachmentKind => (row.part ? 'part' : 'loose');

/** Tag that marks a part as offered in this tab (the built-in lugs, trunnions and clips carry it). */
export const ATTACHMENT_TAG = 'attachment';

/**
 * Parts offered in the Part column: built-in and library parts tagged `attachment`, and every project-scoped
 * part (a one-off part imported or authored in the project is most likely an attachment). Newest version of
 * each id last.
 */
export function attachmentParts(parts: readonly Part[]): Part[] {
  return parts.filter((p) => p.scope === 'project' || p.tags.includes(ATTACHMENT_TAG));
}

/** Part for a new row: the first lifting part, else the first attachment part. */
export function defaultAttachmentPart(parts: readonly Part[]): Part | undefined {
  const offered = attachmentParts(parts);
  return offered.find((p) => p.id === 'builtin.lifting-lug') ?? offered[0];
}

/** A loose weight of 0 kg in the operating bucket, to be described and weighed by the user. */
export function newLoose(id: string): AttachmentItem {
  return { id, loose: { description: t('attachments.newLoose'), kg: 0, bucket: 'operating' } };
}

export function newAttachmentPart(id: string, part: Part): AttachmentItem {
  return { id, part: { partId: part.id, partVersion: part.version, qty: 1 } };
}

/** The row as a kind: part → loose gives an empty loose weight, loose → part needs a part to point to. */
export function withKind(row: AttachmentItem, kind: AttachmentKind, part: Part | undefined): AttachmentItem {
  if (kindOf(row) === kind) return row;
  if (kind === 'loose') return newLoose(row.id);
  return part ? newAttachmentPart(row.id, part) : row;
}

/** The part row as a support-like item, to reuse the Supports tab's part helpers. */
const asItem = (row: AttachmentItem): SupportItem | undefined =>
  row.part ? { id: row.id, part: row.part } : undefined;

/** Kernel diagnostics by attachment id and column (`attachments.<i>.part[.<field>]`, expansion messages by id). */
export function attachmentDiagnostics(
  diagnostics: readonly Diagnostic[],
  rows: readonly AttachmentItem[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const byPath = sectionDiagnostics(
    diagnostics,
    'attachments',
    rows.map((r) => r.id),
  );
  const ids = new Set(rows.map((r) => r.id));
  const put = (id: string, column: string, message: string) => {
    const byColumn = out.get(id) ?? new Map<string, string>();
    if (!byColumn.has(column)) byColumn.set(column, message);
    out.set(id, byColumn);
  };
  for (const [id, fields] of byPath) {
    for (const [field, message] of fields) {
      const tail = field.replace(/^part\.?/, '');
      put(
        id,
        /^inputValues|^inputs/.test(tail)
          ? 'inputs'
          : tail === 'elementId'
            ? 'element'
            : field.startsWith('loose')
              ? 'kg'
              : 'part',
        message,
      );
    }
  }
  // Part expansion problems carry the item id as `sourceId` and no attachment path.
  for (const d of diagnostics) {
    if (d.severity === 'info' || !d.sourceId || !ids.has(d.sourceId) || /^attachments\./.test(d.path ?? ''))
      continue;
    put(d.sourceId, /input/.test(d.path ?? '') ? 'inputs' : 'part', d.message);
  }
  return out;
}

/** The kernel's lines for each attachment row. */
export function attachmentLines(lines: readonly EvaluatedLine[]): Map<string, EvaluatedLine[]> {
  const out = new Map<string, EvaluatedLine[]>();
  for (const l of lines) {
    if (l.source !== 'attachments' || !l.sourceId) continue;
    const list = out.get(l.sourceId) ?? [];
    list.push(l);
    out.set(l.sourceId, list);
  }
  return out;
}

export interface AttachmentColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** Every part that can be found (built-in, library, project). */
  parts: readonly Part[];
  elements: readonly Element[];
  lines: ReadonlyMap<string, readonly EvaluatedLine[]>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export const ATTACHMENT_COLUMN_ORDER = [
  'kind',
  'part',
  'description',
  'qty',
  'inputs',
  'element',
  'elevation',
  'kg',
  'bucket',
  'weight',
] as const;

export function attachmentColumns(o: AttachmentColumnsOptions): Column<AttachmentItem>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: AttachmentItem, id: string) => o.kernel.get(row.id)?.get(id);
  const notUsed = (row: AttachmentItem, header: StringKey) =>
    tf('attachments.error.notUsed', {
      kind: t(`attachments.kind.${kindOf(row)}`).toLowerCase(),
      field: t(header).toLowerCase(),
    });
  const offered = attachmentParts(o.parts);
  const partOptions: SelectOption[] = offered.map((p) => ({
    value: p.id,
    label: p.name,
    aliases: [p.id, p.id.replace(/^builtin\./, '')],
  }));
  const labelOf = (id: string) => o.parts.find((p) => p.id === id)?.name ?? id;
  const elementOptions: SelectOption[] = o.elements.map((e, i) => ({
    value: e.id,
    label: `${i + 1} · ${t(`element.${e.type}` as StringKey)}`,
    aliases: [String(i + 1), t(`element.${e.type}` as StringKey)],
  }));
  const partRowOnly = (row: AttachmentItem, value: CellValue, header: StringKey) =>
    row.part === undefined && value !== null && value !== '' ? notUsed(row, header) : undefined;
  const fmt = (v: number) => display(v, 'itemMass', unitSystem, rounding ? { rounding } : {}).text;

  const kg = quantityColumn<AttachmentItem>({
    id: 'kg',
    field: 'id', // placeholder; get/set replaced below
    header: t('attachments.col.kg'),
    description: t('attachments.col.kgHelp'),
    width: 90,
    quantity: 'itemMass',
    unitSystem,
    ...(rounding && { rounding }),
    aliases: ['kg', 'mass', 'weight'],
    validate: (value, row) =>
      row.loose === undefined && value !== null
        ? notUsed(row, 'attachments.col.kg')
        : typeof value === 'number' && value < 0
          ? t('table.error.min', { min: 0 })
          : kernel(row, 'kg'),
  });
  const elevation = quantityColumn<AttachmentItem>({
    id: 'elevation',
    field: 'id', // placeholder; get/set replaced below
    header: t('attachments.col.elevation'),
    description: t('attachments.col.elevationHelp'),
    width: 90,
    quantity: 'length',
    unitSystem,
    ...(rounding && { rounding }),
    aliases: ['elev', 'elevation', 'position', 'el'],
    validate: (value, row) =>
      partRowOnly(row, value, 'attachments.col.elevation') ?? kernel(row, 'elevation'),
  });

  const columns: Column<AttachmentItem>[] = [
    {
      ...selectColumn<AttachmentItem>({
        id: 'kind',
        field: 'id', // placeholder; get/set replaced below
        header: t('attachments.col.kind'),
        description: t('attachments.col.kindHelp'),
        width: 112,
        required: true,
        options: ATTACHMENT_KINDS.map((k) => ({
          value: k,
          label: t(`attachments.kind.${k}`),
          aliases: [k, ...(k === 'loose' ? ['fixed', 'lump', 'weight'] : ['library', 'lug', 'clip'])],
        })),
        aliases: ['type', 'item'],
      }),
      get: (row) => kindOf(row),
      set: (row, value) =>
        value === 'part' || value === 'loose' ? withKind(row, value, defaultAttachmentPart(o.parts)) : row,
    },
    {
      ...selectColumn<AttachmentItem>({
        id: 'part',
        field: 'id', // placeholder; get/set replaced below
        header: t('attachments.col.part'),
        description: t('attachments.col.partHelp'),
        width: 170,
        options: partOptions,
        aliases: ['part', 'attachment', 'library part'],
        validate: (value, row) => {
          if (!row.part) return partRowOnly(row, value, 'attachments.col.part');
          const item = asItem(row)!;
          return partOf(item, o.parts)
            ? kernel(row, 'part')
            : tf('attachments.error.partMissing', { id: row.part.partId || '—' });
        },
      }),
      get: (row) => row.part?.partId ?? null,
      format: (value) => (typeof value === 'string' ? labelOf(value) : '—'),
      set: (row, value) => {
        if (!row.part || typeof value !== 'string' || value === '') return row;
        const part = o.parts.filter((p) => p.id === value).at(-1);
        if (!part) return row;
        return { ...row, part: withPart(asItem(row)!, part).part };
      },
    },
    {
      id: 'description',
      kind: 'text',
      header: t('attachments.col.description'),
      description: t('attachments.col.descriptionHelp'),
      width: 160,
      aliases: ['description', 'name', 'item name', 'tag'],
      get: (row) => row.loose?.description ?? null,
      format: (value) => (typeof value === 'string' ? value : ''),
      set: (row, value) =>
        row.loose && typeof value === 'string' && value.trim() !== ''
          ? { ...row, loose: { ...row.loose, description: value.trim() } }
          : row,
      validate: (value, row) => {
        if (row.loose)
          return value === null || value === '' ? t('attachments.error.descriptionRequired') : undefined;
        return value !== null && value !== '' ? notUsed(row, 'attachments.col.description') : undefined;
      },
    },
    {
      ...integerColumn<AttachmentItem>({
        id: 'qty',
        field: 'id', // placeholder; get/set replaced below
        header: t('attachments.col.qty'),
        description: t('attachments.col.qtyHelp'),
        width: 56,
        min: 1,
        aliases: ['qty', 'quantity', 'sets', 'nos'],
        validate: (value, row) => partRowOnly(row, value, 'attachments.col.qty'),
      }),
      get: (row) => row.part?.qty ?? null,
      set: (row, value) =>
        row.part && typeof value === 'number' && value >= 1
          ? { ...row, part: { ...row.part, qty: value } }
          : row,
    },
    {
      id: 'inputs',
      kind: 'text',
      header: t('attachments.col.inputs'),
      description: t('attachments.col.inputsHelp'),
      width: 150,
      aliases: ['inputs', 'dimensions', 'parameters', 'params', 'overrides'],
      get: (row) =>
        row.part ? formatInputs(row.part.inputValues, partOf(asItem(row)!, o.parts)) || null : null,
      format: (value) => (typeof value === 'string' ? value : ''),
      parse: (text, row) => {
        const part = row.part ? partOf(asItem(row)!, o.parts) : undefined;
        const parsed = parseInputs(text, part);
        if (!parsed.ok) return { ok: false, message: parsed.message };
        return { ok: true, value: formatInputs(parsed.values, part) || null };
      },
      set: (row, value) => {
        if (!row.part) return row;
        const parsed =
          typeof value === 'string'
            ? parseInputs(value, partOf(asItem(row)!, o.parts))
            : { ok: true as const, values: {} };
        if (!parsed.ok) return row;
        const { inputValues: _drop, ...rest } = row.part;
        return {
          ...row,
          part: Object.keys(parsed.values).length > 0 ? { ...rest, inputValues: parsed.values } : rest,
        };
      },
      validate: (value, row) => {
        if (!row.part) return partRowOnly(row, value, 'attachments.col.inputs');
        const part = partOf(asItem(row)!, o.parts);
        const extra = unknownInputs(asItem(row)!, part);
        if (extra.length > 0) {
          return tf('supports.error.inputUnknown', {
            name: extra[0]!,
            part: part?.name ?? '',
            names: part?.inputs.map((i) => i.label ?? i.name).join(', ') ?? '',
          });
        }
        return kernel(row, 'inputs');
      },
    },
    {
      ...selectColumn<AttachmentItem>({
        id: 'element',
        field: 'id', // placeholder; get/set replaced below
        header: t('attachments.col.element'),
        description: t('attachments.col.elementHelp'),
        width: 110,
        options: elementOptions,
        aliases: ['element', 'on', 'location', 'course'],
        validate: (value, row) =>
          partRowOnly(row, value, 'attachments.col.element') ?? kernel(row, 'element'),
      }),
      get: (row) => row.part?.elementId ?? null,
      format: (value, row) =>
        row.part === undefined
          ? '—'
          : typeof value === 'string'
            ? (elementOptions.find((e) => e.value === value)?.label ?? t('attachments.elementUnknown'))
            : t('attachments.elementBody'),
      set: (row, value) => {
        if (!row.part) return row;
        const { elementId: _drop, ...rest } = row.part;
        return {
          ...row,
          part: typeof value === 'string' && value !== '' ? { ...rest, elementId: value } : rest,
        };
      },
    },
    {
      ...elevation,
      get: (row) => row.part?.elevation ?? null,
      set: (row, value) => {
        if (!row.part) return row;
        const { elevation: _drop, ...rest } = row.part;
        return { ...row, part: typeof value === 'number' ? { ...rest, elevation: value } : rest };
      },
    },
    {
      ...kg,
      get: (row) => row.loose?.kg ?? null,
      set: (row, value) =>
        row.loose
          ? { ...row, loose: { ...row.loose, kg: typeof value === 'number' ? Math.max(0, value) : 0 } }
          : row,
    },
    {
      ...selectColumn<AttachmentItem>({
        id: 'bucket',
        field: 'id', // placeholder; get/set replaced below
        header: t('attachments.col.bucket'),
        description: t('attachments.col.bucketHelp'),
        width: 120,
        options: (['operating', 'empty'] as const).map((b) => ({
          value: b,
          label: t(`attachments.bucket.${b}`),
          aliases: [b],
        })),
        validate: (value, row) =>
          row.loose === undefined && value !== null ? notUsed(row, 'attachments.col.bucket') : undefined,
      }),
      get: (row) => row.loose?.bucket ?? null,
      set: (row, value) =>
        row.loose && (value === 'operating' || value === 'empty')
          ? { ...row, loose: { ...row.loose, bucket: value } }
          : row,
    },
    computedColumn<AttachmentItem>({
      id: 'weight',
      header: t('attachments.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('attachments.col.weightHelp'),
      width: 84,
      get: (row) => {
        const lines = o.lines.get(row.id);
        return lines && lines.length > 0 ? lines.reduce((s, l) => s + l.finishedKg, 0) : null;
      },
      format: (v) => (typeof v === 'number' ? fmt(v) : '—'),
      basis: (row) => {
        const part = row.part ? partOf(asItem(row)!, o.parts) : undefined;
        const basis = o.lines
          .get(row.id)
          ?.map((l) => l.basis)
          .join('\n');
        return [basis, part ? `${t('attachments.inputsHeading')}\n${describeInputs(part)}` : undefined]
          .filter(Boolean)
          .join('\n\n');
      },
    }),
  ];
  return ATTACHMENT_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!);
}
