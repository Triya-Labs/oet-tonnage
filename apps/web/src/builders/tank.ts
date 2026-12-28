// Tank tab model (PRD §10, KERNEL §7, ADR-0077): shell, courses, bottom, roof, roof structure, curb angle, wind
// girders, stairway or ladder and roof handrail as EditableTable rows. The body's single objects (shell, bottom,
// roof …) are shown as one-row tables with a stable id; the lists (courses, wind girders) get the kernel's line
// ids (`<eq>:course:<i>`, `<eq>:wind-girder:<i>`) so a hovered row lights the same part of the sketch. Every cell
// edit is written back into the body: a cleared optional cell removes the key (never null), a cleared required
// number becomes 0 and shows its error. Plate counts, areas and weights are the kernel's; nothing here weighs.
import {
  display,
  tankBottom,
  tankCourseLineId,
  tankCourses,
  tankCurbAngleLineId,
  tankRoof,
  tankRoofLineId,
  tankShellHeightMm,
  tankStairsLineId,
  tankWindGirderLineId,
  unitLabel,
  type Diagnostic,
  type EvaluatedLine,
  type MaterialSpec,
  type ProjectDoc,
  type RoundingTable,
  type TankBody,
  type TankRoofStructureDefault,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import {
  checkboxColumn,
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';
import { decimalColumn } from './sectionTable';

/** The tank body of an equipment, else null. */
export const tankBodyOf = (e: { body: { kind: string } }): TankBody | null =>
  e.body.kind === 'tank' ? (e.body as TankBody) : null;

// ── product choices (ADR-0077, review issue) ─────────────────────────────────────────────────────

/** Slope a cone roof gets when its type is chosen without one: 1:16, the API 650 minimum (rise over run). */
export const DEFAULT_ROOF_SLOPE = 1 / 16;
/** Span of a roof handrail that is ticked on, degrees (all the way round). */
export const DEFAULT_ROOF_HANDRAIL_SPAN_DEG = 360;
/** Count of a roof-structure row that is ticked on; the user enters the real count. */
export const DEFAULT_ROOF_PART_COUNT = 1;

// ── generic helpers ──────────────────────────────────────────────────────────────────────────────

interface Common {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
}
const roundingOpt = (o: Common) => (o.rounding ? { rounding: o.rounding } : {});
const fmt = (o: Common, v: number, q: 'length' | 'area' | 'itemMass' | 'thickness' = 'length') =>
  display(v, q, o.unitSystem, roundingOpt(o)).text;

const without = <R extends object>(row: R, field: string): R => {
  const { [field]: _drop, ...rest } = row as Record<string, unknown>;
  return rest as R;
};

/** Kernel diagnostics by body path with `body.` stripped (`roof.slope`, `windGirders.0.sectionId`). */
export function tankDiagnostics(diagnostics: readonly Diagnostic[]): {
  byPath: Map<string, string>;
  checks: string[];
} {
  const byPath = new Map<string, string>();
  const checks: string[] = [];
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    if (!/^(tank\.|evaluate\.builder-missing)/.test(d.code) && !(d.path ?? '').startsWith('body.')) continue;
    const path = (d.path ?? '').replace(/^body\./, '');
    if (path !== '' && !byPath.has(path)) byPath.set(path, d.message);
    if (!checks.includes(d.message)) checks.push(d.message);
  }
  return { byPath, checks: checks.slice(0, 6) };
}

/** The evaluated lines of one row: the line with that id and its sub-lines `<id>:…`. */
export function rowLines(lines: readonly EvaluatedLine[], rowId: string): EvaluatedLine[] {
  return lines.filter((l) => l.id === rowId || l.id.startsWith(`${rowId}:`));
}

export interface RowWeight {
  kg: number;
  orderedKg?: number;
  basis: string;
}

/** Σ finished kg of a row's lines with the basis tooltip, or null when it has none. */
export function rowWeight(lines: readonly EvaluatedLine[], rowId: string, o: Common): RowWeight | null {
  const own = rowLines(lines, rowId);
  if (own.length === 0) return null;
  const kg = own.reduce((s, l) => s + l.finishedKg, 0);
  const ordered = own.every((l) => l.orderedKg !== undefined)
    ? own.reduce((s, l) => s + (l.orderedKg ?? 0), 0)
    : undefined;
  const basis =
    own.length === 1
      ? own[0]!.basis
      : own
          .map(
            (l) => `${l.label}: ${fmt(o, l.finishedKg, 'itemMass')} ${unitLabel('itemMass', o.unitSystem)}`,
          )
          .join('; ');
  return { kg, ...(ordered !== undefined && { orderedKg: ordered }), basis };
}

function weightColumn<R extends { id: string }>(
  o: Common & { lines: readonly EvaluatedLine[] },
  id = 'weight',
): Column<R> {
  return computedColumn<R>({
    id,
    header: t('tank.col.weight'),
    unit: unitLabel('itemMass', o.unitSystem),
    description: t('tank.col.weightHelp'),
    width: 92,
    get: (row) => rowWeight(o.lines, row.id, o)?.kg ?? null,
    format: (v) => (typeof v === 'number' ? fmt(o, v, 'itemMass') : '—'),
    basis: (row) => rowWeight(o.lines, row.id, o)?.basis,
  });
}

/** A length or thickness: required (cleared → 0, error) or optional (cleared → key removed). */
function lengthColumn<R extends { id: string }>(
  o: Common,
  spec: {
    id: string;
    header: StringKey;
    description?: StringKey;
    width: number;
    quantity: 'length' | 'thickness' | 'linearMass';
    get: (row: R) => number | null;
    set: (row: R, value: number | undefined) => R;
    required?: boolean;
    /** Optional value that may be 0 (a rate: kg/m). */
    allowZero?: boolean;
    unused?: (row: R) => string | undefined;
    kernel?: (row: R) => string | undefined;
    aliases?: readonly string[];
  },
): Column<R> {
  const col = quantityColumn<R>({
    id: spec.id,
    field: 'id' as never,
    header: t(spec.header),
    ...(spec.description && { description: t(spec.description, unitVars(o.unitSystem)) }),
    width: spec.width,
    quantity: spec.quantity,
    unitSystem: o.unitSystem,
    ...roundingOpt(o),
    ...(spec.aliases && { aliases: spec.aliases }),
    validate: (value, row) => {
      if (spec.required) {
        if (typeof value !== 'number' || !(value > 0)) return t('quickstart.error.positive');
      } else if (value !== null) {
        const unused = spec.unused?.(row);
        if (unused) return unused;
        if (typeof value === 'number' && (spec.allowZero ? value < 0 : !(value > 0)))
          return t(spec.allowZero ? 'tank.error.notNegative' : 'quickstart.error.positive');
      }
      return spec.kernel?.(row);
    },
  });
  return {
    ...col,
    get: (row) => spec.get(row),
    set: (row, v) => spec.set(row, typeof v === 'number' ? v : spec.required ? 0 : undefined),
  };
}

/** A non-negative number that is not a length (kg/m, turns): cleared → key removed. */
function plainColumn<R extends { id: string }>(spec: {
  id: string;
  header: StringKey;
  description?: StringKey;
  unit?: string;
  width: number;
  get: (row: R) => number | null;
  set: (row: R, value: number | undefined) => R;
  above?: number;
  unused?: (row: R) => string | undefined;
  kernel?: (row: R) => string | undefined;
}): Column<R> {
  return decimalColumn<R>({
    id: spec.id,
    header: t(spec.header),
    ...(spec.unit && { unit: spec.unit }),
    ...(spec.description && { description: t(spec.description) }),
    width: spec.width,
    ...(spec.above !== undefined ? { above: spec.above } : { min: 0 }),
    get: (row) => spec.get(row),
    set: (row, v) => spec.set(row, typeof v === 'number' ? v : undefined),
    validate: (value, row) => {
      if (value !== null) {
        const unused = spec.unused?.(row);
        if (unused) return unused;
      }
      return spec.kernel?.(row);
    },
  });
}

/** A section designation typed as text; checked against the loaded `section.*` datasets. */
function sectionColumn<R extends { id: string }>(
  o: {
    sectionKnown: (designation: string) => boolean | undefined;
    sections?: readonly SelectOption[] | undefined;
  },
  spec: {
    id: string;
    header: StringKey;
    description?: StringKey;
    width: number;
    get: (row: R) => string | undefined;
    set: (row: R, value: string | undefined) => R;
    /** Cell text when the designation is empty. */
    empty: (row: R) => string;
    unused?: (row: R) => string | undefined;
    kernel?: (row: R) => string | undefined;
    needed?: (row: R) => string | undefined;
  },
): Column<R> {
  return {
    id: spec.id,
    header: t(spec.header),
    kind: 'text',
    width: spec.width,
    aliases: ['section', 'angle', 'designation'],
    ...(o.sections && { suggestions: o.sections }),
    ...(spec.description && { description: t(spec.description) }),
    get: (row) => spec.get(row) ?? null,
    set: (row, v) => spec.set(row, typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined),
    format: (v, row) => (typeof v === 'string' && v !== '' ? v : spec.empty(row)),
    validate: (value, row) => {
      if (typeof value === 'string' && value !== '') {
        const unused = spec.unused?.(row);
        if (unused) return unused;
        if (o.sectionKnown(value) === false) return tf('tank.error.sectionUnknown', { designation: value });
      } else {
        const needed = spec.needed?.(row);
        if (needed) return needed;
      }
      return spec.kernel?.(row);
    },
  };
}

function specOptions(specs: readonly MaterialSpec[]): SelectOption[] {
  return specs.map((s) => ({ value: s.id, label: s.name, aliases: [s.id, ...s.aliases] }));
}

function materialColumn<R extends { id: string }>(
  specs: readonly MaterialSpec[],
  spec: {
    defaultLabel: string;
    get: (row: R) => string | undefined;
    set: (row: R, id: string | undefined) => R;
  },
): Column<R> {
  const options = specOptions(specs);
  return {
    ...selectColumn<R>({
      id: 'material',
      field: 'id' as never,
      header: t('tank.col.material'),
      description: t('tank.col.materialHelp'),
      width: 176,
      options,
      aliases: ['moc', 'spec', 'material'],
    }),
    get: (row) => spec.get(row) ?? null,
    format: (value) =>
      typeof value === 'string'
        ? (options.find((s) => s.value === value)?.label ?? value)
        : spec.defaultLabel,
    set: (row, value) => spec.set(row, typeof value === 'string' && value !== '' ? value : undefined),
  };
}

function fittedColumn<R extends { id: string; fitted: boolean }>(): Column<R> {
  return {
    ...checkboxColumn<R>({
      id: 'fitted',
      field: 'fitted' as never,
      header: t('tank.col.fitted'),
      description: t('tank.col.fittedHelp'),
      width: 72,
    }),
    set: (row, v) => ({ ...row, fitted: v === true }),
  };
}

/** Lap allowance, shown in % (stored as a fraction); empty → the project's allowance. */
function lapColumn<R extends { id: string }>(
  projectPct: number,
  spec: {
    get: (row: R) => number | undefined;
    set: (row: R, v: number | undefined) => R;
    kernel?: (row: R) => string | undefined;
  },
): Column<R> {
  const col = decimalColumn<R>({
    id: 'lapPct',
    header: t('tank.col.lap'),
    unit: '%',
    description: t('tank.col.lapHelp'),
    width: 84,
    min: 0,
    max: 100,
    get: (row) => {
      const v = spec.get(row);
      return v === undefined ? null : Math.round(v * 1e6) / 1e4;
    },
    set: (row, v) => spec.set(row, typeof v === 'number' ? v / 100 : undefined),
    validate: (_v, row) => spec.kernel?.(row),
  });
  return {
    ...col,
    format: (v) =>
      typeof v === 'number' ? String(v) : tf('tank.lapProject', { pct: Math.round(projectPct * 1e4) / 1e2 }),
  };
}

// ── shell ────────────────────────────────────────────────────────────────────────────────────────

export interface ShellRow {
  id: string;
  diameter: number;
  plateLength: number;
}
export const SHELL_ROW_ID = 'shell';
export const shellRow = (b: TankBody): ShellRow => ({
  id: SHELL_ROW_ID,
  diameter: b.diameter,
  plateLength: b.plateLength,
});
export const withShellRow = (b: TankBody, r: ShellRow): TankBody => ({
  ...b,
  diameter: r.diameter,
  plateLength: r.plateLength,
});

export interface ShellColumnsOptions extends Common {
  kernel: ReadonlyMap<string, string>;
  lines: readonly EvaluatedLine[];
  body: TankBody;
  equipmentId: string;
}

export function shellColumns(o: ShellColumnsOptions): Column<ShellRow>[] {
  const courses = tankCourses(o.body);
  const plates = courses.reduce((s, c) => s + c.plateCount, 0);
  const courseKg = () => {
    let kg = 0;
    let any = false;
    for (let i = 0; i < o.body.courses.length; i++) {
      const w = rowWeight(o.lines, tankCourseLineId(o.equipmentId, i), o);
      if (w) {
        kg += w.kg;
        any = true;
      }
    }
    return any ? kg : null;
  };
  return [
    lengthColumn<ShellRow>(o, {
      id: 'diameter',
      header: 'tank.col.diameter',
      description: 'tank.col.diameterHelp',
      width: 110,
      quantity: 'length',
      required: true,
      get: (r) => r.diameter,
      set: (r, v) => ({ ...r, diameter: v ?? 0 }),
      kernel: () => o.kernel.get('diameter'),
      aliases: ['id', 'd', 'diameter'],
    }),
    lengthColumn<ShellRow>(o, {
      id: 'plateLength',
      header: 'tank.col.plateLength',
      description: 'tank.col.plateLengthHelp',
      width: 110,
      quantity: 'length',
      required: true,
      get: (r) => r.plateLength,
      set: (r, v) => ({ ...r, plateLength: v ?? 0 }),
      kernel: () => o.kernel.get('plateLength'),
      aliases: ['plate', 'plate length'],
    }),
    computedColumn<ShellRow>({
      id: 'height',
      header: t('tank.col.shellHeight'),
      unit: unitLabel('length', o.unitSystem),
      description: t('tank.col.shellHeightHelp'),
      width: 100,
      get: () => tankShellHeightMm(o.body),
      format: (v) => (typeof v === 'number' ? fmt(o, v) : '—'),
      basis: () =>
        tf('tank.basis.shellHeight', {
          n: o.body.courses.length,
          h: fmt(o, tankShellHeightMm(o.body)),
          unit: unitLabel('length', o.unitSystem),
        }),
    }),
    computedColumn<ShellRow>({
      id: 'plates',
      header: t('tank.col.shellPlates'),
      description: t('tank.col.shellPlatesHelp'),
      width: 84,
      get: () => plates,
      format: (v) => (typeof v === 'number' ? String(v) : '—'),
      basis: () => tf('tank.basis.shellPlates', { n: plates, courses: courses.length }),
    }),
    computedColumn<ShellRow>({
      id: 'weight',
      header: t('tank.col.weight'),
      unit: unitLabel('itemMass', o.unitSystem),
      description: t('tank.col.shellWeightHelp'),
      width: 92,
      get: courseKg,
      format: (v) => (typeof v === 'number' ? fmt(o, v, 'itemMass') : '—'),
      basis: () => t('tank.basis.shellWeight'),
    }),
  ];
}

// ── courses ──────────────────────────────────────────────────────────────────────────────────────

export type Course = TankBody['courses'][number];
export type CourseRow = Course & { id: string };

/** Rows of the course table, bottom course first, ids the kernel's line ids. */
export const courseRows = (equipmentId: string, b: TankBody): CourseRow[] =>
  b.courses.map((c, i) => ({ id: tankCourseLineId(equipmentId, i), ...c }));

/** The courses of the rows; an empty list keeps `previous` (a tank has at least one course). */
export function coursesOf(rows: readonly CourseRow[], previous: TankBody['courses']): TankBody['courses'] {
  if (rows.length === 0) return previous;
  return rows.map(({ id: _id, ...c }) => c);
}

/** A new course like the top one (same height, thickness and material). */
export function newCourse(b: TankBody): Course {
  const top = b.courses[b.courses.length - 1];
  return top ? { ...top } : { height: 2400, thickness: 6 };
}

export interface CourseColumnsOptions extends Common {
  specs: readonly MaterialSpec[];
  formDefaultName: string | undefined;
  body: TankBody;
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
}

export function courseColumns(o: CourseColumnsOptions): Column<CourseRow>[] {
  const geo = tankCourses(o.body);
  const idx = (row: CourseRow) => Number(/:course:(\d+)$/.exec(row.id)?.[1] ?? -1);
  const at = (row: CourseRow) => geo[idx(row)];
  const kernel = (row: CourseRow, field: string) => o.kernel.get(`courses.${idx(row)}.${field}`);
  const len = unitLabel('length', o.unitSystem);
  const mass = unitLabel('itemMass', o.unitSystem);
  return [
    computedColumn<CourseRow>({
      id: 'course',
      header: t('tank.col.course'),
      description: t('tank.col.courseHelp'),
      width: 64,
      get: (row) => idx(row) + 1,
      format: (v) => (typeof v === 'number' && v > 0 ? String(v) : '—'),
      basis: () => undefined,
    }),
    lengthColumn<CourseRow>(o, {
      id: 'height',
      header: 'tank.col.courseHeight',
      description: 'tank.col.courseHeightHelp',
      width: 90,
      quantity: 'length',
      required: true,
      get: (r) => r.height,
      set: (r, v) => ({ ...r, height: v ?? 0 }),
      kernel: (r) => kernel(r, 'height'),
      aliases: ['height', 'h'],
    }),
    lengthColumn<CourseRow>(o, {
      id: 'thickness',
      header: 'tank.col.courseThickness',
      description: 'tank.col.courseThicknessHelp',
      width: 90,
      quantity: 'thickness',
      required: true,
      get: (r) => r.thickness,
      set: (r, v) => ({ ...r, thickness: v ?? 0 }),
      kernel: (r) => kernel(r, 'thickness'),
      aliases: ['t', 'thk', 'thickness'],
    }),
    computedColumn<CourseRow>({
      id: 'from',
      header: t('tank.col.from'),
      unit: len,
      description: t('tank.col.fromHelp'),
      width: 80,
      get: (row) => at(row)?.bottomMm ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v) : '—'),
      basis: (row) => {
        const c = at(row);
        return c
          ? tf('tank.basis.courseSpan', {
              n: idx(row) + 1,
              from: fmt(o, c.bottomMm),
              to: fmt(o, c.topMm),
              unit: len,
            })
          : undefined;
      },
    }),
    computedColumn<CourseRow>({
      id: 'to',
      header: t('tank.col.to'),
      unit: len,
      description: t('tank.col.fromHelp'),
      width: 80,
      get: (row) => at(row)?.topMm ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v) : '—'),
      basis: (row) => {
        const c = at(row);
        return c
          ? tf('tank.basis.courseSpan', {
              n: idx(row) + 1,
              from: fmt(o, c.bottomMm),
              to: fmt(o, c.topMm),
              unit: len,
            })
          : undefined;
      },
    }),
    computedColumn<CourseRow>({
      id: 'plates',
      header: t('tank.col.plates'),
      description: t('tank.col.platesHelp'),
      width: 72,
      get: (row) => at(row)?.plateCount ?? null,
      format: (v) => (typeof v === 'number' ? String(v) : '—'),
      basis: (row) => {
        const c = at(row);
        return c
          ? tf('tank.basis.plates', {
              dm: fmt(o, c.meanDiameterMm),
              plate: fmt(o, o.body.plateLength),
              n: c.plateCount,
              unit: len,
            })
          : undefined;
      },
    }),
    computedColumn<CourseRow>({
      id: 'weight',
      header: t('tank.col.weight'),
      unit: mass,
      description: t('tank.col.courseWeightHelp'),
      width: 92,
      get: (row) => rowWeight(o.lines, row.id, o)?.kg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v, 'itemMass') : '—'),
      basis: (row) => rowWeight(o.lines, row.id, o)?.basis,
    }),
    computedColumn<CourseRow>({
      id: 'ordered',
      header: t('tank.col.ordered'),
      unit: mass,
      description: t('tank.col.orderedHelp'),
      width: 92,
      get: (row) => rowWeight(o.lines, row.id, o)?.orderedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v, 'itemMass') : '—'),
      basis: (row) => rowWeight(o.lines, row.id, o)?.basis,
    }),
    materialColumn<CourseRow>(o.specs, {
      defaultLabel: o.formDefaultName
        ? tf('elements.formDefaultNamed', { name: o.formDefaultName })
        : t('elements.formDefault'),
      get: (r) => r.materialSpecId,
      set: (r, id) => (id !== undefined ? { ...r, materialSpecId: id } : without(r, 'materialSpecId')),
    }),
  ];
}

// ── bottom ───────────────────────────────────────────────────────────────────────────────────────

export type BottomType = TankBody['bottom']['type'];
export const BOTTOM_TYPES: readonly BottomType[] = ['flat', 'double'];
export interface BottomRow {
  id: string;
  type: BottomType;
  annularWidth?: number;
  annularThickness?: number;
  sketchThickness: number;
  lapPct?: number;
  stiffenerSection?: string;
  stiffenerSpacing?: number;
}
export const bottomRowId = (eq: string) => `${eq}:bottom`;

export function bottomRow(eq: string, b: TankBody): BottomRow {
  const x = b.bottom;
  return {
    id: bottomRowId(eq),
    type: x.type,
    ...(x.annularWidth !== undefined && { annularWidth: x.annularWidth }),
    ...(x.annularThickness !== undefined && { annularThickness: x.annularThickness }),
    sketchThickness: x.sketchThickness,
    ...(x.lapPct !== undefined && { lapPct: x.lapPct }),
    ...(x.stiffeners && { stiffenerSection: x.stiffeners.sectionId, stiffenerSpacing: x.stiffeners.spacing }),
  };
}

/** A stiffener grid from two cells: neither → none; one → the other half is blank/0 and the cell shows its error. */
function gridOf(section: string | undefined, spacing: number | undefined) {
  if (section === undefined && spacing === undefined) return undefined;
  return { sectionId: section ?? '', spacing: spacing ?? 0 };
}

export function withBottomRow(b: TankBody, r: BottomRow): TankBody {
  const stiffeners = gridOf(r.stiffenerSection, r.stiffenerSpacing);
  const bottom: TankBody['bottom'] = {
    type: r.type,
    sketchThickness: r.sketchThickness,
    ...(r.annularWidth !== undefined && { annularWidth: r.annularWidth }),
    ...(r.annularThickness !== undefined && { annularThickness: r.annularThickness }),
    ...(stiffeners && { stiffeners }),
    ...(r.lapPct !== undefined && { lapPct: r.lapPct }),
  };
  return { ...b, bottom };
}

const BOTTOM_OPTIONS: readonly SelectOption[] = BOTTOM_TYPES.map((v) => ({
  value: v,
  label: t(`tank.bottom.${v}` as StringKey),
  aliases: [v],
}));

export interface BottomColumnsOptions extends Common {
  body: TankBody;
  lapPct: number;
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
}

export function bottomColumns(o: BottomColumnsOptions): Column<BottomRow>[] {
  const geo = tankBottom(o.body, { lapPct: o.lapPct });
  const k = (field: string) => () => o.kernel.get(`bottom.${field}`);
  const len = unitLabel('length', o.unitSystem);
  const gridHalf = (row: BottomRow) =>
    (row.stiffenerSection === undefined) !== (row.stiffenerSpacing === undefined)
      ? t('tank.error.gridBoth')
      : undefined;
  return [
    {
      ...selectColumn<BottomRow>({
        id: 'type',
        field: 'type',
        header: t('tank.col.bottomType'),
        description: t('tank.col.bottomTypeHelp'),
        width: 130,
        options: BOTTOM_OPTIONS,
        required: true,
        aliases: ['type'],
      }),
      set: (row, v) => (v === 'flat' || v === 'double' ? { ...row, type: v } : row),
    },
    lengthColumn<BottomRow>(o, {
      id: 'annularWidth',
      header: 'tank.col.annularWidth',
      description: 'tank.col.annularWidthHelp',
      width: 100,
      quantity: 'length',
      get: (r) => r.annularWidth ?? null,
      set: (r, v) => (v !== undefined ? { ...r, annularWidth: v } : without(r, 'annularWidth')),
      kernel: k('annularWidth'),
      aliases: ['annular width', 'w'],
    }),
    lengthColumn<BottomRow>(o, {
      id: 'annularThickness',
      header: 'tank.col.annularThickness',
      description: 'tank.col.annularThicknessHelp',
      width: 100,
      quantity: 'thickness',
      get: (r) => r.annularThickness ?? null,
      set: (r, v) => (v !== undefined ? { ...r, annularThickness: v } : without(r, 'annularThickness')),
      kernel: k('annularThickness'),
      aliases: ['annular thickness'],
    }),
    lengthColumn<BottomRow>(o, {
      id: 'sketchThickness',
      header: 'tank.col.sketchThickness',
      description: 'tank.col.sketchThicknessHelp',
      width: 100,
      quantity: 'thickness',
      required: true,
      get: (r) => r.sketchThickness,
      set: (r, v) => ({ ...r, sketchThickness: v ?? 0 }),
      kernel: k('sketchThickness'),
      aliases: ['sketch', 'sketch thickness'],
    }),
    lapColumn<BottomRow>(o.lapPct, {
      get: (r) => r.lapPct,
      set: (r, v) => (v !== undefined ? { ...r, lapPct: v } : without(r, 'lapPct')),
      kernel: k('lapPct'),
    }),
    sectionColumn<BottomRow>(o, {
      id: 'stiffenerSection',
      header: 'tank.col.stiffenerSection',
      description: 'tank.col.stiffenerSectionHelp',
      width: 130,
      get: (r) => r.stiffenerSection,
      set: (r, v) => (v !== undefined ? { ...r, stiffenerSection: v } : without(r, 'stiffenerSection')),
      empty: () => t('tank.none'),
      needed: gridHalf,
      kernel: k('stiffeners.sectionId'),
    }),
    lengthColumn<BottomRow>(o, {
      id: 'stiffenerSpacing',
      header: 'tank.col.stiffenerSpacing',
      description: 'tank.col.stiffenerSpacingHelp',
      width: 100,
      quantity: 'length',
      get: (r) => r.stiffenerSpacing ?? null,
      set: (r, v) => (v !== undefined ? { ...r, stiffenerSpacing: v } : without(r, 'stiffenerSpacing')),
      kernel: (r) => gridHalf(r) ?? o.kernel.get('bottom.stiffeners.spacing'),
      aliases: ['spacing', 'pitch'],
    }),
    computedColumn<BottomRow>({
      id: 'diameter',
      header: t('tank.col.bottomDiameter'),
      unit: len,
      description: t('tank.col.bottomDiameterHelp'),
      width: 100,
      get: () => geo.outsideDiameterMm,
      format: (v) => (typeof v === 'number' ? fmt(o, v) : '—'),
      basis: () =>
        tf('tank.basis.bottomDiameter', {
          d: fmt(o, o.body.diameter),
          t1: fmt(o, o.body.courses[0]?.thickness ?? 0),
          p: fmt(o, geo.projectionMm),
          db: fmt(o, geo.outsideDiameterMm),
          unit: len,
        }),
    }),
    {
      ...weightColumn<BottomRow>(o),
      // The bottom stiffeners are a separate line `<eq>:bottom-stiffeners`, summed here with the plates.
      get: (row) => bottomKg(o.lines, row.id, o)?.kg ?? null,
      basis: (row) => bottomKg(o.lines, row.id, o)?.basis,
    },
  ];
}

/** Bottom plates (`<eq>:bottom:*`) and the stiffeners (`<eq>:bottom-stiffeners`). */
function bottomKg(lines: readonly EvaluatedLine[], rowId: string, o: Common): RowWeight | null {
  const plates = rowWeight(lines, rowId, o);
  const stiff = rowWeight(lines, `${rowId}-stiffeners`, o);
  if (!plates && !stiff) return null;
  const parts = [plates, stiff].filter((x): x is RowWeight => x !== null);
  return {
    kg: parts.reduce((s, p) => s + p.kg, 0),
    basis: parts.map((p) => p.basis).join(' · '),
  };
}

// ── roof ─────────────────────────────────────────────────────────────────────────────────────────

export type RoofType = TankBody['roof']['type'];
export const ROOF_TYPES: readonly RoofType[] = ['cone-self', 'cone-supported', 'dome', 'flat'];
/** Roof fields and the roof types that use them (KERNEL §7.6). */
export const ROOF_FIELD_USE: Readonly<Record<'slope' | 'domeRadius' | 'stiffeners', readonly RoofType[]>> = {
  slope: ['cone-self', 'cone-supported'],
  domeRadius: ['dome'],
  stiffeners: ['flat'],
};
export interface RoofRow {
  id: string;
  type: RoofType;
  thickness: number;
  slope?: number;
  domeRadius?: number;
  lapPct?: number;
  stiffenerSection?: string;
  stiffenerSpacing?: number;
}
export const roofRowId = (eq: string) => `${eq}:roof`;

export function roofRow(eq: string, b: TankBody): RoofRow {
  const r = b.roof;
  return {
    id: roofRowId(eq),
    type: r.type,
    thickness: r.thickness,
    ...(r.slope !== undefined && { slope: r.slope }),
    ...(r.domeRadius !== undefined && { domeRadius: r.domeRadius }),
    ...(r.lapPct !== undefined && { lapPct: r.lapPct }),
    ...(r.stiffeners && { stiffenerSection: r.stiffeners.sectionId, stiffenerSpacing: r.stiffeners.spacing }),
  };
}

/** The row with a new type: fields the type does not use are dropped, the ones it needs are seeded (ADR-0077). */
export function withRoofType(row: RoofRow, type: RoofType, diameter: number): RoofRow {
  if (row.type === type) return row;
  let next: RoofRow = { ...row, type };
  if (!ROOF_FIELD_USE.slope.includes(type)) next = without(next, 'slope');
  if (!ROOF_FIELD_USE.domeRadius.includes(type)) next = without(next, 'domeRadius');
  if (!ROOF_FIELD_USE.stiffeners.includes(type))
    next = without(without(next, 'stiffenerSection'), 'stiffenerSpacing');
  if (ROOF_FIELD_USE.slope.includes(type) && next.slope === undefined) next.slope = DEFAULT_ROOF_SLOPE;
  if (type === 'dome' && next.domeRadius === undefined) next.domeRadius = diameter;
  return next;
}

export function withRoofRow(b: TankBody, r: RoofRow): TankBody {
  const stiffeners = gridOf(r.stiffenerSection, r.stiffenerSpacing);
  const roof: TankBody['roof'] = {
    ...b.roof,
    type: r.type,
    thickness: r.thickness,
  };
  delete roof.slope;
  delete roof.domeRadius;
  delete roof.lapPct;
  delete roof.stiffeners;
  if (r.slope !== undefined) roof.slope = r.slope;
  if (r.domeRadius !== undefined) roof.domeRadius = r.domeRadius;
  if (r.lapPct !== undefined) roof.lapPct = r.lapPct;
  if (stiffeners) roof.stiffeners = stiffeners;
  return { ...b, roof };
}

const ROOF_OPTIONS: readonly SelectOption[] = ROOF_TYPES.map((v) => ({
  value: v,
  label: t(`tank.roof.${v}` as StringKey),
  aliases: [v, v.replace('-', ' ')],
}));

export interface RoofColumnsOptions extends Common {
  body: TankBody;
  lapPct: number;
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
}

export function roofColumns(o: RoofColumnsOptions): Column<RoofRow>[] {
  const geo = tankRoof(o.body, { lapPct: o.lapPct });
  const k = (field: string) => () => o.kernel.get(`roof.${field}`);
  const len = unitLabel('length', o.unitSystem);
  const typeName = (type: RoofType) => t(`tank.roof.${type}` as StringKey).toLowerCase();
  const notUsed = (row: RoofRow, field: keyof typeof ROOF_FIELD_USE, header: StringKey) =>
    ROOF_FIELD_USE[field].includes(row.type)
      ? undefined
      : tf('tank.error.notUsed', { type: typeName(row.type), field: t(header).toLowerCase() });
  const gridHalf = (row: RoofRow) =>
    (row.stiffenerSection === undefined) !== (row.stiffenerSpacing === undefined)
      ? t('tank.error.gridBoth')
      : undefined;
  return [
    {
      ...selectColumn<RoofRow>({
        id: 'type',
        field: 'type',
        header: t('tank.col.roofType'),
        description: t('tank.col.roofTypeHelp'),
        width: 170,
        options: ROOF_OPTIONS,
        required: true,
        aliases: ['type', 'roof'],
      }),
      set: (row, v) =>
        typeof v === 'string' && (ROOF_TYPES as readonly string[]).includes(v)
          ? withRoofType(row, v as RoofType, o.body.diameter)
          : row,
    },
    lengthColumn<RoofRow>(o, {
      id: 'thickness',
      header: 'tank.col.roofThickness',
      description: 'tank.col.roofThicknessHelp',
      width: 90,
      quantity: 'thickness',
      required: true,
      get: (r) => r.thickness,
      set: (r, v) => ({ ...r, thickness: v ?? 0 }),
      kernel: k('thickness'),
      aliases: ['t', 'thk'],
    }),
    plainColumn<RoofRow>({
      id: 'slope',
      header: 'tank.col.slope',
      description: 'tank.col.slopeHelp',
      width: 84,
      above: 0,
      get: (r) => r.slope ?? null,
      set: (r, v) => (v !== undefined ? { ...r, slope: v } : without(r, 'slope')),
      unused: (r) => notUsed(r, 'slope', 'tank.col.slope'),
      kernel: k('slope'),
    }),
    lengthColumn<RoofRow>(o, {
      id: 'domeRadius',
      header: 'tank.col.domeRadius',
      description: 'tank.col.domeRadiusHelp',
      width: 100,
      quantity: 'length',
      get: (r) => r.domeRadius ?? null,
      set: (r, v) => (v !== undefined ? { ...r, domeRadius: v } : without(r, 'domeRadius')),
      unused: (r) => notUsed(r, 'domeRadius', 'tank.col.domeRadius'),
      kernel: k('domeRadius'),
      aliases: ['dome radius', 'rd'],
    }),
    lapColumn<RoofRow>(o.lapPct, {
      get: (r) => r.lapPct,
      set: (r, v) => (v !== undefined ? { ...r, lapPct: v } : without(r, 'lapPct')),
      kernel: k('lapPct'),
    }),
    sectionColumn<RoofRow>(o, {
      id: 'stiffenerSection',
      header: 'tank.col.stiffenerSection',
      description: 'tank.col.roofStiffenerHelp',
      width: 130,
      get: (r) => r.stiffenerSection,
      set: (r, v) => (v !== undefined ? { ...r, stiffenerSection: v } : without(r, 'stiffenerSection')),
      empty: () => t('tank.none'),
      unused: (r) => notUsed(r, 'stiffeners', 'tank.col.stiffenerSection'),
      needed: gridHalf,
      kernel: k('stiffeners.sectionId'),
    }),
    lengthColumn<RoofRow>(o, {
      id: 'stiffenerSpacing',
      header: 'tank.col.stiffenerSpacing',
      description: 'tank.col.stiffenerSpacingHelp',
      width: 100,
      quantity: 'length',
      get: (r) => r.stiffenerSpacing ?? null,
      set: (r, v) => (v !== undefined ? { ...r, stiffenerSpacing: v } : without(r, 'stiffenerSpacing')),
      unused: (r) => notUsed(r, 'stiffeners', 'tank.col.stiffenerSpacing'),
      kernel: (r) => gridHalf(r) ?? o.kernel.get('roof.stiffeners.spacing'),
      aliases: ['spacing', 'pitch'],
    }),
    computedColumn<RoofRow>({
      id: 'rise',
      header: t('tank.col.rise'),
      unit: len,
      description: t('tank.col.riseHelp'),
      width: 84,
      get: () => geo.riseMm ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v) : '—'),
      basis: () =>
        geo.riseMm === undefined
          ? undefined
          : tf('tank.basis.rise', { dr: fmt(o, geo.edgeDiameterMm), rise: fmt(o, geo.riseMm), unit: len }),
    }),
    computedColumn<RoofRow>({
      id: 'area',
      header: t('tank.col.roofArea'),
      unit: unitLabel('area', o.unitSystem),
      description: t('tank.col.roofAreaHelp'),
      width: 92,
      get: () => geo.plateAreaM2 ?? null,
      format: (v) => (typeof v === 'number' ? fmt(o, v, 'area') : '—'),
      basis: () =>
        geo.areaM2 === undefined || geo.plateAreaM2 === undefined
          ? undefined
          : tf('tank.basis.roofArea', {
              area: fmt(o, geo.areaM2, 'area'),
              lap: Math.round(geo.lapPct * 1e4) / 1e2,
              plate: fmt(o, geo.plateAreaM2, 'area'),
              unit: unitLabel('area', o.unitSystem),
            }),
    }),
    {
      ...weightColumn<RoofRow>(o),
      // Plates, stiffeners and (supported cone) the rafters, girders and columns hang under `<eq>:roof:`.
      header: t('tank.col.roofWeight'),
      description: t('tank.col.roofWeightHelp'),
    },
  ];
}

// ── roof structure (supported cone) ──────────────────────────────────────────────────────────────

export type RoofPart = 'rafters' | 'girders' | 'columns';
export const ROOF_PARTS: readonly RoofPart[] = ['rafters', 'girders', 'columns'];
export interface RoofPartRow {
  id: string;
  part: RoofPart;
  fitted: boolean;
  sectionId?: string;
  count?: number;
  length?: number;
}
export const roofPartRowId = (eq: string, part: RoofPart) => tankRoofLineId(eq, part);

export function roofPartRows(eq: string, b: TankBody): RoofPartRow[] {
  return ROOF_PARTS.map((part): RoofPartRow => {
    const x = b.roof[part];
    return x
      ? {
          id: roofPartRowId(eq, part),
          part,
          fitted: true,
          sectionId: x.sectionId,
          count: x.count,
          ...(x.length !== undefined && { length: x.length }),
        }
      : { id: roofPartRowId(eq, part), part, fitted: false };
  });
}

/**
 * The body with one roof-structure row written back; ticking Fitted seeds a blank section and the member count
 * (`seedCount`, the IS 803 default of the kernel's `tankDefaultRoofStructure` when it has one, else one member).
 * An entered count is kept; the seed is never applied by itself, only when the row is ticked on.
 */
export function withRoofPartRow(b: TankBody, r: RoofPartRow, seedCount?: number): TankBody {
  const roof = { ...b.roof };
  delete roof[r.part];
  if (r.fitted)
    roof[r.part] = {
      sectionId: r.sectionId ?? '',
      count: r.count ?? (seedCount !== undefined && seedCount >= 1 ? seedCount : DEFAULT_ROOF_PART_COUNT),
      ...(r.length !== undefined && { length: r.length }),
    };
  return { ...b, roof };
}

/**
 * The Roof structure hint: the table's help plus, when the kernel has the IS 803 default for this diameter, the
 * counts it gives and its warnings (ADR-0073). The counts are the kernel's; nothing is computed here.
 */
export function roofStructureHint(
  def: TankRoofStructureDefault | undefined,
  diameterMm: number,
  unitSystem: UnitSystem,
  rounding?: RoundingTable,
): string {
  const base = t('tank.roofStructure.hint');
  if (!def) return base;
  const warnings = def.diagnostics.map((d) => d.message).join(' ');
  if (!def.counts) return warnings ? `${base} ${warnings}` : base;
  const dia = display(diameterMm, 'length', unitSystem, rounding ? { rounding } : {}).text;
  const text = tf('tank.roofStructure.default', {
    d: dia,
    unit: unitLabel('length', unitSystem),
    rafters: String(def.counts.rafters),
    girders: String(def.counts.girders),
    columns: String(def.counts.columns),
  });
  return [base, text, warnings].filter((x) => x !== '').join(' ');
}

export interface RoofPartColumnsOptions extends Common {
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
  body: TankBody;
}

export function roofPartColumns(o: RoofPartColumnsOptions): Column<RoofPartRow>[] {
  const kernel = (row: RoofPartRow, field: string) =>
    o.kernel.get(`roof.${row.part}.${field}`) ?? o.kernel.get(`roof.${row.part}`);
  const notFitted = (row: RoofPartRow, value: CellValue) =>
    !row.fitted && value !== null ? t('exchanger.error.notFitted') : undefined;
  return [
    {
      id: 'item',
      kind: 'text',
      header: t('tank.col.item'),
      width: 120,
      get: (row) => t(`tank.roofPart.${row.part}` as StringKey),
    },
    fittedColumn<RoofPartRow>(),
    {
      ...sectionColumn<RoofPartRow>(o, {
        id: 'sectionId',
        header: 'tank.col.section',
        description: 'tank.col.partSectionHelp',
        width: 150,
        get: (r) => r.sectionId || undefined,
        set: (r, v) => (v !== undefined ? { ...r, sectionId: v } : without(r, 'sectionId')),
        empty: (r) => (r.fitted ? t('tank.error.sectionNeeded') : '—'),
        kernel: (r) => kernel(r, 'sectionId'),
      }),
      validate: (value, row) => {
        if (!row.fitted) return notFitted(row, value);
        if (typeof value !== 'string' || value === '') return t('tank.error.sectionNeeded');
        if (o.sectionKnown(value) === false) return tf('tank.error.sectionUnknown', { designation: value });
        return kernel(row, 'sectionId');
      },
    },
    {
      ...integerColumn<RoofPartRow>({
        id: 'count',
        field: 'count',
        header: t('tank.col.count'),
        description: t('tank.col.countHelp'),
        width: 72,
      }),
      set: (row, v) => (typeof v === 'number' ? { ...row, count: v } : without(row, 'count')),
      validate: (value, row) => notFitted(row, value) ?? (row.fitted ? kernel(row, 'count') : undefined),
    },
    {
      ...lengthColumn<RoofPartRow>(o, {
        id: 'length',
        header: 'tank.col.memberLength',
        description: 'tank.col.memberLengthHelp',
        width: 110,
        quantity: 'length',
        get: (r) => r.length ?? null,
        set: (r, v) => (v !== undefined ? { ...r, length: v } : without(r, 'length')),
        kernel: (r) => (r.fitted ? kernel(r, 'length') : undefined),
        aliases: ['length', 'member length'],
      }),
    },
    weightColumn<RoofPartRow>(o),
  ];
}

// ── curb angle ───────────────────────────────────────────────────────────────────────────────────

export interface CurbRow {
  id: string;
  fitted: boolean;
  sectionId?: string;
}
export const curbRowId = (eq: string) => tankCurbAngleLineId(eq);
export const curbRow = (eq: string, b: TankBody): CurbRow =>
  b.curbAngle
    ? { id: curbRowId(eq), fitted: true, sectionId: b.curbAngle.sectionId }
    : { id: curbRowId(eq), fitted: false };

/** Ticking Fitted seeds the IS 803 minimum for the diameter (when its section is known), never at evaluation. */
export function withCurbRow(b: TankBody, r: CurbRow, seed?: string): TankBody {
  const { curbAngle: _drop, ...rest } = b;
  if (!r.fitted) return rest;
  const sectionId = r.sectionId ?? (b.curbAngle ? b.curbAngle.sectionId : (seed ?? ''));
  return { ...rest, curbAngle: { sectionId } };
}

export interface CurbColumnsOptions extends Common {
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
  /** The IS 803 minimum for the diameter, from the kernel helper; undefined while datasets load or none. */
  suggested: { designation: string; sectionFound: boolean } | undefined;
}

export function curbColumns(o: CurbColumnsOptions): Column<CurbRow>[] {
  return [
    fittedColumn<CurbRow>(),
    {
      ...sectionColumn<CurbRow>(o, {
        id: 'sectionId',
        header: 'tank.col.section',
        description: 'tank.col.curbSectionHelp',
        width: 160,
        get: (r) => r.sectionId || undefined,
        set: (r, v) => (v !== undefined ? { ...r, sectionId: v } : without(r, 'sectionId')),
        empty: (r) => (r.fitted ? t('tank.error.sectionNeeded') : t('tank.none')),
        kernel: () => o.kernel.get('curbAngle.sectionId'),
      }),
      validate: (value, row) => {
        if (!row.fitted) return value !== null ? t('exchanger.error.notFitted') : undefined;
        if (typeof value !== 'string' || value === '') return t('tank.error.sectionNeeded');
        if (o.sectionKnown(value) === false) return tf('tank.error.sectionUnknown', { designation: value });
        return o.kernel.get('curbAngle.sectionId');
      },
    },
    computedColumn<CurbRow>({
      id: 'suggested',
      header: t('tank.col.is803'),
      description: t('tank.col.is803Help'),
      width: 150,
      get: () => o.suggested?.designation ?? null,
      format: (v) =>
        typeof v === 'string'
          ? o.suggested?.sectionFound === false
            ? tf('tank.is803NoSection', { designation: v })
            : v
          : '—',
      basis: () =>
        o.suggested ? tf('tank.basis.curb', { designation: o.suggested.designation }) : undefined,
    }),
    weightColumn<CurbRow>(o),
  ];
}

// ── wind girders ─────────────────────────────────────────────────────────────────────────────────

export type Girder = TankBody['windGirders'][number];
export type GirderRow = Girder & { id: string };
export const girderRows = (eq: string, b: TankBody): GirderRow[] =>
  b.windGirders.map((g, i) => ({ id: tankWindGirderLineId(eq, i), ...g }));
export const girdersOf = (rows: readonly GirderRow[]): Girder[] => rows.map(({ id: _id, ...g }) => g);

/** A new girder halfway up the shell (product choice, ADR-0077), section left to the IS 803 default. */
export const newGirder = (b: TankBody): Girder => ({
  elevation: Math.round(tankShellHeightMm(b) / 2),
});

export interface GirderColumnsOptions extends Common {
  body: TankBody;
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
  /** IS 803 default per girder elevation, or undefined while datasets load / none qualifies. */
  defaultFor: (elevationMm: number) => { label: string; kgPerM: number } | undefined;
}

export function girderColumns(o: GirderColumnsOptions): Column<GirderRow>[] {
  const idx = (row: GirderRow) => Number(/:wind-girder:(\d+)$/.exec(row.id)?.[1] ?? -1);
  const kernel = (row: GirderRow, field: string) => o.kernel.get(`windGirders.${idx(row)}.${field}`);
  return [
    computedColumn<GirderRow>({
      id: 'girder',
      header: t('tank.col.girder'),
      width: 64,
      get: (row) => idx(row) + 1,
      format: (v) => (typeof v === 'number' && v > 0 ? String(v) : '—'),
      basis: () => undefined,
    }),
    {
      ...quantityColumn<GirderRow>({
        id: 'elevation',
        field: 'elevation',
        header: t('tank.col.girderElevation'),
        description: t('tank.col.girderElevationHelp'),
        width: 110,
        quantity: 'length',
        unitSystem: o.unitSystem,
        ...roundingOpt(o),
        required: true,
        aliases: ['elevation', 'z', 'height'],
        validate: (_v, row) => kernel(row, 'elevation'),
      }),
      set: (row, v) => ({ ...row, elevation: typeof v === 'number' ? v : 0 }),
    },
    sectionColumn<GirderRow>(o, {
      id: 'sectionId',
      header: 'tank.col.section',
      description: 'tank.col.girderSectionHelp',
      width: 190,
      get: (r) => r.sectionId,
      set: (r, v) => (v !== undefined ? { ...r, sectionId: v } : without(r, 'sectionId')),
      empty: (r) => {
        if (r.builtUp && r.builtUp.length > 0) return t('tank.builtUp');
        const d = o.defaultFor(r.elevation);
        return d ? tf('tank.is803Default', { label: d.label }) : t('tank.is803DefaultPending');
      },
      kernel: (r) => kernel(r, 'sectionId'),
    }),
    computedColumn<GirderRow>({
      id: 'builtUp',
      header: t('tank.col.builtUp'),
      description: t('tank.col.builtUpHelp'),
      width: 90,
      get: (row) => row.builtUp?.length ?? null,
      format: (v) => (typeof v === 'number' && v > 0 ? tf('tank.builtUpParts', { n: v }) : '—'),
      basis: () => t('tank.basis.builtUp'),
    }),
    weightColumn<GirderRow>(o),
  ];
}

// ── stairs / ladder ──────────────────────────────────────────────────────────────────────────────

export type StairType = 'spiral' | 'ladder';
export type Stairs = NonNullable<TankBody['stairs']>;
export interface StairsRow {
  id: string;
  fitted: boolean;
  type?: StairType;
  height?: number;
  turns?: number;
  width?: number;
  clearance?: number;
  stringerSectionId?: string;
  kgPerM?: number;
  handrailKgPerM?: number;
  cage?: boolean;
}
export const stairsRowId = (eq: string) => tankStairsLineId(eq);
/** Fields only a spiral stairway uses / only a ladder uses (the rest are shared). */
export const SPIRAL_ONLY = ['turns', 'width', 'clearance', 'stringerSectionId'] as const;
export const LADDER_ONLY = ['cage'] as const;

export function stairsRow(eq: string, b: TankBody): StairsRow {
  const s = b.stairs;
  if (!s) return { id: stairsRowId(eq), fitted: false };
  const row: StairsRow = { id: stairsRowId(eq), fitted: true, type: s.type, height: s.height };
  for (const f of [
    'turns',
    'width',
    'clearance',
    'stringerSectionId',
    'kgPerM',
    'handrailKgPerM',
    'cage',
  ] as const)
    if (s[f] !== undefined) (row as unknown as Record<string, unknown>)[f] = s[f];
  return row;
}

/** The row with a new type: fields the other type uses alone are dropped. */
export function withStairsType(row: StairsRow, type: StairType): StairsRow {
  if (row.type === type) return row;
  let next: StairsRow = { ...row, type };
  for (const f of type === 'spiral' ? LADDER_ONLY : SPIRAL_ONLY) next = without(next, f);
  return next;
}

/** The body with the stairs row written back; ticking Fitted seeds a spiral stairway up the shell. */
export function withStairsRow(b: TankBody, r: StairsRow): TankBody {
  const { stairs: _drop, ...rest } = b;
  if (!r.fitted) return rest;
  const stairs: Stairs = {
    type: r.type ?? 'spiral',
    height: r.height ?? tankShellHeightMm(b),
  };
  for (const f of [
    'turns',
    'width',
    'clearance',
    'stringerSectionId',
    'kgPerM',
    'handrailKgPerM',
    'cage',
  ] as const)
    if (r[f] !== undefined) (stairs as unknown as Record<string, unknown>)[f] = r[f];
  return { ...rest, stairs };
}

export interface StairsColumnsOptions extends Common {
  lines: readonly EvaluatedLine[];
  kernel: ReadonlyMap<string, string>;
  sectionKnown: (designation: string) => boolean | undefined;
  /** Steel sections to pick from. */
  sections?: readonly SelectOption[] | undefined;
}

const STAIR_OPTIONS: readonly SelectOption[] = (['spiral', 'ladder'] as const).map((v) => ({
  value: v,
  label: t(`tank.stairs.${v}` as StringKey),
  aliases: [v, v === 'spiral' ? 'stair' : 'cage ladder'],
}));

export function stairsColumns(o: StairsColumnsOptions): Column<StairsRow>[] {
  const k = (field: string) => (_row: StairsRow) => o.kernel.get(`stairs.${field}`);
  const typeName = (r: StairsRow) => t(`tank.stairs.${r.type ?? 'spiral'}` as StringKey).toLowerCase();
  const onlyFor =
    (type: StairType, used: readonly string[], field: string, header: StringKey) => (r: StairsRow) =>
      r.type !== undefined && r.type !== type && used.includes(field)
        ? tf('tank.error.notUsed', { type: typeName(r), field: t(header).toLowerCase() })
        : undefined;
  const spiralOnly = (field: (typeof SPIRAL_ONLY)[number], header: StringKey) =>
    onlyFor('spiral', SPIRAL_ONLY, field, header);
  const gated = <C extends Column<StairsRow>>(col: C): C => ({
    ...col,
    validate: (value, row, rows) =>
      !row.fitted
        ? value !== null
          ? t('exchanger.error.notFitted')
          : undefined
        : col.validate?.(value, row, rows),
  });
  return [
    {
      id: 'item',
      kind: 'text',
      header: t('tank.col.item'),
      width: 120,
      get: () => t('tank.stairs.item'),
    },
    fittedColumn<StairsRow>(),
    gated({
      ...selectColumn<StairsRow>({
        id: 'type',
        field: 'type',
        header: t('tank.col.stairsType'),
        description: t('tank.col.stairsTypeHelp'),
        width: 120,
        options: STAIR_OPTIONS,
        aliases: ['type'],
      }),
      set: (row, v) => (v === 'spiral' || v === 'ladder' ? withStairsType(row, v) : row),
      format: (v) => (typeof v === 'string' ? t(`tank.stairs.${v}` as StringKey) : '—'),
    }),
    gated(
      lengthColumn<StairsRow>(o, {
        id: 'height',
        header: 'tank.col.stairsHeight',
        description: 'tank.col.stairsHeightHelp',
        width: 100,
        quantity: 'length',
        get: (r) => r.height ?? null,
        set: (r, v) => (v !== undefined ? { ...r, height: v } : without(r, 'height')),
        kernel: (r) => (r.fitted ? k('height')(r) : undefined),
        aliases: ['height'],
      }),
    ),
    gated(
      plainColumn<StairsRow>({
        id: 'turns',
        header: 'tank.col.turns',
        description: 'tank.col.turnsHelp',
        width: 76,
        above: 0,
        get: (r) => r.turns ?? null,
        set: (r, v) => (v !== undefined ? { ...r, turns: v } : without(r, 'turns')),
        unused: spiralOnly('turns', 'tank.col.turns'),
        kernel: k('turns'),
      }),
    ),
    gated(
      lengthColumn<StairsRow>(o, {
        id: 'width',
        header: 'tank.col.stairWidth',
        description: 'tank.col.stairWidthHelp',
        width: 90,
        quantity: 'length',
        get: (r) => r.width ?? null,
        set: (r, v) => (v !== undefined ? { ...r, width: v } : without(r, 'width')),
        unused: spiralOnly('width', 'tank.col.stairWidth'),
        kernel: k('width'),
        aliases: ['width'],
      }),
    ),
    gated(
      lengthColumn<StairsRow>(o, {
        id: 'clearance',
        header: 'tank.col.clearance',
        description: 'tank.col.clearanceHelp',
        width: 90,
        quantity: 'length',
        get: (r) => r.clearance ?? null,
        set: (r, v) => (v !== undefined ? { ...r, clearance: v } : without(r, 'clearance')),
        unused: spiralOnly('clearance', 'tank.col.clearance'),
        kernel: k('clearance'),
      }),
    ),
    gated(
      sectionColumn<StairsRow>(o, {
        id: 'stringerSectionId',
        header: 'tank.col.stringer',
        description: 'tank.col.stringerHelp',
        width: 140,
        get: (r) => r.stringerSectionId,
        set: (r, v) => (v !== undefined ? { ...r, stringerSectionId: v } : without(r, 'stringerSectionId')),
        empty: () => '—',
        unused: spiralOnly('stringerSectionId', 'tank.col.stringer'),
        kernel: k('stringerSectionId'),
      }),
    ),
    gated(
      lengthColumn<StairsRow>(o, {
        id: 'kgPerM',
        header: 'tank.col.kgPerM',
        description: 'tank.col.stairsKgPerMHelp',
        quantity: 'linearMass',
        allowZero: true,
        width: 84,
        get: (r) => r.kgPerM ?? null,
        set: (r, v) => (v !== undefined ? { ...r, kgPerM: v } : without(r, 'kgPerM')),
        kernel: k('kgPerM'),
      }),
    ),
    gated(
      lengthColumn<StairsRow>(o, {
        id: 'handrailKgPerM',
        header: 'tank.col.handrail',
        description: 'tank.col.handrailHelp',
        quantity: 'linearMass',
        allowZero: true,
        width: 90,
        get: (r) => r.handrailKgPerM ?? null,
        set: (r, v) => (v !== undefined ? { ...r, handrailKgPerM: v } : without(r, 'handrailKgPerM')),
        kernel: k('handrailKgPerM'),
      }),
    ),
    gated({
      ...checkboxColumn<StairsRow>({
        id: 'cage',
        field: 'cage',
        header: t('tank.col.cage'),
        description: t('tank.col.cageHelp'),
        width: 70,
      }),
      set: (row, v) => (v === true ? { ...row, cage: true } : without(row, 'cage')),
      validate: (value, row) =>
        value === true && row.type === 'spiral'
          ? tf('tank.error.notUsed', { type: typeName(row), field: t('tank.col.cage').toLowerCase() })
          : undefined,
    }),
    weightColumn<StairsRow>(o),
  ];
}

// ── roof handrail ────────────────────────────────────────────────────────────────────────────────

export interface HandrailRow {
  id: string;
  fitted: boolean;
  spanDeg?: number;
  kgPerM?: number;
}
export const handrailRowId = (eq: string) => `${eq}:roof-handrail`;
export const handrailRow = (eq: string, b: TankBody): HandrailRow =>
  b.roofHandrail
    ? {
        id: handrailRowId(eq),
        fitted: true,
        spanDeg: b.roofHandrail.spanDeg,
        ...(b.roofHandrail.kgPerM !== undefined && { kgPerM: b.roofHandrail.kgPerM }),
      }
    : { id: handrailRowId(eq), fitted: false };

export function withHandrailRow(b: TankBody, r: HandrailRow): TankBody {
  const { roofHandrail: _drop, ...rest } = b;
  if (!r.fitted) return rest;
  return {
    ...rest,
    roofHandrail: {
      spanDeg: r.spanDeg ?? DEFAULT_ROOF_HANDRAIL_SPAN_DEG,
      ...(r.kgPerM !== undefined && { kgPerM: r.kgPerM }),
    },
  };
}

export function handrailColumns(
  o: Common & { lines: readonly EvaluatedLine[]; kernel: ReadonlyMap<string, string> },
): Column<HandrailRow>[] {
  return [
    { id: 'item', kind: 'text', header: t('tank.col.item'), width: 120, get: () => t('tank.roofHandrail') },
    fittedColumn<HandrailRow>(),
    {
      ...decimalColumn<HandrailRow>({
        id: 'spanDeg',
        header: t('tank.col.span'),
        unit: '°',
        description: t('tank.col.spanHelp'),
        width: 84,
        above: 0,
        max: 360,
        get: (r) => r.spanDeg ?? null,
        set: (r, v) => (typeof v === 'number' ? { ...r, spanDeg: v } : without(r, 'spanDeg')),
        validate: (value, row) =>
          !row.fitted
            ? value !== null
              ? t('exchanger.error.notFitted')
              : undefined
            : o.kernel.get('roofHandrail.spanDeg'),
      }),
    },
    {
      ...quantityColumn<HandrailRow>({
        id: 'kgPerM',
        field: 'kgPerM',
        header: t('tank.col.kgPerM'),
        description: t('tank.col.handrailDefaultHelp'),
        width: 90,
        quantity: 'linearMass',
        unitSystem: o.unitSystem,
        ...roundingOpt(o),
        validate: (value, row) =>
          !row.fitted
            ? value !== null
              ? t('exchanger.error.notFitted')
              : undefined
            : o.kernel.get('roofHandrail.kgPerM'),
      }),
      get: (r) => r.kgPerM ?? null,
      set: (r, v) => (typeof v === 'number' ? { ...r, kgPerM: v } : without(r, 'kgPerM')),
      format: (v) =>
        typeof v === 'number'
          ? display(v, 'linearMass', o.unitSystem, roundingOpt(o)).text
          : t('tank.handrailDefault'),
    },
    weightColumn<HandrailRow>(o),
  ];
}

/** Lap allowances of the project, fractions, for the empty-cell text. */
export const projectLap = (doc: ProjectDoc) => ({
  bottom: doc.settings.lapAllowancePct.bottom,
  roof: doc.settings.lapAllowancePct.roof,
});
