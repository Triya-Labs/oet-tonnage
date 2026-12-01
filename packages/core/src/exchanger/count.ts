// Exchanger tube count (docs/KERNEL.md §6.2, ADR-0056): OTL (§6.1) → tube layout → countEstimated. A
// datasheet count (`tubes.count`) always wins; the estimate travels alongside for the preview and checks.
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim, fmtSig } from '../geometry/format';
import type { ExchangerBody } from '../model/equipment';
import type { Diagnostic } from '../model/lines';
import {
  DEFAULT_TUBE_LAYOUT,
  tubeCountFormula,
  tubeLayout,
  tubeLayoutDiagnostic,
  type TubeLayout,
  type TubeLayoutDeg,
  type TubeLayoutInput,
} from './layout';
import { exchangerOtl, type ExchangerOtl } from './otl';
import { DEFAULT_BAFFLES } from './baffle-defaults';

/** Estimator settings not (yet) on the persisted body; omitted → `DEFAULT_TUBE_LAYOUT`. Lengths mm. */
export interface TubeCountOptions {
  laneWidthMm?: number;
  minBendRadiusMm?: number;
  /** Calibration factor C of the area formula (fallback only). Default 1. */
  calibration?: number;
  maxLayoutHoles?: number;
}

export interface ExchangerTubeCount {
  /** Tubes used downstream: the datasheet count when entered, else `countEstimated`. */
  count: number;
  source: 'datasheet' | 'estimated';
  /** Estimated tubes (U-tubes counted once). */
  countEstimated: number;
  /** Estimated tubesheet holes (2 × U-tubes). */
  holesEstimated: number;
  method: 'layout' | 'formula';
  /** Layout preview data; absent when the formula was used. */
  layout?: TubeLayout;
  /** Area-formula holes, unrounded (check value). */
  formulaHoles: number;
  otl: ExchangerOtl;
  /**
   * NTIW baffles: tube centres are kept only in the band |y| ≤ this, the window chord ID·(0.5 − cut) (KERNEL §6.2,
   * ADR-0063); absent for the other baffle types.
   */
  ntiwBandMm?: number;
  /** Basis, e.g. `13 tubes estimated: 90° layout, pitch 25 mm, OD 19 mm, 1 pass inside OTL 120 mm (area check 12.8 holes)`. */
  note: string;
  /** Non-fatal notes (info). */
  diagnostics: Diagnostic[];
}

/**
 * Tube count of an exchanger body (KERNEL §6.2, ADR-0056): `exchangerOtl` → `tubeLayout` with the body's tube
 * OD, pitch, layout angle, passes, U-tube flag and impingement plate (width, thickness) and the options' lane
 * width and U-bend radius. Above `maxLayoutHoles` (by the formula) the area formula is used instead
 * (`exchanger.layout-formula`, info). `tubes.count` wins over the estimate; when it differs from it by more than
 * 10 %, `exchanger.tube-count-differs` (info). Errors (no result): the OTL's diagnostics and the layout's input
 * checks. Lengths mm.
 */
export function exchangerTubeCount(
  datasets: DatasetResolver,
  body: ExchangerBody,
  options: TubeCountOptions = {},
): { ok: true; value: ExchangerTubeCount } | { ok: false; diagnostic: Diagnostic } {
  const otl = exchangerOtl(datasets, body);
  if (!otl.ok) return otl;
  const t = body.tubes;
  const input: TubeLayoutInput = {
    otlMm: otl.value.otlMm,
    tubeOdMm: t.od,
    pitchMm: t.pitch,
    layoutDeg: t.layoutDeg as TubeLayoutDeg,
    passes: t.passes,
    uTube: t.uTube,
    laneWidthMm: options.laneWidthMm ?? DEFAULT_TUBE_LAYOUT.laneWidthMm,
    ...(options.minBendRadiusMm === undefined ? {} : { minBendRadiusMm: options.minBendRadiusMm }),
    ...(body.impingement
      ? { impingement: { widthMm: body.impingement.width, thicknessMm: body.impingement.thickness } }
      : {}),
  };
  const diagnostics: Diagnostic[] = [];
  const band = ntiwBandMm(body, otl.value.shellIdMm);
  const formula = bandFormula(input, tubeCountFormula(input, options.calibration ?? 1), band);
  const max = options.maxLayoutHoles ?? DEFAULT_TUBE_LAYOUT.maxLayoutHoles;

  let countEstimated: number;
  let holesEstimated: number;
  let layout: TubeLayout | undefined;
  if (formula.holes > max) {
    const bad = tubeLayoutDiagnostic(input);
    if (bad) return { ok: false, diagnostic: bad };
    countEstimated = formula.tubeCount;
    holesEstimated = t.uTube ? 2 * formula.tubeCount : formula.tubeCount;
    diagnostics.push({
      severity: 'info',
      code: 'exchanger.layout-formula',
      message: `About ${fmtSig(formula.holes)} holes is more than the ${max} the layout draws; the count is from the area formula.`,
      path: 'body.tubes',
    });
  } else {
    const r = tubeLayout(input);
    if (!r.ok) return r;
    layout = band === undefined ? r.value : layoutInBand(r.value, band);
    countEstimated = layout.tubeCount;
    holesEstimated = layout.holeCount;
  }

  const what = t.uTube ? 'U-tubes' : 'tubes';
  const passes = `${t.passes} pass${t.passes === 1 ? '' : 'es'}`;
  const how = layout ? `${t.layoutDeg}° layout` : `area formula, ${t.layoutDeg}°`;
  const estimate =
    `${countEstimated} ${what} estimated: ${how}, pitch ${fmtDim(t.pitch)} mm, OD ${fmtDim(t.od)} mm, ` +
    `${passes} inside OTL ${fmtDim(otl.value.otlMm)} mm` +
    (band === undefined ? '' : `, NTIW band |y| ≤ ${fmtDim(band)} mm`) +
    ` (area check ${fmtSig(formula.holes, 3)} holes)`;

  const datasheet = t.count;
  if (
    datasheet !== undefined &&
    countEstimated > 0 &&
    Math.abs(datasheet - countEstimated) / countEstimated > 0.1
  ) {
    diagnostics.push({
      severity: 'info',
      code: 'exchanger.tube-count-differs',
      message: `Datasheet ${datasheet} ${what} differs from the estimate ${countEstimated} by more than 10 %.`,
      path: 'body.tubes.count',
    });
  }
  return {
    ok: true,
    value: {
      count: datasheet ?? countEstimated,
      source: datasheet === undefined ? 'estimated' : 'datasheet',
      countEstimated,
      holesEstimated,
      method: layout ? 'layout' : 'formula',
      ...(layout ? { layout } : {}),
      formulaHoles: formula.holes,
      otl: otl.value,
      ...(band === undefined ? {} : { ntiwBandMm: band }),
      note:
        datasheet === undefined
          ? estimate
          : `${datasheet} ${what} from the datasheet (${layout ? 'layout' : 'formula'} estimate ${countEstimated})`,
      diagnostics,
    },
  };
}

/**
 * Half height of the NTIW tube band, mm (KERNEL §6.2, ADR-0063): with no-tubes-in-window baffles the windows hold
 * no tubes, so tube centres stay in |y| ≤ d = ID·(0.5 − cut), the window chord of §6.4 (cut = `baffles.cutPct`,
 * else `DEFAULT_BAFFLES.cutPct`). `undefined` for the other baffle types or a cut outside (0, 0.5) (the baffles
 * report that).
 */
export function ntiwBandMm(body: ExchangerBody, shellIdMm: number): number | undefined {
  if (body.baffles.type !== 'ntiw') return undefined;
  const cut = body.baffles.cutPct ?? DEFAULT_BAFFLES.cutPct;
  if (!(cut > 0 && cut < 0.5)) return undefined;
  return shellIdMm * (0.5 - cut);
}

/** Circle segment area beyond a chord at distance d from the centre, radius r (mm²). */
function segment(r: number, d: number): number {
  if (d >= r) return 0;
  if (d <= -r) return Math.PI * r * r;
  return r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d);
}

/**
 * The area formula restricted to the NTIW band: holes × (1 − 2·seg(Rc, d)/(π·Rc²)), Rc = (OTL − OD)/2, rounded as
 * `tubeCountFormula` rounds (straight: down to a multiple of passes; U-tubes ⌊holes/2⌋).
 */
function bandFormula(
  input: TubeLayoutInput,
  f: { holes: number; tubeCount: number },
  band: number | undefined,
): { holes: number; tubeCount: number } {
  if (band === undefined) return f;
  const rc = (input.otlMm - input.tubeOdMm) / 2;
  const circle = Math.PI * rc * rc;
  const share = circle > 0 ? Math.max(0, 1 - (2 * segment(rc, band)) / circle) : 0;
  const holes = f.holes * share;
  const n = Math.max(1, input.passes);
  return { holes, tubeCount: input.uTube ? Math.floor(holes / 2) : Math.floor(holes / n) * n };
}

/**
 * A layout with only the tube centres in |y| ≤ band (centres on the chord stay, as the baffle holes of §6.4
 * count them). U-tube legs are mirrored across y = 0, so pairs stay whole; the bend statistics are recounted.
 */
function layoutInBand(layout: TubeLayout, band: number): TubeLayout {
  const holes = layout.holes.filter((h) => Math.abs(h.y) <= band + 1e-9);
  const compartmentHoles = layout.compartmentHoles.map(() => 0);
  for (const h of holes) compartmentHoles[h.compartment]!++;
  const out: TubeLayout = {
    ...layout,
    holes,
    holeCount: holes.length,
    tubeCount: layout.uTube ? holes.length / 2 : holes.length,
    compartmentHoles,
  };
  if (layout.uTube) {
    const radii = holes.filter((h) => h.y > 0).map((h) => h.y);
    const sum = radii.reduce((a, r) => a + r, 0);
    out.uTube = {
      legHoles: radii.length,
      minBendRadiusMm: radii.length ? Math.min(...radii) : 0,
      maxBendRadiusMm: radii.length ? Math.max(...radii) : 0,
      meanBendRadiusMm: radii.length ? sum / radii.length : 0,
      bendLengthTotalMm: Math.PI * sum,
    };
  }
  return out;
}
