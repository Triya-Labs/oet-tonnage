// Default wind girder and top curb angle sizes from IS 803:1976 (docs/KERNEL.md §7.3, ADR-0074), read from the
// `rules.tank` and `preset.wind-girder` datasets (oet-datasets, extracted from the published standard). Nothing
// here is a typed-in value: every number comes from a dataset row, which is cited on the line.
import type { DatasetResolver, ResolvedRow } from '../../datasets/resolve';
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, Provenance } from '../../model/lines';
import { tankShellHeightMm } from './courses';
import { tankRingAt } from './ring';

const RULES = 'rules.tank';
const TABLE = 'preset.wind-girder';
const Z_COEFFICIENT_KEY = 'WIND GIRDER Z COEFFICIENT';
const CURB_KEY_PREFIX = 'TOP CURB ANGLE ';
/** Table 7 details that are stand-alone angle girders: C single angle, D two angles (one member each side). */
const ANGLE_DETAILS: Readonly<Record<string, number>> = { C: 1, D: 2 };

/**
 * Required wind girder section modulus, cm³ (IS 803:1976 6.3.8.2, KERNEL §7.3): Z = c·D²·H with D the tank
 * (inside) diameter and H the shell height Σ courses, both in m, and c the `rules.tank` coefficient (cm³/m³).
 */
export function tankWindGirderRequiredZCm3(
  body: Pick<TankBody, 'diameter' | 'courses'>,
  coefficient: number,
): number {
  const d = body.diameter / 1000;
  const h = tankShellHeightMm(body) / 1000;
  return coefficient * d * d * h;
}

/** The default wind girder chosen from Table 7 (KERNEL §7.3). */
export interface TankWindGirderDefault {
  /** `preset.wind-girder` row key, e.g. `D ISA 100X75X8`. */
  key: string;
  detail: string;
  detailName: string;
  /** Section designation of one member (a `section.*` label). */
  designation: string;
  /** Members round the shell: 1 (detail C), 2 (detail D). */
  count: number;
  /** Mass of the girder per metre of ring, kg/m = count × member kg/m. */
  kgPerM: number;
  /** Z of the chosen row for the shell column used, cm³. */
  zCm3: number;
  requiredZCm3: number;
  coefficient: number;
  /** Column read: `zCm3Shell5` for a course thinner than 6 mm, else `zCm3Shell6`. */
  shellColumn: 'zCm3Shell5' | 'zCm3Shell6';
  /** Rows the choice rests on: the coefficient, the Table 7 row and the member's section row. */
  provenance: Provenance[];
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

function coefficientRow(datasets: DatasetResolver): ResolvedRow | undefined {
  const r = datasets.row(RULES, Z_COEFFICIENT_KEY);
  return r.ok && num(r.value.values['value']) !== undefined ? r.value : undefined;
}

/**
 * The lightest IS 803 Table 7 angle girder (detail C single angle, D two angles) whose section modulus for the
 * shell thickness at `elevationMm` meets Z = c·D²·H (KERNEL §7.3). Mass per metre = members × the member's
 * `section.*` kg/m; ties go to the first row by key. A qualifying row whose member has no section row is
 * skipped, and reported (`tank.girder-default-section-missing`, warning) when its Z is below the chosen row's
 * (a smaller section that might have been lighter). Nothing qualifies → `tank.girder-default-none`; the rule or
 * the table not loaded → `tank.girder-default-unavailable`. Diagnostics carry no sourceId/path: the caller adds
 * them.
 */
export function tankDefaultWindGirder(
  body: Pick<TankBody, 'diameter' | 'courses'>,
  elevationMm: number,
  datasets: DatasetResolver,
): { choice?: TankWindGirderDefault; diagnostics: Diagnostic[] } {
  const coef = coefficientRow(datasets);
  const table = datasets.rows(TABLE);
  if (!coef || table.length === 0)
    return {
      diagnostics: [
        {
          severity: 'warning',
          code: 'tank.girder-default-unavailable',
          message: `No default wind girder: ${RULES} (${Z_COEFFICIENT_KEY}) or ${TABLE} is not loaded.`,
        },
      ],
    };
  const coefficient = num(coef.values['value'])!;
  const requiredZCm3 = tankWindGirderRequiredZCm3(body, coefficient);
  const t = tankRingAt(body, elevationMm).courseThicknessMm;
  const shellColumn = t < 6 ? 'zCm3Shell5' : 'zCm3Shell6';

  let best: TankWindGirderDefault | undefined;
  const unresolved: { designation: string; z: number }[] = [];
  for (const row of table) {
    const count = ANGLE_DETAILS[String(row.values['detail'])];
    const member = str(row.values['member']);
    const z = num(row.values[shellColumn]);
    if (count === undefined || member === undefined || z === undefined || z < requiredZCm3) continue;
    const section = datasets.section(member);
    if (!section.ok) {
      unresolved.push({ designation: member, z });
      continue;
    }
    const kgPerM = count * section.value.kgPerM;
    if (best !== undefined && kgPerM >= best.kgPerM) continue;
    best = {
      key: row.key,
      detail: String(row.values['detail']),
      detailName: String(row.values['detailName'] ?? ''),
      designation: member,
      count,
      kgPerM,
      zCm3: z,
      requiredZCm3,
      coefficient,
      shellColumn,
      provenance: [coef.provenance, row.provenance, section.value.provenance],
    };
  }

  const diagnostics: Diagnostic[] = [];
  if (!best) {
    diagnostics.push({
      severity: 'warning',
      code: 'tank.girder-default-none',
      message:
        `No IS 803 Table 7 angle girder reaches the required Z = ${fmtSig(coefficient)} × D² × H = ` +
        `${fmtSig(requiredZCm3)} cm³${unresolved.length > 0 ? ` with a section row (${unresolved.map((u) => u.designation).join(', ')} have none)` : ''}; ` +
        'enter a section or a built-up girder.',
    });
    return { diagnostics };
  }
  const smaller = unresolved.filter((u) => u.z < best.zCm3).map((u) => u.designation);
  if (smaller.length > 0)
    diagnostics.push({
      severity: 'warning',
      code: 'tank.girder-default-section-missing',
      message:
        `Default wind girder: ${[...new Set(smaller)].join(', ')} meet Z ${fmtSig(requiredZCm3)} cm³ but have no ` +
        `section row, so they were not considered; ${best.count === 2 ? '2 × ' : ''}${best.designation} was taken.`,
    });
  return { choice: best, diagnostics };
}

/** The IS 803 minimum top curb angle for a tank diameter (KERNEL §7.3). */
export interface TankCurbAngleDefault {
  designation?: string;
  /** Whether a `section.*` row exists for the designation (it can be weighed). */
  sectionFound: boolean;
  /** The `rules.tank` row. */
  provenance?: Provenance;
  diagnostics: Diagnostic[];
}

/**
 * The minimum top curb angle by diameter (IS 803:1976 6.3.6.2, `rules.tank` rows `TOP CURB ANGLE n`): the first
 * band by `dMaxMm` with D ≤ dMaxMm (inclusive), the row without `dMaxMm` above the last. For the Tank tab to
 * prefill `curbAngle.sectionId` (the persisted curb angle always names its section). A designation with no
 * `section.*` row → `tank.curb-angle-default-missing` (warning: enter the section); no rows →
 * `tank.curb-angle-default-unavailable`. `diameterMm` is the tank (inside) diameter.
 */
export function tankDefaultCurbAngle(diameterMm: number, datasets: DatasetResolver): TankCurbAngleDefault {
  const bands = datasets
    .rows(RULES)
    .filter((r) => r.key.startsWith(CURB_KEY_PREFIX) && str(r.values['section']) !== undefined)
    .sort((a, b) => (num(a.values['dMaxMm']) ?? Infinity) - (num(b.values['dMaxMm']) ?? Infinity));
  const row = bands.find((r) => diameterMm <= (num(r.values['dMaxMm']) ?? Infinity));
  if (!row)
    return {
      sectionFound: false,
      diagnostics: [
        {
          severity: 'warning',
          code: 'tank.curb-angle-default-unavailable',
          message: `No default curb angle for D ${fmtDim(diameterMm)} mm: ${RULES} has no ${CURB_KEY_PREFIX.trim()} rows.`,
        },
      ],
    };
  const designation = str(row.values['section'])!;
  const sectionFound = datasets.section(designation).ok;
  return {
    designation,
    sectionFound,
    provenance: row.provenance,
    diagnostics: sectionFound
      ? []
      : [
          {
            severity: 'warning',
            code: 'tank.curb-angle-default-missing',
            message: `The IS 803 curb angle for D ${fmtDim(diameterMm)} mm is ${designation}, which has no section row; enter the curb angle section.`,
          },
        ],
  };
}
