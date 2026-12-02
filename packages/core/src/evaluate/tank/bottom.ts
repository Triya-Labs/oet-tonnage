// Tank bottom (docs/KERNEL.md §7.5, PRD §10, ADR-0067): sketch plates over a disc that projects beyond the shell,
// an optional annular ring under the shell at the bottom's edge, the lap-weld allowance on lapped plates, and the
// upper floor of a double bottom. Lengths mm, areas m², volumes m³. The builder never weighs: geometry/ does,
// with the material evaluate/ resolves (the plate form-default; the bottom has no material field).
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';

/**
 * Projection of the bottom beyond the outside face of the bottom shell course, mm (ADR-0067). An engineering
 * default with no field to edit it yet (adding one is a schema change); review issue in ADR-0067.
 */
export const DEFAULT_TANK_BOTTOM_PROJECTION_MM = 50;

/** One lap-welded plate layer of the bottom: a disc. */
export interface TankBottomDisc {
  diameterMm: number;
  thicknessMm: number;
  /** Covered area π/4·d², m². */
  areaM2: number;
  /** Plate area with the lap allowance, covered × (1 + lap), m². */
  plateAreaM2: number;
  /** Plate volume plateArea × t, m³ (× ρ = finished kg). */
  volumeM3: number;
}

/** The annular ring under the shell (butt-welded, no lap). */
export interface TankBottomAnnular {
  /** Radial width of the ring plates, mm. */
  widthMm: number;
  thicknessMm: number;
  /** = the bottom's outside diameter Db, mm. */
  outsideDiameterMm: number;
  /** Db − 2·w, mm. */
  insideDiameterMm: number;
  /** π/4·(Db² − (Db − 2w)²) = π·w·(Db − w), m². */
  areaM2: number;
  /** area × t, m³. */
  volumeM3: number;
}

/** Geometry of a tank bottom (KERNEL §7.5), as the bottom form and the BOM show it. */
export interface TankBottomGeometry {
  /** Lap allowance in force: `bottom.lapPct` ?? the project's `lapAllowancePct.bottom` (fraction). */
  lapPct: number;
  /** Do = D + 2·t1 (t1 = bottom course thickness), mm. */
  shellOutsideDiameterMm: number;
  projectionMm: number;
  /** Db = Do + 2·projection, mm. */
  outsideDiameterMm: number;
  annular?: TankBottomAnnular;
  /** Sketch plates: the disc inside the annular ring (Db − 2w), or the whole bottom (Db) without one. */
  sketch: TankBottomDisc;
  /** Double bottom: the upper floor, a disc of the inside diameter D in sketch-plate thickness. */
  upper?: TankBottomDisc;
  /** Input problems (no `sourceId`; the builder adds the equipment's). */
  diagnostics: Diagnostic[];
}

function disc(diameterMm: number, thicknessMm: number, lapPct: number): TankBottomDisc {
  const areaM2 = (Math.PI / 4) * diameterMm * diameterMm * 1e-6;
  const plateAreaM2 = areaM2 * (1 + lapPct);
  return { diameterMm, thicknessMm, areaM2, plateAreaM2, volumeM3: plateAreaM2 * thicknessMm * 1e-3 };
}

/**
 * Tank bottom geometry (KERNEL §7.5), pure: Db = D + 2·t1 + 2·projection (projection
 * `DEFAULT_TANK_BOTTOM_PROJECTION_MM`); with `annularWidth` w a butt-welded ring Db … Db − 2w of `annularThickness`
 * (else the sketch thickness, warning) and sketch plates over the disc inside it; without, sketch plates over the
 * whole Db. Sketch plates (and a double bottom's upper floor, a disc of D) × (1 + lap). A thickness without a
 * width, or a width ≥ Db/2, gives no ring (warning). Lengths mm, areas m², volumes m³.
 */
export function tankBottom(
  body: Pick<TankBody, 'diameter' | 'courses' | 'bottom'>,
  opts: { lapPct: number },
): TankBottomGeometry {
  const b = body.bottom;
  const lapPct = b.lapPct ?? opts.lapPct;
  const t1 = body.courses[0]?.thickness ?? 0;
  const shellOutsideDiameterMm = body.diameter + 2 * t1;
  const projectionMm = DEFAULT_TANK_BOTTOM_PROJECTION_MM;
  const Db = shellOutsideDiameterMm + 2 * projectionMm;
  const diagnostics: Diagnostic[] = [];

  let annular: TankBottomAnnular | undefined;
  const w = b.annularWidth;
  if (w === undefined) {
    if (b.annularThickness !== undefined)
      diagnostics.push({
        severity: 'warning',
        code: 'tank.annular-width-missing',
        message: `Annular plate thickness ${fmtDim(b.annularThickness)} mm has no width; no annular ring is weighed and the sketch plates cover the whole bottom.`,
        path: 'body.bottom.annularWidth',
      });
  } else if (w >= Db / 2) {
    diagnostics.push({
      severity: 'warning',
      code: 'tank.annular-too-wide',
      message: `Annular width ${fmtDim(w)} mm reaches the centre of a ${fmtDim(Db)} mm bottom; no annular ring is weighed and the sketch plates cover the whole bottom.`,
      path: 'body.bottom.annularWidth',
    });
  } else {
    let t = b.annularThickness;
    if (t === undefined) {
      t = b.sketchThickness;
      diagnostics.push({
        severity: 'warning',
        code: 'tank.annular-thickness-missing',
        message: `Annular ring has no thickness; the sketch plate thickness ${fmtDim(t)} mm is used.`,
        path: 'body.bottom.annularThickness',
      });
    }
    const areaM2 = Math.PI * w * (Db - w) * 1e-6;
    annular = {
      widthMm: w,
      thicknessMm: t,
      outsideDiameterMm: Db,
      insideDiameterMm: Db - 2 * w,
      areaM2,
      volumeM3: areaM2 * t * 1e-3,
    };
  }

  const out: TankBottomGeometry = {
    lapPct,
    shellOutsideDiameterMm,
    projectionMm,
    outsideDiameterMm: Db,
    sketch: disc(annular ? annular.insideDiameterMm : Db, b.sketchThickness, lapPct),
    diagnostics,
  };
  if (annular) out.annular = annular;
  if (b.type === 'double') out.upper = disc(body.diameter, b.sketchThickness, lapPct);
  return out;
}

/** Line id of a bottom part: `<equipmentId>:bottom:<annular|sketch|upper>`. */
export function tankBottomLineId(equipmentId: string, part: 'annular' | 'sketch' | 'upper'): string {
  return `${equipmentId}:bottom:${part}`;
}

const pct = (f: number) => `${fmtSig(f * 100, 4)} %`;

/**
 * Tank bottom lines (KERNEL §7.5): `<eq>:bottom:annular` (when a ring is entered), `<eq>:bottom:sketch`, and
 * `<eq>:bottom:upper` (double bottom), each one solid `volume` primitive `:plate` (form `plate`, the plate
 * form-default; source `elements`, sourceId the equipment, category `pressure`): volumeM3 = plate volume, areaM2 =
 * covered area. The note gives diameters, widths, thickness and lap so the basis can be recomputed by hand.
 */
export function bottomItems(ctx: Pick<BuilderContext, 'equipment' | 'settings'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment, settings } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const g = tankBottom(body, { lapPct: settings.lapAllowancePct.bottom });
  const t1 = body.courses[0]?.thickness ?? 0;
  const edge =
    `Db ${fmtDim(g.outsideDiameterMm)} = ID ${fmtDim(body.diameter)} + 2 × t1 ${fmtDim(t1)}` +
    ` + 2 × projection ${fmtDim(g.projectionMm)}`;

  const line = (
    part: 'annular' | 'sketch' | 'upper',
    label: string,
    volumeM3: number,
    areaM2: number,
    note: string,
  ) => {
    const id = tankBottomLineId(equipment.id, part);
    const l: LineItem = {
      id,
      source: 'elements',
      sourceId: equipment.id,
      label,
      category: 'pressure',
      primitives: [
        { id: `${id}:plate`, kind: 'volume', params: { volumeM3, areaM2 }, qty: 1, form: 'plate', note },
      ],
      flags: {},
    };
    return { line: l };
  };

  const lapNote = (d: TankBottomDisc) =>
    `π/4 × ${fmtSig(d.diameterMm / 1000, 6)}² = ${fmtSig(d.areaM2)} m² × (1 + lap ${pct(g.lapPct)})` +
    ` = ${fmtSig(d.plateAreaM2)} m² × t ${fmtDim(d.thicknessMm)} mm`;

  const items: BuiltItem[] = [];
  if (g.annular) {
    const a = g.annular;
    items.push(
      line(
        'annular',
        'Bottom annular ring',
        a.volumeM3,
        a.areaM2,
        `annular ring w ${fmtDim(a.widthMm)} × t ${fmtDim(a.thicknessMm)} mm, Ø ${fmtDim(a.outsideDiameterMm)} … ` +
          `${fmtDim(a.insideDiameterMm)} (${edge}): π × ${fmtSig(a.widthMm / 1000, 6)} × ` +
          `${fmtSig((a.outsideDiameterMm - a.widthMm) / 1000, 6)} = ${fmtSig(a.areaM2)} m² × t ${fmtDim(a.thicknessMm)} mm, butt-welded (no lap)`,
      ),
    );
  }
  const s = g.sketch;
  items.push(
    line(
      'sketch',
      'Bottom sketch plates',
      s.volumeM3,
      s.areaM2,
      `sketch plates Ø ${fmtDim(s.diameterMm)} × t ${fmtDim(s.thicknessMm)} mm` +
        `${g.annular ? ' (inside the annular ring)' : ` (${edge})`}: ${lapNote(s)}`,
    ),
  );
  if (g.upper) {
    const u = g.upper;
    items.push(
      line(
        'upper',
        'Double bottom upper floor',
        u.volumeM3,
        u.areaM2,
        `double bottom upper floor Ø ${fmtDim(u.diameterMm)} (ID) × t ${fmtDim(u.thicknessMm)} mm: ${lapNote(u)}`,
      ),
    );
  }
  return { items, diagnostics: g.diagnostics.map((d) => ({ ...d, sourceId: equipment.id })) };
}
