// Rule matrix, per-line bucket flags and bucket sums (docs/KERNEL.md §8, PRD §6). Expected values are
// derived by hand in the comments.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUCKETS,
  DEFAULT_RULE_MATRIX,
  RULE_ROWS,
  RuleMatrixSchema,
  bucketTotals,
  resolveBuckets,
  ruleRowFor,
  type BucketFlags,
  type Category,
  type LineItem,
  type RuleMatrix,
} from '../../src/index';

const FIXTURE_URL = new URL('../../../../reference-cases/fixtures/schema/v1/project.json', import.meta.url);

const ALL: BucketFlags = {
  fabrication: true,
  empty: true,
  operating: true,
  shopHydro: true,
  siteHydro: true,
};
const NONE: BucketFlags = {
  fabrication: false,
  empty: false,
  operating: false,
  shopHydro: false,
  siteHydro: false,
};
/** Flags from a PRD §6 row written as five ✓/– marks in bucket order. */
function row(marks: string): BucketFlags {
  const on = [...marks].map((m) => m === '✓');
  return {
    fabrication: on[0]!,
    empty: on[1]!,
    operating: on[2]!,
    shopHydro: on[3]!,
    siteHydro: on[4]!,
  };
}

type LineLike = Pick<LineItem, 'category' | 'flags' | 'bucketOverride'>;
function line(
  category: Category,
  flags: LineItem['flags'] = {},
  bucketOverride?: LineItem['bucketOverride'],
): LineLike {
  return bucketOverride === undefined ? { category, flags } : { category, flags, bucketOverride };
}

describe('DEFAULT_RULE_MATRIX (PRD §6 table, transcribed row by row)', () => {
  // Columns: Fabrication, Empty, Operating, Shop hydrotest, Site hydrotest.
  const PRD_TABLE: Record<string, string> = {
    pressure: '✓✓✓✓✓', // Pressure parts
    nozzle: '✓✓✓✓✓', // Nozzles (neck, flange, pad, blind, bolting, davit)
    bolting: '✓✓✓✓✓', // bolting is part of the PRD nozzle row
    support: '✓✓✓✓✓',
    'welded-internal': '✓✓✓✓✓',
    'welded-external': '✓✓✓✓✓',
    coil: '✓✓✓✓✓', // Coils / attached piping (shop-fitted)
    piping: '✓✓✓✓✓',
    lining: '✓✓✓✓✓',
    tray: '✓✓✓✓✓', // Trays (shop-fitted flag on)
    'tray-site': '–✓✓–✓', // Trays (site-fitted)
    packing: '––✓––', // Packing, demister (site-added)
    platform: '––✓–✓',
    insulation: '––✓–✓',
    fireproofing: '––✓–✓',
    loose: '––✓––',
    liquid: '––✓––', // Operating liquid (level-based)
    'test-water': '–––✓✓', // Test water (100 % fill)
    'anchor-bolt': '–––––',
  };

  it('has exactly the rule rows, each matching the PRD table', () => {
    expect(Object.keys(DEFAULT_RULE_MATRIX).sort()).toEqual([...RULE_ROWS].sort());
    for (const r of RULE_ROWS) expect(DEFAULT_RULE_MATRIX[r], r).toEqual(row(PRD_TABLE[r]!));
  });

  it('is a valid RuleMatrix and equals the archived v1 fixture settings', () => {
    expect(RuleMatrixSchema.safeParse(DEFAULT_RULE_MATRIX).success).toBe(true);
    const doc = JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) as { settings: { ruleMatrix: RuleMatrix } };
    expect(DEFAULT_RULE_MATRIX).toEqual(doc.settings.ruleMatrix);
  });

  it('is frozen so callers cannot edit the shared default', () => {
    expect(Object.isFrozen(DEFAULT_RULE_MATRIX)).toBe(true);
    expect(Object.isFrozen(DEFAULT_RULE_MATRIX.pressure)).toBe(true);
  });
});

describe('ruleRowFor', () => {
  it('uses the category row', () => {
    expect(ruleRowFor(line('pressure'))).toBe('pressure');
    expect(ruleRowFor(line('tray'))).toBe('tray');
  });
  it('sends site-fitted trays (shopFitted: false) to the tray-site row', () => {
    expect(ruleRowFor(line('tray', { shopFitted: false }))).toBe('tray-site');
  });
  it('treats an absent shopFitted flag on a tray as shop-fitted (PRD §6 "shop-fitted flag on")', () => {
    expect(ruleRowFor(line('tray', { shopFitted: true }))).toBe('tray');
    expect(ruleRowFor(line('tray', {}))).toBe('tray');
  });
  it('never sends other categories to tray-site', () => {
    expect(ruleRowFor(line('packing', { shopFitted: false }))).toBe('packing');
  });
});

describe('resolveBuckets: line.bucketOverride ?? equipment row ?? project row (KERNEL §8)', () => {
  const project = DEFAULT_RULE_MATRIX;

  it('takes the project row by default', () => {
    expect(resolveBuckets(line('pressure'), { project })).toEqual(ALL);
    expect(resolveBuckets(line('platform'), { project })).toEqual(row('––✓–✓'));
    expect(resolveBuckets(line('anchor-bolt'), { project })).toEqual(NONE);
  });

  it('site-fitted trays take the tray-site row: not in fabrication or shop hydrotest', () => {
    expect(resolveBuckets(line('tray', { shopFitted: false }), { project })).toEqual(row('–✓✓–✓'));
  });

  it('an edited tray-site row is honoured', () => {
    const edited = { ...project, 'tray-site': row('––✓––') };
    expect(resolveBuckets(line('tray', { shopFitted: false }), { project: edited })).toEqual(row('––✓––'));
  });

  it('a site-fitted line of any other category drops out of fabrication and shop hydrotest', () => {
    // piping row ✓✓✓✓✓; shopFitted false masks fabrication and shopHydro → –✓✓–✓
    expect(resolveBuckets(line('piping', { shopFitted: false }), { project })).toEqual(row('–✓✓–✓'));
    // platform row ––✓–✓ already has neither: unchanged
    expect(resolveBuckets(line('platform', { shopFitted: false }), { project })).toEqual(row('––✓–✓'));
    // shopFitted true or absent: no mask
    expect(resolveBuckets(line('piping', { shopFitted: true }), { project })).toEqual(ALL);
  });

  it('an equipment row override replaces the whole project row', () => {
    const equipment = { insulation: row('✓✓✓✓✓') };
    expect(resolveBuckets(line('insulation'), { project, equipment })).toEqual(ALL);
    // rows the equipment does not override still come from the project
    expect(resolveBuckets(line('packing'), { project, equipment })).toEqual(row('––✓––'));
  });

  it('an equipment tray-site override applies to site-fitted trays', () => {
    const equipment = { 'tray-site': row('––✓––') };
    expect(resolveBuckets(line('tray', { shopFitted: false }), { project, equipment })).toEqual(row('––✓––'));
  });

  it('the line override wins flag by flag, after the row and the site mask', () => {
    // pressure ✓✓✓✓✓, override siteHydro false → ✓✓✓✓–
    expect(resolveBuckets(line('pressure', {}, { siteHydro: false }), { project })).toEqual(row('✓✓✓✓–'));
    // loose ––✓––, override empty true (attachment loose item booked to empty) → –✓✓––
    expect(resolveBuckets(line('loose', {}, { empty: true }), { project })).toEqual(row('–✓✓––'));
    // site piping –✓✓–✓ (masked), override fabrication true → ✓✓✓–✓
    expect(resolveBuckets(line('piping', { shopFitted: false }, { fabrication: true }), { project })).toEqual(
      row('✓✓✓–✓'),
    );
  });

  it('returns a fresh object and does not mutate the matrices', () => {
    const before = JSON.stringify(project);
    const a = resolveBuckets(line('pressure'), { project });
    a.fabrication = false;
    expect(resolveBuckets(line('pressure'), { project })).toEqual(ALL);
    expect(JSON.stringify(project)).toBe(before);
  });

  it('falls back to the default row if a hand-built matrix lacks the row (never throws)', () => {
    const partial = { pressure: NONE } as unknown as RuleMatrix;
    expect(resolveBuckets(line('pressure'), { project: partial })).toEqual(NONE);
    expect(resolveBuckets(line('platform'), { project: partial })).toEqual(row('––✓–✓'));
  });
});

describe('bucketTotals: weight[b] = Σ lines where buckets[b] of finishedKg', () => {
  it('sums a drum-like set of lines by the default matrix', () => {
    const project = DEFAULT_RULE_MATRIX;
    const lines = [
      { kg: 4000, l: line('pressure') },
      { kg: 500, l: line('nozzle') },
      { kg: 300, l: line('tray', { shopFitted: false }) }, // tray-site –✓✓–✓
      { kg: 1200, l: line('packing') },
      { kg: 800, l: line('platform') },
      { kg: 600, l: line('insulation') },
      { kg: 50, l: line('anchor-bolt') },
      { kg: 2000, l: line('liquid') },
      { kg: 9000, l: line('test-water', {}, { siteHydro: false }) }, // shop test water line
      { kg: 8900, l: line('test-water', {}, { shopHydro: false }) }, // site test water line
    ].map(({ kg, l }) => ({ finishedKg: kg, buckets: resolveBuckets(l, { project }) }));

    // fabrication = pressure 4000 + nozzle 500                                         = 4500
    // empty       = 4500 + site trays 300                                              = 4800
    // operating   = 4800 + packing 1200 + platform 800 + insulation 600 + liquid 2000 = 9400
    // shopHydro   = 4500 + shop water 9000                                             = 13 500
    // siteHydro   = 4800 + platform 800 + insulation 600 + site water 8900            = 15 100
    // anchor bolts land nowhere.
    expect(bucketTotals(lines)).toEqual({
      fabrication: 4500,
      empty: 4800,
      operating: 9400,
      shopHydro: 13500,
      siteHydro: 15100,
    });
  });

  it('is zero in every bucket for no lines', () => {
    expect(bucketTotals([])).toEqual(Object.fromEntries(BUCKETS.map((b) => [b, 0])));
  });
});
