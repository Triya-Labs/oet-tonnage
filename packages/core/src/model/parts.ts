// Parametric parts, lookup tables, part instances and packs (docs/DATA-MODEL.md §6, PRD §12).
import { z } from 'zod/v4';
import { ParamScalarSchema, PrimitiveSchema } from './lines';
import {
  CategorySchema,
  FiniteSchema,
  IdSchema,
  IdentifierSchema,
  NonNegSchema,
  PositiveCountSchema,
  PositiveSchema,
  RefSchema,
  SemverSchema,
  strictlyAscending,
} from './scalars';

/** Equipment properties a part input can bind to (DATA-MODEL §6). */
export const BINDINGS = [
  'shell.ID',
  'shell.OD',
  'shell.t',
  'element.ID',
  'element.OD',
  'element.t',
  'nozzle.NPS',
  'equipment.emptyKg',
  'equipment.operatingKg',
  'body.length',
  // Schema v5, ADR-0133: what an attachment or an internal is fixed to.
  'nozzle.cls',
  'insulation.t',
  'tubes.length',
  'trays.count',
  'trays.spacing',
  'skirt.OD',
  'skirt.length',
] as const;
export const BindingSchema = z.enum(BINDINGS);
export type Binding = z.infer<typeof BindingSchema>;

export const PartInputSchema = z.object({
  name: IdentifierSchema,
  unit: z.enum(['mm', 'kg', 'count', 'deg', 'none']),
  default: FiniteSchema,
  binding: BindingSchema.optional(),
  /** The name shown for it, `Shell ID` for `Shell_ID` (schema v5, ADR-0131). Absent: `name`. */
  label: z.string().min(1).optional(),
  /** Worked out from the part's other inputs by this expression (schema v5, ADR-0131); a typed value still wins. */
  formula: z.string().min(1).optional(),
});
export type PartInput = z.infer<typeof PartInputSchema>;

/**
 * A steel section a part takes by its designation (`W8X35`, a row of the `section.*` datasets) instead of by a number
 * (schema v4, ADR-0121). A `designation` param whose text is the section input's name takes the chosen designation.
 */
export const PartSectionSchema = z.object({ name: IdentifierSchema, default: RefSchema });
export type PartSection = z.infer<typeof PartSectionSchema>;

/**
 * A table keyed on one input: `exact` match or `step` (nearest lower key). Rows ascending by key. A row may also name
 * steel sections for the part's section inputs (schema v4).
 */
export const LookupTableSchema = z.object({
  name: IdentifierSchema,
  keyInput: IdentifierSchema,
  mode: z.enum(['exact', 'step']),
  /** Largest key a `step` table is meant for; above it the last row is used with a warning (schema v5, ADR-0145). */
  upTo: PositiveSchema.optional(),
  rows: z
    .array(
      z.object({
        key: FiniteSchema,
        values: z.record(IdentifierSchema, FiniteSchema),
        sections: z.record(IdentifierSchema, RefSchema).optional(),
      }),
    )
    .min(1)
    .refine((rows) => strictlyAscending(rows.map((r) => r.key)), 'Rows must be strictly ascending by key'),
});
export type LookupTable = z.infer<typeof LookupTableSchema>;

/**
 * The engineer's own sizes in a part's lookup table, by table name (schema v5, ADR-0123, KERNEL §15.8). `whole: false`:
 * each row changes only the values it names in the row with the same key. `whole: true`: these rows are the whole table
 * (a company table), and the load on a support never changes its sizes. Kept in the project (`scoped.sizeTables`) or for
 * all projects (the user library); the project wins.
 */
export const SizeTableSchema = z.object({
  id: IdSchema,
  /** Name of the table it changes or replaces, e.g. `saddle_sizes`. */
  table: IdentifierSchema,
  whole: z.boolean(),
  /** Largest key a whole table is meant for; above it the last row is used with a warning. Absent: no limit. */
  upTo: PositiveSchema.optional(),
  rows: LookupTableSchema.shape.rows,
  note: z.string().optional(),
});
export type SizeTable = z.infer<typeof SizeTableSchema>;

/**
 * A primitive inside a part: as `Primitive`, but `qty` may also be an expression over the part's inputs
 * (`n_chairs`, `2*n_ribs`), evaluated by `expandPart` and then multiplied by the instance qty (KERNEL §15.4,
 * schema v2, ADR-0024). Expanded line items always carry a numeric `qty`.
 */
export const PartPrimitiveSchema = PrimitiveSchema.extend({
  qty: ParamScalarSchema,
  /**
   * The shape of the custom part sheet the piece was entered as, `gusset` for a `plate-polygon` (schema v5, ADR-0131).
   * Only says how to show the piece again; the weight comes from `kind` and `params`.
   */
  shape: z.string().min(1).optional(),
});
export type PartPrimitive = z.infer<typeof PartPrimitiveSchema>;

/** A named tree of primitives whose params (and qty) may be expressions over `inputs` (PRD §12). */
export const PartSchema = z.object({
  id: RefSchema,
  name: z.string().min(1),
  version: SemverSchema,
  scope: z.enum(['builtin', 'library', 'project']),
  inputs: z
    .array(PartInputSchema)
    .refine(
      (inputs) => new Set(inputs.map((i) => i.name)).size === inputs.length,
      'Input names must be unique',
    ),
  sections: z
    .array(PartSectionSchema)
    .refine(
      (sections) => new Set(sections.map((s) => s.name)).size === sections.length,
      'Section names must be unique',
    )
    .optional(),
  tables: z.array(LookupTableSchema).optional(),
  primitives: z.array(PartPrimitiveSchema),
  /** Whole parts used as pieces of this one (schema v5, ADR-0131, KERNEL §15.9). */
  get parts(): z.ZodOptional<z.ZodArray<typeof PartPieceSchema>> {
    return z.array(PartPieceSchema).optional();
  },
  /** Formulas are worked out in inches and pounds (schema v5, ADR-0131). Stored numbers are always SI. */
  lengthUnit: z.literal('in').optional(),
  category: CategorySchema,
  tags: z.array(z.string()),
  note: z.string().optional(),
  imageAssetId: RefSchema.optional(),
});
export type Part = z.infer<typeof PartSchema>;

/**
 * A part inside a part (schema v5, ADR-0131): a copy of the inner part, so the outer one is complete on its own and
 * cannot contain itself. The inner part's bound inputs read the same vessel; `inputValues` sets its other sizes, as
 * numbers or as expressions over the outer part's inputs.
 */
export const PartPieceSchema = z.object({
  id: RefSchema,
  qty: ParamScalarSchema,
  note: z.string().optional(),
  inputValues: z.record(IdentifierSchema, ParamScalarSchema).optional(),
  sections: z.record(IdentifierSchema, RefSchema).optional(),
  part: PartSchema,
});
export type PartPiece = z.infer<typeof PartPieceSchema>;

/**
 * The item again at regular levels and round the shell (schema v5, ADR-0133): from the item's elevation up to `to`, one
 * every `every` mm, `around` of them at each level. Weighed as that many items at the middle of the levels.
 */
export const RepeatSchema = z.object({
  to: FiniteSchema,
  every: PositiveSchema,
  around: PositiveCountSchema,
});
export type Repeat = z.infer<typeof RepeatSchema>;

/** A use of a part on an equipment, pinned to the part version (packages snapshot it, PRD §12.4). */
export const PartInstanceSchema = z.object({
  partId: RefSchema,
  partVersion: SemverSchema,
  inputValues: z.record(IdentifierSchema, FiniteSchema).optional(),
  /**
   * Inputs typed as a formula over the part's inputs and the vessel's sizes (`Shell_ID/2 - 50`), by input name (schema
   * v5, ADR-0133). Such an input is not in `inputValues`.
   */
  inputFormulas: z.record(IdentifierSchema, z.string().min(1)).optional(),
  /** `in`: the typed formulas were written in inches and pounds (KERNEL §15.10). Omitted: in mm and kg. */
  inputFormulaUnit: z.literal('in').optional(),
  /** Steel sections picked for the part's section inputs, by designation (schema v4). */
  sections: z.record(IdentifierSchema, RefSchema).optional(),
  qty: PositiveCountSchema,
  elementId: IdSchema.optional(),
  /** mm from the bottom tangent line (vertical) or left tangent line (horizontal). */
  elevation: FiniteSchema.optional(),
  /** The nozzle it belongs to: its size and class, and its level when no elevation is given (schema v5, ADR-0133). */
  nozzleId: IdSchema.optional(),
  repeat: RepeatSchema.optional(),
  /**
   * Material of the whole instance (a spec id), for its primitives without one of their own; a primitive of another
   * product form gets the matching spec (KERNEL §14.6). Omitted → the equipment's form-defaults.
   */
  materialSpecId: RefSchema.optional(),
});
export type PartInstance = z.infer<typeof PartInstanceSchema>;

/** Project projection table row: nozzles up to `maxNps` get `projectionMm` (DATA-MODEL §1). */
export const ProjectionRowSchema = z.object({ maxNps: PositiveSchema, projectionMm: NonNegSchema });
export type ProjectionRow = z.infer<typeof ProjectionRowSchema>;

/** Ascending by `maxNps`; the last row is open-ended (applies to every larger NPS). */
export const ProjectionTableSchema = z
  .array(ProjectionRowSchema)
  .min(1)
  .refine(
    (rows) => strictlyAscending(rows.map((r) => r.maxNps)),
    'Rows must be strictly ascending by maxNps',
  );

/** Reinforcing-pad rule (KERNEL §3): pad OD = odFactor × neck OD; t = shell t or `fixedMm`. */
export const PadRuleSchema = z
  .object({
    odFactor: PositiveSchema,
    thicknessMode: z.enum(['shell', 'fixed']),
    fixedMm: PositiveSchema.optional(),
  })
  .refine((r) => r.thicknessMode !== 'fixed' || r.fixedMm !== undefined, {
    message: 'fixedMm is required when thicknessMode is "fixed"',
    path: ['fixedMm'],
  });
export type PadRule = z.infer<typeof PadRuleSchema>;

/** A standard pack: lookup tables plus parts and rules (PRD §12.5). */
export const PackSchema = z.object({
  id: RefSchema,
  name: z.string().min(1),
  version: SemverSchema,
  parts: z.array(PartSchema),
  tables: z.array(LookupTableSchema),
  projectionTable: ProjectionTableSchema.optional(),
  padRule: PadRuleSchema.optional(),
  attribution: z.string(),
  /** The pack's licence as its owner states it (oet-datasets packs carry one, ADR-0053); shown, never enforced. */
  license: z.string().optional(),
});
export type Pack = z.infer<typeof PackSchema>;

/** A project's reference to an installed pack, pinned by version. */
export const PackRefSchema = z.object({ packId: RefSchema, name: z.string().min(1), version: SemverSchema });
export type PackRef = z.infer<typeof PackRefSchema>;
