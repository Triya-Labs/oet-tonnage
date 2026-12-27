// Support sizes from the vessel's real load (docs/KERNEL.md §4.2, ADR-0121). The built-in saddles, legs, brackets and
// skirt base take their first sizes from tables by shell diameter; this module compares the load on one support with
// what the standard size carries and moves up to a load-rated size where needed. It mirrors
// `scripts/supports.pip/choose.py` and `scripts/parts/support_sizes.py` of oet-datasets, which publish the tables. Sizes for
// a realistic weight, not a strength calculation. Lengths mm, loads kN, stresses MPa.
import type { DatasetValue } from '../datasets/file';
import type { DatasetResolver } from '../datasets/resolve';
import type { SupportCheck } from '../model/lines';

/** Built-in parts whose sizes follow the load. */
export const LOAD_SIZED_PARTS = [
  'builtin.saddle-set',
  'builtin.leg-set',
  'builtin.support-lugs',
  'builtin.skirt-base',
] as const;
export type LoadSizedPart = (typeof LOAD_SIZED_PARTS)[number];
export const isLoadSizedPart = (id: string): id is LoadSizedPart =>
  (LOAD_SIZED_PARTS as readonly string[]).includes(id);

const G = 9.81;
/** 254.0 against 253, 76.2 against 76: the same size in inches and in millimetres. */
const ROUNDING = 1.005;
/** An M24 anchor bolt takes the 1 in row of the anchor chair table. */
export const BOLT_FIT = 1.06;
const STEEL = 7.85e-6; // kg/mm³
const FY = 240; // MPa: SA-106 Gr. B yield
const E = 200000; // MPa
const PLATE_BENDING = 165; // MPa: 0.66 × 250
const BEARING = 5; // MPa on the foundation concrete
const PLATES = [12, 16, 20, 25, 30, 36, 40];
/** Rated brackets with thinner plates are not used on vessels. */
const MIN_BRACKET_PLATE = 8;
/** Side load on a leg that is not braced, as a share of its vertical load. */
const LEG_SIDE_LOAD = 0.1;
/** Wind pressure × shape factor for the first anchor bolt size, kN/m² on the projected area. */
export const SKIRT_WIND_KPA = 1.0;

export interface SupportChoiceInput {
  part: LoadSizedPart;
  /** The part's inputs as they resolve without a load: typed, table, binding or default. */
  base: Readonly<Record<string, number>>;
  /** The automatic value beside each typed one, compared with what the load needs. Default: `base`. */
  auto?: Readonly<Record<string, number>> | undefined;
  /** Names the engineer typed. */
  typed: ReadonlySet<string>;
  /** Steel section of the legs without a load, and whether the engineer picked it. */
  section?: { value: string; typed: boolean } | undefined;
  /** Weight on all the supports together, kg, heaviest case. */
  totalKg: number;
  loadCase: SupportCheck['loadCase'];
  /** Empty weight, kg (skirt anchor bolts: uplift). */
  emptyKg: number;
  /** How many equal sets share the weight (rows of this support on the equipment). */
  sets: number;
  /** Height of the equipment from the base to the top, mm (skirt: wind). */
  heightMm: number;
  datasets: Pick<DatasetResolver, 'row' | 'rows'>;
}

export interface SupportChoice {
  /** Input values the load gives; they rank below typed values and above the part's tables. */
  values: Record<string, number>;
  check: SupportCheck;
}

type Row = Record<string, DatasetValue> & { key: string };

const n = (r: Row, column: string): number => {
  const v = r[column];
  return typeof v === 'number' ? v : 0;
};

function read(datasets: SupportChoiceInput['datasets'], name: string, by: readonly string[]): Row[] {
  return datasets
    .rows(name)
    .map((r) => ({ ...r.values, key: r.key }) as Row)
    .sort((a, b) => {
      for (const c of by) if (n(a, c) !== n(b, c)) return n(a, c) - n(b, c);
      return a.key < b.key ? -1 : 1;
    });
}

/**
 * Allowable axial stress of a steel column, MPa: AISC ASD (9th ed.) E2 for Fy 240, by slenderness KL/r.
 * Implements docs/KERNEL.md §4.2.
 */
export function allowableAxialMPa(slenderness: number): number {
  const cc = Math.sqrt((2 * Math.PI ** 2 * E) / FY);
  if (slenderness >= cc) return (12 * Math.PI ** 2 * E) / (23 * slenderness ** 2);
  const x = slenderness / cc;
  return ((1 - (x * x) / 2) * FY) / (5 / 3 + (3 * x) / 8 - x ** 3 / 8);
}

/**
 * Use of one pipe leg under `loadKn` (1 = fully used): axial stress plus, when not braced, bending from a side load of
 * 10 % at the vessel. Unbraced K = 2, braced K = 1; KL/r above 200 is not accepted (Infinity). Implements KERNEL §4.2.
 */
export function pipeLegUse(
  odMm: number,
  wallMm: number,
  lengthMm: number,
  loadKn: number,
  braced: boolean,
): number {
  const d = odMm - 2 * wallMm;
  const area = (Math.PI / 4) * (odMm ** 2 - d ** 2);
  const inertia = (Math.PI / 64) * (odMm ** 4 - d ** 4);
  const slenderness = ((braced ? 1 : 2) * lengthMm) / Math.sqrt(inertia / area);
  if (slenderness > 200) return Infinity;
  const N = loadKn * 1000;
  const bending = braced ? 0 : (LEG_SIDE_LOAD * N * lengthMm * (odMm / 2)) / inertia;
  return N / area / allowableAxialMPa(slenderness) + bending / (0.66 * FY);
}

// ── saddles ──────────────────────────────────────────────────────────────────────────────────────

/**
 * kN one standard saddle carries: the heaviest rated saddle of the next diameter up whose web is no thicker; a thinner
 * web counts in proportion. `undefined` when the rated table stops below this diameter.
 */
function saddleRating(row: Row, rated: readonly Row[]): number | undefined {
  const fits = rated.filter((r) => n(r, 'dnMm') >= n(row, 'odMm') / ROUNDING);
  if (fits.length === 0) return undefined;
  const same = fits.filter((r) => n(r, 'dnMm') === n(fits[0]!, 'dnMm'));
  const web = n(row, 'webThkMm');
  const ok = same.filter((r) => n(r, 'webRibThkMm') <= web * ROUNDING);
  if (ok.length > 0) return Math.max(...ok.map((r) => n(r, 'loadKn')));
  return Math.round((n(same[0]!, 'loadKn') * web) / n(same[0]!, 'webRibThkMm'));
}

function chooseSaddle(input: SupportChoiceInput): SupportChoice | undefined {
  const { base, datasets, auto = base } = input;
  const od = base['D'] ?? 0;
  const count = Math.max(1, Math.round(base['n_saddles'] ?? 2)) * input.sets;
  const loadKn = (input.totalKg * G) / 1000 / count;
  const rated = read(datasets, 'support.saddle', ['dnMm', 'loadKn']).filter((r) => r['form'] !== 'bent');
  const standard = read(datasets, 'support.saddle-pip', ['odMm']).find(
    (r) => r['form'] === 'concrete' && n(r, 'odMm') >= od,
  );
  if (rated.length === 0) return undefined;
  const check: SupportCheck = {
    rule: 'standard',
    count,
    loadKn,
    totalKg: input.totalKg,
    loadCase: input.loadCase,
  };
  const rating = standard && saddleRating(standard, rated);
  if (standard) check.standardToMm = n(standard, 'odMm');
  if (rating !== undefined) check.standardKn = rating;
  if (rating !== undefined && loadKn <= rating) {
    datasets.row('support.saddle-pip', standard!.key);
    return { values: {}, check: { ...check, ratingKn: rating } };
  }
  const wide = rated.filter((r) => 2 * n(r, 'radiusMm') >= od);
  let heavy = wide.find((r) => n(r, 'loadKn') >= loadKn);
  let beyond = false;
  if (!heavy) {
    beyond = true;
    if (wide.length === 0) return { values: {}, check: { ...check, rule: 'beyond' } };
    heavy = wide.reduce((a, b) => (n(b, 'loadKn') > n(a, 'loadKn') ? b : a));
  }
  datasets.row('support.saddle', heavy.key);
  // Never lighter than the standard size of this diameter: each dimension is the larger of the two.
  const up = (name: string, v: number): number => Math.max(auto[name] ?? 0, v);
  const want: Record<string, number> = {
    w_s: up('w_s', n(heavy, 'baseWidthMm')),
    t_p: up('t_p', n(heavy, 'webRibThkMm')),
    t_base: up('t_base', n(heavy, 'baseThkMm')),
    n_ribs: up('n_ribs', n(heavy, 'ribCount')),
    w_wear: up('w_wear', n(heavy, 'wearWidthMm')),
    w_rib: up('w_rib', n(heavy, 'baseWidthMm')),
    t_rib: up('t_rib', n(heavy, 'webRibThkMm')),
  };
  if ((auto['t_wear'] ?? 0) > 0) want['t_wear'] = up('t_wear', n(heavy, 'wearThkMinMm'));
  const values = changed(auto, want);
  return {
    values,
    check: {
      ...check,
      rule: beyond ? 'beyond' : Object.keys(values).length > 0 ? 'heavier' : 'standard',
      ratingKn: n(heavy, 'loadKn'),
    },
  };
}

const changed = (
  auto: Readonly<Record<string, number>>,
  want: Readonly<Record<string, number>>,
): Record<string, number> => Object.fromEntries(Object.entries(want).filter(([k, v]) => auto[k] !== v));

// ── legs ─────────────────────────────────────────────────────────────────────────────────────────

/** Leg size and thickness of an `L3X3X1/4` designation, mm. */
function angleSize(designation: string): { size: number; thickness: number } | undefined {
  const m = /^L([\d.]+(?:-\d+\/\d+)?)X[^X]+X([\d./-]+)$/.exec(designation);
  if (!m) return undefined;
  const inch = (s: string): number =>
    s.split('-').reduce((sum, p) => {
      const [a, b] = p.split('/').map(Number);
      return sum + (b === undefined ? a! : a! / b);
    }, 0);
  return { size: inch(m[1]!) * 25.4, thickness: inch(m[2]!) * 25.4 };
}

/** kg/m of a pipe: π·(OD − t)·t × density. */
const pipeKgPerM = (od: number, wall: number): number => Math.PI * (od - wall) * wall * STEEL * 1000;

/**
 * kN one standard leg carries at `lengthMm`: the heaviest rated angle leg not larger and not thicker (a beam: the
 * heaviest rated angle or pipe leg with no more steel and no larger radius of gyration), reduced for a leg longer than the rated one in the ratio of the allowable column stresses. The
 * legs sway together, so their radius of gyration is taken about the geometric axes, 0.3 × the nominal size, K = 2.
 */
function legRating(row: Row, rated: readonly Row[], lengthMm: number, kgPerM: number | undefined): number {
  const angles = rated.filter((r) => r['form'] === 'angle');
  const designation = String(row['section']);
  const angle = angleSize(designation);
  let fits: Row[];
  let size: number;
  if (angle) {
    size = angle.size;
    fits = angles.filter(
      (r) => n(r, 'sectionMm') <= size * ROUNDING && n(r, 'wallMm') <= angle.thickness * ROUNDING,
    );
  } else {
    if (kgPerM === undefined) return 0;
    size = Number(/^[A-Z]+(\d+)/.exec(designation)?.[1] ?? 0) * 25.4;
    const area = kgPerM / 1000 / STEEL;
    fits = rated.filter((r) => {
      const [s, t] = [n(r, 'sectionMm'), n(r, 'wallMm')];
      if (r['form'] === 'angle') return (2 * s - t) * t <= area;
      return Math.PI * (s - t) * t <= area && Math.sqrt(s ** 2 + (s - 2 * t) ** 2) / 4 <= 0.3 * size;
    });
  }
  const best = fits.reduce<Row | undefined>(
    (a, b) => (a && n(a, 'loadKn') >= n(b, 'loadKn') ? a : b),
    undefined,
  );
  if (!best || !(size > 0)) return 0;
  const stress = (L: number): number => allowableAxialMPa((2 * L) / (0.3 * size));
  const factor = Math.min(1, stress(lengthMm) / stress(n(best, 'heightMaxMm')));
  return Math.round(n(best, 'loadKn') * factor * 10) / 10;
}

/** Commonly stocked Sch 40 pipe for legs: NPS 3, 4 and the even sizes above. */
function legPipes(
  datasets: SupportChoiceInput['datasets'],
): { nps: number; od: number; wall: number; key: string }[] {
  return datasets
    .rows('pipe.b36')
    .filter((r) => r.key.endsWith('|40'))
    .map((r) => ({
      nps: Number(r.key.split('|')[0]),
      od: Number(r.values['odMm']),
      wall: Number(r.values['wallMm']),
      key: r.key,
    }))
    .filter((p) => p.nps === 3 || (p.nps >= 4 && p.nps % 2 === 0))
    .sort((a, b) => a.nps - b.nps);
}

/**
 * A pipe leg for `loadKn` at `lengthMm`: a rated size, else the smallest Sch 40 pipe that carries it; never with less
 * steel than `minKgPerM`, the standard section it replaces.
 */
function pipeLeg(
  input: SupportChoiceInput,
  loadKn: number,
  lengthMm: number,
  minKgPerM: number,
): { values: Record<string, number>; rule: 'heavier' | 'calculated'; ratingKn?: number } | undefined {
  const { datasets, base } = input;
  const pipes = legPipes(datasets).filter((p) => pipeKgPerM(p.od, p.wall) >= minKgPerM);
  const rated = read(datasets, 'support.leg', ['loadKn']).find(
    (r) => r['form'] === 'pipe' && n(r, 'loadKn') >= loadKn && n(r, 'heightMaxMm') >= lengthMm,
  );
  const same = rated && pipes.find((p) => p.od >= n(rated, 'sectionMm'));
  if (rated && same) {
    datasets.row('support.leg', rated.key);
    const plate = Math.sqrt(n(rated, 'basePlateLengthMm') * n(rated, 'basePlateWidthMm'));
    return {
      values: { NPS_leg: same.nps, a_base: Math.round(plate / 10) * 10, t_base: n(rated, 'basePlateThkMm') },
      rule: 'heavier',
      ratingKn: n(rated, 'loadKn'),
    };
  }
  const braced = (base['bracing'] ?? 0) > 0;
  const p = pipes.find((x) => pipeLegUse(x.od, x.wall, lengthMm, loadKn, braced) <= 1);
  if (!p) return undefined;
  const side = Math.ceil(Math.max(p.od + 100, Math.sqrt((loadKn * 1000) / BEARING)) / 10) * 10;
  const arm = (side - 0.8 * p.od) / 2;
  const need = arm * Math.sqrt((3 * loadKn * 1000) / side ** 2 / PLATE_BENDING);
  return {
    values: {
      NPS_leg: p.nps,
      a_base: side,
      t_base: Math.max(30, PLATES.find((t) => t >= need) ?? PLATES[PLATES.length - 1]!),
    },
    rule: 'calculated',
    // The load at which this pipe is fully used: the use is proportional to the load.
    ratingKn: Math.floor(loadKn / pipeLegUse(p.od, p.wall, lengthMm, loadKn, braced)),
  };
}

function chooseLegs(input: SupportChoiceInput): SupportChoice | undefined {
  const { base, typed, datasets, section, auto = base } = input;
  const od = base['D'] ?? 0;
  const length = base['L_leg'] ?? 1500;
  const count = Math.max(1, Math.round(base['n_legs'] ?? 4)) * input.sets;
  const loadKn = (input.totalKg * G) / 1000 / count;
  const check: SupportCheck = {
    rule: 'standard',
    count,
    loadKn,
    totalKg: input.totalKg,
    loadCase: input.loadCase,
  };
  // The engineer's own section: its load is reported, nothing is changed. A picked section replaces pipe legs.
  if ((base['kg_m'] ?? 0) > 0 || (typed.has('NPS_leg') && (base['NPS_leg'] ?? 0) > 0))
    return { values: {}, check: { ...check, rule: 'typed' } };
  if (section?.typed) {
    const pipe = !typed.has('NPS_leg') && (base['NPS_leg'] ?? 0) > 0;
    return { values: pipe ? { NPS_leg: 0 } : {}, check: { ...check, rule: 'typed' } };
  }
  const standard = read(datasets, 'support.leg-pip', ['odMaxMm']).find((r) => n(r, 'odMaxMm') >= od);
  const rated = read(datasets, 'support.leg', ['loadKn']);
  if (rated.length === 0) return undefined;
  const mass = standard
    ? datasets.rows('section.us').find((r) => r.key === String(standard['section']))?.values['kgPerM']
    : undefined;
  const kgPerM = typeof mass === 'number' ? mass : undefined;
  if (standard) {
    const rating = legRating(standard, rated, length, kgPerM);
    check.standardToMm = n(standard, 'odMaxMm');
    check.standardKn = rating;
    if (loadKn <= rating) {
      datasets.row('support.leg-pip', standard.key);
      return { values: {}, check: { ...check, ratingKn: rating } };
    }
  }
  const pipe = pipeLeg(input, loadKn, length, kgPerM ?? 0);
  if (!pipe) return { values: {}, check: { ...check, rule: 'beyond' } };
  // Above the standard sizes the table already gives a pipe for a full vessel: never go below it.
  const basePipe = base['NPS_leg'] ?? 0;
  if (!standard && basePipe >= pipe.values['NPS_leg']!) {
    const p = legPipes(datasets).find((x) => x.nps === basePipe);
    const use = p && pipeLegUse(p.od, p.wall, length, loadKn, (base['bracing'] ?? 0) > 0);
    return {
      values: {},
      check: { ...check, rule: 'calculated', ...(use ? { ratingKn: Math.floor(loadKn / use) } : {}) },
    };
  }
  const want: Record<string, number> = {
    ...pipe.values,
    a_base: Math.max(auto['a_base'] ?? 0, pipe.values['a_base']!),
    t_base: Math.max(auto['t_base'] ?? 0, pipe.values['t_base']!),
  };
  return {
    values: changed(auto, want),
    check: { ...check, rule: pipe.rule, ...(pipe.ratingKn === undefined ? {} : { ratingKn: pipe.ratingKn }) },
  };
}

// ── brackets ─────────────────────────────────────────────────────────────────────────────────────

function chooseBrackets(input: SupportChoiceInput): SupportChoice | undefined {
  const { base, typed, datasets, auto = base } = input;
  const od = base['D'] ?? 0;
  const rated = read(datasets, 'support.lug', ['loadKn']).filter((r) => r['form'] === 'short');
  if (rated.length === 0) return undefined;
  const largest = n(rated[rated.length - 1]!, 'loadKn');
  const totalKn = (input.totalKg * G) / 1000 / input.sets;
  let count = typed.has('n_lugs') ? Math.max(1, Math.round(base['n_lugs'] ?? 4)) : od <= 2500 ? 4 : 8;
  if (!typed.has('n_lugs') && totalKn / count > largest) count = 8;
  const loadKn = totalKn / count;
  // Height sets the load on the shell: a standard bracket carries what the heaviest rated bracket not taller carries.
  const rating = (r: Row): number => {
    const height = (n(r, 'gussetHeightMm') + n(r, 'basePlateThkMm') + n(r, 'topPlateThkMm')) * ROUNDING;
    const fits = rated.filter((x) => n(x, 'gussetHeightMm') + n(x, 'baseThkMm') <= height);
    return fits.length > 0 ? n(fits[fits.length - 1]!, 'loadKn') : 0;
  };
  const thick = rated.filter((r) => Math.min(n(r, 'baseThkMm'), n(r, 'gussetThkMm')) >= MIN_BRACKET_PLATE);
  const beyond = loadKn > largest;
  const heavy = thick.find((r) => n(r, 'loadKn') >= loadKn) ?? thick[thick.length - 1]!;
  const standards = read(datasets, 'support.lug-pip', ['gussetHeightMm']);
  const standard = standards.find((r) => rating(r) >= loadKn);
  const check: SupportCheck = {
    rule: beyond ? 'beyond' : standard ? 'standard' : 'heavier',
    count: count * input.sets,
    loadKn,
    totalKg: input.totalKg,
    loadCase: input.loadCase,
    ratingKn: standard ? rating(standard) : n(heavy, 'loadKn'),
  };
  if (standards.length > 0) check.standardKn = rating(standards[standards.length - 1]!);
  let want: Record<string, number>;
  if (standard) {
    datasets.row('support.lug-pip', standard.key);
    // The base plate reach is not in the standard details: it is that of the rated bracket for the same load.
    want = {
      type: 2,
      n_lugs: count,
      l_base: n(heavy, 'baseLengthMm'),
      w_base: n(standard, 'plateWidthMm'),
      t_base: n(standard, 'basePlateThkMm'),
      h_g: n(standard, 'gussetHeightMm'),
      w_g: n(standard, 'gussetTopMm'),
      h_toe: n(standard, 'gussetToeMm'),
      t_g: n(standard, 'gussetThkMm'),
      l_top: n(standard, 'topPlateReachMm'),
      t_top: n(standard, 'topPlateThkMm'),
      w_pad: n(standard, 'padWidthMm'),
      h_pad: n(standard, 'padHeightMm'),
      t_free: 9.525,
    };
  } else {
    datasets.row('support.lug', heavy.key);
    const slope = (n(heavy, 'baseLengthMm') - n(heavy, 'gussetTopMm')) * Math.sqrt(3);
    want = {
      type: 1,
      n_lugs: count,
      l_base: n(heavy, 'baseLengthMm'),
      w_base: n(heavy, 'baseWidthMm'),
      t_base: n(heavy, 'baseThkMm'),
      h_g: n(heavy, 'gussetHeightMm'),
      w_g: n(heavy, 'gussetTopMm'),
      h_toe: Math.round(Math.max(0, n(heavy, 'gussetHeightMm') - slope) * 10) / 10,
      t_g: n(heavy, 'gussetThkMm'),
      l_top: n(heavy, 'gussetTopMm') + 12.7,
      t_top: n(heavy, 'gussetThkMm'),
      w_pad: n(heavy, 'padWidthMm'),
      h_pad: n(heavy, 'padHeightMm'),
      t_free: 0,
    };
  }
  return { values: changed(auto, want), check };
}

// ── skirt base ───────────────────────────────────────────────────────────────────────────────────

/**
 * Anchor bolts and ring from the overturning loads: 4M/D ± weight, with M the wind on the whole height
 * (`SKIRT_WIND_KPA` × OD × H²/2). `base.D` is the skirt's outside diameter at the base.
 */
function chooseSkirtBase(input: SupportChoiceInput): SupportChoice | undefined {
  const { base, typed, datasets, auto = base } = input;
  const od = base['D'] ?? 0;
  const H = input.heightMm / 1000;
  const momentKnM = (SKIRT_WIND_KPA * (od / 1000) * H * H) / 2;
  const overturningKn = (4 * momentKnM) / (od / 1000);
  const maxKn = overturningKn + (input.totalKg * G) / 1000;
  const minKn = overturningKn - (input.emptyKg * G) / 1000;
  const bases = read(datasets, 'support.skirt-base', ['dnMm', 'maxLoadKn', 'minLoadKn']);
  if (bases.length === 0 || !(od > 0)) return undefined;
  const check: SupportCheck = {
    rule: 'standard',
    count: 1,
    loadKn: maxKn,
    totalKg: input.totalKg,
    loadCase: input.loadCase,
    momentKnM,
    upliftKn: Math.max(0, minKn),
  };
  const dn = bases.find((r) => n(r, 'dnMm') * ROUNDING >= od)?.['dnMm'];
  if (dn === undefined) return { values: {}, check: { ...check, rule: 'beyond' } };
  const same = bases.filter((r) => r['dnMm'] === dn);
  const ok = same.filter((r) => n(r, 'maxLoadKn') >= maxKn && n(r, 'minLoadKn') >= minKn);
  const best = ok.find((r) => r['form'] === 'light') ?? ok[0];
  const row = best ?? same.reduce((a, b) => (n(b, 'maxLoadKn') >= n(a, 'maxLoadKn') ? b : a));
  datasets.row('support.skirt-base', row.key);
  const bolt = n(row, 'boltDiaMm');
  let count = n(row, 'boltCount');
  const own = typed.has('d_bolt') ? base['d_bolt']! : bolt;
  // Another bolt size typed: the same bolt steel area, in groups of four.
  if (own !== bolt && own > 0) count = Math.max(4, Math.ceil((count * (bolt / own) ** 2) / 4) * 4);
  const chairs = read(datasets, 'support.skirt-chair-pip', ['boltMm']).filter((r) => r['form'] === 'B');
  const chair = chairs.find((r) => n(r, 'boltMm') * BOLT_FIT >= own) ?? chairs[chairs.length - 1];
  if (chair) datasets.row('support.skirt-chair-pip', chair.key);
  const want: Record<string, number> = {
    d_bolt: own,
    n_bolts: count,
    type: row['form'] === 'light' && own <= 25.4 ? 2 : 3,
    t_ring: Math.max(chair ? n(chair, 'baseRingThkMm') : 0, n(row, 'baseRingThkMm')),
  };
  return {
    values: changed({ ...auto, t_ring: NaN }, want),
    check: {
      ...check,
      rule: best ? 'standard' : 'beyond',
      ratingKn: n(row, 'maxLoadKn'),
      bolts: { count: typed.has('n_bolts') ? base['n_bolts']! : count, diaMm: own },
    },
  };
}

/**
 * Sizes of a built-in support from the load on it (KERNEL §4.2). `undefined` when the tables are not loaded: the part
 * then keeps its sizes by diameter. Never throws.
 */
export function chooseSupport(input: SupportChoiceInput): SupportChoice | undefined {
  if (!(input.totalKg > 0) || !((input.base['D'] ?? 0) > 0)) return undefined;
  switch (input.part) {
    case 'builtin.saddle-set':
      return chooseSaddle(input);
    case 'builtin.leg-set':
      return chooseLegs(input);
    case 'builtin.support-lugs':
      return chooseBrackets(input);
    case 'builtin.skirt-base':
      return chooseSkirtBase(input);
  }
}
