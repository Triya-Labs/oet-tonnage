// Profile editor model (PRD §12.6 "profile editor for revolve/extrude (coordinate table with drawn profile)",
// ADR-0051): the point list of a revolve, extrude or plate-polygon primitive as EditableTable rows, the checks
// shown beside the drawing, and the drawing's geometry in px. Coordinates are numbers or expressions of the
// part's inputs; the drawing uses the kernel's expanded (resolved) points of the test harness. Pure; no area,
// length or mass is computed here (those come from the kernel's primitive weight).
import {
  formatExprNumber,
  parseExpression,
  profileIssues,
  type ParamValue,
  type PartPrimitive,
  type Point,
  type Primitive,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { EMPTY_TEXT, computedColumn, type CellValue, type Column } from '../components/table/columns';
import { tf } from '../components/table/text';
import { niceLength } from './preview';
import type { Coord, ProfilePoint } from './profileTemplates';

export interface ProfileShape {
  /** The point-list param: `profile` (revolve, extrude) or `points` (plate-polygon). */
  param: 'profile' | 'points';
  /** Column names of the two coordinates: r, z for a revolve, x, y otherwise. */
  axes: readonly [string, string];
  /** Read as a closed polygon: extrude, plate-polygon, and a revolve without t (solid section). */
  closed: boolean;
  revolve: boolean;
  /** Fewest points the kernel accepts (KERNEL §1: 2 for a thin-wall revolve, 3 for a closed profile). */
  minPoints: number;
}

/** The profile a primitive kind draws, or undefined for kinds without a point list. */
export function profileShape(p: Pick<PartPrimitive, 'kind' | 'params'>): ProfileShape | undefined {
  switch (p.kind) {
    case 'revolve': {
      const closed = p.params['t'] === undefined;
      return { param: 'profile', axes: ['r', 'z'], closed, revolve: true, minPoints: closed ? 3 : 2 };
    }
    case 'extrude':
      return { param: 'profile', axes: ['x', 'y'], closed: true, revolve: false, minPoints: 3 };
    case 'plate-polygon':
      return { param: 'points', axes: ['x', 'y'], closed: true, revolve: false, minPoints: 3 };
    default:
      return undefined;
  }
}

// ── table rows ───────────────────────────────────────────────────────────────────────────────────

export interface ProfileRow {
  /** Row id for the table: the point's position when listed (`p1`, `p2`, …) or a fresh id for a new row. */
  id: string;
  a: Coord;
  b: Coord;
}

function pointList(p: PartPrimitive, param: string): ProfilePoint[] {
  const v: ParamValue | undefined = p.params[param];
  if (!Array.isArray(v)) return [];
  return v.map(([a, b]) => [a, b]);
}

/** The primitive's points as rows, ids `p1…pn` (the drawing labels points by the same numbers). */
export function profileRows(p: PartPrimitive, param: string): ProfileRow[] {
  return pointList(p, param).map(([a, b], i) => ({ id: `p${i + 1}`, a, b }));
}

/** The primitive with its point list replaced by the rows (ids dropped: points carry none). */
export function withProfileRows(p: PartPrimitive, param: string, rows: readonly ProfileRow[]): PartPrimitive {
  return { ...p, params: { ...p.params, [param]: rows.map((r) => [r.a, r.b] as [Coord, Coord]) } };
}

/** A new row after the last: 100 mm up the second axis from it (or the origin), so it is not a repeat. */
export function nextRow(rows: readonly ProfileRow[], id: string): ProfileRow {
  const last = rows[rows.length - 1];
  if (!last) return { id, a: 0, b: 0 };
  return { id, a: last.a, b: typeof last.b === 'number' ? last.b + 100 : `${last.b} + 100` };
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/** Cell text → coordinate: a number, else trimmed expression text for the kernel. */
export function parseCoord(text: string): { ok: true; value: Coord | null } {
  const s = text.trim().replace(/−/g, '-');
  if (s === '') return { ok: true, value: null };
  return { ok: true, value: NUMBER.test(s) ? Number(s) : s };
}

/** Why a coordinate cannot be used, or undefined: empty, a bad expression, or a negative radius. */
export function coordProblem(
  value: CellValue,
  o: { names: readonly string[]; radius: boolean },
): string | undefined {
  if (value === null || value === '') return t('table.error.required');
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return tf('parts.error.number', { text: String(value) });
    if (o.radius && value < 0) return t('parts.profile.error.negativeRadius');
    return undefined;
  }
  if (typeof value !== 'string') return tf('parts.error.number', { text: String(value) });
  const parsed = parseExpression(value, { names: o.names });
  return parsed.ok ? undefined : (parsed.diagnostics[0]?.message ?? t('parts.profile.error.expression'));
}

/** Resolved point of each row from the kernel's expansion (undefined where an expression did not resolve). */
export function resolvedPoints(expanded: Primitive | undefined, param: string): (Point | undefined)[] {
  const v = expanded?.params[param];
  if (!Array.isArray(v)) return [];
  return v.map(([a, b]) =>
    typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
      ? ([a, b] as const)
      : undefined,
  );
}

/** A resolved coordinate as shown in the table: 0.1 mm, like the editor's dimensions. */
export const coordText = (n: number): string => formatExprNumber(Math.round(n * 10) / 10);

/** Columns of the coordinate table: point number, the two coordinates, and their resolved values. */
export function coordinateColumns(o: {
  shape: ProfileShape;
  names: readonly string[];
  /** Resolved points by row index (from `resolvedPoints`). */
  resolved: readonly (Point | undefined)[];
  rows: readonly ProfileRow[];
}): Column<ProfileRow>[] {
  const index = new Map(o.rows.map((r, i) => [r, i]));
  const coordColumn = (field: 'a' | 'b', axis: string, radius: boolean): Column<ProfileRow> => ({
    id: field,
    header: axis,
    unit: 'mm',
    kind: 'text',
    width: 150,
    description: tf(radius ? 'parts.profile.col.radius' : 'parts.profile.col.coord', { axis }),
    get: (row) => row[field],
    set: (row, value) => ({
      ...row,
      [field]: typeof value === 'number' || typeof value === 'string' ? value : 0,
    }),
    parse: (text) => parseCoord(text),
    validate: (value) => coordProblem(value, { names: o.names, radius }),
    format: (value) => (typeof value === 'number' ? formatExprNumber(value) : String(value ?? EMPTY_TEXT)),
  });
  const [a, b] = o.shape.axes;
  return [
    computedColumn<ProfileRow>({
      id: 'n',
      header: '#',
      width: 40,
      description: t('parts.profile.col.n'),
      get: (row) => (index.get(row) ?? 0) + 1,
      basis: () => undefined,
    }),
    coordColumn('a', a, o.shape.revolve),
    coordColumn('b', b, false),
    computedColumn<ProfileRow>({
      id: 'value',
      header: t('parts.profile.col.value'),
      unit: 'mm',
      width: 130,
      description: t('parts.profile.col.valueDescription'),
      get: (row) => {
        const p = o.resolved[index.get(row) ?? -1];
        return p ? `${coordText(p[0])}, ${coordText(p[1])}` : null;
      },
      format: (v) => (typeof v === 'string' ? v : EMPTY_TEXT),
      basis: (row) =>
        typeof row.a === 'string' || typeof row.b === 'string'
          ? tf('parts.profile.col.valueBasis', { a: String(row.a), b: String(row.b) })
          : undefined,
    }),
  ];
}

// ── checks ───────────────────────────────────────────────────────────────────────────────────────

export interface ProfileFinding {
  severity: 'warning' | 'info';
  text: string;
  /** Point numbers (1-based) the finding is about, for highlighting in the drawing. */
  points: number[];
}

/**
 * What the drawing panel says about the profile: how it is read (open mid-surface polyline or closed
 * section), unresolved points, too few points, and the kernel's shape checks (repeated points, crossings).
 */
export function profileFindings(
  shape: ProfileShape,
  rows: readonly ProfileRow[],
  resolved: readonly (Point | undefined)[],
): ProfileFinding[] {
  const out: ProfileFinding[] = [];
  out.push({
    severity: 'info',
    text: t(
      shape.revolve
        ? shape.closed
          ? 'parts.profile.mode.revolveSolid'
          : 'parts.profile.mode.revolveThin'
        : 'parts.profile.mode.closed',
    ),
    points: [],
  });
  if (rows.length < shape.minPoints)
    out.push({
      severity: 'warning',
      text: tf('parts.profile.check.fewPoints', { min: shape.minPoints, n: rows.length }),
      points: [],
    });
  const missing = rows.map((_, i) => i).filter((i) => resolved[i] === undefined);
  if (missing.length > 0 && rows.length > 0) {
    out.push({
      severity: 'warning',
      text: tf('parts.profile.check.unresolved', { points: missing.map((i) => i + 1).join(', ') }),
      points: missing.map((i) => i + 1),
    });
    return out;
  }
  const pts = resolved.slice(0, rows.length) as Point[];
  if (shape.revolve) {
    const neg = pts.map((p, i) => (p[0] < 0 ? i + 1 : 0)).filter((i) => i > 0);
    if (neg.length > 0)
      out.push({
        severity: 'warning',
        text: tf('parts.profile.check.negativeRadius', { points: neg.join(', ') }),
        points: neg,
      });
  }
  if (pts.length >= 2) {
    const n = pts.length;
    for (const issue of profileIssues(pts, { closed: shape.closed })) {
      if (issue.code === 'profile.repeated-point') {
        const p = issue.point === 0 ? 1 : issue.point + 1;
        const before = issue.point === 0 ? n : issue.point;
        out.push({
          severity: 'warning',
          text: tf('parts.profile.check.repeated', { p, before }),
          points: [before, p],
        });
      } else {
        const [s, u] = issue.segments.map((i) => [i + 1, ((i + 1) % n) + 1] as const);
        out.push({
          severity: 'warning',
          text: tf('parts.profile.check.crossing', {
            a: `${s![0]}–${s![1]}`,
            b: `${u![0]}–${u![1]}`,
          }),
          points: [s![0], s![1], u![0], u![1]],
        });
      }
    }
  }
  return out;
}

// ── drawing ──────────────────────────────────────────────────────────────────────────────────────

export interface ProfileDrawing {
  width: number;
  height: number;
  /** The profile as an SVG points list (px, y down); closed → drawn as a polygon. */
  points: string;
  closed: boolean;
  /** The revolve's mirror image about the axis (the other half of the section), for context. */
  mirror?: string;
  /** The axis of revolution r = 0 (revolve only), px. */
  axis?: { x: number; y1: number; y2: number };
  /** `label`: the number is drawn (skipped where it would overlap the previous label). */
  vertices: { n: number; x: number; y: number; label: boolean }[];
  scaleBar?: { mm: number; px: number };
  /** mm per px is 1/scale. */
  scale: number;
}

/**
 * Fit the resolved points into `width × height` px (y up in mm, y down in px) with `pad` around. A revolve
 * includes the axis and its mirror image so the drawing reads as the section of the revolved shape. Undefined
 * when there are fewer than 2 points or any point is unresolved.
 */
export function profileDrawing(
  resolved: readonly (Point | undefined)[],
  shape: ProfileShape,
  o: { width: number; height: number; pad: number; minHeight?: number },
): ProfileDrawing | undefined {
  if (resolved.length < 2 || resolved.some((p) => p === undefined)) return undefined;
  const pts = resolved as Point[];
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  let minX = Math.min(...xs);
  let maxX = Math.max(...xs);
  if (shape.revolve) {
    const R = Math.max(...xs.map(Math.abs));
    minX = -R;
    maxX = R;
  }
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const span = Math.max(spanX, spanY);
  if (!(span > 0)) return undefined;
  const iw = o.width - 2 * o.pad;
  const ih = o.height - 2 * o.pad - 18; // room for the scale bar
  const scale = Math.min(spanX > 0 ? iw / spanX : Infinity, spanY > 0 ? ih / spanY : Infinity);
  const ox = o.pad + (iw - spanX * scale) / 2;
  // A flat profile (a shallow dome) needs less height than the box: crop it, down to `minHeight`.
  const height = Math.max(Math.min(o.height, spanY * scale + 2 * o.pad + 18), o.minHeight ?? 120);
  const oy = o.pad + (height - 2 * o.pad - 18 - spanY * scale) / 2;
  const px = (x: number) => ox + (x - minX) * scale;
  const py = (y: number) => oy + (maxY - y) * scale;
  const list = (ps: readonly Point[]) => ps.map(([x, y]) => `${fmt(px(x))},${fmt(py(y))}`).join(' ');
  const mm = niceLength((iw * 0.25) / scale);
  const out: ProfileDrawing = {
    width: o.width,
    height,
    points: list(pts),
    closed: shape.closed,
    vertices: labelled(pts.map(([x, y], i) => ({ n: i + 1, x: px(x), y: py(y) }))),
    scale,
    ...(mm > 0 && { scaleBar: { mm, px: mm * scale } }),
  };
  if (shape.revolve) {
    out.mirror = list(pts.map(([r, z]) => [-r, z] as const));
    out.axis = { x: px(0), y1: Math.max(4, oy - 8), y2: Math.min(height - 22, py(minY) + 8) };
  }
  return out;
}

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/** Labels closer than this (px) to the last drawn label are skipped, so dense arcs stay legible. */
const LABEL_GAP = 14;

function labelled(vs: { n: number; x: number; y: number }[]): ProfileDrawing['vertices'] {
  let last: { x: number; y: number } | undefined;
  return vs.map((v) => {
    const label = !last || Math.hypot(v.x - last.x, v.y - last.y) >= LABEL_GAP;
    if (label) last = v;
    return { ...v, label };
  });
}
