// Supports tab model (PRD §8.5, ADR-0033): one row per support part instance (skirt base ring, anchor chairs,
// saddles, legs, lugs …). Rows ARE the model's `SupportItem`s. Part inputs are edited as one text cell
// (`n_saddles=2; arc=150`) holding only the values that differ from the part's defaults; the table never
// evaluates a part (the kernel expands it) and computes no weight.
import {
  display,
  unitLabel,
  type Diagnostic,
  type Element,
  type EvaluatedLine,
  type MaterialSpec,
  type Part,
  type PartInput,
  type RoundingTable,
  type SupportItem,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  textColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';

/** Part used for a new row: saddles on a horizontal body, a leg set on a vertical one, else the first support. */
export function defaultSupportPart(
  parts: readonly Part[],
  orientation: 'vertical' | 'horizontal' | undefined,
): Part | undefined {
  const supports = parts.filter((p) => p.category === 'support');
  const wanted = orientation === 'horizontal' ? 'builtin.saddle-set' : 'builtin.leg-set';
  return supports.find((p) => p.id === wanted) ?? supports[0];
}

export function newSupport(
  id: string,
  part: Part | undefined,
  elementId?: string,
  /** Its material when the vessel is not carbon steel (`supportSpecOf`, ADR-0117). */
  materialSpecId?: string | undefined,
): SupportItem {
  return {
    id,
    part: {
      partId: part?.id ?? '',
      partVersion: part?.version ?? '1.0.0',
      qty: 1,
      ...(elementId !== undefined && { elementId }),
      ...(materialSpecId !== undefined && { materialSpecId }),
    },
  };
}

/** The row with another part: inputs the new part does not have are dropped, the pinned version follows. */
export function withPart(item: SupportItem, part: Part): SupportItem {
  return item.part.partId === part.id ? item : pinned(item, part);
}

function pinned(item: SupportItem, part: Part): SupportItem {
  const names = new Set(part.inputs.map((i) => i.name));
  const kept = Object.fromEntries(Object.entries(item.part.inputValues ?? {}).filter(([n]) => names.has(n)));
  const { inputValues: _drop, ...rest } = item.part;
  return {
    ...item,
    part: {
      ...rest,
      partId: part.id,
      partVersion: part.version,
      ...(Object.keys(kept).length > 0 && { inputValues: kept }),
    },
  };
}

const fmtNumber = (v: number): string => String(Math.round(v * 1e6) / 1e6);

/** `n_saddles=2; arc=150` — the overridden inputs, in the part's input order where known. */
export function formatInputs(values: SupportItem['part']['inputValues'], part: Part | undefined): string {
  if (!values) return '';
  const order = part?.inputs.map((i) => i.name) ?? [];
  const names = Object.keys(values).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.localeCompare(b);
  });
  return names.map((n) => `${n}=${fmtNumber(values[n]!)}`).join('; ');
}

export type InputsParse = { ok: true; values: Record<string, number> } | { ok: false; message: string };

/**
 * Text → input values. Entries are separated by `;`, `,` or a newline; each is `name=value` (or `name:value`,
 * `name value`). Names are matched ignoring case against the part's inputs, so a pasted `N_SADDLES=3` lands on
 * `n_saddles`. Without a part, names are kept as typed (the part cell reports the missing part).
 */
export function parseInputs(text: string, part: Part | undefined): InputsParse {
  const values: Record<string, number> = {};
  const entries = text
    .split(/[;\n]|,(?=\s*[A-Za-z_])/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const entry of entries) {
    const m =
      /^([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|:|\s)\s*([-+]?(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][-+]?\d+)?)\s*$/.exec(
        entry,
      );
    if (!m) return { ok: false, message: tf('supports.error.inputSyntax', { text: entry }) };
    const typed = m[1]!;
    const known = part?.inputs.find((i) => i.name.toLowerCase() === typed.toLowerCase());
    if (part && !known) {
      return {
        ok: false,
        message: tf('supports.error.inputUnknown', {
          name: typed,
          part: part.name,
          names: part.inputs.map((i) => i.name).join(', '),
        }),
      };
    }
    values[known?.name ?? typed] = Number(m[2]!.replace(',', '.'));
  }
  return { ok: true, values };
}

function withInputs(item: SupportItem, values: Record<string, number>): SupportItem {
  const { inputValues: _drop, ...rest } = item.part;
  return { ...item, part: Object.keys(values).length > 0 ? { ...rest, inputValues: values } : rest };
}

/** Input names that are not on the part (a part that changed under the row). */
export function unknownInputs(item: SupportItem, part: Part | undefined): string[] {
  if (!part) return [];
  const names = new Set(part.inputs.map((i) => i.name));
  return Object.keys(item.part.inputValues ?? {}).filter((n) => !names.has(n));
}

const unitText = (input: PartInput): string =>
  input.unit === 'none' ? '' : input.unit === 'count' ? ' ×' : ` ${input.unit}`;

/** Description of a part's inputs for the cell tooltip: `n_saddles = 2 ×`, `D = 2000 mm (shell.OD)`. */
export function describeInputs(part: Part | undefined): string {
  if (!part) return t('supports.partMissing');
  return part.inputs
    .map((i) => `${i.name} = ${fmtNumber(i.default)}${unitText(i)}${i.binding ? ` (${i.binding})` : ''}`)
    .join('\n');
}

/** Kernel diagnostics by support id and column. Expansion diagnostics carry the item's id (`sourceId`). */
export function supportDiagnostics(
  diagnostics: readonly Diagnostic[],
  items: readonly SupportItem[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const ids = new Set(items.map((i) => i.id));
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    let id = d.sourceId && ids.has(d.sourceId) ? d.sourceId : undefined;
    const m = /^supports\.(\d+)\.part(?:\.(\w+))?/.exec(d.path ?? '');
    if (m) id = items[Number(m[1])]?.id ?? id;
    if (!id) continue;
    const tail = m?.[2] ?? d.path ?? '';
    const column = /^inputValues|^inputs/.test(tail)
      ? 'inputs'
      : tail === 'elementId'
        ? 'element'
        : tail === 'materialSpecId'
          ? 'material'
          : tail === 'partId' || tail === 'partVersion'
            ? 'part'
            : 'part';
    const byColumn = out.get(id) ?? new Map<string, string>();
    if (!byColumn.has(column)) byColumn.set(column, d.message);
    out.set(id, byColumn);
  }
  return out;
}

/** The kernel's lines for each support item (`<id>:part` and anything the part expands to). */
export function supportLines(lines: readonly EvaluatedLine[]): Map<string, EvaluatedLine[]> {
  const out = new Map<string, EvaluatedLine[]>();
  for (const l of lines) {
    if (l.source !== 'supports' || !l.sourceId) continue;
    const list = out.get(l.sourceId) ?? [];
    list.push(l);
    out.set(l.sourceId, list);
  }
  return out;
}

export interface SupportColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** Every part that can be found (built-in, library, project), newest version of each id wins. */
  parts: readonly Part[];
  elements: readonly Element[];
  /** Plate specs offered as the material of a support. */
  plateSpecs: readonly MaterialSpec[];
  /** Name of the equipment's plate, shown in an empty material cell. */
  formDefaultName: string | undefined;
  lines: ReadonlyMap<string, readonly EvaluatedLine[]>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export const SUPPORT_COLUMN_ORDER = [
  'part',
  'qty',
  'inputs',
  'element',
  'elevation',
  'weight',
  'material',
] as const;

/** The part an item points to: its pinned version, else the newest known version of that id. */
export function partOf(item: SupportItem, parts: readonly Part[]): Part | undefined {
  const same = parts.filter((p) => p.id === item.part.partId);
  return same.find((p) => p.version === item.part.partVersion) ?? same[same.length - 1];
}

/** Rows saved with a built-in part version this app no longer ships, with the version that is weighed now. */
export function outdatedSupports(
  items: readonly SupportItem[],
  parts: readonly Part[],
): { item: SupportItem; part: Part }[] {
  return items.flatMap((item) => {
    const part = partOf(item, parts);
    return part?.scope === 'builtin' && part.version !== item.part.partVersion ? [{ item, part }] : [];
  });
}

/** The row on the version now in use; typed inputs the new version does not have are dropped. */
export const withCurrentVersion = (item: SupportItem, part: Part): SupportItem => pinned(item, part);

export function supportColumns(o: SupportColumnsOptions): Column<SupportItem>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: SupportItem, id: string) => o.kernel.get(row.id)?.get(id);

  const partOptions: SelectOption[] = o.parts
    .filter((p) => p.category === 'support')
    .map((p) => ({ value: p.id, label: p.name, aliases: [p.id, p.id.replace(/^builtin\./, '')] }));
  const labelOf = (id: string) =>
    partOptions.find((p) => p.value === id)?.label ?? o.parts.find((p) => p.id === id)?.name ?? id;
  const elementOptions: SelectOption[] = o.elements.map((e, i) => ({
    value: e.id,
    label: `${i + 1} · ${t(`element.${e.type}`)}`,
    aliases: [String(i + 1), t(`element.${e.type}`)],
  }));

  const specOptions: SelectOption[] = o.plateSpecs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));

  const elevation = quantityColumn<SupportItem>({
    id: 'elevation',
    field: 'id', // placeholder; get/set replaced below
    header: t('supports.col.elevation'),
    description: t('supports.col.elevationDescription'),
    width: 90,
    quantity: 'length',
    unitSystem,
    ...(rounding && { rounding }),
    aliases: ['elev', 'elevation', 'position', 'el'],
    validate: (_v, row) => kernel(row, 'elevation'),
  });

  const columns: Column<SupportItem>[] = [
    {
      ...selectColumn<SupportItem>({
        id: 'part',
        field: 'id', // placeholder; get/set replaced below
        header: t('supports.col.part'),
        description: t('supports.col.partDescription'),
        width: 190,
        options: partOptions,
        required: true,
        aliases: ['support', 'type', 'part', 'support type'],
        validate: (_v, row) =>
          partOf(row, o.parts)
            ? kernel(row, 'part')
            : tf('supports.error.partMissing', { id: row.part.partId || '—' }),
      }),
      get: (row) => row.part.partId || null,
      format: (value) => (typeof value === 'string' ? labelOf(value) : '—'),
      set: (row, value) => {
        if (typeof value !== 'string' || value === '') return row;
        const part = o.parts.filter((p) => p.id === value).at(-1);
        return part ? withPart(row, part) : row;
      },
    },
    {
      ...integerColumn<SupportItem>({
        id: 'qty',
        field: 'id', // placeholder; get/set replaced below
        header: t('supports.col.qty'),
        description: t('supports.col.qtyDescription'),
        width: 56,
        min: 1,
        required: true,
        aliases: ['qty', 'quantity', 'sets', 'nos'],
      }),
      get: (row) => row.part.qty,
      set: (row, value) => ({ ...row, part: { ...row.part, qty: typeof value === 'number' ? value : 0 } }),
    },
    {
      ...textColumn<SupportItem>({
        id: 'inputs',
        field: 'id', // placeholder; get/set replaced below
        header: t('supports.col.inputs'),
        description: t('supports.col.inputsDescription'),
        width: 300,
        aliases: ['inputs', 'dimensions', 'parameters', 'params', 'overrides'],
        validate: (_v, row) => {
          const extra = unknownInputs(row, partOf(row, o.parts));
          if (extra.length > 0) {
            return tf('supports.error.inputUnknown', {
              name: extra[0]!,
              part: partOf(row, o.parts)?.name ?? '',
              names:
                partOf(row, o.parts)
                  ?.inputs.map((i) => i.name)
                  .join(', ') ?? '',
            });
          }
          return kernel(row, 'inputs');
        },
      }),
      get: (row) => formatInputs(row.part.inputValues, partOf(row, o.parts)) || null,
      parse: (text, row) => {
        const parsed = parseInputs(text, partOf(row, o.parts));
        if (!parsed.ok) return { ok: false, message: parsed.message };
        return { ok: true, value: formatInputs(parsed.values, partOf(row, o.parts)) || null };
      },
      set: (row, value) => {
        const part = partOf(row, o.parts);
        const parsed =
          typeof value === 'string' ? parseInputs(value, part) : { ok: true as const, values: {} };
        return parsed.ok ? withInputs(row, parsed.values) : row;
      },
    },
    {
      ...selectColumn<SupportItem>({
        id: 'element',
        field: 'id', // placeholder; get/set replaced below
        header: t('supports.col.element'),
        description: t('supports.col.elementDescription'),
        width: 130,
        options: elementOptions,
        aliases: ['element', 'on', 'location', 'course'],
        validate: (_v, row) => kernel(row, 'element'),
      }),
      get: (row) => row.part.elementId ?? null,
      format: (value) =>
        typeof value === 'string'
          ? (elementOptions.find((e) => e.value === value)?.label ?? t('supports.elementUnknown'))
          : t('supports.elementBody'),
      set: (row, value) => {
        const { elementId: _drop, ...rest } = row.part;
        return {
          ...row,
          part: typeof value === 'string' && value !== '' ? { ...rest, elementId: value } : rest,
        };
      },
    },
    {
      ...elevation,
      get: (row) => row.part.elevation ?? null,
      set: (row, value: CellValue) => {
        const { elevation: _drop, ...rest } = row.part;
        return { ...row, part: typeof value === 'number' ? { ...rest, elevation: value } : rest };
      },
    },
    {
      ...selectColumn<SupportItem>({
        id: 'material',
        field: 'id', // placeholder; get/set replaced below
        header: t('elements.col.material'),
        description: t('supports.col.materialDescription'),
        width: 176,
        options: specOptions,
        aliases: ['material', 'moc', 'spec'],
        validate: (_v, row) => kernel(row, 'material'),
      }),
      get: (row) => row.part.materialSpecId ?? null,
      format: (value) =>
        typeof value === 'string'
          ? (specOptions.find((s) => s.value === value)?.label ?? value)
          : o.formDefaultName
            ? tf('elements.formDefaultNamed', { name: o.formDefaultName })
            : t('elements.formDefault'),
      set: (row, value) => {
        const { materialSpecId: _drop, ...rest } = row.part;
        return {
          ...row,
          part: typeof value === 'string' && value !== '' ? { ...rest, materialSpecId: value } : rest,
        };
      },
    },
    computedColumn<SupportItem>({
      id: 'weight',
      header: t('supports.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('supports.col.weightDescription'),
      width: 84,
      get: (row) => {
        const lines = o.lines.get(row.id);
        return lines && lines.length > 0 ? lines.reduce((s, l) => s + l.finishedKg, 0) : null;
      },
      format: (v) =>
        typeof v === 'number' ? display(v, 'itemMass', unitSystem, rounding ? { rounding } : {}).text : '—',
      basis: (row) => {
        const part = partOf(row, o.parts);
        const lines = o.lines
          .get(row.id)
          ?.map((l) => l.basis)
          .join('\n');
        return [lines, part ? `${t('supports.inputsHeading')}\n${describeInputs(part)}` : undefined]
          .filter(Boolean)
          .join('\n\n');
      },
    }),
  ];
  return SUPPORT_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!);
}
