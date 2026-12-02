// Quick-thickness helper dialog model (PRD §15, ADR-0089): the form state, how typed text becomes the kernel's
// `ThicknessHelperInput`, what a reopened dialog shows, and the small rules around the result (stale record,
// maturity hint). Everything numeric is the kernel's (`quickThickness`); this file only parses and routes.
import {
  parse,
  type Element,
  type Equipment,
  type ThicknessHelperGeometry,
  type ThicknessHelperInput,
  type ThicknessHelperRecord,
  type UnitSystem,
} from '@oet/tonnage-core';

/** Mill under-tolerance of pipe-made shells, fraction (ASME SA-530/SA-106 pipe wall tolerance, PRD §15). */
export const PIPE_MILL_TOLERANCE = 0.125;

/** Product defaults of the dialog (Review issue "Review: thickness helper defaults", ADR-0089). */
export const HELPER_DEFAULT_JOINT_EFFICIENCY = 0.85;
export const HELPER_DEFAULT_CORROSION_MM = 3;

export type HelperField = 'pressure' | 'temp' | 'stress' | 'joint' | 'corrosion' | 'mill';
export type MillKind = 'plate' | 'pipe' | 'other';

/** The dialog's form, as typed text so a half-entered value is never lost. */
export interface HelperForm {
  pressure: string;
  temp: string;
  /** `table`: S from the S table by `spec` and the design temperature; `typed`: S in `stressTyped`. */
  stressMode: 'table' | 'typed';
  spec: string;
  stressTyped: string;
  joint: string;
  corrosion: string;
  millKind: MillKind;
  /** Mill under-tolerance, %, when `millKind` is `other`. */
  millPct: string;
}

export type HelperErrors = Partial<Record<HelperField, string>>;

const PRESSURE_UNITS: Readonly<Record<string, number>> = {
  mpa: 1,
  bar: 0.1,
  barg: 0.1,
  kpa: 0.001,
  psi: 0.006894757293168,
  psig: 0.006894757293168,
};

const NUMBER_UNIT = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z°/. ]*)\s*$/i;

/** Gauge pressure typed as `1.5`, `1.5 MPa`, `15 bar` or `150 psi`, in MPa. A bare number is MPa. */
export function parsePressureMpa(text: string): { ok: true; value: number } | { ok: false; message: string } {
  const m = NUMBER_UNIT.exec(text);
  if (!m) return { ok: false, message: 'Enter a pressure such as 1.5 MPa, 15 bar or 150 psi' };
  const unit = (m[2] ?? '').trim().toLowerCase();
  const factor = unit === '' ? 1 : PRESSURE_UNITS[unit];
  if (factor === undefined)
    return { ok: false, message: `Unknown pressure unit "${m[2]!.trim()}" (MPa, bar, kPa, psi)` };
  const value = Number(m[1]) * factor;
  return value > 0 && Number.isFinite(value)
    ? { ok: true, value }
    : { ok: false, message: 'Design pressure must be above 0' };
}

/** Design metal temperature typed as `250`, `250 C` or `482 F`, in °C. A bare number is °C. */
export function parseTempC(text: string): { ok: true; value: number } | { ok: false; message: string } {
  const m = NUMBER_UNIT.exec(text.replace('°', ''));
  if (!m) return { ok: false, message: 'Enter a temperature such as 250 C or 482 F' };
  const unit = (m[2] ?? '').trim().toLowerCase();
  const n = Number(m[1]);
  if (unit === '' || unit === 'c')
    return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, message: 'Enter a number' };
  if (unit === 'f') return { ok: true, value: ((n - 32) * 5) / 9 };
  return { ok: false, message: `Unknown temperature unit "${m[2]!.trim()}" (C or F)` };
}

/** Joint efficiency typed as `0.85` or `85 %`. */
export function parseJointEfficiency(
  text: string,
): { ok: true; value: number } | { ok: false; message: string } {
  const s = text.trim();
  const pct = /^([+-]?\d+\.?\d*)\s*%$/.exec(s);
  const n = pct ? Number(pct[1]) / 100 : /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  return n > 0 && n <= 1
    ? { ok: true, value: n }
    : { ok: false, message: 'Joint efficiency is above 0 and at most 1 (0.85 or 85 %)' };
}

/** Allowable stress typed in MPa (`138`, `138 MPa`) or ksi (`20 ksi`), in MPa. */
export function parseStressMpa(text: string): { ok: true; value: number } | { ok: false; message: string } {
  const m = NUMBER_UNIT.exec(text);
  if (!m) return { ok: false, message: 'Enter S such as 138 MPa or 20 ksi' };
  const unit = (m[2] ?? '').trim().toLowerCase();
  const factor = unit === '' || unit === 'mpa' ? 1 : unit === 'ksi' ? 6.894757293168 : undefined;
  if (factor === undefined) return { ok: false, message: `Unknown stress unit "${m[2]!.trim()}" (MPa, ksi)` };
  const value = Number(m[1]) * factor;
  return value > 0 && Number.isFinite(value)
    ? { ok: true, value }
    : { ok: false, message: 'S must be above 0' };
}

/** The S spec of the stress table that names the element's material, else `''` (the user picks). */
export function suggestStressSpec(specs: readonly string[], materialName: string | undefined): string {
  if (!materialName) return '';
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
  const want = norm(materialName);
  return specs.find((s) => norm(s) === want) ?? '';
}

/** What a new dialog starts with: the last form of this session, else defaults; the S spec follows the element. */
export function initialForm(o: {
  record?: ThicknessHelperRecord | undefined;
  last?: HelperForm | undefined;
  specs: readonly string[];
  materialName?: string | undefined;
}): HelperForm {
  const suggested = suggestStressSpec(o.specs, o.materialName);
  const r = o.record;
  if (r) {
    // Reopened from the element's own record: its conditions, S as typed (the table spec is not stored).
    return {
      pressure: String(r.designPressureMPa),
      temp: String(r.designTempC),
      stressMode: 'typed',
      spec: suggested || o.last?.spec || o.specs[0] || '',
      stressTyped: String(r.allowableStressMPa),
      joint: String(r.jointEfficiency),
      corrosion: String(r.corrosionAllowance),
      millKind: 'plate',
      millPct: '',
    };
  }
  const base: HelperForm = o.last ?? {
    pressure: '',
    temp: '',
    stressMode: o.specs.length > 0 ? 'table' : 'typed',
    spec: '',
    stressTyped: '',
    joint: String(HELPER_DEFAULT_JOINT_EFFICIENCY),
    corrosion: String(HELPER_DEFAULT_CORROSION_MM),
    millKind: 'plate',
    millPct: '',
  };
  return { ...base, spec: suggested || base.spec || o.specs[0] || '', millKind: 'plate', millPct: '' };
}

/** Mill under-tolerance of the form as a fraction, or an error text. */
export function millFraction(f: HelperForm): { ok: true; value: number } | { ok: false; message: string } {
  if (f.millKind === 'plate') return { ok: true, value: 0 };
  if (f.millKind === 'pipe') return { ok: true, value: PIPE_MILL_TOLERANCE };
  const n = Number(f.millPct.trim());
  return f.millPct.trim() !== '' && Number.isFinite(n) && n >= 0 && n < 50
    ? { ok: true, value: n / 100 }
    : { ok: false, message: 'Enter the mill under-tolerance in % (0 to 50)' };
}

/** The kernel input for a form, or the field errors. S from the table is looked up by the kernel. */
export function helperInput(
  form: HelperForm,
  geometry: ThicknessHelperGeometry,
  plateSeriesMm: readonly number[],
  unitSystem: UnitSystem,
): { ok: true; input: ThicknessHelperInput } | { ok: false; errors: HelperErrors } {
  const errors: HelperErrors = {};
  const p = parsePressureMpa(form.pressure);
  if (!p.ok) errors.pressure = p.message;
  const tc = parseTempC(form.temp);
  if (!tc.ok) errors.temp = tc.message;
  const e = parseJointEfficiency(form.joint);
  if (!e.ok) errors.joint = e.message;
  const ca = form.corrosion.trim() === '' ? undefined : parse(form.corrosion, 'thickness', unitSystem);
  if (!ca || !ca.ok || ca.value < 0) errors.corrosion = 'Enter the corrosion allowance (0 or more)';
  const mill = millFraction(form);
  if (!mill.ok) errors.mill = mill.message;
  let stress: ThicknessHelperInput['stress'] | undefined;
  if (form.stressMode === 'typed') {
    const s = parseStressMpa(form.stressTyped);
    if (!s.ok) errors.stress = s.message;
    else stress = { mpa: s.value };
  } else if (form.spec === '') errors.stress = 'Pick a material from the S table or type S';
  else stress = { spec: form.spec };
  if (Object.keys(errors).length > 0 || !p.ok || !tc.ok || !e.ok || !ca || !ca.ok || !mill.ok || !stress) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: {
      geometry,
      designPressureMPa: p.value,
      designTempC: tc.value,
      stress,
      jointEfficiency: e.value,
      corrosionAllowance: ca.value,
      millTolerance: mill.value,
      plateSeriesMm,
    },
  };
}

/** Element fields the helper reads; changing one makes a stored record stale (ADR-0089). */
export const HELPER_INPUT_FIELDS = [
  'type',
  'diameterBasis',
  'diameter',
  'diameter2',
  'length',
  'crownRadius',
  'knuckleRadius',
] as const;

/**
 * The element without its helper record when the record no longer describes it: another thickness than the one
 * the helper wrote, or a changed dimension the formula used. The thickness itself is never touched here.
 */
export function dropStaleHelper(before: Element, after: Element): Element {
  const rec = before.thicknessFromHelper;
  if (!rec) return after;
  const stale =
    after.thickness !== rec.selectedThickness || HELPER_INPUT_FIELDS.some((f) => before[f] !== after[f]);
  if (!stale) return after;
  const { thicknessFromHelper: _drop, ...rest } = after;
  return rest;
}

/** Maturity the helper hints at: a datasheet-only equipment becomes preliminary once a thickness is calculated. */
export function maturityHint(equipment: Pick<Equipment, 'maturity'>): boolean {
  return equipment.maturity === 'datasheet';
}

/** `next` rows with the helper flag dropped from every row whose record went stale (`dropStaleHelper`). */
export function settleHelperFlags(prev: readonly Element[], next: readonly Element[]): Element[] {
  const before = new Map(prev.map((e) => [e.id, e]));
  let changed = false;
  const out = next.map((e) => {
    const b = before.get(e.id);
    const r = b && b !== e ? dropStaleHelper(b, e) : e;
    if (r !== e) changed = true;
    return r;
  });
  return changed ? out : (next as Element[]);
}
