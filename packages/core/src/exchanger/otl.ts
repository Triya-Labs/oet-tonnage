// Outer tube limit (docs/KERNEL.md §6, ADR-0055): OTL = shell ID − diametral clearance, the clearance read from
// `preset.otl-clearance` by the rear head's key. Lengths mm.
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim } from '../geometry/format';
import type { ExchangerBody } from '../model/equipment';
import type { Diagnostic, Provenance } from '../model/lines';
import { parseTema, OTL_PRESET_KEY } from './tema';

/** Numeric columns of a `preset.otl-clearance` row (diametral clearances, mm). */
export interface OtlClearanceRow {
  /** Shell IDs up to and including this use `clearanceSmallMm`; larger ones `clearanceLargeMm`. */
  idBreakMm: number;
  clearanceSmallMm: number;
  clearanceLargeMm: number;
}

/**
 * Diametral shell-to-OTL clearance for a shell ID, mm (KERNEL §6): `shellId ≤ idBreakMm ? clearanceSmallMm :
 * clearanceLargeMm`. With the `FIXED` row of oet-datasets 1.0.0 (600, 16, 24): ID 600 → 16, ID 601 → 24.
 */
export function otlClearanceMm(row: OtlClearanceRow, shellIdMm: number): number {
  return shellIdMm <= row.idBreakMm ? row.clearanceSmallMm : row.clearanceLargeMm;
}

/** The OTL of an exchanger with its basis (KERNEL §11) and the preset row it came from. */
export interface ExchangerOtl {
  /** Outer tube limit diameter, mm. */
  otlMm: number;
  /** Diametral clearance subtracted, mm. */
  clearanceMm: number;
  /** Shell ID it was taken from, mm. */
  shellIdMm: number;
  /** `preset.otl-clearance` key. */
  key: string;
  provenance: Provenance;
  /** e.g. `OTL = 1000 − 24 = 976 mm (shell ID > 600)`. */
  note: string;
}

const COLUMNS = ['idBreakMm', 'clearanceSmallMm', 'clearanceLargeMm'] as const;

/**
 * Outer tube limit of an exchanger body (KERNEL §6, ADR-0055): the first `shell` element's ID (OD basis:
 * d − 2t) minus `otlClearanceMm(preset('otl-clearance', OTL_PRESET_KEY[rear]), ID)`. Every lookup goes
 * through `datasets`, so pack, library and project overrides apply and the row is recorded as used.
 * Diagnostics (errors, no OTL): `tema.letter-unknown` (path `body.tema.rear`), `exchanger.shell-missing`
 * (path `body.elements`), the resolver's `dataset.*` for a missing dataset or row, `dataset.value-missing`
 * for a row without the three numbers, `exchanger.otl-invalid` when the clearance leaves no OTL.
 */
export function exchangerOtl(
  datasets: DatasetResolver,
  body: ExchangerBody,
): { ok: true; value: ExchangerOtl } | { ok: false; diagnostic: Diagnostic } {
  const fail = (code: string, message: string, path: string) => ({
    ok: false as const,
    diagnostic: { severity: 'error' as const, code, message, path },
  });
  const rear = parseTema(body.tema).rear;
  if (!rear)
    return fail(
      'tema.letter-unknown',
      `TEMA rear letter "${body.tema.rear}" has no OTL rule.`,
      'body.tema.rear',
    );
  const shell = body.elements.find((e) => e.type === 'shell');
  if (!shell) return fail('exchanger.shell-missing', 'The OTL needs a shell element.', 'body.elements');
  const shellIdMm = shell.diameterBasis === 'OD' ? shell.diameter - 2 * shell.thickness : shell.diameter;

  const key = OTL_PRESET_KEY[rear];
  const r = datasets.preset('otl-clearance', key);
  if (!r.ok) {
    const { diagnostic } = r;
    // Said as the engineer meets it: which head, and what to type instead.
    const message =
      diagnostic.code === 'dataset.row-missing'
        ? `The gap between the shell and the tubes is not known for a rear head ${rear}. Enter the number of tubes.`
        : diagnostic.message;
    return { ok: false, diagnostic: { ...diagnostic, message, path: 'body.tema.rear' } };
  }
  const v = r.value.values;
  const nums: number[] = [];
  for (const c of COLUMNS) {
    const x = v[c];
    if (typeof x !== 'number' || !Number.isFinite(x)) {
      return fail(
        'dataset.value-missing',
        `The tube bundle clearances have no usable value for ${key}.`,
        'body.tema.rear',
      );
    }
    nums.push(x);
  }
  const row: OtlClearanceRow = {
    idBreakMm: nums[0]!,
    clearanceSmallMm: nums[1]!,
    clearanceLargeMm: nums[2]!,
  };
  const clearanceMm = otlClearanceMm(row, shellIdMm);
  const otlMm = shellIdMm - clearanceMm;
  if (!(otlMm > 0) || clearanceMm < 0) {
    return fail(
      'exchanger.otl-invalid',
      `Shell ID ${fmtDim(shellIdMm)} mm − clearance ${fmtDim(clearanceMm)} mm leaves no outer tube limit.`,
      'body.elements',
    );
  }
  // The table says of a row whether its figure is only an estimate (split-ring heads, ADR-0142).
  const estimated = typeof v['basis'] === 'string' && v['basis'].startsWith('estimate');
  const side = shellIdMm <= row.idBreakMm ? '≤' : '>';
  return {
    ok: true,
    value: {
      otlMm,
      clearanceMm,
      shellIdMm,
      key,
      provenance: r.value.provenance,
      note: `OTL = ${fmtDim(shellIdMm)} − ${fmtDim(clearanceMm)} = ${fmtDim(otlMm)} mm (shell ID ${side} ${fmtDim(row.idBreakMm)})${estimated ? ', gap estimated' : ''}`,
    },
  };
}
