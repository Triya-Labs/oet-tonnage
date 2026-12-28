// Quick-thickness helper (docs/KERNEL.md §20, PRD §15, ADR-0088): a preliminary ASME VIII-1 internal-pressure
// thickness for a cylinder (UG-27(c)(1)), a 2:1 ellipsoidal, torispherical or hemispherical head (UG-32,
// Appendix 1-4) or a cone (UG-32(g) / Appendix 1-4(e)), plus the corrosion allowance and an optional mill
// tolerance, rounded up to the project plate series. The result is a `ThicknessHelperRecord` for the element.
// Pressure MPa (N/mm²), temperature °C, stress MPa, lengths mm. Pure; bad input becomes Diagnostics.
// The formulas are the standard published forms; the code text is paywalled, so a Review issue asks a human to
// check them (and the paragraph labels, which move between editions) against the edition in force.
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim, fmtSig } from '../geometry/format';
import type { Element, ThicknessHelperRecord } from '../model/equipment';
import type { Diagnostic } from '../model/lines';
import { STRESS_DATASET, allowableStress } from './stress';

/** Components the helper sizes (`ThicknessHelperRecord.component`). */
export type HelperComponent = ThicknessHelperRecord['component'];

/** UG-16(b): minimum thickness of shells and heads after forming, exclusive of corrosion allowance, mm. */
export const HELPER_MIN_THICKNESS_MM = 1.5;

/** Torispherical knuckle default as a fraction of the inside diameter (same default as KERNEL §2 heads). */
const TORI_KNUCKLE_DEFAULT = 0.06;
/** Appendix 1-4(d) tabulates M up to L/r = 16 2/3. */
const TORI_MAX_L_OVER_R = 50 / 3;

/** Geometry the helper sizes. Dimensions in mm on the element's own basis. */
export interface ThicknessHelperGeometry {
  component: HelperComponent;
  /** A whole sphere shell (`sphere-shell` element): the hemispherical formula, labelled UG-27(d). */
  sphere?: boolean | undefined;
  diameterBasis: 'ID' | 'OD';
  /** Shell or head diameter; for a cone the large end, mm. */
  diameter: number;
  /** Torispherical inside crown radius L, mm (default the inside diameter). */
  crownRadius?: number | undefined;
  /** Torispherical inside knuckle radius r, mm (default 0.06 × inside diameter). */
  knuckleRadius?: number | undefined;
  /** Cone half-apex angle α, degrees, 0 < α < 90. */
  halfAngleDeg?: number | undefined;
}

/** Where S comes from: typed, or a spec looked up in a `stress.*` table at the design temperature. */
export type ThicknessHelperStress = { mpa: number } | { spec: string; dataset?: string | undefined };

/** Helper inputs (PRD §15). */
export interface ThicknessHelperInput {
  geometry: ThicknessHelperGeometry;
  /** Internal design pressure at the component (incl. any liquid head the user adds), MPa (gauge). */
  designPressureMPa: number;
  /** Design metal temperature, °C. */
  designTempC: number;
  stress: ThicknessHelperStress;
  /** Joint efficiency E, fraction 0 < E ≤ 1. */
  jointEfficiency: number;
  /** Corrosion allowance, mm (≥ 0). */
  corrosionAllowance: number;
  /** Mill under-tolerance as a fraction of nominal (e.g. 0.125 for pipe), 0 ≤ m < 1; default 0 (plate). */
  millTolerance?: number | undefined;
  /** Ordered plate thicknesses, mm ascending (`settings.plateSeriesMm`). Empty → rounded up to 0.1 mm. */
  plateSeriesMm: readonly number[];
  /**
   * A practical minimum of the ordered plate, mm, corrosion allowance and mill tolerance included (KERNEL §20.4). With
   * one, a design pressure of 0 (atmospheric) is accepted.
   */
  minimumMm?: number | undefined;
  /** What that minimum is, for the calculation line; default `practical minimum`. */
  minimumName?: string | undefined;
}

export interface ThicknessHelperOptions {
  /** Needed for a `{ spec }` stress. */
  datasets?: Pick<DatasetResolver, 'rows'> | undefined;
  /** Element id put on diagnostics. */
  sourceId?: string | undefined;
}

/** `quickThickness` result. `record` is absent when an input error stops the calculation. */
export interface ThicknessHelperResult {
  record?: ThicknessHelperRecord;
  /** Pressure thickness from the formula in the corroded condition, before the UG-16(b) minimum, mm. */
  formulaThicknessMm?: number;
  /** Allowable stress used, MPa, and its basis (typed or the table lookup). */
  stressMPa?: number;
  stressBasis?: string;
  diagnostics: Diagnostic[];
}

const LABEL: Record<HelperComponent, string> = {
  cylinder: 'Cylinder',
  'head-hemi': 'Hemispherical head',
  'head-ellip': '2:1 ellipsoidal head',
  'head-tori': 'Torispherical head',
  cone: 'Cone',
};

const f5 = (n: number) => fmtSig(n, 5);

/** Smallest plate ≥ t (10⁻⁹ mm slack), else `undefined`. */
function roundUpToSeries(t: number, series: readonly number[]): number | undefined {
  for (const p of series) if (p >= t - 1e-9) return p;
  return undefined;
}

/** t rounded up to 0.1 mm (PRD §20 thickness rounding), with a 10⁻⁹ mm slack. */
function ceilTenth(t: number): number {
  return Math.ceil(t * 10 - 1e-7) / 10;
}

interface Formula {
  method: string;
  t: number;
  /** Geometry as used, e.g. `R = 1000 + CA 3 = 1003 mm (corroded)`. */
  geometry: string;
  /** `t = P·R/(S·E − 0.6·P) = 1.5 × 1003 / (117.215 − 0.9)`. */
  text: string;
  warnings: { code: string; path: string; message: string }[];
}

/**
 * The helper geometry of an element (KERNEL §20.1): `shell` → cylinder, `sphere-shell` → hemispherical formula
 * (UG-27(d)), dished heads and cones as themselves (cone half-angle from the two diameters and the height, the
 * larger diameter governing). Flat heads, skirts, flanges and spools are not sized: `helper.element-unsupported`.
 */
export function thicknessHelperGeometry(
  e: Pick<
    Element,
    'id' | 'type' | 'diameterBasis' | 'diameter' | 'diameter2' | 'length' | 'crownRadius' | 'knuckleRadius'
  >,
): { ok: true; geometry: ThicknessHelperGeometry } | { ok: false; diagnostic: Diagnostic } {
  const base = { diameterBasis: e.diameterBasis, diameter: e.diameter };
  switch (e.type) {
    case 'shell':
      return { ok: true, geometry: { component: 'cylinder', ...base } };
    case 'sphere-shell':
      return { ok: true, geometry: { component: 'head-hemi', sphere: true, ...base } };
    case 'head-hemi':
    case 'head-ellip':
      return { ok: true, geometry: { component: e.type, ...base } };
    case 'head-tori':
      return {
        ok: true,
        geometry: {
          component: 'head-tori',
          ...base,
          ...(e.crownRadius !== undefined ? { crownRadius: e.crownRadius } : {}),
          ...(e.knuckleRadius !== undefined ? { knuckleRadius: e.knuckleRadius } : {}),
        },
      };
    case 'cone': {
      const d2 = e.diameter2;
      const h = e.length;
      if (d2 === undefined || h === undefined || !(h > 0) || d2 === e.diameter) {
        return {
          ok: false,
          diagnostic: {
            severity: 'error',
            code: 'helper.cone-angle-missing',
            message: 'the cone needs both diameters and its height for the half-apex angle.',
            sourceId: e.id,
            path: 'geometry.halfAngleDeg',
          },
        };
      }
      const halfAngleDeg = (Math.atan(Math.abs(e.diameter - d2) / 2 / h) * 180) / Math.PI;
      return {
        ok: true,
        geometry: {
          component: 'cone',
          diameterBasis: e.diameterBasis,
          diameter: Math.max(e.diameter, d2),
          halfAngleDeg,
        },
      };
    }
    default:
      return {
        ok: false,
        diagnostic: {
          severity: 'error',
          code: 'helper.element-unsupported',
          message: `the quick-thickness helper sizes shells, dished heads, cones and sphere shells only, not ${e.type}.`,
          sourceId: e.id,
          path: 'type',
        },
      };
  }
}

/**
 * Preliminary ASME VIII-1 thickness under internal pressure (KERNEL §20.1, PRD §15, ADR-0088). Dimensions in
 * the corroded condition: on an ID basis the inside radius grows by CA; on an OD basis the published
 * outside-dimension forms apply (they equal the inside forms with inside = outside − 2·t). Then
 * t = max(formula, 1.5 mm UG-16(b)) + CA, ÷ (1 − mill tolerance), rounded up to the plate series (above it,
 * up to 0.1 mm with `helper.plate-series-exceeded`). Out-of-range checks are warnings; never throws.
 */
export function quickThickness(
  input: ThicknessHelperInput,
  options: ThicknessHelperOptions = {},
): ThicknessHelperResult {
  const diagnostics: Diagnostic[] = [];
  const src = options.sourceId !== undefined ? { sourceId: options.sourceId } : {};
  const err = (code: string, path: string, message: string) =>
    diagnostics.push({ severity: 'error', code, message, path, ...src });
  const g = input.geometry;
  const P = input.designPressureMPa;
  const T = input.designTempC;
  const E = input.jointEfficiency;
  const CA = input.corrosionAllowance;
  const m = input.millTolerance ?? 0;

  const practical = input.minimumMm ?? 0;
  if (!(Number.isFinite(P) && (P > 0 || (P === 0 && practical > 0))))
    err(
      'helper.input-invalid',
      'designPressureMPa',
      'design pressure must be greater than 0 (internal pressure only).',
    );
  if (!Number.isFinite(T)) err('helper.input-invalid', 'designTempC', 'design temperature must be a number.');
  if (!(Number.isFinite(E) && E > 0 && E <= 1))
    err('helper.input-invalid', 'jointEfficiency', 'joint efficiency must be greater than 0 and at most 1.');
  if (!(Number.isFinite(CA) && CA >= 0))
    err('helper.input-invalid', 'corrosionAllowance', 'corrosion allowance must be 0 or more.');
  if (!(Number.isFinite(m) && m >= 0 && m < 1))
    err(
      'helper.input-invalid',
      'millTolerance',
      'mill tolerance must be at least 0 and less than 1 (a fraction).',
    );
  if (!(Number.isFinite(g.diameter) && g.diameter > 0))
    err('helper.input-invalid', 'geometry.diameter', 'diameter must be greater than 0.');
  if (g.component === 'head-tori') {
    if (g.crownRadius !== undefined && !(Number.isFinite(g.crownRadius) && g.crownRadius > 0))
      err('helper.input-invalid', 'geometry.crownRadius', 'crown radius must be greater than 0.');
    if (g.knuckleRadius !== undefined && !(Number.isFinite(g.knuckleRadius) && g.knuckleRadius > 0))
      err('helper.input-invalid', 'geometry.knuckleRadius', 'knuckle radius must be greater than 0.');
  }
  if (g.component === 'cone') {
    const a = g.halfAngleDeg;
    if (a === undefined)
      err('helper.cone-angle-missing', 'geometry.halfAngleDeg', 'the cone half-apex angle is missing.');
    else if (!(Number.isFinite(a) && a > 0 && a < 90))
      err(
        'helper.input-invalid',
        'geometry.halfAngleDeg',
        'the cone half-apex angle must be between 0° and 90°.',
      );
  }

  // Allowable stress: typed, or the table at the design temperature.
  let S: number | undefined;
  let stressBasis: string | undefined;
  if ('mpa' in input.stress) {
    if (Number.isFinite(input.stress.mpa) && input.stress.mpa > 0) {
      S = input.stress.mpa;
      stressBasis = `S ${fmtDim(S)} MPa (typed)`;
    } else err('helper.input-invalid', 'stress', 'allowable stress must be greater than 0.');
  } else if (!options.datasets) {
    err(
      'helper.stress-table-missing',
      'stress',
      `no S table is loaded (${input.stress.dataset ?? STRESS_DATASET}); type S instead.`,
    );
  } else if (Number.isFinite(T)) {
    const r = allowableStress(options.datasets, input.stress.spec, T, { dataset: input.stress.dataset });
    if (r.ok) {
      S = r.value.stressMPa;
      stressBasis = r.value.basis;
    } else diagnostics.push({ ...r.diagnostic, ...src });
  }

  if (diagnostics.some((d) => d.severity === 'error') || S === undefined) return { diagnostics };

  const SE = S * E;
  const f = formula(g, P, SE, CA);
  if ('error' in f) {
    err(f.code, f.path, f.error);
    return { stressMPa: S, ...(stressBasis ? { stressBasis } : {}), diagnostics };
  }
  for (const w of f.warnings)
    diagnostics.push({ severity: 'warning', code: w.code, path: w.path, message: w.message, ...src });

  const tFormula = f.t;
  const minGoverns = tFormula < HELPER_MIN_THICKNESS_MM;
  const tP = minGoverns ? HELPER_MIN_THICKNESS_MM : tFormula;
  const tCA = tP + CA;
  const tPressure = tCA / (1 - m);
  const practicalGoverns = practical > tPressure;
  const tReq = practicalGoverns ? practical : tPressure;
  let selected = roundUpToSeries(tReq, input.plateSeriesMm);
  let rounding: string;
  if (selected !== undefined) rounding = 'plate series';
  else {
    selected = ceilTenth(tReq);
    if (input.plateSeriesMm.length > 0) {
      rounding = 'above the plate series, up to 0.1 mm';
      diagnostics.push({
        severity: 'warning',
        code: 'helper.plate-series-exceeded',
        path: 'plateSeriesMm',
        message: `required ${f5(tReq)} mm is above the plate series (max ${fmtDim(input.plateSeriesMm[input.plateSeriesMm.length - 1]!)} mm); rounded up to ${fmtDim(selected)} mm.`,
        ...src,
      });
    } else rounding = 'up to 0.1 mm, no plate series';
  }

  const parts = [
    `${g.component === 'head-hemi' && g.sphere ? 'Sphere shell' : LABEL[g.component]} (${f.method}), ` +
      `${g.diameterBasis} ${fmtDim(g.diameter)} mm: P ${fmtDim(P)} MPa, T ${fmtDim(T)} °C, ${stressBasis}, E ${fmtDim(E)}, CA ${fmtDim(CA)} mm`,
    f.geometry,
    `t = ${f.text} = ${f5(tFormula)} mm`,
  ];
  if (minGoverns) parts.push(`UG-16(b) minimum ${fmtDim(HELPER_MIN_THICKNESS_MM)} mm governs`);
  parts.push(`+ CA ${fmtDim(CA)} = ${f5(tCA)} mm`);
  if (m > 0) parts.push(`÷ (1 − ${fmtDim(m)}) mill tolerance = ${f5(tPressure)} mm`);
  if (practicalGoverns) parts.push(`${input.minimumName ?? 'practical minimum'} ${f5(practical)} mm governs`);
  parts.push(`→ ${fmtDim(selected)} mm (${rounding})`);
  if (g.component === 'cone') parts.push('cone-to-cylinder junctions (Appendix 1-5) not checked');
  const calcLine = `${parts.join('; ')}. Preliminary (PRD §15), not a design calculation.`;

  const record: ThicknessHelperRecord = {
    component: g.component,
    method: f.method,
    designPressureMPa: P,
    designTempC: T,
    allowableStressMPa: S,
    jointEfficiency: E,
    corrosionAllowance: CA,
    requiredThickness: tReq,
    selectedThickness: selected,
    calcLine,
  };
  return {
    record,
    formulaThicknessMm: tFormula,
    stressMPa: S,
    ...(stressBasis ? { stressBasis } : {}),
    diagnostics,
  };
}

type FormulaResult = Formula | { error: string; code: string; path: string };

function tooHigh(den: string): FormulaResult {
  return {
    error: `the design pressure is too high for this formula (${den} ≤ 0).`,
    code: 'helper.pressure-too-high',
    path: 'designPressureMPa',
  };
}

/** The pressure thickness of one component in the corroded condition (KERNEL §20.1 table). */
function formula(g: ThicknessHelperGeometry, P: number, SE: number, CA: number): FormulaResult {
  const id = g.diameterBasis === 'ID';
  const D = g.diameter;
  const warnings: Formula['warnings'] = [];
  const SEt = fmtSig(SE, 6);
  switch (g.component) {
    case 'cylinder': {
      if (id) {
        const R = D / 2 + CA;
        const den = SE - 0.6 * P;
        if (!(den > 0)) return tooHigh('S·E − 0.6·P');
        const t = (P * R) / den;
        if (P > 0.385 * SE || t > R / 2)
          warnings.push(rangeWarning('UG-27(c)(1)', 'P ≤ 0.385·S·E and t ≤ R/2', 'Appendix 1-2'));
        return {
          method: 'UG-27(c)(1)',
          t,
          geometry: `R = ${fmtDim(D / 2)} + CA ${fmtDim(CA)} = ${f5(R)} mm (inside, corroded)`,
          text: `P·R/(S·E − 0.6·P) = ${fmtDim(P)} × ${f5(R)} / (${SEt} − ${f5(0.6 * P)})`,
          warnings,
        };
      }
      const Ro = D / 2;
      const t = (P * Ro) / (SE + 0.4 * P);
      if (P > 0.385 * SE || t > (Ro - t) / 2)
        warnings.push(rangeWarning('Appendix 1-1(a)(1)', 'P ≤ 0.385·S·E and t ≤ R/2', 'Appendix 1-2'));
      return {
        method: 'Appendix 1-1(a)(1)',
        t,
        geometry: `Ro = ${f5(Ro)} mm (outside)`,
        text: `P·Ro/(S·E + 0.4·P) = ${fmtDim(P)} × ${f5(Ro)} / (${SEt} + ${f5(0.4 * P)})`,
        warnings,
      };
    }
    case 'head-hemi': {
      const label = g.sphere ? 'UG-27(d)' : 'UG-32(f)';
      if (id) {
        const R = D / 2 + CA;
        const den = 2 * SE - 0.2 * P;
        if (!(den > 0)) return tooHigh('2·S·E − 0.2·P');
        const t = (P * R) / den;
        if (P > 0.665 * SE || t > 0.356 * R)
          warnings.push(rangeWarning(label, 'P ≤ 0.665·S·E and t ≤ 0.356·R', 'Appendix 1-3'));
        return {
          method: label,
          t,
          geometry: `R = ${fmtDim(D / 2)} + CA ${fmtDim(CA)} = ${f5(R)} mm (inside, corroded)`,
          text: `P·R/(2·S·E − 0.2·P) = ${fmtDim(P)} × ${f5(R)} / (${f5(2 * SE)} − ${f5(0.2 * P)})`,
          warnings,
        };
      }
      const Ro = D / 2;
      const t = (P * Ro) / (2 * SE + 0.8 * P);
      if (P > 0.665 * SE || t > 0.356 * (Ro - t))
        warnings.push(rangeWarning('Appendix 1-1(a)(2)', 'P ≤ 0.665·S·E and t ≤ 0.356·R', 'Appendix 1-3'));
      return {
        method: 'Appendix 1-1(a)(2)',
        t,
        geometry: `Ro = ${f5(Ro)} mm (outside)`,
        text: `P·Ro/(2·S·E + 0.8·P) = ${fmtDim(P)} × ${f5(Ro)} / (${f5(2 * SE)} + ${f5(0.8 * P)})`,
        warnings,
      };
    }
    case 'head-ellip': {
      if (id) {
        const Dc = D + 2 * CA;
        const den = 2 * SE - 0.2 * P;
        if (!(den > 0)) return tooHigh('2·S·E − 0.2·P');
        const t = (P * Dc) / den;
        return {
          method: 'UG-32(d)',
          t,
          geometry: `D = ${fmtDim(D)} + 2·CA ${fmtDim(2 * CA)} = ${f5(Dc)} mm (inside, corroded)`,
          text: `P·D/(2·S·E − 0.2·P) = ${fmtDim(P)} × ${f5(Dc)} / (${f5(2 * SE)} − ${f5(0.2 * P)})`,
          warnings,
        };
      }
      const t = (P * D) / (2 * SE + 1.8 * P);
      return {
        method: 'Appendix 1-4(c)',
        t,
        geometry: `Do = ${fmtDim(D)} mm (outside), K = 1`,
        text: `P·Do·K/(2·S·E + 2·P·(K − 0.1)) = ${fmtDim(P)} × ${fmtDim(D)} / (${f5(2 * SE)} + ${f5(1.8 * P)})`,
        warnings,
      };
    }
    case 'head-tori': {
      const den = 2 * SE - 0.2 * P;
      if (!(den > 0)) return tooHigh('2·S·E − 0.2·P');
      // Inside (uncorroded) diameter for a nominal t + CA; corroded radii grow by CA. On an OD basis the
      // defaults (L = D, r = 0.06·D) depend on t, so iterate t = P·L·M/(2SE − 0.2P) to a fixed point.
      const at = (t: number) => {
        const Din = id ? D : D - 2 * (t + CA);
        const L = (g.crownRadius ?? Din) + CA;
        const r = (g.knuckleRadius ?? TORI_KNUCKLE_DEFAULT * Din) + CA;
        const M = (3 + Math.sqrt(L / r)) / 4;
        return { Din, L, r, M, t: (P * L * M) / den };
      };
      let s = at(0);
      for (let i = 0; i < 200 && !id; i++) {
        const next = at(s.t);
        const done = Math.abs(next.t - s.t) <= 1e-12 * Math.max(1, next.t);
        s = next;
        if (done) break;
      }
      if (!(s.Din > 0 && s.L > 0 && s.r > 0)) {
        return {
          error: 'the head is too thick for its outside diameter (inside diameter ≤ 0).',
          code: 'helper.pressure-too-high',
          path: 'designPressureMPa',
        };
      }
      const Lin = s.L - CA;
      const rin = s.r - CA;
      const Do = id ? D + 2 * (s.t + CA) : D;
      if (s.L / s.r > TORI_MAX_L_OVER_R + 1e-9)
        warnings.push({
          code: 'helper.out-of-range',
          path: 'geometry.knuckleRadius',
          message: `L/r = ${f5(s.L / s.r)} is above 16 2/3, the end of the Appendix 1-4(d) M table.`,
        });
      if (Lin > Do + 1e-9)
        warnings.push({
          code: 'helper.out-of-range',
          path: 'geometry.crownRadius',
          message: `crown radius ${f5(Lin)} mm is larger than the outside diameter ${f5(Do)} mm (UG-32(j)).`,
        });
      if (rin < 3 * (s.t + CA) - 1e-9)
        warnings.push({
          code: 'helper.out-of-range',
          path: 'geometry.knuckleRadius',
          message: `knuckle radius ${f5(rin)} mm is less than 3 × the head thickness (UG-32(j)).`,
        });
      return {
        method: 'Appendix 1-4(d)',
        t: s.t,
        geometry:
          `L = ${f5(Lin)} + CA ${fmtDim(CA)} = ${f5(s.L)} mm, r = ${f5(rin)} + CA ${fmtDim(CA)} = ${f5(s.r)} mm (inside, corroded` +
          `${id ? '' : `, at inside D ${f5(s.Din)} mm`}); M = (3 + √(L/r))/4 = (3 + √${f5(s.L / s.r)})/4 = ${f5(s.M)}`,
        text: `P·L·M/(2·S·E − 0.2·P) = ${fmtDim(P)} × ${f5(s.L)} × ${f5(s.M)} / (${f5(2 * SE)} − ${f5(0.2 * P)})`,
        warnings,
      };
    }
    case 'cone': {
      const aDeg = g.halfAngleDeg!;
      const cos = Math.cos((aDeg * Math.PI) / 180);
      if (aDeg > 30 + 1e-9)
        warnings.push({
          code: 'helper.cone-angle',
          path: 'geometry.halfAngleDeg',
          message: `half-apex angle ${f5(aDeg)}° is above 30°: the cone formula needs the special analysis of Appendix 1-5(g); the result is indicative only.`,
        });
      if (id) {
        const Dc = D + 2 * CA;
        const den = 2 * cos * (SE - 0.6 * P);
        if (!(den > 0)) return tooHigh('S·E − 0.6·P');
        return {
          method: 'UG-32(g)',
          t: (P * Dc) / den,
          geometry: `D = ${fmtDim(D)} + 2·CA ${fmtDim(2 * CA)} = ${f5(Dc)} mm (large end, inside, corroded), α = ${f5(aDeg)}°, cos α = ${f5(cos)}`,
          text: `P·D/(2·cos α·(S·E − 0.6·P)) = ${fmtDim(P)} × ${f5(Dc)} / (2 × ${f5(cos)} × (${SEt} − ${f5(0.6 * P)}))`,
          warnings,
        };
      }
      return {
        method: 'Appendix 1-4(e)',
        t: (P * D) / (2 * cos * (SE + 0.4 * P)),
        geometry: `Do = ${fmtDim(D)} mm (large end, outside), α = ${f5(aDeg)}°, cos α = ${f5(cos)}`,
        text: `P·Do/(2·cos α·(S·E + 0.4·P)) = ${fmtDim(P)} × ${fmtDim(D)} / (2 × ${f5(cos)} × (${SEt} + ${f5(0.4 * P)}))`,
        warnings,
      };
    }
  }
}

function rangeWarning(method: string, limits: string, instead: string): Formula['warnings'][number] {
  return {
    code: 'helper.out-of-range',
    path: 'designPressureMPa',
    message: `${method} applies only when ${limits}; this is a thick wall (${instead}): the result is indicative only.`,
  };
}

/**
 * The element with the helper's selected thickness written in and the record kept as `thicknessFromHelper`
 * (PRD §15 "from helper" flag, KERNEL §20.3). Pure: returns a new element.
 */
export function applyThicknessHelper<T extends Pick<Element, 'thickness'>>(
  element: T,
  record: ThicknessHelperRecord,
): T & { thicknessFromHelper: ThicknessHelperRecord } {
  return { ...element, thickness: record.selectedThickness, thicknessFromHelper: record };
}
