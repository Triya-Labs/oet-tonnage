// Storage sphere columns and bracing (docs/KERNEL.md §4.1, ADR-0083, PRD §11 "Storage sphere"): vertical section
// columns at the equator and X-bracing ties between neighbouring columns, lengths from a stated geometry rule
// (no public source fixes a sphere's column count or bracing; Review issue). The builder never computes a weight:
// it emits `section` primitives whose kg/m geometry/ resolves from the section datasets. Lengths mm.
import { fmtDim, fmtSig } from '../geometry/format';
import type { Element, Equipment, SphereSupports } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive } from '../model/lines';
import type { BuiltItem } from './builders';

/**
 * Template default: the largest column spacing along the equator, mm (ADR-0083). A product default, not a code
 * value: no public source states one (Review issue, `needs-human`). π × 12 000 / 5000 = 7.5 → 8 columns.
 */
export const SPHERE_DEFAULT_COLUMN_SPACING_MM = 5000;

/** Template default: clear height from the column bases to the sphere's lowest outside point, mm (ADR-0083). */
export const SPHERE_DEFAULT_CLEARANCE_MM = 2500;

/** Fewest columns the template proposes (ADR-0083). */
export const SPHERE_MIN_COLUMNS = 4;

/** Line id of the sphere columns or bracing: `<equipmentId>:sphere:columns|bracing`. */
export function sphereLineId(equipmentId: string, part: 'columns' | 'bracing'): string {
  return `${equipmentId}:sphere:${part}`;
}

/** The sphere shell a body's supports stand under: its first `sphere-shell` element, with its index. */
export function sphereShellOf(elements: readonly Element[]): { element: Element; index: number } | undefined {
  const index = elements.findIndex((e) => e.type === 'sphere-shell');
  return index < 0 ? undefined : { element: elements[index]!, index };
}

/** Geometry of the columns and bracing (KERNEL §4.1), mm. Fields are `undefined` where the input cannot give them. */
export interface SphereSupportGeometry {
  /** Outside radius of the sphere = column centreline radius R_o = OD/2. */
  outsideRadiusMm: number;
  /** Height of the equator above the column bases, H_e. */
  equatorHeightMm: number;
  /** Clear height under the sphere, H_e − R_o (negative: the sphere reaches below the bases). */
  clearanceMm: number;
  /** Column length used: entered, else H_e. */
  columnLengthMm: number;
  columnCount: number;
  /** Chord between neighbouring column centrelines, c = 2·R_o·sin(180°/n); `undefined` for n < 3. */
  bayChordMm?: number | undefined;
  /** Vertical extent of a diagonal: entered, else H_e − c/2 (the sphere's lowest point in the bay plane). */
  bracingHeightMm?: number | undefined;
  /** Length of a diagonal: entered, else √(c² + h²). */
  diagonalLengthMm?: number | undefined;
  /** Braced bays: entered, else n. */
  bracedBays?: number | undefined;
}

/**
 * Columns and bracing geometry of a sphere of outside diameter `odMm` (KERNEL §4.1, ADR-0083):
 * - columns: n vertical members, centrelines on the outside radius R_o = OD/2 (tangent to the shell at the
 *   equator; sections are designations without depth), from the base plates (z = 0) to the equator: L = H_e unless
 *   a length is entered;
 * - bracing: one X (two diagonals) per braced bay in the vertical plane through two neighbouring columns, chord
 *   c = 2·R_o·sin(180°/n). That plane cuts the sphere in a circle of radius c/2 centred at the equator, whose lowest
 *   point is H_e − c/2: diagonals from the base of one column to that height on the next stay below the shell, so
 *   h = H_e − c/2 and each diagonal √(c² + h²) unless entered.
 */
export function sphereSupportGeometry(odMm: number, s: SphereSupports): SphereSupportGeometry {
  const Ro = odMm / 2;
  const He = s.equatorHeight;
  const n = s.columns.count;
  const g: SphereSupportGeometry = {
    outsideRadiusMm: Ro,
    equatorHeightMm: He,
    clearanceMm: He - Ro,
    columnLengthMm: s.columns.length ?? He,
    columnCount: n,
  };
  if (n >= 3 && Ro > 0) {
    const c = 2 * Ro * Math.sin(Math.PI / n);
    g.bayChordMm = c;
    if (s.bracing) {
      const h = s.bracing.height ?? He - c / 2;
      g.bracingHeightMm = h;
      g.bracedBays = s.bracing.bays ?? n;
      g.diagonalLengthMm = s.bracing.length ?? (h > 0 ? Math.hypot(c, h) : undefined);
    }
  }
  return g;
}

/**
 * Template defaults for a sphere of outside diameter `odMm` (ADR-0083, Review issue): column count = the smallest
 * even n ≥ 4 with π·OD/n ≤ `SPHERE_DEFAULT_COLUMN_SPACING_MM`, i.e. max(4, 2·⌈π·OD / (2·S)⌉); equator height =
 * OD/2 + `SPHERE_DEFAULT_CLEARANCE_MM`. Evaluation never applies these; the template prefills them and the user
 * edits them. `undefined` for OD ≤ 0.
 */
export function sphereDefaultSupports(
  odMm: number,
): { columnCount: number; equatorHeightMm: number; basis: string } | undefined {
  if (!(odMm > 0) || !Number.isFinite(odMm)) return undefined;
  const S = SPHERE_DEFAULT_COLUMN_SPACING_MM;
  const columnCount = Math.max(SPHERE_MIN_COLUMNS, 2 * Math.ceil((Math.PI * odMm) / (2 * S)));
  const equatorHeightMm = odMm / 2 + SPHERE_DEFAULT_CLEARANCE_MM;
  return {
    columnCount,
    equatorHeightMm,
    basis:
      `${columnCount} columns: smallest even n ≥ ${SPHERE_MIN_COLUMNS} with π × ${fmtDim(odMm)} / n ≤ ${fmtDim(S)} mm ` +
      `(${fmtDim((Math.PI * odMm) / columnCount)} mm apart); equator ${fmtDim(odMm / 2)} + clearance ` +
      `${fmtDim(SPHERE_DEFAULT_CLEARANCE_MM)} = ${fmtDim(equatorHeightMm)} mm above the bases (template defaults, ADR-0083)`,
  };
}

/**
 * Lines of a sphere's columns and bracing (KERNEL §4.1, ADR-0083), when the vessel body has `sphere`:
 * `<eq>:sphere:columns` (n × section × L) and `<eq>:sphere:bracing` (2 × bays × section × diagonal), category
 * `support`, source `elements` with the equipment as source id (as the tank structure). Outside the shell, so not
 * displacers. Diagnostics: `sphere.shell-missing` (error, no sphere-shell element), `sphere.equator-low` (warning,
 * H_e < R_o), `sphere.bracing-columns` (warning, bracing with fewer than 3 columns), `sphere.bracing-height`
 * (error, h ≤ 0), `sphere.bracing-bays` (info, more braced bays than bays).
 */
export function sphereSupportItems(equipment: Equipment): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const body = equipment.body;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  if (body.kind !== 'vessel' || body.sphere === undefined) return { items, diagnostics };
  const s = body.sphere;
  const sourceId = equipment.id;
  const shell = sphereShellOf(body.elements);
  if (!shell) {
    diagnostics.push({
      severity: 'error',
      code: 'sphere.shell-missing',
      message: 'Sphere columns and bracing need a sphere shell element; they are not weighed.',
      sourceId,
      path: 'body.sphere',
    });
    return { items, diagnostics };
  }
  const e = shell.element;
  const od = e.diameterBasis === 'OD' ? e.diameter : e.diameter + 2 * e.thickness;
  const g = sphereSupportGeometry(od, s);
  if (g.clearanceMm < 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'sphere.equator-low',
      message:
        `The equator is ${fmtDim(g.equatorHeightMm)} mm above the column bases, less than the outside radius ` +
        `${fmtDim(g.outsideRadiusMm)} mm: the sphere would reach below the bases. Weighed as entered.`,
      sourceId,
      path: 'body.sphere.equatorHeight',
    });
  }

  const lineOf = (part: 'columns' | 'bracing', label: string, primitives: Primitive[]): LineItem => ({
    id: sphereLineId(sourceId, part),
    source: 'elements',
    sourceId,
    label,
    category: 'support',
    primitives,
    flags: {},
  });

  const n = s.columns.count;
  if (n > 0) {
    const L = g.columnLengthMm;
    const why =
      s.columns.length !== undefined
        ? 'length given'
        : `base to equator H_e = ${fmtDim(g.equatorHeightMm)} mm`;
    const id = sphereLineId(sourceId, 'columns');
    items.push({
      line: lineOf('columns', 'Sphere columns', [
        {
          id: `${id}:section`,
          kind: 'section',
          params: { designation: s.columns.sectionId, L },
          qty: n,
          form: 'section',
          note: `${n} × ${s.columns.sectionId} × ${fmtDim(L)} mm (${why}; centrelines on R_o = ${fmtDim(g.outsideRadiusMm)} mm)`,
        },
      ]),
    });
  }

  if (s.bracing !== undefined) {
    const b = s.bracing;
    if (g.bayChordMm === undefined) {
      diagnostics.push({
        severity: 'warning',
        code: 'sphere.bracing-columns',
        message: `X-bracing runs between neighbouring columns and needs at least 3 columns (${n} entered); not weighed.`,
        sourceId,
        path: 'body.sphere.bracing',
      });
      return { items, diagnostics };
    }
    const c = g.bayChordMm;
    const h = g.bracingHeightMm!;
    const bays = g.bracedBays!;
    if (b.bays !== undefined && b.bays > n) {
      diagnostics.push({
        severity: 'info',
        code: 'sphere.bracing-bays',
        message: `${b.bays} braced bays entered, but ${n} columns have ${n} bays. Weighed as entered.`,
        sourceId,
        path: 'body.sphere.bracing.bays',
      });
    }
    if (b.length === undefined && !(h > 0)) {
      diagnostics.push({
        severity: 'error',
        code: 'sphere.bracing-height',
        message:
          `The bracing height H_e − c/2 = ${fmtDim(g.equatorHeightMm)} − ${fmtDim(c / 2)} = ${fmtDim(h)} mm is not ` +
          'positive (the sphere comes down to the bases between the columns); enter a height or a diagonal length.',
        sourceId,
        path: 'body.sphere.bracing.height',
      });
      return { items, diagnostics };
    }
    if (bays > 0) {
      const L = g.diagonalLengthMm!;
      const why =
        b.length !== undefined
          ? 'length given'
          : `√(c² + h²), chord c = 2 × ${fmtDim(g.outsideRadiusMm)} × sin(180°/${n}) = ${fmtSig(c)} mm, ` +
            (b.height !== undefined
              ? `height h = ${fmtDim(h)} mm given`
              : `h = H_e − c/2 = ${fmtDim(g.equatorHeightMm)} − ${fmtSig(c / 2)} = ${fmtSig(h)} mm`);
      const id = sphereLineId(sourceId, 'bracing');
      items.push({
        line: lineOf('bracing', 'Sphere bracing', [
          {
            id: `${id}:section`,
            kind: 'section',
            params: { designation: b.sectionId, L },
            qty: 2 * bays,
            form: 'section',
            note: `${bays} bays × 2 diagonals × ${b.sectionId} × ${fmtSig(L)} mm (${why})`,
          },
        ]),
      });
    }
  }
  return { items, diagnostics };
}
