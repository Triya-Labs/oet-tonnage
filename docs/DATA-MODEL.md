# Tonnage — Data model

Status: v0.1. All types live in `packages/core/src/model/` as zod schemas with inferred TypeScript types. This document is the human-readable contract; the zod schemas are the executable one. Changes to persisted shapes require a migration (see §8) and an ADR.

Conventions: ids are UUID v7 strings; all lengths mm, areas m², volumes m³, masses kg, densities kg/m³; `schemaVersion` is an integer; optional fields are omitted, never `null`.

Schema v1 conventions (ADR-0010; the zod schemas in `packages/core/src/model/` are authoritative):

- **Ids and refs.** An `id` of something the app creates (project, sub-category, equipment, element, row/item, layer, override, snapshot, rate-card extra) is a canonical lowercase UUID; the app mints v7 with `createIdFactory({ now, randomBytes })` (the kernel never reads the clock), and any RFC 9562 version is accepted on read. A *reference* to something authored outside the app or derived from another id (material spec, family, dataset row, preset, section, pack, part, and the derived ids of line items and primitives such as `<rowId>:flange`) is any non-empty string.
- **Ratios are fractions.** Every `*Pct` field and every matrix cell stores a fraction 0 … 1 (`0.05` = 5 %), whatever the field name says; the UI shows percent. This includes `scrapPct`, `weldMetalPct`, `lapAllowancePct`, `extraPct`, `levelPct`, baffle `cutPct`, `allowancePct` and rate-card `percent` extras.
- **Structure, not completeness.** Schemas check types, enums, ranges (dimensions ≥ 0, counts are integers, qty ≥ 1) and a few structural invariants (body kind matches equipment type; `levelMm` xor `levelPct`; attachment is part xor loose; ascending tables). Whether an element has the dimensions its type needs, or whether an `elementId` still exists, is checked by the builders and reported as `Diagnostic`s, so a half-entered row never stops a project from loading.
- **Unknown keys are dropped** on parse, except in `EquipmentResult`, which keeps them so a snapshot written by a newer app never loses result data (ADR-0018). A document from a newer schema version is refused by `migrate()` rather than parsed and stripped.

## 1. Project

```ts
interface ProjectDoc {
  schemaVersion: number;              // current: 4
  id: string;
  name: string;
  client?: string;
  enquiryNo?: string;
  jobNo?: string;
  createdAt: string; updatedAt: string; // ISO
  unitSystem: 'metric' | 'imperial';  // display only
  subCategories: { id: string; name: string; order: number }[];
  settings: ProjectSettings;
  equipment: Equipment[];
  scoped: {                            // project-scoped copies (from imports or one-offs)
    parts: Part[];
    datasetOverrides: DatasetOverride[];
    specs: MaterialSpec[];
    packs: PackRef[];
    sizeTables?: SizeTable[];          // own support sizes, this project only (schema v5, §6)
  };
  snapshots: Snapshot[];               // immutable; see §7
  docNumberPattern: string;            // "{PROJ}-{AREA}-{TAG}-WT-{REV}"
  notes?: string;
}

interface ProjectSettings {
  ruleMatrix: RuleMatrix;              // category → buckets
  allowanceMatrix: AllowanceMatrix;    // category × maturity → fraction
  projectionTable: { maxNps: number; projectionMm: number }[]; // ascending maxNps; last row open-ended
  padRule: { odFactor: number; thicknessMode: 'shell' | 'fixed'; fixedMm?: number };
  cutoutDeduction: boolean;
  plateSeriesMm: number[];
  scrapPct: Record<MaterialForm, number>;
  weldMetalPct: number;                // default 0
  lapAllowancePct: { bottom: number; roof: number }; // tanks
  testWaterDensity: number;            // default 1000
  formDefaults: Record<MaterialForm, string>; // form → spec id
  rateCard?: RateCard;
  rounding: RoundingTable;
}

type MaterialForm = 'plate' | 'forging' | 'pipe' | 'tube' | 'fitting' | 'bolting' | 'section' | 'casting';
type RuleRow = Category | 'tray-site';                 // PRD §6 has a separate row for site-fitted trays (KERNEL §8)
type RuleMatrix = Record<RuleRow, BucketFlags>;         // every row required
type AllowanceMatrix = Record<Category, Record<Maturity, number>>; // every cell required, fractions

type RoundingQuantity = 'thickness' | 'length' | 'area' | 'volume' | 'density' | 'itemMass' | 'totalMass' | 'summaryMass';
// Step in the display unit of each system (metric mm, m², m³, kg/m³, kg, t for summaries; imperial in, ft², ft³, lb/ft³, lb, short tons).
// Missing quantities use the units/ defaults; applied at display/report time only.
type RoundingTable = Partial<Record<RoundingQuantity, { metric: number; imperial: number }>>;

interface RateCard {                                    // PRD §16; currency/kg; `percent` values are fractions
  currency: string;
  material: { familyId: string; form: MaterialForm; specId?: string; ratePerKg: number }[];
  fabrication: { equipmentClass: string; familyId: string; ratePerKg: number }[];
  extras: { id: string; label: string; kind: 'lump' | 'percent'; value: number; scope: 'equipment' | 'project' }[];
}

interface MaterialSpec {                                // PRD §14
  id: string; name: string; familyId: string; form: MaterialForm;
  density?: number;                                     // else the family density
  aliases: string[];                                    // datasheet names that resolve here ("SS316L")
  scope: 'builtin' | 'library' | 'project'; note?: string;
}
// Families (familyId → name, default density, aliases) are rows of the `materials` dataset, not persisted here;
// specs layer builtin ← library ← project by id; resolution and name matching: KERNEL §14 (ADR-0014).

interface DatasetOverride {                             // sparse row override (DATASETS §3)
  id: string; dataset: string;                          // e.g. "flange.texasflange"
  key: string;                                          // natural key, e.g. "6|150|WN"
  values: Record<string, number | string>; note?: string;
}

interface PackRef { packId: string; name: string; version: string }  // semver
interface EngineerProfile { name: string; initials?: string; company?: string; role?: string; contact?: string }
```

Settings tables are validated: `projectionTable` non-empty and strictly ascending by `maxNps`; `plateSeriesMm` strictly ascending; `padRule.fixedMm` required when `thicknessMode` is `fixed`.

## 2. Equipment

```ts
type EquipmentType =
  | 'vessel-vertical' | 'vessel-horizontal' | 'exchanger' | 'tank'
  | 'sphere' | 'silo' | 'reactor' | 'hairpin' | 'custom';

type Maturity = 'datasheet' | 'preliminary' | 'detailed' | 'vendor-verified';

interface Equipment {
  id: string;                          // stable across revisions and packages
  tag: string; service?: string; qty: number; // qty ≥ 1
  type: EquipmentType;
  subCategoryId: string;
  unitArea?: string; pdsRef?: string; pidRef?: string; designCode?: string;
  maturity: Maturity;
  workingRev: string;                  // e.g. "A", "0", "1" — free label
  docNumber?: string;                  // computed from pattern unless overridden
  notes?: string;
  settingsOverride?: SettingsOverride;           // equipment-level overrides (below)
  formDefaultsOverride?: Partial<Record<MaterialForm, string>>;
  allowanceOverride?: Partial<Record<Category, Partial<Record<Maturity, number>>>>; // per cell
  body: VesselBody | ExchangerBody | TankBody | CustomBody; // discriminated by body.kind; see §3
  nozzles: NozzleRow[];
  supports: SupportItem[];
  internals: InternalItem[];
  piping: PipingItem[];
  platforms: PlatformItem[];
  insulation: InsulationLayer[];
  lining: LiningLayer[];
  attachments: AttachmentItem[];       // library/custom parts instances + loose weights
  liquids: LiquidSpec[];               // operating liquids (per element or whole; sides for exchangers)
  itemMarks?: Record<string, 'not-needed' | 'included'>; // missed-item check by catalogue key (KERNEL §21, ADR-0137)
  design?: DesignConditions;           // datasheet conditions for the preliminary thickness (KERNEL §20.4, ADR-0138)
  statedWeights?: { basis?: Bucket; datasheetKg?: number; bidKg?: number }; // kg per unit, basis ?? fabrication (KERNEL §20.5, ADR-0139)
  hydrotest: { shopFill: 'full' | 'none'; siteFill: 'full' | 'level'; levelMm?: number; densityOverride?: number; waterWeightOverride?: number };
}

// Any project setting except those with their own override field (allowanceMatrix → allowanceOverride,
// formDefaults → formDefaultsOverride) and the project-only rateCard and rounding. Rule matrix overrides row by row.
type SettingsOverride = Partial<Omit<ProjectSettings, 'allowanceMatrix' | 'formDefaults' | 'rateCard' | 'rounding' | 'ruleMatrix'>>
  & { ruleMatrix?: Partial<RuleMatrix> };

// Body kind per equipment type (BODY_KIND_BY_TYPE); vessel-vertical/-horizontal also fix body.orientation.
// vessel-vertical, vessel-horizontal, sphere, silo, reactor, hairpin → 'vessel'; exchanger → 'exchanger';
// tank → 'tank'; custom → 'custom'. A hairpin is a template over the piping list (PRD §9.7, ADR-0087): a vessel
// body, usually with no elements; a hairpin with an exchanger body written before ADR-0087 stays valid
// (LEGACY_BODY_KINDS) and is evaluated as that shell-and-tube body.
```

### 3. Bodies

```ts
interface VesselBody {
  kind: 'vessel';                      // discriminator (ADR-0010)
  orientation: 'vertical' | 'horizontal';
  elements: Element[];                 // ordered bottom→top or left→right
  jackets?: VesselJacket[];            // ADR-0085; omitted → none
  sphere?: SphereSupports;             // storage sphere columns and bracing (KERNEL §4.1, ADR-0083)
}

interface SphereSupports {
  equatorHeight: number;                                // mm, sphere centre above the column bases
  columns: { sectionId: string; count: number; length?: number };   // section.* designation; length each, omitted → equatorHeight
  bracing?: { sectionId: string; bays?: number; height?: number; length?: number };
                                                        // X per bay (2 diagonals); bays ?? column count; height ?? H_e − chord/2;
                                                        // length each ?? √(chord² + height²)
}

interface VesselJacket {               // heating/cooling jacket round the stack (KERNEL §16.12, ADR-0085)
  id: string; kind: 'conventional' | 'dimple' | 'limpet'; label?: string;
  bottom?: number; top: number;        // band, mm from the datum; bottom unused with bottomHead
  bottomHead?: boolean;                // the jacket also covers the first (dished) head
  gap?: number;                        // conventional: annular gap; dimple/limpet: mean channel depth, mm
  thickness?: number;                  // conventional jacket shell and head; dimple: jacket sheet thickness
  closureThickness?: number;           // closure rings; omitted → thickness
  kgPerM2?: number;                    // dimple/limpet: entered mass per covered area (wins; limpet requires it)
  presetId?: string;                   // dimple: preset.dimple row for the sheet thickness; omitted → DIMPLE JACKET 14 GA (ADR-0097)
  materialSpecId?: string;
  fluidDensity?: number;               // jacket fluid in operating, kg/m³, the jacket full
  testFill?: 'full' | 'none';          // jacket test water in the hydrotest buckets; omitted → full
}

type ElementType =
  | 'head-hemi' | 'head-ellip' | 'head-tori' | 'head-flat'
  | 'shell' | 'cone' | 'skirt' | 'girth-flange' | 'spool' | 'sphere-shell';

interface Element {
  id: string; type: ElementType;
  diameterBasis: 'ID' | 'OD'; diameter: number;      // mm
  diameter2?: number;                                   // cone/skirt small end
  thickness: number;                                    // nominal incl. CA
  length?: number;                                      // shell/cone/skirt length or height
  straightFlange?: number;                              // heads
  crownRadius?: number; knuckleRadius?: number;         // torispherical
  materialSpecId?: string;                              // else form-default (plate / forging for girth flange)
  thicknessFromHelper?: ThicknessHelperRecord;
  liquidOverride?: LiquidSpec;
}

interface ExchangerBody extends Omit<VesselBody, 'kind'> {
  kind: 'exchanger';
  tema: { front: string; shell: string; rear: string };
  tubes: { od: number; wall: number; wallBasis: 'mm' | 'BWG';   // wall = gauge number when wallBasis is 'BWG' length: number; count?: number; countEstimated?: number;
           pitch: number; layoutDeg: 30 | 45 | 60 | 90; passes: number; uTube: boolean; materialSpecId?: string };
  tubesheets: { thickness: number; od?: number; type: 'fixed' | 'stationary' | 'floating'; materialSpecId?: string; cladding?: LiningLayer }[];
  baffles: { type: 'single' | 'double' | 'ntiw' | 'support' | 'helical' | 'rod'; cutPct?: number; count?: number; spacing?: number; thickness: number; materialSpecId?: string };
  tieRods?: { count: number; diameter: number; length: number };   // spacers = the exchanger tube over each rod (KERNEL §6.3)
  partitionPlates?: { count: number; height: number; length: number; thickness: number };
  impingement?: { width: number; length: number; thickness: number };
  longitudinalBaffle?: { length: number; height: number; thickness: number };
  floatingHead?: PartInstance; backingRing?: PartInstance; expansionJoint?: PartInstance;  // builtin.floating-head-cover / backing-ring / expansion-joint; seeded by temaDefaultBundleParts
}

interface TankBody {
  kind: 'tank';
  diameter: number;                                     // mm (ID); 0 = not given yet (also a course height and an exchanger tube length; ADR-0140)
  courses: { height: number; thickness: number; materialSpecId?: string }[];
  plateLength: number;                                  // standard plate length mm (6000/8000/10000)
  bottom: { type: 'flat' | 'double'; annularWidth?: number; annularThickness?: number; sketchThickness: number;
            stiffeners?: SectionGrid; lapPct?: number };   // annularWidth = radial width of the ring plates; lapPct ?? settings
                                                        // lapAllowancePct.bottom; double = extra upper floor (KERNEL §7.2)
  roof: { type: 'cone-self' | 'cone-supported' | 'dome' | 'flat';
          thickness: number; slope?: number; domeRadius?: number; lapPct?: number;
          rafters?: SectionArray; girders?: SectionArray; columns?: SectionArray; stiffeners?: SectionGrid };   // over D + 2·t_top; lapPct ?? settings
                                                        // lapAllowancePct.roof; slope cones, domeRadius dome, stiffeners flat (KERNEL §7.6)
  curbAngle?: { sectionId: string };
  windGirders: { elevation: number; sectionId?: string; builtUp?: Primitive[] }[];
  stairs?: { type: 'spiral' | 'ladder'; kgPerM?: number; height: number; handrailKgPerM?: number; cageKgPerM?: number;
            cage?: boolean;                                         // ladder: kg/m and cage default from preset.ladder
            turns?: number; clearance?: number; width?: number;    // spiral: revolutions, gap to shell mm, width mm
            stringerSectionId?: string; treadKgPerM2?: number; treadPresetId?: string };  // spiral by geometry (ADR-0070)
  roofHandrail?: { spanDeg: number; kgPerM?: number };              // along the roof edge (top-course OD), ADR-0070
}

interface CustomBody { kind: 'custom'; lump: Partial<Record<Bucket, number>>; description?: string }

interface SectionArray { sectionId: string; count: number; length?: number }   // sectionId = section.* designation; length each, mm; omitted → from geometry (KERNEL §7.2)
interface SectionGrid  { sectionId: string; spacing: number }                   // square grid at `spacing` mm both ways, centred on the tank axis (KERNEL §7.2)

interface DesignConditions {                            // every value may still be missing
  pressureMPa?: number; tempC?: number;                 // MPa gauge (0 = atmospheric), °C; the shell side of an exchanger
  vacuum?: boolean;
  tubePressureMPa?: number; tubeTempC?: number;         // tube side; omitted → as the shell side
  jointEfficiency?: number;                             // omitted → 0.85
  corrosionAllowance?: number;                          // mm; omitted → 3 carbon and low-alloy steel, 0 other
}

interface ThicknessHelperRecord {                       // PRD §15; pressure MPa (N/mm²), temperature °C, stress MPa, mm
  component: 'cylinder' | 'head-hemi' | 'head-ellip' | 'head-tori' | 'cone';
  method: string;                                       // code paragraph, e.g. "UG-27(c)(1)"
  designPressureMPa: number; designTempC: number; allowableStressMPa: number;
  jointEfficiency: number;                              // fraction
  corrosionAllowance: number;
  requiredThickness: number;                            // calculated incl. CA and mill tolerance, before rounding to the plate series (KERNEL §20)
  selectedThickness: number;                            // written into the element
  calcLine: string;                                     // printed in the BOM appendix
}
```

### 4. Rows and items

```ts
interface NozzleRow {
  id: string; mark: string; service?: string; qty: number; nps: number; cls: number;   // 0 = not given: an error, never guessed (ADR-0118)
  flangeType: 'WN' | 'WN-B' | 'SO' | 'LWN' | 'LJ' | 'none' /* WN-B: ASME B16.47 Series B, NPS 26–60 */; schedule: string;
  facing?: 'RF' | 'RTJ' | 'FF';                          // printed, not weighed; service too (ADR-0141)
  projection?: number; insideProjection?: number;       // mm, from the outside of the plate; default from table
  blind: boolean; pad?: { od?: number; thickness?: number } | false; davit: boolean;
  elementId?: string; elevation?: number; orientationDeg?: number;
  materialOverride?: { neck?: string; flange?: string; bolting?: string; pad?: string };
  categoryOverride?: Category; bucketOverride?: Partial<BucketFlags>;
}

interface SupportItem   { id: string; part: PartInstance }            // skirt/saddle/legs/lugs/ring girder from built-in parametric parts
type InternalItem = { id: string; shopFitted?: boolean; installedDuringTest?: boolean } & (
  | { kind: 'trays'; trayType: 'sieve' | 'valve' | 'bubble-cap' | 'dual-flow' | 'chimney'; presetId?: string; elementId?: string;
      bottomElevation: number; topElevation: number; spacing: number;
      count?: number;                                   // omitted → floor((top − bottom)/spacing) + 1
      materialSpecId?: string;
      supportRing?: { width?: number; thickness?: number } | false }   // omitted → default ring; false → none
  | { kind: 'packing'; presetId: string; bedHeight: number; bottomElevation?: number; elementId?: string;
      kgPerM3?: number;                                 // overrides the preset
      supportGrid?: { presetId?: string; kgPerM2?: number }; holdDown?: { presetId?: string; kgPerM2?: number };
      distributors?: { label: string; kg: number }[] }
  | { kind: 'demister'; presetId: string; area?: number /* m²; else element cross-section */;
      kgPerM2?: number;                                 // else preset kg/m³ × 150 mm pad (ADR-0027)
      welded?: boolean; elementId?: string; elevation?: number }
  | { kind: 'part'; part: PartInstance });

type FittingKind = 'elbow90' | 'elbow45' | 'tee' | 'reducer' | 'cap' | 'returnBend' | 'flange' | 'flangePair';
type PipingItem = { id: string; location: 'internal' | 'external'; shopFitted: boolean; materialSpecId?: string } & (
  | { kind: 'coil' | 'limpet';                          // limpet = half of the given pipe
      nps: number; schedule: string; meanDiameter: number;
      pitch?: number;                                   // omitted → pipe OD + 50 mm
      turns?: number; height?: number;                  // turns, or covered height / pitch
      elementId?: string; elevation?: number;
      fluidDensity?: number }                           // coil fluid in operating weight, kg/m³
  | { kind: 'run'; label?: string; nps: number; schedule: string; length: number;
      fittings?: Partial<Record<FittingKind, number>>;
      flange?: { cls: number; type: 'WN' | 'SO' | 'LJ' | 'TH' | 'SW' };   // class/type of `flange` and `flangePair` fittings (ADR-0087)
      side?: 'shell' | 'tube';                          // hairpin: the side whose fluid fills this run (KERNEL §16.13)
      annulusOf?: string;                               // hairpin: id of the run inside this one; the fluid space is the annulus
      closures?: { count: number; thickness: number; materialSpecId?: string } });  // flat end rings OD → annulusOf OD (a disc without it)

interface PlatformItem  { id: string; elevation: number; spanDeg: number; width: number; presetId: string;
                          clearance?: number /* mm beyond shell OD + insulation; default 50 (ADR-0027) */;
                          handrailKgPerM?: number /* default preset.handrail row; 0 = none */;
                          ladder?: { height: number; kgPerM?: number; cageKgPerM?: number; cage?: boolean }; clips?: PartInstance }
interface InsulationLayer { id: string; elementIds: string[]; kind: 'hot' | 'cold'; thickness: number; density: number; claddingKgPerM2: number; extraPct: number;
                            tankSurfaces?: ('shell' | 'roof')[] }   // tank bodies only (no element ids): omitted → shell and roof (KERNEL §7.10, ADR-0076)
interface LiningLayer     { id: string; elementIds: string[]; thickness?: number; density?: number; kgPerM2?: number; materialSpecId?: string }
interface AttachmentItem  { id: string; part?: PartInstance; shopFitted?: boolean; loose?: { description: string; kg: number; bucket: 'operating' | 'empty' } } // exactly one
interface LiquidSpec      { side?: 'shell' | 'tube'; levelMm?: number; levelPct?: number; density: number; elementId?: string;
                            label?: string }   // levelMm xor levelPct; label = what is stored ("Crude", "Cement"), in the line label;
                                               // a silo's liquid is its stored bulk material, density = bulk density (ADR-0084)
// NozzleRow.pad: omitted → pad by the project pad rule; false → no pad; object → pad with those overrides.
```

### 5. Line items and primitives (evaluation output and custom parts)

```ts
type Category =
  | 'pressure' | 'nozzle' | 'bolting' | 'support' | 'welded-internal' | 'welded-external'
  | 'coil' | 'piping' | 'lining' | 'tray' | 'packing' | 'platform' | 'insulation'
  | 'fireproofing' | 'loose' | 'liquid' | 'test-water' | 'anchor-bolt';

type Bucket = 'fabrication' | 'empty' | 'operating' | 'shopHydro' | 'siteHydro';
type BucketFlags = Record<Bucket, boolean>;
type RuleMatrix = Record<RuleRow, BucketFlags>;   // RuleRow = Category | 'tray-site' (§1)

type PrimitiveKind =
  | 'plate-rect' | 'plate-circle' | 'plate-polygon' | 'annulus' | 'cylinder' | 'cone'
  | 'sphere-zone' | 'torus' | 'revolve' | 'extrude' | 'pipe' | 'tube' | 'section'
  | 'fixed' | 'area' | 'volume'
  | 'bar' | 'head' | 'helicoid';                     // schema v5 (ADR-0130)

interface Primitive {
  id: string; kind: PrimitiveKind;
  params: Record<string, ParamValue>;
  qty: number;                              // may be negative (hole)
  materialSpecId?: string; form?: MaterialForm;
  note?: string; imageAssetId?: string;
}

// A string is an expression over part inputs (custom parts; resolved before evaluation), except label params
// that KERNEL §1 names as labels (basis, schedule, designation). Point lists carry polygon/extrude [x, y] or
// revolve [r, z] profiles (ADR-0010).
type ParamScalar = number | string;
type ParamValue = ParamScalar | [ParamScalar, ParamScalar][];

interface LineItem {                        // produced by builders and part expansion
  id: string;                               // derived deterministically by the builder, e.g. "<rowId>:flange" (a ref, not a fresh UUID) source: 'elements' | 'nozzles' | 'supports' | 'internals' | 'piping' | 'platforms' | 'insulation' | 'lining' | 'attachments' | 'liquid' | 'custom';
  sourceId: string;                         // the row/item that produced it (stable)
  label: string; category: Category; primitives: Primitive[];
  flags: { shopFitted?: boolean; installedDuringTest?: boolean }; // shopFitted absent = shop-fitted (KERNEL §8.1)
  bucketOverride?: Partial<BucketFlags>;
}

interface EvaluatedLine extends LineItem {
  finishedKg: number; orderedKg?: number; areaM2?: number; volumeM3?: number;
  displacedM3?: number;                     // installedDuringTest lines: volume taken out of the liquid, m³ (KERNEL §8.1; M5)
  basis: string;                            // "Ø3000 ID × 12 × 4500 L, SA-516-70, 7850 → 4,006 kg"
  provenance: { datasetVersion?: string; rowId?: string; layer?: string; source?: string }[];
  buckets: BucketFlags;
  allowancePct: number;                     // fraction
  position?: { axialMm: number; offsetMm?: [number, number] }; // where the mass sits, mm (KERNEL §16.14, ADR-0111)
}

interface Diagnostic {                      // problems in user data; evaluation reports, never throws
  severity: 'error' | 'warning' | 'info'; code: string; message: string; sourceId?: string; path?: string;
}

interface EquipmentResult {                 // stored in snapshots; shape fixed by evaluate/ (KERNEL §16.5, ADR-0018)
  equipmentId: string;                      // unknown keys are kept (a newer app's outputs survive)
  lines: EvaluatedLine[];                   // builder order (KERNEL §16.2), then liquids and test water
  weights: Record<Bucket, { modelled: number; allowance: number; total: number }>; // kg, per unit (× qty in roll-ups)
  diagnostics: Diagnostic[];
  primitives?: PrimitiveResult[];           // optional: added in M1.10; older v1 results parse without them
  parts?: PartUseResult[];
  bundle?: { modelled: number; allowance: number; total: number; lineIds: string[] }; // optional: exchangers only (M5, KERNEL §6.6), kg per unit
  cg?: {                                    // optional: centre of gravity per bucket (KERNEL §16.14, ADR-0111); absent for custom bodies
    orientation: 'vertical' | 'horizontal'; baseMm?: number; // vertical: lowest point stood on, mm from the datum
    buckets: Partial<Record<Bucket, { axialMm: number; offsetMm: [number, number]; placedKg: number; totalKg: number }>>;
    unplacedLineIds: string[];              // lines with mass and no position (left out of the CG)
  };
}

interface PrimitiveResult {                 // one evaluated primitive; measures signed × qty
  lineId: string; id: string; kind: PrimitiveKind; qty: number;
  finishedKg: number; areaM2?: number; solidVolumeM3?: number; lengthM?: number; kgPerM?: number;
  orderedKg?: number;                       // optional: head blanks (ADR-0022); absent where ordered = finished
  material?: { specId: string; specName: string; familyId: string; form: MaterialForm }; // absent for rate kinds without a spec
  basis: string;
}

interface PartUseResult {                   // a part instance as expanded, for the BOM appendix
  lineId: string; partId: string; partVersion: string; layer: 'builtin' | 'pack' | 'library' | 'project';
  inputs: { name: string; value: number; unit: 'mm' | 'kg' | 'count' | 'deg' | 'none'; source: 'entered' | 'selected' | 'table' | 'binding' | 'default'; auto?: number }[];  // auto: the automatic value beside an entered one
  sections?: { name: string; value: string; source: 'entered' | 'table' | 'default'; auto?: string }[];  // steel sections (schema v4)
  check?: SupportCheck;                     // built-in supports: load on one support and how the size was chosen (KERNEL §4.2)
  basis: string[];
}
```

`EvaluatedLine.volumeM3` is the material volume of density primitives plus the net volume of `volume` primitives (so a liquid line carries its liquid volume); `areaM2` and `volumeM3` are floored at 0 like `finishedKg`.

`finishedKg`, `orderedKg`, `areaM2`, `volumeM3` and the weight triples are ≥ 0 (a negative line is floored at 0 with a diagnostic, KERNEL §1).

### 6. Parts, library, packs

```ts
interface Part {
  id: string; name: string; version: string;         // semver
  scope: 'builtin' | 'library' | 'project';
  inputs: { name: string; unit: 'mm' | 'kg' | 'count' | 'deg' | 'none'; default: number; binding?: Binding;
            label?: string; formula?: string }[];   // shown name; worked out from other inputs (schema v5, ADR-0131)
  sections?: { name: string; default: string }[];    // steel sections by designation (schema v4, ADR-0121)
  tables?: LookupTable[];                            // keyed on an input; nearest-lower or exact
  primitives: PartPrimitive[];                       // params and qty may be expressions over inputs
  parts?: PartPiece[];                               // whole parts used as pieces (schema v5, ADR-0131)
  lengthUnit?: 'in';                                 // formulas work in inches and pounds; stored numbers stay SI
  category: Category; tags: string[]; note?: string; imageAssetId?: string;
}
type Binding = 'shell.ID' | 'shell.OD' | 'shell.t' | 'element.ID' | 'element.OD' | 'element.t' | 'nozzle.NPS' | 'equipment.emptyKg' | 'equipment.operatingKg' | 'body.length' | 'nozzle.cls' | 'insulation.t' | 'tubes.length' | 'trays.count' | 'trays.spacing' | 'skirt.OD' | 'skirt.length';
interface PartPrimitive extends Omit<Primitive, 'qty'> { qty: number | string; shape?: string }   // schema v2 (ADR-0024): qty may be an expression (`n_chairs`); shape: how the sheet shows it (schema v5)
interface PartPiece { id: string; qty: number | string; note?: string; inputValues?: Record<string, number | string>; sections?: Record<string, string>; part: Part }  // a copy of the inner part (KERNEL §15.9)
interface LookupTable { name: string; keyInput: string; mode: 'exact' | 'step'; upTo?: number; rows: { key: number; values: Record<string, number>; sections?: Record<string, string> }[] }  // upTo: largest key a step table is meant for (schema v5, ADR-0145)

interface SizeTable { id: string; table: string; whole: boolean; rows: LookupTable['rows']; upTo?: number; note?: string }  // own support sizes over the table of that name; upTo = largest key a whole table is meant for (schema v5, ADR-0123, ADR-0124, KERNEL §15.8)
interface PartInstance { partId: string; partVersion: string; inputValues?: Record<string, number>; inputFormulas?: Record<string, string>; inputFormulaUnit?: 'in'; sections?: Record<string, string>; qty: number; elementId?: string; elevation?: number; nozzleId?: string; repeat?: { to: number; every: number; around: number }; materialSpecId?: string }  // materialSpecId: the whole instance's material (KERNEL §14.6)
interface Pack { id: string; name: string; version: string; parts: Part[]; tables: LookupTable[]; projectionTable?: ProjectionTable; padRule?: PadRule; attribution: string; license?: string }  // license: as the owner states it (ADR-0053)
```

Input and table value names are expression identifiers (`[A-Za-z_][A-Za-z0-9_]*`), input names unique per part; lookup-table rows are non-empty and strictly ascending by `key`; `PartInstance.qty` is an integer ≥ 1.

Behaviour (`parts/`, KERNEL §15, ADR-0017): input names must not be expression reserved words; a lookup table's `keyInput` and value names are inputs of the part (a table *drives* inputs), table names are unique per part, and a pack table replaces a part table of the same name. An input's value is the entered one, else the one chosen for the load (built-in supports, KERNEL §4.2), else a driving table's, else its binding's, else its default. A `designation` param whose text is the name of one of the part's `sections` takes the picked section, else the table row's, else the default. Expanded primitives get ids `<lineId>:<primitive id>` and qty (evaluated when it is an expression) × `PartInstance.qty`; expanded and builder primitives always have a numeric qty. These rules are checked by `validatePart`/`loadPack`, not the schema, so no stored part becomes unreadable. A lookup table's CSV form (`tables[].csv` of a company standard file) is header = key input then value names, one row per key, blank = no value; read with `lookupTableFromCsv` (KERNEL §15.7, ADR-0051).

### 7. Snapshots

```ts
interface Snapshot {
  id: string; equipmentId: string; rev: string; reason?: string;
  issuedAt: string; preparedBy: EngineerProfile;
  appVersion: string; schemaVersion: number; datasetVersions: Record<string, string>;
  inputs: Equipment;                              // deep copy at issue time
  resolved: { settings: ProjectSettings; parts: Part[]; datasetRows: Record<string, unknown> };
  result: EquipmentResult;                        // full evaluation output
  contentHash: string;                            // "sha256-" + 64 lowercase hex of the canonical JSON of {inputs, resolved, result}
}
```

The hash is computed by `snapshotContentHash` (KERNEL §17.1, ADR-0019): RFC 8785-style canonical JSON of the three parts after schema normalisation, with `resolved.settings.rateCard` left out so stripping cost data keeps revisions verifiable. Snapshots are created only by `issueRevision` / `buildSnapshot` and never edited; a rev label is issued once per equipment.

### 8. Versioning and migrations

- `schemaVersion` on `ProjectDoc`, `Snapshot`, library records, user template records (ADR-0095: `meta['template:<id>']` holds `{ schemaVersion, template: { id, name, description?, savedAt, equipment, parts, specs } }`, a browser-local record that is not part of `ProjectDoc` or a package), settings, and the package manifest.
- `core/model/migrations/index.ts` exports `migrate(input: unknown) → { ok: true; doc: ProjectDoc; fromVersion; applied } | { ok: false; error: { code, message, issues? } }`. It deep-copies the input, applies `v1→v2`, `v2→v3`… in order from the document's `schemaVersion` (registry `MIGRATIONS`, contiguous, append-only), then validates against the current `ProjectDocSchema`. It never throws on bad input; error codes: `not-an-object`, `bad-schema-version`, `newer-version` (written by a newer app: refused, never stripped), `no-migration-path`, `migration-failed`, `invalid` (with dotted issue paths). Each migration is a pure function with a test and an archived input fixture under `reference-cases/fixtures/schema/vN/`; a test migrates every archived fixture of every version on each run. Schema history: v1 is the first schema (`reference-cases/fixtures/schema/v1/project.json`); v2 lets a part primitive's `qty` be an expression (ADR-0024), with a no-op v1 → v2 migration (`…/v2/project.json`); v3 adds `PartInstance.materialSpecId` (ADR-0117) and lets a nozzle's `nps` and `cls` be 0, not given (ADR-0118), with a no-op v2 → v3 migration (`…/v3/project.json`); v4 lets a part, its table rows and its instances name steel sections (ADR-0121), with a no-op v3 → v4 migration (`…/v4/project.json`); v5 lets a project hold its own support sizes, `scoped.sizeTables` (ADR-0123), and lets a part hold shown names, formulas, other parts and the kinds `bar`, `head`, `helicoid` (ADR-0130, ADR-0131), a use of a part hold typed formulas, a nozzle and a repeat (ADR-0133), and baffles be helical or rod (ADR-0134), with a no-op v4 → v5 migration (`…/v5/project.json`).
- Never change the meaning of an existing field; add a new one and migrate. Never remove a migration.
- Package manifest:

```json
{ "format": "tonnage-package", "formatVersion": 1, "schemaVersion": 1, "appVersion": "0.3.0",
  "kind": "project" | "equipment", "exportedAt": "...", "sender": { "name": "...", "company": "..." },
  "datasetVersions": { "pipe": "1.0.0", "flange.texasflange": "1.0.0" },
  "contents": ["project.json", "parts/…", "datasets/…", "assets/…", "reports/…"],
  "stripped": { "cost": true }, "contentHash": "sha256-…" }
```

- Manifest `contentHash` = canonical-JSON hash of `{ files: { <path>: "sha256-<hex of bytes>" } }` over every file in `contents` (all files but the manifest, sorted). File layout, export, read and import rules: KERNEL §18 (ADR-0019). `formatVersion` changes only with the zip layout; a newer one is refused on read.

### 9. Units

Storage is SI. `core/units` provides `display(value, quantity, unitSystem, { rounding?, fractions?, thousands? }) → { value, text, unit }` and `parse(text, quantity, unitSystem) → { ok, value } | { ok: false, code, message }`; the UI binds inputs through these. Quantities are the `RoundingQuantity` values plus `linearMass` (kg/m) and `arealMass` (kg/m²), which use the `units/` default rounding. NPS and class are nominal labels and never converted. Rounding table (per quantity) lives in settings and is applied only at display/report time. Factors, default steps, rounding mode and the accepted input syntax: `docs/KERNEL.md` §13.
