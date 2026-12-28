// Allowable stress S for the quick-thickness helper (docs/KERNEL.md §20.2, PRD §15, ADR-0088): one spec's rows
// of a `stress.*` dataset (after pack/library/project overrides), linear interpolation on the design
// temperature between the rows' `tempC` upper bounds. Pure; a miss is a Diagnostic, never a throw.
import type { DatasetResolver, DatasetResult, ResolvedRow } from '../datasets/resolve';
import { normalizeKeyPart } from '../datasets/keys';
import { fmtDim, fmtSig } from '../geometry/format';
import type { Provenance } from '../model/lines';

/** The S table the helper reads when the caller names none (DATASETS §2, group `stress`). */
export const STRESS_DATASET = 'stress.sec2d-small';

/** `allowableStress` result. */
export interface AllowableStress {
  /** Allowable stress at the design temperature, MPa. */
  stressMPa: number;
  /** The spec as printed in the table (`SA-516 Gr.70`). */
  spec: string;
  /** Design temperature the value is for, °C. */
  tempC: number;
  /** Calculator-checkable statement of the lookup (KERNEL §11), e.g. `S 131.7 MPa (SA-516 Gr.70 at 329.45 °C, …)`. */
  basis: string;
  /** Rows the value came from (one, or the two bracketing rows), lowest temperature first. */
  rows: { key: string; tempC: number | undefined; stressMPa: number; provenance: Provenance }[];
}

type Pick2 = Pick<DatasetResolver, 'rows'>;

function fail(
  code: string,
  message: string,
): { ok: false; diagnostic: { severity: 'error'; code: string; message: string; path: string } } {
  return { ok: false, diagnostic: { severity: 'error', code, message, path: 'stress' } };
}

function specOf(r: ResolvedRow): string {
  const s = r.values.spec;
  return typeof s === 'string' ? s : r.key.split('|')[0]!;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/**
 * The specs of an S table as printed, in table key order (KERNEL §20.2). `[]` when the dataset is not loaded.
 */
export function stressSpecs(datasets: Pick2, dataset: string = STRESS_DATASET): string[] {
  const seen = new Map<string, string>();
  for (const r of datasets.rows(dataset)) {
    const k = r.key.split('|')[0]!;
    if (!seen.has(k)) seen.set(k, specOf(r));
  }
  return [...seen.values()];
}

/**
 * Allowable stress S, MPa, of `spec` at `tempC` °C from a `stress.*` dataset (KERNEL §20.2, ADR-0088).
 *
 * - The spec matches the table's spec label after key normalisation (case and spaces ignored).
 * - Rows with a numeric `tempC` (the upper bound of the printed temperature row) define S(T) piecewise
 *   linearly; at or below the lowest bound S is that row's value; above the highest bound there is no value
 *   (`helper.stress-above-table`). Section II-D permits linear interpolation between listed temperatures.
 * - A row without `tempC` (`RT`, a room-temperature column whose bound the source does not state) is used only
 *   when the spec has no numeric rows; otherwise the lowest numeric row governs below it, which is the
 *   conservative reading whenever S falls with temperature.
 */
export function allowableStress(
  datasets: Pick2,
  spec: string,
  tempC: number,
  opts: { dataset?: string | undefined } = {},
): DatasetResult<AllowableStress> {
  const dataset = opts.dataset ?? STRESS_DATASET;
  if (!Number.isFinite(tempC)) return fail('helper.input-invalid', 'design temperature must be a number.');
  const want = normalizeKeyPart('label', spec);
  if (want === undefined || want === '')
    return fail('helper.stress-spec-missing', 'pick a material, or type S.');
  const all = datasets.rows(dataset);
  if (all.length === 0)
    return fail('helper.stress-table-missing', 'The allowable stress table is not loaded; type S instead.');
  const rows = all.filter((r) => r.key.split('|')[0] === want);
  if (rows.length === 0) {
    return fail(
      'helper.stress-spec-unknown',
      `the allowable stress table has no "${spec}"; pick a material from the list or type S.`,
    );
  }
  const printed = specOf(rows[0]!);
  const numeric = rows
    .map((r) => ({ r, t: num(r.values.tempC), s: num(r.values.stressMPa) }))
    .filter((x): x is { r: ResolvedRow; t: number; s: number } => x.t !== undefined && x.s !== undefined)
    .sort((a, b) => a.t - b.t);
  const head = `${printed} at ${fmtDim(tempC)} °C, ${dataset}`;
  const rowOut = (x: { r: ResolvedRow; t: number | undefined; s: number }) => ({
    key: x.r.key,
    tempC: x.t,
    stressMPa: x.s,
    provenance: x.r.provenance,
  });
  const label = (r: ResolvedRow) =>
    typeof r.values.temp === 'string' ? r.values.temp : r.key.split('|')[1]!;
  /** ` v1.0.0`, plus ` (project override)` etc. for each overridden row the value used. */
  const ver = (...rs: ResolvedRow[]) => {
    const v = rs.find((r) => r.provenance.datasetVersion !== undefined)?.provenance.datasetVersion;
    const layers = [
      ...new Set(
        rs.map((r) => r.provenance.layer).filter((l): l is string => l !== undefined && l !== 'builtin'),
      ),
    ];
    return (v !== undefined ? ` v${v}` : '') + layers.map((l) => ` (${l} override)`).join('');
  };

  if (numeric.length === 0) {
    const only = rows
      .map((r) => ({ r, t: undefined, s: num(r.values.stressMPa) }))
      .find((x): x is { r: ResolvedRow; t: undefined; s: number } => x.s !== undefined);
    if (!only)
      return fail(
        'helper.stress-spec-unknown',
        `the allowable stress table has no usable value for "${spec}".`,
      );
    return {
      ok: true,
      value: {
        stressMPa: only.s,
        spec: printed,
        tempC,
        basis: `S ${fmtDim(only.s)} MPa (${head}${ver(only.r)}: row ${label(only.r)}, no temperature bound)`,
        rows: [rowOut(only)],
      },
    };
  }

  const first = numeric[0]!;
  const last = numeric[numeric.length - 1]!;
  if (tempC > last.t + 1e-9) {
    return fail(
      'helper.stress-above-table',
      `${printed}: ${fmtDim(tempC)} °C is above the highest row of ${dataset} (${label(last.r)}, ${fmtDim(last.t)} °C); type S instead.`,
    );
  }
  if (tempC <= first.t + 1e-9) {
    return {
      ok: true,
      value: {
        stressMPa: first.s,
        spec: printed,
        tempC,
        basis: `S ${fmtDim(first.s)} MPa (${head}${ver(first.r)}: row ${label(first.r)} ≤ ${fmtDim(first.t)} °C)`,
        rows: [rowOut(first)],
      },
    };
  }
  let i = 1;
  while (numeric[i]!.t < tempC - 1e-9) i++;
  const hi = numeric[i]!;
  if (Math.abs(hi.t - tempC) <= 1e-9) {
    return {
      ok: true,
      value: {
        stressMPa: hi.s,
        spec: printed,
        tempC,
        basis: `S ${fmtDim(hi.s)} MPa (${head}${ver(hi.r)}: row ${label(hi.r)})`,
        rows: [rowOut(hi)],
      },
    };
  }
  const lo = numeric[i - 1]!;
  const s = lo.s + ((hi.s - lo.s) * (tempC - lo.t)) / (hi.t - lo.t);
  return {
    ok: true,
    value: {
      stressMPa: s,
      spec: printed,
      tempC,
      basis:
        `S ${fmtSig(s, 5)} MPa (${head}${ver(lo.r, hi.r)}: linear between ${label(lo.r)} ${fmtDim(lo.t)} °C ${fmtDim(lo.s)} ` +
        `and ${label(hi.r)} ${fmtDim(hi.t)} °C ${fmtDim(hi.s)})`,
      rows: [rowOut(lo), rowOut(hi)],
    },
  };
}
