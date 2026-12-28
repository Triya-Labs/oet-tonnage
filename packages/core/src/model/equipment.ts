// Equipment, bodies, elements and builder rows (docs/DATA-MODEL.md §2–4).
// All lengths mm, areas m², masses kg, densities kg/m³; ratios are fractions (0.05 = 5 %).
import { z } from 'zod/v4';
import { PrimitiveSchema } from './lines';
import { PartInstanceSchema } from './parts';
import { AllowanceOverrideSchema, FormDefaultsOverrideSchema, SettingsOverrideSchema } from './settings';
import {
  BucketOverrideSchema,
  BucketSchema,
  CategorySchema,
  CountSchema,
  DegreesSchema,
  FiniteSchema,
  FractionSchema,
  IdSchema,
  LabelSchema,
  MaturitySchema,
  NonNegSchema,
  PositiveCountSchema,
  PositiveSchema,
  RefSchema,
} from './scalars';

// ── Shared pieces ───────────────────────────────────────────────────────────────────────────────

/**
 * Operating liquid (PRD §8.3), or a silo's stored bulk material (ADR-0084). Level from the bottom tangent line
 * in mm, or as a fraction of the inside height/diameter; at most one of the two. `side` is for exchangers.
 */
export const LiquidSpecSchema = z
  .object({
    side: z.enum(['shell', 'tube']).optional(),
    levelMm: NonNegSchema.optional(),
    levelPct: FractionSchema.optional(),
    density: NonNegSchema,
    elementId: IdSchema.optional(),
    /**
     * What is stored, e.g. `Crude` or `Cement`; printed in the line label. A silo's liquid is a stored bulk
     * material whose `density` is its bulk density (ADR-0084).
     */
    label: LabelSchema.optional(),
  })
  .refine((l) => l.levelMm === undefined || l.levelPct === undefined, 'Give levelMm or levelPct, not both');
export type LiquidSpec = z.infer<typeof LiquidSpecSchema>;

/**
 * Record of a quick-thickness helper calculation (PRD §15). Pressure MPa (N/mm²), temperature °C,
 * stress MPa, thickness and CA mm.
 */
export const ThicknessHelperRecordSchema = z.object({
  component: z.enum(['cylinder', 'head-hemi', 'head-ellip', 'head-tori', 'cone']),
  /** Code paragraph used, e.g. `UG-27(c)(1)`. */
  method: LabelSchema,
  designPressureMPa: FiniteSchema,
  designTempC: FiniteSchema,
  allowableStressMPa: PositiveSchema,
  jointEfficiency: FractionSchema,
  corrosionAllowance: NonNegSchema,
  /** Calculated thickness incl. CA and mill tolerance, before rounding up to the plate series (KERNEL §20). */
  requiredThickness: NonNegSchema,
  /** Thickness written into the element. */
  selectedThickness: PositiveSchema,
  /** Printed in the BOM appendix. */
  calcLine: z.string(),
});
export type ThicknessHelperRecord = z.infer<typeof ThicknessHelperRecordSchema>;

/** Lining, weld overlay or cladding on elements (PRD §8.9): t × ρ, or kg/m². */
export const LiningLayerSchema = z.object({
  id: IdSchema,
  elementIds: z.array(IdSchema),
  thickness: NonNegSchema.optional(),
  density: NonNegSchema.optional(),
  kgPerM2: NonNegSchema.optional(),
  materialSpecId: RefSchema.optional(),
});
export type LiningLayer = z.infer<typeof LiningLayerSchema>;

// ── Bodies (§3) ─────────────────────────────────────────────────────────────────────────────────

export const ELEMENT_TYPES = [
  'head-hemi',
  'head-ellip',
  'head-tori',
  'head-flat',
  'shell',
  'cone',
  'skirt',
  'girth-flange',
  'spool',
  'sphere-shell',
] as const;
export const ElementTypeSchema = z.enum(ELEMENT_TYPES);
export type ElementType = z.infer<typeof ElementTypeSchema>;

/**
 * One element of the stack. Which optional dimensions an element type needs is checked by the
 * builders and reported as diagnostics, so a half-entered element never blocks loading a project.
 */
export const ElementSchema = z.object({
  id: IdSchema,
  type: ElementTypeSchema,
  diameterBasis: z.enum(['ID', 'OD']),
  diameter: NonNegSchema,
  /** Cone/skirt small end, same basis. */
  diameter2: NonNegSchema.optional(),
  /** Nominal thickness incl. corrosion allowance. */
  thickness: NonNegSchema,
  /** Shell/cone/skirt/spool length or height. */
  length: NonNegSchema.optional(),
  straightFlange: NonNegSchema.optional(),
  crownRadius: NonNegSchema.optional(),
  knuckleRadius: NonNegSchema.optional(),
  materialSpecId: RefSchema.optional(),
  thicknessFromHelper: ThicknessHelperRecordSchema.optional(),
  /**
   * Set when the app filled the thickness from the design conditions (KERNEL §20.4, ADR-0138): how it was found, in
   * words. It is worked out again when a condition or a size changes; a typed thickness removes it.
   */
  autoThickness: z.string().optional(),
  liquidOverride: LiquidSpecSchema.optional(),
});
export type Element = z.infer<typeof ElementSchema>;

const vesselFields = {
  orientation: z.enum(['vertical', 'horizontal']),
  /** Ordered bottom→top (vertical) or left→right (horizontal). */
  elements: z.array(ElementSchema),
};

export const JACKET_KINDS = ['conventional', 'dimple', 'limpet'] as const;
export type JacketKind = (typeof JACKET_KINDS)[number];

/**
 * A heating/cooling jacket round a vessel (PRD §8.7, §11 reactor row; KERNEL §16.12, ADR-0085). `conventional`:
 * a jacket shell of ID = host shell OD + 2·gap and thickness t over the band, closed by flat closure rings, or
 * continued round the first head by a jacket head (`bottomHead`). `dimple` / `limpet`: the covered outside area ×
 * an entered kg/m² (no dataset yet; a geometric half-pipe coil is a Piping/coils `limpet` item instead). The band
 * is in mm from the datum (bottom tangent line); `bottom` is not used with `bottomHead`. Additive optional field
 * on the vessel body, no migration.
 */
export const VesselJacketSchema = z.object({
  id: IdSchema,
  kind: z.enum(JACKET_KINDS),
  label: LabelSchema.optional(),
  /** Lower end of the jacketed band, mm from the datum; ignored with `bottomHead`. */
  bottom: FiniteSchema.optional(),
  /** Upper end of the jacketed band, mm from the datum. */
  top: FiniteSchema,
  /** Conventional: the jacket also covers the first head of the stack with a jacket head of the same type. */
  bottomHead: z.boolean().optional(),
  /** Conventional: annular gap, mm; dimple/limpet: mean channel depth, mm (fluid and test volume ≈ area × gap). */
  gap: NonNegSchema.optional(),
  /**
   * Conventional: jacket shell and head thickness, mm. Dimple: the jacket sheet thickness, mm (weighed as covered area
   * × t × the material density when no kg/m² is entered; omitted → `preset.dimple` row `presetId`, ADR-0097).
   */
  thickness: NonNegSchema.optional(),
  /** Closure ring thickness, mm; omitted → the jacket thickness. */
  closureThickness: NonNegSchema.optional(),
  /** Dimple/limpet: mass per covered outside area, kg/m² (user-entered; wins over a dimple's sheet thickness). */
  kgPerM2: NonNegSchema.optional(),
  /** Dimple: `preset.dimple` row giving the sheet thickness when neither kg/m² nor thickness is entered (ADR-0097). */
  presetId: z.string().min(1).optional(),
  materialSpecId: RefSchema.optional(),
  /** Jacket fluid in operating, kg/m³; the jacket runs full. Omitted → no fluid. */
  fluidDensity: NonNegSchema.optional(),
  /** Whether the jacket is full of test water in the hydrotest buckets; omitted → full. */
  testFill: z.enum(['full', 'none']).optional(),
});
export type VesselJacket = z.infer<typeof VesselJacketSchema>;

/**
 * Columns and bracing of a storage sphere (KERNEL §4.1, ADR-0083): `count` vertical columns of one section, their
 * centrelines on the sphere's outside radius, from the base plates to the equator; X-bracing of two diagonals in
 * each braced bay between neighbouring columns. Counts and lengths are user inputs; omitted lengths come from the
 * geometry rule of KERNEL §4.1.
 */
export const SphereSupportsSchema = z.object({
  /** Height of the sphere centre (equator) above the column bases, mm. */
  equatorHeight: PositiveSchema,
  /** `sectionId` = section.* designation; `length` each, mm; omitted → `equatorHeight`. */
  columns: z.object({ sectionId: RefSchema, count: CountSchema, length: PositiveSchema.optional() }),
  bracing: z
    .object({
      sectionId: RefSchema,
      /** Braced bays (two diagonals each); omitted → every bay (the column count). */
      bays: CountSchema.optional(),
      /** Vertical extent of each diagonal, mm; omitted → equator height − half the bay chord. */
      height: PositiveSchema.optional(),
      /** Length of each diagonal, mm; omitted → √(chord² + height²). */
      length: PositiveSchema.optional(),
    })
    .optional(),
});
export type SphereSupports = z.infer<typeof SphereSupportsSchema>;

export const VesselBodySchema = z.object({
  kind: z.literal('vessel'),
  ...vesselFields,
  /** Jackets round the stack (ADR-0085); omitted → none. */
  jackets: z.array(VesselJacketSchema).optional(),
  /** Storage sphere columns and bracing (equipment type `sphere`, ADR-0083); additive, optional. */
  sphere: SphereSupportsSchema.optional(),
});
export type VesselBody = z.infer<typeof VesselBodySchema>;

export const ExchangerBodySchema = z.object({
  kind: z.literal('exchanger'),
  ...vesselFields,
  /** TEMA letters, e.g. { front: 'B', shell: 'E', rear: 'U' } (PRD §9.1). */
  tema: z.object({ front: LabelSchema, shell: LabelSchema, rear: LabelSchema }),
  tubes: z.object({
    od: PositiveSchema,
    /** mm when `wallBasis` is `mm`; the BWG gauge number when it is `BWG`. */
    wall: PositiveSchema,
    wallBasis: z.enum(['mm', 'BWG']),
    /** 0 = not given yet: an error, never guessed. */
    length: NonNegSchema,
    /** Datasheet count; wins over the estimate. */
    count: CountSchema.optional(),
    countEstimated: CountSchema.optional(),
    pitch: PositiveSchema,
    layoutDeg: z.union([z.literal(30), z.literal(45), z.literal(60), z.literal(90)]),
    passes: PositiveCountSchema,
    uTube: z.boolean(),
    materialSpecId: RefSchema.optional(),
  }),
  tubesheets: z.array(
    z.object({
      thickness: PositiveSchema,
      od: PositiveSchema.optional(),
      type: z.enum(['fixed', 'stationary', 'floating']),
      materialSpecId: RefSchema.optional(),
      cladding: LiningLayerSchema.optional(),
    }),
  ),
  baffles: z.object({
    /**
     * `helical` and `rod` since schema v5 (ADR-0134). Helical: `count` is the number of turns, `spacing` the pitch of one
     * turn. Rod: `thickness` is that of the ring the rods are welded to.
     */
    type: z.enum(['single', 'double', 'ntiw', 'support', 'helical', 'rod']),
    /** Baffle cut as a fraction of the shell ID (0.25 = 25 % cut); double-segmental: each outer window (KERNEL §6.4). */
    cutPct: FractionSchema.optional(),
    count: CountSchema.optional(),
    spacing: PositiveSchema.optional(),
    thickness: PositiveSchema,
    materialSpecId: RefSchema.optional(),
  }),
  tieRods: z.object({ count: CountSchema, diameter: PositiveSchema, length: PositiveSchema }).optional(),
  partitionPlates: z
    .object({ count: CountSchema, height: PositiveSchema, length: PositiveSchema, thickness: PositiveSchema })
    .optional(),
  impingement: z
    .object({ width: PositiveSchema, length: PositiveSchema, thickness: PositiveSchema })
    .optional(),
  longitudinalBaffle: z
    .object({ length: PositiveSchema, height: PositiveSchema, thickness: PositiveSchema })
    .optional(),
  floatingHead: PartInstanceSchema.optional(),
  backingRing: PartInstanceSchema.optional(),
  expansionJoint: PartInstanceSchema.optional(),
});
export type ExchangerBody = z.infer<typeof ExchangerBodySchema>;

/** `count` sections of one designation; `length` (mm each) omitted → from geometry (KERNEL §7). */
export const SectionArraySchema = z.object({
  sectionId: RefSchema,
  count: CountSchema,
  length: PositiveSchema.optional(),
});
export type SectionArray = z.infer<typeof SectionArraySchema>;

/** A grid of one section at `spacing` mm both ways (bottom or flat-roof stiffeners). */
export const SectionGridSchema = z.object({ sectionId: RefSchema, spacing: PositiveSchema });
export type SectionGrid = z.infer<typeof SectionGridSchema>;

export const TankBodySchema = z.object({
  kind: z.literal('tank'),
  /** Inside diameter, mm; 0 = not given yet: an error, never guessed. */
  diameter: NonNegSchema,
  /** Bottom course first; a height of 0 = not given yet. */
  courses: z
    .array(
      z.object({
        height: NonNegSchema,
        thickness: PositiveSchema,
        materialSpecId: RefSchema.optional(),
        /** Filled from the tank's size, as `Element.autoThickness` (KERNEL §20.4). */
        autoThickness: z.string().optional(),
      }),
    )
    .min(1),
  /** Standard plate length, mm (6000/8000/10000). */
  plateLength: PositiveSchema,
  bottom: z.object({
    type: z.enum(['flat', 'double']),
    annularWidth: PositiveSchema.optional(),
    annularThickness: PositiveSchema.optional(),
    sketchThickness: PositiveSchema,
    stiffeners: SectionGridSchema.optional(),
    lapPct: FractionSchema.optional(),
  }),
  roof: z.object({
    type: z.enum(['cone-self', 'cone-supported', 'dome', 'flat']),
    thickness: PositiveSchema,
    /** Rise over run (1:16 → 0.0625). */
    slope: PositiveSchema.optional(),
    domeRadius: PositiveSchema.optional(),
    lapPct: FractionSchema.optional(),
    rafters: SectionArraySchema.optional(),
    girders: SectionArraySchema.optional(),
    columns: SectionArraySchema.optional(),
    stiffeners: SectionGridSchema.optional(),
  }),
  curbAngle: z.object({ sectionId: RefSchema }).optional(),
  windGirders: z.array(
    z.object({
      elevation: NonNegSchema,
      sectionId: RefSchema.optional(),
      builtUp: z.array(PrimitiveSchema).optional(),
    }),
  ),
  stairs: z
    .object({
      type: z.enum(['spiral', 'ladder']),
      /**
       * Ladder: kg per metre of height (none → `preset.ladder` STEEL FIXED LADDER). Spiral: a lump kg per metre
       * along the centreline helix; none → stringers, treads and handrails from the geometry (ADR-0070).
       */
      kgPerM: NonNegSchema.optional(),
      height: PositiveSchema,
      handrailKgPerM: NonNegSchema.optional(),
      cageKgPerM: NonNegSchema.optional(),
      /** Ladder only: a safety cage; its kg/m is `cageKgPerM` ?? `preset.ladder` STEEL LADDER CAGE. */
      cage: z.boolean().optional(),
      /** Spiral only: revolutions of the helix (0.25 = a quarter turn); none → from rise and tread (ADR-0070). */
      turns: PositiveSchema.optional(),
      /** Spiral only: gap between the shell (or its insulation) and the inner stringer, mm (default 50). */
      clearance: NonNegSchema.optional(),
      /** Spiral only: stair width between stringers, mm (none → `rules.tank` STAIR WIDTH). */
      width: NonNegSchema.optional(),
      /** Spiral only: stringer section designation (`section.*`), one inner and one outer stringer. */
      stringerSectionId: RefSchema.optional(),
      /** Spiral only: tread rate, kg/m² (none → `preset.platform` row `treadPresetId`). */
      treadKgPerM2: NonNegSchema.optional(),
      treadPresetId: RefSchema.optional(),
    })
    .optional(),
  /** Handrail along the roof edge at the top-course OD (ADR-0070); kg/m none → `preset.handrail` default. */
  roofHandrail: z.object({ spanDeg: DegreesSchema, kgPerM: NonNegSchema.optional() }).optional(),
});
export type TankBody = z.infer<typeof TankBodySchema>;

/** Lump weight per bucket, kg (air coolers, packaged items; PRD §11). */
export const CustomBodySchema = z.object({
  kind: z.literal('custom'),
  lump: z.partialRecord(BucketSchema, NonNegSchema),
  description: z.string().optional(),
});
export type CustomBody = z.infer<typeof CustomBodySchema>;

export const BodySchema = z.discriminatedUnion('kind', [
  VesselBodySchema,
  ExchangerBodySchema,
  TankBodySchema,
  CustomBodySchema,
]);
export type Body = z.infer<typeof BodySchema>;
export type BodyKind = Body['kind'];

// ── Rows and items (§4) ─────────────────────────────────────────────────────────────────────────

export const NozzleRowSchema = z.object({
  id: IdSchema,
  mark: LabelSchema,
  /** What the nozzle is for, as on the datasheet (`Feed inlet`, `Manway`). Printed, never weighed (ADR-0141). */
  service: LabelSchema.optional(),
  qty: PositiveCountSchema,
  /** Nominal pipe size label as a number (0.75, 6, 24); never converted. 0 = not given: an error, not weighed. */
  nps: NonNegSchema,
  /** Pressure class (150, 300 …); never converted. 0 = not given. */
  cls: CountSchema,
  /** `WN-B` = weld neck to ASME B16.47 Series B (NPS 26 to 60); `WN` above NPS 24 is Series A (ADR-0126). */
  flangeType: z.enum(['WN', 'WN-B', 'SO', 'LWN', 'LJ', 'none']),
  /** Flange facing: raised, ring joint, flat. Printed; the catalogue weights do not depend on it (ADR-0141). */
  facing: z.enum(['RF', 'RTJ', 'FF']).optional(),
  /** Pipe schedule label: "40", "80S", "STD", "XS". */
  schedule: LabelSchema,
  /** Outside projection from vessel OD; omitted → projection table. */
  projection: NonNegSchema.optional(),
  insideProjection: NonNegSchema.optional(),
  blind: z.boolean(),
  /** Omitted → pad by the project pad rule; `false` → no pad; object → pad with these overrides. */
  pad: z
    .union([
      z.object({ od: PositiveSchema.optional(), thickness: PositiveSchema.optional() }),
      z.literal(false),
    ])
    .optional(),
  davit: z.boolean(),
  elementId: IdSchema.optional(),
  elevation: FiniteSchema.optional(),
  orientationDeg: DegreesSchema.optional(),
  materialOverride: z
    .object({
      neck: RefSchema.optional(),
      flange: RefSchema.optional(),
      bolting: RefSchema.optional(),
      pad: RefSchema.optional(),
    })
    .optional(),
  categoryOverride: CategorySchema.optional(),
  bucketOverride: BucketOverrideSchema.optional(),
});
export type NozzleRow = z.infer<typeof NozzleRowSchema>;

export const SupportItemSchema = z.object({ id: IdSchema, part: PartInstanceSchema });
export type SupportItem = z.infer<typeof SupportItemSchema>;

const internalFlags = {
  id: IdSchema,
  shopFitted: z.boolean().optional(),
  installedDuringTest: z.boolean().optional(),
};

/** A rate-based sub-item: a preset id, or a kg/m² rate typed directly. */
const RatedGridSchema = z.object({ presetId: RefSchema.optional(), kgPerM2: NonNegSchema.optional() });

export const InternalItemSchema = z.discriminatedUnion('kind', [
  z.object({
    ...internalFlags,
    kind: z.literal('trays'),
    trayType: z.enum(['sieve', 'valve', 'bubble-cap', 'dual-flow', 'chimney']),
    /** Tray kg/m² preset; omitted → by type and material. */
    presetId: RefSchema.optional(),
    elementId: IdSchema.optional(),
    bottomElevation: FiniteSchema,
    topElevation: FiniteSchema,
    spacing: PositiveSchema,
    /** Entered count; omitted → floor((top − bottom) / spacing) + 1 (KERNEL §5). */
    count: CountSchema.optional(),
    materialSpecId: RefSchema.optional(),
    /** Omitted → default ring (w 60, t 10); `false` → none. */
    supportRing: z
      .union([
        z.object({ width: PositiveSchema.optional(), thickness: PositiveSchema.optional() }),
        z.literal(false),
      ])
      .optional(),
  }),
  z.object({
    ...internalFlags,
    kind: z.literal('packing'),
    presetId: RefSchema,
    bedHeight: PositiveSchema,
    bottomElevation: FiniteSchema.optional(),
    elementId: IdSchema.optional(),
    /** Overrides the preset density, kg/m³. */
    kgPerM3: NonNegSchema.optional(),
    supportGrid: RatedGridSchema.optional(),
    holdDown: RatedGridSchema.optional(),
    distributors: z.array(z.object({ label: LabelSchema, kg: NonNegSchema })).optional(),
  }),
  z.object({
    ...internalFlags,
    kind: z.literal('demister'),
    presetId: RefSchema,
    /** m²; omitted → element cross-section. */
    area: PositiveSchema.optional(),
    kgPerM2: NonNegSchema.optional(),
    /** Welded instead of loose (category `welded-internal` instead of `packing`). */
    welded: z.boolean().optional(),
    elementId: IdSchema.optional(),
    elevation: FiniteSchema.optional(),
  }),
  z.object({ ...internalFlags, kind: z.literal('part'), part: PartInstanceSchema }),
]);
export type InternalItem = z.infer<typeof InternalItemSchema>;

/**
 * Fitting counts on a piping run (B16.9 fittings, return bends for hairpins; flanges and flange pairs from the flange
 * catalogue with the run's `flange` class and type, ADR-0087).
 */
export const FITTING_KINDS = [
  'elbow90',
  'elbow45',
  'tee',
  'reducer',
  'cap',
  'returnBend',
  'flange',
  'flangePair',
] as const;
export const FittingKindSchema = z.enum(FITTING_KINDS);
export type FittingKind = z.infer<typeof FittingKindSchema>;

/** Flange class and type of a piping run's flanges (catalogue `flange(nps, cls, type)`, ADR-0087). */
export const PipingFlangeSchema = z.object({
  /** Pressure class (150, 300 …); never converted. */
  cls: PositiveCountSchema,
  type: z.enum(['WN', 'SO', 'LJ', 'TH', 'SW']),
});
export type PipingFlange = z.infer<typeof PipingFlangeSchema>;

const pipingCommon = {
  id: IdSchema,
  location: z.enum(['internal', 'external']),
  shopFitted: z.boolean(),
  materialSpecId: RefSchema.optional(),
};

/** Helical coil (full pipe) or limpet (half of the pipe NPS/schedule) — PRD §8.7, KERNEL §1 torus. */
const coilFields = {
  nps: PositiveSchema,
  schedule: LabelSchema,
  meanDiameter: PositiveSchema,
  /** Omitted → pipe OD + 50 mm (PRD Q19). */
  pitch: PositiveSchema.optional(),
  turns: PositiveSchema.optional(),
  /** Covered height; turns = height / pitch when turns is omitted. */
  height: PositiveSchema.optional(),
  elementId: IdSchema.optional(),
  elevation: FiniteSchema.optional(),
  /** Coil fluid in the operating weight, kg/m³; omitted → none. */
  fluidDensity: NonNegSchema.optional(),
};

export const PipingItemSchema = z.discriminatedUnion('kind', [
  z.object({ ...pipingCommon, kind: z.literal('coil'), ...coilFields }),
  z.object({ ...pipingCommon, kind: z.literal('limpet'), ...coilFields }),
  z.object({
    ...pipingCommon,
    kind: z.literal('run'),
    label: z.string().optional(),
    nps: PositiveSchema,
    schedule: LabelSchema,
    length: NonNegSchema,
    fittings: z.partialRecord(FittingKindSchema, CountSchema).optional(),
    /** Class and type of the run's `flange` and `flangePair` fittings (catalogue rows, ADR-0087). */
    flange: PipingFlangeSchema.optional(),
    /** Hairpin (ADR-0087): the exchanger side whose fluid fills this run's bore (or its annulus). */
    side: z.enum(['shell', 'tube']).optional(),
    /** Hairpin (ADR-0087): id of the run inside this one; this run's fluid space is the annulus around it. */
    annulusOf: IdSchema.optional(),
    /**
     * Hairpin (ADR-0087): end closures, each a flat ring of this pipe's OD round the `annulusOf` pipe's OD (a full
     * disc without `annulusOf`), `thickness` mm, form `plate`.
     */
    closures: z
      .object({ count: PositiveCountSchema, thickness: PositiveSchema, materialSpecId: RefSchema.optional() })
      .optional(),
  }),
]);
export type PipingItem = z.infer<typeof PipingItemSchema>;

export const PlatformItemSchema = z.object({
  id: IdSchema,
  elevation: FiniteSchema,
  spanDeg: DegreesSchema,
  width: PositiveSchema,
  presetId: RefSchema,
  /** Gap between shell OD (or insulation) and platform, mm. */
  clearance: NonNegSchema.optional(),
  handrailKgPerM: NonNegSchema.optional(),
  /** kg/m none → `preset.ladder` STEEL FIXED LADDER; `cage: true` without a rate → STEEL LADDER CAGE (ADR-0070). */
  ladder: z
    .object({
      height: PositiveSchema,
      kgPerM: NonNegSchema.optional(),
      cageKgPerM: NonNegSchema.optional(),
      cage: z.boolean().optional(),
    })
    .optional(),
  clips: PartInstanceSchema.optional(),
});
export type PlatformItem = z.infer<typeof PlatformItemSchema>;

export const InsulationLayerSchema = z.object({
  id: IdSchema,
  elementIds: z.array(IdSchema),
  kind: z.enum(['hot', 'cold']),
  thickness: NonNegSchema,
  density: NonNegSchema,
  claddingKgPerM2: NonNegSchema,
  /** Extra area for nozzles/attachments, fraction. */
  extraPct: FractionSchema,
  /**
   * Tank bodies only: the surfaces the layer covers (a tank has no element ids, ADR-0076); omitted → shell and roof.
   */
  tankSurfaces: z.array(z.enum(['shell', 'roof'])).optional(),
});
export type InsulationLayer = z.infer<typeof InsulationLayerSchema>;

/** A library/custom part instance, or a loose fixed weight. Exactly one of the two. */
export const AttachmentItemSchema = z
  .object({
    id: IdSchema,
    part: PartInstanceSchema.optional(),
    /** `false`: fitted at site, so not in the shop weights (schema v5, ADR-0133). Omitted: shop work. */
    shopFitted: z.boolean().optional(),
    loose: z
      .object({ description: LabelSchema, kg: NonNegSchema, bucket: z.enum(['operating', 'empty']) })
      .optional(),
  })
  .refine((a) => (a.part === undefined) !== (a.loose === undefined), 'Give exactly one of part or loose');
export type AttachmentItem = z.infer<typeof AttachmentItemSchema>;

export const HydrotestSchema = z.object({
  shopFill: z.enum(['full', 'none']),
  siteFill: z.enum(['full', 'level']),
  levelMm: NonNegSchema.optional(),
  /** kg/m³; omitted → project testWaterDensity. */
  densityOverride: PositiveSchema.optional(),
  /** kg; replaces the computed test water. */
  waterWeightOverride: NonNegSchema.optional(),
});
export type Hydrotest = z.infer<typeof HydrotestSchema>;

// ── Equipment (§2) ──────────────────────────────────────────────────────────────────────────────

export const EQUIPMENT_TYPES = [
  'vessel-vertical',
  'vessel-horizontal',
  'exchanger',
  'tank',
  'sphere',
  'silo',
  'reactor',
  'hairpin',
  'custom',
] as const;
export const EquipmentTypeSchema = z.enum(EQUIPMENT_TYPES);
export type EquipmentType = z.infer<typeof EquipmentTypeSchema>;

/** Which body shape each equipment type carries. */
export const BODY_KIND_BY_TYPE: Readonly<Record<EquipmentType, BodyKind>> = {
  'vessel-vertical': 'vessel',
  'vessel-horizontal': 'vessel',
  sphere: 'vessel',
  silo: 'vessel',
  reactor: 'vessel',
  exchanger: 'exchanger',
  // A hairpin is a template over the piping list (PRD §9.7, ADR-0087): a vessel body, usually with no elements.
  hairpin: 'vessel',
  tank: 'tank',
  custom: 'custom',
};

/**
 * Body kinds an equipment type also accepts because documents written before a decision used them: a hairpin with an
 * exchanger body (before ADR-0087) stays valid and is evaluated as that shell-and-tube body.
 */
export const LEGACY_BODY_KINDS: Readonly<Partial<Record<EquipmentType, readonly BodyKind[]>>> = {
  hairpin: ['exchanger'],
};

/**
 * Design conditions from the process datasheet (KERNEL §20.4, ADR-0138). Pressure MPa gauge, temperature °C, corrosion
 * allowance mm. Every value may still be missing: a list is filled in cell by cell.
 */
export const DesignConditionsSchema = z.object({
  /** Internal design pressure (the shell side of an exchanger). 0 = atmospheric. */
  pressureMPa: NonNegSchema.optional(),
  tempC: FiniteSchema.optional(),
  /** Also designed for full vacuum. */
  vacuum: z.boolean().optional(),
  /** Tube side of an exchanger; omitted → as the shell side. */
  tubePressureMPa: NonNegSchema.optional(),
  tubeTempC: FiniteSchema.optional(),
  /** Fraction; omitted → 0.85. */
  jointEfficiency: PositiveSchema.max(1).optional(),
  /** Omitted → 3 mm for carbon and low-alloy steel, 0 for the rest. */
  corrosionAllowance: NonNegSchema.optional(),
});
export type DesignConditions = z.infer<typeof DesignConditionsSchema>;

/** Weights others state for this equipment, kg per unit, and which of ours they are compared with (ADR-0139). */
export const StatedWeightsSchema = z.object({
  /** Omitted → fabrication. */
  basis: BucketSchema.optional(),
  /** From the client's datasheet. */
  datasheetKg: PositiveSchema.optional(),
  /** From the vendor's bid. */
  bidKg: PositiveSchema.optional(),
});
export type StatedWeights = z.infer<typeof StatedWeightsSchema>;

export const EquipmentSchema = z
  .object({
    /** Stable across revisions and packages. */
    id: IdSchema,
    tag: LabelSchema,
    service: z.string().optional(),
    qty: PositiveCountSchema,
    type: EquipmentTypeSchema,
    subCategoryId: IdSchema,
    unitArea: z.string().optional(),
    pdsRef: z.string().optional(),
    pidRef: z.string().optional(),
    designCode: z.string().optional(),
    maturity: MaturitySchema,
    /** Free label: "A", "0", "1". */
    workingRev: LabelSchema,
    docNumber: z.string().optional(),
    notes: z.string().optional(),
    settingsOverride: SettingsOverrideSchema.optional(),
    formDefaultsOverride: FormDefaultsOverrideSchema.optional(),
    allowanceOverride: AllowanceOverrideSchema.optional(),
    body: BodySchema,
    nozzles: z.array(NozzleRowSchema),
    supports: z.array(SupportItemSchema),
    internals: z.array(InternalItemSchema),
    piping: z.array(PipingItemSchema),
    platforms: z.array(PlatformItemSchema),
    insulation: z.array(InsulationLayerSchema),
    lining: z.array(LiningLayerSchema),
    attachments: z.array(AttachmentItemSchema),
    liquids: z.array(LiquidSpecSchema),
    hydrotest: HydrotestSchema,
    /**
     * Missed-item check (KERNEL §21, ADR-0137): what the user said about a usual item, by catalogue key: not needed, or
     * included in a way the app cannot see (in a loose weight, in a part of their own). Additive since schema v5.
     */
    itemMarks: z.record(z.string(), z.enum(['not-needed', 'included'])).optional(),
    /** Datasheet conditions the preliminary thicknesses come from (KERNEL §20.4). Additive since schema v5. */
    design: DesignConditionsSchema.optional(),
    /** Weights to compare ours with; they never change a weight (KERNEL §20.5). Additive since schema v5. */
    statedWeights: StatedWeightsSchema.optional(),
  })
  .superRefine((e, ctx) => {
    const kind = BODY_KIND_BY_TYPE[e.type];
    const legacy = LEGACY_BODY_KINDS[e.type]?.includes(e.body.kind) ?? false;
    if (e.body.kind !== kind && !legacy) {
      ctx.addIssue({
        code: 'custom',
        path: ['body', 'kind'],
        message: `Equipment type "${e.type}" needs a "${kind}" body, got "${e.body.kind}"`,
      });
      return;
    }
    const orientation =
      e.type === 'vessel-vertical' ? 'vertical' : e.type === 'vessel-horizontal' ? 'horizontal' : undefined;
    if (orientation !== undefined && e.body.kind === 'vessel' && e.body.orientation !== orientation) {
      ctx.addIssue({
        code: 'custom',
        path: ['body', 'orientation'],
        message: `Equipment type "${e.type}" needs orientation "${orientation}"`,
      });
    }
  });
export type Equipment = z.infer<typeof EquipmentSchema>;
