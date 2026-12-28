// Elements tab model (PRD §8.2, ADR-0032): which dimensions each element type uses, how a row changes when
// its type changes, new rows, and the EditableTable columns. Rows are the model's `Element`s themselves:
// a cleared optional cell removes the key (the model never holds null), a cleared required number becomes 0
// so the cell shows its error and the kernel reports the element. Computed cells (position, weight) read the
// kernel's `bodyLayout` and `EquipmentResult`; nothing here computes a weight.
import {
  ELEMENT_TYPES,
  display,
  thicknessHelperGeometry,
  unitLabel,
  type BodyLayout,
  type Diagnostic,
  type Element,
  type ElementType,
  type EvaluatedLine,
  type MaterialSpec,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  computedColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
  layOut,
} from '../components/table';
import { tf } from '../components/table/text';

/** Optional dimensions and the element types that use them (DATA-MODEL §3, KERNEL §16.6). */
export const OPTIONAL_FIELDS = [
  'diameter2',
  'length',
  'straightFlange',
  'crownRadius',
  'knuckleRadius',
] as const;
export type OptionalField = (typeof OPTIONAL_FIELDS)[number];

const HEADS: readonly ElementType[] = ['head-hemi', 'head-ellip', 'head-tori', 'head-flat'];
export const FIELD_USE: Readonly<Record<OptionalField, readonly ElementType[]>> = {
  diameter2: ['cone', 'skirt'],
  length: ['shell', 'spool', 'cone', 'skirt', 'girth-flange'],
  straightFlange: HEADS,
  crownRadius: ['head-tori'],
  knuckleRadius: ['head-tori'],
};
/** Types that cannot be weighed without a length (girth flanges have no geometry rule yet). */
const NEEDS_LENGTH: readonly ElementType[] = ['shell', 'spool', 'cone', 'skirt'];

/** Length of a new shell row, mm (product choice, ADR-0032; visible and editable in the row). */
export const NEW_SHELL_LENGTH_MM = 1000;

export const uses = (type: ElementType, field: OptionalField): boolean => FIELD_USE[field].includes(type);

/**
 * The element with a new type: dimensions the new type does not use are removed; a cone gets a small end equal
 * to its diameter and a shell-like element without a length gets `NEW_SHELL_LENGTH_MM`, so the row stays
 * weighable and the user edits from there.
 */
export function withType(e: Element, type: ElementType): Element {
  if (e.type === type) return e;
  const next: Element = { ...e, type };
  for (const f of OPTIONAL_FIELDS) if (!uses(type, f)) delete next[f];
  if (type === 'cone' && next.diameter2 === undefined) next.diameter2 = e.diameter;
  if (NEEDS_LENGTH.includes(type) && next.length === undefined) next.length = NEW_SHELL_LENGTH_MM;
  return next;
}

/** A new shell row sized like the nearest shell (else the first element, else blank). */
export function newShell(id: string, elements: readonly Element[]): Element {
  const like = elements.find((e) => e.type === 'shell') ?? elements[0];
  return {
    id,
    type: 'shell',
    diameterBasis: like?.diameterBasis ?? 'ID',
    diameter: like?.diameter ?? 0,
    thickness: like?.thickness ?? 0,
    length: NEW_SHELL_LENGTH_MM,
  };
}

/** Element types the "Add element" picker offers: everything but the sphere shell (that has its own template). */
export const ADDABLE_ELEMENT_TYPES: readonly ElementType[] = ELEMENT_TYPES.filter(
  (e) => e !== 'sphere-shell',
);

/** Straight flange of a head added from the picker, mm (the quick-start's own value; visible and editable in the row). */
export const NEW_HEAD_FLANGE_MM = 50;

/**
 * The stack with one new element of `type` added (the "Add element" picker, ADR-0098): sized like the nearest shell
 * (`newShell` + `withType`, so a cone gets a small end, a head gets a straight flange). A skirt goes first (it stands
 * at the base), a head last, anything else just before a closing head (so a cone or shell lands between the heads),
 * else at the end.
 */
export function addElement(
  elements: readonly Element[],
  type: ElementType,
  id: string,
  /** Material of a new skirt when the vessel is not carbon steel (`supportSpecOf`, ADR-0117). */
  skirtSpecId?: string | undefined,
): { elements: Element[]; index: number } {
  const base = withType(newShell(id, elements), type);
  const isHead = HEADS.includes(type);
  if (isHead && base.straightFlange === undefined) base.straightFlange = NEW_HEAD_FLANGE_MM;
  if (type === 'skirt' && skirtSpecId !== undefined) base.materialSpecId = skirtSpecId;
  const last = elements[elements.length - 1];
  const index =
    type === 'skirt'
      ? 0
      : isHead || !last || !HEADS.includes(last.type) || elements.length === 1
        ? elements.length
        : elements.length - 1;
  return { elements: [...elements.slice(0, index), base, ...elements.slice(index)], index };
}

/** Kernel diagnostics of the body by element id and field (`body.elements.<i>.<field>` paths, KERNEL §16.6). */
export function elementDiagnostics(
  diagnostics: readonly Diagnostic[],
  elements: readonly Element[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = /^body\.elements\.(\d+)(?:\.(.*))?$/.exec(d.path ?? '');
    if (!m) continue;
    const e = elements[Number(m[1])];
    if (!e) continue;
    // A head's own paths are `<field>` (or `head.<field>` from the stack); anything else lands on the type.
    const tail = (m[2] ?? '').replace(/^head\./, '').replace(/\.$/, '');
    const field = [
      'diameter',
      'diameter2',
      'thickness',
      'length',
      'straightFlange',
      'crownRadius',
      'knuckleRadius',
    ].includes(tail)
      ? tail
      : 'type';
    const byField = out.get(e.id) ?? new Map<string, string>();
    if (!byField.has(field)) byField.set(field, d.message);
    out.set(e.id, byField);
  }
  return out;
}

export interface ElementColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  orientation: 'vertical' | 'horizontal';
  /** Plate specs offered in the material column. */
  plateSpecs: readonly MaterialSpec[];
  /** Name of the plate form-default, shown in empty material cells. */
  formDefaultName: string | undefined;
  layout: BodyLayout | null;
  /** Evaluated `<elementId>:element` lines by element id. */
  lines: ReadonlyMap<string, EvaluatedLine>;
  /** From `elementDiagnostics`. */
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Opens the quick-thickness helper (PRD §15) for a row; without it the thickness cell has no button. */
  onCalculate?: ((row: Element) => void) | undefined;
}

const typeName = (type: ElementType) => t(`element.${type}` as StringKey);

export const ELEMENT_TYPE_OPTIONS: readonly SelectOption[] = ELEMENT_TYPES.map((type) => ({
  value: type,
  label: typeName(type),
  aliases: [
    type,
    type.replace(/^head-/, ''),
    ...(type === 'head-ellip' ? ['2:1', 'ellipsoidal', 'SE'] : []),
    ...(type === 'head-tori' ? ['torispherical', 'F&D', 'TS'] : []),
    ...(type === 'head-hemi' ? ['hemi', 'HS'] : []),
  ],
}));

const BASIS_OPTIONS: readonly SelectOption[] = [
  { value: 'ID', label: 'ID', aliases: ['inside', 'i.d.'] },
  { value: 'OD', label: 'OD', aliases: ['outside', 'o.d.'] },
];

/** Column order of the Elements table. */
export const COLUMN_ORDER = [
  'type',
  'diameterBasis',
  'diameter',
  'thickness',
  'length',
  'straightFlange',
  'diameter2',
  'crownRadius',
  'knuckleRadius',
  'from',
  'to',
  'weight',
  'material',
] as const;

export function elementColumns(o: ElementColumnsOptions): Column<Element>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: Element, field: string) => o.kernel.get(row.id)?.get(field);
  const lengthCol = (
    field: 'diameter' | 'thickness' | OptionalField,
    spec: {
      header: StringKey;
      description?: StringKey;
      width: number;
      aliases?: readonly string[];
      required?: boolean;
    },
  ): Column<Element> => {
    const col = quantityColumn<Element>({
      id: field,
      field,
      header: t(spec.header),
      ...(spec.description && { description: t(spec.description) }),
      width: spec.width,
      quantity: field === 'thickness' ? 'thickness' : 'length',
      unitSystem,
      ...(rounding && { rounding }),
      ...(spec.aliases && { aliases: spec.aliases }),
      validate: (value, row) => {
        if (spec.required) {
          if (typeof value !== 'number' || !(value > 0)) return t('quickstart.error.positive');
        } else {
          const f = field as OptionalField;
          if (value !== null && !uses(row.type, f)) {
            return tf('elements.error.notUsed', {
              type: typeName(row.type).toLowerCase(),
              field: t(spec.header).toLowerCase(),
            });
          }
          if (value === null && f === 'diameter2' && row.type === 'cone') return t('elements.error.cone');
          if (value === null && f === 'length' && NEEDS_LENGTH.includes(row.type)) {
            return tf('elements.error.length', { type: typeName(row.type).toLowerCase() });
          }
        }
        return kernel(row, field);
      },
    });
    return {
      ...col,
      // Required numbers: cleared → 0 (shown as an error). Optional ones: cleared → key removed.
      set: (row, value: CellValue) => {
        if (typeof value === 'number') return { ...row, [field]: value };
        if (spec.required) return { ...row, [field]: 0 };
        const { [field]: _drop, ...rest } = row;
        return rest as Element;
      },
    };
  };

  const specOptions: SelectOption[] = o.plateSpecs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));
  const position = (row: Element) => o.layout?.elements.find((l) => l.elementId === row.id);
  const fmtLen = (v: number) => display(v, 'length', unitSystem, rounding ? { rounding } : {}).text;
  const positionDescription = t(
    o.orientation === 'vertical'
      ? 'elements.col.positionDescriptionVertical'
      : 'elements.col.positionDescriptionHorizontal',
  );
  const positionBasis = (row: Element) => {
    const l = position(row);
    return l
      ? tf('elements.basis.position', {
          type: typeName(row.type),
          from: fmtLen(l.start),
          to: fmtLen(l.end),
          unit: unitLabel('length', unitSystem),
        })
      : undefined;
  };

  const columns: Column<Element>[] = [
    {
      ...selectColumn<Element>({
        id: 'type',
        field: 'type',
        header: t('elements.col.type'),
        width: 152,
        options: ELEMENT_TYPE_OPTIONS,
        required: true,
        aliases: ['type', 'element type', 'item'],
        validate: (_v, row) => kernel(row, 'type'),
      }),
      set: (row, value) => (typeof value === 'string' ? withType(row, value as ElementType) : row),
    },
    {
      ...selectColumn<Element>({
        id: 'diameterBasis',
        field: 'diameterBasis',
        header: t('elements.col.basis'),
        description: t('elements.col.basisDescription'),
        width: 56,
        options: BASIS_OPTIONS,
        required: true,
      }),
      set: (row, value) => (value === 'ID' || value === 'OD' ? { ...row, diameterBasis: value } : row),
    },
    lengthCol('diameter', {
      header: 'elements.col.diameter',
      width: 84,
      required: true,
      aliases: ['dia', 'd', 'id', 'od'],
    }),
    lengthCol('diameter2', {
      header: 'elements.col.diameter2',
      description: 'elements.col.diameter2Description',
      width: 80,
      aliases: ['d2', 'small end', 'end diameter'],
    }),
    {
      ...lengthCol('thickness', {
        header: 'elements.col.thickness',
        description: 'elements.col.thicknessDescription',
        width: 80,
        required: true,
        aliases: ['t', 'thk'],
      }),
      // Filled from the pressure and temperature in the equipment list (ADR-0138).
      mark: (row) => (row.autoThickness ? { sign: '*', label: t('list.preliminary') } : undefined),
      basis: (row) => row.autoThickness || undefined,
      ...(o.onCalculate && {
        action: {
          label: t('helper.open'),
          available: (row: Element) => thicknessHelperGeometry(row).ok,
          active: (row: Element) => row.thicknessFromHelper !== undefined,
          activeLabel: t('helper.openActive'),
          run: o.onCalculate,
        },
      }),
    },
    lengthCol('length', {
      header: 'elements.col.length',
      description: 'elements.col.lengthDescription',
      width: 88,
      aliases: ['l', 'height', 'h'],
    }),
    lengthCol('straightFlange', {
      header: 'elements.col.straightFlange',
      description: 'elements.col.straightFlangeDescription',
      width: 84,
      aliases: ['sf'],
    }),
    lengthCol('crownRadius', {
      header: 'elements.col.crownRadius',
      description: 'elements.col.crownRadiusDescription',
      width: 76,
      aliases: ['rc', 'crown radius'],
    }),
    lengthCol('knuckleRadius', {
      header: 'elements.col.knuckleRadius',
      description: 'elements.col.knuckleRadiusDescription',
      width: 76,
      aliases: ['rk', 'knuckle radius'],
    }),
    {
      ...selectColumn<Element>({
        id: 'material',
        field: 'materialSpecId',
        header: t('elements.col.material'),
        description: t('elements.col.materialDescription'),
        width: 176,
        options: specOptions,
        aliases: ['moc', 'spec'],
      }),
      format: (value) =>
        typeof value === 'string'
          ? (specOptions.find((s) => s.value === value)?.label ?? value)
          : o.formDefaultName
            ? tf('elements.formDefaultNamed', { name: o.formDefaultName })
            : t('elements.formDefault'),
      set: (row, value) => {
        if (typeof value === 'string' && value !== '') return { ...row, materialSpecId: value };
        const { materialSpecId: _drop, ...rest } = row;
        return rest as Element;
      },
    },
    computedColumn<Element>({
      id: 'from',
      header: t('elements.col.from'),
      unit: unitLabel('length', unitSystem),
      description: positionDescription,
      width: 76,
      get: (row) => position(row)?.start ?? null,
      format: (v) => (typeof v === 'number' ? fmtLen(v) : '—'),
      basis: positionBasis,
    }),
    computedColumn<Element>({
      id: 'to',
      header: t('elements.col.to'),
      unit: unitLabel('length', unitSystem),
      description: positionDescription,
      width: 76,
      get: (row) => position(row)?.end ?? null,
      format: (v) => (typeof v === 'number' ? fmtLen(v) : '—'),
      basis: positionBasis,
    }),
    computedColumn<Element>({
      id: 'weight',
      header: t('elements.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('elements.col.weightDescription'),
      width: 84,
      get: (row) => o.lines.get(row.id)?.finishedKg ?? null,
      format: (v) =>
        typeof v === 'number' ? display(v, 'itemMass', unitSystem, rounding ? { rounding } : {}).text : '—',
      basis: (row) => o.lines.get(row.id)?.basis,
    }),
  ];
  // Dimensions in datasheet order, computed values next, material last.
  return layOut(
    COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!),
    {
      pinned: ['weight', 'material'],
      used: Object.fromEntries(
        (Object.keys(FIELD_USE) as OptionalField[]).map((f) => [f, (row: Element) => uses(row.type, f)]),
      ),
    },
  );
}
