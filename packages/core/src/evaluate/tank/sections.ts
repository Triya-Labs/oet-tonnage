// Section grids and section arrays for tanks (docs/KERNEL.md §7.2, ADR-0068): a square grid of one rolled section
// over a circle (bottom stiffeners, flat-roof stiffeners) and `count` sections of one length (rafters, girders,
// columns). Both become `section` primitives, so the mass is length × kg/m from the `section.*` datasets and the
// MTO lists the designation and cut lengths. Lengths mm. The builder never weighs: geometry/ does.
import { fmtDim } from '../../geometry/format';
import type { SectionArray, SectionGrid } from '../../model/equipment';
import type { Diagnostic, LineItem, Primitive } from '../../model/lines';
import type { Category } from '../../model/scalars';
import type { BuiltItem } from '../builders';

/** Relative slack under which a grid line counts as touching the circle (no member there). */
const TANGENT_EPS = 1e-9;

/** Most members one grid may have; a denser grid is almost surely a typing slip (spacing in m, not mm). */
export const SECTION_GRID_MAX_MEMBERS = 1000;

/** Grid members at one offset from the centre: the same chord length both ways and on both sides. */
export interface SectionGridGroup {
  /** |offset| of the grid line from the centre, mm (k × spacing). */
  offsetMm: number;
  /** Chord 2·√(R² − offset²), mm. */
  lengthMm: number;
  /** 2 at the centre line (one each way), else 4 (±offset, each way). */
  count: number;
}

export interface SectionGridMembers {
  /** Centre line first, then outward. */
  groups: SectionGridGroup[];
  memberCount: number;
  /** Σ count × length, mm. */
  totalLengthMm: number;
}

/**
 * Members of a square grid of pitch `spacingMm` both ways over a circle of diameter `diameterMm` (KERNEL §7.2):
 * grid lines through the centre and every k·s with k·s < R (a line touching the circle is no member), each the
 * full chord 2·√(R² − (k·s)²); one direction is not cut at the crossings (intercostal pieces are not modelled).
 * Lengths mm. Non-positive or non-finite inputs → no members.
 */
export function sectionGridMembers(diameterMm: number, spacingMm: number): SectionGridMembers {
  const none: SectionGridMembers = { groups: [], memberCount: 0, totalLengthMm: 0 };
  if (!(diameterMm > 0) || !(spacingMm > 0) || !Number.isFinite(diameterMm) || !Number.isFinite(spacingMm))
    return none;
  const r = diameterMm / 2;
  const groups: SectionGridGroup[] = [];
  for (let k = 0; k * spacingMm < r * (1 - TANGENT_EPS); k++) {
    const x = k * spacingMm;
    groups.push({ offsetMm: x, lengthMm: 2 * Math.sqrt(r * r - x * x), count: k === 0 ? 2 : 4 });
  }
  return {
    groups,
    memberCount: groups.reduce((s, g) => s + g.count, 0),
    totalLengthMm: groups.reduce((s, g) => s + g.count * g.lengthMm, 0),
  };
}

/** Number of members `sectionGridMembers` gives, without building them: 2·(2·⌈R/s⌉ − 1) for R/s not whole. */
function gridMemberCount(diameterMm: number, spacingMm: number): number {
  const r = diameterMm / 2;
  const lines = Math.ceil((r * (1 - TANGENT_EPS)) / spacingMm); // k = 0 … lines − 1
  return lines <= 0 ? 0 : 2 * (2 * lines - 1);
}

/**
 * The grid line (KERNEL §7.2): line `id` (source `elements`, sourceId the equipment) of one `section` primitive
 * per chord group, `<id>:<k>` with designation = `grid.sectionId`, L = chord, qty = members of that length, form
 * `section` (the section form-default material). `diameterMm` is the circle the grid covers and `extent` names it
 * in the note (e.g. `inside diameter`). No members → no line. More than `SECTION_GRID_MAX_MEMBERS` members → no
 * line and `tank.section-grid-too-dense` (error) on `<path>.spacing`.
 */
export function sectionGridItem(opts: {
  id: string;
  label: string;
  sourceId: string;
  category: Category;
  grid: SectionGrid;
  diameterMm: number;
  extent: string;
  path: string;
}): { item?: BuiltItem; diagnostics: Diagnostic[] } {
  const { id, grid, diameterMm } = opts;
  const n = gridMemberCount(diameterMm, grid.spacing);
  if (n > SECTION_GRID_MAX_MEMBERS) {
    return {
      diagnostics: [
        {
          severity: 'error',
          code: 'tank.section-grid-too-dense',
          message:
            `A ${grid.sectionId} grid at ${fmtDim(grid.spacing)} mm over Ø ${fmtDim(diameterMm)} mm would have ${n} ` +
            `members (at most ${SECTION_GRID_MAX_MEMBERS}); check the spacing is in mm. Not evaluated.`,
          sourceId: opts.sourceId,
          path: `${opts.path}.spacing`,
        },
      ],
    };
  }
  const { groups, memberCount } = sectionGridMembers(diameterMm, grid.spacing);
  if (groups.length === 0) return { diagnostics: [] };
  const r = diameterMm / 2;
  const head = `grid ${grid.sectionId} at ${fmtDim(grid.spacing)} mm both ways over Ø ${fmtDim(diameterMm)} (${opts.extent})`;
  const primitives: Primitive[] = groups.map((g, k) => ({
    id: `${id}:${k}`,
    kind: 'section',
    params: { designation: grid.sectionId, L: g.lengthMm },
    qty: g.count,
    form: 'section',
    note:
      k === 0
        ? `${head}, ${memberCount} members in all: centre lines, chord ${fmtDim(g.lengthMm)} mm, ${g.count} members (1 each way)`
        : `${head}: lines at ±${fmtDim(g.offsetMm)} mm, chord 2·√(${fmtDim(r)}² − ${fmtDim(g.offsetMm)}²) = ` +
          `${fmtDim(g.lengthMm)} mm, ${g.count} members (2 each way)`,
  }));
  const line: LineItem = {
    id,
    source: 'elements',
    sourceId: opts.sourceId,
    label: opts.label,
    category: opts.category,
    primitives,
    flags: {},
  };
  return { item: { line }, diagnostics: [] };
}

/**
 * `array.count` sections `array.sectionId` of one length (KERNEL §7.2): a `section` primitive `id` with L =
 * `array.length` when given, else `geometryLengthMm` (the length the builder takes from the tank geometry, named
 * by `geometryNote` in the note), qty = count, form `section`. Count 0 → nothing. No length either way → no
 * primitive and `tank.section-length-missing` (error) on `<path>.length`. Lengths mm.
 */
export function sectionArrayPrimitive(opts: {
  id: string;
  array: SectionArray;
  geometryLengthMm?: number | undefined;
  geometryNote?: string | undefined;
  path: string;
  sourceId?: string | undefined;
}): { primitive?: Primitive; diagnostics: Diagnostic[] } {
  const { array } = opts;
  if (array.count === 0) return { diagnostics: [] };
  const given = array.length !== undefined;
  const geo = opts.geometryLengthMm;
  const length = array.length ?? (geo !== undefined && geo > 0 && Number.isFinite(geo) ? geo : undefined);
  if (length === undefined) {
    return {
      diagnostics: [
        {
          severity: 'error',
          code: 'tank.section-length-missing',
          message: `${array.count} × ${array.sectionId}: no length given and none from the geometry. Enter the length.`,
          ...(opts.sourceId === undefined ? {} : { sourceId: opts.sourceId }),
          path: `${opts.path}.length`,
        },
      ],
    };
  }
  const why = given
    ? 'length given'
    : `length from geometry${opts.geometryNote ? `: ${opts.geometryNote}` : ''}`;
  return {
    primitive: {
      id: opts.id,
      kind: 'section',
      params: { designation: array.sectionId, L: length },
      qty: array.count,
      form: 'section',
      note: `${array.count} × ${array.sectionId} × ${fmtDim(length)} mm (${why})`,
    },
    diagnostics: [],
  };
}
