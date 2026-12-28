// Natural keys of dataset rows (docs/DATASETS.md §3). Each dataset group has a fixed list of key columns;
// a key is the canonical spelling of each part joined with "|", e.g. `1-1/4|40` or `6|150|WN`. The same
// normaliser runs on dataset rows, override keys and accessor arguments, so "Sch 40", 40 and "40" meet.

/**
 * How a key part is normalised.
 * - `fraction`: a positive multiple of 1/16 (NPS, tube OD in inches): `1.25`, `"1 1/4"`, `"1-1/4"` → `1-1/4`.
 * - `schedule`: pipe schedule, upper-cased, `Sch`/`Schedule` prefix dropped: `"sch 80s"` → `80S`.
 * - `integer`: a non-negative whole number (class, BWG): `"#150"`, `"Class 150"`, 150 → `150`.
 * - `label`: upper-cased, whitespace collapsed (designation, flange type, preset key): `" ismb  200"` → `ISMB 200`.
 * - `text`: exact apart from surrounding whitespace (material ids).
 */
export type KeyKind = 'fraction' | 'schedule' | 'integer' | 'label' | 'text';

/** One key column of a dataset group. */
export interface KeyColumn {
  column: string;
  kind: KeyKind;
}

/** Key layout and required numeric value columns of a dataset group (the part of the name before the first "."). */
export interface DatasetGroup {
  /** Key columns in key order. */
  keys: readonly KeyColumn[];
  /** Columns every row must carry as a finite number (SI: mm, kg, kg/m). Other columns pass through. */
  values: readonly string[];
  /** Dataset an accessor uses when the caller names none (single-catalogue groups). */
  defaultDataset?: string;
}

/**
 * Registered dataset groups (docs/DATASETS.md §2). `pipe` and `tube` follow the oet-datasets 1.0.0 files;
 * the value columns of `flange` (massKg), `fitting` (massKg) and `section` (kgPerM) are the contract the M2
 * dataset threads build to; `bolting`, `preset`, `rules`, `heads`, `materials`, `support` (published
 * support sizes, the source of the built-in saddles, legs, brackets and skirt base) and `attach` (attachment sizes) rows pass
 * through; `stress` rows need `stressMPa` for their consumers; `tubecount` rows (published tube counts, a test fixture for the
 * tube-count estimator, ADR-0061) need `count` and the mm dimensions.
 */
export const DATASET_GROUPS = {
  pipe: {
    keys: [
      { column: 'nps', kind: 'fraction' },
      { column: 'schedule', kind: 'schedule' },
    ],
    values: ['odMm', 'wallMm'],
    defaultDataset: 'pipe.b36',
  },
  tube: {
    keys: [
      { column: 'odIn', kind: 'fraction' },
      { column: 'bwg', kind: 'integer' },
    ],
    values: ['odMm', 'wallMm'],
    defaultDataset: 'tube.tema',
  },
  flange: {
    keys: [
      { column: 'nps', kind: 'fraction' },
      { column: 'cls', kind: 'integer' },
      { column: 'type', kind: 'label' },
    ],
    values: ['massKg'],
  },
  bolting: {
    keys: [
      { column: 'nps', kind: 'fraction' },
      { column: 'cls', kind: 'integer' },
    ],
    values: [],
    defaultDataset: 'bolting.b165', // to NPS 24; larger sizes: `boltingDataset`
  },
  fitting: {
    keys: [
      { column: 'kind', kind: 'label' },
      { column: 'nps', kind: 'fraction' },
      { column: 'schedule', kind: 'schedule' },
    ],
    values: ['massKg'],
    defaultDataset: 'fitting.b169',
  },
  section: { keys: [{ column: 'designation', kind: 'label' }], values: ['kgPerM'] },
  preset: { keys: [{ column: 'key', kind: 'label' }], values: [] },
  rules: { keys: [{ column: 'key', kind: 'label' }], values: [] },
  support: { keys: [{ column: 'key', kind: 'label' }], values: [] },
  attach: { keys: [{ column: 'key', kind: 'label' }], values: [] },
  heads: { keys: [{ column: 'type', kind: 'label' }], values: [], defaultDataset: 'heads.blank' },
  stress: {
    keys: [
      { column: 'spec', kind: 'label' },
      { column: 'temp', kind: 'label' },
    ],
    values: ['stressMPa'],
    defaultDataset: 'stress.sec2d-small',
  },
  materials: { keys: [{ column: 'id', kind: 'text' }], values: [], defaultDataset: 'materials' },
  tubecount: {
    keys: [
      { column: 'shellIdIn', kind: 'label' },
      { column: 'odIn', kind: 'fraction' },
      { column: 'pitchIn', kind: 'fraction' },
      { column: 'layout', kind: 'label' },
      { column: 'passes', kind: 'integer' },
    ],
    values: ['count', 'shellIdMm', 'odMm', 'pitchMm'],
    defaultDataset: 'tubecount.ch330',
  },
} as const satisfies Record<string, DatasetGroup>;

export type DatasetGroupName = keyof typeof DATASET_GROUPS;

/** Provenance columns kept per transcribed row (docs/DATASETS.md §1); never values, never overridden. */
export const META_COLUMNS = ['srcValue', 'verifiedBy', 'verifiedOn'] as const;

/** `pipe.b36` → `pipe`; `materials` → `materials`. */
export function groupOf(dataset: string): string {
  const dot = dataset.indexOf('.');
  return dot < 0 ? dataset : dataset.slice(0, dot);
}

/** The registered layout for a dataset name, or `undefined` when its group is not registered. */
export function groupLayout(dataset: string): DatasetGroup | undefined {
  const g = groupOf(dataset);
  return Object.prototype.hasOwnProperty.call(DATASET_GROUPS, g)
    ? (DATASET_GROUPS as Record<string, DatasetGroup>)[g]
    : undefined;
}

/** Any whitespace; JS `\s` includes no-break and thin spaces. */
const WS = /\s+/g;

/** Canonical label of n sixteenths: `20` → `1-1/4`, `2` → `1/8`, `96` → `6`. */
function sixteenthsLabel(n: number): string {
  const whole = Math.floor(n / 16);
  let num = n % 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  if (num === 0) return String(whole);
  return whole === 0 ? `${num}/${den}` : `${whole}-${num}/${den}`;
}

/** A positive number that is a multiple of 1/16 within 10⁻⁶, as sixteenths; else `undefined`. */
function toSixteenths(v: number): number | undefined {
  if (!Number.isFinite(v) || v <= 0) return undefined;
  const n = Math.round(v * 16);
  return n > 0 && Math.abs(v * 16 - n) < 1e-6 ? n : undefined;
}

function parseFractionText(s: string): number | undefined {
  const t = s
    .replace(WS, ' ')
    .trim()
    .replace(/\s*(?:"|in|inch|inches)$/i, '')
    .trim();
  let m = /^(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d+)\/(\d+)$/.exec(t);
  if (m) return Number(m[2]) === 0 ? undefined : Number(m[1]) / Number(m[2]);
  m = /^(\d+)[ -](\d+)\/(\d+)$/.exec(t);
  if (m) return Number(m[3]) === 0 ? undefined : Number(m[1]) + Number(m[2]) / Number(m[3]);
  return undefined;
}

/** Largest size of ASME B16.5; above it a flange is to ASME B16.47, Series A or Series B. */
const B165_MAX_NPS = 24;

/**
 * The bolting table for a flange (ADR-0126): `bolting.b165` to NPS 24, above it `bolting.b1647b` for a Series B flange
 * (type ending in `-B`) and `bolting.b1647a` for any other. A size that cannot be read gives `bolting.b165`.
 */
export function boltingDataset(nps: number | string, flangeType?: string): string {
  const size = typeof nps === 'number' ? nps : parseFractionText(nps);
  if (size === undefined || !(size > B165_MAX_NPS)) return DATASET_GROUPS.bolting.defaultDataset;
  return /-B$/i.test((flangeType ?? '').trim()) ? 'bolting.b1647b' : 'bolting.b1647a';
}

/**
 * Canonical spelling of one key part, or `undefined` when the value cannot be read as that kind.
 * Nominal labels only: no unit conversion happens here (KERNEL §13: NPS, class, schedule and gauge never convert).
 */
export function normalizeKeyPart(kind: KeyKind, value: unknown): string | undefined {
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined;
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  switch (kind) {
    case 'fraction': {
      const v = typeof value === 'number' ? value : parseFractionText(value);
      const n = v === undefined ? undefined : toSixteenths(v);
      return n === undefined ? undefined : sixteenthsLabel(n);
    }
    case 'schedule': {
      if (typeof value === 'number') return Number.isInteger(value) && value >= 0 ? String(value) : undefined;
      const t = value
        .replace(WS, '')
        .toUpperCase()
        .replace(/^SCH(?:EDULE)?\.?/, '');
      return /^[0-9A-Z]+$/.test(t) ? t : undefined;
    }
    case 'integer': {
      if (typeof value === 'number') return Number.isInteger(value) && value >= 0 ? String(value) : undefined;
      const t = value
        .replace(WS, '')
        .replace(/^(?:#|CLASS)/i, '')
        .trim();
      return /^\d+$/.test(t) ? String(Number(t)) : undefined;
    }
    case 'label': {
      const t = String(value).replace(WS, ' ').trim().toUpperCase();
      return t === '' ? undefined : t;
    }
    case 'text': {
      const t = String(value).trim();
      return t === '' ? undefined : t;
    }
  }
}

export type DatasetKeyResult = { ok: true; key: string } | { ok: false; reason: string };

/** The parts of a joined key. A group with one key column keeps the text whole: `support` labels contain `|`. */
export const splitDatasetKey = (columns: number, key: string): string[] => (columns === 1 ? [key] : key.split('|'));

/**
 * The canonical natural key of a row of `dataset` from its key parts (in the group's key order) or from a
 * `|`-joined string such as `"6|150|WN"`. Used for dataset rows, override keys and accessor lookups.
 */
export function datasetKey(dataset: string, parts: readonly unknown[] | string): DatasetKeyResult {
  const layout = groupLayout(dataset);
  if (!layout) {
    return { ok: false, reason: `no key layout is registered for dataset group "${groupOf(dataset)}"` };
  }
  const list = typeof parts === 'string' ? splitDatasetKey(layout.keys.length, parts) : parts;
  if (list.length !== layout.keys.length) {
    const names = layout.keys.map((k) => k.column).join('|');
    return {
      ok: false,
      reason: `${dataset} keys have ${layout.keys.length} part${layout.keys.length === 1 ? '' : 's'} (${names}), got ${list.length}`,
    };
  }
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const k = layout.keys[i]!;
    const v = normalizeKeyPart(k.kind, list[i]);
    if (v === undefined) {
      return { ok: false, reason: `${k.column} "${String(list[i])}" is not a valid ${KIND_NAME[k.kind]}` };
    }
    out.push(v);
  }
  return { ok: true, key: out.join('|') };
}

const KIND_NAME: Record<KeyKind, string> = {
  fraction: 'fraction label',
  schedule: 'schedule',
  integer: 'whole number',
  label: 'label',
  text: 'text',
};
