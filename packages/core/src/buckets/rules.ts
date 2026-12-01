// Rule matrix → bucket flags per line → five modelled weights (docs/KERNEL.md §8, PRD §6, ADR-0015).
import type { LineItem } from '../model/lines';
import { BUCKETS, type Bucket, type BucketFlags, type RuleRow } from '../model/scalars';
import type { RuleMatrix } from '../model/settings';

function flags(f: boolean, e: boolean, o: boolean, sh: boolean, si: boolean): Readonly<BucketFlags> {
  return Object.freeze({ fabrication: f, empty: e, operating: o, shopHydro: sh, siteHydro: si });
}
const ALL = flags(true, true, true, true, true);

/**
 * The default rule matrix, row for row from the PRD §6 table (project-editable; new projects copy it).
 * Bolting is part of the PRD "Nozzles" row; `coil` and `piping` share the "Coils / attached piping
 * (shop-fitted)" row; `tray-site` is the "Trays (site-fitted)" row. Frozen: copy before editing.
 */
export const DEFAULT_RULE_MATRIX: Readonly<RuleMatrix> = Object.freeze({
  pressure: ALL,
  nozzle: ALL,
  bolting: ALL,
  support: ALL,
  'welded-internal': ALL,
  'welded-external': ALL,
  coil: ALL,
  piping: ALL,
  lining: ALL,
  tray: ALL,
  'tray-site': flags(false, true, true, false, true),
  packing: flags(false, false, true, false, false),
  platform: flags(false, false, true, false, true),
  insulation: flags(false, false, true, false, true),
  fireproofing: flags(false, false, true, false, true),
  loose: flags(false, false, true, false, false),
  liquid: flags(false, false, true, false, false),
  'test-water': flags(false, false, false, true, true),
  'anchor-bolt': flags(false, false, false, false, false),
});

/** The parts of a line that decide its buckets. */
export type BucketedLineInput = Pick<LineItem, 'category' | 'flags' | 'bucketOverride'>;

/** Project rule matrix and the equipment's row overrides (`settingsOverride.ruleMatrix`). */
export interface RuleMatrices {
  project: RuleMatrix;
  equipment?: Partial<RuleMatrix> | undefined;
}

/**
 * The rule-matrix row a line reads (KERNEL §8): its category, except a tray with `shopFitted: false`, which
 * reads `tray-site`. An absent `shopFitted` counts as shop-fitted (PRD §6 "Trays (shop-fitted flag on)").
 */
export function ruleRowFor(line: Pick<LineItem, 'category' | 'flags'>): RuleRow {
  return line.category === 'tray' && line.flags.shopFitted === false ? 'tray-site' : line.category;
}

/**
 * Bucket flags of one line (KERNEL §8, ADR-0015):
 * 1. row = `ruleRowFor(line)`; flags = equipment row override ?? project row (?? default row if a hand-built
 *    matrix lacks it);
 * 2. a line with `shopFitted: false` outside the `tray-site` row is taken out of `fabrication` and
 *    `shopHydro` (a site-fitted item is neither shop-fabricated nor in the shop test);
 * 3. each flag set in `line.bucketOverride` wins.
 * Returns a fresh object; inputs are not modified.
 */
export function resolveBuckets(line: BucketedLineInput, rules: RuleMatrices): BucketFlags {
  const row = ruleRowFor(line);
  const base = rules.equipment?.[row] ?? rules.project[row] ?? DEFAULT_RULE_MATRIX[row];
  const out: BucketFlags = { ...base };
  if (line.flags.shopFitted === false && row !== 'tray-site') {
    out.fabrication = false;
    out.shopHydro = false;
  }
  const o = line.bucketOverride;
  if (o) {
    for (const b of BUCKETS) {
      const v = o[b];
      if (v !== undefined) out[b] = v;
    }
  }
  return out;
}

/** Zero in every bucket. */
export function zeroBuckets(): Record<Bucket, number> {
  return { fabrication: 0, empty: 0, operating: 0, shopHydro: 0, siteHydro: 0 };
}

/**
 * Modelled weight per bucket, kg (KERNEL §8): `weight[b] = Σ lines where buckets[b] of finishedKg`.
 * Lines are summed in the order given, so equal inputs give identical totals.
 */
export function bucketTotals(
  lines: readonly { finishedKg: number; buckets: BucketFlags }[],
): Record<Bucket, number> {
  const out = zeroBuckets();
  for (const l of lines) {
    for (const b of BUCKETS) if (l.buckets[b]) out[b] += l.finishedKg;
  }
  return out;
}
