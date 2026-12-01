// Project settings and the records they hold (docs/DATA-MODEL.md §1, PRD §6, §7, §14, §16, §20).
import { z } from 'zod/v4';
import { PadRuleSchema, ProjectionTableSchema } from './parts';
import {
  BucketFlagsSchema,
  CategorySchema,
  FractionSchema,
  IdSchema,
  LabelSchema,
  MaterialFormSchema,
  MaturitySchema,
  NonNegSchema,
  PositiveSchema,
  RefSchema,
  RuleRowSchema,
  strictlyAscending,
} from './scalars';

/** Category (plus `tray-site`) → bucket flags. Every row is required (PRD §6 default table). */
export const RuleMatrixSchema = z.record(RuleRowSchema, BucketFlagsSchema);
export type RuleMatrix = z.infer<typeof RuleMatrixSchema>;

/** Maturity → allowance fraction for one category. */
export const AllowanceRowSchema = z.record(MaturitySchema, FractionSchema);
/** Category × maturity → allowance fraction (KERNEL §9). Every cell is required. */
export const AllowanceMatrixSchema = z.record(CategorySchema, AllowanceRowSchema);
export type AllowanceMatrix = z.infer<typeof AllowanceMatrixSchema>;

/** Per-cell allowance override on an equipment: only the cells that differ. */
export const AllowanceOverrideSchema = z.partialRecord(
  CategorySchema,
  z.partialRecord(MaturitySchema, FractionSchema),
);
export type AllowanceOverride = z.infer<typeof AllowanceOverrideSchema>;

/** Quantities with a display rounding rule (PRD §20). */
export const ROUNDING_QUANTITIES = [
  'thickness',
  'length',
  'area',
  'volume',
  'density',
  'itemMass',
  'totalMass',
  'summaryMass',
] as const;
export const RoundingQuantitySchema = z.enum(ROUNDING_QUANTITIES);
export type RoundingQuantity = z.infer<typeof RoundingQuantitySchema>;

/**
 * Display rounding step per quantity, in that unit system's display unit (metric: mm, m², m³, kg/m³,
 * kg, t for summaries; imperial: in, ft², ft³, lb/ft³, lb, short tons). Missing quantities use the
 * `units/` defaults. Applied at display/report time only.
 */
export const RoundingTableSchema = z.partialRecord(
  RoundingQuantitySchema,
  z.object({ metric: PositiveSchema, imperial: PositiveSchema }),
);
export type RoundingTable = z.infer<typeof RoundingTableSchema>;

/** Rate card (PRD §16). Currency is a free label; rates are currency/kg; `percent` extras are fractions. */
export const RateCardSchema = z.object({
  currency: z.string().min(1),
  material: z.array(
    z.object({
      familyId: RefSchema,
      form: MaterialFormSchema,
      specId: RefSchema.optional(),
      ratePerKg: NonNegSchema,
    }),
  ),
  fabrication: z.array(
    z.object({ equipmentClass: LabelSchema, familyId: RefSchema, ratePerKg: NonNegSchema }),
  ),
  extras: z.array(
    z.object({
      id: IdSchema,
      label: LabelSchema,
      kind: z.enum(['lump', 'percent']),
      value: NonNegSchema,
      scope: z.enum(['equipment', 'project']),
    }),
  ),
});
export type RateCard = z.infer<typeof RateCardSchema>;

/** Project settings (DATA-MODEL §1). Ratios are fractions (0.05 = 5 %). */
export const ProjectSettingsSchema = z.object({
  ruleMatrix: RuleMatrixSchema,
  allowanceMatrix: AllowanceMatrixSchema,
  projectionTable: ProjectionTableSchema,
  padRule: PadRuleSchema,
  cutoutDeduction: z.boolean(),
  /** Ordered plate thicknesses, mm, strictly ascending. */
  plateSeriesMm: z
    .array(PositiveSchema)
    .min(1)
    .refine(strictlyAscending, 'Plate series must be strictly ascending'),
  scrapPct: z.record(MaterialFormSchema, FractionSchema),
  weldMetalPct: FractionSchema,
  lapAllowancePct: z.object({ bottom: FractionSchema, roof: FractionSchema }),
  /** kg/m³ */
  testWaterDensity: PositiveSchema,
  /** form → material spec id */
  formDefaults: z.record(MaterialFormSchema, RefSchema),
  rateCard: RateCardSchema.optional(),
  rounding: RoundingTableSchema,
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

/**
 * Equipment-level settings override: any project setting except those with their own override field
 * (`allowanceMatrix` → `allowanceOverride`, `formDefaults` → `formDefaultsOverride`) and the
 * project-only `rateCard` and `rounding`. The rule matrix overrides row by row.
 */
export const SettingsOverrideSchema = ProjectSettingsSchema.omit({
  allowanceMatrix: true,
  formDefaults: true,
  rateCard: true,
  rounding: true,
})
  .extend({ ruleMatrix: z.partialRecord(RuleRowSchema, BucketFlagsSchema) })
  .partial();
export type SettingsOverride = z.infer<typeof SettingsOverrideSchema>;

/** Per-form spec override on an equipment. */
export const FormDefaultsOverrideSchema = z.partialRecord(MaterialFormSchema, RefSchema);
export type FormDefaultsOverride = z.infer<typeof FormDefaultsOverrideSchema>;

/** A material spec (PRD §14). Built-ins come from the `materials` dataset; users add their own. */
export const MaterialSpecSchema = z.object({
  id: RefSchema,
  name: LabelSchema,
  familyId: RefSchema,
  form: MaterialFormSchema,
  /** kg/m³; omitted → the family density. */
  density: PositiveSchema.optional(),
  /** Datasheet names that resolve to this spec ("SS316L", "CS"). */
  aliases: z.array(LabelSchema),
  scope: z.enum(['builtin', 'library', 'project']),
  note: z.string().optional(),
});
export type MaterialSpec = z.infer<typeof MaterialSpecSchema>;

/** A sparse override of one dataset row, keyed by the dataset's natural key (DATASETS §3). */
export const DatasetOverrideSchema = z.object({
  id: IdSchema,
  /** Dataset name, e.g. `flange.texasflange`. */
  dataset: RefSchema,
  /** Natural key, e.g. `6|150|WN`. */
  key: RefSchema,
  /** Column → overriding value (SI). */
  values: z.record(z.string().min(1), z.union([z.number().finite(), z.string()])),
  note: z.string().optional(),
});
export type DatasetOverride = z.infer<typeof DatasetOverrideSchema>;

/** Local engineer profile stamped on snapshots as "prepared by" (PRD §17). */
export const EngineerProfileSchema = z.object({
  name: LabelSchema,
  initials: z.string().optional(),
  company: z.string().optional(),
  role: z.string().optional(),
  contact: z.string().optional(),
});
export type EngineerProfile = z.infer<typeof EngineerProfileSchema>;
