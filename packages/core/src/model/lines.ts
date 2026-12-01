// Primitives, line items and evaluation output (docs/DATA-MODEL.md §5).
import { z } from 'zod/v4';
import {
  BucketFlagsSchema,
  BucketOverrideSchema,
  BucketSchema,
  CategorySchema,
  FiniteSchema,
  FractionSchema,
  IdSchema,
  MaterialFormSchema,
  NonNegSchema,
  RefSchema,
} from './scalars';

export const PRIMITIVE_KINDS = [
  'plate-rect',
  'plate-circle',
  'plate-polygon',
  'annulus',
  'cylinder',
  'cone',
  'sphere-zone',
  'torus',
  'revolve',
  'extrude',
  'pipe',
  'tube',
  'section',
  'fixed',
  'area',
  'volume',
] as const;
export const PrimitiveKindSchema = z.enum(PRIMITIVE_KINDS);
export type PrimitiveKind = z.infer<typeof PrimitiveKindSchema>;

/**
 * One scalar parameter: a number (SI per KERNEL §1: mm, kg, m², m³…) or a string. A string is an
 * expression over part inputs (KERNEL §10) except for label params that KERNEL §1 names as labels
 * (`basis`, `schedule`, `designation`, `nps` given as text), which the kind's evaluator reads verbatim.
 */
export const ParamScalarSchema = z.union([FiniteSchema, z.string().min(1)]);
export type ParamScalar = z.infer<typeof ParamScalarSchema>;

/** A polyline as `[x, y]` (polygon, extrude) or `[r, z]` (revolve) pairs, mm or expressions. */
export const PointListSchema = z.array(z.tuple([ParamScalarSchema, ParamScalarSchema]));
export type PointList = z.infer<typeof PointListSchema>;

export const ParamValueSchema = z.union([ParamScalarSchema, PointListSchema]);
export type ParamValue = z.infer<typeof ParamValueSchema>;

/** A geometric or rate primitive (KERNEL §1). `qty` may be negative (a hole or cut-out). */
export const PrimitiveSchema = z.object({
  id: RefSchema,
  kind: PrimitiveKindSchema,
  params: z.record(z.string().min(1), ParamValueSchema),
  qty: FiniteSchema,
  materialSpecId: RefSchema.optional(),
  form: MaterialFormSchema.optional(),
  note: z.string().optional(),
  imageAssetId: RefSchema.optional(),
});
export type Primitive = z.infer<typeof PrimitiveSchema>;

export const LINE_SOURCES = [
  'elements',
  'nozzles',
  'supports',
  'internals',
  'piping',
  'platforms',
  'insulation',
  'lining',
  'attachments',
  'liquid',
  'custom',
] as const;
export const LineSourceSchema = z.enum(LINE_SOURCES);
export type LineSource = z.infer<typeof LineSourceSchema>;

/**
 * Produced by builders and part expansion. `id` is derived deterministically by the builder (e.g.
 * `<rowId>:flange`), so it is a ref, not a fresh UUID; `sourceId` is the row/item that produced it.
 */
export const LineItemSchema = z.object({
  id: RefSchema,
  source: LineSourceSchema,
  sourceId: RefSchema,
  label: z.string(),
  category: CategorySchema,
  primitives: z.array(PrimitiveSchema),
  flags: z.object({ shopFitted: z.boolean().optional(), installedDuringTest: z.boolean().optional() }),
  bucketOverride: BucketOverrideSchema.optional(),
});
export type LineItem = z.infer<typeof LineItemSchema>;

/** Where a resolved value came from (DATASETS §3); printed in the BOM. */
export const ProvenanceSchema = z.object({
  datasetVersion: z.string().optional(),
  rowId: z.string().optional(),
  layer: z.string().optional(),
  source: z.string().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** A line after evaluation: masses in kg, area m², volume m³, allowance as a fraction. */
export const EvaluatedLineSchema = LineItemSchema.extend({
  finishedKg: NonNegSchema,
  orderedKg: NonNegSchema.optional(),
  areaM2: NonNegSchema.optional(),
  volumeM3: NonNegSchema.optional(),
  basis: z.string(),
  provenance: z.array(ProvenanceSchema),
  buckets: BucketFlagsSchema,
  allowancePct: FractionSchema,
});
export type EvaluatedLine = z.infer<typeof EvaluatedLineSchema>;

/** A problem found in user data; evaluation reports it instead of throwing (kernel rules). */
export const DiagnosticSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  code: z.string().min(1),
  message: z.string(),
  sourceId: RefSchema.optional(),
  path: z.string().optional(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

/** Modelled weight, allowance and total for one bucket, kg (PRD §7: always reported separately). */
export const WeightTripleSchema = z.object({
  modelled: NonNegSchema,
  allowance: NonNegSchema,
  total: NonNegSchema,
});
export type WeightTriple = z.infer<typeof WeightTripleSchema>;

/**
 * Full evaluation output for one equipment, stored in snapshots. These fields are fixed; `evaluate/`
 * (ROADMAP M1.10) adds outputs such as liquids, CG, bundle weight and MTO. Until then unknown keys
 * are kept (`loose`) so snapshots never lose result data.
 */
export const EquipmentResultSchema = z.looseObject({
  equipmentId: IdSchema,
  lines: z.array(EvaluatedLineSchema),
  weights: z.record(BucketSchema, WeightTripleSchema),
  diagnostics: z.array(DiagnosticSchema),
});
export type EquipmentResult = z.infer<typeof EquipmentResultSchema>;
