// Allowance matrix and modelled / allowance / total per bucket (docs/KERNEL.md §9, PRD §7). Expected values
// are derived by hand in the comments.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AllowanceMatrixSchema,
  BUCKETS,
  CATEGORIES,
  DEFAULT_ALLOWANCE_MATRIX,
  DEFAULT_RULE_MATRIX,
  MATURITIES,
  allowancePct,
  resolveBuckets,
  weightTriples,
  type AllowanceMatrix,
  type Category,
  type LineItem,
} from '../../src/index';

const FIXTURE_URL = new URL('../../../../reference-cases/fixtures/schema/v1/project.json', import.meta.url);

describe('DEFAULT_ALLOWANCE_MATRIX (KERNEL §9)', () => {
  it('is 0.18 / 0.10 / 0.04 / 0.01 for every category except liquid and test water (0)', () => {
    expect(Object.keys(DEFAULT_ALLOWANCE_MATRIX).sort()).toEqual([...CATEGORIES].sort());
    for (const c of CATEGORIES) {
      const zero = c === 'liquid' || c === 'test-water';
      expect(DEFAULT_ALLOWANCE_MATRIX[c], c).toEqual(
        zero
          ? { datasheet: 0, preliminary: 0, detailed: 0, 'vendor-verified': 0 }
          : { datasheet: 0.18, preliminary: 0.1, detailed: 0.04, 'vendor-verified': 0.01 },
      );
    }
  });

  it('is a valid AllowanceMatrix, equal to the archived v1 fixture, and frozen', () => {
    expect(AllowanceMatrixSchema.safeParse(DEFAULT_ALLOWANCE_MATRIX).success).toBe(true);
    const doc = JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) as {
      settings: { allowanceMatrix: AllowanceMatrix };
    };
    expect(DEFAULT_ALLOWANCE_MATRIX).toEqual(doc.settings.allowanceMatrix);
    expect(Object.isFrozen(DEFAULT_ALLOWANCE_MATRIX)).toBe(true);
    expect(Object.isFrozen(DEFAULT_ALLOWANCE_MATRIX.pressure)).toBe(true);
  });

  it('shrinks as maturity rises (PRD §5: margins shrink visibly)', () => {
    for (const c of CATEGORIES) {
      const cells = MATURITIES.map((m) => DEFAULT_ALLOWANCE_MATRIX[c][m]);
      for (let i = 1; i < cells.length; i++) expect(cells[i]!).toBeLessThanOrEqual(cells[i - 1]!);
    }
  });
});

describe('allowancePct: equipment override cell ?? project cell', () => {
  const matrix = DEFAULT_ALLOWANCE_MATRIX;
  it('reads the project cell', () => {
    expect(allowancePct('pressure', 'datasheet', matrix)).toBe(0.18);
    expect(allowancePct('tray', 'detailed', matrix)).toBe(0.04);
    expect(allowancePct('liquid', 'datasheet', matrix)).toBe(0);
  });
  it('an equipment override wins per cell; other cells keep the project value', () => {
    const override = { pressure: { detailed: 0 }, 'welded-internal': { detailed: 0.1 } };
    expect(allowancePct('pressure', 'detailed', matrix, override)).toBe(0);
    expect(allowancePct('welded-internal', 'detailed', matrix, override)).toBe(0.1);
    expect(allowancePct('pressure', 'preliminary', matrix, override)).toBe(0.1);
    expect(allowancePct('nozzle', 'detailed', matrix, override)).toBe(0.04);
  });
  it('a missing project cell counts as the default cell (never throws)', () => {
    const partial = { pressure: { datasheet: 0.2 } } as unknown as AllowanceMatrix;
    expect(allowancePct('pressure', 'datasheet', partial)).toBe(0.2);
    expect(allowancePct('pressure', 'detailed', partial)).toBe(0.04);
    expect(allowancePct('nozzle', 'datasheet', partial)).toBe(0.18);
  });
});

describe('weightTriples: allowance[b] = Σ lines in b of finishedKg × pct; total = modelled + allowance', () => {
  type LineLike = Pick<LineItem, 'category' | 'flags' | 'bucketOverride'>;
  const set: { kg: number; l: LineLike }[] = [
    { kg: 4000, l: { category: 'pressure', flags: {} } },
    { kg: 500, l: { category: 'nozzle', flags: {} } },
    { kg: 300, l: { category: 'tray', flags: { shopFitted: false } } },
    { kg: 1200, l: { category: 'packing', flags: {} } },
    { kg: 800, l: { category: 'platform', flags: {} } },
    { kg: 600, l: { category: 'insulation', flags: {} } },
    { kg: 50, l: { category: 'anchor-bolt', flags: {} } },
    { kg: 2000, l: { category: 'liquid', flags: {} } },
    { kg: 9000, l: { category: 'test-water', flags: {}, bucketOverride: { siteHydro: false } } },
    { kg: 8900, l: { category: 'test-water', flags: {}, bucketOverride: { shopHydro: false } } },
  ];
  function lines(pct: (c: Category) => number) {
    return set.map(({ kg, l }) => ({
      finishedKg: kg,
      buckets: resolveBuckets(l, { project: DEFAULT_RULE_MATRIX }),
      allowancePct: pct(l.category),
    }));
  }

  it('preliminary maturity with the default matrix', () => {
    const r = weightTriples(lines((c) => allowancePct(c, 'preliminary', DEFAULT_ALLOWANCE_MATRIX)));
    // Modelled per bucket as in test/buckets/rules.test.ts. Allowance 0.10 on everything except liquid/test water:
    // fabrication: 4500, allowance 0.1·4500 = 450, total 4950
    // empty:       4800 (incl. site trays 300), 480, 5280
    // operating:   9400; allowance 0.1·(4800 + 1200 + 800 + 600) = 740 (liquid 2000 at 0) → 10 140
    // shopHydro:   13 500; allowance 0.1·4500 = 450 (shop water at 0) → 13 950
    // siteHydro:   15 100; allowance 0.1·(4800 + 800 + 600) = 620 (site water at 0) → 15 720
    const expected = {
      fabrication: [4500, 450, 4950],
      empty: [4800, 480, 5280],
      operating: [9400, 740, 10140],
      shopHydro: [13500, 450, 13950],
      siteHydro: [15100, 620, 15720],
    };
    for (const b of BUCKETS) {
      const [m, a, t] = expected[b];
      expect(r[b].modelled, b).toBeCloseTo(m!, 9);
      expect(r[b].allowance, b).toBeCloseTo(a!, 9);
      expect(r[b].total, b).toBeCloseTo(t!, 9);
      expect(r[b].total).toBe(r[b].modelled + r[b].allowance);
    }
  });

  it('an equipment override of 0 on pressure parts at Detailed (PRD §7 example)', () => {
    const override = { pressure: { detailed: 0 } };
    const r = weightTriples(lines((c) => allowancePct(c, 'detailed', DEFAULT_ALLOWANCE_MATRIX, override)));
    // fabrication = pressure 4000 × 0 + nozzle 500 × 0.04 = 20 → total 4520
    expect(r.fabrication.allowance).toBeCloseTo(20, 9);
    expect(r.fabrication.total).toBeCloseTo(4520, 9);
  });

  it('is all zeros for no lines', () => {
    const r = weightTriples([]);
    for (const b of BUCKETS) expect(r[b]).toEqual({ modelled: 0, allowance: 0, total: 0 });
  });
});
