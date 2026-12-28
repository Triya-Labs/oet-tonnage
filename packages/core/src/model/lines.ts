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
  PositiveCountSchema,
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
  // Schema v5 (ADR-0130).
  'bar',
  'head',
  'helicoid',
] as const;
export const PrimitiveKindSchema = z.enum(PRIMITIVE_KINDS);
export type PrimitiveKind = z.infer<typeof PrimitiveKindSchema>;

/**
 * One scalar parameter: a number (SI per KERNEL §1: mm, kg, m², m³…) or a string. A string is an
 * expression over part inputs (KERNEL §10) except for label params that KERNEL §1 names as labels
 * (`basis`, `schedule`, `designation`, `shape`, `type`, `nps` given as text), which the kind's evaluator reads verbatim.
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

/**
 * Where a line's mass sits (KERNEL §16.14, ADR-0111): `axialMm` along the main axis from the body layout datum (vessels
 * and exchangers: the first tangent line, KERNEL §16.8; tanks: the top of the bottom plate), and `offsetMm` across it in
 * the nozzle orientation frame: [towards 0°, towards 90°]. Horizontal bodies: 0° is up, so `offsetMm[0]` is the height
 * above the axis; vertical bodies: the plan directions of 0° and 90°. Omitted offset = on the axis.
 */
export const LinePositionSchema = z.object({
  axialMm: FiniteSchema,
  offsetMm: z.tuple([FiniteSchema, FiniteSchema]).optional(),
});
export type LinePosition = z.infer<typeof LinePositionSchema>;

/** A line after evaluation: masses in kg, area m², volume m³, allowance as a fraction. */
export const EvaluatedLineSchema = LineItemSchema.extend({
  finishedKg: NonNegSchema,
  orderedKg: NonNegSchema.optional(),
  areaM2: NonNegSchema.optional(),
  volumeM3: NonNegSchema.optional(),
  /**
   * Lines flagged `installedDuringTest`: the volume the line takes out of the liquid and test water of its side,
   * m³ (KERNEL §8.1; exchanger tubes their outside volume, §6.6). Added in M5; absent on older results.
   */
  displacedM3: NonNegSchema.optional(),
  basis: z.string(),
  provenance: z.array(ProvenanceSchema),
  buckets: BucketFlagsSchema,
  allowancePct: FractionSchema,
  /** Where the line's mass sits, when the kernel knows (KERNEL §16.14, ADR-0111; absent on older results). */
  position: LinePositionSchema.optional(),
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

/** The material a primitive was evaluated with (KERNEL §14.3), for the MTO (family × form, spec × form). */
export const PrimitiveMaterialSchema = z.object({
  specId: RefSchema,
  specName: z.string(),
  familyId: RefSchema,
  form: MaterialFormSchema,
});
export type PrimitiveMaterial = z.infer<typeof PrimitiveMaterialSchema>;

/**
 * One evaluated primitive (KERNEL §1.1, §16): signed measures × qty (negative for a hole), the material it was
 * weighed with (absent for rate kinds without a spec), and its basis string. Masses kg, areas m², volumes m³,
 * lengths m, kg/m per metre.
 */
export const PrimitiveResultSchema = z.object({
  lineId: RefSchema,
  id: RefSchema,
  kind: PrimitiveKindSchema,
  qty: FiniteSchema,
  finishedKg: FiniteSchema,
  areaM2: FiniteSchema.optional(),
  solidVolumeM3: FiniteSchema.optional(),
  lengthM: FiniteSchema.optional(),
  kgPerM: FiniteSchema.optional(),
  /** Ordered (procurement) mass × qty, kg: head blanks (ADR-0022); absent where ordered = finished. */
  orderedKg: FiniteSchema.optional(),
  material: PrimitiveMaterialSchema.optional(),
  basis: z.string(),
});
export type PrimitiveResult = z.infer<typeof PrimitiveResultSchema>;

/** How the size of a built-in support was chosen from the load on it (KERNEL §4.2, ADR-0121). */
export const SupportCheckSchema = z.object({
  /**
   * `standard`: the standard size carries the load. `heavier`: a load-rated size was needed. `calculated`: a pipe leg
   * calculated for the load. `beyond`: no published size carries it, the largest is used. `typed`: the engineer chose the
   * section. `company`: the sizes come from a company table and are not changed.
   */
  rule: z.enum(['standard', 'heavier', 'calculated', 'beyond', 'typed', 'company']),
  /** Supports that share the weight (all sets). */
  count: PositiveCountSchema,
  /** Load on one support, kN (skirt base: the largest compression side, 4M/D + weight). */
  loadKn: NonNegSchema,
  /** Weight on all supports, kg, and the condition it is from. */
  totalKg: NonNegSchema,
  loadCase: z.enum(['empty', 'operating', 'shopHydro', 'siteHydro']),
  /** What the chosen size carries, kN (an estimate for choosing sizes). */
  ratingKn: NonNegSchema.optional(),
  /** What the standard size for this diameter carries, kN, and the largest diameter it is for, mm. */
  standardKn: NonNegSchema.optional(),
  standardToMm: NonNegSchema.optional(),
  /** Skirt base: wind moment at the base, uplift and the anchor bolts chosen. */
  momentKnM: NonNegSchema.optional(),
  upliftKn: NonNegSchema.optional(),
  bolts: z.object({ count: NonNegSchema, diaMm: NonNegSchema }).optional(),
});
export type SupportCheck = z.infer<typeof SupportCheckSchema>;

/**
 * A part instance as evaluated (KERNEL §15.4, §16), for the BOM appendix (PRD §19.7): the version and layer
 * used, each input's value and where it came from, and the expansion's basis lines.
 */
export const PartUseResultSchema = z.object({
  lineId: RefSchema,
  partId: RefSchema,
  partVersion: z.string().min(1),
  layer: z.enum(['builtin', 'pack', 'library', 'project']),
  inputs: z.array(
    z.object({
      name: z.string().min(1),
      /** The name shown for it (schema v5, ADR-0131). */
      label: z.string().min(1).optional(),
      value: z.number(),
      unit: z.enum(['mm', 'kg', 'count', 'deg', 'none']),
      source: z.enum(['entered', 'selected', 'table', 'binding', 'formula', 'default']),
      /** For an entered value: the automatic one it replaces. */
      auto: FiniteSchema.optional(),
      /** From the engineer's own size table, for this project or for all projects (KERNEL §15.8). */
      own: z.enum(['library', 'project']).optional(),
    }),
  ),
  /** Steel sections of the part (schema v4). */
  sections: z
    .array(
      z.object({
        name: z.string().min(1),
        value: RefSchema,
        source: z.enum(['entered', 'table', 'default']),
        own: z.enum(['library', 'project']).optional(),
        auto: RefSchema.optional(),
      }),
    )
    .optional(),
  /** Built-in supports: the load on one support and how the size was chosen (KERNEL §4.2). */
  check: SupportCheckSchema.optional(),
  /** Attachments and internals sized from a table of the data book: what the row was picked for (KERNEL §5.1). */
  sizedBy: z.string().optional(),
  basis: z.array(z.string()),
});
export type PartUseResult = z.infer<typeof PartUseResultSchema>;

/**
 * Centre of gravity of one bucket (KERNEL §16.14, ADR-0111): the line totals (modelled + allowance) of the placed lines
 * as weights; `axialMm` from the layout datum, `offsetMm` as `LinePosition`. `placedKg` / `totalKg` is the share of the
 * bucket total it covers.
 */
export const BucketCgSchema = z.object({
  axialMm: FiniteSchema,
  offsetMm: z.tuple([FiniteSchema, FiniteSchema]),
  placedKg: NonNegSchema,
  totalKg: NonNegSchema,
});
export type BucketCg = z.infer<typeof BucketCgSchema>;

/**
 * Full evaluation output for one equipment, stored in snapshots (KERNEL §16, ADR-0018). Weights are for one
 * unit (the project roll-up multiplies by `Equipment.qty`). `primitives` and `parts` were added by
 * `evaluate/` (M1.10) as optional fields, so v1 documents written before them still parse; outputs added
 * later (CG, bundle weight, MTO groupings) follow the same rule. Unknown keys are kept (`loose`) so a
 * snapshot from a newer app never loses result data.
 */
export const EquipmentResultSchema = z.looseObject({
  equipmentId: IdSchema,
  lines: z.array(EvaluatedLineSchema),
  weights: z.record(BucketSchema, WeightTripleSchema),
  diagnostics: z.array(DiagnosticSchema),
  /** Every primitive of every line, in line order. */
  primitives: z.array(PrimitiveResultSchema).optional(),
  /** Every part instance expanded, in line order. */
  parts: z.array(PartUseResultSchema).optional(),
  /**
   * Exchangers: the bundle weight per unit (KERNEL §6.6, PRD §9.6), Σ of the bundle lines' finished kg and
   * allowance (added in M5; absent for other bodies and older results).
   */
  bundle: WeightTripleSchema.extend({ lineIds: z.array(z.string()) }).optional(),
  /** Centre of gravity per bucket (KERNEL §16.14, ADR-0111; added in M8, absent for custom bodies and older results). */
  cg: z
    .object({
      orientation: z.enum(['vertical', 'horizontal']),
      /** Vertical bodies: the lowest point the equipment stands on (skirt or leg bottom, column bases), mm from the datum. */
      baseMm: FiniteSchema.optional(),
      buckets: z.partialRecord(BucketSchema, BucketCgSchema),
      /** Lines with mass but no known position, in line order; the CG leaves them out. */
      unplacedLineIds: z.array(z.string()),
    })
    .optional(),
});
export type EquipmentResult = z.infer<typeof EquipmentResultSchema>;
