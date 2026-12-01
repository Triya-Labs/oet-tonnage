// buckets/: rule matrix → five weights; liquids, test water, displacement (docs/KERNEL.md §8, ADR-0015).
export {
  DEFAULT_RULE_MATRIX,
  bucketTotals,
  resolveBuckets,
  ruleRowFor,
  zeroBuckets,
  type BucketedLineInput,
  type RuleMatrices,
} from './rules';
export {
  lineDisplacementM3,
  operatingLiquidLines,
  resolveTestWaterDensity,
  testWaterLines,
  type Compartment,
  type CompartmentQuery,
  type Displacer,
  type LiquidContext,
  type LiquidLinesResult,
  type LiquidSide,
} from './liquids';
