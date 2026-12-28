// Attachment sizes from the size tables of the data book (docs/KERNEL.md §5.1, ADR-0133). The built-in brackets,
// davits, skirt openings and insulation rings take their sizes from the `attach.*-std` datasets by what they carry or
// where they sit; the rules are those of `scripts/supports.std/choose.py` in oet-datasets. Read through the dataset
// resolver, so a size typed in the data book is used. Sizes for a realistic weight, not a design. Lengths mm.
import type { DatasetValue } from '../datasets/file';
import type { DatasetResolver, ResolvedRow } from '../datasets/resolve';
import type { SelectedValues } from '../parts/expand';

export interface AttachmentChoiceInput {
  partId: string;
  /** The part's inputs as they resolve without a choice: typed, formula, table, binding or default. */
  base: Readonly<Record<string, number>>;
  /** Names the engineer typed. */
  typed: ReadonlySet<string>;
  /** The vessel lies down. */
  horizontal: boolean;
  datasets: Pick<DatasetResolver, 'row' | 'rows'>;
}

export interface AttachmentChoice {
  /** They rank below typed values and formulas, above the part's own defaults. */
  selected: SelectedValues;
  /** The tables stop below what this item needs: what was used instead, for a warning. */
  beyond?: string;
}

/** Single dimensions of `attach.detail-std` a part takes as they are: part id → input → row key. */
export const ATTACHMENT_DETAILS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'builtin.insulation-support-ring': {
    Distance_between_rings: 'insulation-vertical|ringPitch',
    Bar_dia: 'insulation-horizontal|barDia',
    Spacer_pitch: 'insulation-horizontal|spacerPitch',
  },
  'builtin.fireproofing-fixings': {
    Nut_size: 'fireproofing|nutSize',
    Nut_pitch: 'fireproofing|nutPitch',
    Drip_ring_thickness: 'fireproofing|dripRingThk',
  },
  'builtin.skirt-openings': { Band_thickness: 'skirt-opening|bandThk' },
  'builtin.nameplate-bracket': { Plate_thickness: 'nameplate-bracket|thk' },
  'builtin.earthing-lug': { Lug_height: 'grounding-lug|height', Lug_thickness: 'grounding-lug|thk' },
  'builtin.manway-davit': {
    Bend_radius: 'manway-davit|bendRadius',
    Rise_above_cover: 'manway-davit|armRiseUpright',
    Plate_thickness: 'manway-davit|sleevePlateThk',
  },
  'builtin.manway-hinge': { Handle_dia: 'hinge|handleDia' },
  'builtin.top-davit': {
    Bracket_spacing: 'column-davit|bracketSpacing',
    Shell_to_post: 'column-davit|columnFromShell',
    Bracket_thickness: 'column-davit|bracketThk',
  },
  'builtin.ladder-rungs': { Rung_spacing: 'ladder-rung|pitch', Rung_width: 'ladder-rung|width' },
};
const DETAIL = 'attach.detail-std';
/** `ladder-rung|pitch`, as written in `ATTACHMENT_DETAILS`; the key of a loaded row is in capitals. */
const detailName = (r: ResolvedRow): string => `${r.values['item']}|${r.values['dimension']}`;

/** 50 mm insulation is the 2 in row, a 300 mm arm the 12 in row. */
const ROUNDING = 1.02;
/** Pipe a bracket carries where the table prints no length: above some 200 ft. */
const LONG_PIPE_MM = 60960;

type Row = ResolvedRow['values'];

/** `1-1/2` → 1.5, `24` → 24. */
export function sizeNumber(v: DatasetValue | undefined): number {
  if (typeof v === 'number') return v;
  return String(v ?? '')
    .split('-')
    .reduce((sum, p) => {
      const [a, b] = p.split('/').map(Number);
      return sum + (b === undefined ? a! : a! / b);
    }, 0);
}

const num = (r: Row, column: string): number | undefined => {
  const v = r[column];
  return typeof v === 'number' ? v : undefined;
};

interface Picked {
  dataset: string;
  key: string;
  values: Record<string, number | undefined>;
  sections?: Record<string, string>;
  why: string;
  beyond?: string;
}
type Rule = (i: AttachmentChoiceInput, rows: readonly ResolvedRow[]) => Picked | undefined;

/** The rows with the smallest value of `of` that is at least `need`; the largest there is when none is. */
function nextUp(
  rows: readonly ResolvedRow[],
  of: (r: Row) => number,
  need: number,
): { rows: ResolvedRow[]; beyond: boolean } {
  const all = [...new Set(rows.map((r) => of(r.values)))].sort((a, b) => a - b);
  const at = all.find((v) => v * ROUNDING >= need);
  const use = at ?? all[all.length - 1];
  return { rows: rows.filter((r) => of(r.values) === use), beyond: at === undefined };
}

const nps = (r: Row) => sizeNumber(r['nps']);
const text = (v: number) => String(Math.round(v * 100) / 100);

/**
 * The bracket for the pipe size and the distance from the shell: the form that needs the fewest brackets for the run, then
 * the lightest kind (the single angle, form 5, before the channel forms 1 to 3).
 */
const pipeSupport: Rule = ({ base, typed, datasets }, all) => {
  const pipe = base['NPS_pipe'] ?? 0;
  const length = base['Pipe_length'] ?? 0;
  const bySize = nextUp(all, nps, pipe / ROUNDING);
  const byArm = nextUp(bySize.rows, (r) => num(r, 'armMm') ?? 0, base['Shell_to_pipe'] ?? 0);
  const form = typed.has('type') ? base['type'] : undefined;
  const kgOf = (r: Row): number => {
    const printed = num(r, 'massKg');
    if (printed !== undefined) return printed;
    const section = datasets.rows('section.us').find((s) => s.key === String(r['section']));
    return ((num(section?.values ?? {}, 'kgPerM') ?? 0) * (num(r, 'armMm') ?? 0)) / 1000;
  };
  const spanOf = (r: Row): number => {
    const m = num(r, 'spanAM');
    return m === undefined ? LONG_PIPE_MM : m * 1000;
  };
  const brackets = (r: Row) => Math.max(1, Math.ceil(length / spanOf(r)));
  const kind = (r: Row) => Number(r['form']) % 5;
  const fit = byArm.rows
    .filter((r) => kgOf(r.values) > 0 && (form === undefined || Number(r.values['form']) === form))
    .sort((a, b) => brackets(a.values) - brackets(b.values) || kind(a.values) - kind(b.values));
  const row = fit[0];
  if (!row) return undefined;
  const beyond = bySize.beyond
    ? `the table stops at NPS ${text(nps(row.values))} pipe`
    : byArm.beyond
      ? `the table stops at ${text(num(row.values, 'armMm') ?? 0)} mm from the shell`
      : undefined;
  return {
    dataset: row.dataset,
    key: row.key,
    values: { type: Number(row.values['form']), span: spanOf(row.values), kg_each: kgOf(row.values) },
    why: `bracket for NPS ${text(pipe)} pipe full of water`,
    ...(beyond ? { beyond } : {}),
  };
};

const pipeGuide: Rule = ({ base }, all) => {
  const pipe = base['NPS_pipe'] ?? 0;
  const bySize = nextUp(all, nps, pipe / ROUNDING);
  const byArm = nextUp(bySize.rows, (r) => num(r, 'armMm') ?? 0, base['Shell_to_pipe'] ?? 0);
  const row = byArm.rows[0];
  if (!row) return undefined;
  const v = row.values;
  const channel = typeof v['outerSection'] === 'string' ? v['outerSection'] : undefined;
  const beyond = bySize.beyond
    ? `the table stops at NPS ${text(nps(v))} pipe`
    : byArm.beyond
      ? `the table stops at ${text(num(v, 'armMm') ?? 0)} mm from the shell`
      : undefined;
  return {
    dataset: row.dataset,
    key: row.key,
    values: {
      type: channel ? 2 : 1,
      span: (num(v, 'maxSpacingM') ?? 6) * 1000,
      Clip_width: num(v, 'clipWidthMm'),
      Clip_thickness: num(v, 'clipThkMm'),
    },
    ...(channel ? { sections: { section: channel } } : {}),
    why: `guide for NPS ${text(pipe)} pipe`,
    ...(beyond ? { beyond } : {}),
  };
};

/** Manhole davit and hinge: the 20 in row up to 20 in, else 24 in; the flange class or the next one up. */
const manway =
  (values: (r: Row) => Record<string, number | undefined>): Rule =>
  ({ base }, all) => {
    const size = base['NPS'] ?? 24;
    const cls = base['cls'] ?? 150;
    const bySize = nextUp(all, (r) => sizeNumber(r['manwayNps']), size);
    const byClass = nextUp(bySize.rows, (r) => sizeNumber(r['flangeClass']), cls);
    const row = byClass.rows[0];
    if (!row) return undefined;
    const beyond =
      bySize.beyond || byClass.beyond
        ? `the table stops at NPS ${text(sizeNumber(row.values['manwayNps']))} Class ${text(sizeNumber(row.values['flangeClass']))}`
        : undefined;
    return {
      dataset: row.dataset,
      key: row.key,
      values: values(row.values),
      why: `NPS ${text(size)} Class ${text(cls)} manhole`,
      ...(beyond ? { beyond } : {}),
    };
  };

const topDavit: Rule = ({ base }, all) => {
  const load = base['Lifted_load'] ?? 0;
  const reach = base['Reach'] ?? 0;
  const sorted = [...all].sort(
    (a, b) =>
      (num(a.values, 'loadKg') ?? 0) - (num(b.values, 'loadKg') ?? 0) ||
      (num(a.values, 'reachMaxMm') ?? 0) - (num(b.values, 'reachMaxMm') ?? 0),
  );
  const fit = sorted.find(
    // 1000 lb is 454 kg: a 500 kg load takes the next row.
    ({ values: r }) => (num(r, 'loadKg') ?? 0) >= load && (num(r, 'reachMaxMm') ?? 0) * 1.001 >= reach,
  );
  const row = fit ?? sorted[sorted.length - 1];
  if (!row) return undefined;
  return {
    dataset: row.dataset,
    key: row.key,
    values: { NPS_davit: nps(row.values), heavy: String(row.values['schedule']) === '80' ? 1 : 0 },
    why: `for ${text(load)} kg at ${text(reach)} mm`,
    ...(fit
      ? {}
      : {
          beyond: `the table stops at ${text(num(row.values, 'loadKg') ?? 0)} kg and ${text(num(row.values, 'reachMaxMm') ?? 0)} mm reach`,
        }),
  };
};

/** The last row not larger than the skirt; the smallest row for smaller skirts, which have 2 vents up to 30 in. */
const skirtOpenings: Rule = ({ base }, all) => {
  const od = base['Skirt_OD'] ?? 0;
  const sorted = [...all].sort((a, b) => (num(a.values, 'odMm') ?? 0) - (num(b.values, 'odMm') ?? 0));
  const row = [...sorted].reverse().find((r) => (num(r.values, 'odMm') ?? 0) <= od * 1.005) ?? sorted[0];
  if (!row) return undefined;
  const v = row.values;
  return {
    dataset: row.dataset,
    key: row.key,
    values: {
      Access_openings: num(v, 'accessCount'),
      Opening_width: num(v, 'accessWidthMm'),
      Opening_height: num(v, 'accessHeightMm'),
      Vents: od <= 762 ? 2 : num(v, 'ventCount'),
      NPS_vent: sizeNumber(v['ventNps']),
    },
    why: `skirt OD ${text(od)} mm`,
  };
};

const insulationRing: Rule = ({ base, typed, horizontal }, all) => {
  const type = typed.has('type') ? base['type'] : horizontal ? 2 : 1;
  const t = base['Insulation_thickness'] ?? 0;
  const form = t > 101.6 * ROUNDING ? '3' : '2';
  const found = nextUp(
    all.filter((r) => String(r.values['form']) === form),
    (r) => num(r, 'insulationMm') ?? 0,
    t,
  );
  const row = found.rows[0];
  if (!row) return undefined;
  const v = row.values;
  return {
    dataset: row.dataset,
    key: row.key,
    values: {
      type,
      w: num(v, 'ringWidthMm'),
      t: num(v, 'ringThkMm'),
      gap: num(v, 'gapMm'),
      Clip_length: num(v, 'clipLengthMm'),
      Clip_spacing: num(v, 'clipPitchMm'),
    },
    ...(typeof v['clipSection'] === 'string' ? { sections: { section: v['clipSection'] } } : {}),
    why: t > 0 ? `for ${text(t)} mm of insulation` : 'no insulation entered, so for the thinnest',
    ...(found.beyond && type === 1
      ? { beyond: `the table stops at ${text(num(v, 'insulationMm') ?? 0)} mm of insulation` }
      : {}),
  };
};

const lockingStud: Rule = ({ base }, all) => {
  const d = base['Stud_dia'] ?? 0;
  const found = nextUp(all, (r) => num(r, 'studDiaMm') ?? 0, d);
  const row = found.rows[0];
  if (!row) return undefined;
  return {
    dataset: row.dataset,
    key: row.key,
    values: { Collar_OD: num(row.values, 'collarOdMm'), Collar_length: num(row.values, 'collarLengthMm') },
    why: `for ${text(d)} mm studs`,
    ...(found.beyond
      ? { beyond: `the table stops at ${text(num(row.values, 'studDiaMm') ?? 0)} mm studs` }
      : {}),
  };
};

const RULES: Readonly<Record<string, { dataset: string; rule: Rule }>> = {
  'builtin.pipe-support': { dataset: 'attach.pipe-support-std', rule: pipeSupport },
  'builtin.pipe-guide': { dataset: 'attach.pipe-guide-std', rule: pipeGuide },
  'builtin.manway-davit': {
    dataset: 'attach.manway-davit-std',
    rule: manway((r) => ({ NPS_arm: sizeNumber(r['armNps']), NPS_sleeve: sizeNumber(r['sleeveNps']) })),
  },
  'builtin.manway-hinge': {
    dataset: 'attach.manway-hinge-std',
    rule: manway((r) => ({
      Pin_dia: num(r, 'pinDiaMm'),
      Tab_thickness: num(r, 'tabThkMm'),
      Tab_width: 2 * (num(r, 'tabRadiusMm') ?? 0),
    })),
  },
  'builtin.top-davit': { dataset: 'attach.column-davit-std', rule: topDavit },
  'builtin.skirt-openings': { dataset: 'attach.skirt-opening-std', rule: skirtOpenings },
  'builtin.insulation-support-ring': { dataset: 'attach.insulation-ring-std', rule: insulationRing },
  'builtin.locking-studs': { dataset: 'attach.locking-stud-std', rule: lockingStud },
};

/** Built-in parts sized from a table of the data book: part id → dataset. */
export const TABLE_SIZED_ATTACHMENTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(RULES).map(([id, r]) => [id, r.dataset]),
);

/**
 * The sizes the `attach.*-std` tables give an attachment (KERNEL §5.1); `undefined` for a part without a table, or when
 * the datasets are not loaded (the part's own defaults then hold).
 */
export function chooseAttachment(input: AttachmentChoiceInput): AttachmentChoice | undefined {
  const { partId, datasets } = input;
  const values: Record<string, number> = {};
  const details = ATTACHMENT_DETAILS[partId];
  if (details) {
    const rows = new Map(datasets.rows(DETAIL).map((r) => [detailName(r), r]));
    for (const [name, key] of Object.entries(details)) {
      const v = num(rows.get(key)?.values ?? {}, 'valueMm');
      if (v === undefined) continue;
      if (!input.typed.has(name)) datasets.row(DETAIL, key);
      values[name] = v;
    }
  }
  const table = RULES[partId];
  const picked = table && table.rule(input, datasets.rows(table.dataset));
  if (picked) {
    datasets.row(picked.dataset, picked.key);
    for (const [k, v] of Object.entries(picked.values)) if (v !== undefined) values[k] = v;
  }
  if (Object.keys(values).length === 0) return undefined;
  return {
    selected: {
      values,
      why: picked ? `size table, ${picked.why}` : 'size table',
      ...(picked?.sections ? { sections: picked.sections } : {}),
    },
    ...(picked?.beyond ? { beyond: picked.beyond } : {}),
  };
}
