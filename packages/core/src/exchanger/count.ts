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
  const formula = tubeCountFormula(input, options.calibration ?? 1);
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
    layout = r.value;
    countEstimated = layout.tubeCount;
    holesEstimated = layout.holeCount;
  }

  const what = t.uTube ? 'U-tubes' : 'tubes';
  const passes = `${t.passes} pass${t.passes === 1 ? '' : 'es'}`;
  const how = layout ? `${t.layoutDeg}° layout` : `area formula, ${t.layoutDeg}°`;
  const estimate =
    `${countEstimated} ${what} estimated: ${how}, pitch ${fmtDim(t.pitch)} mm, OD ${fmtDim(t.od)} mm, ` +
    `${passes} inside OTL ${fmtDim(otl.value.otlMm)} mm (area check ${fmtSig(formula.holes, 3)} holes)`;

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
      note:
        datasheet === undefined
          ? estimate
          : `${datasheet} ${what} from the datasheet (${layout ? 'layout' : 'formula'} estimate ${countEstimated})`,
      diagnostics,
    },
  };
}
