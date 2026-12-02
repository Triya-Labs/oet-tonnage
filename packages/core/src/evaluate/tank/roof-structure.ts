// Supported cone roof structure (docs/KERNEL.md §7.7, ADR-0073): rafters, girders and columns under a
// `cone-supported` roof, as `section` arrays whose lengths come from the roof geometry (`tankRoof`, §7.6) unless
// entered. Layout (IS 803:1976 Fig. 9): one centre column, and the other columns at the corners of a polygon of
// girders on one ring at half the roof radius; rafters run from the roof edge to the apex. The IS 803 rafter
// spacing and layout limits are read from `rules.tank` rows, never typed in here. Lengths mm. The builder never
// weighs: geometry/ does, with the section rows datasets/ resolves.
import type { DatasetResolver, ResolvedRow } from '../../datasets/resolve';
import { fmtDim } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { tankShellHeightMm } from './courses';
import { tankRoof, tankRoofLineId } from './roof';
import { sectionArrayPrimitive } from './sections';

type StructureBody = Pick<TankBody, 'diameter' | 'courses' | 'roof'>;

/** Relative slack for "a whole number of" comparisons (a chord exactly at the limit is within it). */
const EPS = 1e-9;

/** Geometry of a supported cone's structure (KERNEL §7.7), for the builder, the roof form and the roof plan. */
export interface TankRoofStructureGeometry {
  /** Roof edge radius Rr = (ID + 2·t_top)/2, mm (`tankRoof`). */
  edgeRadiusMm: number;
  /** Shell height H = Σ course heights, mm (the roof edge's elevation over the top of the bottom plate). */
  shellHeightMm: number;
  /** Cone rise slope·Rr, mm; undefined without a slope. */
  riseMm?: number;
  /** Column / girder ring radius r_g = Rr / 2, mm. */
  ringRadiusMm: number;
  /** Rafter geometry length = slant √(Rr² + rise²), edge to apex, mm; undefined without a slope. */
  rafterLengthMm?: number;
  /** Girder geometry length = polygon side 2·r_g·sin(π/g), g = girder count ≥ 3, mm. */
  girderLengthMm?: number;
  /** Centre column: top of the bottom plate to the apex, H + rise, mm. */
  centreColumnHeightMm?: number;
  /** Ring columns: to the roof at r_g, H + rise·(1 − r_g/Rr) = H + rise/2, mm. */
  ringColumnHeightMm?: number;
  rafterCount: number;
  girderCount: number;
  columnCount: number;
  /** Columns on the ring = columns − 1 (one is the centre column), at least 0. */
  ringColumnCount: number;
}

/**
 * Member lengths of a supported cone roof's structure (KERNEL §7.7, ADR-0073), pure. From `tankRoof`: Rr, rise =
 * slope·Rr, slant. Rafter = slant (edge to apex: each rafter is one radial run, spliced where it crosses a girder);
 * ring r_g = Rr/2; girder = 2·r_g·sin(π/g) for g ≥ 3 girders (a closed polygon); centre column H + rise; ring
 * column H + rise/2 (the cone's height at r_g). Section depths and the roof plate are not deducted from column
 * heights (designations carry kg/m only). Lengths mm.
 */
export function tankRoofStructure(body: StructureBody): TankRoofStructureGeometry {
  const roof = tankRoof(body, { lapPct: 0 });
  const H = tankShellHeightMm(body);
  const Rr = roof.radiusMm;
  const rg = Rr / 2;
  const r = body.roof;
  const g = r.girders?.count ?? 0;
  const c = r.columns?.count ?? 0;
  const out: TankRoofStructureGeometry = {
    edgeRadiusMm: Rr,
    shellHeightMm: H,
    ringRadiusMm: rg,
    rafterCount: r.rafters?.count ?? 0,
    girderCount: g,
    columnCount: c,
    ringColumnCount: Math.max(c - 1, 0),
  };
  const cone = r.type === 'cone-self' || r.type === 'cone-supported';
  if (cone && roof.riseMm !== undefined && roof.slantLengthMm !== undefined) {
    out.riseMm = roof.riseMm;
    out.rafterLengthMm = roof.slantLengthMm;
    out.centreColumnHeightMm = H + roof.riseMm;
    out.ringColumnHeightMm = H + roof.riseMm * (1 - rg / Rr);
  }
  if (g >= 3) out.girderLengthMm = 2 * rg * Math.sin(Math.PI / g);
  return out;
}

/** Roof-plan geometry of a supported cone (for the sketch's plan view, KERNEL §7.9): plan x/y from the axis, mm. */
export interface TankRoofPlan {
  edgeRadiusMm: number;
  /** Rafters as radial lines from the edge to the centre, at k × 360°/n from +x. */
  rafterAnglesDeg: number[];
  /** The girder polygon: `girderCount` sides with corners at k × 360°/g on `radiusMm` (absent without girders). */
  ring?: { radiusMm: number; girderCount: number };
  /** Centre column first, then the ring columns at k × 360°/(columns − 1) on the ring. */
  columns: { xMm: number; yMm: number; role: 'centre' | 'ring' }[];
}

/**
 * The roof plan of a supported cone (KERNEL §7.7/§7.9), pure, drawing only: rafters evenly spaced from 0°, the
 * girder polygon on the ring r_g = Rr/2, the centre column and the ring columns evenly spaced from 0°. Any
 * other roof type → undefined. Never feeds a weight.
 */
export function tankRoofPlan(body: StructureBody): TankRoofPlan | undefined {
  if (body.roof.type !== 'cone-supported') return undefined;
  const g = tankRoofStructure(body);
  const even = (n: number) => Array.from({ length: n }, (_, k) => (k * 360) / n);
  const plan: TankRoofPlan = {
    edgeRadiusMm: g.edgeRadiusMm,
    rafterAnglesDeg: even(g.rafterCount),
    columns: [],
  };
  if (g.girderCount > 0) plan.ring = { radiusMm: g.ringRadiusMm, girderCount: g.girderCount };
  if (g.columnCount > 0) plan.columns.push({ xMm: 0, yMm: 0, role: 'centre' });
  for (const deg of even(g.ringColumnCount)) {
    const a = (deg * Math.PI) / 180;
    plan.columns.push({ xMm: g.ringRadiusMm * Math.cos(a), yMm: g.ringRadiusMm * Math.sin(a), role: 'ring' });
  }
  return plan;
}

// ── IS 803 rules (`rules.tank`) ────────────────────────────────────────────────────────────────────────

const RULES = 'rules.tank';
/** IS 803:1976 6.4.4 e): rafter centres in the outer ring at most this far apart along the circumference, mm. */
const KEY_OUTER_SPACING = 'ROOF RAFTER OUTER SPACING';
/** IS 803:1976 Fig. 9 Note 1: tanks up to `dMaxMm` have one centre column only. */
const KEY_CENTRE_ONLY = 'ROOF CENTRE COLUMN ONLY';
/** Fig. 9 Note 3: girder lengths preferably below this, mm. */
const KEY_GIRDER_LENGTH = 'ROOF GIRDER LENGTH';
/** Fig. 9 Note 4: rafter length between supports preferably below this, mm. */
const KEY_RAFTER_SPAN = 'ROOF RAFTER SPAN';

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;

function ruleRow(datasets: DatasetResolver, key: string, column: string): ResolvedRow | undefined {
  const r = datasets.row(RULES, key);
  return r.ok && num(r.value.values[column]) !== undefined ? r.value : undefined;
}

/** Rafters needed for spacing s along the circumference π·D: ceil(π·D/s), a whole number within 10⁻⁹ not rounded up. */
function rafterCountFor(diameterMm: number, spacingMm: number): number {
  const n = (Math.PI * diameterMm) / spacingMm;
  return Math.max(1, Math.ceil(n * (1 - EPS)));
}

/** The IS 803 default layout of a supported cone's structure (ADR-0073). */
export interface TankRoofStructureDefault {
  counts?: { rafters: number; girders: number; columns: number };
  /** Ring radius Rr/2 and the girder length the counts give, mm (girders only). */
  ringRadiusMm?: number;
  girderLengthMm?: number;
  /** The `rules.tank` rows the counts rest on. */
  provenance: Provenance[];
  diagnostics: Diagnostic[];
}

/**
 * Default rafter, girder and column counts for a supported cone (KERNEL §7.7, ADR-0073), for the Tank tab to
 * prefill (evaluation never adds structure the user did not enter). D = tank (nominal, inside) diameter. Rafters
 * = ceil(π·D / outer spacing) (IS 803 6.4.4 e). D ≤ the `ROOF CENTRE COLUMN ONLY` band → 1 centre column, no
 * girders (Fig. 9 Note 1). Above it, one ring at r_g = Rr/2 with the fewest girders g ≥ 3 whose side 2·r_g·sin(π/g)
 * ≤ `ROOF GIRDER LENGTH` (Note 3) and a column at each corner plus the centre (Note 2): columns g + 1. A rafter span
 * (D/2 with a centre column only, D/4 with a ring) over `ROOF RAFTER SPAN` (Note 4) → warning
 * `tank.roof-structure-default-large` (IS 803 lays out larger tanks with more rings; the counts are still given).
 * A rule row missing → `tank.roof-structure-default-unavailable`, no counts. Diagnostics carry no sourceId/path.
 */
export function tankDefaultRoofStructure(
  body: StructureBody,
  datasets: DatasetResolver,
): TankRoofStructureDefault {
  const spacing = ruleRow(datasets, KEY_OUTER_SPACING, 'value');
  const centre = ruleRow(datasets, KEY_CENTRE_ONLY, 'dMaxMm');
  const girder = ruleRow(datasets, KEY_GIRDER_LENGTH, 'value');
  const span = ruleRow(datasets, KEY_RAFTER_SPAN, 'value');
  const missing = [
    [KEY_OUTER_SPACING, spacing],
    [KEY_CENTRE_ONLY, centre],
    [KEY_GIRDER_LENGTH, girder],
    [KEY_RAFTER_SPAN, span],
  ]
    .filter(([, row]) => row === undefined)
    .map(([key]) => key as string);
  if (!spacing || !centre || !girder || !span)
    return {
      provenance: [],
      diagnostics: [
        {
          severity: 'warning',
          code: 'tank.roof-structure-default-unavailable',
          message: `No default roof structure: ${RULES} has no ${missing.join(', ')} row; enter the rafters, girders and columns.`,
        },
      ],
    };
  const D = body.diameter;
  const sOut = num(spacing.values['value'])!;
  const dCentre = num(centre.values['dMaxMm'])!;
  const lGirder = num(girder.values['value'])!;
  const lSpan = num(span.values['value'])!;
  const provenance = [spacing.provenance, centre.provenance, girder.provenance, span.provenance];
  const rafters = rafterCountFor(D, sOut);
  const diagnostics: Diagnostic[] = [];

  const large = (spanMm: number, layout: string) => {
    if (spanMm > lSpan * (1 + EPS))
      diagnostics.push({
        severity: 'warning',
        code: 'tank.roof-structure-default-large',
        message:
          `Default roof structure (${layout}) leaves rafter spans of about ${fmtDim(spanMm)} mm, over the IS 803 ` +
          `Fig. 9 preferred ${fmtDim(lSpan)} mm; IS 803 adds rings of columns for larger tanks. Check the counts.`,
      });
  };

  if (D <= dCentre * (1 + EPS)) {
    large(D / 2, 'one centre column');
    return { counts: { rafters, girders: 0, columns: 1 }, provenance, diagnostics };
  }
  const rg = tankRoof(body, { lapPct: 0 }).radiusMm / 2;
  let g = 3;
  while (2 * rg * Math.sin(Math.PI / g) > lGirder * (1 + EPS) && g < 1000) g++;
  large(D / 4, `centre column and a ring of ${g}`);
  return {
    counts: { rafters, girders: g, columns: g + 1 },
    ringRadiusMm: rg,
    girderLengthMm: 2 * rg * Math.sin(Math.PI / g),
    provenance,
    diagnostics,
  };
}

// ── lines ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Supported cone structure lines (KERNEL §7.7), only on a `cone-supported` roof, after the roof plates: source
 * `elements`, sourceId the equipment, category `welded-internal`.
 * - `<eq>:roof:rafters` (`Roof rafters`): `:section` rafters × L (given, else the slant length).
 * - `<eq>:roof:girders` (`Roof girders`): `:section` girders × L (given, else the polygon side on r_g).
 * - `<eq>:roof:columns` (`Roof columns`): a given length → `:section` columns × L; else `:centre` 1 × (H + rise)
 *   and `:ring` (columns − 1) × (H + rise/2). Flagged `installedDuringTest` (they stand in the liquid) with level
 *   range 0 … the tallest column.
 * No rafters → warning `tank.roof-structure-missing` on `body.roof.rafters`. Girders ≠ columns − 1 (a column at
 * each girder-polygon corner, plus the centre) → info `tank.roof-structure-mismatch`. With the `rules.tank`
 * `ROOF RAFTER OUTER SPACING` row loaded, π·D / rafters over it → warning `tank.roof-rafter-spacing`.
 */
export function roofStructureItems(ctx: Pick<BuilderContext, 'equipment' | 'datasets'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank' || body.roof.type !== 'cone-supported') return { items: [], diagnostics: [] };
  const roof = body.roof;
  const geo = tankRoofStructure(body);
  const sourceId = equipment.id;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  const lineOf = (
    part: 'rafters' | 'girders' | 'columns',
    label: string,
    primitives: Primitive[],
  ): LineItem => ({
    id: tankRoofLineId(sourceId, part),
    source: 'elements',
    sourceId,
    label,
    category: 'welded-internal',
    primitives,
    flags: {},
  });
  const Rr = geo.edgeRadiusMm;
  const rise = geo.riseMm;

  if (roof.rafters === undefined || roof.rafters.count === 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'tank.roof-structure-missing',
      message:
        'A supported cone roof has no rafters entered; its structure (rafters, girders, columns) is not weighed in full.',
      sourceId,
      path: 'body.roof.rafters',
    });
  }

  if (roof.rafters !== undefined) {
    const out = sectionArrayPrimitive({
      id: `${tankRoofLineId(sourceId, 'rafters')}:section`,
      array: roof.rafters,
      geometryLengthMm: geo.rafterLengthMm,
      geometryNote:
        rise === undefined
          ? undefined
          : `edge to apex, slant √(Rr ${fmtDim(Rr)}² + rise ${fmtDim(rise)}²) = ${fmtDim(geo.rafterLengthMm!)} mm`,
      path: 'body.roof.rafters',
      sourceId,
    });
    diagnostics.push(...out.diagnostics);
    if (out.primitive) items.push({ line: lineOf('rafters', 'Roof rafters', [out.primitive]) });

    const spacing = ruleRow(ctx.datasets, KEY_OUTER_SPACING, 'value');
    if (spacing && roof.rafters.count > 0) {
      const limit = num(spacing.values['value'])!;
      const actual = (Math.PI * body.diameter) / roof.rafters.count;
      if (actual > limit * (1 + EPS))
        diagnostics.push({
          severity: 'warning',
          code: 'tank.roof-rafter-spacing',
          message:
            `${roof.rafters.count} rafters round π × ${fmtDim(body.diameter)} mm are ${fmtDim(actual)} mm apart, ` +
            `over the IS 803 6.4.4 e) outer-ring limit ${fmtDim(limit)} mm; ` +
            `${rafterCountFor(body.diameter, limit)} rafters meet it.`,
          sourceId,
          path: 'body.roof.rafters.count',
        });
    }
  }

  if (roof.girders !== undefined) {
    const g = roof.girders.count;
    const out = sectionArrayPrimitive({
      id: `${tankRoofLineId(sourceId, 'girders')}:section`,
      array: roof.girders,
      geometryLengthMm: geo.girderLengthMm,
      geometryNote:
        geo.girderLengthMm === undefined
          ? undefined
          : `polygon of ${g} sides on the column ring r = Rr/2 = ${fmtDim(geo.ringRadiusMm)} mm: ` +
            `2 × ${fmtDim(geo.ringRadiusMm)} × sin(180°/${g}) = ${fmtDim(geo.girderLengthMm)} mm`,
      path: 'body.roof.girders',
      sourceId,
    });
    diagnostics.push(...out.diagnostics);
    if (out.primitive) items.push({ line: lineOf('girders', 'Roof girders', [out.primitive]) });
  }

  const g = roof.girders?.count ?? 0;
  const c = roof.columns?.count ?? 0;
  if (g !== Math.max(c - 1, 0)) {
    diagnostics.push({
      severity: 'info',
      code: 'tank.roof-structure-mismatch',
      message:
        `${g} girder(s) and ${c} column(s): the layout puts a column at every corner of the girder polygon plus ` +
        `one centre column (${g} girders → ${g + 1} columns). Weighed as entered.`,
      sourceId,
      path: 'body.roof.girders.count',
    });
  }

  if (roof.columns !== undefined && roof.columns.count > 0) {
    const cols = roof.columns;
    const id = tankRoofLineId(sourceId, 'columns');
    const primitives: Primitive[] = [];
    const H = geo.shellHeightMm;
    if (cols.length !== undefined) {
      const out = sectionArrayPrimitive({
        id: `${id}:section`,
        array: cols,
        path: 'body.roof.columns',
        sourceId,
      });
      diagnostics.push(...out.diagnostics);
      if (out.primitive) primitives.push(out.primitive);
    } else {
      const centre = sectionArrayPrimitive({
        id: `${id}:centre`,
        array: { ...cols, count: 1 },
        geometryLengthMm: geo.centreColumnHeightMm,
        geometryNote:
          rise === undefined
            ? undefined
            : `centre column, shell H ${fmtDim(H)} + rise ${fmtDim(rise)} = ${fmtDim(geo.centreColumnHeightMm!)} mm`,
        path: 'body.roof.columns',
        sourceId,
      });
      diagnostics.push(...centre.diagnostics);
      if (centre.primitive) primitives.push(centre.primitive);
      if (cols.count > 1 && centre.primitive) {
        const ring = sectionArrayPrimitive({
          id: `${id}:ring`,
          array: { ...cols, count: cols.count - 1 },
          geometryLengthMm: geo.ringColumnHeightMm,
          geometryNote:
            `ring columns at r = Rr/2 = ${fmtDim(geo.ringRadiusMm)} mm, shell H ${fmtDim(H)} + rise ${fmtDim(rise!)} ` +
            `× (1 − ${fmtDim(geo.ringRadiusMm)}/${fmtDim(Rr)}) = ${fmtDim(geo.ringColumnHeightMm!)} mm`,
          path: 'body.roof.columns',
          sourceId,
        });
        diagnostics.push(...ring.diagnostics);
        if (ring.primitive) primitives.push(ring.primitive);
      }
    }
    if (primitives.length > 0) {
      const tallest = Math.max(...primitives.map((p) => Number(p.params['L'])));
      const line = lineOf('columns', 'Roof columns', primitives);
      line.flags = { installedDuringTest: true };
      items.push({ line, levelRangeMm: { from: 0, to: tallest } });
    }
  }
  return { items, diagnostics };
}
